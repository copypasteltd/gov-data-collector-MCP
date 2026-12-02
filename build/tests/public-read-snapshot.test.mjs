import test from 'node:test';
import assert from 'node:assert/strict';
import{EventEmitter}from'node:events';
import{Repository}from'../dist/storage/repository.js';
// Lazy repository + fake PG transport only. No sockets, database, model or filesystem workdirs.
function fixture(t){
 const repo=new Repository({connectionString:'postgresql://synthetic.invalid/test_public_read',max:3,connectionTimeoutMs:1000,idleTimeoutMs:1000,statementTimeoutMs:1000,applicationName:'synthetic-public-read'});
 repo.initialized=true;const clients=[],queries=[],released=[];let direct=0;
 repo.pool={connect:async()=>{const client=new EventEmitter();client.id=clients.length+1;client.query=async(sql,args=[])=>{queries.push({id:client.id,sql,args});return{rows:sql==='SELECT CURRENT_TIMESTAMP AS public_read_at'?[{public_read_at:new Date('2026-12-02T19:00:00.000Z')}]:sql.startsWith('SELECT * FROM publications')?[]:[{connection:client.id}],rowCount:1};};client.release=destroy=>released.push({id:client.id,destroy});clients.push(client);return client;},query:async()=>{direct++;throw Error('Snapshot read escaped to pool');},end:async()=>{}};
 t.after(()=>repo.close());return{repo,clients,queries,released,get direct(){return direct;}};
}
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
test('one public response shares one read-only transaction across base and nested metadata reads',async t=>{
 const f=fixture(t);await f.repo.readPublicSnapshot(async()=>{
  await assert.rejects(()=>f.repo.getPublicPolicyById('pub-policy-pub-test-0'),e=>e.code==='not_found');
  const a=await f.repo.readGeography(c=>c.query('SELECT nested_one'));
  const b=await f.repo.readPublicSnapshot(()=>f.repo.readGeography(c=>c.query('SELECT nested_two')));
  assert.equal(a.rows[0].connection,b.rows[0].connection);
 });
 assert.equal(f.clients.length,1);assert.equal(f.direct,0);assert.equal(f.queries.filter(q=>q.sql.startsWith('BEGIN')).length,1);assert.match(f.queries[0].sql,/REPEATABLE READ READ ONLY/);assert.equal(f.queries.at(-1).sql,'COMMIT');assert.equal(f.released.length,1);
});
test('write entry points inside a public response refuse before issuing SQL',async t=>{
 const f=fixture(t);await f.repo.readPublicSnapshot(async()=>{
  await assert.rejects(()=>f.repo.writeGeography(c=>c.query('UPDATE forbidden')),e=>e.code==='invalid_state');
  await assert.rejects(()=>f.repo.publishResearch('PRIVATE-owner','PRIVATE-research'),e=>e.code==='invalid_state');
  await f.repo.readGeography(c=>c.query('SELECT read_still_valid'));
 });
 assert.ok(!f.queries.some(q=>/UPDATE forbidden|INSERT INTO/.test(q.sql)));assert.equal(f.clients.length,1);assert.equal(f.queries.at(-1).sql,'COMMIT');
});
test('a failed read rolls back and an inherited late callback cannot use the released scope',async t=>{
 const f=fixture(t),gate=deferred();let late;
 await assert.rejects(()=>f.repo.readPublicSnapshot(async()=>{
  await f.repo.readGeography(c=>c.query('SELECT before_error'));
  late=gate.promise.then(()=>f.repo.readGeography(c=>c.query('SELECT forbidden_late')));
  throw Error('SYNTHETIC render failure');
 }),/SYNTHETIC render failure/);
 gate.resolve();await assert.rejects(()=>late,e=>e.code==='invalid_state');
 assert.equal(f.queries.at(-1).sql,'ROLLBACK');assert.ok(!f.queries.some(q=>q.sql==='SELECT forbidden_late'));assert.equal(f.released.length,1);
 await f.repo.readPublicSnapshot(()=>f.repo.readGeography(c=>c.query('SELECT after_failure')));assert.equal(f.clients.length,2);assert.equal(f.queries.at(-1).sql,'COMMIT');
});
test('simultaneous public requests keep separate clients while nested reads remain local',async t=>{
 const f=fixture(t),a=deferred(),b=deferred();let first;
 const left=f.repo.readPublicSnapshot(async()=>{first=(await f.repo.readGeography(c=>c.query('SELECT left_start'))).rows[0].connection;a.resolve();await b.promise;const later=(await f.repo.readGeography(c=>c.query('SELECT left_end'))).rows[0].connection;assert.equal(later,first);});
 await a.promise;
 const right=await f.repo.readPublicSnapshot(()=>f.repo.readGeography(c=>c.query('SELECT right')));assert.notEqual(right.rows[0].connection,first);b.resolve();await left;
 assert.equal(f.clients.length,2);assert.equal(f.released.length,2);assert.equal(f.queries.filter(q=>q.sql==='COMMIT').length,2);
});

test('public snapshot uses one database timestamp or an explicit captured clock without later mutation',async t=>{
 const f=fixture(t),at=new Date('2026-12-02T15:59:59.999Z');let captured;
 await f.repo.readPublicSnapshot(async observed=>{captured=observed.toISOString();observed.setUTCFullYear(2030);assert.equal(f.repo.publicSnapshotTime().toISOString(),'2026-12-02T19:00:00.000Z');});
 assert.equal(captured,'2026-12-02T19:00:00.000Z');
 await f.repo.readPublicSnapshot(async observed=>{assert.equal(observed.toISOString(),at.toISOString());observed.setUTCFullYear(2035);await f.repo.readPublicSnapshot(async nested=>assert.equal(nested.toISOString(),at.toISOString()));assert.equal(f.repo.publicSnapshotTime().toISOString(),at.toISOString());},at);
 assert.equal(at.toISOString(),'2026-12-02T15:59:59.999Z');assert.equal(f.repo.publicSnapshotTime(),undefined);
 await assert.rejects(()=>f.repo.readPublicSnapshot(async()=>{},new Date(NaN)),e=>e.code==='invalid_input');assert.equal(f.clients.length,2);
});

test('a public service cannot compose stores from another repository',async t=>{
 const f=fixture(t),other=fixture(t),{PolicyService}=await import('../dist/domain/policy-service.js'),{MaintenanceRepository}=await import('../dist/maintenance/repository.js'),{PublicReviewDeclarationStore}=await import('../dist/maintenance/review-declarations.js');
 assert.throws(()=>new PolicyService(f.repo,new MaintenanceRepository(other.repo)),e=>e.code==='invalid_state');assert.throws(()=>new PolicyService(f.repo,undefined,undefined,new PublicReviewDeclarationStore(other.repo)),e=>e.code==='invalid_state');
 assert.doesNotThrow(()=>new PolicyService(f.repo,new MaintenanceRepository(f.repo),undefined,new PublicReviewDeclarationStore(f.repo)));assert.equal(f.clients.length,0);assert.equal(other.clients.length,0);
});
