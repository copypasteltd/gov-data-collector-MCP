import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { AppConfig } from './config.js';
import { principalFromRequest, requirePrincipal } from './auth.js';
import { AppError, failure, success } from './domain/errors.js';
import { fields, id, integer, object, string } from './domain/validation.js';
import type { PolicyService } from './domain/policy-service.js';
import type { ResearchService } from './domain/research-service.js';
import type { AreaService } from './domain/area-service.js';
import type { Repository } from './storage/repository.js';
import { handleMcp, toolDefinitions } from './mcp.js';
export interface ApplicationServices { config: AppConfig; repository: Repository; research: ResearchService; policies: PolicyService; areas?: AreaService }
function json(res: ServerResponse, status: number, value: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  if (res.headersSent) { res.destroy(); return; }
  const payload = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(payload);
}
async function body(req: IncomingMessage): Promise<unknown> {
  const [mediaType, ...parameters] = (req.headers['content-type'] ?? '').split(';');
  if (mediaType?.trim().toLowerCase() !== 'application/json' || parameters.some(parameter => /^charset\s*=/i.test(parameter.trim()) && !/^charset\s*=\s*(?:utf-8|"utf-8")$/i.test(parameter.trim()))) throw new AppError('invalid_input', '请求体必须是UTF-8 application/json；不支持JSONP。', 415);
  const encoding = req.headers['content-encoding'];
  if (encoding !== undefined && encoding.trim().toLowerCase() !== 'identity') throw new AppError('invalid_input', '请求体不支持压缩编码。', 415);
  const maxBytes = 131072;
  const declaredLength = req.headers['content-length'];
  if (declaredLength !== undefined && (!/^[0-9]+$/.test(declaredLength) || !Number.isSafeInteger(Number(declaredLength)))) throw new AppError('invalid_input', 'Content-Length格式不正确。');
  if (declaredLength !== undefined && Number(declaredLength) > maxBytes) throw new AppError('invalid_input', '请求体过大。', 413);
  if (req.aborted || req.destroyed) throw new AppError('invalid_input', '请求在读取JSON前已中断。');
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let bytes = 0, settled = false;
    const cleanup = () => { req.off('data', onData); req.off('end', onEnd); req.off('aborted', onAborted); req.off('error', onError); };
    const fail = (error: AppError) => {
      if (settled) return;
      settled = true; cleanup();
      if (!req.destroyed) req.resume();
      reject(error);
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); bytes += buffer.byteLength;
      if (bytes > maxBytes) { fail(new AppError('invalid_input', '请求体过大。', 413)); return; }
      chunks.push(buffer);
    };
    const onEnd = () => {
      if (settled) return;
      settled = true; cleanup();
      try { resolve(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); }
      catch { reject(new AppError('invalid_input', 'JSON格式或UTF-8编码不正确。')); }
    };
    const onAborted = () => fail(new AppError('invalid_input', '请求在读取JSON时中断。'));
    const onError = () => fail(new AppError('invalid_input', '未能完整读取请求体。'));
    req.on('data', onData); req.once('end', onEnd); req.once('aborted', onAborted); req.once('error', onError);
  });
}
function queryInt(value: string | null, name: string, fallback: number, min: number, max: number): number {
  if (value === null) return fallback;
  if (!/^[0-9]+$/.test(value)) throw new AppError('invalid_input', name + '必须是整数。');
  return integer(Number(value), name, fallback, min, max);
}
function method(req: IncomingMessage, res: ServerResponse, allowed: string[]): void {
  if (allowed.includes(req.method ?? '')) return;
  res.setHeader('Allow', allowed.join(', '));
  throw new AppError('invalid_input', '此路径不支持该方法。', 405);
}
function pathId(value: string, name: string): string {
  let decoded: string;
  try { decoded = decodeURIComponent(value); }
  catch { throw new AppError('invalid_input', name + '的路径编码不正确。'); }
  return id(decoded, name);
}
function externalBase(config: AppConfig): string { const base = config.publicBaseUrl ?? ('http://' + (config.host.includes(':') ? '[' + config.host + ']' : config.host) + ':' + config.port); return base.endsWith('/') ? base.slice(0, -1) : base; }
const assets: Record<string, string> = { '/': 'index.html', '/index.html': 'index.html', '/styles.css': 'styles.css', '/app.js': 'app.js', '/favicon.svg': 'favicon.svg' };
const contentTypes: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
export type ApplicationServer = Server & { beginShutdown(): void; waitForHandlers(): Promise<void> };
export function createHttpServer(services: ApplicationServices): ApplicationServer {
  const { config, research, policies, repository, areas } = services;
  let closing = false;
  let activeHandlers = 0;
  const waiters: (() => void)[] = [];
  const server = createServer((req, res) => {
    // A client reset is local to this response, never a request to cancel durable research.
    req.on('error', () => undefined);
    res.on('error', () => { if (!res.destroyed) res.destroy(); });
    if (closing) { res.setHeader('Connection', 'close'); req.resume(); json(res, 503, failure(new AppError('runtime_unavailable', '服务正在关闭。', 503))); return; }
    activeHandlers += 1;
    void (async () => {
      if (req.aborted || res.destroyed) return;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      const url = new URL(req.url ?? '/', 'http://application.local');
      const path = url.pathname;
      if (path === '/mcp') {
        method(req, res, ['GET', 'POST', 'DELETE']);
        const principal = principalFromRequest(req, config);
        if (!principal && !config.anonymousPublicRead) requirePrincipal(principal);
        const parsedBody = req.method === 'POST' ? await body(req) : undefined;
        await handleMcp(req, res, parsedBody, principal, { research, policies, repository, anonymousPublicRead: config.anonymousPublicRead });
        return;
      }
      if (path === '/api/service') {
        method(req, res, ['GET']);
        json(res, 200, success({ name: '策源 · Policy Harness', version: '0.1.0', mcp_path: '/mcp', mcp_url: externalBase(config) + '/mcp', transport: 'streamable-http', runtime: research.runtimeInfo(), tools: toolDefinitions, origin: 'real', notes: ['当前服务已启动；运行时state区分未启动与原生SDK握手完成。真实研究结果仍需逐条核对原文与缺口。', '研究由独立DeepSeek Harness原生会话执行，不自建Agent。', '无公开内容时显示空库，不自动注入演示政策。', '应用提供内部HTTP，CF外部接入由运营者自行安排。'] })); return;
      }
      if (path === '/api/health') { method(req, res, ['GET']); json(res, 200, success(research.health())); return; }
      if (path === '/api/areas/summary' || path === '/api/areas' || path.startsWith('/api/areas/')) {
        method(req, res, ['GET']);
        const principal = principalFromRequest(req, config); if (!config.anonymousPublicRead) requirePrincipal(principal);
        if (!areas) throw new AppError('not_ready', '行政覆盖目录尚未接入。', 503);
        const dataset = url.searchParams.get('dataset_id') || undefined;
        if (path === '/api/areas/summary') { json(res, 200, success(await areas.summary(dataset))); return; }
        if (path === '/api/areas') {
          const q = url.searchParams, administrative = q.get('administrative_only');
          if (administrative !== null && administrative !== 'true' && administrative !== 'false') throw new AppError('invalid_input', 'administrative_only只接受true或false。');
          json(res, 200, success(await areas.list({ dataset_id: dataset, parent_id: q.get('parent_id') || undefined, area_id: q.get('area_id') || undefined, query: q.get('q') ?? '', level: q.has('level') ? queryInt(q.get('level'),'level',1,1,4) : undefined, administrative_only: administrative !== 'false', limit: queryInt(q.get('limit'),'limit',100,1,200), offset: queryInt(q.get('offset'),'offset',0,0,100000) }))); return;
        }
        const match = new RegExp('^/api/areas/([^/]+)$').exec(path);
        if (!match) throw new AppError('not_found', '行政区划路径不存在。', 404);
        json(res, 200, success(await areas.detail(pathId(match[1]!, 'area_id'), dataset))); return;
      }
      if (path === '/api/catalog') {
        method(req, res, ['GET']); const p = principalFromRequest(req, config); if (!config.anonymousPublicRead) requirePrincipal(p);
        const q = url.searchParams;
        const limit = queryInt(q.get('limit'), 'limit', 20, 1, 50), offset = queryInt(q.get('offset'), 'offset', 0, 0, 100000);
        json(res, 200, success(await policies.catalog({ query: q.get('q') ?? '', region: q.get('region') ?? '', topic: q.get('topic') ?? '', window: q.get('window') ?? '', limit, offset }))); return;
      }
      const detail = new RegExp('^/api/catalog/([^/]+)/([^/]+)$').exec(path);
      if (detail) {
        method(req, res, ['GET']); const p = principalFromRequest(req, config); if (!config.anonymousPublicRead) requirePrincipal(p);
        const publicId = pathId(detail[1]!, 'public_id'), policyId = pathId(detail[2]!, 'policy_id');
        json(res, 200, success(await policies.publicDetail(publicId, policyId))); return;
      }
      const publication = new RegExp('^/api/research/([^/]+)/publication$').exec(path);
      if (publication) {
        method(req, res, ['POST', 'DELETE']); const principal = requirePrincipal(principalFromRequest(req, config));
        const researchId = pathId(publication[1]!, 'research_id');
        if (req.method === 'DELETE') { json(res, 200, success(await policies.unpublish(principal, researchId))); return; }
        const input = object(await body(req)); fields(input, ['confirm_public', 'title']);
        if (input.confirm_public !== true) throw new AppError('invalid_input', '公开研究须明确confirm_public=true。');
        json(res, 200, success(await policies.publish(principal, researchId, string(input.title, 'title', 500) || undefined))); return;
      }
      const privateResult = new RegExp('^/api/research/([^/]+)$').exec(path);
      if (privateResult) {
        method(req, res, ['GET']); const principal = requirePrincipal(principalFromRequest(req, config));
        const view = url.searchParams.get('view') ?? 'status';
        if (!['status', 'result', 'events'].includes(view)) throw new AppError('invalid_input', 'view不正确。');
        json(res, 200, success(await research.get(principal, pathId(privateResult[1]!, 'research_id'), view, queryInt(url.searchParams.get('after_seq'), 'after_seq', 0, 0, Number.MAX_SAFE_INTEGER)))); return;
      }
      if (path === '/api/research') {
        method(req, res, ['GET']); const principal = requirePrincipal(principalFromRequest(req, config));
        const page = await repository.listResearch(principal.user_id, { limit: queryInt(url.searchParams.get('limit'), 'limit', 20, 1, 50), offset: queryInt(url.searchParams.get('offset'), 'offset', 0, 0, 100000) });
        // No private data is exposed to the public website; this route always requires the owner's Key.
        json(res, 200, success({ ...page, items: page.items.map(r => ({ research_id: r.research_id, status: r.status, stage: r.stage, objective: r.input.objective, created_at: r.created_at, updated_at: r.updated_at })) })); return;
      }
      const asset = Object.hasOwn(assets, path) ? assets[path] : undefined;
      if (asset) {
        method(req, res, ['GET', 'HEAD']);
        const data = await readFile(join(config.webDir, asset));
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(200, { 'Content-Type': contentTypes[extname(asset)] ?? 'application/octet-stream', 'Content-Length': data.byteLength, 'Cache-Control': 'no-cache' });
        res.end(req.method === 'HEAD' ? undefined : data); return;
      }
      throw new AppError('not_found', '页面或对象不存在。', 404);
    })().catch(error => {
      try {
        if (!req.complete && !res.headersSent && !res.destroyed && !res.writableEnded) res.setHeader('Connection', 'close');
        if (!req.destroyed) req.resume();
        json(res, error instanceof AppError ? error.status : 500, failure(error));
      } catch { if (!res.destroyed) res.destroy(); }
    }).finally(() => {
      activeHandlers -= 1;
      if (activeHandlers === 0) for (const resolve of waiters.splice(0)) resolve();
    });
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  return Object.assign(server, {
    beginShutdown() { closing = true; },
    waitForHandlers(): Promise<void> { return activeHandlers === 0 ? Promise.resolve() : new Promise(resolve => waiters.push(resolve)); }
  });
}
