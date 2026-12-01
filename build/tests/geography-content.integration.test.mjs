import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';
import { GeographyRepository } from '../dist/storage/geography.js';
import { GeographyContentRepository, systemContentFor } from '../dist/storage/geography-content.js';

// REAL PG only when explicitly configured. No fallback, SSH, server, model, Docker or WSL.
// All methods/evidence below are SYNTHETIC TEST FIXTURES, not real official records.
const DATABASE = 'policy_harness_verify_content';
function guard(name) { if (name !== DATABASE) throw new Error('Refusing content integration tests: database must be exactly ' + DATABASE); }
const configured = process.env.POLICY_CONTENT_TEST_DATABASE_URL;
let connectionString;
if (configured !== undefined) {
  connectionString = configured.trim();
  if (!connectionString) throw new Error('POLICY_CONTENT_TEST_DATABASE_URL was provided but is empty.');
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Explicit PostgreSQL TEST URL required.');
  guard(decodeURIComponent(url.pathname.slice(1)));
}
const run = randomUUID(), datasets = new Set(), contents = new Set(), losses = [];
let sql, repository, geography, methods, verified = false, previousActive;
const codeIs = code => error => error?.code === code;
const ev = {url:'https://fixture.invalid/registry',title:'SYNTHETIC, not official evidence',sha256:null,as_of:'fixture',locator:null};
const node = (area_id,parent_id,name,level,kind,extra = {}) => ({area_id,parent_id,name,level,kind,is_administrative:true,city_name:null,county_name:null,service_code:null,aliases:[],verification:'candidate',evidence:[ev],gaps:['Synthetic unresolved gap'],...extra});
const source = (source_id,area_id) => ({source_id,area_id,name:'SYNTHETIC unread source',kind:'government_home',url:'https://fixture.invalid/' + source_id,discovered_from:ev.url,check_status:'official_link_observed',http_status:null,title:null,checked_at:null,service_code:null,gaps:['Unread fixture']});
function dataset() {
  const dataset_id = 'content-it-' + run + '-' + randomUUID(); datasets.add(dataset_id);
  return {dataset_id,name:'SYNTHETIC incomplete topology, NOT official registry',as_of:'fixture',fetched_at:'2026-01-02T00:00:00Z',authority:'TEST DATABASE ONLY',source_url:ev.url,
    expected:{province:1,city:21,county:122,township:1609,town:1113,rural_township:4,ethnic_township:7,street:485},status:'partial',summary:{fixture:true},evidence:[ev],gaps:['Intentionally incomplete'],
    nodes:[node('p',null,'广东省',1,'province'),node('gz','p','广州市',2,'city'),node('zq','p','肇庆市',2,'city'),
      node('hj','zq','怀集县',3,'county',{city_name:'肇庆市'}),node('gz-county','gz','合成测试区',3,'district',{city_name:'广州市'}),
      node('wl','hj','汶朗镇',4,'town',{city_name:'肇庆市',county_name:'怀集县'}),
      node('duplicate-wl','gz-county','汶朗镇',4,'town',{city_name:'广州市',county_name:'合成测试区'}),
      node('candidate','hj','合成功能区',4,'functional_area',{is_administrative:false,verification:'service_observed'})],
    sources:[source('leaf','wl'),source('parent','zq'),source('unrelated','gz')],policy_links:[]};
}
const issue = (id,area_ids = []) => ({id,title:'SYNTHETIC pending ' + id,kind:'fixture_review',priority:'P1',status:'pending',area_ids,body:'Method fixture, not current verified fact.',next_steps:['Recheck source'],acceptance:['Retain unknowns'],source_urls:['https://fixture.invalid/method']});
function content(dataset_id) {
  const content_id = 'content-it-' + run + '-' + randomUUID(); contents.add(content_id);
  return {content_id,dataset_id,title:'SYNTHETIC methods only',updated_at:'2026-01-02T00:00:00Z',scope:'Synthetic scope',notice:'Not actual policy or verified finding.',
    principles:[{id:'p1',title:'Verify',body:'Registration is not coverage.',checks:['Read original'],evidence_urls:[ev.url]}],
    workflow:[{id:'w1',title:'Read',body:'Read originals and attachments',checks:['Keep gaps']}],workstreams:[],
    changes:[{id:'change',title:'SYNTHETIC change only',city_name:'肇庆市',county_name:'怀集县',before:['Fixture before'],after:['Fixture after'],announcement_on:null,published_on:null,effective_on:null,source_url:'https://fixture.invalid/change',quote:'Synthetic quote',tls_verified:null,gaps:['Unverified'],area_ids:['hj']}],
    issues:[issue('global'),issue('province',['p']),issue('county',['hj']),issue('town',['wl']),issue('other',['gz'])]};
}
async function setup() { const d = dataset(); await geography.importDataset(d); const c = content(d.dataset_id); await methods.importContent(c); return {d,c}; }
async function stored(dataset_id) { return repository.readGeography(client => systemContentFor(client,dataset_id)); }
const options = () => ({connectionString,max:5,connectionTimeoutMs:10000,idleTimeoutMs:30000,statementTimeoutMs:15000,applicationName:'content-it-' + run});

describe('System content / isolated REAL PostgreSQL', {concurrency:false,skip:connectionString ? false : 'Set POLICY_CONTENT_TEST_DATABASE_URL to policy_harness_verify_content; no shared DB fallback.'}, () => {
  before(async () => {
    sql = new Pool({connectionString,max:2,connectionTimeoutMillis:10000,statement_timeout:15000});
    sql.on('error', error => losses.push(error));
    // Both URL and server-reported name guards MUST run before migrations.
    guard((await sql.query('SELECT current_database() AS name')).rows[0]?.name); verified = true;
    repository = new Repository(options()); geography = new GeographyRepository(repository); methods = new GeographyContentRepository(repository);
    await repository.initialize();
    previousActive = (await sql.query('SELECT dataset_id FROM geo_datasets WHERE active')).rows[0]?.dataset_id;
  });
  after(async () => {
    const failures = [];
    try {
      if (verified && repository && sql) {
        const client = await sql.connect();
        try {
          await client.query('BEGIN'); await client.query('LOCK TABLE geo_datasets IN SHARE ROW EXCLUSIVE MODE');
          // Exact IDs from this run only; content FK must be removed before datasets.
          await client.query('DELETE FROM geo_system_content WHERE content_id=ANY($1::text[])',[[...contents]]);
          await client.query('DELETE FROM geo_datasets WHERE dataset_id=ANY($1::text[])',[[...datasets]]);
          if (previousActive) await client.query('UPDATE geo_datasets SET active=TRUE WHERE dataset_id=$1 AND NOT EXISTS(SELECT 1 FROM geo_datasets WHERE active)',[previousActive]);
          await client.query('COMMIT');
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
        assert.equal((await sql.query('SELECT count(*) FROM geo_system_content WHERE content_id=ANY($1::text[])',[[...contents]])).rows[0].count,'0');
        assert.equal((await sql.query('SELECT count(*) FROM geo_datasets WHERE dataset_id=ANY($1::text[])',[[...datasets]])).rows[0].count,'0');
      }
    } catch (error) { failures.push(error); }
    finally {
      try { if (repository) await repository.close(); } catch (error) { failures.push(error); }
      try { if (sql) await sql.end(); } catch (error) { failures.push(error); }
    }
    failures.push(...losses); if (failures.length) throw new AggregateError(failures,'Content integration cleanup failed');
  });

  it('schema3 is installed and method writes require repository runtime lock', async () => {
    const d = dataset(), c = content(d.dataset_id);
    assert.ok((await sql.query('SELECT version FROM schema_migrations')).rows.some(x => x.version === 3));
    try { await assert.rejects(() => methods.importContent(c),codeIs('runtime_unavailable')); }
    finally { await repository.acquireRuntimeLock(error => losses.push(error)); }
    await geography.importDataset(d); assert.equal((await methods.importContent(c)).reused,false);
    assert.equal((await stored(d.dataset_id)).content_id,c.content_id);
  });

  it('PG readback is exact, replay is idempotent and hash conflicts cannot replace old content', async () => {
    const {d,c} = await setup();
    assert.deepEqual(await stored(d.dataset_id),c);
    const replay = await methods.importContent(c); assert.equal(replay.reused,true); assert.match(replay.datahash,/^[a-f0-9]{64}$/);
    await assert.rejects(() => methods.importContent({...c,title:'Different payload'}),codeIs('idempotency_conflict'));
    assert.deepEqual(await stored(d.dataset_id),c);
  });

  it('one active method version per dataset and no content fallback across datasets', async () => {
    const {d,c} = await setup(), newer = {...content(d.dataset_id),title:'SYNTHETIC new method version'};
    await methods.importContent(newer);
    const rows = (await sql.query('SELECT content_id,active FROM geo_system_content WHERE dataset_id=$1',[d.dataset_id])).rows;
    assert.equal(rows.length,2); assert.deepEqual(rows.filter(x => x.active).map(x => x.content_id),[newer.content_id]);
    assert.equal(rows.find(x => x.content_id === c.content_id).active,false);
    const other = dataset(); await geography.importDataset(other);
    assert.equal(await stored(other.dataset_id),null); assert.equal((await geography.summary(other.dataset_id)).system_content,null);
    assert.equal((await stored(d.dataset_id)).content_id,newer.content_id);
  });

  it('missing dataset, nonexistent area and cross-version-only area references are rejected', async () => {
    const {d,c} = await setup(), other = dataset();
    other.nodes.push(node('other-version-only','hj','合成独有镇',4,'town',{city_name:'肇庆市',county_name:'怀集县'})); await geography.importDataset(other);
    for (const id of ['absent-area','other-version-only']) {
      const bad = content(d.dataset_id); bad.issues[0].area_ids = [id];
      await assert.rejects(() => methods.importContent(bad),codeIs('invalid_input'));
    }
    await assert.rejects(() => methods.importContent(content('absent-' + run)),codeIs('invalid_input'));
    assert.equal((await stored(d.dataset_id)).content_id,c.content_id);
  });

  it('summary and detail read PG methods with ancestor scope and actionable next steps', async () => {
    const {d,c} = await setup(), summary = await geography.summary(d.dataset_id), detail = await geography.detail('wl',d.dataset_id);
    assert.deepEqual(summary.system_content,c); assert.equal(summary.counts.city,2); assert.equal(summary.expected.township,1609);
    assert.deepEqual(detail.system_content.issues.map(x => x.id),['global','province','county','town']);
    assert.deepEqual(detail.system_content.changes.map(x => x.id),['change']);
    assert.ok(detail.next_steps.some(x => x.kind === 'fixture_review')); assert.ok(detail.next_steps.some(x => x.kind === 'source_check'));
    assert.deepEqual(detail.policy_links,[]);
    const candidate = await geography.detail('candidate',d.dataset_id); assert.equal(candidate.next_steps[0].kind,'classification');
  });

  it('research context uses matched area only, retains ambiguity/gaps and safely returns null', async () => {
    const {d} = await setup(), context = await geography.researchContext('广东省/肇庆市/怀集县/汶朗镇');
    assert.equal(context.dataset_id,d.dataset_id); assert.equal(context.area.area_id,'wl');
    assert.deepEqual(context.issues.map(x => x.id),['global','province','county','town']);
    assert.deepEqual(context.sources.map(x => x.url),['https://fixture.invalid/leaf']);
    assert.match(context.notice,/不是本次研究的已核事实/); assert.ok(context.area.gaps.length);
    const ambiguous = await geography.researchContext('汶朗镇'); assert.equal(ambiguous.region_match,'ambiguous'); assert.equal(ambiguous.area,null); assert.equal(ambiguous.candidates.length,2); assert.deepEqual(ambiguous.sources,[]);
    for (const region of [null,'','全国','浙江省']) assert.equal(await geography.researchContext(region),null);
    const empty = dataset(); await geography.importDataset(empty); assert.equal(await geography.researchContext('怀集县'),null);
  });

  it('transaction failure after deactivation rolls back insertion and preserves previous active version', async () => {
    const {d,c} = await setup(), newer = content(d.dataset_id);
    const interrupted = new GeographyContentRepository({writeGeography:fn => repository.writeGeography(client => fn({query:async (sql,args) => {
      if (sql.startsWith('UPDATE geo_system_content SET active=TRUE')) throw new Error('SYNTHETIC transaction interruption');
      return client.query(sql,args);
    }}))});
    await assert.rejects(() => interrupted.importContent(newer),/SYNTHETIC transaction interruption/);
    assert.deepEqual(await stored(d.dataset_id),c);
    assert.equal((await sql.query('SELECT count(*) FROM geo_system_content WHERE content_id=$1',[newer.content_id])).rows[0].count,'0');
  });
});
