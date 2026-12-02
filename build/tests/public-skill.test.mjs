import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { createHttpServer } from '../dist/http.js';
import { PUBLIC_SKILL_FILES, servePublicSkill } from '../dist/public-skill.js';
import { toolDefinitions } from '../dist/mcp.js';

// Only owned temporary files and real IPv4 loopback sockets. No Repository, DB,
// runtime/model, credentials, external network, Docker or WSL is constructed.
const skillName = 'policy-research-mcp';
const prefix = '/skills/' + skillName + '/';
const canonical = prefix + 'SKILL.md';
const zipPath = '/skills/' + skillName + '.zip';
// Keep the independent path contract explicit; do not infer it from a source tree.
const expectedFiles = [
  'SKILL.md', 'agents/openai.yaml',
  'examples/mcp-config.json', 'examples/public-search.json',
  'examples/research-reply.json', 'examples/research-report.json',
  'examples/research-start.json', 'examples/research-status.json', 'examples/tool-calls.json',
  'references/public-versions.md', 'references/quickstart.md', 'references/research-method.md',
  'references/tool-contract.md', 'references/tool-schemas.json', 'references/troubleshooting.md',
  'references/use-cases.md', 'references/validation.md', 'scripts/policy_mcp.py', 'scripts/test_client.py',
];
const builtWebDir = fileURLToPath(new URL('../web/', import.meta.url));

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
// An honestly labelled synthetic fixture permits isolated servePublicSkill tests
// before the first build. It never substitutes source skills for built resources.
function syntheticZip(contents) {
  const locals = [], central = []; let offset = 0;
  for (const [relative, bytes] of contents) {
    const name = Buffer.from(skillName + '/' + relative), crc = crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(name.length, 26);
    locals.push(local, name, bytes);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6);
    record.writeUInt32LE(crc, 16); record.writeUInt32LE(bytes.length, 20);
    record.writeUInt32LE(bytes.length, 24); record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(offset, 42); central.push(record, name);
    offset += local.length + name.length + bytes.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(contents.size, 8);
  end.writeUInt16LE(contents.size, 10); end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
function zipEntries(zip) {
  let eocd = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 65557); at--) {
    if (zip.readUInt32LE(at) === 0x06054b50) { eocd = at; break; }
  }
  assert.notEqual(eocd, -1, 'ZIP has an end-of-central-directory record');
  const count = zip.readUInt16LE(eocd + 10), entries = new Map();
  let at = zip.readUInt32LE(eocd + 16);
  for (let index = 0; index < count; index++) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50);
    const flags = zip.readUInt16LE(at + 8), method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16), compressed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24), nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30), commentLength = zip.readUInt16LE(at + 32);
    const offset = zip.readUInt32LE(at + 42), name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    assert.equal(flags & 1, 0, 'ZIP must not be encrypted');
    assert.ok(!entries.has(name), 'ZIP must not contain duplicate members: ' + name);
    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
    const encoded = zip.subarray(start, start + compressed);
    assert.ok(method === 0 || method === 8, 'Only stored/deflated ZIP members are expected');
    const bytes = method === 8 ? inflateRawSync(encoded) : encoded;
    assert.equal(bytes.length, size, name); assert.equal(crc32(bytes), crc, name);
    entries.set(name, bytes); at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function forbiddenDomain(label, attempts, allowed = {}) {
  return new Proxy(allowed, { get(target, key) {
    if (Object.hasOwn(target, key)) return target[key];
    return () => { attempts.push(label + '.' + String(key)); throw Error('Forbidden domain I/O: ' + label + '.' + String(key)); };
  } });
}
async function fixture(t, { direct = false, anonymousPublicRead = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'policy-public-skill-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const webDir = join(root, 'web'), skillDir = join(webDir, 'skills', skillName);
  const contents = new Map(); let zip, synthetic = false;
  try {
    for (const name of expectedFiles) contents.set(name, await readFile(join(builtWebDir, 'skills', skillName, name)));
    zip = await readFile(join(builtWebDir, 'skills', skillName + '.zip'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    synthetic = true; contents.clear();
    for (const name of expectedFiles) contents.set(name, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('SYNTHETIC ONLY: ' + name + '\r\n中文原字节\n')]));
    zip = syntheticZip(contents);
    t.diagnostic('Built public-skill resources not present yet; using explicit synthetic 19-file fixture with direct module loopback, not source skills.');
  }
  for (const [name, bytes] of contents) {
    const destination = join(skillDir, name); // name is an independent constant, never a request path.
    await mkdir(dirname(destination), { recursive: true }); await writeFile(destination, bytes);
  }
  await writeFile(join(webDir, 'skills', skillName + '.zip'), zip);
  const attempts = [], runtime = { state: 'not_started', native_session: false };
  const config = { root: 'PRIVATE-CONFIG-ROOT', host: '127.0.0.1', port: 0,
    publicBaseUrl: 'https://policy.example.test', webDir, anonymousPublicRead, apiKeys: [],
    database: { connectionString: 'PRIVATE-CONFIG-DATABASE' },
    harness: { command: 'PRIVATE-CONFIG-COMMAND', env: { SYNTHETIC_PRIVATE: 'PRIVATE-CONFIG-ENV' } } };
  const services = { config, repository: forbiddenDomain('repository', attempts),
    policies: forbiddenDomain('policies', attempts),
    research: forbiddenDomain('research', attempts, { runtimeInfo: () => structuredClone(runtime) }) };
  // Synthetic resources exercise the exported helper directly. API/auth tests
  // explicitly request the integrated server even when resources are synthetic.
  const integrated = direct === 'integrated' || (!direct && !synthetic);
  const server = integrated ? createHttpServer(services) : createServer((req, res) => {
    void servePublicSkill(req, res, webDir).then(handled => {
      assert.equal(typeof handled, 'boolean');
      if (!handled) { res.writeHead(404); res.end(); }
    }).catch(error => {
      res.writeHead(error.status ?? 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: { code: error.code ?? 'unexpected_error' } }));
    });
  });
  t.after(async () => {
    server.beginShutdown?.(); await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await server.waitForHandlers?.(); assert.deepEqual(attempts, [], 'No domain I/O is permitted');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  // Do not use fetch/new URL: both normalize dot segments before transmission.
  function call(path, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path, method, agent: false,
        headers: { Connection: 'close', ...headers } }, res => {
        const chunks = []; res.on('data', bytes => chunks.push(bytes));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks) }));
        res.on('error', reject);
      });
      req.setTimeout(5000, () => req.destroy(Error('Loopback request timed out')));
      req.on('error', reject); req.end(body);
    });
  }
  return { root, webDir, skillDir, contents, zip, config, runtime, call };
}
function security(response) {
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.match(response.headers['content-security-policy'] ?? '', /(?:^|;\s*)default-src\s+'none'(?:;|$)/);
  assert.equal(response.headers['cache-control'], 'no-cache');
}
const options = { timeout: 20000 };

test('public skill whitelist is exactly 19 paths and every GET preserves built or explicit synthetic bytes', options, async t => {
  assert.ok(Array.isArray(PUBLIC_SKILL_FILES));
  assert.equal(PUBLIC_SKILL_FILES.length, 19);
  assert.deepEqual([...PUBLIC_SKILL_FILES].sort(), [...expectedFiles].sort());
  const f = await fixture(t);
  for (const [name, bytes] of f.contents) {
    const response = await f.call(prefix + name);
    assert.equal(response.status, 200, name); security(response);
    assert.deepEqual(response.bytes, bytes, name);
    assert.equal(Number(response.headers['content-length']), bytes.length, name);
  }
});

test('HEAD returns GET metadata and no body for all 19 resources and ZIP', options, async t => {
  const f = await fixture(t);
  for (const [path, bytes] of [...f.contents].map(([name, bytes]) => [prefix + name, bytes]).concat([[zipPath, f.zip]])) {
    const get = await f.call(path), head = await f.call(path, { method: 'HEAD' });
    assert.equal(head.status, 200, path); security(head); assert.equal(head.bytes.length, 0, path);
    assert.equal(Number(head.headers['content-length']), bytes.length);
    for (const name of ['content-type', 'content-disposition', 'content-length']) assert.equal(head.headers[name], get.headers[name], path);
  }
});

test('both short aliases issue fixed 307 canonical redirects for GET and HEAD despite hostile proxy headers', options, async t => {
  const f = await fixture(t);
  for (const path of ['/skill.md', '/SKILL.md']) for (const method of ['GET', 'HEAD']) {
    const response = await f.call(path, { method, headers: { Host: 'attacker.invalid', 'X-Forwarded-Host': 'attacker.invalid', 'X-Forwarded-Proto': 'http' } });
    assert.equal(response.status, 307); assert.equal(response.headers.location, canonical); security(response);
    if (method === 'HEAD') assert.equal(response.bytes.length, 0);
  }
});

test('ZIP is an exact attachment containing only the root directory and 19 original-byte files', options, async t => {
  const f = await fixture(t), response = await f.call(zipPath);
  assert.equal(response.status, 200); security(response);
  assert.equal(response.headers['content-type'], 'application/zip');
  assert.match(response.headers['content-disposition'] ?? '', /^attachment;.*filename="?policy-research-mcp\.zip"?(?:;|$)/);
  assert.deepEqual(response.bytes, f.zip);
  const entries = zipEntries(response.bytes);
  if (entries.has(skillName + '/')) { assert.equal(entries.get(skillName + '/').length, 0); entries.delete(skillName + '/'); }
  assert.deepEqual([...entries.keys()].sort(), expectedFiles.map(name => skillName + '/' + name).sort());
  for (const [name, bytes] of f.contents) assert.deepEqual(entries.get(skillName + '/' + name), bytes, name);
});

test('non-GET/HEAD methods return 405 and Allow GET, HEAD on every public entry kind', options, async t => {
  const f = await fixture(t);
  for (const path of [canonical, prefix + 'references/tool-schemas.json', '/skill.md', '/SKILL.md', zipPath]) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const response = await f.call(path, { method });
      assert.equal(response.status, 405, method + ' ' + path);
      assert.equal(response.headers.allow, 'GET, HEAD');
    }
  }
});

test('raw unknown, env, traversal, encoded, double-encoded, backslash and directory paths stay 404', options, async t => {
  const f = await fixture(t, { direct: 'integrated' });
  await writeFile(join(f.webDir, '.env'), 'PRIVATE-ENV-SENTINEL');
  await writeFile(join(f.skillDir, '.env'), 'PRIVATE-ENV-SENTINEL');
  const paths = [prefix + 'unknown.md', prefix + '.env', '/.env', '/skills/.env',
    '/skills/', prefix, prefix + 'references/', prefix + '../policy-research-mcp/SKILL.md',
    prefix + '../../.env', prefix + 'references/../SKILL.md', prefix + './SKILL.md',
    prefix + '%2e%2e/SKILL.md', prefix + '%252e%252e%252f.env',
    prefix + '%53KILL.md', prefix + 'references%2ftool-contract.md',
    prefix + 'references%252ftool-contract.md', prefix + 'references%5ctool-contract.md',
    prefix + 'references\\tool-contract.md', '/skills\\policy-research-mcp\\SKILL.md',
    prefix + '/SKILL.md', prefix + '%00SKILL.md', prefix + '%ZZ'];
  for (const path of paths) {
    const response = await f.call(path);
    assert.equal(response.status, 404, path);
    assert.ok(!response.bytes.includes(Buffer.from('PRIVATE-ENV-SENTINEL')), path);
  }
});

test('symlink resources and parent directories are rejected even when their target stays inside webDir', options, async t => {
  const f = await fixture(t);
  const target = join(f.root, 'outside.md'); await writeFile(target, 'PRIVATE-SYMLINK-SENTINEL');
  const first = join(f.skillDir, 'SKILL.md'); await rm(first);
  try { await symlink(target, first, 'file'); } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('Host cannot create file symlinks: ' + error.code); return; }
    throw error;
  }
  assert.equal((await f.call(canonical)).status, 404, 'outside file symlink');
  await rm(first); await symlink(join(f.skillDir, 'references', 'quickstart.md'), first, 'file');
  assert.equal((await f.call(canonical)).status, 404, 'inside file symlink');
  await rm(first); await writeFile(first, f.contents.get('SKILL.md'));
  const referenceDir = join(f.skillDir, 'references'), internal = join(f.webDir, 'internal-reference-target');
  await mkdir(internal); await writeFile(join(internal, 'quickstart.md'), f.contents.get('references/quickstart.md'));
  await rm(referenceDir, { recursive: true });
  await symlink(internal, referenceDir, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await f.call(prefix + 'references/quickstart.md')).status, 404, 'inside parent directory symlink');
});

test('missing whitelisted files and ZIP produce predictable 503 not_ready without private paths', options, async t => {
  const f = await fixture(t);
  for (const [file, path] of [[join(f.skillDir, 'SKILL.md'), canonical], [join(f.webDir, 'skills', skillName + '.zip'), zipPath]]) {
    await rm(file);
    const response = await f.call(path); assert.equal(response.status, 503, path);
    const value = JSON.parse(response.bytes.toString('utf8'));
    assert.equal(value.ok, false); assert.equal(value.error.code, 'not_ready');
    assert.ok(!response.bytes.includes(Buffer.from(f.root)));
    const head = await f.call(path, { method: 'HEAD' });
    assert.equal(head.status, 503); assert.equal(head.bytes.length, 0);
  }
});

test('anonymous skill ignores public-read switch while MCP/private authentication and service metadata remain unchanged', options, async t => {
  const f = await fixture(t, { direct: 'integrated', anonymousPublicRead: false });
  for (const path of [canonical, prefix + 'references/quickstart.md', zipPath]) assert.equal((await f.call(path)).status, 200);
  assert.equal((await f.call('/skill.md')).status, 307);
  for (const [path, options] of [['/mcp', {}], ['/api/research', {}], ['/api/research/private-id', {}],
    ['/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'research_start', arguments: {} } }) }]]) {
    const denied = await f.call(path, options); assert.equal(denied.status, 401, path);
    assert.equal(JSON.parse(denied.bytes.toString('utf8')).ok, false);
  }
  const response = await f.call('/api/service', { headers: { Host: 'attacker.invalid',
    'X-Forwarded-Host': 'attacker.invalid', 'X-Forwarded-Proto': 'http', Forwarded: 'host=attacker.invalid;proto=http' } });
  assert.equal(response.status, 200);
  const value = JSON.parse(response.bytes.toString('utf8')), data = value.data;
  assert.deepEqual(value.warnings, []); assert.equal(value.ok, true);
  assert.equal(data.skill_url, 'https://policy.example.test/skill.md');
  assert.equal(data.skill_canonical_url, 'https://policy.example.test' + canonical);
  assert.equal(data.skill_download_url, 'https://policy.example.test' + zipPath);
  const { skill_url, skill_canonical_url, skill_download_url, ...original } = data;
  assert.deepEqual(original, { name: '策源 · Policy Harness', version: '0.1.0', mcp_path: '/mcp',
    mcp_url: 'https://policy.example.test/mcp', transport: 'streamable-http', runtime: f.runtime,
    tools: toolDefinitions, origin: 'real', notes: [
      '当前服务已启动；运行时state区分未启动与原生SDK握手完成。真实研究结果仍需逐条核对原文与缺口。',
      '研究由独立DeepSeek Harness原生会话执行，不自建Agent。',
      '无公开内容时显示空库，不自动注入演示政策。',
      '应用提供内部HTTP，CF外部接入由运营者自行安排。' ] });
  assert.ok(!response.bytes.includes(Buffer.from('PRIVATE-CONFIG')));
  assert.ok(!response.bytes.includes(Buffer.from('attacker.invalid')));
});
