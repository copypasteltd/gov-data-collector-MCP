#!/usr/bin/env python3
"""Bounded stdin/stdout-only ZIP/OOXML text worker; Python standard library only.

Input is a single JSON object, never a path. Limits can only lower the defaults
(except max_chars, hard 100000). Offset is zero-based; limit is at most 100.
A character-cut final block repeats at next_offset so callers can request it
again with a larger max_chars; warnings make this partial coverage explicit.
"""
import base64
import binascii
import hashlib
import io
import json
from pathlib import PurePosixPath
import re
import stat
import sys
import xml.etree.ElementTree as ET
import zipfile

MIB = 1024 * 1024
LIMITS = {"max_bytes": 8*MIB, "max_uncompressed_bytes": 32*MIB,
          "max_entries": 200, "max_member_bytes": 16*MIB,
          "max_chars": 40000, "offset": 0, "limit": 100}
MESSAGES = {
    "unsupported_format": "Unsupported document format or archive feature.",
    "invalid_archive": "Invalid or inconsistent archive or document.",
    "archive_limit": "Archive safety limit exceeded.",
    "unsafe_archive": "Unsafe archive entry or relationship.",
    "invalid_member": "Invalid archive member or worksheet selection.",
    "xml_limit": "XML safety limit exceeded or forbidden declaration.",
    "invalid_input": "Invalid document parser input.",
}


class Refused(Exception):
    def __init__(self, code):
        self.code = code


def fail(code):
    raise Refused(code)


def warn(warnings, text):
    if text not in warnings:
        warnings.append(text)


def safe_name(name):
    if (not isinstance(name, str) or not name or len(name) > 1024 or
            any(ord(c) < 32 or ord(c) == 127 for c in name) or
            name.startswith("/") or "\\" in name or ":" in name):
        fail("unsafe_archive")
    parts = name.rstrip("/").split("/")
    if any(p in ("", ".", "..") for p in parts):
        fail("unsafe_archive")
    return name


def arguments(request):
    if not isinstance(request, dict) or set(request) - (set(LIMITS) | {"data_base64", "member_path", "sheet"}):
        fail("invalid_input")
    config = dict(LIMITS)
    for key, default in LIMITS.items():
        value = request.get(key, default)
        ceiling = 100000 if key == "max_chars" else 50000 if key == "offset" else default
        if type(value) is not int or value < (0 if key == "offset" else 1) or value > ceiling:
            fail("invalid_input")
        config[key] = value
    chain = request.get("member_path", [])
    if not isinstance(chain, list) or len(chain) > 2 or any(not isinstance(s, str) for s in chain):
        fail("invalid_member")
    for name in chain:
        safe_name(name)
    sheet = request.get("sheet")
    if sheet is not None and (not isinstance(sheet, str) or not sheet or len(sheet) > 512):
        fail("invalid_input")
    encoded = request.get("data_base64")
    if not isinstance(encoded, str):
        fail("invalid_input")
    if len(encoded) > 4*((config["max_bytes"]+2)//3):
        fail("archive_limit")
    try:
        data = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        fail("invalid_input")
    if len(data) > config["max_bytes"]:
        fail("archive_limit")
    return config, data, chain, sheet


class Budget:
    def __init__(self, config):
        self.config = config
        self.read = self.declared = self.nodes = 0

    def xml(self, data):
        # Also catches UTF-16/32 ASCII declarations, before Expat sees entities.
        probe = data.replace(b"\x00", b"").upper()
        if b"<!DOCTYPE" in probe or b"<!ENTITY" in probe:
            fail("xml_limit")
        depth = 0
        root = None
        try:
            for event, node in ET.iterparse(io.BytesIO(data), events=("start", "end")):
                if event == "start":
                    depth += 1
                    self.nodes += 1
                    if root is None:
                        root = node
                    if depth > 100 or self.nodes > 100000:
                        fail("xml_limit")
                else:
                    depth -= 1
        except (ET.ParseError, ValueError, LookupError):
            fail("invalid_archive")
        if root is None:
            fail("invalid_archive")
        return root


def directory_preflight(data, maximum):
    if data[:4] not in (b"PK\x03\x04", b"PK\x05\x06"):
        fail("invalid_archive" if data.startswith(b"PK") else "unsupported_format")
    # Bound the central-directory row count BEFORE ZipFile allocates ZipInfo rows.
    pos = data.rfind(b"PK\x05\x06", max(0, len(data)-65557))
    if pos < 0 or pos+22 > len(data):
        fail("invalid_archive")
    end = data[pos:pos+22]
    number = lambda a, b: int.from_bytes(end[a:b], "little")
    if pos+22+number(20, 22) != len(data) or number(4, 6) or number(6, 8) or number(8, 10) != number(10, 12):
        fail("invalid_archive")
    count, size, start = number(10, 12), number(12, 16), number(16, 20)
    if count > maximum or size == 0xffffffff or start == 0xffffffff:
        fail("archive_limit")
    if start+size != pos:
        fail("invalid_archive")
    if (count and data[:4] != b"PK\x03\x04") or (not count and start):
        fail("invalid_archive")
    cursor = start
    rows = 0
    while cursor < pos:
        header = data[cursor:cursor+46]
        if len(header) != 46 or header[:4] != b"PK\x01\x02":
            fail("invalid_archive")
        if int.from_bytes(header[34:36], "little"):
            fail("invalid_archive")
        lengths = [int.from_bytes(header[i:i+2], "little") for i in (28, 30, 32)]
        if lengths[0] > 4096 or b"\x00" in data[cursor+46:cursor+46+lengths[0]]:
            fail("unsafe_archive")
        cursor += 46 + sum(lengths)
        rows += 1
        if rows > maximum:
            fail("archive_limit")
    if cursor != pos or rows != count:
        fail("invalid_archive")


class Archive:
    def __init__(self, data, budget, warnings):
        directory_preflight(data, budget.config["max_entries"])
        self.budget, self.warnings = budget, warnings
        self.zip = zipfile.ZipFile(io.BytesIO(data))
        self.entries = {}
        seen = set()
        for info in self.zip.infolist():
            name = safe_name(info.orig_filename)
            key = name.rstrip("/").casefold()
            if key in seen:
                fail("unsafe_archive")
            seen.add(key)
            mode = stat.S_IFMT(info.external_attr >> 16)
            if mode not in (0, stat.S_IFREG, stat.S_IFDIR) or (mode == stat.S_IFDIR and not info.is_dir()):
                fail("unsafe_archive")
            if info.external_attr & 8 or info.flag_bits & (1 | 64):
                fail("unsafe_archive")
            if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                fail("unsupported_format")
            if (info.file_size > budget.config["max_member_bytes"] or
                    (info.file_size > 0 and info.compress_size == 0) or
                    info.file_size > info.compress_size*200):
                fail("archive_limit")
            budget.declared += info.file_size
            if budget.declared > budget.config["max_uncompressed_bytes"]:
                fail("archive_limit")
            if not info.flag_bits & 0x800 and any(ord(c) > 127 for c in name):
                warn(warnings, "Non-UTF8 ZIP member names are reported as observed; no GBK guess was made.")
            self.entries[name] = info

    def read(self, name, xml=False):
        info = self.entries.get(name)
        if info is None or info.is_dir():
            fail("invalid_member")
        cap = min(self.budget.config["max_member_bytes"], 16*MIB if xml else self.budget.config["max_member_bytes"])
        chunks, size = [], 0
        with self.zip.open(info) as stream:
            while True:
                remaining = min(cap-size, self.budget.config["max_uncompressed_bytes"]-self.budget.read)
                chunk = stream.read(min(65536, remaining+1))
                if not chunk:
                    break
                size += len(chunk)
                self.budget.read += len(chunk)
                if size > cap or self.budget.read > self.budget.config["max_uncompressed_bytes"]:
                    fail("archive_limit")
                chunks.append(chunk)
        if size != info.file_size:
            fail("invalid_archive")
        return b"".join(chunks)

    def xml(self, name):
        return self.budget.xml(self.read(name, xml=True))

    def kind(self):
        word, excel = "word/document.xml" in self.entries, "xl/workbook.xml" in self.entries
        if word and excel:
            fail("unsupported_format")
        return "docx" if word else "xlsx" if excel else "zip"

    def members(self):
        result = []
        for name, info in self.entries.items():
            suffix = PurePosixPath(name).suffix.lower().lstrip(".")
            kind = "directory" if info.is_dir() else suffix if suffix in ("zip", "docx", "xlsx") else "file"
            result.append({"name": name, "bytes": info.file_size, "compressed_bytes": info.compress_size,
                           "kind": kind, "supported": kind in ("zip", "docx", "xlsx")})
        return result

    def office_checks(self):
        names = [name.lower() for name in self.entries]
        if any("vba" in PurePosixPath(name).name for name in names):
            fail("unsupported_format")
        if any(name.startswith("xl/externallinks/") for name in names):
            fail("unsafe_archive")
        if "[Content_Types].xml" in self.entries:
            types = self.xml("[Content_Types].xml")
            if any("macroenabled" in str(node.attrib).lower() or "vbaproject" in str(node.attrib).lower() for node in types.iter()):
                fail("unsupported_format")


def local(tag):
    return tag.rsplit("}", 1)[-1]


def office_namespace(root, family, root_name):
    uris = ("http://schemas.openxmlformats.org/"+family+"/2006/main",
            "http://purl.oclc.org/ooxml/"+family+"/main")
    for uri in uris:
        prefix = "{"+uri+"}"
        if root.tag == prefix+root_name:
            return prefix
    fail("invalid_archive")


def page(items, config, warnings):
    total, offset, limit = len(items), config["offset"], config["limit"]
    if offset > total:
        fail("invalid_input")
    blocks, remaining, cut = [], config["max_chars"], False
    for locator, text in items[offset:offset+limit]:
        if len(text) > remaining:
            blocks.append({"locator": locator, "text": text[:remaining]})
            cut = True
            warn(warnings, "Text character limit reached; next_offset repeats the partial block. Increase max_chars to read more.")
            break
        blocks.append({"locator": locator, "text": text})
        remaining -= len(text)
    following = offset+len(blocks)-(1 if cut else 0)
    return blocks, {"offset": offset, "limit": limit, "returned": len(blocks), "total": total,
                    "next_offset": following if following < total else None, "truncated": cut or following < total}


def docx(archive, warnings):
    root = archive.xml("word/document.xml")
    prefix = office_namespace(root, "wordprocessingml", "document")
    paragraphs = []

    def visit(node, deleted=False):
        deleted = deleted or node.tag in (prefix+"del", prefix+"moveFrom")
        if deleted or node.tag == prefix+"delText":
            warn(warnings, "Deleted revision text was excluded from body text.")
        if node.tag in (prefix+"instrText", prefix+"fldChar", prefix+"fldSimple"):
            warn(warnings, "Field instructions were not executed; instrText was excluded.")
        if node.tag == prefix+"p":
            paragraphs.append((node, deleted))
            if len(paragraphs) > 6000:
                fail("xml_limit")
        for child in node:
            visit(child, deleted)

    def text(node, top=True):
        tag = node.tag[len(prefix):] if node.tag.startswith(prefix) else ""
        if tag in ("del", "moveFrom", "delText", "instrText") or (tag == "p" and not top):
            return ""
        if tag == "t":
            return node.text or ""
        if tag == "tab":
            return "\t"
        if tag in ("br", "cr"):
            return "\n"
        return "".join(text(child, False) for child in node)

    body = next((n for n in root if n.tag == prefix+"body"), None)
    if body is None:
        fail("invalid_archive")
    visit(body)
    warn(warnings, "Headers, footers, footnotes, endnotes and comments were not read; page numbers were not inferred.")
    if any(name.startswith("word/media/") for name in archive.entries) or any(local(n.tag) in ("drawing", "pict") for n in root.iter()):
        warn(warnings, "Embedded images were not read; no OCR was performed.")
    if any(name.startswith("word/embeddings/") for name in archive.entries) or any(local(n.tag) == "object" for n in root.iter()):
        warn(warnings, "Embedded objects were not read, decoded or executed.")
    return [("word/document.xml#P"+str(i+1), "" if deleted else text(p))
            for i, (p, deleted) in enumerate(paragraphs)]


def relation_target(value, source_part):
    # A single /xl/ prefix is an OOXML package-root part, not a filesystem path.
    absolute_part = value.startswith("/xl/")
    checked = value[1:] if absolute_part else value
    safe_name(checked)
    if any(c in checked for c in ("%", "?", "#")):
        fail("unsafe_archive")
    target = checked if absolute_part else str(PurePosixPath(source_part).parent / checked)
    if not target.startswith("xl/"):
        fail("unsafe_archive")
    return target


def relationships(archive, part, source_part):
    root = archive.xml(part)
    result = {}
    if root.tag != "{http://schemas.openxmlformats.org/package/2006/relationships}Relationships":
        fail("invalid_archive")
    for relation in root:
        if local(relation.tag) != "Relationship":
            continue
        rid, target = relation.get("Id"), relation.get("Target")
        if not rid or rid in result or not target:
            fail("invalid_archive")
        if relation.get("TargetMode", "Internal") != "Internal":
            fail("unsafe_archive")
        result[rid] = (relation_target(target, source_part), relation.get("Type", ""))
    return result


def rich_text(node):
    if local(node.tag) == "rPh":
        return ""
    if local(node.tag) == "t":
        return node.text or ""
    return "".join(rich_text(child) for child in node)


def xlsx(archive, sheet, warnings):
    workbook = archive.xml("xl/workbook.xml")
    prefix = office_namespace(workbook, "spreadsheetml", "workbook")
    if any(local(n.tag) == "externalReference" for n in workbook.iter()):
        fail("unsafe_archive")
    rels = relationships(archive, "xl/_rels/workbook.xml.rels", "xl/workbook.xml")
    sheets, targets, seen = [], {}, set()
    for node in workbook.iter():
        if node.tag != prefix+"sheet":
            continue
        name = node.get("name")
        rid = next((v for k, v in node.attrib.items() if k.endswith("}id")), None)
        if not name or len(name) > 512 or name.casefold() in seen or rid not in rels:
            fail("invalid_archive")
        seen.add(name.casefold())
        sheets.append(name)
        targets[name] = rels[rid]
    if not sheets:
        fail("invalid_archive")
    selected = sheets[0] if sheet is None else sheet
    if selected not in targets:
        fail("invalid_member")
    target, relation_type = targets[selected]
    if relation_type not in ("http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet",
                             "http://purl.oclc.org/ooxml/officeDocument/relationships/worksheet"):
        fail("unsupported_format")
    root = archive.xml(target)
    if root.tag != prefix+"worksheet":
        fail("invalid_archive")
    sidecar = str(PurePosixPath(target).parent / "_rels" / (PurePosixPath(target).name+".rels"))
    if sidecar in archive.entries:
        relationships(archive, sidecar, target)
    cells = [n for n in root.iter() if n.tag == prefix+"c"]
    if len(cells) > 50000:
        fail("xml_limit")
    shared = []
    if any(n.get("t") == "s" for n in cells):
        shared_root = archive.xml("xl/sharedStrings.xml")
        if shared_root.tag != prefix+"sst":
            fail("invalid_archive")
        shared = [rich_text(n) for n in shared_root if local(n.tag) == "si"]
    quoted = selected if re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", selected) else "'"+selected.replace("'", "''")+"'"
    rows, refs = [], set()
    for node in cells:
        ref = node.get("r", "")
        match = re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]{0,6})", ref)
        if not match or ref in refs:
            fail("invalid_archive")
        column = 0
        for letter in match[1]:
            column = column*26+ord(letter)-64
        if column > 16384 or int(match[2]) > 1048576:
            fail("invalid_archive")
        refs.add(ref)
        children = {c.tag[len(prefix):]: c for c in node if c.tag.startswith(prefix)}
        formula, value = children.get("f"), children.get("v")
        raw = "" if value is None else value.text or ""
        cell_type = node.get("t", "n")
        if formula is not None:
            text = "="+(formula.text or "")
            warn(warnings, "Formulas are raw instructions only and were never calculated; cached formula values were omitted.")
            if not formula.text:
                warn(warnings, "Shared or array formula references were not expanded.")
        elif cell_type == "s":
            if not re.fullmatch(r"[0-9]+", raw) or len(raw) > 8 or int(raw) >= len(shared):
                fail("invalid_archive")
            text = shared[int(raw)]
        elif cell_type == "inlineStr":
            text = rich_text(children["is"]) if "is" in children else ""
        elif cell_type == "b":
            if raw not in ("0", "1"):
                fail("invalid_archive")
            text = "true" if raw == "1" else "false"
        elif cell_type in ("n", "str", "e", "d"):
            text = raw
        else:
            fail("unsupported_format")
        rows.append((quoted+"!"+ref, text))
    warn(warnings, "Numeric and date serial values were preserved as strings; styles and dates were not inferred.")
    if len(sheets) > 1:
        warn(warnings, "Only the selected worksheet was read; coverage counts its cells, including empty cells.")
    return rows, sheets


def parse(request):
    config, data, chain, sheet = arguments(request)
    warnings, budget = [], Budget(config)
    archive = Archive(data, budget, warnings)
    for name in chain:
        if archive.kind() != "zip":
            fail("invalid_member")
        if PurePosixPath(name).suffix.lower() in (".xlsm", ".docm", ".xltm", ".dotm"):
            fail("unsupported_format")
        selected = archive.read(name)
        archive.zip.close()
        data, archive = selected, Archive(selected, budget, warnings)
    kind = archive.kind()
    members, sheets = archive.members(), []
    if kind == "zip":
        if sheet is not None:
            fail("invalid_member")
        if config["offset"] > len(members):
            fail("invalid_input")
        total, offset, limit = len(members), config["offset"], config["limit"]
        members = members[offset:offset+limit]
        following = offset+len(members)
        blocks = []
        coverage = {"offset": offset, "limit": limit, "returned": len(members), "total": total,
                    "next_offset": following if following < total else None, "truncated": following < total}
        warn(warnings, "ZIP listing only; member kinds are filename hints and unselected payloads were not read.")
    else:
        archive.office_checks()
        if kind == "docx":
            if sheet is not None:
                fail("invalid_member")
            items = docx(archive, warnings)
        else:
            items, sheets = xlsx(archive, sheet, warnings)
        blocks, coverage = page(items, config, warnings)
    archive.zip.close()
    return {"kind": kind, "sha256": hashlib.sha256(data).hexdigest(), "members": members,
            "member_path": chain, "blocks": blocks, "sheets": sheets, "coverage": coverage, "warnings": warnings}


def main():
    if sys.platform.startswith("linux"):
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (256*MIB, 256*MIB))
        resource.setrlimit(resource.RLIMIT_CPU, (10, 10))
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        # Bound JSON before decoding its base64 source; do not read paths or argv.
        cap = 4*((8*MIB+2)//3)+16384
        raw = sys.stdin.buffer.read(cap+1)
        if len(raw) > cap:
            fail("invalid_input")
        try:
            request = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeError):
            fail("invalid_input")
        result = parse(request)
    except Refused as error:
        result = {"error": {"code": error.code, "message": MESSAGES[error.code]}}
    except (zipfile.BadZipFile, zipfile.LargeZipFile, EOFError, RuntimeError, OSError, ValueError, UnicodeError, RecursionError, KeyError, OverflowError):
        result = {"error": {"code": "invalid_archive", "message": MESSAGES["invalid_archive"]}}
    except Exception:
        result = {"error": {"code": "invalid_archive", "message": MESSAGES["invalid_archive"]}}
    output = (json.dumps(result, ensure_ascii=True, separators=(",", ":"))+"\n").encode("ascii")
    if len(output) > 2*MIB:
        result = {"error": {"code": "archive_limit", "message": MESSAGES["archive_limit"]}}
        output = (json.dumps(result)+"\n").encode("ascii")
    sys.stdout.buffer.write(output)
    return 1 if "error" in result else 0


if __name__ == "__main__":
    sys.exit(main())
