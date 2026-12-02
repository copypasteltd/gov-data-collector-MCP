import {before,after,describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Pool} from 'pg';
import {Repository} from '../dist/storage/repository.js';
import {MaintenanceRepository} from '../dist/maintenance/repository.js';
import {PublicReviewDeclarationStore,publicReviewDeclarationSha256} from '../dist/maintenance/review-declarations.js';
import {PolicyService} from '../dist/domain/policy-service.js';
// Opt-in only: importing this file with the TEST URL unset opens no connection and emits no dist.
const database='policy_harness_verify_maintenance',configured=process.env.POLICY_MAINTENANCE_TEST_DATABASE_URL;
const guard=name=>assert.equal(name,database,'Refusing any database other than the exact dedicated maintenance TEST database');
let connectionString;if(configured!==undefined){connectionString=configured.trim();assert.ok(connectionString,'Explicit TEST URL is empty');const u=new URL(connectionString);assert.ok(['postgres:','postgresql:'].includes(u.protocol)&&!u.search&&!u.hash,'PostgreSQL TEST URL without query overrides required');assert.equal(u.pathname,'/'+database);guard(decodeURIComponent(u.pathname.slice(1)));}
const skip=connectionString?false:'POLICY_MAINTENANCE_TEST_DATABASE_URL unset: dedicated TEST PostgreSQL only; no fallback or connection.';
const prefix='public-snapshot-'+randomUUID(),owner=prefix+'-PRIVATE-owner',principal={user_id:owner,admin:true};
const privateNote='PRIVATE operator note '+prefix,privateGoal='PRIVATE research goal '+prefix,privateModel='PRIVATE model scratch '+prefix;
const quote='SYNTHETIC original policy quote; never changed by source inspection.',label='2025-06-01',clock=()=>new Date('2025-06-02T00:00:00Z');
const watches=new Set(),researchIds=new Set(),publicIds=new Set(),losses=[];
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const sha=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
let sql,repo,maintenance,store,service,verified=false,dailyBefore;
const one=async(text,args=[])=> (await sql.query(text,args)).rows[0];
const daily=async()=> (await sql.query('SELECT * FROM maintenance_daily_limits ORDER BY day')).rows;
async function atomic(fn){const c=await sql.connect();try{await c.query('BEGIN');await fn(c);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function research(){
 const token='snapshot'+randomUUID().replaceAll('-',''),url='https://fixture.gov.cn/'+token;
 const {record}=await repo.createResearch(owner,{objective:privateGoal,region:null,as_of:null,seed_urls:[],limits:{max_runtime_seconds:60,max_turns:3}},randomUUID(),id=>'/not-created/'+id);researchIds.add(record.research_id);
 const doc={document_id:'fixture-doc',title:'SYNTHETIC official fixture',kind:'html',source_url:url,read_at:label,parent_document_id:null,relation:null};
 const evidence={evidence_id:'fixture-evidence',document_id:doc.document_id,quote,locator:'fixture section 1'};
 const payload={research_id:record.research_id,summary:privateGoal,scope:'SYNTHETIC public scope',as_of:label,partial:true,origin:'real',review_note:'SYNTHETIC historical generation note',gaps:['SYNTHETIC limited fixture'],evidence:[evidence],model_scratch:privateModel,policies:[{policy_id:'private-policy',title:token,region:token,topics:[token],summary:'SYNTHETIC original summary',conditions:[],exceptions:[],window:{status:'unknown',start:null,end:null,note:null},next_step:null,documents:[doc],evidence:[evidence],gaps:[],as_of:label,checked_at:label}]};
 await repo.updateResearch(record.research_id,{status:'completed',stage:'completed',result:payload},['queued']);return {record,payload,token,url};
}
async function fixture(managed=true){
 const f=await research();
 if(managed){
  f.w=await maintenance.saveWatch({name:f.token,region:f.token,objective:privateGoal,seed_urls:[f.url],enabled:false,auto_research:false,interval_hours:24,freshness_days:365});watches.add(f.w.watch_id);
  const runId=randomUUID(),reviewId=randomUUID();f.reviewId=reviewId;
  await repo.writeGeography(async c=>{await c.query("UPDATE maintenance_sources SET content_sha256=$2,digest_kind='text',last_checked_at=now(),last_http_status=200,error_code=NULL,last_byte_limit=4096,last_declared_bytes=123 WHERE watch_id=$1",[f.w.watch_id,'b'.repeat(64)]);await c.query("INSERT INTO maintenance_runs(run_id,watch_id,run_key,owner_user_id,generation,basis_sha256,source_basis_json,watch_snapshot_json,status,research_id) VALUES($1,$2,$3,$4,$5,$6,'[]','{}','awaiting_review',$7)",[runId,f.w.watch_id,randomUUID(),owner,f.w.source_generation,'a'.repeat(64),f.record.research_id]);await c.query("INSERT INTO maintenance_reviews(review_id,run_id,watch_id,research_id,status,result_sha256,result_json) VALUES($1,$2,$3,$4,'pending',$5,$6::jsonb)",[reviewId,runId,f.w.watch_id,f.record.research_id,sha(f.payload),JSON.stringify(f.payload)]);});
  f.publication=(await maintenance.approveReview(reviewId,{confirm_public:true,privacy_checked:true,acknowledge_gaps:true,acknowledge_source_change:true,note:privateNote},principal)).publication;
 }else f.publication=await repo.publishResearch(owner,f.record.research_id,'SYNTHETIC unmanaged');
 f.id=f.publication.public_id;publicIds.add(f.id);f.policyId=f.publication.policies[0].policy_id;
 if(managed){const s=await store.subject(principal,f.id);f.rev1=await store.declare(principal,f.id,{expected_revision:0,expected_snapshot_sha256:s.snapshot_sha256,actor_kind:'delegated_ai',statement:'SYNTHETIC revision one',limitations:['No legal assurance'],confirm_public_statement:true,privacy_checked:true,no_legal_certification:true});f.initialState=await store.state(f.id);f.initialStateHash=sha(f.initialState);}
 f.query={collection:'public',query:f.token};return f;
}
function privacy(value,f){const text=JSON.stringify(value);for(const secret of [owner,privateGoal,privateNote,privateModel,f.record.research_id,f.reviewId].filter(Boolean))assert.ok(!text.includes(secret),'Private fixture material leaked');}
function complete(value,f,revision=1){
 privacy(value,f);assert.equal(value.policy.evidence[0].quote,quote);assert.equal(value.policy.checked_at,label);assert.equal(value.operational_review.latest.revision,revision);assert.equal(value.operational_review.snapshot_sha256,f.rev1.snapshot_sha256);
 const source=value.maintenance.inspection.items.find(s=>s.source_url===f.url);assert.ok(source);assert.equal(source.http_status,revision===1?200:404);assert.equal(source.state,revision===1?'checked':'failed');assert.equal(source.error_code,revision===1?null:'HTTP_404');assert.equal(source.byte_limit,4096);assert.equal(source.declared_bytes,123);
 if(revision===1){assert.deepEqual(value.operational_review,f.initialState);assert.equal(sha(value.operational_review),f.initialStateHash);}else assert.equal(value.operational_review.latest.previous_sha256,f.rev1.declaration_sha256);
}
async function amendSource(f){
 const {declaration_sha256:ignored,...previous}=f.rev1,body={...previous,revision:2,declared_at:new Date(Date.parse(f.rev1.declared_at)+1000).toISOString(),approved_at:new Date(f.rev1.approved_at).toISOString(),statement:'SYNTHETIC revision two',previous_sha256:f.rev1.declaration_sha256};f.rev2={...body,declaration_sha256:publicReviewDeclarationSha256(body)};
 await atomic(async c=>{const changed=await c.query("UPDATE maintenance_sources SET last_http_status=404,error_code='HTTP_404',last_checked_at=now() WHERE watch_id=$1 AND url=$2",[f.w.watch_id,f.url]);assert.equal(changed.rowCount,1);await c.query('INSERT INTO maintenance_public_review_declarations(watch_id,version,revision,public_id,declared_at,declared_by,snapshot_sha256,actor_kind,statement,limitations,previous_sha256,declaration_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)',[f.w.watch_id,body.version,body.revision,f.id,body.declared_at,owner,body.snapshot_sha256,body.actor_kind,body.statement,JSON.stringify(body.limitations),body.previous_sha256,f.rev2.declaration_sha256]);});
}
async function withdraw(f){await atomic(async c=>{assert.equal((await c.query('UPDATE maintenance_watches SET current_public_id=NULL WHERE watch_id=$1 AND current_public_id=$2',[f.w.watch_id,f.id])).rowCount,1);assert.equal((await c.query('DELETE FROM publications WHERE public_id=$1 AND research_id=$2',[f.id,f.record.research_id])).rowCount,1);});}
// Pause AFTER the real base query completes; an independent checked-out writer commits BEFORE hydration continues.
async function race(method,read,change,whilePaused){
 const original=repo[method],entered=Promise.withResolvers(),release=Promise.withResolvers();let used=false,pending;
 repo[method]=async function(...args){const base=await original.apply(this,args);if(!used){used=true;entered.resolve();await release.promise;}return base;};
 try{pending=read();await Promise.race([entered.promise,pending.then(()=>{throw Error('Base barrier was not reached');})]);await change();repo[method]=original;if(whilePaused)await whilePaused();}
 finally{repo[method]=original;release.resolve();if(pending)await pending.catch(()=>{});}
 return pending;
}
describe('Public API coherent read snapshot / dedicated opt-in PostgreSQL',{concurrency:false,timeout:30000},()=>{
 before(async()=>{if(!connectionString)return;sql=new Pool({connectionString,max:2,connectionTimeoutMillis:10000,statement_timeout:15000});sql.on('error',e=>losses.push(e));guard((await one('SELECT current_database() name')).name);verified=true;repo=new Repository({connectionString,max:6,connectionTimeoutMs:10000,idleTimeoutMs:30000,statementTimeoutMs:15000,applicationName:prefix});await repo.initialize();await repo.acquireRuntimeLock(e=>losses.push(e));maintenance=new MaintenanceRepository(repo);store=new PublicReviewDeclarationStore(repo);service=new PolicyService(repo,maintenance,clock,store);dailyBefore=await daily();});
 after(async()=>{try{if(verified&&repo){await repo.writeGeography(async c=>{
  const ids=[...watches],rs=[...researchIds],pubs=[...publicIds];
  await c.query('DELETE FROM maintenance_public_review_declarations WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM maintenance_audit_events WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('UPDATE maintenance_watches SET current_public_id=NULL,last_research_id=NULL WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM maintenance_publication_versions WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM maintenance_review_revisions WHERE review_id IN(SELECT review_id FROM maintenance_reviews WHERE watch_id=ANY($1::text[]))',[ids]);
  await c.query('DELETE FROM maintenance_reviews WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM maintenance_runs WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM maintenance_source_archives WHERE source_id IN(SELECT source_id FROM maintenance_sources WHERE watch_id=ANY($1::text[]))',[ids]);
  await c.query('DELETE FROM maintenance_source_revisions WHERE source_id IN(SELECT source_id FROM maintenance_sources WHERE watch_id=ANY($1::text[]))',[ids]);
  await c.query('UPDATE maintenance_sources SET parent_source_id=NULL WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM maintenance_sources WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM publications WHERE public_id=ANY($1::text[]) AND research_id=ANY($2::text[])',[pubs,rs]);
  await c.query('DELETE FROM maintenance_watches WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM events WHERE research_id=ANY($1::text[])',[rs]);
  await c.query('DELETE FROM research WHERE research_id=ANY($1::text[]) AND user_id=$2',[rs,owner]);
 });assert.deepEqual(await daily(),dailyBefore);assert.equal((await one('SELECT count(*) n FROM research WHERE research_id=ANY($1::text[])',[[...researchIds]])).n,'0');assert.equal((await one('SELECT count(*) n FROM maintenance_watches WHERE watch_id=ANY($1::text[])',[[...watches]])).n,'0');}}
 finally{await repo?.close();await sql?.end();}assert.deepEqual(losses,[]);});
 it('detail retains source HTTP 200 and declaration rev1 after external source+rev2 commit',{skip,timeout:30000},async()=>{
  const f=await fixture(),read=()=>service.publicDetail(f.id,f.policyId),before=await read();complete(before,f);
  const inflight=await race('getPublicPolicy',read,()=>amendSource(f));assert.deepEqual(inflight,before);complete(inflight,f);const next=await read();complete(next,f,2);assert.equal(next.operational_review.latest.declaration_sha256,f.rev2.declaration_sha256);
 });
 it('catalog retains old page/counts/facets and complete hydration across withdrawal',{skip,timeout:30000},async()=>{
  const f=await fixture(),read=()=>service.catalog(f.query),before=await read();assert.equal(before.total,1);assert.equal(before.summary.policy_count,1);assert.ok(before.facets.topics.includes(f.token));assert.ok(before.facets.regions.includes(f.token));
  const inflight=await race('catalog',read,()=>withdraw(f));assert.deepEqual(inflight,before);privacy(inflight,f);assert.deepEqual(inflight.items[0].operational_review,f.initialState);assert.equal(inflight.items[0].maintenance.inspection.items[0].http_status,200);
  const next=await read();assert.equal(next.total,0);assert.equal(next.summary.policy_count,0);assert.deepEqual(next.items,[]);assert.ok(!next.facets.topics.includes(f.token));assert.ok(!next.facets.regions.includes(f.token));
 });
 it('search retains its old page without a hydration 404 after external withdrawal',{skip,timeout:30000},async()=>{
  const f=await fixture(),read=()=>service.search(null,f.query),before=await read();assert.equal(before.total,1);assert.equal(before.items.length,1);
  const inflight=await race('searchPublic',read,()=>withdraw(f));assert.deepEqual(inflight,before);privacy(inflight,f);assert.deepEqual(inflight.items[0].operational_review,f.initialState);assert.equal(inflight.items[0].maintenance.inspection.items[0].state,'checked');assert.deepEqual((await read()).items,[]);assert.equal((await read()).total,0);
 });
 it('public get ById hydrates source and declaration from the base snapshot',{skip,timeout:30000},async()=>{
  const f=await fixture(),read=()=>service.get(null,f.policyId,'public'),before=await read();complete(before,f);
  const inflight=await race('getPublicPolicyById',read,()=>amendSource(f));assert.deepEqual(inflight,before);complete(inflight,f);complete(await read(),f,2);
 });
 it('report keeps original quote/HTTP 200/rev1 hash rather than mixing committed rev2',{skip,timeout:30000},async()=>{
  const f=await fixture(),read=()=>service.publicReport(f.id,f.policyId),before=await read();assert.ok(before.report.includes(quote));assert.ok(before.report.includes('实际HTTP状态：** 200'));assert.ok(before.report.includes(f.rev1.declaration_sha256));
  const inflight=await race('getPublicPolicy',read,()=>amendSource(f));assert.deepEqual(inflight,before);privacy(inflight,f);assert.ok(!inflight.report.includes(f.rev2.declaration_sha256));assert.ok(!inflight.report.includes('实际HTTP状态：** 404'));
  const next=await read();privacy(next,f);assert.ok(next.report.includes(quote));assert.ok(next.report.includes('实际HTTP状态：** 404'));assert.ok(next.report.includes('声明修订：** 2'));assert.ok(next.report.includes(f.rev2.declaration_sha256));
 });
 it('same-ID unmanaged republish and overlapping requests never share another request snapshot',{skip,timeout:30000},async()=>{
  const f=await fixture(false),read=()=>service.publicDetail(f.id,f.policyId),before=await read(),changed=structuredClone(f.publication.policies);changed[0].summary='SYNTHETIC replacement summary';assert.equal(before.operational_review.status,'unmanaged');
  const inflight=await race('getPublicPolicy',read,()=>atomic(async c=>{assert.equal((await c.query('UPDATE publications SET policies_json=$2::jsonb,updated_at=now() WHERE public_id=$1 AND research_id=$3',[f.id,JSON.stringify(changed),f.record.research_id])).rowCount,1);}),async()=>{const parallel=await read();assert.equal(parallel.policy.summary,changed[0].summary);assert.equal(parallel.operational_review.status,'unmanaged');privacy(parallel,f);});
  assert.deepEqual(inflight,before);assert.equal((await read()).policy.summary,changed[0].summary);privacy(inflight,f);
 });

 it('an actual managed replacement cannot combine removed old policy with the replacement lifecycle',{skip,timeout:30000},async()=>{
  const f=await fixture(),next=await research(),read=()=>service.publicDetail(f.id,f.policyId),before=await read();complete(before,f);
  const replace=async()=>{
   const runId=randomUUID(),reviewId=randomUUID();
   await atomic(async c=>{await c.query("INSERT INTO maintenance_runs(run_id,watch_id,run_key,owner_user_id,generation,basis_sha256,source_basis_json,watch_snapshot_json,status,research_id) VALUES($1,$2,$3,$4,1,$5,'[]','{}','awaiting_review',$6)",[runId,f.w.watch_id,randomUUID(),owner,'c'.repeat(64),next.record.research_id]);await c.query("INSERT INTO maintenance_reviews(review_id,run_id,watch_id,research_id,status,result_sha256,result_json) VALUES($1,$2,$3,$4,'pending',$5,$6::jsonb)",[reviewId,runId,f.w.watch_id,next.record.research_id,sha(next.payload),JSON.stringify(next.payload)]);});
   const pub=(await maintenance.approveReview(reviewId,{confirm_public:true,privacy_checked:true,acknowledge_gaps:true,acknowledge_source_change:true,note:privateNote},principal)).publication;next.id=pub.public_id;next.policyId=pub.policies[0].policy_id;publicIds.add(next.id);
  };
  const inflight=await race('getPublicPolicy',read,replace);assert.deepEqual(inflight,before);complete(inflight,f);assert.equal(await one('SELECT public_id FROM publications WHERE public_id=$1',[f.id]),undefined);
  await assert.rejects(read,e=>e.code==='not_found');const current=await service.publicDetail(next.id,next.policyId);assert.equal(current.public_id,next.id);assert.equal(current.operational_review.status,'not_declared');assert.equal(current.policy.title,next.token);assert.equal((await store.publicHistory(f.id)).items[0].declaration_sha256,f.rev1.declaration_sha256);
 });
 it('catalog SQL and detail calendar use the same one-time supplied instant at the Shanghai day boundary',{skip,timeout:30000},async()=>{
  const f=await fixture(false),policies=structuredClone(f.publication.policies),endOfDay='2025-06-01T15:59:59.999Z';
  policies[0].window={status:'open',start:'2025-06-01',end:'2025-06-01',note:'SYNTHETIC same-day precision'};
  await atomic(c=>c.query('UPDATE publications SET policies_json=$2::jsonb WHERE public_id=$1',[f.id,JSON.stringify(policies)]));
  let calls=0;const fixed=()=>{calls++;return new Date(endOfDay);},pinned=new PolicyService(repo,maintenance,fixed,store);
  const catalog=await pinned.catalog({...f.query,window:'open'});assert.equal(calls,1);assert.equal(catalog.total,1);assert.equal(catalog.items[0].window.status,'open');assert.equal(catalog.items[0].window.assessed_at,endOfDay);assert.equal(catalog.summary.windows[0].name,'open');
  const detail=await pinned.publicDetail(f.id,f.policyId);assert.equal(calls,2);assert.equal(detail.policy.window.status,'open');assert.equal(detail.policy.window.assessed_at,endOfDay);
  const afterMidnight=new PolicyService(repo,maintenance,()=>new Date('2025-06-01T16:00:00.000Z'),store);assert.equal((await afterMidnight.catalog({...f.query,window:'open'})).total,0);assert.equal((await afterMidnight.publicDetail(f.id,f.policyId)).policy.window.status,'closed');
 });
});
