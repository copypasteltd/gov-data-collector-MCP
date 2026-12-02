import{createHash,randomUUID}from'node:crypto';
import type{PoolClient}from'pg';
import type{Repository}from'../storage/repository.js';
import{ADVISORY_NAMESPACE}from'../storage/schema.js';
import{AppError}from'./errors.js';
import type{Principal,ResearchRecord,ResearchResult}from'./types.js';
import{string}from'./validation.js';
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
async function one(c:PoolClient,sql:string,args:unknown[]=[]){return(await c.query(sql,args)).rows[0];}
async function event(c:PoolClient,id:string,kind:string,message:string){const r=await one(c,'UPDATE research SET event_seq=event_seq+1 WHERE research_id=$1 RETURNING event_seq',[id]);await c.query('INSERT INTO events(research_id,seq,time,kind,message) VALUES($1,$2,now(),$3,$4)',[id,r.event_seq,kind,message]);}
function admin(p:Principal){if(!p.admin)throw new AppError('not_found','原会话补证需要管理员权限。',403);}
export interface EvidenceSupplementRuntime {runtime_ready:boolean;supports_supplement:boolean;supplement_preparing?:boolean}
export interface EvidenceSupplementStatus {
 research_id:string;review_id:string;run_id:string;review_status:string;run_status:string;research_status:string;research_stage:string;
 result_sha256:string;once_used:boolean;history_count:number;hint_count:number;hints:{parent_url:string;attachments:{url:string;title:string;kind:string}[]}[];
 eligible:boolean;blockers:string[];can_approve:boolean;can_reject:boolean;runtime_ready:boolean;supports_supplement:boolean;checked_at:string;notice:string;
}
export function expectedEvidenceDigest(value:unknown):string|undefined{
 if(value===undefined)return undefined;
 if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))throw new AppError('invalid_input','expected_result_sha256必须是64位小写SHA-256摘要。');
 return value;
}
function assertExpectedDigest(expected:string|undefined,current:unknown):void{
 if(expected!==undefined&&expected!==current)throw new AppError('idempotency_conflict','结果快照已变化，请重新读取全文并核对；不会使用旧确认重发操作。');
}
function hintUrl(value:unknown):string|null{
 if(typeof value!=='string'||value.length>3000||/[\x00-\x20\x7f\\]/.test(value))return null;
 try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!/(^|\.)gov\.cn$/i.test(u.hostname))return null;u.hash='';return u.href;}catch{return null;}
}
async function observedHints(c:PoolClient,watchId:string){
 const rows=(await c.query('SELECT url,observed_links FROM maintenance_sources WHERE watch_id=$1 AND enabled ORDER BY source_id LIMIT 12',[watchId])).rows;
 return rows.flatMap(source=>{const parent=hintUrl(source.url);if(!parent)return[];const attachments=(Array.isArray(source.observed_links)?source.observed_links:[]).slice(0,10).flatMap((item:any)=>{
  const url=hintUrl(item?.url);if(!url||new URL(url).hostname!==new URL(parent).hostname||typeof item.title!=='string'||item.title.length>400||!['pdf','docx','xlsx','zip','unsupported'].includes(item.kind))return[];
  return[{url,title:item.title,kind:item.kind as string}];
 });return[{parent_url:parent,attachments}];});
}
/** Read-only advice; the write transaction repeats every eligibility and digest check. */
export async function evidenceSupplementStatusIn(c:PoolClient,p:Principal,id:string,runtime:EvidenceSupplementRuntime):Promise<EvidenceSupplementStatus>{
 admin(p);
 const review=await one(c,'SELECT * FROM maintenance_reviews WHERE research_id=$1',[id]);if(!review)throw new AppError('not_found','维护研究待审快照不存在。');
 const run=await one(c,'SELECT * FROM maintenance_runs WHERE run_id=$1',[review.run_id]);
 const record=await one(c,'SELECT * FROM research WHERE research_id=$1',[id]);
 if(!record||!run||record.user_id!==p.user_id||run.owner_user_id!==p.user_id)throw new AppError('not_found','研究不属于当前拥有者。',403);
 const watch=await one(c,'SELECT current_public_id FROM maintenance_watches WHERE watch_id=$1',[review.watch_id]);
 const hints=await observedHints(c,String(review.watch_id));
 const event=await one(c,"SELECT seq FROM events WHERE research_id=$1 AND kind='evidence_supplement_started' LIMIT 1",[id]);
 const history=await one(c,'SELECT count(*)::int count FROM maintenance_review_revisions WHERE review_id=$1',[review.review_id]);
 const active=await one(c,"SELECT research_id FROM research WHERE research_id<>$1 AND status IN ('queued','starting','running','needs_input','cancel_pending','interrupted') LIMIT 1",[id]);
 const published=await one(c,'SELECT public_id FROM publications WHERE research_id=$1 LIMIT 1',[id]);
 const once=record.evidence_supplement_started===true||!!event,match=!!record.result_json&&sha(record.result_json)===review.result_sha256&&sha(review.result_json)===review.result_sha256;
 const linked=run.research_id===id&&run.watch_id===review.watch_id,base=linked&&review.status==='pending'&&run.status==='awaiting_review';
 const hintCount=hints.reduce((n,s)=>n+s.attachments.length,0),blockers:string[]=[];
 if(review.status!=='pending')blockers.push('review_not_pending');if(!linked||run.status!=='awaiting_review')blockers.push('run_not_awaiting_review');
 if(record.status!=='completed')blockers.push('research_not_completed');if(record.result_json?.partial!==true)blockers.push('partial_required');
 if(!record.harness_session_id)blockers.push('native_session_missing');if(watch?.current_public_id||published)blockers.push('already_published');
 if(once)blockers.push('supplement_used');if(active)blockers.push('unsettled_work');if(!match)blockers.push('result_changed');if(!hintCount)blockers.push('attachment_hints_missing');
 if(!runtime.runtime_ready)blockers.push('runtime_unavailable');if(!runtime.supports_supplement)blockers.push('supplement_not_supported');if(runtime.supplement_preparing)blockers.push('supplement_preparing');
 return{research_id:id,review_id:String(review.review_id),run_id:String(run.run_id),review_status:String(review.status),run_status:String(run.status),research_status:String(record.status),research_stage:String(record.stage),result_sha256:String(review.result_sha256),once_used:once,history_count:Number(history?.count??0),hint_count:hintCount,hints,eligible:blockers.length===0,blockers,
  can_approve:base&&record.status==='completed'&&match&&record.result_json?.origin==='real'&&Array.isArray(record.result_json.policies)&&record.result_json.policies.length>0,
  can_reject:base&&(record.status==='completed'||record.evidence_supplement_started===true&&['failed','cancelled'].includes(record.status)),runtime_ready:runtime.runtime_ready,supports_supplement:runtime.supports_supplement,
  checked_at:new Date().toISOString(),notice:'资格检查只读、不预留执行槽、不消耗一次补证机会，也不授权执行；提交仍重新核对摘要、状态、私有权限与once标记。补证是额外模型轮次，受理不等于完成，未知效果不自动重发。'};
}
export async function evidenceSupplementStatus(repo:Repository,p:Principal,id:string,runtime:EvidenceSupplementRuntime){admin(p);return repo.readGeography(c=>evidenceSupplementStatusIn(c,p,id,runtime));}

/** Explicit once-only continuation; never a new research admission or an automatic retry. */
export async function beginEvidenceSupplement(repo:Repository,p:Principal,id:string,note:string,expectedResultSha256?:string){
 const expected=expectedEvidenceDigest(expectedResultSha256);admin(p);if(typeof note!=='string'||!note.trim()||note.length>2000)throw new AppError('invalid_input','补证须提供1至2000字说明。');note=string(note,'note',2000,true);
 return repo.writeGeography(async c=>{
  await c.query('SELECT pg_advisory_xact_lock($1::int,$2::int)',[ADVISORY_NAMESPACE,40]);
  const review=await one(c,'SELECT * FROM maintenance_reviews WHERE research_id=$1 FOR UPDATE',[id]);if(!review)throw new AppError('not_found','维护研究待审快照不存在。');
  const run=await one(c,'SELECT * FROM maintenance_runs WHERE run_id=$1 FOR UPDATE',[review.run_id]);
  const watch=await one(c,'SELECT * FROM maintenance_watches WHERE watch_id=$1 FOR UPDATE',[review.watch_id]);
  const record=await one(c,'SELECT * FROM research WHERE research_id=$1 AND user_id=$2 FOR UPDATE',[id,p.user_id]);
  if(!record||run.owner_user_id!==p.user_id)throw new AppError('not_found','研究不属于当前拥有者。',403);
  assertExpectedDigest(expected,review.result_sha256);
  if(review.status!=='pending'||run.status!=='awaiting_review'||record.status!=='completed'||!record.harness_session_id||record.result_json?.partial!==true||watch.current_public_id||await one(c,'SELECT public_id FROM publications WHERE research_id=$1',[id]))throw new AppError('invalid_state','仅未公开、已完成partial且仍待审的原研究可补证。');
  if(record.evidence_supplement_started||await one(c,"SELECT seq FROM events WHERE research_id=$1 AND kind='evidence_supplement_started' LIMIT 1",[id]))throw new AppError('invalid_state','本研究已使用一次补证，不重复调用模型。');
  if(await one(c,"SELECT research_id FROM research WHERE research_id<>$1 AND status IN ('queued','starting','running','needs_input','cancel_pending','interrupted') LIMIT 1",[id]))throw new AppError('not_ready','须等待原单执行槽及队列全部空闲后再补证。');
  if(sha(record.result_json)!==review.result_sha256||sha(review.result_json)!==review.result_sha256)throw new AppError('invalid_state','研究与原待审快照已变化，拒绝覆盖。');
  const hints=await observedHints(c,String(watch.watch_id));
  if(!hints.some(source=>source.attachments.length))throw new AppError('not_ready','尚无实际观察到的官方附件线索；先完成正常来源检查，不消耗补证机会。');
  await c.query('INSERT INTO maintenance_review_revisions(review_id,revision,result_sha256,result_json,reason) VALUES($1,1,$2,$3::jsonb,$4)',[review.review_id,review.result_sha256,JSON.stringify(review.result_json),note]);
  await c.query("UPDATE research SET evidence_supplement_started=TRUE,status='starting',stage='evidence_supplement_preparing',started_at=now(),finished_at=NULL,error_json=NULL,question_json=NULL,updated_at=now() WHERE research_id=$1",[id]);
  await event(c,id,'evidence_supplement_started','管理员明确启动原会话一次补证；原partial待审快照已保存，不新增研究受理、不自动公开。');
  await c.query("INSERT INTO maintenance_audit_events(event_id,watch_id,run_id,review_id,actor,action,detail_json) VALUES($1,$2,$3,$4,$5,'evidence_supplement_started',$6::jsonb)",[randomUUID(),review.watch_id,run.run_id,review.review_id,p.user_id,JSON.stringify({old_result_sha256:review.result_sha256,note})]);
  return{review_id:String(review.review_id),hints,original_sha256:String(review.result_sha256)};
 });
}
/** Save native completion and the new pending-review digest atomically; old evidence stays immutable. */
export async function finishEvidenceSupplement(repo:Repository,record:ResearchRecord,result:ResearchResult,resultPath:string|null):Promise<boolean>{
 return repo.writeGeography(async c=>{
  await c.query('SELECT pg_advisory_xact_lock($1::int,$2::int)',[ADVISORY_NAMESPACE,40]);
  if(!await one(c,"SELECT seq FROM events WHERE research_id=$1 AND kind='evidence_supplement_started' LIMIT 1",[record.research_id]))return false;
  const review=await one(c,'SELECT * FROM maintenance_reviews WHERE research_id=$1 FOR UPDATE',[record.research_id]);
  if(!review||review.status!=='pending')throw new AppError('invalid_state','补证对应的待审快照已变化。');
  const run=await one(c,'SELECT * FROM maintenance_runs WHERE run_id=$1 FOR UPDATE',[review.run_id]);const actual=await one(c,'SELECT * FROM research WHERE research_id=$1 FOR UPDATE',[record.research_id]);
  if(run.status!=='awaiting_review'||actual.user_id!==record.user_id||!(['running','interrupted','cancel_pending'].includes(actual.status)||actual.status==='failed'&&actual.stage==='result_format_error'))throw new AppError('invalid_state','原补证状态不允许完成写回。');
  const completed=await one(c,"SELECT e.seq FROM events e WHERE e.research_id=$1 AND e.kind='turn/end' AND e.message='turn ended: completed' AND e.seq>(SELECT max(seq) FROM events WHERE research_id=$1 AND kind='evidence_supplement_started') AND EXISTS(SELECT 1 FROM events w WHERE w.research_id=e.research_id AND w.kind='wait_completed' AND w.message LIKE '%last turn=completed%' AND w.seq>e.seq) AND NOT EXISTS(SELECT 1 FROM events later WHERE later.research_id=e.research_id AND later.kind='turn/end' AND later.seq>e.seq) LIMIT 1",[record.research_id]);if(!completed)throw new AppError('invalid_state','缺少补证回合真实completed与wait终结证据，拒绝写回。');
  if(!await one(c,'SELECT review_id FROM maintenance_review_revisions WHERE review_id=$1 AND revision=1',[review.review_id]))throw new AppError('invalid_state','缺少原结果快照，拒绝补证覆盖。');
  await c.query("UPDATE research SET status='completed',stage='completed',result_json=$2::jsonb,result_path=$3,question_json=NULL,error_json=NULL,finished_at=now(),updated_at=now() WHERE research_id=$1",[record.research_id,JSON.stringify(result),resultPath]);
  await c.query('UPDATE maintenance_reviews SET result_json=$2::jsonb,result_sha256=$3 WHERE review_id=$1',[review.review_id,JSON.stringify(result),sha(result)]);
  await event(c,record.research_id,'evidence_supplement_completed','原会话补证已真实结束，新结果保持私有待审，原partial快照保留。');
  await event(c,record.research_id,'completed','原生补证结果已保存，未自动公开。');
  await c.query("INSERT INTO maintenance_audit_events(event_id,watch_id,run_id,review_id,actor,action,detail_json) VALUES($1,$2,$3,$4,$5,'evidence_supplement_completed',$6::jsonb)",[randomUUID(),review.watch_id,run.run_id,review.review_id,record.user_id,JSON.stringify({previous_sha256:review.result_sha256,result_sha256:sha(result)})]);return true;
 });
}
export async function evidenceReviewHistory(repo:Repository,p:Principal,id:string){
 admin(p);return repo.readGeography(async c=>{
  const review=await one(c,'SELECT v.review_id FROM maintenance_reviews v JOIN research r USING(research_id) WHERE v.research_id=$1 AND r.user_id=$2',[id,p.user_id]);if(!review)throw new AppError('not_found','研究待审快照不存在。');
  const items=(await c.query('SELECT revision,result_sha256,result_json,reason,recorded_at FROM maintenance_review_revisions WHERE review_id=$1 ORDER BY revision LIMIT 2',[review.review_id])).rows;
  if(items.length>1||items.some(item=>Number(item.revision)!==1||typeof item.result_sha256!=='string'||sha(item.result_json)!==item.result_sha256))throw new AppError('invalid_state','私有证据历史完整性校验失败，未返回损坏的原快照。');
  return{research_id:id,review_id:String(review.review_id),items,notice:'私有补证历史保留原结果；不是公开政策版本，不重新运行模型。哈希只验证保存内容一致性，不证明原文真实性或法律效力。'};
 });
}
