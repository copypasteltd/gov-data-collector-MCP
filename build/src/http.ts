import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { AppConfig } from './config.js';
import { principalFromRequest, requirePrincipal } from './auth.js';
import{evidenceReviewHistory,expectedEvidenceDigest}from'./domain/evidence-supplement.js';
import { AppError, failure, success } from './domain/errors.js';
import { fields, id, integer, object, string } from './domain/validation.js';
import type { PolicyService } from './domain/policy-service.js';
import type { ResearchService } from './domain/research-service.js';
import type { AreaService } from './domain/area-service.js';
import type { Repository } from './storage/repository.js';
import type { MaintenanceService } from './maintenance/service.js';
import { handleMcp, toolDefinitions } from './mcp.js';
import{servePublicSkill,PUBLIC_SKILL_CANONICAL}from'./public-skill.js';
export interface ApplicationServices { config: AppConfig; repository: Repository; research: ResearchService; policies: PolicyService; areas?: AreaService; maintenance?: MaintenanceService }
function json(res: ServerResponse, status: number, value: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  if (res.headersSent) { res.destroy(); return; }
  const payload = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(payload);
}
function markdown(res:ServerResponse,value:string,filename:string):void{
  if(res.destroyed||res.writableEnded)return;
  const bytes=Buffer.from(value,'utf8');res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':'attachment; filename="'+filename+'"','Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);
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
function requiredResultDigest(value:unknown):string{
 const result=expectedEvidenceDigest(value);if(!result)throw new AppError('invalid_input','运营写操作须携带页面已展示的expected_result_sha256，请先读取并核对结果。');return result;
}
function externalBase(config: AppConfig): string { const base = config.publicBaseUrl ?? ('http://' + (config.host.includes(':') ? '[' + config.host + ']' : config.host) + ':' + config.port); return base.endsWith('/') ? base.slice(0, -1) : base; }
function urlOrigin(req:IncomingMessage,config:AppConfig):string {
  if (config.publicBaseUrl) return new URL(config.publicBaseUrl).origin;
  return 'http://'+(req.headers.host??(config.host+':'+config.port));
}
const assets: Record<string, string> = { '/': 'index.html', '/index.html': 'index.html', '/styles.css': 'styles.css', '/app.js': 'app.js', '/favicon.svg': 'favicon.svg' };
const contentTypes: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
export type ApplicationServer = Server & { beginShutdown(): void; waitForHandlers(): Promise<void> };
export function createHttpServer(services: ApplicationServices): ApplicationServer {
  const { config, research, policies, repository, areas, maintenance } = services;
  let closing = false;
  let activeHandlers = 0;
  const waiters: (() => void)[] = [];
  const traffic = new Map<string,{window:number;reads:number;writes:number}>();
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
      if(await servePublicSkill(req,res,config.webDir))return;
      const url = new URL(req.url ?? '/', 'http://application.local');
      const path = url.pathname;
      if (path.startsWith('/api/') || path==='/mcp') {
        const now=Date.now(), ip=req.socket.remoteAddress??'unknown'; let bucket=traffic.get(ip);
        if (!bucket || now-bucket.window>=60000) { bucket={window:now,reads:0,writes:0};traffic.set(ip,bucket); }
        const write=!['GET','HEAD'].includes(req.method??''); if (write) bucket.writes++; else bucket.reads++;
        if (traffic.size>10000) for(const [key,value] of traffic) if(now-value.window>=60000)traffic.delete(key);
        if(bucket.reads>300||bucket.writes>120||activeHandlers>80){res.setHeader('Retry-After','60');throw new AppError('runtime_unavailable','请求过于频繁，请稍后重试。',429);}
      }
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
        json(res, 200, success({ name: '策源 · Policy Harness', version: '0.1.0', mcp_path: '/mcp', mcp_url: externalBase(config) + '/mcp', skill_url:externalBase(config)+'/skill.md', skill_canonical_url:externalBase(config)+PUBLIC_SKILL_CANONICAL, skill_download_url:externalBase(config)+'/skills/policy-research-mcp.zip', transport: 'streamable-http', runtime: research.runtimeInfo(), tools: toolDefinitions, origin: 'real', notes: ['当前服务已启动；运行时state区分未启动与原生SDK握手完成。真实研究结果仍需逐条核对原文与缺口。', '研究由独立DeepSeek Harness原生会话执行，不自建Agent。', '无公开内容时显示空库，不自动注入演示政策。', '应用提供内部HTTP，CF外部接入由运营者自行安排。'] })); return;
      }
      if (path === '/api/health') { method(req, res, ['GET']); json(res, 200, success({...research.health(),maintenance:maintenance?.runtime()??null})); return; }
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
      if (path === '/api/maintenance/public' || path === '/api/maintenance/changes') {
        method(req,res,['GET']); if (!config.anonymousPublicRead) requirePrincipal(principalFromRequest(req,config));
        if (!maintenance) throw new AppError('not_ready','持续维护尚未配置。',503);
        json(res,200,success(path.endsWith('/changes') ? {items:await maintenance.store.listChanges(queryInt(url.searchParams.get('limit'),'limit',30,1,100))} : await maintenance.status()));return;
      }
      const versionsPath=new RegExp('^/api/publications/([^/]+)/versions$').exec(path);
      if(versionsPath){method(req,res,['GET']);if(!config.anonymousPublicRead)requirePrincipal(principalFromRequest(req,config));json(res,200,success(await policies.publicVersions(pathId(versionsPath[1]!,'public_id'),{limit:queryInt(url.searchParams.get('limit'),'limit',10,1,20),...(url.searchParams.has('before_version')?{before_version:queryInt(url.searchParams.get('before_version'),'before_version',1,1,2147483647)}:{})})));return;}
      const snapshotPath=new RegExp('^/api/publications/([^/]+)/snapshot(/policies/([^/]+)(/report)?)?$').exec(path);
      if(snapshotPath){method(req,res,['GET']);if(!config.anonymousPublicRead)requirePrincipal(principalFromRequest(req,config));const publicId=pathId(snapshotPath[1]!,'public_id');if(!snapshotPath[3]){json(res,200,success(await policies.publicSnapshot(publicId)));return;}const policyId=pathId(snapshotPath[3],'policy_id');if(snapshotPath[4]){const result=await policies.archivedReport(publicId,policyId);markdown(res,result.report,'policy-snapshot-'+publicId+'-'+policyId+'.md');return;}json(res,200,success(await policies.archivedDetail(publicId,policyId)));return;}
      const historyPath = new RegExp('^/api/publications/([^/]+)/history$').exec(path);
      if (historyPath) {
        method(req,res,['GET']); if (!config.anonymousPublicRead) requirePrincipal(principalFromRequest(req,config));
        if (!maintenance) throw new AppError('not_ready','版本记录不可用。',503);
        json(res,200,success({items:await maintenance.store.publicationHistory(pathId(historyPath[1]!,'public_id'))}));return;
      }
      const declarationHistory=new RegExp('^/api/publications/([^/]+)/review-declarations$').exec(path);
      if(declarationHistory){method(req,res,['GET']);if(!config.anonymousPublicRead)requirePrincipal(principalFromRequest(req,config));if(!maintenance?.declarations)throw new AppError('not_ready','公开复核声明记录不可用。',503);json(res,200,success(await maintenance.declarations.publicHistory(pathId(declarationHistory[1]!,'public_id'),{limit:queryInt(url.searchParams.get('limit'),'limit',20,1,50),...(url.searchParams.has('before_revision')?{before_revision:queryInt(url.searchParams.get('before_revision'),'before_revision',1,1,101)}:{})})));return;}
      if (path.startsWith('/api/admin/maintenance')) {
        if (!maintenance) throw new AppError('not_ready','持续维护尚未配置。',503);
        const principal=maintenance.requireAdmin(principalFromRequest(req,config));
        if (!['GET','HEAD'].includes(req.method??'')) {
          const origin=req.headers.origin; if (origin && origin!==urlOrigin(req,config)) throw new AppError('not_found','管理写操作不接受跨来源请求。',403);
        }
        const declarationPath=new RegExp('^/api/admin/maintenance/publications/([^/]+)/(review-subject|review-declarations)$').exec(path);
        if(declarationPath){if(!maintenance.declarations)throw new AppError('not_ready','公开复核声明尚未配置。',503);const publicId=pathId(declarationPath[1]!,'public_id');if(declarationPath[2]==='review-subject'){method(req,res,['GET']);json(res,200,success(await maintenance.declarations.subject(principal,publicId)));return;}method(req,res,['POST']);const input=object(await body(req));fields(input,['expected_revision','expected_snapshot_sha256','actor_kind','statement','limitations','confirm_public_statement','privacy_checked','no_legal_certification']);json(res,201,success(await maintenance.declarations.declare(principal,publicId,input)));return;}
        if (path==='/api/admin/maintenance') {method(req,res,['GET']);json(res,200,success(await maintenance.adminStatus(principal)));return;}
        if (path==='/api/admin/maintenance/watches') {
          method(req,res,['GET','POST']);json(res,200,success(req.method==='GET'?{items:await maintenance.store.listWatches()}:await maintenance.saveWatch(principal,await body(req))));return;
        }
        const watchPath=new RegExp('^/api/admin/maintenance/watches/([^/]+)(/check)?$').exec(path);
        if (watchPath) {
          const watchId=pathId(watchPath[1]!,'watch_id');
          if (watchPath[2]) {method(req,res,['POST']);await body(req);json(res,200,success(await maintenance.requestCheck(principal,watchId)));return;}
          method(req,res,['PUT']);json(res,200,success(await maintenance.saveWatch(principal,await body(req),watchId)));return;
        }
        const evidencePath=new RegExp('^/api/admin/maintenance/research/([^/]+)/(supplement-evidence|evidence-history|supplement-status)$').exec(path);
        if(evidencePath){const id=pathId(evidencePath[1]!,'research_id');if(evidencePath[2]==='supplement-status'){method(req,res,['GET']);json(res,200,success(await research.supplementStatus(principal,id)));return;}if(evidencePath[2]==='evidence-history'){method(req,res,['GET']);json(res,200,success(await evidenceReviewHistory(repository,principal,id)));return;}method(req,res,['POST']);const input=object(await body(req));fields(input,['confirm_supplement','note','expected_result_sha256']);if(input.confirm_supplement!==true)throw new AppError('invalid_input','原会话补证需明确confirm_supplement=true，一次执行、未知不重发。');json(res,200,success(await research.supplementEvidence(principal,id,string(input.note,'note',2000,true),requiredResultDigest(input.expected_result_sha256))));return;}
        const recoverPath=new RegExp('^/api/admin/maintenance/runs/([^/]+)/recover-result$').exec(path);
        if(recoverPath){
          method(req,res,['POST']);const input=object(await body(req));fields(input,['confirm_recover']);if(input.confirm_recover!==true)throw new AppError('invalid_input','重收录需明确confirm_recover=true；不会再次运行模型。');
          const run=await repository.readGeography(async client=>(await client.query('SELECT run_id,research_id FROM maintenance_runs WHERE run_id=$1 AND owner_user_id=$2',[pathId(recoverPath[1]!,'run_id'),principal.user_id])).rows[0]);
          if(!run?.research_id)throw new AppError('not_found','维护研究不存在。',404);
          await research.recoverCompletedResult(principal,run.research_id);const record=await repository.getResearch(principal.user_id,run.research_id);
          json(res,200,success(await maintenance.store.completeRun(run.run_id,record,maintenance.config.max_pending_reviews)));return;
        }
        if(path==='/api/admin/maintenance/sources'){method(req,res,['GET']);json(res,200,success({items:url.searchParams.get('archived')==='true'&&maintenance.archives?await maintenance.archives.sources(250):await maintenance.store.listSources(url.searchParams.get('watch_id')?pathId(url.searchParams.get('watch_id')!,'watch_id'):undefined),notice:'最多返回250条来源；只有已检查且有留存的版本才可下载归档，不代表全部原件。'}));return;}
        const sourceArchive=new RegExp('^/api/admin/maintenance/sources/([^/]+)/archives(?:/([a-f0-9]{64}))?$').exec(path);
        if(sourceArchive){method(req,res,['GET']);if(!maintenance.archives)throw new AppError('not_ready','私有原件归档未启用。',503);const sourceId=pathId(sourceArchive[1]!,'source_id');if(!sourceArchive[2]){json(res,200,success(await maintenance.archives.list(sourceId,10)));return;}const item=await maintenance.archives.get(sourceId,sourceArchive[2]);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="source-'+sourceArchive[2]+'.bin"','Content-Length':item.bytes.length,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Cache-Control':'no-store'});res.end(item.bytes);return;}
        if(path==='/api/admin/maintenance/candidates'){
          method(req,res,['GET']);const state=url.searchParams.get('status')??'new';if(!['new','admitted','dismissed','all'].includes(state))throw new AppError('invalid_input','候选状态不支持。');
          json(res,200,success(await maintenance.store.listCandidates({status:state==='all'?undefined:state as 'new'|'admitted'|'dismissed',watch_id:url.searchParams.get('watch_id')?pathId(url.searchParams.get('watch_id')!,'watch_id'):undefined,limit:queryInt(url.searchParams.get('limit'),'limit',50,1,100),offset:queryInt(url.searchParams.get('offset'),'offset',0,0,5000)},maintenance.config,principal)));return;
        }
        const candidateDecision=new RegExp('^/api/admin/maintenance/candidates/([^/]+)/(admit|dismiss)$').exec(path);
        if(candidateDecision){method(req,res,['POST']);const input=object(await body(req));fields(input,['note']);const note=string(input.note,'note',2000,true),candidateId=pathId(candidateDecision[1]!,'candidate_id');const result=candidateDecision[2]==='admit'?await maintenance.store.admitCandidate(candidateId,maintenance.config,principal,note):await maintenance.store.dismissCandidate(candidateId,principal,note);json(res,200,success({...result,notice:candidateDecision[2]==='admit'?'已登记逐文档研究主题；仍须来源检查、日预算、原生执行与公开复核，不代表已研究或公开。':'已记录排除理由；未启动模型或改变公开政策。'}));return;}
        if (path==='/api/admin/maintenance/reviews') {
          method(req,res,['GET']); const state=url.searchParams.get('status')??'pending';
          if (!['pending','approved','rejected'].includes(state)) throw new AppError('invalid_input','审核状态不正确。');
          json(res,200,success({items:await maintenance.store.listReviews(state,queryInt(url.searchParams.get('limit'),'limit',50,1,100),principal)}));return;
        }
        const reviewPath=new RegExp('^/api/admin/maintenance/reviews/([^/]+)(/(approve|reject))?$').exec(path);
        if (reviewPath) {
          const reviewId=pathId(reviewPath[1]!,'review_id');
          if (!reviewPath[3]) {method(req,res,['GET']);json(res,200,success(await maintenance.store.getReview(reviewId,principal,research.supplementRuntime())));return;}
          method(req,res,['POST']);const input=object(await body(req));
          if (reviewPath[3]==='reject') {fields(input,['note','expected_result_sha256']);json(res,200,success(await maintenance.store.rejectReview(reviewId,string(input.note,'note',2000,true),principal,requiredResultDigest(input.expected_result_sha256))));return;}
          fields(input,['confirm_public','privacy_checked','acknowledge_gaps','acknowledge_source_change','note','expected_result_sha256']);
          if (input.confirm_public!==true || input.privacy_checked!==true || typeof input.acknowledge_gaps!=='boolean' || (input.acknowledge_source_change!==undefined&&typeof input.acknowledge_source_change!=='boolean')) throw new AppError('invalid_input','发布必须明确确认公开、隐私检查和缺口；来源变化确认必须为boolean。');
          const approved=await maintenance.store.approveReview(reviewId,{confirm_public:true,privacy_checked:true,acknowledge_gaps:input.acknowledge_gaps,acknowledge_source_change:input.acknowledge_source_change===true,note:string(input.note,'note',2000,true),expected_result_sha256:requiredResultDigest(input.expected_result_sha256)},principal);
          json(res,200,success({public_id:approved.publication.public_id,version:approved.version,partial:approved.publication.partial,policy_count:approved.publication.policies.length}));return;
        }
        throw new AppError('not_found','管理路径不存在。',404);
      }
      if (path === '/api/catalog') {
        method(req, res, ['GET']); const p = principalFromRequest(req, config); if (!config.anonymousPublicRead) requirePrincipal(p);
        const q = url.searchParams;
        const limit = queryInt(q.get('limit'), 'limit', 20, 1, 50), offset = queryInt(q.get('offset'), 'offset', 0, 0, 100000);
        json(res, 200, success(await policies.catalog({ query: q.get('q') ?? '', region: q.get('region') ?? '', topic: q.get('topic') ?? '', window: q.get('window') ?? '', limit, offset }))); return;
      }
      const publicReport=new RegExp('^/api/catalog/([^/]+)/([^/]+)/report$').exec(path);
      if(publicReport){method(req,res,['GET']);if(!config.anonymousPublicRead)requirePrincipal(principalFromRequest(req,config));const publicId=pathId(publicReport[1]!,'public_id'),policyId=pathId(publicReport[2]!,'policy_id');const output=await policies.publicReport(publicId,policyId);markdown(res,output.report,'policy-'+publicId+'.md');return;}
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
        if (req.method==='POST' && maintenance) {
          const managed=await repository.readGeography(client=>client.query('SELECT 1 FROM maintenance_runs WHERE research_id=$1 LIMIT 1',[researchId]));
          if (managed.rows.length) throw new AppError('invalid_state','持续维护成果须从审核待办确认后发布，不能绕过版本审核。',409);
        }
        if (req.method === 'DELETE') { json(res, 200, success(await policies.unpublish(principal, researchId))); return; }
        const input = object(await body(req)); fields(input, ['confirm_public', 'title','public_scope','as_of']);
        if (input.confirm_public !== true) throw new AppError('invalid_input', '公开研究须明确confirm_public=true。');
        json(res, 200, success(await policies.publish(principal, researchId, string(input.title, 'title', 500) || undefined,{public_scope:input.public_scope,as_of:input.as_of}))); return;
      }
      const privateReport=new RegExp('^/api/research/([^/]+)/report$').exec(path);
      if(privateReport){method(req,res,['GET']);const principal=requirePrincipal(principalFromRequest(req,config));const id=pathId(privateReport[1]!,'research_id'),output=await research.get(principal,id,'report');if(!('report'in output)||typeof output.report!=='string')throw new AppError('not_ready','结构化报告尚未就绪。',409);markdown(res,output.report,id+'.md');return;}
      const privateResult = new RegExp('^/api/research/([^/]+)$').exec(path);
      if (privateResult) {
        method(req, res, ['GET']); const principal = requirePrincipal(principalFromRequest(req, config));
        const view = url.searchParams.get('view') ?? 'status';
        if (!['status', 'result', 'events','report'].includes(view)) throw new AppError('invalid_input', 'view不正确。');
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
