import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MaintenanceService, officialSourceUrl } from '../dist/maintenance/service.js';
import { DEFAULT_MAINTENANCE } from '../dist/maintenance/types.js';

// Entirely synthetic, DB/network/model-free. No timers advance and no native agent is launched.
const admin = { user_id: 'synthetic-owner', admin: true };
const url = 'https://fixture.gov.cn/policy';
const source = n => ({source_id:'source-'+n,url:url+'/'+n,etag:'"v1"',last_modified:'Wed, 02 Dec 2026 00:00:00 GMT',lease_token:'lease-'+n});
const watch = {watch_id:'watch',name:'SYNTHETIC',region:'测试地区',objective:'SYNTHETIC no real policy',seed_urls:[url],enabled:true,auto_research:true,interval_hours:24,freshness_days:7};
const run = (extra={}) => ({run_id:'run',watch_id:'watch',run_key:'maintenance-fixed-key',status:'reserved',research_id:null,generation:1,basis_sha256:'a'.repeat(64),...extra});
const inspected = (extra={}) => ({requested_url:url,final_url:url,status:200,checked_at:'2026-12-02T00:00:00Z',etag:'"v2"',last_modified:null,content_type:'text/html',raw_sha256:'a'.repeat(64),content_sha256:'b'.repeat(64),title:'Synthetic policy',text_excerpt:'Synthetic only',links:[],not_modified:false,error_code:null,...extra});
const deferred = () => {let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function setup(t, {store:storeOverrides={},repo:repoOverrides={},research:researchOverrides={},inspect,config={}}={}) {
  const calls={claims:0,reservations:0,inspections:[],completed:[],attached:[],starts:[],saved:[],published:0};
  const store={pendingRuns:async()=>[],claimSources:async()=>{calls.claims++;return [];},reserveRun:async()=>{calls.reservations++;return null;},
    recordInspection:async(...args)=>calls.inspections.push(args),completeRun:async(...args)=>calls.completed.push(args),attachResearch:async(...args)=>calls.attached.push(args),
    saveWatch:async(...args)=>{calls.saved.push(args);return args[0];},publicStatus:async()=>({watches:0}),adminStatus:async()=>({}),listWatches:async()=>[],...storeOverrides};
  const repo={getInternal:async()=>null,listUnsettled:async()=>[],nextQueued:async()=>null,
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

  it('passes conditional validators and the claimed lease while bounding relevant discoveries',async t=>{
    const current=source(1);let options;
    const {service,calls}=setup(t,{config:{auto_research:false,max_discovered_per_watch:2},store:{claimSources:async()=>[current]},inspect:async(request,opts)=>{assert.equal(request,current.url);options=opts;return inspected({links:[{url:url+'/news',title:'Weather',kind:'html'},{url:url+'/p',title:'政策通知',kind:'html'},{url:url+'/a.pdf',title:'Attachment',kind:'pdf'},{url:url+'/extra',title:'申报',kind:'html'}]});}});
    await service.start();await service.kick();await service.stop();
    assert.deepEqual(options,{etag:current.etag,last_modified:current.last_modified});
    assert.equal(calls.inspections[0][1].lease_token,current.lease_token);assert.deepEqual(calls.inspections[0][1].links.map(l=>l.url),[url+'/p',url+'/a.pdf']);assert.equal(calls.inspections[0][2],2);
  });

  it('records failed inspections without fabricated hashes or leaking thrown details and continues the cycle',async t=>{
    const {service,calls}=setup(t,{config:{auto_research:false},store:{claimSources:async()=>[source(1)]},inspect:async()=>{throw Object.assign(Error('private diagnostic'),{code:'upstream_timeout'});}});
    await service.start();await service.kick();await service.stop();const result=calls.inspections[0][1];
    assert.equal(result.error_code,'upstream_timeout');assert.equal(result.status,0);assert.equal(result.content_sha256,null);assert.equal(result.raw_sha256,null);assert.equal(result.lease_token,'lease-1');assert.equal(JSON.stringify(result).includes('private diagnostic'),false);assert.equal(service.runtime().last_error,null);
  });

  it('recovers an unattached reservation only with the original idempotency key across a lost attachment',async t=>{
    const reservation=run(),pinnedWatch={...watch,seed_urls:[url+'/changed-attachment',url]},pending={run:reservation,watch:pinnedWatch};const requests=[],nativeIds=new Map();let attach=0;
    const {service}=setup(t,{config:{enabled:false},store:{pendingRuns:async()=>reservation.research_id?[]:[pending],attachResearch:async(id,rid)=>{if(++attach===1)throw Error('commit acknowledgement lost');reservation.research_id=rid;}},research:{startResearch:async(principal,input)=>{requests.push({principal,input});if(!nativeIds.has(input.idempotency_key))nativeIds.set(input.idempotency_key,'same-research');return {research:{research_id:nativeIds.get(input.idempotency_key)}};}}});
    await service.start();await service.kick();assert.equal(service.runtime().last_error,'maintenance_cycle_failed');await service.kick();await service.kick();
    assert.deepEqual(requests.map(r=>r.input.idempotency_key),[reservation.run_key,reservation.run_key]);assert.equal(nativeIds.size,1);assert.equal(reservation.research_id,'same-research');
    assert.deepEqual(requests[0].principal,admin);assert.deepEqual(requests[0].input.seed_urls,pinnedWatch.seed_urls);assert.deepEqual(requests[1].input,requests[0].input);assert.equal(requests[0].input.limits.max_turns,undefined,'Use the configured defaults within the accepted ceiling.');assert.match(requests[0].input.objective,/不能自动公开/);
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
    const {service,calls}=setup(t,{store:{reserveRun:async()=>{calls.reservations++;available=true;return {run:reservation,watch};},pendingRuns:async()=>available?[{run:reservation,watch}]:[],attachResearch:async(id,rid)=>{reservation.research_id=rid;}}});
    await service.start();await service.kick();await service.stop();
    assert.equal(calls.reservations,1);assert.equal(calls.starts.length,1);assert.equal(calls.starts[0].input.idempotency_key,reservation.run_key);assert.equal(calls.published,0);assert.ok(service.runtime().last_cycle_at);
  });
});
