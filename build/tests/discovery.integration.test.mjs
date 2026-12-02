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
async function inspect(w,links=[],finalUrl){
  await store.requestCheck(w.watch_id);const claimed=await store.claimSources(await config());
  assert.ok(claimed.some(s=>s.watch_id===w.watch_id));
  for(const s of claimed){assert.ok(watchIds.has(s.watch_id),'never inspect unowned source');await store.recordInspection(s.source_id,{requested_url:s.url,final_url:s.watch_id===w.watch_id?(finalUrl??s.url):s.url,status:200,checked_at:'1998-01-01T00:00:00Z',etag:null,last_modified:null,content_type:'text/html',raw_sha256:hash,content_sha256:hash,title:'SYNTHETIC',text_excerpt:'SYNTHETIC fixture only',links:s.watch_id===w.watch_id?links:[],not_modified:false,error_code:null,lease_token:s.lease_token},30);}
}
async function candidates(w){return store.listCandidates({watch_id:w.watch_id,limit:100,offset:0});}
async function admit(t,v,c){const admitted=await store.admitCandidate(v.candidate_id,c??await config(),principal,'SYNTHETIC explicit admin confirmation');watchIds.add(admitted.child_watch_id);t.after(()=>store.setWatchEnabled(admitted.child_watch_id,false));return (await store.listWatches()).find(w=>w.watch_id===admitted.child_watch_id);}
// Resaves accept WatchInput only: never spread persisted/private MaintenanceWatch fields.
const watchInput=w=>({name:w.name,region:w.region,objective:w.objective,seed_urls:[...w.seed_urls],enabled:w.enabled,auto_research:w.auto_research,interval_hours:w.interval_hours,freshness_days:w.freshness_days,dataset_id:w.dataset_id,area_id:w.area_id,discovery_mode:w.discovery_mode,discovery_terms:[...(w.discovery_terms??[])],discovery_limit:w.discovery_limit});
const resave=(w,extra)=>store.saveWatch({...watchInput(w),...extra},w.watch_id);
const ownLink=(term='人才',host=base)=>({url:host+'/post_'+prefix+'_'+randomUUID()+'.html',title:'SYNTHETIC '+term+'补贴申报通知 '+randomUUID(),kind:'html'});
function trackChild(t,v){if(v?.child_watch_id){watchIds.add(v.child_watch_id);t.after(()=>store.setWatchEnabled(v.child_watch_id,false));}return v;}
async function rejectScope(t,v,c){
  // Track unexpected baseline successes too, so a red regression cannot leak enabled children.
  await assert.rejects(async()=>{trackChild(t,await store.admitCandidate(v.candidate_id,c,principal,'SYNTHETIC current-scope confirmation'));},e=>e?.code==='invalid_state');
}
const diagnosticPage=(w,c)=>store.listCandidates({watch_id:w.watch_id,limit:100,offset:0},c);
function admissionContract(v){
  const a=v.admission;assert.ok(a,'configured listing must explain current admission');
  assert.deepEqual(Object.keys(a).sort(),['eligible','automatic_eligible','blockers','automatic_blockers','checked_at','earliest_budget_reset_at','budget','notice'].sort());
  assert.equal(typeof a.eligible,'boolean');assert.equal(typeof a.automatic_eligible,'boolean');
  for(const k of ['blockers','automatic_blockers']){assert.ok(Array.isArray(a[k]));assert.ok(a[k].every(x=>typeof x==='string'));}
  assert.equal(typeof a.checked_at,'string');assert.ok(Number.isFinite(Date.parse(a.checked_at)));
  assert.ok(a.earliest_budget_reset_at===null||typeof a.earliest_budget_reset_at==='string'&&Number.isFinite(Date.parse(a.earliest_budget_reset_at)));
  assert.deepEqual(Object.keys(a.budget).sort(),['research_used','research_limit','unresolved_runs','pending_limit','unresearched_children','child_limit'].sort());
  for(const value of Object.values(a.budget))assert.ok(Number.isSafeInteger(value)&&value>=0);
  assert.equal(typeof a.notice,'string');assert.ok(a.notice.trim());return a;
}
// One read-only SQL statement gives an atomic snapshot, including row existence (not just day()).
// All content projections are exact owned fixtures; shared counters are observed, never reset.
const admissionState=w=>one(
  "SELECT "+
  "(SELECT count(*)::int FROM maintenance_discovery_candidates WHERE watch_id=$1) candidate_count,"+
  "(SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.candidate_id),'[]'::jsonb) FROM maintenance_discovery_candidates d WHERE d.watch_id=$1) candidates,"+
  "(SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.source_id),'[]'::jsonb) FROM maintenance_sources s WHERE s.watch_id=$1) sources,"+
  "(SELECT COALESCE(jsonb_agg(jsonb_build_object('watch_id',w.watch_id,'name',w.name,'seed_urls',w.seed_urls,'enabled',w.enabled,'auto_research',w.auto_research,'last_research_id',w.last_research_id,'current_public_id',w.current_public_id,'updated_at',w.updated_at) ORDER BY w.watch_id),'[]'::jsonb) FROM maintenance_watches w WHERE w.watch_id=$1 OR w.parent_watch_id=$1) watches,"+
  "(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.event_id),'[]'::jsonb) FROM maintenance_audit_events a WHERE a.watch_id=$1 OR a.watch_id IN(SELECT watch_id FROM maintenance_watches WHERE parent_watch_id=$1)) audit,"+
  "(SELECT COALESCE(jsonb_agg(jsonb_build_object('row',to_jsonb(d),'xmin',d.xmin::text) ORDER BY d.day),'[]'::jsonb) FROM maintenance_daily_limits d) daily,"+
  "(SELECT count(*)::int FROM maintenance_watches WHERE parent_watch_id=$1) child_count,"+
  "(SELECT count(*)::int FROM maintenance_runs WHERE watch_id=$1 OR watch_id IN(SELECT watch_id FROM maintenance_watches WHERE parent_watch_id=$1)) run_count,"+
  "(SELECT count(*)::int FROM research) research_count",[w.watch_id]);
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

  it('CURRENT_SCOPE_REGRESSION manual admit rejects a candidate after real terms resave without side effects',async t=>{
    let w=await root(t,{discovery_mode:'review'});const observed=ownLink();await inspect(w,[observed]);
    const old=(await candidates(w)).items[0];assert.equal(old.title,observed.title);
    w=await resave(w,{discovery_terms:['产业']});assert.deepEqual(w.discovery_terms,['产业']);
    const c=await config(),before=await admissionState(w);assert.equal(before.child_count,0);assert.equal(before.candidate_count,1);
    await rejectScope(t,old,c);assert.deepEqual(await admissionState(w),before);
    assert.deepEqual((await candidates(w)).items[0],old);
  });

  it('CURRENT_SCOPE_REGRESSION retired seed rejects old manual admission and cannot head-block current auto candidate',async t=>{
    let w=await root(t);await inspect(w,[ownLink()]);const old=(await candidates(w)).items[0],seedA=w.seed_urls[0];
    w=await resave(w,{seed_urls:[base+'/section/'+prefix+'_'+randomUUID()+'/index.html']});
    const sourceA=(await store.listSources(w.watch_id)).find(s=>s.source_id===old.source_id);
    assert.equal(sourceA.url,seedA);assert.equal(sourceA.enabled,false);assert.equal(sourceA.kind,'seed');
    const c=await config(),before=await admissionState(w);assert.equal(before.child_count,0);
    await rejectScope(t,old,c);assert.deepEqual(await admissionState(w),before);
    const observed=ownLink();await inspect(w,[observed]);const page=await candidates(w),fresh=page.items.find(v=>v.url===observed.url);
    assert.ok(fresh);assert.equal(page.items[0].candidate_id,old.candidate_id);assert.notEqual(fresh.source_id,old.source_id);
    const sourceB=(await store.listSources(w.watch_id)).find(s=>s.source_id===fresh.source_id);assert.equal(sourceB.enabled,true);assert.equal(sourceB.url,w.seed_urls[0]);
    const usage=await day(),state=await admissionState(w),selected=trackChild(t,await store.admitNextDiscovery(c));
    assert.equal(selected?.candidate_id,fresh.candidate_id);assert.equal(selected.status,'admitted');
    assert.deepEqual((await candidates(w)).items.find(v=>v.candidate_id===old.candidate_id),old);
    const after=await admissionState(w);assert.equal(after.child_count,state.child_count+1);assert.equal(after.run_count,state.run_count);assert.equal(after.research_count,state.research_count);assert.deepEqual(await day(),usage);
  });

  it('auto admission skips earlier terms-mismatched candidate after saveWatch and only creates the current child',async t=>{
    let w=await root(t);await inspect(w,[ownLink('人才')]);const old=(await candidates(w)).items[0];
    w=await resave(w,{discovery_terms:['产业']});const observed=ownLink('产业');await inspect(w,[observed]);
    const page=await candidates(w),fresh=page.items.find(v=>v.url===observed.url);assert.ok(fresh);assert.equal(page.items[0].candidate_id,old.candidate_id);assert.equal(fresh.source_id,old.source_id);
    const usage=await day(),state=await admissionState(w),selected=trackChild(t,await store.admitNextDiscovery(await config()));
    assert.equal(selected?.candidate_id,fresh.candidate_id);assert.equal(selected.status,'admitted');
    assert.deepEqual((await candidates(w)).items.find(v=>v.candidate_id===old.candidate_id),old);
    const after=await admissionState(w);assert.equal(after.child_count,state.child_count+1);assert.equal(after.run_count,state.run_count);assert.equal(after.research_count,state.research_count);assert.deepEqual(await day(),usage);
  });

  it('current seed candidates discovered through a safe different-government final host remain manually admissible',async t=>{
    const w=await root(t,{discovery_mode:'review'}),redirectBase='https://redirect-fixture.gov.cn',observed=ownLink('人才',redirectBase);
    const finalUrl=redirectBase+'/section/'+prefix+'_'+randomUUID()+'/index.html';
    // Synthetic recordInspection input only: no fetch, redirect request or inferred persisted final-host metadata.
    await inspect(w,[observed],finalUrl);const page=await candidates(w);assert.equal(page.total,1);const v=page.items[0];
    assert.equal(v.url,observed.url);assert.notEqual(new URL(v.url).host,new URL(w.seed_urls[0]).host);
    const seed=(await store.listSources(w.watch_id)).find(s=>s.source_id===v.source_id);assert.equal(seed.enabled,true);assert.equal(seed.url,w.seed_urls[0]);
    const usage=await day(),child=await admit(t,v);assert.deepEqual(child.seed_urls,[observed.url]);assert.equal(child.parent_watch_id,w.watch_id);assert.deepEqual(await day(),usage);
  });

  it('configured candidate admission diagnostics are current, exact and read-only across budget, terms and retired-seed changes',async t=>{
    let w=await root(t,{discovery_mode:'review'});await inspect(w,[ownLink()]);const old=(await candidates(w)).items[0],usage=await day(),wide=await config(),tight={...wide,max_research_per_day:usage.research};
    const before=await admissionState(w);
    for(let i=0;i<2;i++){
      const page=await diagnosticPage(w,tight);assert.equal(page.total,1);const a=admissionContract(page.items[0]);
      assert.equal(a.eligible,false);assert.equal(a.automatic_eligible,false);assert.ok(a.blockers.includes('research_budget_exhausted'));assert.equal(a.budget.research_used,usage.research);assert.equal(a.budget.research_limit,usage.research);assert.notEqual(a.earliest_budget_reset_at,null);
    }
    const available=admissionContract((await diagnosticPage(w,wide)).items[0]);assert.equal(available.eligible,true);assert.deepEqual(available.blockers,[]);assert.equal(available.automatic_eligible,false);assert.ok(available.automatic_blockers.includes('parent_review_required'));assert.equal(available.earliest_budget_reset_at,null);
    assert.deepEqual(await admissionState(w),before,'listing must not write daily rows, audit, source validators, candidates, runs or children');
    w=await resave(w,{discovery_terms:['产业']});let state=await admissionState(w),a=admissionContract((await diagnosticPage(w,wide)).items[0]);
    assert.equal(a.eligible,false);assert.ok(a.blockers.includes('terms_mismatch'));await rejectScope(t,old,wide);assert.deepEqual(await admissionState(w),state);
    w=await resave(w,{discovery_terms:['人才'],seed_urls:[base+'/section/'+prefix+'_'+randomUUID()+'/index.html']});
    state=await admissionState(w);a=admissionContract((await diagnosticPage(w,wide)).items[0]);assert.equal(a.eligible,false);assert.ok(a.blockers.includes('source_retired'));assert.equal(a.blockers.includes('terms_mismatch'),false);
    await rejectScope(t,old,wide);assert.deepEqual(await admissionState(w),state);assert.deepEqual(await day(),usage);
  });

  it('admitted and dismissed history remains immutable after seed and terms resave, while admitted retry is idempotent',async t=>{
    let w=await root(t,{discovery_mode:'review'});await inspect(w,[ownLink(),ownLink()]);const initial=(await candidates(w)).items,child=await admit(t,initial[0]);
    await store.setWatchEnabled(child.watch_id,false);await store.dismissCandidate(initial[1].candidate_id,principal,'SYNTHETIC immutable dismissal');
    const history=await candidates(w),oldChild=(await store.listWatches()).find(x=>x.watch_id===child.watch_id);
    w=await resave(w,{discovery_terms:['产业'],seed_urls:[base+'/section/'+prefix+'_'+randomUUID()+'/index.html']});
    const state=await admissionState(w),usage=await day(),c=await config(),page=await diagnosticPage(w,c);
    for(const v of page.items){const a=admissionContract(v);assert.equal(a.eligible,false);assert.equal(a.automatic_eligible,false);assert.ok(a.blockers.includes('candidate_not_new'));}
    assert.deepEqual(await candidates(w),history);assert.deepEqual((await store.listWatches()).find(x=>x.watch_id===child.watch_id),oldChild);
    const retry=await store.admitCandidate(initial[0].candidate_id,{...c,max_research_per_day:usage.research},principal,'SYNTHETIC retry does not overwrite history');assert.equal(retry.child_watch_id,child.watch_id);
    await assert.rejects(store.admitCandidate(initial[1].candidate_id,c,principal,'SYNTHETIC cannot resurrect dismissal'),e=>e?.code==='invalid_state');
    assert.deepEqual(await admissionState(w),state);assert.deepEqual(await candidates(w),history);assert.deepEqual(await day(),usage);
  });

  it('completes only pending truncated titles without altering identity, prior decisions or research usage',async t=>{
    const w=await root(t,{discovery_mode:'review'}),prefix='SYNTHETIC 人才生活补贴申请通知',short=prefix+'...',full=prefix+'（第三次发放）',url=base+'/post_title_'+randomUUID()+'.html';
    await inspect(w,[{url,title:short,kind:'html'}]);const first=(await candidates(w)).items[0],usage=await day();await inspect(w,[{url,title:full,kind:'html'}]);const completed=(await candidates(w)).items[0];assert.equal(completed.title,full);assert.equal(completed.candidate_id,first.candidate_id);assert.equal(completed.first_seen,first.first_seen);assert.equal(completed.status,'new');assert.deepEqual(await day(),{...usage,checks:usage.checks+1});
    await inspect(w,[{url,title:'另一人才生活补贴申请通知',kind:'html'}]);assert.equal((await candidates(w)).items[0].title,full);
    const decision=await store.dismissCandidate(first.candidate_id,principal,'SYNTHETIC freeze observed decision title');await inspect(w,[{url,title:full+'更正',kind:'html'}]);const frozen=(await candidates(w)).items[0];assert.equal(frozen.title,full);assert.equal(frozen.status,'dismissed');assert.equal(frozen.decision_note,decision.decision_note);assert.equal((await day()).research,usage.research);
    const admittedUrl=base+'/post_admitted_title_'+randomUUID()+'.html';await inspect(w,[{url:admittedUrl,title:short,kind:'html'}]);const v=(await candidates(w)).items.find(x=>x.url===admittedUrl),child=await admit(t,v);await store.setWatchEnabled(child.watch_id,false);await inspect(w,[{url:admittedUrl,title:full,kind:'html'}]);const admitted=(await candidates(w)).items.find(x=>x.url===admittedUrl);assert.equal(admitted.title,short);assert.equal(admitted.child_watch_id,child.watch_id);assert.equal((await store.listWatches()).find(x=>x.watch_id===child.watch_id).name,short);assert.equal((await day()).research,usage.research);
  });
});
