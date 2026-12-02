#!/usr/bin/env node
// Offline, operator-only recovery. Never acts as a public MCP tool or a native cancel.
import { readFile, readdir, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from '../dist/config.js';
import { Repository } from '../dist/storage/repository.js';
const exec = promisify(execFile);
const [command, researchId, ...rest] = process.argv.slice(2);
if (!['status', 'resolve-interrupted'].includes(command)) throw new Error('Use: admin.mjs status | resolve-interrupted <research_id> --confirm-native-stopped <reason>');
const config = await loadConfig();
const repository = new Repository(config.database);
try {
  await repository.initialize();
  if (command === 'status') {
    const records = await repository.listUnsettled();
    console.log(JSON.stringify({unsettled:records.map(r=>({research_id:r.research_id,status:r.status,stage:r.stage,has_native_session:!!r.harness_session_id,partial_result_available:!!r.result}))},null,2));
  } else {
    if (process.platform !== 'linux' || !/^research-[0-9a-f-]{36}$/.test(researchId??'') || rest[0] !== '--confirm-native-stopped') throw new Error('Resolution requires Linux, exact research ID and explicit native-stopped confirmation.');
    const reason = rest.slice(1).join(' ').trim();
    if (reason.length < 12 || reason.length > 1000) throw new Error('Provide a 12-1000 character concrete operator reason.');
    const {stdout} = await exec('/usr/bin/systemctl',['show','policy-harness.service','--property=ActiveState','--property=ControlGroup'],{timeout:10000});
    if (!stdout.includes('ActiveState=inactive')) throw new Error('Stop only the project application service before offline resolution.');
    if (process.getuid() !== (await stat(config.researchDir)).uid) throw new Error('Run offline recovery as the dedicated application owner, not root or another user.');
    const home = config.harness.profileDir;
    for (const entry of await readdir('/proc')) {
      if (!/^[0-9]+$/.test(entry)) continue;
      try {
        const status = await readFile('/proc/'+entry+'/status','utf8');
        const uid = /^Uid:\s+([0-9]+)/m.exec(status)?.[1];
        if (uid !== String(process.getuid())) continue;
        const env = (await readFile('/proc/'+entry+'/environ','utf8')).split('\0');
        const cmd = await readFile('/proc/'+entry+'/cmdline','utf8');
        if (env.includes('DSH_HOME='+home) && cmd.includes('@deepseek-ai/dsh/lib/bin.js')) throw new Error('Configured native Harness process is still present.');
      } catch (error) { if (error.message === 'Configured native Harness process is still present.') throw error; if (!['ENOENT','ESRCH'].includes(error.code)) throw new Error('Cannot establish native process absence.'); }
    }
    await repository.acquireRuntimeLock(()=>{throw new Error('Offline recovery lock lost');});
    const record = await repository.getInternal(researchId);
    if (!record || !['interrupted','cancel_pending'].includes(record.status)) throw new Error('Only interrupted or pending-cancel tasks may be resolved offline.');
    const changed = await repository.updateResearch(researchId,{status:'failed',stage:'operator_resolved',question:null,error:{code:'runtime_unavailable',message:'原生实例已由操作人员停机核对，历史执行效果无法自动确认；未重新提交。'},finished_at:new Date().toISOString()},[record.status],{kind:'operator_resolution',message:reason});
    console.log(JSON.stringify({research_id:researchId,resolved:!!changed,status:changed?.status,partial_result_preserved:!!changed?.result,warning:'Operator failure resolution, not native cancelled and not proof of historical completion.'}));
  }
} finally { await repository.close(); }
