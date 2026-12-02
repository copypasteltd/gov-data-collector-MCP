import {before,after,describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Pool} from 'pg';
import {Repository} from '../dist/storage/repository.js';
import {MaintenanceRepository} from '../dist/maintenance/repository.js';
import {PublicReviewDeclarationStore,canonicalPublicSnapshotSha256} from '../dist/maintenance/review-declarations.js';
import {PolicyService} from '../dist/domain/policy-service.js';
import {createHttpServer} from '../dist/http.js';
import {fileURLToPath} from 'node:url';
// Explicit opt-in only: no production fallback, query overrides, fetch, model, scheduler or emitted dist.
const database='policy_harness_verify_maintenance',configured=process.env.POLICY_MAINTENANCE_TEST_DATABASE_URL;
const guard=name=>assert.equal(name,database,'Refusing any database except the exact dedicated maintenance TEST database');
let connectionString;if(configured!==undefined){connectionString=configured.trim();assert.ok(connectionString,'Explicit maintenance TEST URL is empty');const u=new URL(connectionString);assert.ok(['postgres:','postgresql:'].includes(u.protocol)&&!u.search&&!u.hash,'PostgreSQL TEST URL without query overrides required');assert.equal(u.pathname,'/'+database);guard(decodeURIComponent(u.pathname.slice(1)));}
const skip=connectionString?false:'POLICY_MAINTENANCE_TEST_DATABASE_URL unset: dedicated TEST PostgreSQL only; no fallback or connection.';
const prefix='public-archive-'+randomUUID(),owner=prefix+'-PRIVATE-owner',principal={user_id:owner,admin:true};
const privateGoal=prefix+' PRIVATE objective',privateNote=prefix+' PRIVATE approval note',privatePath='/not-created/'+prefix,modelNote='SYNTHETIC original generation note; not later operational review';
const oldWindow={status:'open',start:'2001',end:'2001-02',note:'SYNTHETIC original month precision; not a current calendar assessment'};
const quote='  SYNTHETIC old original quote\n<script>globalThis.__archiveQuoteExecuted=true</script>\n\x60\x60\x60\n  ',clock=()=>new Date('2026-12-02T19:00:00.000Z');
const watches=new Set(),researchIds=new Set(),publicIds=new Set(),losses=[];
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const sha=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex'),error=(code,status)=>e=>e?.code===code&&e?.status===status;
let sql,repo,maintenance,store,service,verified=false,dailyBefore,main,other;
const one=async(text,args=[])=> (await sql.query(text,args)).rows[0];
const daily=async()=> (await sql.query('SELECT * FROM maintenance_daily_limits ORDER BY day')).rows;
async function atomic(fn){const c=await sql.connect();try{await c.query('BEGIN');await fn(c);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function research(label='v1'){
 const token='archive'+randomUUID().replaceAll('-',''),url='https://fixture.gov.cn/'+token;
 const {record}=await repo.createResearch(owner,{objective:privateGoal,region:null,as_of:null,seed_urls:[],limits:{max_runtime_seconds:60,max_turns:3}},randomUUID(),id=>privatePath+'/'+id);researchIds.add(record.research_id);
 const doc={document_id:token+'-doc',title:'SYNTHETIC '+label+' document',kind:'html',source_url:url,read_at:'2001-02',parent_document_id:null,relation:null,source_sha256:'b'.repeat(64)};
 const evidence={evidence_id:token+'-evidence',document_id:doc.document_id,quote:label==='v1'?quote:'SYNTHETIC new v2 quote '+token,locator:'SYNTHETIC section 1'};
 const payload={research_id:record.research_id,summary:privateGoal,scope:'SYNTHETIC public scope',as_of:'2001-02',partial:true,origin:'real',review_note:modelNote,gaps:['SYNTHETIC not actual policy'],model_scratch:prefix+' PRIVATE scratch',workdir:privatePath,evidence:[evidence],policies:[{policy_id:'private-policy',title:label+' '+token,region:'SYNTHETIC',topics:['Fixture'],summary:'SYNTHETIC '+label+' original summary',conditions:[],exceptions:[],window:structuredClone(oldWindow),next_step:null,documents:[doc],evidence:[evidence],gaps:[],as_of:'2001',checked_at:'2001-02'}]};
 await repo.updateResearch(record.research_id,{status:'completed',stage:'completed',result:payload},['queued']);return {record,payload,token,url};
}
async function fixture(w=null,label='v1'){
 const f=await research(label);if(!w){w=await maintenance.saveWatch({name:f.token,region:'SYNTHETIC',objective:privateGoal,seed_urls:[f.url],enabled:false,auto_research:false,interval_hours:24,freshness_days:7});watches.add(w.watch_id);}f.w=w;
 const runId=randomUUID(),reviewId=randomUUID();f.reviewId=reviewId;
 await repo.writeGeography(async c=>{await c.query("INSERT INTO maintenance_runs(run_id,watch_id,run_key,owner_user_id,generation,basis_sha256,source_basis_json,watch_snapshot_json,status,research_id) VALUES($1,$2,$3,$4,$5,$6,'[]','{}','awaiting_review',$7)",[runId,w.watch_id,randomUUID(),owner,w.source_generation,'a'.repeat(64),f.record.research_id]);await c.query("INSERT INTO maintenance_reviews(review_id,run_id,watch_id,research_id,status,result_sha256,result_json) VALUES($1,$2,$3,$4,'pending',$5,$6::jsonb)",[reviewId,runId,w.watch_id,f.record.research_id,sha(f.payload),JSON.stringify(f.payload)]);});
 const approved=await maintenance.approveReview(reviewId,{confirm_public:true,privacy_checked:true,acknowledge_gaps:true,acknowledge_source_change:true,note:privateNote},principal);
 f.publication=approved.publication;f.version=approved.version;f.id=f.publication.public_id;f.policyId=f.publication.policies[0].policy_id;publicIds.add(f.id);
 f.stored=(await one('SELECT snapshot_json FROM maintenance_publication_versions WHERE watch_id=$1 AND version=$2',[w.watch_id,f.version])).snapshot_json;return f;
}
async function series(){const old=await fixture(),s=await store.subject(principal,old.id);old.declaration=await store.declare(principal,old.id,{expected_revision:s.latest_revision,expected_snapshot_sha256:s.snapshot_sha256,actor_kind:'delegated_ai',statement:'SYNTHETIC public declaration <b>text only</b>',limitations:['Not identity or legal certification'],confirm_public_statement:true,privacy_checked:true,no_legal_certification:true});return {old,current:await fixture(old.w,'v2')};}
const endpoints=f=>[()=>service.publicVersions(f.id),()=>service.publicSnapshot(f.id),()=>service.archivedDetail(f.id,f.policyId),()=>service.archivedReport(f.id,f.policyId)];
function privacy(value){const text=JSON.stringify(value);for(const secret of [owner,privateGoal,privateNote,privatePath,prefix+' PRIVATE scratch',...[...researchIds],main?.old.reviewId,main?.current.reviewId].filter(Boolean))assert.ok(!text.includes(secret),'Private fixture material leaked');}
async function dbState(){const result={};for(const [table,predicate,args,order] of [
 ['publications','research_id=ANY($1::text[])',[[...researchIds]],'public_id'],['maintenance_publication_versions','watch_id=ANY($1::text[])',[[...watches]],'watch_id,version'],['research','research_id=ANY($1::text[])',[[...researchIds]],'research_id'],['events','research_id=ANY($1::text[])',[[...researchIds]],'research_id,seq'],['maintenance_public_review_declarations','watch_id=ANY($1::text[])',[[...watches]],'watch_id,version,revision'],['maintenance_audit_events','watch_id=ANY($1::text[])',[[...watches]],'event_id'],['maintenance_watches','watch_id=ANY($1::text[])',[[...watches]],'watch_id']])result[table]=(await sql.query('SELECT * FROM '+table+' WHERE '+predicate+' ORDER BY '+order,args)).rows;result.daily=await daily();return result;}
describe('Historical public version archive / dedicated opt-in REAL PostgreSQL',{concurrency:false,timeout:90000},()=>{
 before(async()=>{
  if(!connectionString)return;sql=new Pool({connectionString,max:2,connectionTimeoutMillis:10000,statement_timeout:15000});sql.on('error',e=>losses.push(e));
  guard((await one('SELECT current_database() name')).name);verified=true; // Both URL and actual server name are checked BEFORE initialize.
  repo=new Repository({connectionString,max:6,connectionTimeoutMs:10000,idleTimeoutMs:30000,statementTimeoutMs:15000,applicationName:prefix});await repo.initialize();await repo.acquireRuntimeLock(e=>losses.push(e));maintenance=new MaintenanceRepository(repo);store=new PublicReviewDeclarationStore(repo);service=new PolicyService(repo,maintenance,clock,store);dailyBefore=await daily();main=await series();other=await fixture();
 });
 after(async()=>{try{if(verified&&repo){await repo.writeGeography(async c=>{
  const ids=[...watches],rs=[...researchIds];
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
  await c.query('DELETE FROM publications WHERE public_id=ANY($1::text[]) AND research_id=ANY($2::text[])',[[...publicIds],rs]);
  await c.query('DELETE FROM maintenance_watches WHERE watch_id=ANY($1::text[])',[ids]);
  await c.query('DELETE FROM events WHERE research_id=ANY($1::text[])',[rs]);
  await c.query('DELETE FROM research WHERE research_id=ANY($1::text[]) AND user_id=$2',[rs,owner]);
 });assert.deepEqual(await daily(),dailyBefore);assert.equal((await one('SELECT count(*) n FROM research WHERE research_id=ANY($1::text[])',[[...researchIds]])).n,'0');assert.equal((await one('SELECT count(*) n FROM maintenance_watches WHERE watch_id=ANY($1::text[])',[[...watches]])).n,'0');}}
 finally{await repo?.close();await sql?.end();}assert.deepEqual(losses,[]);});
 it('actual v1 approval + declaration then v2 replacement retains exact stored old content, precision and independent SHA',{skip},async()=>{
  const {old,current}=main;assert.equal(old.version,1);assert.equal(current.version,2);await assert.rejects(()=>service.publicDetail(old.id,old.policyId),error('not_found',404));
  const s=await service.publicSnapshot(old.id),d=await service.archivedDetail(old.id,old.policyId);assert.deepEqual(s.publication,old.stored);assert.equal(s.archived,true);assert.equal(s.version,1);assert.equal(s.is_current,false);assert.equal(s.current_public_id,current.id);assert.ok(s.reviewed_at);assert.ok(s.notice);
  assert.equal(s.snapshot_sha256,sha(old.stored));assert.equal(s.snapshot_sha256,canonicalPublicSnapshotSha256(old.stored));assert.equal(s.operational_review.latest.snapshot_sha256,s.snapshot_sha256);assert.equal(s.operational_review.latest.declaration_sha256,old.declaration.declaration_sha256);
  assert.equal(d.policy.summary,old.stored.policies[0].summary);assert.deepEqual(d.policy.documents,old.stored.policies[0].documents);assert.equal(d.policy.evidence[0].quote,quote);assert.deepEqual(d.policy.window,oldWindow);assert.equal(d.policy.checked_at,'2001-02');assert.equal(d.policy.as_of,'2001');assert.equal(d.archive.mode,'stored_public_snapshot');assert.equal(d.archive.version,1);assert.equal(d.archive.snapshot_sha256,s.snapshot_sha256);assert.equal(d.archive.current_public_id,current.id);assert.equal(d.archive.is_current,false);assert.equal(d.archive.reviewed_at,s.reviewed_at);assert.ok(d.archive.notice);assert.ok(!Object.hasOwn(d,'maintenance'));
  const v2=await service.publicSnapshot(current.id);assert.equal(v2.is_current,true);assert.equal(v2.operational_review.status,'not_declared');assert.equal(v2.operational_review.latest,null);assert.notEqual(v2.snapshot_sha256,s.snapshot_sha256);assert.equal((await store.publicHistory(old.id)).items[0].declaration_sha256,old.declaration.declaration_sha256);
 });
 it('old/current anchors share descending metadata-only directory, observed policy references, bounded keyset pages and errors',{skip},async()=>{
  const {old,current}=main,a=await service.publicVersions(old.id),b=await service.publicVersions(current.id);assert.equal(a.anchor_public_id,old.id);assert.equal(b.anchor_public_id,current.id);assert.equal(a.current_public_id,current.id);assert.deepEqual(a.items,b.items);assert.equal(a.total,2);assert.equal(a.next_before_version,null);assert.deepEqual(a.items.map(x=>x.version),[2,1]);assert.ok(a.notice);
  const keys=['version','public_id','reviewed_at','published_at','updated_at','title','partial','policy_count','evidence_count','is_current','policies'].sort();for(const [i,f] of [current,old].entries()){const item=a.items[i];assert.deepEqual(Object.keys(item).sort(),keys);assert.equal(item.public_id,f.id);assert.equal(item.is_current,i===0);for(const k of ['published_at','updated_at','title','partial'])assert.equal(item[k],f.stored[k]);assert.equal(item.policy_count,f.stored.policies.length);assert.equal(item.evidence_count,2,'One observed package record plus one policy-local record; no silent deduplication');assert.deepEqual(item.policies,f.stored.policies.map(p=>({policy_id:p.policy_id,title:p.title})));assert.ok(item.reviewed_at);}
  const page=await service.publicVersions(old.id,{limit:1});assert.equal(page.total,2);assert.deepEqual(page.items.map(x=>x.version),[2]);assert.equal(page.next_before_version,2);const last=await service.publicVersions(old.id,{limit:1,before_version:page.next_before_version});assert.equal(last.total,2);assert.deepEqual(last.items.map(x=>x.version),[1]);assert.equal(last.next_before_version,null);assert.deepEqual((await service.publicVersions(old.id,{before_version:1})).items,[]);
  for(const options of [{limit:0},{limit:21},{limit:1.5},{limit:'1'},{before_version:0},{before_version:-1},{before_version:1.5},{before_version:'2'}])await assert.rejects(()=>service.publicVersions(old.id,options),error('invalid_input',400));await assert.rejects(()=>service.publicVersions('pub-missing-'+randomUUID()),error('not_found',404));
 });
 it('historical report identifies archive version/hash and old quotes, never v2 HTTP facts or current calendar',{skip},async()=>{
  const {old,current}=main;await repo.writeGeography(c=>c.query("UPDATE maintenance_sources SET last_http_status=404,error_code='HTTP_404',last_checked_at=now() WHERE watch_id=$1",[old.w.watch_id]));
  const {format,report}=await service.archivedReport(old.id,old.policyId);assert.equal(format,'markdown');assert.match(report,/历史|归档/);assert.match(report,/版本[^\n]*1/);assert.ok(report.includes(sha(old.stored)));assert.ok(report.includes(quote));assert.ok(report.includes(old.declaration.declaration_sha256));assert.ok(report.includes(modelNote));assert.ok(!report.includes(current.payload.policies[0].evidence[0].quote));assert.ok(!report.includes('HTTP_404'));assert.ok(!report.includes('实际HTTP状态：** 404'));assert.ok(!report.includes('2026-12-02'));assert.ok(!report.includes('closed'));assert.match(report,/2001/);privacy(report);
 });
 it('repeated four public GET paths are side-effect free and expose no private IDs, goals, operator notes or paths; HTML quote stays data',{skip},async()=>{
  const before=await dbState();delete globalThis.__archiveQuoteExecuted;
  for(let n=0;n<3;n++)for(const read of endpoints(main.old)){const dto=await read();privacy(dto);assert.equal(globalThis.__archiveQuoteExecuted,undefined);}
  assert.equal((await service.publicSnapshot(main.old.id)).publication.policies[0].evidence[0].quote,quote);const report=(await service.archivedReport(main.old.id,main.old.policyId)).report;assert.ok(report.includes('\x60\x60\x60\x60\n'+quote));assert.ok(!report.includes('<b>text only</b>'));assert.ok(report.includes('&lt;b&gt;text only&lt;/b&gt;'));assert.deepEqual(await dbState(),before);
 });
 it('withdrawing current v2 via repository hides both version endpoints and declaration history without affecting another watch',{skip},async()=>{
  const f=await series(),unrelated=await service.publicSnapshot(other.id);assert.equal(await repo.unpublishResearch(owner,f.current.record.research_id),true);
  for(const item of [f.old,f.current]){for(const read of endpoints(item))await assert.rejects(read,error('not_found',404));await assert.rejects(()=>store.publicHistory(item.id),error('not_found',404));}
  assert.deepEqual(await service.publicSnapshot(other.id),unrelated);
 });
 it('unknown nested private snapshot key or invalid provenance SHA fails closed with 409, never partial DTO; restores only owned row',{skip},async()=>{
  const f=await series();for(const mutate of [s=>{s.policies[0].private_owner=owner;},s=>{s.policies[0].documents[0].source_sha256='NOT-A-SHA256';}]){const bad=structuredClone(f.old.stored);mutate(bad);await repo.writeGeography(c=>c.query('UPDATE maintenance_publication_versions SET snapshot_json=$3::jsonb WHERE watch_id=$1 AND version=$2',[f.old.w.watch_id,1,JSON.stringify(bad)]));try{for(const read of endpoints(f.old).slice(1))await assert.rejects(read,error('invalid_state',409));privacy(await service.publicVersions(f.old.id));}finally{await repo.writeGeography(c=>c.query('UPDATE maintenance_publication_versions SET snapshot_json=$3::jsonb WHERE watch_id=$1 AND version=$2',[f.old.w.watch_id,1,JSON.stringify(f.old.stored)]));}assert.deepEqual((await service.publicSnapshot(f.old.id)).publication,f.old.stored);}
 });
 it('cross-version and cross-series policy IDs are 404, directories never merge, unmanaged or demo publications have no archive',{skip},async()=>{
  for(const [target,wrong] of [[main.old,main.current],[main.current,main.old],[main.old,other],[other,main.old]])for(const read of [()=>service.archivedDetail(target.id,wrong.policyId),()=>service.archivedReport(target.id,wrong.policyId)])await assert.rejects(read,error('not_found',404));assert.deepEqual((await service.publicVersions(other.id)).items.map(x=>x.public_id),[other.id]);assert.ok(!(await service.publicVersions(main.old.id)).items.some(x=>x.public_id===other.id));
  const r=await research(),publication=await repo.publishResearch(owner,r.record.research_id,'SYNTHETIC unmanaged'),unmanaged={id:publication.public_id,policyId:publication.policies[0].policy_id};publicIds.add(unmanaged.id);assert.equal((await service.publicDetail(unmanaged.id,unmanaged.policyId)).origin,'real');for(const read of endpoints(unmanaged))await assert.rejects(read,error('not_found',404));
  const demo=await fixture();await repo.writeGeography(c=>c.query("UPDATE publications SET origin='demo' WHERE public_id=$1",[demo.id]));try{for(const read of endpoints(demo))await assert.rejects(read,error('not_found',404));}finally{await repo.writeGeography(c=>c.query("UPDATE publications SET origin='real' WHERE public_id=$1",[demo.id]));}
 });
 it('real loopback HTTP serves the selected snapshot report and validates bounded parameters, method and anonymous-read policy',{skip,timeout:30000},async()=>{
  const f=main.old,basePath='/api/publications/'+f.id,policyPath=basePath+'/snapshot/policies/'+f.policyId,token=prefix+'-synthetic-read-key';
  const config={root:privatePath,host:'127.0.0.1',port:0,publicBaseUrl:null,webDir:fileURLToPath(new URL('../web/',import.meta.url)),anonymousPublicRead:true,apiKeys:[{user_id:owner,admin:false,digest:createHash('sha256').update(token).digest('hex')}]};
  const server=createHttpServer({config,repository:repo,research:{},policies:service});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const base='http://127.0.0.1:'+server.address().port,reads=[basePath+'/versions?limit=1',basePath+'/snapshot',policyPath,policyPath+'/report'];
  const call=(path,init={})=>fetch(base+path,{...init,headers:{Connection:'close',...init.headers},redirect:'error',signal:AbortSignal.timeout(10000)});
  try{
   const before=await dbState();for(const path of reads){const response=await call(path);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');if(path.endsWith('/report')){assert.match(response.headers.get('content-type'),/^text\/markdown/);assert.match(response.headers.get('content-disposition'),/^attachment; filename="policy-snapshot-/);assert.equal(response.headers.get('x-content-type-options'),'nosniff');const text=await response.text();assert.equal(text,(await service.archivedReport(f.id,f.policyId)).report);assert.equal(Number(response.headers.get('content-length')),Buffer.byteLength(text));assert.ok(text.includes(quote));}else{const value=await response.json();assert.equal(value.ok,true);privacy(value);}}
   for(const path of [basePath+'/versions?limit=0',basePath+'/versions?limit=21',basePath+'/versions?before_version=0',basePath+'/versions?before_version=2147483648',basePath+'/versions?before_version=1.5','/api/publications/%ZZ/snapshot']){const response=await call(path);assert.equal(response.status,400,path);assert.equal((await response.json()).ok,false);}
   for(const path of reads){const response=await call(path,{method:'POST'});assert.equal(response.status,405);assert.equal(response.headers.get('allow'),'GET');await response.text();}
   config.anonymousPublicRead=false;for(const path of reads){const denied=await call(path);assert.equal(denied.status,401);assert.equal((await denied.json()).data,undefined);const allowed=await call(path,{headers:{Authorization:'Bearer '+token}});assert.equal(allowed.status,200);await allowed.arrayBuffer();}
   assert.deepEqual(await dbState(),before);
  }finally{server.beginShutdown();await new Promise(resolve=>server.close(resolve));await server.waitForHandlers();}
 });
 it('publicationVersion base barrier + external committed withdrawal preserves one complete in-flight archive snapshot; next request is 404',{skip,timeout:30000},async()=>{
  const f=await series(),before=await service.publicSnapshot(f.old.id),original=maintenance.publicationVersion,entered=Promise.withResolvers(),release=Promise.withResolvers();let used=false,pending;
  maintenance.publicationVersion=async function(...args){const base=await original.apply(this,args);if(!used){used=true;entered.resolve();await release.promise;}return base;};
  try{pending=service.publicSnapshot(f.old.id);await Promise.race([entered.promise,pending.then(()=>assert.fail('publicationVersion barrier not reached'))]);await atomic(async c=>{assert.equal((await c.query('DELETE FROM publications WHERE public_id=$1 AND research_id=$2',[f.current.id,f.current.record.research_id])).rowCount,1);});}
  finally{maintenance.publicationVersion=original;release.resolve();if(pending)await pending.catch(()=>{});}
  assert.equal(used,true);assert.deepEqual(await pending,before);assert.equal((await pending).operational_review.latest.declaration_sha256,f.old.declaration.declaration_sha256);await assert.rejects(()=>service.publicSnapshot(f.old.id),error('not_found',404));
 });
});
