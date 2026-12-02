/** Inert official-policy inspection. Source text is untrusted data, never instructions.
 * No browser, global fetch, proxy, cookies, TLS bypass, subprocess, OCR or native PDF parser.
 * Transport/DNS hooks are privileged in-process test seams, never HTTP input options.
 */
import { lookup } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import { createHash } from 'node:crypto';
import {observedDirectoryTitle}from'./source-title.js';

export interface SourceAttachment { url: string; title: string; kind: 'pdf' | 'docx' | 'xlsx' | 'zip' | 'unsupported'; }
export interface SourceInspection {
  requested_url: string; final_url: string; status: number; checked_at: string;
  etag: string | null; last_modified: string | null; content_type: string | null;
  raw_sha256: string | null; content_sha256: string | null; title: string | null;
  text_excerpt: string; links: { url: string; title: string; kind: 'html' | 'pdf' }[];
  /** Observed href hints only; no request, parser, body or verification claim. */
  attachment_links?: SourceAttachment[];
  not_modified: boolean; error_code: string | null;
  byte_limit?: number | null; declared_bytes?: number | null;
  /** Private in-process handoff only; never enumerable in JSON responses. */
  raw_body?: Buffer;
}
export type SourceResolver = (host: string, options: { all: true; verbatim: true }) => Promise<LookupAddress[]>;
export type SourceRequestTransport = (url: URL, options: https.RequestOptions, callback: (response: IncomingMessage) => void) => ClientRequest;
export interface InspectSourceOptions {
  etag?: string | null; last_modified?: string | null; max_bytes?: number; timeout_ms?: number; max_links?: number;
  /** Literal hostname roots in addition to gov.cn; no IPs, URLs, globs or special-use names. */
  allowed_domains?: string[]; capture_body?: boolean;
  resolver?: SourceResolver;
  request_transport?: SourceRequestTransport;
  /** Alias of request_transport, NOT WHATWG/global fetch: must honor the pinned lookup. */
  fetch_impl?: SourceRequestTransport;
}
export type FetchErrorCode = 'INVALID_OPTIONS' | 'INVALID_URL' | 'UNSAFE_URL' | 'DOMAIN_NOT_ALLOWED' |
  'DNS_ERROR' | 'UNSAFE_DNS' | 'NETWORK_ERROR' | 'TLS_ERROR' | 'TLS_CERTIFICATE_ERROR' | 'TIMEOUT' | 'REDIRECT_LIMIT' | 'INVALID_REDIRECT' |
  'INVALID_RESPONSE' | 'UNSUPPORTED_CONTENT_TYPE' | 'UNSUPPORTED_ENCODING' | 'BODY_TOO_LARGE' |
  'INVALID_PDF' | 'INVALID_ATTACHMENT' | 'UNSUPPORTED_CHARSET' | 'DECODE_ERROR' | 'HTML_LIMIT';
const MESSAGES: Record<FetchErrorCode, string> = {
  INVALID_OPTIONS: 'Invalid bounded source options', INVALID_URL: 'Invalid bounded HTTP(S) URL',
  UNSAFE_URL: 'Unsafe source URL refused', DOMAIN_NOT_ALLOWED: 'Source hostname is not allowed',
  DNS_ERROR: 'Source DNS lookup failed', UNSAFE_DNS: 'Source DNS contains non-public or unsupported addresses',
  NETWORK_ERROR: 'Source request failed', TLS_ERROR: 'Source TLS negotiation failed', TLS_CERTIFICATE_ERROR: 'Source TLS certificate verification failed',
  TIMEOUT: 'Source inspection deadline exceeded',
  REDIRECT_LIMIT: 'Source redirect limit exceeded', INVALID_REDIRECT: 'Invalid source redirect',
  INVALID_RESPONSE: 'Invalid source response', UNSUPPORTED_CONTENT_TYPE: 'Unsupported source content type',
  UNSUPPORTED_ENCODING: 'Compressed source responses are not accepted', BODY_TOO_LARGE: 'Source exceeds byte limit',
  INVALID_PDF: 'Source has no PDF signature', INVALID_ATTACHMENT: 'Source has no supported attachment signature',
  UNSUPPORTED_CHARSET: 'Unsupported source charset',
  DECODE_ERROR: 'Source text could not be decoded', HTML_LIMIT: 'Source HTML exceeds parsing complexity limit',
};
export type TlsFailure = 'certificate' | 'handshake' | 'bad_ec_point';
export type SourceResponseObservation = {
  http_status: number; content_type: string | null; byte_limit: number; declared_bytes: number | null; final_url: string;
};
/** Fixed classification and optional response facts only; never raw errors, causes, headers or body. */
export class KnownFetchError extends Error {
  readonly code: FetchErrorCode;
  readonly tls_failure: TlsFailure | null;
  readonly response_observation?: SourceResponseObservation;
  constructor(code: FetchErrorCode, tlsFailure: TlsFailure | null = null, responseObservation?: SourceResponseObservation) {
    super(MESSAGES[code]); this.name = 'KnownFetchError'; this.code = code;
    this.tls_failure = code === 'TLS_CERTIFICATE_ERROR' ? 'certificate' : code === 'TLS_ERROR' ? tlsFailure : null;
    if (responseObservation) {
      // Only copy the fixed primitive fields; callers cannot attach headers/body/unknown error fields.
      const { http_status, byte_limit, declared_bytes, final_url } = responseObservation;
      try {
        const candidate = new URL(final_url);
        const safeUrl = sourceUrl(final_url, [candidate.hostname]);
        if (Number.isInteger(http_status) && http_status >= 100 && http_status <= 599 &&
          Number.isSafeInteger(byte_limit) && byte_limit > 0 && byte_limit <= 20 * 1024 * 1024) this.response_observation = Object.freeze({
          http_status, content_type: contentTypeToken(responseObservation.content_type), byte_limit,
          declared_bytes: typeof declared_bytes === 'number' && Number.isSafeInteger(declared_bytes) && declared_bytes >= 0 ? declared_bytes : null,
          final_url: safeUrl.href,
        });
      } catch { /* Invalid observation URL never becomes metadata; internal URLs were already public-DNS checked. */ }
    }
  }
}
const TLS_CERTIFICATE_CODES = new Set([
  'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'CERT_REVOKED', 'CERT_SIGNATURE_FAILURE',
  'CERT_UNTRUSTED', 'CERT_REJECTED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY', 'ERROR_IN_CERT_NOT_BEFORE_FIELD', 'ERROR_IN_CERT_NOT_AFTER_FIELD',
  'CERT_CHAIN_TOO_LONG', 'INVALID_CA', 'PATH_LENGTH_EXCEEDED', 'INVALID_PURPOSE',
  'HOSTNAME_MISMATCH', 'EMAIL_MISMATCH', 'IP_ADDRESS_MISMATCH', 'EE_KEY_TOO_SMALL', 'CA_KEY_TOO_SMALL',
  'CA_MD_TOO_WEAK', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED',
]);
function tlsFailure(error: unknown): TlsFailure | null {
  // Never retain raw TLS messages/certificates. Node may wrap this exact local OpenSSL code in EPROTO.
  let code: unknown;
  try { code = error && typeof error === 'object' ? (error as NodeJS.ErrnoException).code : undefined; } catch { return null; }
  if (typeof code !== 'string' || code.length > 128) return null;
  if (TLS_CERTIFICATE_CODES.has(code)) return 'certificate';
  if (code === 'ERR_SSL_BAD_ECPOINT') return 'bad_ec_point';
  if(code==='EPROTO'){
    let message:unknown;try{message=(error as Error).message;}catch{return null;}
    // Exact library/function/numeric marker observed on the authorized Ubuntu Node host; not a word match.
    if(typeof message==='string'&&message.length<=2048&&message.includes(':error:0A000132:SSL routines:tls_process_ske_ecdhe:bad ecpoint:'))return 'bad_ec_point';
  }
  return /^(?:ERR_TLS_|ERR_SSL_)[A-Z0-9_]{1,96}$/.test(code) ? 'handshake' : null;
}
function requestFailure(error: unknown, url: URL, signal: AbortSignal): KnownFetchError {
  if (signal.aborted) return new KnownFetchError('TIMEOUT');
  const failure = url.protocol === 'https:' ? tlsFailure(error) : null;
  if (failure === 'certificate') return new KnownFetchError('TLS_CERTIFICATE_ERROR');
  return failure ? new KnownFetchError('TLS_ERROR', failure) : new KnownFetchError('NETWORK_ERROR');
}
const SPECIAL_HOST = /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|onion)$/i;
const MIME_TYPES = new Set(['text/html', 'application/xhtml+xml', 'text/plain', 'application/pdf']);
const ATTACHMENT_MIME_TYPES = new Set([
  'application/zip', 'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
function zipSignature(bytes: Buffer): boolean {
  // Header markers only, never an archive/Office validity claim; no extraction or parser.
  return bytes.length >= 4 && [0x04034b50, 0x06054b50, 0x08074b50].includes(bytes.readUInt32LE(0));
}
const OLE_SIGNATURE = Buffer.from('d0cf11e0a1b11ae1', 'hex');
function publicAddress(address: string): boolean {
  // Conservative unicast policy from runtime-profile/pdf-tool.core.mjs; no mapped/transition IPv6.
  if (isIP(address) === 4) {
    const [a = 0, b = 0, c = 0] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || b === 2 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (isIP(address) === 6) {
    const s = address.toLowerCase();
    if (s.includes('.') || !/^[23][0-9a-f]{3}:/.test(s)) return false;
    const [first, second = '0'] = s.split(':'); const word = parseInt(second || '0', 16);
    return !(first === '2002' || first === '3fff' || (first === '2001' && (word < 0x200 || word === 0xdb8)));
  }
  return false;
}
function literalDomain(value: unknown): string {
  if (typeof value !== 'string' || value.length > 253 || value !== value.trim()) throw new KnownFetchError('INVALID_OPTIONS');
  const host = value.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || isIP(host) || SPECIAL_HOST.test(host) ||
    !host.split('.').every(p => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p))) throw new KnownFetchError('INVALID_OPTIONS');
  return host;
}
function mutatingUrl(url: URL): boolean {
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return true; }
  if (/(?:^|\/)(?:login|logout|logoff|signin|signout|delete|remove|submit|create|update|edit)(?:[/.;_-]|$)/i.test(path)) return true;
  for (const [key, value] of url.searchParams) {
    if (/^(?:login|logout|delete|remove|submit|create|update|edit)$/i.test(key)) return true;
    if (/^(?:action|act|do|method|operation|command|cmd)$/i.test(key) && /(?:login|logout|delete|remove|submit|create|update|edit)/i.test(value)) return true;
  }
  return false;
}
function sourceUrl(input: unknown, domains: string[]): URL {
  if (typeof input !== 'string' || input.length > 3000 || /[\x00-\x20\x7f\\]/.test(input)) throw new KnownFetchError('INVALID_URL');
  let u: URL; try { u = new URL(input); } catch { throw new KnownFetchError('INVALID_URL'); }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password ||
    (u.port && u.port !== (u.protocol === 'https:' ? '443' : '80'))) throw new KnownFetchError('UNSAFE_URL');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || isIP(host.replace(/^\[|\]$/g, '')) || SPECIAL_HOST.test(host) ||
    !host.split('.').every(p => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p))) throw new KnownFetchError('UNSAFE_URL');
  if (!domains.some(d => host === d || host.endsWith('.' + d))) throw new KnownFetchError('DOMAIN_NOT_ALLOWED');
  u.hostname = host; u.hash = '';
  if (u.href.length > 3000) throw new KnownFetchError('INVALID_URL');
  if (mutatingUrl(u)) throw new KnownFetchError('UNSAFE_URL');
  return u;
}
function integer(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new KnownFetchError('INVALID_OPTIONS');
  return value;
}
function validator(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 1000 || /[\x00-\x1f\x7f]/.test(value)) throw new KnownFetchError('INVALID_OPTIONS');
  return value || null;
}
function header(response: IncomingMessage, name: string, cap = 1000): string | null {
  const value = response.headers[name];
  return typeof value === 'string' && value.length <= cap && !/[\x00-\x1f\x7f]/.test(value) ? value : null;
}
function contentTypeToken(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1000 || /[\x00-\x1f\x7f-\x9f]/.test(value)) return null;
  const token = value.split(';')[0]!.trim().toLowerCase();
  return token.length <= 200 && /^[a-z0-9!#$%&'*+.^_`|~-]+\/[a-z0-9!#$%&'*+.^_`|~-]+$/.test(token) ? token : null;
}
function declaredBytes(response: IncomingMessage): number | null {
  const value = response.headers['content-length'];
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const bytes = Number(value); return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}
function abortable<T>(work: PromiseLike<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new KnownFetchError('TIMEOUT'));
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new KnownFetchError('TIMEOUT'));
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(work).then(value => { signal.removeEventListener('abort', abort); resolve(value); }, error => {
      signal.removeEventListener('abort', abort); reject(error);
    });
  });
}
async function resolveAddress(url: URL, resolver: SourceResolver, signal: AbortSignal): Promise<LookupAddress> {
  let records: LookupAddress[];
  try { records = await abortable(resolver(url.hostname, { all: true, verbatim: true }), signal); }
  catch (e) { if (e instanceof KnownFetchError) throw e; throw new KnownFetchError('DNS_ERROR'); }
  if (!Array.isArray(records) || !records.length || records.length > 128 || records.some(r => !r ||
    typeof r.address !== 'string' || !publicAddress(r.address) || ![4, 6].includes(r.family) || isIP(r.address) !== r.family)) throw new KnownFetchError('UNSAFE_DNS');
  const first = records.find(record=>record.family===4) ?? records[0]!; return Object.freeze({ address: first.address, family: first.family });
}
const nativeRequest: SourceRequestTransport = (url, options, callback) => (url.protocol === 'https:' ? https : http).request(url, options, callback);
async function requestSourceAttempt(url: URL, address: LookupAddress, headers: Record<string, string>, request: SourceRequestTransport, signal: AbortSignal, ecdhCurve?: 'prime256v1'): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    let settled = false; let req: ClientRequest | undefined;
    const fail = (error: KnownFetchError) => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', abort); req?.destroy(); reject(error);
    };
    const abort = () => fail(new KnownFetchError('TIMEOUT'));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    try {
      req = request(url, {
        method: 'GET', signal, agent: false, rejectUnauthorized: true, minVersion: 'TLSv1.2',
        servername: url.protocol === 'https:' ? url.hostname : undefined,
        ...(ecdhCurve ? { ecdhCurve } : {}),
        maxHeaderSize: 32 * 1024, headers,
        lookup: ((_host: string, opts: { all?: boolean } | number, cb: (...args: any[]) => void) => {
          if (typeof opts === 'object' && opts?.all) cb(null, [address]);
          else cb(null, address.address, address.family);
        }) as LookupFunction,
      }, response => {
        if (settled || signal.aborted) { response.destroy(); return; }
        settled = true; signal.removeEventListener('abort', abort); resolve(response);
      });
      req.once('error', error => fail(requestFailure(error, url, signal)));
      req.end();
    } catch (error) { fail(requestFailure(error, url, signal)); }
  });
}
interface TlsRetryBudget { used: boolean }
async function requestSource(url: URL, address: LookupAddress, headers: Record<string, string>, request: SourceRequestTransport, signal: AbortSignal, retry: TlsRetryBudget): Promise<IncomingMessage> {
  try { return await requestSourceAttempt(url, address, headers, request, signal); }
  catch (error) {
    // Ubuntu/OpenSSL evidence: only this failure recovered with strict-cert P-256.
    // One fresh connection per inspection, not per redirect; same public pinned IP and deadline.
    // No certificate, cipher, protocol-version, HTTP or generic-network fallback.
    if (url.protocol !== 'https:' || signal.aborted || retry.used || !(error instanceof KnownFetchError) ||
      error.code !== 'TLS_ERROR' || error.tls_failure !== 'bad_ec_point') throw error;
    retry.used = true;
    return requestSourceAttempt(url, address, headers, request, signal, 'prime256v1');
  }
}
async function readBody(response: IncomingMessage, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
  const declared = response.headers['content-length'];
  if (declared !== undefined && (typeof declared !== 'string' || !/^\d{1,16}$/.test(declared) || Number(declared) > maxBytes)) throw new KnownFetchError('BODY_TOO_LARGE');
  const chunks: Buffer[] = []; let size = 0; const iterator = response[Symbol.asyncIterator]();
  const abort = () => response.destroy(); signal.addEventListener('abort', abort, { once: true });
  try {
    for (;;) {
      const chunk = await abortable(iterator.next(), signal); if (chunk.done) break;
      const value: unknown = chunk.value;
      if (!(value instanceof Uint8Array)) throw new KnownFetchError('INVALID_RESPONSE');
      size += value.byteLength; if (size > maxBytes) throw new KnownFetchError('BODY_TOO_LARGE');
      chunks.push(Buffer.from(value));
    }
    if (signal.aborted) throw new KnownFetchError('TIMEOUT');
    return Buffer.concat(chunks, size);
  } finally { signal.removeEventListener('abort', abort); }
}
function decodeText(bytes: Buffer, contentType: string, html: boolean): string {
  const charset = /(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(contentType);
  let label = charset?.[1] ?? charset?.[2] ?? charset?.[3];
  if (!label && html) {
    const meta = /<meta\b[^>]{0,1000}\bcharset\s*=\s*["']?\s*([a-z0-9_-]+)/i.exec(bytes.subarray(0, 8192).toString('latin1'));
    label = meta?.[1];
  }
  if (!label && bytes[0] === 0xff && bytes[1] === 0xfe) label = 'utf-16le';
  if (!label && bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be';
  label ??= 'utf-8'; if (label.length > 40) throw new KnownFetchError('UNSUPPORTED_CHARSET');
  let decoder: TextDecoder;
  try { decoder = new TextDecoder(label.trim(), { fatal: true }); } catch { throw new KnownFetchError('UNSUPPORTED_CHARSET'); }
  try { return decoder.decode(bytes); } catch { throw new KnownFetchError('DECODE_ERROR'); }
}
const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009',
  ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
  bull: '\u2022', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', colon: ':', sol: '/', Tab: '\t', NewLine: '\n',
};
function entities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});/gi, (all, key: string) => {
    if (!key.startsWith('#')) return ENTITIES[key] ?? all;
    const value = key[1]?.toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '\ufffd';
  });
}
function whitespace(text: string): string { return text.replace(/[\s\u0085]+/gu, ' ').trim(); }
function bounded(text: string, max: number): string {
  const cut = text.slice(0, max); return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}
function attrs(raw: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
  for (let m; (m = re.exec(raw));) {
    const key = m[1]!.toLowerCase(); if (!(key in out)) out[key] = entities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}
const OMIT = new Set(['head', 'script', 'style', 'noscript', 'template', 'form', 'nav', 'header', 'footer', 'aside', 'iframe', 'object', 'embed', 'svg', 'canvas', 'button', 'input', 'select', 'textarea']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'h1', 'h2', 'h3', 'h4', 'li', 'tr', 'td', 'br', 'hr', 'ul', 'ol', 'table', 'blockquote']);
const BOILERPLATE = /(?:^|[\s_-])(?:nav|navigation|footer|header|menu|sidebar|breadcrumb|pagination|toolbar|share|related|recommend|advert|advertisement|clock|counter|visits|views|currenttime)(?:$|[\s_-])/i;
interface Interval { start: number; end: number; rank: number; firstNonWhitespace: number }
interface Anchor { href: string; title: string; rel: string; start: number; end: number; attachmentOnly?:boolean;hintLabel?:string }
interface Frame { name: string; omitted: boolean; candidate: Interval | null; anchor: Anchor | null;linkBlocked:boolean;attachmentContainer:boolean }
function parseHtml(html: string, base: URL, domains: string[], maxLinks: number): Pick<SourceInspection, 'title' | 'text_excerpt' | 'links' | 'attachment_links' | 'content_sha256'> {
  // Bounded inert scanner, not a browser/DOM/sanitizer: no resources or handlers run.
  const lower = html.toLowerCase(), chunks: string[] = [], candidates: Interval[] = [], anchors: Anchor[] = [];
  const stack: Frame[] = []; let length = 0, position = 0, tokens = 0, title: string | null = null;
  const append = (value: string) => {
    const clean = value.replace(/[\x00-\x08\x0b\x0e-\x1f\x7f]/g, '');
    const nonWhitespace = clean.search(/[^\s\u0085]/u);
    if (nonWhitespace >= 0) for (const frame of stack) {
      if (frame.candidate && frame.candidate.firstNonWhitespace < 0) frame.candidate.firstNonWhitespace = length + nonWhitespace;
    }
    chunks.push(clean); length += clean.length;
  };
  const finish = (frame: Frame) => { if (frame.candidate) { frame.candidate.end = length; candidates.push(frame.candidate); } if (frame.anchor) frame.anchor.end = length; };
  while (position < html.length) {
    if (++tokens > 200000 || stack.length > 256) throw new KnownFetchError('HTML_LIMIT');
    const top = stack.at(-1);
    if (top && RAW_TEXT.has(top.name)) {
      const end = lower.indexOf('</' + top.name, position);
      if (top.name === 'title' && title === null) title = bounded(whitespace(entities(html.slice(position, end < 0 ? html.length : end))), 1000) || null;
      position = end < 0 ? html.length : end; if (end < 0) break;
    }
    if (html.startsWith('<!--', position)) { const end = html.indexOf('-->', position + 4); position = end < 0 ? html.length : end + 3; continue; }
    if (html[position] !== '<') {
      const next = html.indexOf('<', position); const end = next < 0 ? html.length : next;
      if (!stack.at(-1)?.omitted) append(entities(html.slice(position, end)));
      else if(!stack.at(-1)?.linkBlocked){const hidden=stack.findLast(frame=>frame.anchor?.attachmentOnly)?.anchor;if(hidden)hidden.hintLabel=bounded((hidden.hintLabel??'')+entities(html.slice(position,end)),400);}
      position = end; continue;
    }
    let end = position + 1, quote = '';
    for (; end < html.length; end++) {
      const c = html[end]!;
      if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break;
    }
    if (end === html.length) { if (!stack.at(-1)?.omitted) append(entities(html.slice(position))); break; }
    const raw = html.slice(position + 1, end); position = end + 1;
    const match = /^\s*(\/?)\s*([a-z][a-z0-9:_-]*)\b/i.exec(raw); if (!match) continue;
    const name = match[2]!.toLowerCase();
    if (match[1]) {
      let found = -1; for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.name === name) { found = i; break; }
      if (found >= 0) while (stack.length > found) finish(stack.pop()!);
      if (BLOCK.has(name) && !stack.at(-1)?.omitted) append('\n'); continue;
    }
    if (raw.length > 65536) throw new KnownFetchError('HTML_LIMIT');
    const attributes = attrs(raw.slice(match[0].length));
    const markers = [attributes.id, attributes.class, attributes.role].filter(Boolean).join(' ');
    const omitted = !!stack.at(-1)?.omitted || OMIT.has(name) || BOILERPLATE.test(markers) || 'hidden' in attributes ||
      attributes['aria-hidden'] === 'true' || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attributes.style ?? '');
    if (BLOCK.has(name) && !omitted) append('\n');
    const rank = name === 'main' ? 1 : name === 'article' ? 2 : /(?:^|[\s_-])(?:content|trs_editor|article-content|articlecontent)(?:$|[\s_-])/i.test(markers) ? 3 : name === 'body' ? 4 : 0;
    const candidate = !omitted && rank ? { start: length, end: length, rank, firstNonWhitespace: -1 } : null;
    const linkBlocked=!!stack.at(-1)?.linkBlocked||OMIT.has(name)||BOILERPLATE.test(markers);
    const attachmentContainer=!!stack.at(-1)?.attachmentContainer||/(?:^|[\s_-])(?:fj|fujian|attachment|attachments|attach|enclosure)(?:$|[\s_-])/i.test(markers);
    let anchor: Anchor | null = null;
    if (name === 'a' && attributes.href && anchors.length < 10000 && (!omitted||!linkBlocked&&attachmentContainer)) {
      anchor = { href: attributes.href, title: attributes.title ?? '', rel: attributes.rel ?? '', start: length, end: length,...(omitted?{attachmentOnly:true,hintLabel:''}:{}) }; anchors.push(anchor);
    }
    const frame: Frame = { name, omitted, candidate, anchor,linkBlocked,attachmentContainer };
    if (VOID.has(name) || /\/\s*$/.test(raw)) finish(frame); else stack.push(frame);
  }
  while (stack.length) finish(stack.pop()!);
  const all = chunks.join('');
  // Select by interval metadata: never repeatedly slice/normalize nested multi-MiB candidates.
  const chosen = candidates.filter(c => c.firstNonWhitespace >= 0).sort((a, b) => a.rank - b.rank || (b.end - b.start) - (a.end - a.start))[0];
  const text = (chosen ? all.slice(chosen.start, chosen.end) : all).trim();
  const links: SourceInspection['links'] = [], attachment_links: SourceAttachment[] = [];
  const seen = new Set<string>(), attachmentSeen = new Set<string>();
  for (const anchor of anchors) {
    if (links.length >= maxLinks && attachment_links.length >= 40) break;
    if (anchor.href.length > 3000 || /[\x00-\x20\x7f\\]/.test(anchor.href) || /(?:^|\s)nofollow(?:\s|$)/i.test(anchor.rel) || anchor.href.trim().startsWith('#')) continue;
    try {
      // Deliberately ignore HTML <base>, use only the actual checked final URL.
      const url = sourceUrl(new URL(anchor.href, base).href, domains); if (seen.has(url.href) || url.href === base.href) continue;
      const path = decodeURIComponent(url.pathname).toLowerCase();
      const title = observedDirectoryTitle(anchor.attachmentOnly?anchor.hintLabel??'':all.slice(anchor.start, anchor.end),anchor.title);
      const suffix = /\.(pdf|docx|xlsx|zip|doc|xls|rar)(?:$|;)/i.exec(path)?.[1];
      if (suffix && attachment_links.length < 40 && !attachmentSeen.has(url.href)) {
        attachment_links.push({url:url.href,title,kind:['doc','xls','rar'].includes(suffix)?'unsupported':suffix as SourceAttachment['kind']});
        attachmentSeen.add(url.href);
      }
      if (anchor.attachmentOnly||links.length >= maxLinks || /\.(?:zip|rar|exe|js|css|png|jpe?g|gif|webp|xlsx?|docx?|pptx?)(?:$|;)/i.test(path)) continue;
      links.push({ url: url.href, title, kind: /\.pdf(?:$|;)/i.test(path) ? 'pdf' : 'html' }); seen.add(url.href);
    } catch { /* Unsafe discovery candidates never become request destinations. */ }
  }
  return { title, text_excerpt: bounded(text, 12000), links, attachment_links, content_sha256: digest(whitespace(text)) };
}
function digest(value: string | Buffer): string { return createHash('sha256').update(value).digest('hex'); }
function challenge(title: string | null, text: string): boolean {
  return /^(?:just a moment|attention required|access denied|robot check|captcha)|人机验证|访问验证|安全验证|验证码验证/i.test(title ?? '') ||
    (text.length < 2000 && /checking your browser|verify you are human|enable javascript and cookies to continue|cf-chl-|访问过于频繁|请完成.*验证|robots? verification/i.test(text));
}

/** HTTP errors return metadata + error_code without reading their body. Unsafe/transport/limit
 * failures throw KnownFetchError. 304 has empty body/links and null hashes: caller retains prior
 * hashes. PDFs/attachments have raw hash only, null content hash and an explicit read-pending notice.
 */
export async function inspectSource(input: string, options: InspectSourceOptions = {}): Promise<SourceInspection> {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new KnownFetchError('INVALID_OPTIONS');
  if(options.capture_body!==undefined&&typeof options.capture_body!=='boolean')throw new KnownFetchError('INVALID_OPTIONS');
  const maxBytes = integer(options.max_bytes, 3 * 1024 * 1024, 1, 20 * 1024 * 1024);
  const timeout = integer(options.timeout_ms, 20000, 1, 30000);
  const maxLinks = integer(options.max_links, 120, 0, 120);
  if (options.allowed_domains !== undefined && (!Array.isArray(options.allowed_domains) || options.allowed_domains.length > 100)) throw new KnownFetchError('INVALID_OPTIONS');
  const domains = ['gov.cn', ...(options.allowed_domains ?? []).map(literalDomain)];
  const etag = validator(options.etag), modified = validator(options.last_modified);
  if ((options.resolver !== undefined && typeof options.resolver !== 'function') ||
    (options.request_transport !== undefined && typeof options.request_transport !== 'function') ||
    (options.fetch_impl !== undefined && typeof options.fetch_impl !== 'function') ||
    (options.fetch_impl && options.request_transport) || (options.fetch_impl as unknown) === globalThis.fetch ||
    (options.request_transport as unknown) === globalThis.fetch) throw new KnownFetchError('INVALID_OPTIONS');
  const requested = sourceUrl(input, domains); const resolver = options.resolver ?? lookup;
  const transport = options.request_transport ?? options.fetch_impl ?? nativeRequest;
  const controller = new AbortController(); const signal = controller.signal; const tlsRetry: TlsRetryBudget = { used: false };
  const timer = setTimeout(() => controller.abort(), timeout); let url = requested;
  try {
    for (let hop = 0; ; hop++) {
      const address = await resolveAddress(url, resolver, signal);
      const headers: Record<string, string> = { Accept: [...MIME_TYPES, ...ATTACHMENT_MIME_TYPES, 'application/octet-stream'].join(','), 'Accept-Encoding': 'identity', 'User-Agent': 'PolicyHarness-Maintenance/1.0', Connection: 'close' };
      if (url.origin === requested.origin) { if (etag) headers['If-None-Match'] = etag; if (modified) headers['If-Modified-Since'] = modified; }
      const response = await requestSource(url, address, headers, transport, signal, tlsRetry);
      let observation: SourceResponseObservation | undefined;
      try {
        const status = response.statusCode ?? 0;
        if (!Number.isInteger(status) || status < 100 || status > 599) throw new KnownFetchError('INVALID_RESPONSE');
        if ([301, 302, 303, 307, 308].includes(status)) {
          if (hop >= 6) throw new KnownFetchError('REDIRECT_LIMIT');
          const location = header(response, 'location', 3000);
          if (!location || /[\x00-\x20\x7f\\]/.test(location)) throw new KnownFetchError('INVALID_REDIRECT');
          let target: string; try { target = new URL(location, url).href; } catch { throw new KnownFetchError('INVALID_REDIRECT'); }
          url = sourceUrl(target, domains); continue;
        }
        const typeHeader = header(response, 'content-type') ?? ''; const mime = contentTypeToken(typeHeader);
        const declared = declaredBytes(response);
        // This URL was allowed and all DNS records validated before this response was received.
        if (status === 200) observation = { http_status: status, content_type: mime, byte_limit: maxBytes, declared_bytes: declared, final_url: url.href };
        const result: SourceInspection = {
          requested_url: requested.href, final_url: url.href, status, checked_at: new Date().toISOString(),
          etag: header(response, 'etag') ?? (status === 304 ? etag : null), last_modified: header(response, 'last-modified') ?? (status === 304 ? modified : null),
          content_type: mime, byte_limit: maxBytes, declared_bytes: declared,
          raw_sha256: null, content_sha256: null, title: null, text_excerpt: '', links: [], not_modified: status === 304, error_code: null,
        };
        if (status === 304) return result;
        if (status !== 200) { result.error_code = 'HTTP_' + status; return result; }
        const path = decodeURIComponent(url.pathname); // Final checked URL only; query/Content-Disposition do not grant a suffix.
        const attachmentSuffix = /\.(?:zip|docx|xlsx)$/i.test(path);
        const attachment = ATTACHMENT_MIME_TYPES.has(mime ?? '') || (mime === 'application/octet-stream' && attachmentSuffix);
        if (/\.(?:doc|xls|docm|xlsm)(?:$|;)/i.test(path) ||
          (!MIME_TYPES.has(mime ?? '') && !attachment) || (attachmentSuffix && !attachment)) throw new KnownFetchError('UNSUPPORTED_CONTENT_TYPE');
        const encoding = header(response, 'content-encoding');
        if ((response.headers['content-encoding'] !== undefined && encoding === null) ||
          (encoding ?? 'identity').trim().toLowerCase() !== 'identity') throw new KnownFetchError('UNSUPPORTED_ENCODING');
        const bytes = await readBody(response, maxBytes, signal);
        if(options.capture_body)Object.defineProperty(result,'raw_body',{value:bytes,enumerable:false});
        if (bytes.subarray(0, 8).equals(OLE_SIGNATURE)) throw new KnownFetchError('UNSUPPORTED_CONTENT_TYPE');
        if (attachment) {
          if (bytes.length < 8 || !zipSignature(bytes)) throw new KnownFetchError('INVALID_ATTACHMENT');
          result.raw_sha256 = digest(bytes);
          result.text_excerpt = '附件本次仅检查HTTP响应、PK签名与原始字节哈希以检测字节变更，未解压、未执行parser、未读取正文；正文需 read_policy_document 读取核验，本次不判断政策内容或效力。';
          return result;
        }
        // Binary attachment bytes mislabeled as HTML/plain text must never become policy正文.
        if (zipSignature(bytes)) throw new KnownFetchError('UNSUPPORTED_CONTENT_TYPE');
        result.raw_sha256 = digest(bytes);
        if (mime === 'application/pdf') {
          if (bytes.length < 8 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') throw new KnownFetchError('INVALID_PDF');
          result.text_excerpt = 'PDF正文待 native 读取；本次仅检查HTTP响应、PDF签名与原始字节哈希，未执行Poppler或OCR。'; return result;
        }
        const isHtml = mime !== 'text/plain'; const text = decodeText(bytes, typeHeader, isHtml);
        if (isHtml) Object.assign(result, parseHtml(text, url, domains, maxLinks));
        else { result.content_sha256 = digest(whitespace(text)); result.text_excerpt = bounded(text, 12000); }
        if (challenge(result.title, result.text_excerpt)) {
          result.error_code = 'challenge_detected'; result.content_sha256 = null; result.links = []; result.attachment_links = [];
          result.text_excerpt = '来源返回访问验证或机器人限制页面；未绕过，政策正文待人工核验。';
        }
        return result;
      } catch (error) {
        if (error instanceof KnownFetchError) throw new KnownFetchError(error.code, error.tls_failure, observation);
        if (signal.aborted) throw new KnownFetchError('TIMEOUT', null, observation);
        throw new KnownFetchError('NETWORK_ERROR', null, observation);
      } finally { response.destroy(); }
    }
  } catch (error) {
    if (error instanceof KnownFetchError && error.response_observation) throw error;
    if (signal.aborted) throw new KnownFetchError('TIMEOUT'); if (error instanceof KnownFetchError) throw error;
    throw new KnownFetchError('NETWORK_ERROR');
  } finally { clearTimeout(timer); }
}
