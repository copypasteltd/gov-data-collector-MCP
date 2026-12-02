import { it } from 'node:test';
import assert from 'node:assert/strict';
import { MaintenanceService, officialSourceUrl } from '../dist/maintenance/service.js';
import { MaintenanceRepository } from '../dist/maintenance/repository.js';
import { DEFAULT_MAINTENANCE } from '../dist/maintenance/types.js';
import { MAINTENANCE_RELIABILITY_SQL } from '../dist/maintenance/reliability-schema.js';
import { AppError } from '../dist/domain/errors.js';
// Isolated synthetic collaborators only: no DB/network/native model/timer advancement.
const flags={enabled:true,auto_research:true};
const watch={watch_id:'watch',objective:'PRIVATE objective',region:'SYNTHETIC',seed_urls:['https://fixture.gov.cn/'],...flags};
const freshRun=id=>({run_id:id,watch_id:'watch',run_key:'key-'+id,status:'reserved',research_id:null,run_input:null,attempted_count:0,error_code:null,next_attempt_at:null,submission_error:null});
function setup(t,{runs=[freshRun('a')],config={},live=flags,start,lookup,store:extra={}}={}){
  const calls={starts:[],attached:[],deferred:[],completed:[],inspections:[],claims:0,reserved:0};let found=null;
  const store={pendingRuns:async()=>runs.map(run=>({run,watch,live_flags:flags})),getWatchFlags:async()=>live,
    pinRunInput:async(id,input)=>{const r=runs.find(r=>r.run_id===id);r.run_input??=structuredClone(input);return r;},
    attachResearch:async(id,rid)=>{calls.attached.push([id,rid]);runs.find(r=>r.run_id===id).research_id=rid;},
    deferSubmission:async(id,code,failed=false)=>{calls.deferred.push([id,code,failed]);const r=runs.find(r=>r.run_id===id);r.attempted_count++;r.submission_error=code;r.next_attempt_at=new Date(Date.now()+60000).toISOString();if(failed)r.status='failed';},
    completeRun:async(id,record)=>calls.completed.push([id,record.status]),claimSources:async()=>{calls.claims++;return [{source_id:'s',url:watch.seed_urls[0]}];},
    recordInspection:async(...args)=>calls.inspections.push(args),hasIncompleteCandidateTitle:async()=>false,admitNextDiscovery:async()=>null,reserveRun:async()=>{calls.reserved++;return null;},...extra};
  const repo={getResearchByKey:lookup??(async()=>found),getInternal:async id=>({research_id:id,status:'completed'}),listUnsettled:async()=>[],nextQueued:async()=>null};
  const research={startResearch:async(p,input)=>{calls.starts.push(structuredClone(input));return start?start(input):{research:{research_id:'created'}};}};
  const service=new MaintenanceService(store,repo,research,{...DEFAULT_MAINTENANCE,...flags,owner_user_id:'owner',research_max_turns:3,...config},async()=>({links:[]}));
  t.after(()=>service.stop());return {service,store,calls,runs,setFound:r=>{found=r;}};
}
it('four independent pause gates retain reservations without creating work',async t=>{
  for(const option of [{config:{enabled:false}},{config:{auto_research:false}},{live:{...flags,enabled:false}},{live:{...flags,auto_research:false}}]){
    const x=setup(t,option);await x.service.start();await x.service.kick();await x.service.stop();assert.equal(x.calls.starts.length,0);assert.equal(x.runs[0].status,'reserved');assert.equal(x.calls.deferred.length,0);
  }
});
it('re-reads live watch switches after pinning, not just stale pending snapshot',async t=>{
  const x=setup(t);x.store.pinRunInput=async(id,input)=>{x.store.getWatchFlags=async()=>({...flags,enabled:false});return {run_input:input};};
  await x.service.start();await x.service.kick();assert.equal(x.calls.starts.length,0);assert.equal(x.runs[0].status,'reserved');
});
it('existing key attaches while paused and submission state is unknown/backing off',async t=>{
  const r=freshRun('a');Object.assign(r,{submission_error:'submission_unknown',next_attempt_at:'2999-01-01T00:00:00Z'});
  const x=setup(t,{runs:[r],config:{enabled:false},live:{enabled:false,auto_research:false},lookup:async()=>({research_id:'existing'})});
  await x.service.start();await x.service.kick();assert.deepEqual(x.calls.attached,[['a','existing']]);assert.equal(x.calls.starts.length,0);
});
it('429 does not starve another reserved run, terminal reconciliation or source checks',async t=>{
  const x=setup(t,{runs:[freshRun('a'),freshRun('b'),{...freshRun('c'),research_id:'terminal',status:'submitted'}],start:async input=>{if(input.idempotency_key==='key-a')throw new AppError('runtime_unavailable','PRIVATE diagnostic',429);return {research:{research_id:'healthy'}};}});
  await x.service.start();await x.service.kick();assert.equal(x.runs[0].status,'reserved');assert.deepEqual(x.calls.deferred,[['a','admission_limited',false]]);assert.deepEqual(x.calls.attached,[['b','healthy']]);assert.deepEqual(x.calls.completed,[['c','completed']]);assert.equal(x.calls.inspections.length,1);assert.equal(x.service.runtime().last_error,'admission_limited');assert.ok(!JSON.stringify(x.service.runtime()).includes('PRIVATE'));
});
it('known unavailable admission persists cooldown instead of poll-frequency starts',async t=>{
  const x=setup(t,{start:async()=>{throw new AppError('runtime_unavailable','no admission');}});await x.service.start();await x.service.kick();await x.service.kick();assert.equal(x.calls.starts.length,1);assert.equal(x.runs[0].attempted_count,1);assert.equal(x.runs[0].submission_error,'runtime_unavailable');
});
it('invalid input/conflict fail only after a post-error null key lookup',async t=>{
  for(const code of ['invalid_input','idempotency_conflict']){let lookups=0;const x=setup(t,{lookup:async()=>{lookups++;return null;},start:async()=>{throw new AppError(code,'private');}});await x.service.start();await x.service.kick();assert.equal(lookups,2);assert.equal(x.runs[0].status,'failed');assert.deepEqual(x.calls.deferred,[['a',code,true]]);await x.service.stop();}
});
it('a record discovered after a submission error is attached rather than failed',async t=>{
  let calls=0;const x=setup(t,{lookup:async()=>++calls===1?null:{research_id:'committed'},start:async()=>{throw new AppError('idempotency_conflict','private');}});await x.service.start();await x.service.kick();assert.deepEqual(x.calls.attached,[['a','committed']]);assert.equal(x.calls.deferred.length,0);
});
it('unknown submission effects never auto-start again, yet later key recovery attaches',async t=>{
  const x=setup(t,{start:async()=>{throw Error('database acknowledgement unknown');}});await x.service.start();await x.service.kick();x.runs[0].next_attempt_at=null;await x.service.kick();assert.equal(x.calls.starts.length,1);assert.equal(x.runs[0].submission_error,'submission_unknown');x.setFound({research_id:'late'});await x.service.kick();assert.deepEqual(x.calls.attached,[['a','late']]);
});
it('restart retries use pinned objective seeds and both limits without another reservation debit',async t=>{
  const r=freshRun('a'),x=setup(t,{runs:[r],config:{research_max_runtime_seconds:60,research_max_turns:2},start:async()=>{throw new AppError('runtime_unavailable','later');}});await x.service.start();await x.service.kick();await x.service.stop();r.next_attempt_at=null;
  const y=setup(t,{runs:[r],config:{research_max_runtime_seconds:900,research_max_turns:99}});await y.service.start();await y.service.kick();assert.deepEqual(y.calls.starts[0],x.calls.starts[0]);assert.deepEqual(y.calls.starts[0].limits,{max_runtime_seconds:60,max_turns:2});assert.equal(r.attempted_count,1);assert.equal(y.calls.reserved,1,'Only the normal end-of-cycle reservation probe, never a retry budget debit.');
});
it('lookup or live flag DB errors fail closed with a safe unknown code',async t=>{
  for(const option of [{lookup:async()=>{throw Error('private SQL');}},{store:{getWatchFlags:async()=>{throw Error('private SQL');}}}]){const x=setup(t,option);await x.service.start();await x.service.kick();assert.equal(x.calls.starts.length,0);assert.equal(x.service.runtime().last_error,'submission_unknown');assert.equal(x.calls.deferred[0][1],'submission_unknown');await x.service.stop();}
});
it('backoff SQL is additive, capped at one hour and cannot reset/debit held daily budget',async()=>{
  const queries=[],repo=new MaintenanceRepository({writeGeography:async fn=>fn({query:async(sql,params)=>{queries.push({sql,params});return {rows:[]};}})});
  await repo.deferSubmission('r','admission_limited');const q=queries.find(q=>q.sql.startsWith('UPDATE'));assert.ok(q.sql.includes('60*power(2'));assert.ok(q.sql.includes('LEAST(3600'));assert.ok(q.sql.includes('attempted_count+1'));assert.ok(!q.sql.includes('maintenance_daily_limits'));assert.ok(MAINTENANCE_RELIABILITY_SQL.includes('ALTER TABLE maintenance_runs'));assert.ok(MAINTENANCE_RELIABILITY_SQL.includes('CREATE INDEX'));
});
it('runtime records real timer dates, URL expansion rejects, history only whitelists public context',async t=>{
  const x=setup(t,{config:{enabled:false}});assert.equal(x.service.runtime().next_cycle_at,null);await x.service.start();assert.ok(Date.parse(x.service.runtime().next_cycle_at)>=Date.now());await x.service.stop();assert.equal(x.service.runtime().next_cycle_at,null);
  assert.throws(()=>officialSourceUrl('https://fixture.gov.cn/'+'政'.repeat(400)),e=>e.code==='invalid_input');
  const p={public_id:'p',title:'public',policies:[],evidence:[],gaps:[],public_scope:'approved scope',as_of:'2026-12-02',objective:'PRIVATE',summary:'PRIVATE',user_id:'PRIVATE',research_id:'PRIVATE'};
  const repo=new MaintenanceRepository({readGeography:async fn=>fn({query:async()=>({rows:[{version:1,reviewed_at:new Date(0),snapshot_json:p}]})})});const h=await repo.publicationHistory('p');assert.equal(h[0].publication.public_scope,p.public_scope);assert.equal(h[0].publication.as_of,p.as_of);assert.ok(!JSON.stringify(h).includes('PRIVATE'));
});
