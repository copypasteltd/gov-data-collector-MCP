import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';
import { MaintenanceRepository } from '../dist/maintenance/repository.js';
import { DEFAULT_MAINTENANCE } from '../dist/maintenance/types.js';

// DECLARATION ONLY unless this exact explicit TEST variable is supplied. No URL fallback,
// SSH, Docker, WSL, fetch, browser, models or secrets. Fixtures are SYNTHETIC, never policy evidence.
const DATABASE='policy_harness_verify_maintenance';
const guard=name=>{if(name!==DATABASE)throw Error('Refusing discovery tests: current_database must exactly equal '+DATABASE);};
const configured=process.env.POLICY_MAINTENANCE_TEST_DATABASE_URL;
let connectionString;
if(configured!==undefined){
  connectionString=configured.trim(); if(!connectionString)throw Error('Explicit TEST URL is empty.');
  const u=new URL(connectionString);if(!['postgres:','postgresql:'].includes(u.protocol))throw Error('Explicit PostgreSQL TEST URL required.');
  guard(decodeURIComponent(u.pathname.slice(1)));
}
const prefix='discovery-it-'+randomUUID(),owner=prefix+'-owner',principal={user_id:owner,admin:true};
const watchIds=new Set(),researchIds=new Set();let repository,store,sql,verified=false;
const hash='a'.repeat(64),base='https://fixture.gov.cn';
const options=()=>({connectionString,max:6,connectionTimeoutMs:10000,idleTimeoutMs:30000,statementTimeoutMs:15000,applicationName:prefix});
const one=async(text,args=[])=>(await sql.query(text,args)).rows[0];
const day=()=>one("SELECT COALESCE(d.checks,0)::int checks,COALESCE(d.research,0)::int research FROM (SELECT 1) x LEFT JOIN maintenance_daily_limits d ON d.day=(now() AT TIME ZONE 'UTC')::date");
async function config(extra={}){const d=await day();return {...DEFAULT_MAINTENANCE,enabled:true,auto_research:true,owner_user_id:owner,max_checks_per_cycle:250,max_checks_per_day:d.checks+1000,max_research_per_day:d.research+100,max_pending_reviews:250,...extra};}
async function root(t,extra={}){
  const w=await store.saveWatch({name:prefix,region:'SYNTHETIC region',objective:prefix+' PRIVATE objective',seed_urls:[base+'/section/'+randomUUID()+'/index.html'],enabled:true,auto_research:true,interval_hours:24,freshness_days:7,discovery_mode:'auto',discovery_terms:['人才'],discovery_limit:30,...extra});
  watchIds.add(w.watch_id);t.after(()=>store.setWatchEnabled(w.watch_id,false));return w;
}
const link=(i)=>({url:base+'/post_'+i+'.html',title:'SYNTHETIC 人才补贴申报通知 '+i,kind:'html'});
async function inspect(w,links=[]){
  await store.requestCheck(w.watch_id);const claimed=await store.claimSources(await config());
  assert.ok(claimed.some(s=>s.watch_id===w.watch_id));
  for(const s of claimed){assert.ok(watchIds.has(s.watch_id),'never inspect unowned source');await store.recordInspection(s.source_id,{requested_url:s.url,final_url:s.url,status:200,checked_at:'1998-01-01T00:00:00Z',etag:null,last_modified:null,content_type:'text/html',raw_sha256:hash,content_sha256:hash,title:'SYNTHETIC',text_excerpt:'SYNTHETIC fixture only',links:s.watch_id===w.watch_id?links:[],not_modified:false,error_code:null,lease_token:s.lease_token},30);}
}
async function candidates(w){return store.listCandidates({watch_id:w.watch_id,limit:100,offset:0});}
async function admit(t,v,c){const admitted=await store.admitCandidate(v.candidate_id,c??await config(),principal,'SYNTHETIC explicit admin confirmation');watchIds.add(admitted.child_watch_id);t.after(()=>store.setWatchEnabled(admitted.child_watch_id,false));return (await store.listWatches()).find(w=>w.watch_id===admitted.child_watch_id);}
async function publish(t,w){
  await inspect(w);const reserved=await store.reserveRun(await config());assert.equal(reserved?.watch.watch_id,w.watch_id);
  const {record}=await repository.createResearch(owner,{objective:'SYNTHETIC private',region:'SYNTHETIC',seed_urls:w.seed_urls,limits:{max_runtime_seconds:60,max_turns:1}},reserved.run.run_key,id=>'/not-created/'+prefix+'/'+id);researchIds.add(record.research_id);
  await store.attachResearch(reserved.run.run_id,record.research_id);
  const result={research_id:record.research_id,summary:'SYNTHETIC',scope:'SYNTHETIC',as_of:null,partial:true,origin:'real',review_note:'SYNTHETIC not actual policy',gaps:['SYNTHETIC'],evidence:[],policies:[{policy_id:randomUUID(),title:w.name,region:w.region,topics:[],summary:'SYNTHETIC',conditions:[],exceptions:[],window:{status:'unknown',start:null,end:null,note:'SYNTHETIC'},next_step:null,documents:[],evidence:[],gaps:['SYNTHETIC'],as_of:null,checked_at:null}]};
  await repository.updateResearch(record.research_id,{status:'completed',stage:'completed',result},['queued']);
  const finished=await store.completeRun(reserved.run.run_id,await repository.getInternal(record.research_id));assert.equal(finished.status,'awaiting_review');
  return store.approveReview(finished.review_id,{confirm_public:true,privacy_checked:true,acknowledge_gaps:true,note:'SYNTHETIC explicit publication'},principal);
}

describe('Document discovery / exact dedicated opt-in PostgreSQL',{concurrency:false,skip:connectionString?false:'No explicit POLICY_MAINTENANCE_TEST_DATABASE_URL; PG tests are declarations only.'},()=>{
  before(async()=>{
    sql=new Pool({connectionString,max:2,connectionTimeoutMillis:10000,statement_timeout:15000});
    guard((await one('SELECT current_database() name')).name);verified=true;
    repository=new Repository(options());await repository.initialize();await repository.acquireRuntimeLock(()=>{});store=new MaintenanceRepository(repository);
    assert.equal(Number((await one('SELECT count(*) n FROM maintenance_watches WHERE enabled')).n),0,'Requires quiescent dedicated TEST DB; no other watches may be claimed.');
  });
  after(async()=>{
    try{if(verified&&sql&&repository){const c=await sql.connect();try{
      await c.query('BEGIN');const ids=[...watchIds],research=[...researchIds];
      // Exact owned IDs only; preserve all shared UTC allowance rows/counters, never TRUNCATE/reset.
      await c.query('DELETE FROM maintenance_audit_events WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('UPDATE maintenance_watches SET current_public_id=NULL,last_research_id=NULL WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_publication_versions WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_reviews WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_runs WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_discovery_candidates WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_source_revisions WHERE source_id IN(SELECT source_id FROM maintenance_sources WHERE watch_id=ANY($1::text[]))',[ids]);
      await c.query('UPDATE maintenance_sources SET parent_source_id=NULL WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_sources WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('UPDATE maintenance_watches SET parent_watch_id=NULL WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM maintenance_watches WHERE watch_id=ANY($1::text[])',[ids]);
      await c.query('DELETE FROM publications WHERE research_id=ANY($1::text[])',[research]);
      await c.query('DELETE FROM research WHERE research_id=ANY($1::text[])',[research]);
      await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}}finally{await repository?.close();await sql?.end();}
  });
  it('persists a separate 30-candidate cap at 30 sources, dedupes and updates last_seen only',async t=>{
    const w=await root(t);
    // Add only synthetic owned source fixtures to reach the cap, keeping the original root seed.
    await repository.writeGeography(async c=>{for(let i=0;i<29;i++)await c.query("INSERT INTO maintenance_sources(source_id,watch_id,url,kind) VALUES($1,$2,$3,'evidence')",[randomUUID(),w.watch_id,base+'/evidence/'+randomUUID()]);});
    await inspect(w,Array.from({length:50},(_,i)=>link(i)));const first=await candidates(w);assert.equal(first.total,30);
    assert.equal(Number((await one('SELECT count(*) n FROM maintenance_sources WHERE watch_id=$1',[w.watch_id])).n),30);
    const old=first.items[0];await sql.query("UPDATE maintenance_discovery_candidates SET last_seen=now()-interval '1 day' WHERE candidate_id=$1",[old.candidate_id]);
    await inspect(w,[...Array.from({length:35},(_,i)=>link(i+1000)),{url:old.url,title:'人才补贴变更通知',kind:'html'}]);const next=await candidates(w),seen=next.items.find(v=>v.candidate_id===old.candidate_id);
    assert.equal(next.total,30);assert.equal(seen.first_seen,old.first_seen);assert.equal(seen.title,old.title);assert.ok(seen.last_seen>=old.last_seen);
    const seed=(await store.listSources(w.watch_id)).find(s=>s.kind==='seed'),due=seed.next_check_at;
    await store.dismissCandidate(old.candidate_id,principal,'SYNTHETIC release one new slot');
    const cleared=(await store.listSources(w.watch_id)).find(s=>s.kind==='seed');assert.equal(cleared.etag,null);assert.equal(cleared.last_modified,null);assert.equal(cleared.next_check_at,due);
    await inspect(w,[...first.items.map(v=>({url:v.url,title:v.title,kind:v.document_kind})),link('released-slot')]);
    const released=await candidates(w);assert.equal(released.total,31);assert.equal(released.items.filter(v=>v.status==='new').length,30);assert.ok(released.items.some(v=>v.url.endsWith('post_released-slot.html')));
  });
  it('concurrent same-candidate admin admit creates one child and spends no research allowance',async t=>{
    const w=await root(t,{discovery_mode:'review'});await inspect(w,[link(randomUUID())]);const v=(await candidates(w)).items[0],c=await config(),before=await day();
    const both=await Promise.all([store.admitCandidate(v.candidate_id,c,principal,'SYNTHETIC confirm'),store.admitCandidate(v.candidate_id,c,principal,'SYNTHETIC retry')]);
    watchIds.add(both[0].child_watch_id);t.after(()=>store.setWatchEnabled(both[0].child_watch_id,false));
    assert.equal(both[0].child_watch_id,both[1].child_watch_id);assert.equal((await day()).research,before.research);
    const child=(await store.listWatches()).find(x=>x.watch_id===both[0].child_watch_id);assert.equal(child.parent_watch_id,w.watch_id);assert.equal(child.discovery_mode,'off');assert.deepEqual(child.seed_urls,[v.url]);assert.ok(child.objective.startsWith(w.objective));assert.match(child.objective,/只研究当前文档/);assert.equal(child.region,w.region);assert.equal(child.current_public_id,null);
    assert.equal(Number((await one('SELECT count(*) n FROM maintenance_watches WHERE parent_watch_id=$1',[w.watch_id])).n),1);
  });
  it('parent pause instantly gates child checks/reservations and leaves pinned pending input intact',async t=>{
    const w=await root(t);await inspect(w,[link(randomUUID())]);const child=await admit(t,(await candidates(w)).items[0]);await inspect(child);const reserved=await store.reserveRun(await config());assert.equal(reserved?.watch.watch_id,child.watch_id);
    const before=(await store.pendingRuns()).find(x=>x.run.run_id===reserved.run.run_id);await store.setWatchEnabled(w.watch_id,false);await store.requestCheck(child.watch_id);
    assert.deepEqual(await store.claimSources(await config()),[]);assert.equal(await store.reserveRun(await config()),null);assert.deepEqual(await store.getWatchFlags(child.watch_id),{enabled:false,auto_research:false});
    const after=(await store.pendingRuns()).find(x=>x.run.run_id===reserved.run.run_id);assert.deepEqual(after.watch,before.watch);assert.deepEqual(after.run.run_input,before.run.run_input);assert.deepEqual(after.live_flags,{enabled:false,auto_research:false});
  });
  it('omitted settings stay off and explicit dismiss requires admin and never publishes',async t=>{
    const off=await root(t,{discovery_mode:undefined,discovery_terms:undefined,discovery_limit:undefined});assert.equal(off.discovery_mode,'off');await inspect(off,[link(randomUUID())]);assert.equal((await candidates(off)).total,0);await store.setWatchEnabled(off.watch_id,false);
    const w=await root(t,{discovery_mode:'review'});await inspect(w,[link(randomUUID())]);const v=(await candidates(w)).items[0];assert.equal(await store.admitNextDiscovery(await config()),null);
    await assert.rejects(store.dismissCandidate(v.candidate_id,{user_id:owner,admin:false},'SYNTHETIC'),e=>e?.status===403||e?.code==='not_found');
    await assert.rejects(store.dismissCandidate(v.candidate_id,principal,''),e=>e?.code==='invalid_input');
    const dismissed=await store.dismissCandidate(v.candidate_id,principal,'SYNTHETIC operator dismissal');assert.equal(dismissed.status,'dismissed');assert.equal(dismissed.child_watch_id,null);assert.equal(Number((await one('SELECT count(*) n FROM maintenance_publication_versions WHERE watch_id=$1',[w.watch_id])).n),0);
  });
  it('global daily/pending and unresearched-child gates hold; parent is never directly researched',async t=>{
    const w=await root(t);await inspect(w,Array.from({length:8},(_,i)=>link(randomUUID()+'-'+i)));const d=await day();
    assert.equal(await store.admitNextDiscovery(await config({max_research_per_day:d.research})),null);assert.equal(await store.admitNextDiscovery(await config({max_pending_reviews:0})),null);assert.equal(await store.reserveRun(await config()),null);
    const c=await config();for(let i=0;i<5;i++){const v=await store.admitNextDiscovery(c);assert.ok(v);watchIds.add(v.child_watch_id);t.after(()=>store.setWatchEnabled(v.child_watch_id,false));}
    assert.equal(await store.admitNextDiscovery(c),null);assert.equal((await day()).research,d.research);
    const stats=await store.publicStatus(c);assert.equal(typeof stats.discovery.new,'number');assert.equal(JSON.stringify(stats).includes(w.objective),false);assert.equal(JSON.stringify(stats.discovery).includes(owner),false);
  });
  it('document children keep independent publication series and candidate decisions persist across restart',async t=>{
    const w=await root(t,{discovery_mode:'review'});await inspect(w,[link(randomUUID()),link(randomUUID())]);const page=await candidates(w),a=await admit(t,page.items[0]),b=await admit(t,page.items[1]);
    await store.setWatchEnabled(b.watch_id,false);const pubA=await publish(t,a);await store.setWatchEnabled(a.watch_id,false);await store.setWatchEnabled(b.watch_id,true);const pubB=await publish(t,b);
    assert.notEqual(pubA.publication.public_id,pubB.publication.public_id);assert.equal(pubA.version,1);assert.equal(pubB.version,1);assert.equal(Number((await one('SELECT count(*) n FROM publications WHERE public_id=ANY($1::text[])',[[pubA.publication.public_id,pubB.publication.public_id]])).n),2);
    await repository.close();repository=new Repository(options());await repository.initialize();await repository.acquireRuntimeLock(()=>{});store=new MaintenanceRepository(repository);
    const persisted=await candidates(w);assert.equal(persisted.total,2);assert.ok(persisted.items.every(x=>x.status==='admitted'));assert.deepEqual(new Set(persisted.items.map(x=>x.child_watch_id)),new Set([a.watch_id,b.watch_id]));
  });

  it('completes only pending truncated titles without altering identity, prior decisions or research usage',async t=>{
    const w=await root(t,{discovery_mode:'review'}),prefix='SYNTHETIC 人才生活补贴申请通知',short=prefix+'...',full=prefix+'（第三次发放）',url=base+'/post_title_'+randomUUID()+'.html';
    await inspect(w,[{url,title:short,kind:'html'}]);const first=(await candidates(w)).items[0],usage=await day();await inspect(w,[{url,title:full,kind:'html'}]);const completed=(await candidates(w)).items[0];assert.equal(completed.title,full);assert.equal(completed.candidate_id,first.candidate_id);assert.equal(completed.first_seen,first.first_seen);assert.equal(completed.status,'new');assert.deepEqual(await day(),{...usage,checks:usage.checks+1});
    await inspect(w,[{url,title:'另一人才生活补贴申请通知',kind:'html'}]);assert.equal((await candidates(w)).items[0].title,full);
    const decision=await store.dismissCandidate(first.candidate_id,principal,'SYNTHETIC freeze observed decision title');await inspect(w,[{url,title:full+'更正',kind:'html'}]);const frozen=(await candidates(w)).items[0];assert.equal(frozen.title,full);assert.equal(frozen.status,'dismissed');assert.equal(frozen.decision_note,decision.decision_note);assert.equal((await day()).research,usage.research);
    const admittedUrl=base+'/post_admitted_title_'+randomUUID()+'.html';await inspect(w,[{url:admittedUrl,title:short,kind:'html'}]);const v=(await candidates(w)).items.find(x=>x.url===admittedUrl),child=await admit(t,v);await store.setWatchEnabled(child.watch_id,false);await inspect(w,[{url:admittedUrl,title:full,kind:'html'}]);const admitted=(await candidates(w)).items.find(x=>x.url===admittedUrl);assert.equal(admitted.title,short);assert.equal(admitted.child_watch_id,child.watch_id);assert.equal((await store.listWatches()).find(x=>x.watch_id===child.watch_id).name,short);assert.equal((await day()).research,usage.research);
  });
});
