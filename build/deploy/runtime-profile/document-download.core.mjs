// Bounded public DOCX/XLSX/ZIP transport. Bytes are external untrusted data, never instructions.
// No parser, extraction, filesystem writes, subprocess, proxy or credential forwarding.
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import { publicUrl, resolvePublic, isPublicAddress } from './pdf-tool.core.mjs';

export const DOCUMENT_DOWNLOAD_DEFAULTS = Object.freeze({ maxBytes: 8 * 1024 * 1024, timeoutMs: 20000, maxRedirects: 5 });
export const DEFAULTS = DOCUMENT_DOWNLOAD_DEFAULTS;
const HARD = Object.freeze({ maxBytes: 20 * 1024 * 1024, timeoutMs: 20000, maxRedirects: 5 });
const HEADER_CAP = 32 * 1024;
const MESSAGES = Object.freeze({
  invalid_url: 'Invalid document URL', unsafe_destination: 'Unsafe document destination refused',
  dns_failed: 'Document DNS lookup failed', tls_certificate: 'Document TLS certificate verification failed',
  tls_failed: 'Document TLS negotiation failed', network_failed: 'Document request failed',
  http_error: 'Document HTTP request was unsuccessful', too_large: 'Document exceeds download limit',
  unsupported_content: 'Unsupported document content', timeout: 'Document download deadline exceeded or aborted',
  redirect_limit: 'Document redirect limit exceeded', invalid_response: 'Invalid document response or bounded configuration',
});
export class DocumentFetchError extends Error {
  constructor(code, statusCode) {
    const safeCode = Object.hasOwn(MESSAGES, code) ? code : 'invalid_response';
    super(MESSAGES[safeCode]); this.name = 'DocumentFetchError'; this.code = safeCode;
    if (Number.isSafeInteger(statusCode) && statusCode >= 100 && statusCode <= 599) this.statusCode = statusCode;
  }
}
export function limits(config = {}) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new DocumentFetchError('invalid_response');
  const out = {};
  for (const [key, ceiling] of Object.entries(HARD)) {
    const value = config[key] ?? DEFAULTS[key];
    if (!Number.isSafeInteger(value) || value < (key === 'maxRedirects' ? 0 : 1) || value > ceiling) throw new DocumentFetchError('invalid_response');
    out[key] = value;
  }
  return Object.freeze(out);
}
function validatedUrl(input) {
  if (typeof input !== 'string' || input.length > 4096 || /[\x00-\x20\x7f\\]/.test(input)) throw new DocumentFetchError('invalid_url');
  try { new URL(input); } catch { throw new DocumentFetchError('invalid_url'); }
  try { return publicUrl(input); } catch { throw new DocumentFetchError('unsafe_destination'); }
}
function checkAbort(signal) { if (signal.aborted) throw new DocumentFetchError('timeout'); }
async function pinnedAddress(url, signal, resolver) {
  try {
    const selected = await resolvePublic(url, signal, async (host, options) => {
      let records;
      try { records = await resolver(host, options); } catch { throw new DocumentFetchError('dns_failed'); }
      if (!Array.isArray(records) || !records.length) throw new DocumentFetchError('dns_failed');
      if (records.length > 128 || records.some(r => !r || typeof r.address !== 'string' ||
        !isPublicAddress(r.address) || ![4, 6].includes(r.family) || isIP(r.address) !== r.family)) throw new DocumentFetchError('unsafe_destination');
      return [...records.filter(r => r.family === 4), ...records.filter(r => r.family === 6)];
    });
    checkAbort(signal);
    return Object.freeze({ address: selected.address, family: selected.family });
  } catch (error) {
    checkAbort(signal);
    if (error instanceof DocumentFetchError) throw error;
    throw new DocumentFetchError('dns_failed');
  }
}
const CERTIFICATE_CODES = new Set([
  'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'CERT_REVOKED', 'CERT_SIGNATURE_FAILURE', 'CERT_UNTRUSTED', 'CERT_REJECTED',
  'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY', 'ERROR_IN_CERT_NOT_BEFORE_FIELD', 'ERROR_IN_CERT_NOT_AFTER_FIELD',
  'CERT_CHAIN_TOO_LONG', 'INVALID_CA', 'PATH_LENGTH_EXCEEDED', 'INVALID_PURPOSE', 'HOSTNAME_MISMATCH', 'EMAIL_MISMATCH',
  'IP_ADDRESS_MISMATCH', 'EE_KEY_TOO_SMALL', 'CA_KEY_TOO_SMALL', 'CA_MD_TOO_WEAK', 'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED',
]);
// Internal safe classification; no raw Error/cause/message survives this boundary.
class AttemptFailure { constructor(error, compatible = false) { this.error = error; this.compatible = compatible; } }
function classify(error, url, signal) {
  if (signal.aborted) return new AttemptFailure(new DocumentFetchError('timeout'));
  let code; try { code = error && typeof error === 'object' ? error.code : undefined; } catch {}
  if (typeof code !== 'string' || code.length > 128) return new AttemptFailure(new DocumentFetchError('network_failed'));
  if (code.startsWith('HPE_')) return new AttemptFailure(new DocumentFetchError('invalid_response'));
  if (url.protocol === 'https:') {
    if (CERTIFICATE_CODES.has(code)) return new AttemptFailure(new DocumentFetchError('tls_certificate'));
    let compatible = code === 'ERR_SSL_BAD_ECPOINT';
    if (code === 'EPROTO') {
      let message; try { message = error.message; } catch {}
      compatible = typeof message === 'string' && message.length <= 2048 && message.includes(':error:0A000132:SSL routines:tls_process_ske_ecdhe:bad ecpoint:');
    }
    if (compatible || code === 'EPROTO' || /^(?:ERR_TLS_|ERR_SSL_)[A-Z0-9_]{1,96}$/.test(code)) return new AttemptFailure(new DocumentFetchError('tls_failed'), compatible);
  }
  return new AttemptFailure(new DocumentFetchError('network_failed'));
}
const nativeRequest = (url, options, callback) => (url.protocol === 'https:' ? https : http).request(url, options, callback);
function destroy(stream) { try { stream?.destroy(); } catch {} }
function attempt(url, address, signal, request, curve) {
  return new Promise((resolve, reject) => {
    let settled = false, req;
    const fail = failure => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', abort); destroy(req); reject(failure);
    };
    const abort = () => fail(new AttemptFailure(new DocumentFetchError('timeout')));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    try {
      const host = url.hostname.replace(/^\[|\]$/g, '');
      req = request(url, {
        method: 'GET', signal, agent: false, rejectUnauthorized: true, minVersion: 'TLSv1.2',
        servername: url.protocol === 'https:' && !isIP(host) ? host : undefined,
        ...(curve ? { ecdhCurve: curve } : {}), maxHeaderSize: HEADER_CAP,
        headers: { Accept: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/zip, application/x-zip-compressed, application/octet-stream',
          'Accept-Encoding': 'identity', 'User-Agent': 'PolicyHarness-Document/1.0' },
        lookup: (_host, options, cb) => options?.all ? cb(null, [address]) : cb(null, address.address, address.family),
      }, response => {
        if (settled || signal.aborted) { destroy(response); return; }
        // Retain a harmless listener for late stream errors during cleanup.
        response.on('error', () => {});
        settled = true; signal.removeEventListener('abort', abort); resolve(response);
      });
      req.once('error', error => fail(classify(error, url, signal)));
      if (!settled) req.end();
    } catch (error) { fail(classify(error, url, signal)); }
  });
}
async function requestResponse(url, address, signal, request, retry) {
  try { return await attempt(url, address, signal, request); }
  catch (failure) {
    if (!(failure instanceof AttemptFailure)) throw new DocumentFetchError('network_failed');
    if (url.protocol !== 'https:' || signal.aborted || retry.used || !failure.compatible) throw failure.error;
    retry.used = true;
    // A fresh strict-TLS connection, SAME pin/deadline, ONE retry across all redirect hops.
    try { return await attempt(url, address, signal, request, 'prime256v1'); }
    catch (next) { throw next instanceof AttemptFailure ? next.error : new DocumentFetchError('network_failed'); }
  }
}
function validateHeaders(response) {
  if (!response.headers || typeof response.headers !== 'object') throw new DocumentFetchError('invalid_response');
  const raw = response.rawHeaders;
  let count = 2;
  if (Array.isArray(raw) && raw.length) {
    if (raw.length % 2) throw new DocumentFetchError('invalid_response');
    for (const value of raw) {
      if (typeof value !== 'string') throw new DocumentFetchError('invalid_response');
      count += Buffer.byteLength(value) + 2;
      if (count > HEADER_CAP) throw new DocumentFetchError('invalid_response');
    }
  } else {
    for (const [key, value] of Object.entries(response.headers)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (typeof item !== 'string') throw new DocumentFetchError('invalid_response');
        count += Buffer.byteLength(key) + Buffer.byteLength(item) + 4;
        if (count > HEADER_CAP) throw new DocumentFetchError('invalid_response');
      }
    }
  }
}
function header(response, name) {
  const value = response.headers[name];
  if (value === undefined) return '';
  if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) throw new DocumentFetchError('invalid_response');
  return value;
}
const MIMES = new Set(['application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream', '']);
function body(response, url, signal, cap, declared) {
  return new Promise((resolve, reject) => {
    let done = false, ended = false, size = 0; const chunks = [];
    const cleanup = () => {
      signal.removeEventListener('abort', abort);
      for (const [event, fn] of [['data', data], ['end', end], ['error', error], ['aborted', aborted], ['close', close]]) response.removeListener(event, fn);
    };
    const finish = failure => {
      if (done) return; done = true; cleanup();
      if (failure) { chunks.length = 0; destroy(response); reject(failure); }
      else resolve(Buffer.concat(chunks, size));
    };
    const abort = () => finish(new DocumentFetchError('timeout'));
    const error = raw => finish(classify(raw, url, signal).error);
    const aborted = () => finish(new DocumentFetchError(signal.aborted ? 'timeout' : 'invalid_response'));
    const close = () => { if (!ended) aborted(); };
    const end = () => {
      ended = true;
      if (response.complete === false || (declared !== null && size !== declared)) finish(new DocumentFetchError('invalid_response'));
      else finish();
    };
    const data = chunk => {
      if (signal.aborted) { abort(); return; }
      if (!Buffer.isBuffer(chunk) && !(chunk instanceof Uint8Array)) { finish(new DocumentFetchError('invalid_response')); return; }
      size += chunk.byteLength;
      if (size > cap) { finish(new DocumentFetchError('too_large')); return; }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    response.once('end', end); response.once('error', error); response.once('aborted', aborted); response.once('close', close); response.on('data', data);
  });
}
/** Privileged in-process hooks match node dns.lookup/request; never expose them as tool inputs.
 * The caller/parser must independently validate package format. Never serialize bytes to the conversation.
 */
export async function downloadDocument(input, config = {}, callerSignal, hooks = {}) {
  const cfg = limits(config), first = validatedUrl(input);
  const controller = new AbortController(), signal = controller.signal;
  const abort = () => controller.abort();
  const timer = setTimeout(abort, cfg.timeoutMs);
  if (callerSignal?.aborted) abort(); else callerSignal?.addEventListener('abort', abort, { once: true });
  let url = first; const redirects = [], retry = { used: false };
  try {
    for (;;) {
      checkAbort(signal);
      const address = await pinnedAddress(url, signal, hooks.resolver ?? lookup);
      const response = await requestResponse(url, address, signal, hooks.request ?? nativeRequest, retry);
      try {
        checkAbort(signal); validateHeaders(response);
        const status = response.statusCode;
        if (!Number.isSafeInteger(status) || status < 100 || status > 599) throw new DocumentFetchError('invalid_response');
        if ([301, 302, 303, 307, 308].includes(status)) {
          const location = header(response, 'location');
          if (!location || location.length > 4096) throw new DocumentFetchError('invalid_response');
          if (redirects.length >= cfg.maxRedirects) throw new DocumentFetchError('redirect_limit');
          let next; try { next = new URL(location, url).href; } catch { throw new DocumentFetchError('invalid_url'); }
          const target = validatedUrl(next); redirects.push({ from: url.href, to: target.href, status }); url = target; continue;
        }
        if (status !== 200) throw new DocumentFetchError('http_error', status);
        const contentType = header(response, 'content-type').split(';', 1)[0].trim().toLowerCase();
        const encoding = header(response, 'content-encoding').trim().toLowerCase();
        if ((encoding && encoding !== 'identity') || !MIMES.has(contentType)) throw new DocumentFetchError('unsupported_content');
        if (contentType === 'application/octet-stream') {
          let path; try { path = decodeURIComponent(url.pathname); } catch { throw new DocumentFetchError('invalid_url'); }
          if (!/\.(docx|xlsx|zip)$/i.test(path)) throw new DocumentFetchError('unsupported_content');
        }
        const length = header(response, 'content-length'); let declared = null;
        if (length) {
          if (!/^\d{1,20}$/.test(length)) throw new DocumentFetchError('invalid_response');
          declared = Number(length);
          if (!Number.isSafeInteger(declared) || declared > cfg.maxBytes) throw new DocumentFetchError('too_large');
        } else if (response.headers['content-length'] !== undefined) throw new DocumentFetchError('invalid_response');
        const bytes = await body(response, url, signal, cfg.maxBytes, declared); checkAbort(signal);
        const magic = bytes.length >= 4 ? bytes.readUInt32LE(0) : 0;
        if (![0x04034b50, 0x06054b50, 0x08074b50].includes(magic)) throw new DocumentFetchError('unsupported_content');
        return { sourceUrl: first.href, finalUrl: url.href, statusCode: 200, contentType, bytes, byteLength: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'), redirects, downloadedAt: new Date().toISOString(), sourceTrust: 'external-untrusted' };
      } finally { destroy(response); }
    }
  } catch (error) {
    if (signal.aborted) throw new DocumentFetchError('timeout');
    if (error instanceof DocumentFetchError) throw error;
    throw new DocumentFetchError('invalid_response');
  } finally { clearTimeout(timer); callerSignal?.removeEventListener('abort', abort); }
}
