#!/usr/bin/env python3
"""Deterministic, offline public distribution; never modify acquisition/prod inputs.

Run with Python 3.10+: export_public_data.py [--check] [--root REPOSITORY].
--check rebuilds byte-for-byte when original datasets exist. In a public-only
checkout it verifies the committed manifest and invariants, and reports that
weaker mode explicitly. --require-originals forbids the public-only fallback.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import ipaddress
import json
from pathlib import Path, PurePosixPath
import re
import sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
BASE = Path("build/data/guangdong")
DATASETS = {"gd-2024-annual": (1757, 88), "gd-2026-observed": (1752, 88)}
TOP_KEYS = set("dataset_id name as_of fetched_at authority source_url expected status summary evidence gaps nodes sources policy_links".split())
NODE_KEYS = set("area_id parent_id name level kind is_administrative city_name county_name service_code aliases verification evidence gaps".split())
SOURCE_KEYS = set("source_id area_id name kind url discovered_from check_status http_status title checked_at service_code gaps".split())
EVIDENCE_KEYS = set("url title sha256 as_of locator".split())
COUNT_KEYS = "province city county township town rural_township ethnic_township street".split()
DISCOVERY_FILES = {"sources-rows.json", "province-seed.json", "summary.json", "schema-summary.json"}
ARCHIVE_DIRS = {"raw-official", "raw-service-directory", "change-evidence"}
HEX = re.compile(r"^[0-9a-f]{64}$")
PRIVATE_IP = re.compile(r"(?<![0-9])(?:192\.168\.\d{1,3}\.\d{1,3}|43\.160\.221\.28)(?![0-9])")
DRIVE = re.compile(r"(?i)(?<![a-z0-9])[a-z]:[\\/]")
UUID = re.compile(r"(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b")
BUSINESS_ID = re.compile(r"(?i)pub-policy-|pub-[0-9a-f]{8}-[0-9a-f-]{27,}")
PRIVATE_RELATIVE = re.compile(r"(?i)(?:^|[\\/])(?:build[\\/]docs|builddeploystools|private|deployment|deployments)(?:[\\/]|$)")
LOCAL_KEYS = {"local_path", "local_origin", "private_path", "deployment_path", "report_path"}
PUBLIC_NOTICE = (
    "Public distribution: a fresh import has 0 mapped public publications, "
    "0 mapped policy items and 0 research-context areas; no private business results are included. "
    "The original reference to 2 publications was prior local acceptance only and is not included. "
    "公开派生包全新导入的公开发表/政策映射/研究语境地区均为0；不含私有业务成果。"
    "原件所述2条关联仅属过去本地验收，不随公开包分发，也不计公开覆盖。"
)
README = """# Guangdong public data distribution / 广东公开数据分发

Two import-compatible datasets keep the original dataset IDs, node IDs, nodes,
sources, evidence, observation dates, counts and change ledger unchanged.
Only derived metadata and distribution notices are adjusted; policy_links is empty.
A fresh import has **0 public-policy mappings** and includes **no private business results**.
The original reference to 2 publications was prior local acceptance only, not included here.

- 2024: 1,757 administrative nodes + 88 non-administrative observations; historical reconciled snapshot.
- 2026: 1,752 administrative nodes + 88 non-administrative observations; partial, not a certified current register.
- A registered source is not a researched policy or proof of local applicability.
- File SHA-256, original-input hashes and distinct derived public datahashes are in [manifest.json](<manifest.json>).
- Original input hashes identify an archive; they do not publish its local path or private records.
- Raw official/service/change evidence remains outside this four-file directory.
  Source-discovery publishes only rows/seed/summary/schema-summary indexes; indexed raw/decoded HTML is not all included.
- Government content rights remain with the relevant authorities; no project license is granted over it.
- Archived HTML/scripts are untrusted evidence: do not execute them.

公开包仅含本说明、清单与两份JSON，不生成ZIP/重复CSV。名录完整性、来源登记和政策研究互不等同。
2024完整历史逐名名册、2025统计汇总和2026部分观察不能混同；88条功能区/服务单位不计法定行政分母。
源网页/图片、视觉转录、TLS限制及未随包原件说明见 [data provenance](<../../../../docs/data-provenance.md>)。

Rebuild locally: `python scripts/release/export_public_data.py`
Read-only check: `python scripts/release/export_public_data.py --check`
A public-only checkout verifies committed integrity, not a reconstruction of omitted private originals.
"""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def encode(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def canonical(value: object) -> object:
    """Match the import validator: object keys sorted by UTF-16 code units."""
    if isinstance(value, dict):
        return {k: canonical(value[k]) for k in sorted(value, key=lambda s: s.encode("utf-16-be"))}
    if isinstance(value, list):
        return [canonical(v) for v in value]
    require(not isinstance(value, float), "Float requires explicit JS-canonical number handling")
    return value


def canonical_hash(value: object) -> str:
    return sha(json.dumps(canonical(value), ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8"))


def datahash(dataset: dict) -> str:
    value = dict(dataset)
    value["nodes"] = sorted(dataset["nodes"], key=lambda row: row["area_id"])
    value["sources"] = sorted(dataset["sources"], key=lambda row: row["source_id"])
    value["policy_links"] = sorted(dataset["policy_links"], key=lambda row: json.dumps(
        [row["public_id"], row["policy_id"], row["area_id"], row["relation"]], separators=(",", ":")))
    return canonical_hash(value)


def strings(value: object, path: str = "$"):
    if isinstance(value, str):
        yield path, value
    elif isinstance(value, dict):
        for key, child in value.items():
            yield path + ".<key>", key
            yield from strings(child, path + "." + key)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from strings(child, f"{path}[{index}]")


def unsafe(text: str) -> bool:
    return bool(PRIVATE_IP.search(text) or DRIVE.search(text) or PRIVATE_RELATIVE.search(text))


def public_scan(value: object) -> dict:
    seen = 0
    official_url_uuids = 0
    for path, text in strings(value):
        seen += 1
        require(not unsafe(text), "Private host/path marker at " + path)
        require(not BUSINESS_ID.search(text), "Private publication/policy identifier at " + path)
        if UUID.search(text):
            # Government URL query values are preserved source bytes, not business IDs.
            government_url(text)
            official_url_uuids += len(UUID.findall(text))
    return {"strings_checked": seen, "private_host_path_hits": 0,
            "business_identifier_hits": 0, "preserved_official_url_uuid_occurrences": official_url_uuids}


def government_url(value: str) -> None:
    u = urlsplit(value)
    require(u.scheme in {"http", "https"} and bool(u.hostname) and not u.username and not u.password, "Invalid public source URL")
    host = u.hostname.lower()
    require(host.endswith(".gov.cn"), "Source URL is not on a government domain: " + host)
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return
    raise ValueError("Source URL uses a numeric host")


def scrub_metadata(value: object) -> tuple[object, int]:
    """Only remove derived path fields; never rewrite a quote, URL or raw file."""
    removed = 0
    if isinstance(value, dict):
        result = {}
        for key, child in value.items():
            if key in LOCAL_KEYS or unsafe(key) or (key.endswith("_path") and isinstance(child, str) and unsafe(child)):
                removed += 1
                continue
            result[key], count = scrub_metadata(child)
            removed += count
        return result, removed
    if isinstance(value, list):
        result = []
        for child in value:
            item, count = scrub_metadata(child)
            result.append(item)
            removed += count
        return result, removed
    return value, 0


def archive_inputs(root: Path, inputs: dict) -> tuple[dict, list]:
    mapped, availability = {}, []
    for index, (old_path, digest) in enumerate(inputs.items(), 1):
        require(isinstance(digest, str) and bool(HEX.fullmatch(digest)), "Invalid original input hash")
        name = old_path.replace("\\", "/")
        if name.startswith("data/guangdong/"):
            name = "build/" + name
        parts = PurePosixPath(name).parts
        allowed = (name.startswith(BASE.as_posix() + "/") and ".." not in parts and not unsafe(name)
                   and len(parts) >= 5 and (parts[3] in ARCHIVE_DIRS or
                       (parts[3] == "source-discovery" and len(parts) == 5 and parts[4] in DISCOVERY_FILES)))
        if not allowed:
            label = f"archived-input-{index}"
            mapped[label] = digest
            availability.append({"reference": label, "sha256": digest, "status": "archived_not_included"})
            continue
        target = root / name
        present = target.is_file()
        if present:
            require(sha(target.read_bytes()) == digest, "Archived input hash mismatch: " + name)
        require(name not in mapped, "Duplicate mapped archive reference")
        mapped[name] = digest
        availability.append({"reference": name, "sha256": digest,
                             "status": "included" if present else "archived_not_included"})
    return mapped, availability


def counts_for(dataset: dict) -> dict:
    counts = dict.fromkeys(COUNT_KEYS + ["non_admin"], 0)
    for node in dataset["nodes"]:
        if not node["is_administrative"]:
            counts["non_admin"] += 1
        elif node["level"] < 4:
            counts[{1: "province", 2: "city", 3: "county"}[node["level"]]] += 1
        else:
            counts["township"] += 1
            counts[{"town": "town", "township": "rural_township", "ethnic_township": "ethnic_township", "street": "street"}[node["kind"]]] += 1
    return counts


def validate_public(dataset: dict) -> dict:
    require(set(dataset) == TOP_KEYS, "Unexpected/missing public top-level keys")
    identifier = dataset["dataset_id"]
    require(identifier in DATASETS, "Unexpected dataset ID")
    require(dataset["policy_links"] == [], "Policy links must be empty")
    government_url(dataset["source_url"])
    require(isinstance(dataset["summary"], dict), "Invalid summary")
    research = dataset["summary"]["research_coverage"]
    for key in ("mapped_existing_publications", "mapped_policy_items", "research_context_areas"):
        require(research[key] == 0, "Nonzero public research coverage")
    require(PUBLIC_NOTICE in research["notice"], "Public import notice is missing")
    nodes = {n["area_id"]: n for n in dataset["nodes"]}
    require(len(nodes) == len(dataset["nodes"]), "Duplicate node ID")
    for node in nodes.values():
        require(set(node) == NODE_KEYS, "Unexpected/missing node keys")
        parent = node["parent_id"]
        require(parent is None or parent in nodes, "Orphan node")
        require(parent is None or nodes[parent]["level"] < node["level"], "Invalid parent level/cycle")
        require(node["is_administrative"] != (node["kind"] in {"functional_area", "service_unit"}), "Administrative kind mismatch")
    source_ids = set()
    for source in dataset["sources"]:
        require(set(source) == SOURCE_KEYS, "Unexpected/missing source keys")
        require(source["source_id"] not in source_ids, "Duplicate source ID")
        source_ids.add(source["source_id"])
        require(source["area_id"] is None or source["area_id"] in nodes, "Orphan source")
        government_url(source["url"])
        government_url(source["discovered_from"])
    for row in [dataset] + list(nodes.values()):
        for evidence in row["evidence"]:
            require(set(evidence) == EVIDENCE_KEYS, "Unexpected/missing evidence keys")
            government_url(evidence["url"])
            require(evidence["sha256"] is None or HEX.fullmatch(evidence["sha256"]), "Invalid evidence hash")
    counts = counts_for(dataset)
    admin, non_admin = DATASETS[identifier]
    require((len(nodes) - counts["non_admin"], counts["non_admin"]) == (admin, non_admin), "Unexpected administrative/non-administrative counts")
    require(dataset["summary"]["counts"] == counts, "Summary count mismatch")
    require(counts["province"] == 1 and counts["city"] == 21 and counts["county"] == 122, "Unexpected province/city/county counts")
    require(dataset["status"] == ("reconciled" if identifier == "gd-2024-annual" else "partial"), "Snapshot status changed")
    require(dataset["summary"]["current_legal_status_guaranteed"] is False, "Unsupported current legal completeness claim")
    public_scan(dataset)
    return counts


def derive_dataset(root: Path, original: dict) -> tuple[dict, dict]:
    dataset = copy.deepcopy(original)
    dataset["policy_links"] = []
    summary, removed = scrub_metadata(dataset["summary"])
    dataset["summary"] = summary
    mapped, availability = archive_inputs(root, original["summary"]["input_sha256"])
    summary["input_sha256"] = mapped
    summary["input_archive_availability"] = availability
    research = summary["research_coverage"]
    for key in ("mapped_existing_publications", "mapped_policy_items", "research_context_areas"):
        research[key] = 0
    research["notice"] = research["notice"] + " " + PUBLIC_NOTICE
    summary["public_distribution"] = {"derived": True, "original_business_results_included": False,
        "private_policy_results_omitted": True, "stable_dataset_and_node_ids": True,
        "fresh_import_public_policy_mappings": 0, "historical_reference_publications": 2,
        "historical_reference_scope": "Prior local acceptance only; not included in this distribution.",
        "notice": PUBLIC_NOTICE}
    dataset["gaps"] = [
        "未进行对所有县镇政策正文的穷尽研究；本公开派生包仅含可追溯名录/来源入口，不含政策发表或研究成果映射。"
        if "两条已有公开结果的研究语境关联" in gap else gap for gap in original["gaps"]
    ]
    # Protected data and official observation dates cannot be changed by redaction.
    for key in TOP_KEYS - {"summary", "gaps", "policy_links"}:
        require(dataset[key] == original[key], "Protected data changed: " + key)
    for key in original["summary"]:
        if key not in {"research_coverage", "input_sha256"}:
            expected, _ = scrub_metadata(original["summary"][key])
            require(summary[key] == expected, "Unexpected summary change: " + key)
    require(summary["change_ledger"] == original["summary"]["change_ledger"], "Change ledger changed")
    for link in original["policy_links"]:
        for key in ("public_id", "policy_id"):
            require(not any(link[key] in value for _, value in strings(dataset)), "Original business identifier survived")
    counts = validate_public(dataset)
    audit = {"counts": counts, "administrative_nodes": DATASETS[dataset["dataset_id"]][0],
        "non_administrative_nodes": counts["non_admin"], "source_rows": len(dataset["sources"]),
        "policy_links": 0, "derived_path_fields_removed": removed,
        "unchanged": {key: True for key in ("nodes", "sources", "evidence", "as_of", "fetched_at", "expected", "change_ledger")},
        "immutable_row_sha256": {key: canonical_hash(dataset[key]) for key in ("nodes", "sources", "evidence")},
        "scan": public_scan(dataset)}
    return dataset, audit


def build_release(root: Path) -> dict[str, bytes]:
    files, originals, audit = {}, [], {}
    for identifier in DATASETS:
        raw = (root / BASE / "datasets" / (identifier + ".json")).read_bytes()
        original = json.loads(raw)
        require(original["dataset_id"] == identifier, "Original dataset ID mismatch")
        dataset, audit[identifier] = derive_dataset(root, original)
        files[identifier + ".json"] = encode(dataset)
        originals.append({"dataset_id": identifier, "sha256": sha(raw), "bytes": len(raw)})
    files["readme.md"] = README.encode("utf-8")
    manifest = {"schema_version": 1, "kind": "derived_public_distribution",
        "determinism": "UTF-8/LF; no wall-clock generation timestamp; source dates preserved.",
        "source_original_files": originals,
        "source_original_files_included": False, "private_policy_results_omitted": True,
        "original_reference_notice": "2 publications were prior local acceptance references only; not included; fresh-import mapped policy results = 0.",
        "datahash_notice": "Each public datahash is the import-validator canonical hash of a distinct derived distribution, not the original production datahash or file SHA-256.",
        "manifest_self_hash": "Excluded from its own file list; hash this file separately.",
        "files": [{"name": name, "bytes": len(raw), "sha256": sha(raw),
                   **({"datahash": datahash(json.loads(raw))} if name.endswith(".json") else {})}
                  for name, raw in files.items()],
        "datasets": audit}
    public_scan(manifest)
    files["manifest.json"] = encode(manifest)
    return files


def verify_public_only(root: Path, output: Path) -> dict[str, bytes]:
    files = {name: (output / name).read_bytes() for name in list(i + ".json" for i in DATASETS) + ["readme.md", "manifest.json"]}
    manifest = json.loads(files["manifest.json"])
    require(manifest["kind"] == "derived_public_distribution" and manifest["private_policy_results_omitted"] is True, "Invalid distribution manifest")
    public_scan(manifest)
    require(files["readme.md"] == README.encode("utf-8"), "Readme differs from exporter")
    require({row["name"] for row in manifest["files"]} == set(files) - {"manifest.json"}, "Manifest file inventory mismatch")
    for row in manifest["files"]:
        raw = files[row["name"]]
        require((sha(raw), len(raw)) == (row["sha256"], row["bytes"]), "Public file integrity mismatch: " + row["name"])
        if row["name"].endswith(".json"):
            dataset = json.loads(raw)
            counts = validate_public(dataset)
            identifier = dataset["dataset_id"]
            require(datahash(dataset) == row["datahash"], "Public datahash mismatch")
            require(counts == manifest["datasets"][identifier]["counts"], "Manifest count mismatch")
            for key in ("nodes", "sources", "evidence"):
                require(canonical_hash(dataset[key]) == manifest["datasets"][identifier]["immutable_row_sha256"][key], "Immutable row integrity mismatch")
            for entry in dataset["summary"]["input_archive_availability"]:
                if entry["status"] == "included":
                    path = entry["reference"]
                    require(path.startswith(BASE.as_posix() + "/") and ".." not in PurePosixPath(path).parts, "Invalid archive reference")
                    target = root / path
                    require(target.is_file() and sha(target.read_bytes()) == entry["sha256"], "Included archive is missing or changed: " + path)
                else:
                    require(entry["status"] == "archived_not_included", "Invalid archive availability status")
    return files


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--check", action="store_true", help="Read-only exact rebuild comparison, or public-only integrity if originals are omitted")
    parser.add_argument("--require-originals", action="store_true", help="Fail rather than use public-only integrity mode")
    args = parser.parse_args()
    root = args.root.resolve()
    output = root / BASE / "public-release"
    inputs_present = [(root / BASE / "datasets" / (identifier + ".json")).is_file() for identifier in DATASETS]
    mode = "rebuild_byte_compare" if args.check else "export"
    if not all(inputs_present):
        require(args.check and not args.require_originals and not any(inputs_present), "Original datasets missing; no export or partial-input fallback allowed")
        mode = "public_only_integrity_not_original_rebuild"
        files = verify_public_only(root, output)
    else:
        files = build_release(root)
    if output.exists():
        require(output.is_dir(), "Release target is not a directory")
        require(not any(p.is_dir() for p in output.iterdir()), "Unexpected directory in four-file release")
        require({p.name for p in output.iterdir()} <= set(files), "Unexpected file in four-file release; refusing to remove it")
    if args.check:
        require(output.is_dir() and {p.name for p in output.iterdir()} == set(files), "Public release file set differs")
        for name, raw in files.items():
            require((output / name).read_bytes() == raw, "Public release differs: " + name)
    else:
        output.mkdir(parents=True, exist_ok=True)
        for name, raw in files.items():
            target = output / name
            if not target.is_file() or target.read_bytes() != raw:
                target.write_bytes(raw)
    result = {"ok": True, "mode": mode, "original_inputs_modified": False,
        "files": [{"name": name, "bytes": len(raw), "sha256": sha(raw)} for name, raw in files.items()],
        "datasets": json.loads(files["manifest.json"])["datasets"]}
    print(json.dumps(result, ensure_ascii=True, sort_keys=True))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError, KeyError, TypeError) as error:
        print("Public export failed: " + str(error), file=sys.stderr)
        raise SystemExit(1)
