import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MaintenanceService, officialSourceUrl,inspectionFailureResult } from '../dist/maintenance/service.js';
import{KnownFetchError}from'../dist/maintenance/fetcher.js';
import { DEFAULT_MAINTENANCE } from '../dist/maintenance/types.js';

// Entirely synthetic, DB/network/model-free. No timers advance and no native agent is launched.
const admin = { user_id: 'synthetic-owner', admin: true };
const url = 'https://fixture.gov.cn/policy';
const source = n => ({source_id:'source-'+n,url:url+'/'+n,etag:'"v1"',last_modified:'Wed, 02 Dec 2026 00:00:00 GMT',lease_token:'lease-'+n});
const watch = {watch_id:'watch',name:'SYNTHETIC',region:'测试地区',objective:'SYNTHETIC no real policy',seed_urls:[url],enabled:true,auto_research:true,interval_hours:24,freshness_days:7};
const run = (extra={}) => ({run_id:'run',watch_id:'watch',run_key:'maintenance-fixed-key',status:'reserved',research_id:null,generation:1,basis_sha256:'a'.repeat(64),attempted_count:0,error_code:null,next_attempt_at:null,submission_error:null,run_input:null,...extra});
const inspected = (extra={}) => ({requested_url:url,final_url:url,status:200,checked_at:'2026-12-02T00:00:00Z',etag:'"v2"',last_modified:null,content_type:'text/html',raw_sha256:'a'.repeat(64),content_sha256:'b'.repeat(64),title:'Synthetic policy',text_excerpt:'Synthetic only',links:[],not_modified:false,error_code:null,...extra});
const deferred = () => {let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function setup(t, {store:storeOverrides={},repo:repoOverrides={},research:researchOverrides={},inspect,config={}}={}) {
  const calls={claims:0,reservations:0,inspections:[],completed:[],attached:[],starts:[],saved:[],published:0};
  const store={pendingRuns:async()=>[],hasIncompleteCandidateTitle:async()=>false,admitNextDiscovery:async()=>null,claimSources:async()=>{calls.claims++;return [];},reserveRun:async()=>{calls.reservations++;return null;},
    getWatchFlags:async()=>({enabled:true,auto_research:true}),pinRunInput:async(id,input)=>({run_id:id,run_input:input}),deferSubmission:async()=>{},recordInspection:async(...args)=>calls.inspections.push(args),completeRun:async(...args)=>calls.completed.push(args),attachResearch:async(...args)=>calls.attached.push(args),
    saveWatch:async(...args)=>{calls.saved.push(args);return args[0];},publicStatus:async()=>({watches:0}),adminStatus:async()=>({}),listWatches:async()=>[],...storeOverrides};
  const repo={getResearchByKey:async()=>null,getInternal:async()=>null,listUnsettled:async()=>[],nextQueued:async()=>null,
    publishResearch:async()=>{calls.published++;throw Error('Worker must not publish');},...repoOverrides};
  const research={startResearch:async(principal,input)=>{calls.starts.push({principal,input});return {research:{research_id:'research'}};},...researchOverrides};
  const service=new MaintenanceService(store,repo,research,{...DEFAULT_MAINTENANCE,enabled:true,auto_research:true,owner_user_id:admin.user_id,poll_interval_ms:60000,...config},inspect??(async()=>inspected()));
  t.after(()=>service.stop());return {service,store,calls};
}

describe('MaintenanceService / synthetic isolated collaborators',()=>{
  it('requires an administrator and canonicalizes only official standard-port seed URLs',async t=>{
    const {service,calls}=setup(t);const input={...watch};delete input.watch_id;
    await assert.rejects(()=>service.saveWatch(null,input),e=>e.code==='not_found'&&e.status===401);
    await assert.rejects(()=>service.saveWatch({...admin,admin:false},input),e=>e.code==='not_found');
    for(const bad of ['https://fake.invalid/','https://fixture.gov.cn.evil.com/','https://u:p@fixture.gov.cn/','https://fixture.gov.cn:444/','file:///tmp/a'])
      await assert.rejects(()=>service.saveWatch(admin,{...input,seed_urls:[bad]}),e=>e.code==='invalid_input');
    const saved=await service.saveWatch(admin,{...input,seed_urls:[url+'#a',url+'#b']});
    assert.deepEqual(saved.seed_urls,[url]);assert.equal(calls.saved.length,1);assert.equal(officialSourceUrl(url+'#fragment'),url);
  });

  it('coalesces concurrent kicks and stop drains one in-flight source, not the remaining batch',async t=>{
    const entered=deferred(),release=deferred();let fetches=0;
    const {service,calls}=setup(t,{store:{claimSources:async()=>[source(1),source(2)]},inspect:async()=>{fetches++;entered.resolve();await release.promise;return inspected();}});
    await service.start();const first=service.kick();await entered.promise;
    assert.equal(service.kick(),first);let stopped=false;const stopping=service.stop().then(()=>{stopped=true;});
    await Promise.resolve();assert.equal(stopped,false);release.resolve();await Promise.all([first,stopping]);
    await service.kick();assert.equal(fetches,1);assert.equal(calls.inspections.length,1);assert.equal(calls.reservations,0);assert.equal(service.runtime().stopped,true);
  });

  it('passes all bounded discovery leads and the claimed lease without legacy-slot truncation',async t=>{
    const current=source(1);let options;
    const {service,calls}=setup(t,{config:{auto_research:false,max_discovered_per_watch:2},store:{claimSources:async()=>[current]},inspect:async(request,opts)=>{assert.equal(request,current.url);options=opts;return inspected({links:[{url:url+'/news',title:'Weather',kind:'html'},{url:url+'/p',title:'政策通知',kind:'html'},{url:url+'/a.pdf',title:'Attachment',kind:'pdf'},{url:url+'/extra',title:'申报',kind:'html'}]});}});
    await service.start();await service.kick();await service.stop();
    assert.deepEqual(options,{etag:current.etag,last_modified:current.last_modified});
    assert.equal(calls.inspections[0][1].lease_token,current.lease_token);assert.deepEqual(calls.inspections[0][1].links.map(l=>l.url),[url+'/news',url+'/p',url+'/a.pdf',url+'/extra']);assert.equal(calls.inspections[0][2],2);
  });

  it('records failed inspections without fabricated hashes or leaking thrown details and continues the cycle',async t=>{
    const {service,calls}=setup(t,{config:{auto_research:false},store:{claimSources:async()=>[source(1)]},inspect:async()=>{throw Object.assign(Error('private diagnostic'),{code:'upstream_timeout'});}});
    await service.start();await service.kick();await service.stop();const result=calls.inspections[0][1];
    assert.equal(result.error_code,'source_check_failed');assert.equal(result.status,0);assert.equal(result.content_sha256,null);assert.equal(result.raw_sha256,null);assert.equal(result.lease_token,'lease-1');assert.equal(JSON.stringify(result).includes('private diagnostic'),false);assert.equal(service.runtime().last_error,null);
  });

  it('recovers an existing record while globally disabled without starting another research',async t=>{
    const reservation=run(),pending={run:reservation,watch,live_flags:{enabled:false,auto_research:false}};
    const {service,calls}=setup(t,{config:{enabled:false},store:{pendingRuns:async()=>[pending]},repo:{getResearchByKey:async()=>({research_id:'same-research'})}});
    await service.start();await service.kick();
    assert.deepEqual(calls.attached,[[reservation.run_id,'same-research']]);assert.equal(calls.starts.length,0);assert.equal(service.runtime().last_error,null);
  });

  it('does not reserve behind queued or unsettled research, or bypass an exhausted daily allowance',async t=>{
    for(const repo of [{nextQueued:async()=>({research_id:'personal-queued'})},{listUnsettled:async()=>[{status:'interrupted'}]},{}]){
      const {service,calls}=setup(t,{repo});await service.start();await service.kick();await service.stop();
      assert.equal(calls.claims,1);assert.equal(calls.reservations,Object.keys(repo).length?0:1);assert.equal(calls.starts.length,0);assert.equal(calls.inspections.length,0);
    }
  });

  it('reconciles only known terminal results without restarting unknown work or automatically publishing',async t=>{
    const states=['completed','failed','cancelled','interrupted','running','needs_input','missing'];
    const {service,calls}=setup(t,{config:{enabled:false},store:{pendingRuns:async()=>states.map(status=>({watch,run:run({run_id:status,research_id:status,status:'submitted'})}))},repo:{getInternal:async id=>id==='missing'?null:{research_id:id,status:id}}});
    await service.start();await service.kick();await service.stop();
    assert.deepEqual(calls.completed.map(([id])=>id),['completed','failed','cancelled']);assert.equal(calls.starts.length,0);assert.equal(calls.claims,0);assert.equal(calls.published,0);
  });

  it('admits at most one newly reserved research per cycle and never loops to fill the daily quota',async t=>{
    const reservation=run();let available=false;
    const {service,calls}=setup(t,{store:{reserveRun:async()=>{calls.reservations++;available=true;return {run:reservation,watch};},pendingRuns:async()=>available?[{run:reservation,watch,live_flags:{enabled:true,auto_research:true}}]:[],attachResearch:async(id,rid)=>{reservation.research_id=rid;}}});
    await service.start();await service.kick();await service.stop();
    assert.equal(calls.reservations,1);assert.equal(calls.starts.length,1);assert.equal(calls.starts[0].input.idempotency_key,reservation.run_key);assert.equal(calls.published,0);assert.ok(service.runtime().last_cycle_at);
  });

  it('captures non-enumerable raw bytes after a committed inspection, refreshes missing baselines and isolates archive failures',async t=>{
    const raw=Buffer.from('SYNTHETIC private source bytes'),order=[],options=[];const make=()=>{const value=inspected();Object.defineProperty(value,'raw_body',{value:raw,enumerable:false});return value;};let hasBaseline=false,throws=true;
    const archives={list:async()=>({items:hasBaseline?[{sha256:'a'.repeat(64)}]:[]}),record:async(id,value)=>{order.push('archive');assert.equal(value.raw_body,raw);assert.equal(JSON.stringify(value).includes('raw_body'),false);if(throws)throw Error('SYNTHETIC fail');}};
    const store={pendingRuns:async()=>[],hasIncompleteCandidateTitle:async()=>false,claimSources:async()=>[{...source(1),raw_sha256:'a'.repeat(64)}],recordInspection:async(id,value)=>{order.push('inspection');assert.equal(value.raw_body,undefined);},admitNextDiscovery:async()=>null,reserveRun:async()=>null};
    const repo={listUnsettled:async()=>[],nextQueued:async()=>null},service=new MaintenanceService(store,repo,{}, {...DEFAULT_MAINTENANCE,enabled:true,auto_research:false},async(url,value)=>{options.push(value);return make();},archives);t.after(()=>service.stop());
    await service.start();await service.kick();assert.deepEqual(order,['inspection','archive']);assert.equal(options[0].capture_body,true);assert.equal(options[0].etag,null);assert.equal(service.runtime().archive_error,'archive_write_failed');
    hasBaseline=true;throws=false;order.length=0;await service.kick();assert.equal(options[1].etag,source(1).etag);assert.equal(service.runtime().archive_error,null);await service.stop();
  });

  it('refreshes a truncated pending candidate at the scheduled source check without creating model work',async t=>{
    let incomplete=true;const options=[];const current={...source(1),kind:'seed'};
    const {service,calls}=setup(t,{config:{auto_research:false},store:{claimSources:async()=>[current],hasIncompleteCandidateTitle:async id=>{assert.equal(id,current.source_id);return incomplete;}},inspect:async(url,value)=>{options.push(value);return inspected();}});
    await service.start();await service.kick();assert.equal(options[0].etag,null);assert.equal(options[0].last_modified,null);incomplete=false;await service.kick();assert.equal(options[1].etag,current.etag);assert.equal(options[1].last_modified,current.last_modified);assert.equal(calls.starts.length,0);await service.stop();
  });
});

it('keeps only trusted response facts for a bounded read failure without inventing bytes or accepting spoofed plain errors',()=>{
 const observation={http_status:200,content_type:'application/zip',byte_limit:3145728,declared_bytes:4491713,final_url:'https://fixture.gov.cn/final.zip'},at='2026-12-02T00:00:00.000Z';
 const result=inspectionFailureResult(url,new KnownFetchError('BODY_TOO_LARGE',null,observation),at);
 assert.equal(result.status,200);assert.equal(result.byte_limit,3145728);assert.equal(result.declared_bytes,4491713);assert.equal(result.final_url,observation.final_url);assert.equal(result.content_type,'application/zip');assert.equal(result.error_code,'BODY_TOO_LARGE');assert.equal(result.checked_at,at);
 for(const key of ['raw_sha256','content_sha256','etag','last_modified'])assert.equal(result[key],null);assert.equal(result.raw_body,undefined);assert.deepEqual(result.links,[]);
 const spoof=inspectionFailureResult(url,Object.assign(Error('PRIVATE peer/body'),{code:'BODY_TOO_LARGE',response_observation:observation}));assert.equal(spoof.status,0);assert.equal(spoof.error_code,'source_check_failed');assert.equal(spoof.byte_limit,null);assert.equal(spoof.declared_bytes,null);assert.equal(spoof.final_url,url);assert.doesNotMatch(JSON.stringify(spoof),/PRIVATE/);
 const before=inspectionFailureResult(url,new KnownFetchError('TIMEOUT'));assert.equal(before.status,0);assert.equal(before.byte_limit,null);assert.equal(before.declared_bytes,null);
});

it('commits the real HTTP limit observation and never submits a model because source inspection hit its cap',async t=>{
 const observation={http_status:200,content_type:'application/zip',byte_limit:3145728,declared_bytes:4491713,final_url:url+'/1'};
 const {service,calls}=setup(t,{config:{auto_research:false},store:{claimSources:async()=>[source(1)]},inspect:async()=>{throw new KnownFetchError('BODY_TOO_LARGE',null,observation);}});await service.start();await service.kick();await service.stop();
 assert.equal(calls.inspections.length,1);const recorded=calls.inspections[0][1];assert.equal(recorded.status,200);assert.equal(recorded.error_code,'BODY_TOO_LARGE');assert.equal(recorded.raw_sha256,null);assert.equal(recorded.byte_limit,3145728);assert.equal(recorded.declared_bytes,4491713);assert.equal(recorded.lease_token,'lease-1');assert.equal(calls.starts.length,0);assert.equal(calls.reservations,0);
});
