import { before, after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';
import { ArchiveStore, DEFAULT_ARCHIVE_CONFIG } from '../dist/maintenance/archive.js';

// Opt-in dedicated SYNTHETIC PG fixtures only. No fetching, SSH, Docker, WSL, or model calls.
const DATABASE='policy_harness_verify_maintenance', configured=process.env.POLICY_MAINTENANCE_TEST_DATABASE_URL;
const guard=name=>{if(name!==DATABASE)throw Error('Archive tests require exactly '+DATABASE);};
let connectionString;
if(configured!==undefined){
  connectionString=configured.trim();if(!connectionString)throw Error('Explicit archive TEST URL is empty.');
  const u=new URL(connectionString);if(!['postgres:','postgresql:'].includes(u.protocol))throw Error('PostgreSQL TEST URL required.');guard(decodeURIComponent(u.pathname.slice(1)));
  if([...u.searchParams.keys()].some(k=>['dbname','database','host','hostaddr','port','service','options'].includes(k.toLowerCase())))throw Error('Archive TEST URL contains connection override parameters.');
}
const prefix='archive-it-'+randomUUID(),watchId=prefix+'-watch',sourceIds=[prefix+'-a',prefix+'-b'],losses=[];
const cfg=extra=>({...DEFAULT_ARCHIVE_CONFIG,max_total_bytes:20,max_document_bytes:20,...extra});
const hash=b=>createHash('sha256').update(b).digest('hex');
const options=()=>({connectionString,max:6,connectionTimeoutMs:10000,idleTimeoutMs:30000,statementTimeoutMs:15000,applicationName:prefix});
let repository,store,sql,ownsFixtures=false;
const one=async(text,p=[]) => (await sql.query(text,p)).rows[0];
async function reopen(){repository=new Repository(options());await repository.initialize();await repository.acquireRuntimeLock(e=>losses.push(e));store=new ArchiveStore(repository);}
async function captured(id,text='AAAAA',extra={}){
  assert.ok(sourceIds.includes(id));const bytes=Buffer.from(text),url='https://fixture.gov.cn/'+id;
  await repository.writeGeography(c=>c.query('UPDATE maintenance_sources SET raw_sha256=$2,content_sha256=$2,last_http_status=$3,lease_token=NULL,lease_until=NULL,error_code=NULL WHERE source_id=$1',[id,hash(bytes),extra.status??200]));
  return {requested_url:url,final_url:url,status:200,raw_sha256:hash(bytes),content_type:'text/plain',title:'SYNTHETIC original',raw_body:bytes,...extra};
}
describe('bounded original archive PostgreSQL (explicit dedicated TEST URL only)',{skip:!connectionString,concurrency:false},()=>{
  before(async()=>{
    sql=new Pool({connectionString,max:2,connectionTimeoutMillis:10000,statement_timeout:15000});sql.on('error',e=>losses.push(e));
    // Read the actual server name before migrations. Never log the connection string.
    guard((await one('SELECT current_database() AS name')).name);await reopen();
    assert.equal(Number((await one('SELECT count(*) AS n FROM maintenance_source_archives')).n),0,'Tiny global-budget tests require an archive-empty dedicated TEST DB.');
    assert.equal(Number((await one('SELECT count(*) AS n FROM maintenance_watches WHERE enabled')).n),0,'Use a quiescent dedicated TEST DB.');
    await repository.writeGeography(async c=>{
      await c.query("INSERT INTO maintenance_watches(watch_id,name,region,objective,seed_urls,enabled,auto_research,interval_hours,freshness_days) VALUES($1,'SYNTHETIC archive','SYNTHETIC',$2,'[]'::jsonb,FALSE,FALSE,24,7)",[watchId,prefix+' PRIVATE objective']);
      for(const id of sourceIds)await c.query("INSERT INTO maintenance_sources(source_id,watch_id,url,kind,enabled) VALUES($1,$2,$3,'seed',FALSE)",[id,watchId,'https://fixture.gov.cn/'+id]);
    });ownsFixtures=true;
  });
  beforeEach(async()=>{
    if(ownsFixtures)await repository.writeGeography(async c=>{
      // Exact run-owned source IDs only; no daily accounting, discovery queues or claims.
      await c.query('DELETE FROM maintenance_source_archives WHERE source_id=ANY($1::text[])',[sourceIds]);
      await c.query('UPDATE maintenance_sources SET lease_token=NULL,lease_until=NULL,raw_sha256=NULL,last_http_status=NULL,error_code=NULL WHERE source_id=ANY($1::text[])',[sourceIds]);
    });
  });
  after(async()=>{
    const failures=[];try{if(ownsFixtures&&repository)await repository.writeGeography(async c=>{
      await c.query('DELETE FROM maintenance_sources WHERE source_id=ANY($1::text[]) AND watch_id=$2',[sourceIds,watchId]);
      await c.query('DELETE FROM maintenance_watches WHERE watch_id=$1',[watchId]);
    });}catch(e){failures.push(e);}finally{try{await repository?.close();}catch(e){failures.push(e);}try{await sql?.end();}catch(e){failures.push(e);}}
    if(failures.length||losses.length)throw new AggregateError([...failures,...losses],'Archive test cleanup/runtime failure');
  });
  it('persists bytes across restart, reacquires runtime lock and idempotently preserves the first payload metadata',async()=>{
    const id=sourceIds[0],r=await captured(id),saved=await store.record(id,r,cfg()),first=(await store.list(id)).items[0];assert.equal(saved.state,'stored');
    await repository.close();await reopen();assert.deepEqual((await store.get(id,r.raw_sha256)).bytes,r.raw_body);
    assert.equal((await store.record(id,{...r,title:'replacement',final_url:'https://other.gov.cn/'},cfg())).state,'reused');
    const next=(await store.list(id)).items[0];assert.equal(next.first_seen,first.first_seen);assert.equal(next.title,first.title);assert.equal(next.final_url,first.final_url);assert.equal((await store.summary()).stored_versions,1);
  });
  it('enforces two versions and a global 20-byte cap across parallel source writes',async()=>{
    const [a,b]=sourceIds,rA=await captured(a,'AAAAA');await store.record(a,rA,cfg());await store.record(a,await captured(a,'BBBBB'),cfg());const c=await store.record(a,await captured(a,'CCCCC'),cfg());
    assert.equal(c.evicted_versions,1);await assert.rejects(()=>store.get(a,rA.raw_sha256),e=>e.code==='not_found');
    const ra=await captured(a,'DDDDDDDDDDDD'),rb=await captured(b,'EEEEEEEEEEEE');const receipts=await Promise.all([store.record(a,ra,cfg()),store.record(b,rb,cfg())]);assert.ok(receipts.every(r=>r.state==='stored'));
    const summary=await store.summary();assert.equal(summary.total_bytes,12);assert.equal(summary.stored_versions,1);assert.equal(Number((await one('SELECT count(*) AS n FROM maintenance_source_archives WHERE sha256=ANY($1::text[])',[[ra.raw_sha256,rb.raw_sha256]])).n),1);
  });
  it('uses committed digest for 304 missing/reused and preserves bytes on failure, empty body, disabled and oversize results',async()=>{
    const id=sourceIds[0],r=await captured(id),n={...r,status:304,raw_sha256:null,raw_body:undefined};await captured(id,'AAAAA',{status:304});assert.equal((await store.record(id,n,cfg())).state,'not_modified_missing');
    await captured(id);await store.record(id,r,cfg());await captured(id,'AAAAA',{status:304});assert.equal((await store.record(id,n,cfg())).state,'not_modified_reused');
    assert.equal((await store.record(id,{...r,status:503},cfg())).state,'skipped_failed');assert.equal((await store.record(id,{...r,raw_body:undefined},cfg())).state,'missing_body');assert.equal((await store.record(id,r,cfg({enabled:false}))).state,'disabled');assert.equal((await store.record(id,r,cfg({max_document_bytes:4}))).state,'too_large');assert.deepEqual((await store.get(id,r.raw_sha256)).bytes,r.raw_body);
  });
  it('rejects unknown source, URL or current hash mismatches and active lease; metadata excludes private identity',async()=>{
    const id=sourceIds[0],r=await captured(id);
    assert.equal((await store.record(prefix+'-absent',r,cfg())).state,'stale');assert.equal((await store.record(id,{...r,requested_url:r.requested_url+'?different'},cfg())).state,'stale');await captured(id,'BBBBB');assert.equal((await store.record(id,r,cfg())).state,'stale');
    await captured(id);await repository.writeGeography(c=>c.query("UPDATE maintenance_sources SET lease_token='new',lease_until=now()+interval '1 minute' WHERE source_id=$1",[id]));assert.equal((await store.record(id,r,cfg())).state,'stale');
    await captured(id);await store.record(id,r,cfg());const list=await store.list(id,10);assert.equal(typeof list.items[0].bytes,'number');assert.ok(!JSON.stringify(list).includes('PRIVATE'));assert.deepEqual(Object.keys(await store.summary()).sort(),['notice','stored_versions','total_bytes']);
    await assert.rejects(()=>store.get(sourceIds[1],r.raw_sha256),e=>e.code==='not_found');await assert.rejects(()=>store.list(id,11),e=>e.code==='invalid_input');
  });
  it('blocks corrupt bytes on download, enforces schema byte bounds and cascades only its own source archives',async()=>{
    const id=sourceIds[0],r=await captured(id);await store.record(id,r,cfg());await repository.writeGeography(c=>c.query('UPDATE maintenance_source_archives SET bytes=$3 WHERE source_id=$1 AND sha256=$2',[id,r.raw_sha256,Buffer.from('WRONG')]));
    await assert.rejects(()=>store.get(id,r.raw_sha256),e=>e.code==='invalid_state');
    await assert.rejects(()=>repository.writeGeography(c=>c.query('UPDATE maintenance_source_archives SET bytes=$2 WHERE source_id=$1',[id,Buffer.alloc(0)])),e=>e.code==='23514');
    await repository.writeGeography(c=>c.query('DELETE FROM maintenance_sources WHERE source_id=$1 AND watch_id=$2',[id,watchId]));assert.equal((await store.list(id)).items.length,0);
    await repository.writeGeography(c=>c.query("INSERT INTO maintenance_sources(source_id,watch_id,url,kind,enabled) VALUES($1,$2,$3,'seed',FALSE)",[id,watchId,r.requested_url]));
  });
});
