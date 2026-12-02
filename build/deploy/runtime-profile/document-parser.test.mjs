import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

// No discovery, installation, files, networking, shell, or external ZIP package.
const python = process.env.POLICY_DOC_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const worker = fileURLToPath(new URL('./document-parser.py', import.meta.url));
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(data) {
  let value = 0xffffffff;
  for (const byte of data) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
function zip(entries = []) {
  const payloads = [], directory = []; let offset = 0;
  for (const entry of entries) {
    const name = Buffer.isBuffer(entry.name) ? entry.name : Buffer.from(entry.name);
    const source = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? '');
    const method = entry.method ?? 0, compressed = method === 8 ? deflateRawSync(source) : source;
    const flags = entry.flags ?? 0x800, crc = entry.crc ?? crc32(source);
    const plainSize = entry.size ?? source.length, compressedSize = entry.compressedSize ?? compressed.length;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressedSize, 18); local.writeUInt32LE(plainSize, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x314, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(flags, 8); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressedSize, 20); central.writeUInt32LE(plainSize, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(entry.attributes ?? (0o100644 * 65536), 38); central.writeUInt32LE(offset, 42);
    payloads.push(local, name, compressed); directory.push(central, name); offset += local.length + name.length + compressed.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...payloads, central, end]);
}
function invoke(data, args = {}, raw) {
  const result = spawnSync(python, ['-I', '-B', worker], {
    input: raw ?? JSON.stringify({ data_base64: data.toString('base64'), ...args }),
    encoding: 'utf8', shell: false, windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024,
  });
  assert.ifError(result.error); assert.equal(result.signal, null); assert.equal(result.stderr, '');
  assert(result.status === 0 || result.status === 1, 'worker must terminate with a bounded JSON result');
  const output = JSON.parse(result.stdout);
  assert.equal(Boolean(output.error), result.status === 1);
  if (output.error) {
    assert.deepEqual(Object.keys(output), ['error']);
    assert.match(output.error.message, /^[A-Za-z ,;.-]+$/);
  }
  return output;
}
const error = (data, code, args, raw) => assert.equal(invoke(data, args, raw).error?.code, code);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const wordXml = body => '<w:document xmlns:w="' + W + '"><w:body>' + body + '</w:body></w:document>';
const paragraph = text => '<w:p><w:r><w:t xml:space="preserve">' + text + '</w:t></w:r></w:p>';
const docx = (body, extra = []) => zip([{ name: 'word/document.xml', data: wordXml(body) }, ...extra]);
function workbook(cells, options = {}) {
  const names = options.names ?? ['Sheet1'];
  const book = '<workbook xmlns="' + S + '" xmlns:r="' + R + '"><sheets>' + names.map((name, i) => '<sheet name="' + name + '" sheetId="' + (i + 1) + '" r:id="rId' + i + '"/>').join('') + '</sheets></workbook>';
  const relations = '<Relationships xmlns="' + PKG + '">' + names.map((_, i) => '<Relationship Id="rId' + i + '" Type="' + R + '/worksheet" Target="' + (options.target ?? 'worksheets/sheet' + (i + 1) + '.xml') + '"' + (options.external ? ' TargetMode="External"' : '') + '/>').join('') + '</Relationships>';
  return zip([{ name: 'xl/workbook.xml', data: book }, { name: 'xl/_rels/workbook.xml.rels', data: relations },
    ...names.map((_, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: '<worksheet xmlns="' + S + '"><sheetData><row r="1">' + cells + '</row></sheetData></worksheet>' })), ...(options.extra ?? [])]);
}

test('ZIP lists only paged members, selected digest, and empty archive coverage', () => {
  const data = zip([{ name: '中文.docx', data: 'unselected payload' }, { name: 'sub.zip', data: 'not opened' }, { name: 'a.txt', data: 'x' }]);
  const result = invoke(data, { offset: 1, limit: 1 });
  assert.equal(result.kind, 'zip'); assert.deepEqual(result.blocks, []); assert.equal(result.members[0].name, 'sub.zip');
  assert.equal(result.members[0].kind, 'zip'); assert.equal(result.sha256, createHash('sha256').update(data).digest('hex'));
  assert.deepEqual(result.coverage, { offset: 1, limit: 1, returned: 1, total: 3, next_offset: 2, truncated: true });
  assert.deepEqual(invoke(zip()).coverage, { offset: 0, limit: 100, returned: 0, total: 0, next_offset: null, truncated: false });
});

test('DOCX preserves spaces, Unicode, tabs, breaks, table order and empty paragraph indexes', () => {
  const body = paragraph('  保留 😀  ') + '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:cr/></w:r></w:p>' + '<w:p/>' + '<w:tbl><w:tr><w:tc>' + paragraph('table') + '</w:tc></w:tr></w:tbl>';
  const result = invoke(docx(body));
  assert.equal(result.kind, 'docx'); assert.deepEqual(result.blocks.map(n => n.text), ['  保留 😀  ', 'A\tB\n\n', '', 'table']);
  assert.deepEqual(result.blocks.map(n => n.locator), [1, 2, 3, 4].map(n => 'word/document.xml#P' + n));
  assert.match(result.warnings.join(' '), /footnotes/);
});

test('DOCX pagination counts all paragraphs and reports resumable character cuts', () => {
  const data = docx(paragraph('first') + '<w:p/>' + paragraph('second') + paragraph('last'));
  const page = invoke(data, { offset: 1, limit: 2 });
  assert.deepEqual(page.blocks.map(n => n.text), ['', 'second']); assert.equal(page.coverage.total, 4); assert.equal(page.coverage.next_offset, 3);
  const cut = invoke(data, { offset: 2, max_chars: 3 });
  assert.deepEqual(cut.blocks, [{ locator: 'word/document.xml#P3', text: 'sec' }]);
  assert.equal(cut.coverage.next_offset, 2); assert.equal(cut.coverage.truncated, true); assert.match(cut.warnings.join(' '), /partial block/);
  assert.deepEqual(invoke(data, { offset: 4 }).blocks, []);
});

test('DOCX excludes field instructions and deleted text, and reports ignored embedded assets', () => {
  const body = '<w:p><w:r><w:t>visible</w:t><w:instrText>DO NOT EXECUTE</w:instrText></w:r><w:del><w:r><w:t>deleted</w:t></w:r></w:del><w:r><w:t> retained</w:t></w:r></w:p>';
  const result = invoke(docx(body, [{ name: 'word/media/a.png', data: 'not decoded' }, { name: 'word/embeddings/object.bin', data: 'not executed' }]));
  assert.equal(result.blocks[0].text, 'visible retained');
  for (const word of ['Field instructions', 'Deleted', 'no OCR', 'Embedded objects']) assert(result.warnings.some(v => v.includes(word)));
  const deletedParagraph = invoke(docx('<w:del>' + paragraph('hidden') + '</w:del>' + paragraph('retained')));
  assert.deepEqual(deletedParagraph.blocks, [{ locator: 'word/document.xml#P1', text: '' }, { locator: 'word/document.xml#P2', text: 'retained' }]);
});

test('XLSX preserves shared rich text, inline spaces, boolean, raw numeric codes and formulas', () => {
  const cells = '<c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t xml:space="preserve">  inline  </t></is></c><c r="C1" t="b"><v>1</v></c><c r="D1"><v>00123</v></c><c r="E1"><f>WEBSERVICE(&quot;https://invalid.test&quot;)</f><v>cached private value</v></c><c r="F1"/>';
  const data = workbook(cells, { extra: [{ name: 'xl/sharedStrings.xml', data: '<sst xmlns="' + S + '"><si><r><t>  A</t></r><r><t>中 </t></r></si></sst>' }] });
  const result = invoke(data);
  assert.equal(result.kind, 'xlsx'); assert.deepEqual(result.sheets, ['Sheet1']);
  assert.deepEqual(result.blocks.map(n => n.text), ['  A中 ', '  inline  ', 'true', '00123', '=WEBSERVICE("https://invalid.test")', '']);
  assert.equal(result.blocks[4].locator, 'Sheet1!E1'); assert(!JSON.stringify(result).includes('cached private value'));
  assert.match(result.warnings.join(' '), /never calculated/); assert.match(result.warnings.join(' '), /serial/);
});

test('XLSX supports exact sheet selection, quoting spaces/apostrophes and cell pagination', () => {
  const data = workbook('<c r="A1" t="str"><v>001</v></c><c r="B1" t="b"><v>0</v></c>', { names: ['First', "my sheet's"] });
  const result = invoke(data, { sheet: "my sheet's", offset: 1, limit: 1 });
  assert.deepEqual(result.sheets, ['First', "my sheet's"]); assert.equal(result.blocks[0].locator, "'my sheet''s'!B1");
  assert.equal(result.blocks[0].text, 'false'); assert.equal(result.coverage.total, 2); error(data, 'invalid_member', { sheet: 'missing' });
});

test('explicit exact nested selection permits two archive links and hashes selected bytes', () => {
  const document = docx(paragraph('nested')); const inner = zip([{ name: 'policy.docx', data: document }]);
  const outer = zip([{ name: '资料包.zip', data: inner }]);
  const result = invoke(outer, { member_path: ['资料包.zip', 'policy.docx'] });
  assert.equal(result.blocks[0].text, 'nested'); assert.deepEqual(result.member_path, ['资料包.zip', 'policy.docx']);
  assert.equal(result.sha256, createHash('sha256').update(document).digest('hex'));
  error(outer, 'invalid_member', { member_path: ['资料包.zip', 'POLICY.docx'] });
  error(outer, 'invalid_member', { member_path: ['资料包.zip', 'policy.docx', 'word/document.xml'] });
  error(document, 'invalid_member', { member_path: ['word/document.xml'] });
});

test('input rejects paths, unknown keys, malformed base64/JSON and noninteger or excessive limits', () => {
  const data = zip();
  for (const args of [{ path: '/etc/passwd' }, { data_base64: '!!!' }, { offset: -1 }, { offset: true }, { limit: 101 }, { limit: 0 }, { max_chars: 100001 }, { max_bytes: 8388609 }, { sheet: 7 }]) error(data, 'invalid_input', args);
  error(data, 'invalid_input', {}, '{not json'); error(data, 'invalid_input', {}, '[]'); error(data, 'invalid_input', {}, '{}');
  error(docx(paragraph('x')), 'invalid_input', { offset: 9 }); error(data, 'invalid_input', { offset: 1 });
});

test('unsafe names reject traversal, absolute/UNC/drive paths, separators and NUL', () => {
  for (const name of ['../escape', 'a/../b', '/absolute', 'C:/drive', '\\\\host\\share', 'a\\b', 'a//b', 'a/./b', 'nul\0suffix']) error(zip([{ name, data: '' }]), 'unsafe_archive');
  error(zip(), 'unsafe_archive', { member_path: ['../x'] });
});

test('duplicates, case collisions, file-directory aliases, symlinks and special files are refused', () => {
  for (const names of [['a', 'a'], ['file', 'FILE'], ['dir/', 'dir']]) error(zip(names.map(name => ({ name, data: '' }))), 'unsafe_archive');
  for (const mode of [0o120777, 0o010644, 0o060600]) error(zip([{ name: 'special', data: 'target', attributes: mode * 65536 }]), 'unsafe_archive');
});

test('encryption and unsupported compression are refused without reading payloads', () => {
  error(zip([{ name: 'x', data: 'x', flags: 1 }]), 'unsafe_archive');
  error(zip([{ name: 'x', data: 'x', method: 99 }]), 'unsupported_format');
  const badCrc = zip([{ name: 'unselected.txt', data: 'x', crc: 0 }]);
  assert.equal(invoke(badCrc).kind, 'zip', 'generic listing does not decompress or CRC-read payloads');
});

test('declared member/total/entry/source limits and compression ratio apply to unselected entries', () => {
  error(zip([{ name: 'bomb', data: 'x', size: 16777217 }]), 'archive_limit');
  error(zip([{ name: 'ratio', data: 'x'.repeat(100000), method: 8 }]), 'archive_limit');
  error(zip([{ name: 'a', data: 'abcd' }, { name: 'b', data: 'abcd' }]), 'archive_limit', { max_uncompressed_bytes: 7 });
  error(zip([{ name: 'a' }, { name: 'b' }]), 'archive_limit', { max_entries: 1 });
  error(zip(Array.from({ length: 201 }, (_, i) => ({ name: 'e' + i }))), 'archive_limit');
  error(zip(), 'archive_limit', { max_bytes: 1 });
});

test('nested archives share declared decompression budget and selected payload CRC validation', () => {
  const child = zip([{ name: 'x', data: 'x'.repeat(100) }]); const data = zip([{ name: 'child.zip', data: child }]);
  error(data, 'archive_limit', { member_path: ['child.zip'], max_uncompressed_bytes: child.length + 50 });
  error(zip([{ name: 'x.zip', data: child, crc: 0 }]), 'invalid_archive', { member_path: ['x.zip'] });
  error(zip([{ name: 'word/document.xml', data: '<document/>', size: 1, crc: 0 }]), 'invalid_archive');
});

test('DOCTYPE and ENTITY declarations are rejected before parse, including UTF-16', () => {
  for (const xml of ['<!DOCTYPE doc [<!ENTITY x "boom">]>' + wordXml(paragraph('&x;')), '<!ENTITY x SYSTEM "file:///private">' + wordXml('')]) error(zip([{ name: 'word/document.xml', data: xml }]), 'xml_limit');
  const xml = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<!DOCTYPE doc>' + wordXml(''), 'utf16le')]);
  error(zip([{ name: 'word/document.xml', data: xml }]), 'xml_limit');
});

test('XML depth/node, paragraph and cell pack limits fail closed', () => {
  error(docx('<w:x>'.repeat(100) + '</w:x>'.repeat(100)), 'xml_limit');
  error(docx('<w:x/>'.repeat(100000)), 'xml_limit');
  error(docx('<w:p/>'.repeat(6001)), 'xml_limit');
  error(workbook(Array.from({ length: 50001 }, (_, i) => '<c r="A' + (i + 1) + '"/>').join('')), 'xml_limit');
});

test('macro-enabled content types and vba parts are refused without evaluating anything', () => {
  error(docx(paragraph('x'), [{ name: 'word/vbaProject.bin', data: 'opaque' }]), 'unsupported_format');
  error(workbook('', { extra: [{ name: 'xl/vbaProject.bin', data: 'opaque' }] }), 'unsupported_format');
  error(workbook('', { extra: [{ name: '[Content_Types].xml', data: '<Types><Override ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>' }] }), 'unsupported_format');
  error(zip([{ name: 'macro.xlsm', data: workbook('') }]), 'unsupported_format', { member_path: ['macro.xlsm'] });
});

test('external and unsafe relative XLSX relationship targets are refused', () => {
  const rootPart = invoke(workbook('<c r="A1" t="str"><v>root target</v></c>', { target: '/xl/worksheets/sheet1.xml' }));
  assert.deepEqual(rootPart.blocks, [{ locator: 'Sheet1!A1', text: 'root target' }]);
  for (const options of [{ external: true, target: 'https://external.invalid/sheet' }, { target: '../escape' }, { target: '//xl/worksheets/sheet1.xml' }, { target: '/word/escape.xml' }, { target: '/xl/../escape.xml' }, { target: 'worksheets/%2e%2e/escape' }, { target: 'worksheets/sheet1.xml#fragment' }]) error(workbook('', options), 'unsafe_archive');
  error(workbook('', { extra: [{ name: 'xl/externalLinks/externalLink1.xml', data: 'unread' }] }), 'unsafe_archive');
  const relations = '<Relationships xmlns="' + PKG + '"><Relationship Id="rLink" Type="' + R + '/hyperlink" Target="https://external.invalid/" TargetMode="External"/></Relationships>';
  error(workbook('', { extra: [{ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: relations }] }), 'unsafe_archive');
});

test('invalid shared indexes, cell locators, malformed archives and mismatched XML are safe errors', () => {
  error(workbook('<c r="A1" t="s"><v>99</v></c>', { extra: [{ name: 'xl/sharedStrings.xml', data: '<sst/>' }] }), 'invalid_archive');
  for (const cells of ['<c r="A0"/>', '<c r="XFE1"/>', '<c r="A1048577"/>', '<c r="A1"/><c r="A1"/>']) error(workbook(cells), 'invalid_archive');
  const data = docx(paragraph('x')); error(data.subarray(0, data.length - 1), 'invalid_archive');
  error(zip([{ name: 'word/document.xml', data: '<wrong/>' }]), 'invalid_archive');
  error(zip([{ name: 'word/document.xml', data: '<broken' }]), 'invalid_archive');
  error(zip([{ name: 'word/document.xml', data: '<document><body><p><t>fake</t></p></body></document>' }]), 'invalid_archive');
  error(Buffer.from('legacy binary or plain text'), 'unsupported_format');
});

test('non-UTF8 member names remain observed rather than being guessed as GBK', () => {
  const data = zip([{ name: Buffer.from([0xb2, 0xe2, 0x2e, 0x7a, 0x69, 0x70]), data: 'opaque', flags: 0 }]);
  const result = invoke(data); assert.match(result.warnings.join(' '), /no GBK guess/);
  assert.notEqual(result.members[0].name, '测.zip'); assert.equal(result.blocks.length, 0);
});
