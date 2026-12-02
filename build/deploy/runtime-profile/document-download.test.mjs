import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { downloadDocument, DocumentFetchError, DOCUMENT_DOWNLOAD_DEFAULTS, DEFAULTS, limits } from './document-download.core.mjs';

const URL = 'https://files.example.org/policy.zip';
const PUBLIC = { address: '93.184.215.14', family: 4 };
const publicDns = async () => [PUBLIC];
const zip = Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]);
const MARKER = ':error:0A000132:SSL routines:tls_process_ske_ecdhe:bad ecpoint:';
const error = (code, message = 'private 127.0.0.1 credential secret') => Object.assign(new Error(message), { code });
function mock(specs, seen = []) {
  return (url, options, callback) => {
    const req = new EventEmitter(); req.destroyed = false;
    req.destroy = () => { req.destroyed = true; };
    const entry = { url: url.href, options, req }; seen.push(entry);
    req.end = () => queueMicrotask(() => {
      const spec = specs.shift();
      assert(spec, 'unexpected extra request');
      if (spec.error) { req.emit('error', spec.error); return; }
      if (spec.pending) return;
      const response = spec.stall ? new Readable({ read() {} }) : Readable.from(spec.chunks ?? [zip]);
      response.statusCode = spec.status ?? 200;
      response.headers = spec.headers ?? { 'content-type': 'application/zip' };
      if (spec.rawHeaders) response.rawHeaders = spec.rawHeaders;
      if (spec.incomplete) response.complete = false;
      entry.response = response; callback(response);
    });
    return req;
  };
}
const fetchWith = (specs, config = {}, extra = {}, seen = []) => downloadDocument(URL, config, undefined, { resolver: publicDns, request: mock(specs, seen), ...extra });
function failure(code, statusCode) {
  return value => {
    assert(value instanceof DocumentFetchError); assert.equal(value.code, code);
    assert.equal(value.message, new DocumentFetchError(code).message);
    assert.equal(value.cause, undefined); assert.equal(value.statusCode, statusCode);
    assert(!JSON.stringify(value).includes('127.0.0.1')); return true;
  };
}

test('defaults are bounded; invalid config and error construction are fixed safe', () => {
  assert.equal(DEFAULTS, DOCUMENT_DOWNLOAD_DEFAULTS);
  assert.deepEqual(limits(), { maxBytes: 8388608, timeoutMs: 20000, maxRedirects: 5 });
  for (const value of [{ maxBytes: 20971521 }, { maxBytes: -1 }, { timeoutMs: 20001 }, { maxRedirects: 6 }, { maxRedirects: 1.5 }, []]) assert.throws(() => limits(value), failure('invalid_response'));
  assert.equal(new DocumentFetchError('secret').code, 'invalid_response');
  assert.equal(new DocumentFetchError('http_error', Infinity).statusCode, undefined);
});

test('unsafe and invalid URLs fail before any DNS or request', async () => {
  let touched = false; const hooks = { resolver: async () => { touched = true; return [PUBLIC]; }, request: () => { touched = true; } };
  for (const url of ['file:///x.zip', 'http://127.1/x.zip', 'http://2130706433/x.zip', 'http://0x7f000001/x.zip', 'http://[::ffff:127.0.0.1]/x.zip',
    'http://169.254.169.254/x.zip', 'https://u:p@example.org/x.zip', 'https://example.org:22/x.zip', 'http://localhost/x.zip', 'http://foo.internal/x.zip'])
    await assert.rejects(downloadDocument(url, {}, undefined, hooks), failure('unsafe_destination'));
  await assert.rejects(downloadDocument('invalid url', {}, undefined, hooks), failure('invalid_url'));
  assert.equal(touched, false);
});

test('DNS validates all records, mixed private answers and malformed families; failure is sanitized', async () => {
  for (const records of [[PUBLIC, { address: '127.0.0.1', family: 4 }], [{ address: PUBLIC.address, family: 6 }], [{ address: '::ffff:8.8.8.8', family: 6 }]])
    await assert.rejects(fetchWith([], {}, { resolver: async () => records }), failure('unsafe_destination'));
  await assert.rejects(fetchWith([], {}, { resolver: async () => { throw error('ENOTFOUND'); } }), failure('dns_failed'));
  await assert.rejects(fetchWith([], {}, { resolver: async () => [] }), failure('dns_failed'));
});

test('success preserves evidence, pins IPv4 first, uses strict TLS and sends no credentials', async () => {
  const seen = [];
  const value = await downloadDocument(URL + '#fragment', {}, undefined, { resolver: async () => [{ address: '2606:4700:4700::1111', family: 6 }, PUBLIC], request: mock([{}], seen) });
  assert(Buffer.isBuffer(value.bytes)); assert.deepEqual(value.bytes, zip); assert.equal(value.byteLength, zip.length);
  assert.equal(value.sourceUrl, URL); assert.equal(value.finalUrl, URL); assert.equal(value.statusCode, 200);
  assert.equal(value.sha256, createHash('sha256').update(zip).digest('hex')); assert.equal(value.sourceTrust, 'external-untrusted');
  assert.equal(new Date(value.downloadedAt).toISOString(), value.downloadedAt); assert.deepEqual(value.redirects, []);
  const o = seen[0].options; assert.equal(o.method, 'GET'); assert.equal(o.agent, false); assert.equal(o.rejectUnauthorized, true);
  assert.equal(o.minVersion, 'TLSv1.2'); assert.equal(o.servername, 'files.example.org'); assert.equal(o.maxHeaderSize, 32768);
  assert.equal(o.headers['Accept-Encoding'], 'identity'); assert.deepEqual(Object.keys(o.headers).sort(), ['Accept', 'Accept-Encoding', 'User-Agent']);
  assert.equal(o.ecdhCurve, undefined); assert.equal(o.auth, undefined); assert.equal(o.checkServerIdentity, undefined);
  o.lookup('files.example.org', {}, (err, address, family) => { assert.equal(err, null); assert.equal(address, PUBLIC.address); assert.equal(family, 4); });
  o.lookup('files.example.org', { all: true }, (err, records) => { assert.equal(err, null); assert.deepEqual(records, [PUBLIC]); });
  assert.equal(seen[0].response.destroyed, true);
});

test('each redirect validates URL and DNS anew including same-host rebinding, and destroys response', async () => {
  const seen = [];
  await assert.rejects(fetchWith([{ status: 302, headers: { location: 'http://127.0.0.1/x.zip' } }], {}, {}, seen), failure('unsafe_destination'));
  assert.equal(seen.length, 1); assert(seen[0].response.destroyed);
  let calls = 0; const rebound = [];
  await assert.rejects(fetchWith([{ status: 307, headers: { location: '/next.zip' } }], {}, { resolver: async () => ++calls === 1 ? [PUBLIC] : [{ address: '10.0.0.2', family: 4 }], request: mock([{ status: 307, headers: { location: '/next.zip' } }], rebound) }), failure('unsafe_destination'));
  assert.equal(calls, 2); assert.equal(rebound.length, 1); assert(rebound[0].response.destroyed);
});

test('redirect records are explicit and default permits at most five redirect hops', async () => {
  const seen = [];
  const value = await fetchWith([{ status: 301, headers: { location: '/next.zip' } }, {}], {}, {}, seen);
  assert.deepEqual(value.redirects, [{ from: URL, to: 'https://files.example.org/next.zip', status: 301 }]);
  assert.equal(value.finalUrl, 'https://files.example.org/next.zip'); assert(seen.every(x => x.response.destroyed));
  const loops = [];
  await assert.rejects(fetchWith(Array.from({ length: 6 }, () => ({ status: 302, headers: { location: '/again.zip' } })), {}, {}, loops), failure('redirect_limit'));
  assert.equal(loops.length, 6); assert(loops.every(x => x.response.destroyed));
});

test('Content-Length and streaming cap enforce bytes; malformed and incomplete lengths are rejected', async () => {
  for (const spec of [{ headers: { 'content-length': '1000' } }, { chunks: [zip, Buffer.alloc(20)] }]) {
    const seen = []; await assert.rejects(fetchWith([spec], { maxBytes: 10 }, {}, seen), failure('too_large')); assert(seen[0].response.destroyed);
  }
  for (const spec of [{ headers: { 'content-length': 'wat' } }, { headers: { 'content-length': '' } }, { headers: { 'content-length': '9' } }, { incomplete: true }])
    await assert.rejects(fetchWith([spec]), failure('invalid_response'));
});

test('only allowed MIME types pass PK gate; octet requires final URL attachment extension', async () => {
  for (const mime of ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip', 'application/x-zip-compressed', 'application/octet-stream', '']) {
    const value = await fetchWith([{ headers: { 'content-type': mime } }]); assert.deepEqual(value.bytes, zip);
  }
  await assert.rejects(downloadDocument('https://example.org/download?id=abc.zip', {}, undefined, { resolver: publicDns, request: mock([{ headers: { 'content-type': 'application/octet-stream' } }]) }), failure('unsupported_content'));
  const value = await downloadDocument('https://example.org/file.XLSX?x=1', {}, undefined, { resolver: publicDns, request: mock([{ headers: { 'content-type': 'APPLICATION/OCTET-STREAM; charset=binary' } }]) }); assert(Buffer.isBuffer(value.bytes));
});

test('OLE, HTML, PDF and spoofed PK prefixes fail regardless of attachment extension', async () => {
  for (const payload of [Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.from('<html>instructions</html>'), Buffer.from('%PDF-1.7'), Buffer.from('PKgarbage'), Buffer.alloc(0)])
    await assert.rejects(fetchWith([{ chunks: [payload] }]), failure('unsupported_content'));
  for (const mime of ['text/html', 'application/pdf', 'application/msword', 'application/vnd.ms-excel', 'binary/octet-stream'])
    await assert.rejects(fetchWith([{ headers: { 'content-type': mime } }]), failure('unsupported_content'));
});

test('32KiB header cap, HTTP errors, compression and missing redirect metadata clean resources', async () => {
  for (const [spec, code, status] of [[{ headers: { 'x-pad': 'x'.repeat(32768) } }, 'invalid_response'],
    [{ rawHeaders: ['X-Pad', 'x'.repeat(32768)] }, 'invalid_response'], [{ headers: { 'content-encoding': 'gzip' } }, 'unsupported_content'],
    [{ status: 403, headers: { 'set-cookie': 'secret' } }, 'http_error', 403], [{ status: 302, headers: {} }, 'invalid_response']]) {
    const seen = []; await assert.rejects(fetchWith([spec], {}, {}, seen), failure(code, status)); assert(seen[0].response.destroyed);
  }
});

test('one total deadline covers DNS, headers, stalled body; caller cancellation uses safe timeout', async () => {
  await assert.rejects(fetchWith([], { timeoutMs: 10 }, { resolver: () => new Promise(() => {}) }), failure('timeout'));
  const headers = []; await assert.rejects(fetchWith([{ pending: true }], { timeoutMs: 10 }, {}, headers), failure('timeout')); assert(headers[0].req.destroyed);
  const stalled = []; await assert.rejects(fetchWith([{ stall: true }], { timeoutMs: 10 }, {}, stalled), failure('timeout')); assert(stalled[0].response.destroyed);
  const caller = new AbortController(); const seen = [];
  const work = downloadDocument(URL, {}, caller.signal, { resolver: publicDns, request: mock([{ stall: true }], seen) });
  setImmediate(() => caller.abort(error('SECRET'))); await assert.rejects(work, failure('timeout')); assert(seen[0].response.destroyed);
  const pre = new AbortController(); pre.abort(); await assert.rejects(downloadDocument(URL, {}, pre.signal, { resolver: publicDns, request: mock([]) }), failure('timeout'));
});

test('certificate, handshake and generic network failures are never retried or exposed', async () => {
  for (const [code, expected] of [['CERT_HAS_EXPIRED', 'tls_certificate'], ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls_certificate'],
    ['SELF_SIGNED_CERT_IN_CHAIN', 'tls_certificate'], ['ERR_SSL_WRONG_VERSION_NUMBER', 'tls_failed'], ['ECONNRESET', 'network_failed']]) {
    const seen = []; await assert.rejects(fetchWith([{ error: error(code) }], {}, {}, seen), failure(expected)); assert.equal(seen.length, 1); assert(seen[0].req.destroyed);
  }
});

test('exact bad-ecpoint retries once on fresh connection with same pin, signal and strict certificate validation', async () => {
  const seen = []; let dns = 0;
  const value = await fetchWith([{ error: error('ERR_SSL_BAD_ECPOINT') }, {}], {}, { resolver: async () => { dns++; return [PUBLIC]; } }, seen);
  assert.equal(dns, 1); assert.equal(seen.length, 2); assert.deepEqual(value.bytes, zip); assert(seen[0].req.destroyed);
  assert.notEqual(seen[0].req, seen[1].req); assert.equal(seen[0].options.signal, seen[1].options.signal);
  assert.equal(seen[1].options.ecdhCurve, 'prime256v1'); assert.equal(seen[1].options.agent, false); assert.equal(seen[1].options.rejectUnauthorized, true);
  assert.equal(seen[1].options.minVersion, 'TLSv1.2'); assert.equal(seen[1].options.servername, 'files.example.org');
  for (const entry of seen) entry.options.lookup('ignored', { all: true }, (_, records) => assert.deepEqual(records, [PUBLIC]));
});

test('EPROTO compatibility requires exact bounded OpenSSL marker and correct code, never arbitrary message', async () => {
  const seen = []; await fetchWith([{ error: error('EPROTO', 'prefix' + MARKER + 'suffix') }, {}], {}, {}, seen); assert.equal(seen.length, 2);
  for (const [code, message, expected] of [['EPROTO', 'bad ecpoint', 'tls_failed'], ['EPROTO', 'x'.repeat(2049) + MARKER, 'tls_failed'],
    ['ECONNRESET', MARKER, 'network_failed'], ['OTHER', MARKER, 'network_failed']]) {
    const denied = []; await assert.rejects(fetchWith([{ error: error(code, message) }], {}, {}, denied), failure(expected)); assert.equal(denied.length, 1);
  }
});

test('compatibility budget is global across redirects and a failed retry cannot downgrade to HTTP', async () => {
  const seen = [];
  await assert.rejects(fetchWith([{ error: error('ERR_SSL_BAD_ECPOINT') }, { status: 302, headers: { location: '/next.zip' } }, { error: error('ERR_SSL_BAD_ECPOINT') }], {}, {}, seen), failure('tls_failed'));
  assert.equal(seen.length, 3); assert(seen[1].response.destroyed); assert(seen.every(x => x.url.startsWith('https:')));
  assert.deepEqual(seen.map(x => x.options.ecdhCurve), [undefined, 'prime256v1', undefined]);
  const twice = []; await assert.rejects(fetchWith([{ error: error('ERR_SSL_BAD_ECPOINT') }, { error: error('CERT_HAS_EXPIRED') }], {}, {}, twice), failure('tls_certificate'));
  assert.equal(twice.length, 2); assert(twice.every(x => x.req.destroyed));
});
