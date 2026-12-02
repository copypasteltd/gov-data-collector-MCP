import test from 'node:test';
import assert from 'node:assert/strict';
import {loadConfig} from '../dist/config.js';
import{DEFAULT_MAINTENANCE}from'../dist/maintenance/types.js';
import{MaintenanceService,officialSourceUrl}from'../dist/maintenance/service.js';
test('invalid URL is a bounded input error, never an unhandled URL parser failure',()=>{for(const url of ['not a url','https://','https://not-government.invalid/'])assert.throws(()=>officialSourceUrl(url),e=>e.code==='invalid_input');});
test('recovery attaches an existing research by original key despite changed soft execution configuration',async()=>{const run={run_id:'test-run',run_key:'test-key',research_id:null};let starts=0,attached;const store={pendingRuns:async()=>[{run,watch:{}}],attachResearch:async(id,rid)=>attached=[id,rid]};const repo={getResearchByKey:async(owner,key)=>{assert.equal(owner,'owner');assert.equal(key,'test-key');return{research_id:'existing-task'};}};const service=new MaintenanceService(store,repo,{startResearch:async()=>starts++},{...DEFAULT_MAINTENANCE});service.stopped=false;await service.submitReserved({run,watch:{},live_flags:{enabled:false,auto_research:false}});assert.deepEqual(attached,['test-run','existing-task']);assert.equal(starts,0);service.stopped=true;});
