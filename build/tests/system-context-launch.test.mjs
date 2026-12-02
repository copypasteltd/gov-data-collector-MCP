import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ResearchService} from '../dist/domain/research-service.js';
test('native launch reads persisted method context, stores it and submits it without extra research', async()=>{
 const directory=await mkdtemp(join(tmpdir(),'policy-context-launch-'));
 const context={content_id:'test-methods',dataset_id:'test-registry',region_match:'exact_path_or_unique_name',issues:[{title:'SYNTHETIC pending evidence'}]};
 let record={research_id:'test-context',user_id:'test-user',status:'queued',stage:'queued',workdir:directory,harness_session_id:null,submit_started:false,input:{objective:'SYNTHETIC bounded method wiring only',region:'广东省/肇庆市/怀集县',as_of:null,seed_urls:[],limits:{max_runtime_seconds:60,max_turns:3}}};
 const events=[],submitted=[],regions=[];
 const repo={getInternal:async()=>record,updateResearch:async(id,patch,states,event)=>{assert.equal(id,record.research_id);assert.ok(states.includes(record.status));record={...record,...patch};if(event)events.push(event);return record;},addEvent:async(id,kind,message)=>{events.push({kind,message});}};
 const harness={info:()=>({configured:true,message:'SYNTHETIC test adapter'}),createSession:async input=>{assert.equal(input.researchId,record.research_id);return{sessionId:'test-native-session'};},submit:async input=>submitted.push(input)};
 const service=new ResearchService(repo,harness,{},async region=>{regions.push(region);return context;});
 service.stopped=false;service.acceptingWrites=true;
 try{
  await service.launch(record.research_id);
  assert.deepEqual(regions,['广东省/肇庆市/怀集县']);assert.equal(submitted.length,1);assert.equal(record.status,'running');assert.equal(record.submit_started,true);
  assert.deepEqual(JSON.parse(await readFile(join(directory,'research-context.json'),'utf8')),context);
  assert.match(await readFile(join(directory,'validate-result.mjs'),'utf8'),/researchResult/);
  assert.match(submitted[0].prompt,/node validate-result[.]mjs/);
  assert.ok(submitted[0].prompt.includes(JSON.stringify(context,null,2)));assert.match(submitted[0].prompt,/必须重新核验来源/);assert.match(submitted[0].prompt,/不扩大用户目标/);
  assert.equal(events.filter(event=>event.kind==='system_context').length,1);assert.equal(submitted[0].sessionId,'test-native-session');
 }finally{service.stopped=true;await rm(directory,{recursive:true,force:true});}
});
