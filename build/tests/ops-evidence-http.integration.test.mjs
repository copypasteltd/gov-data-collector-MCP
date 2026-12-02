import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';
import { ResearchService } from '../dist/domain/research-service.js';
import { PolicyService } from '../dist/domain/policy-service.js';
import { researchResult } from '../dist/domain/validation.js';
import { MaintenanceRepository } from '../dist/maintenance/repository.js';
import { MaintenanceService } from '../dist/maintenance/service.js';
import { DEFAULT_MAINTENANCE } from '../dist/maintenance/types.js';
import { createHttpServer } from '../dist/http.js';

// SYNTHETIC data only. No real adapter, model, external HTTP, browser or worker is started.
// Only explicit TEST PostgreSQL is opt-in; an unset variable constructs no Pool and connects zero times.
const database = 'policy_harness_verify_maintenance';
const configured = process.env.POLICY_MAINTENANCE_TEST_DATABASE_URL;
const guard = name => assert.equal(name, database, 'Exact dedicated maintenance TEST database required.');
let connectionString;
if (configured !== undefined) {
  connectionString = configured.trim();
  assert.ok(connectionString, 'Explicit TEST URL must not be empty.');
  const url = new URL(connectionString);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.equal(url.pathname, '/' + database, 'Exact TEST pathname required; no production fallback.');
  assert.ok(![...url.searchParams.keys()].some(k => /^(dbname|database|host|hostaddr|port|service|options)$/i.test(k)), 'Connection overrides forbidden.');
}
const prefix = 'ops-http-' + randomUUID(), owner = prefix + '-owner';
const keys = { owner: prefix + '-synthetic-admin', normal: prefix + '-synthetic-normal', cross: prefix + '-synthetic-cross' };
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const sha = v => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const bytesSha = v => createHash('sha256').update(v).digest('hex');
let repo, store, sql;
const losses = [], allCalls = [], forbidden = [];
const rows = async (q, a = []) => (await sql.query(q, a)).rows;
const accounting = async () => ({ count: (await rows('SELECT count(*)::int n FROM research'))[0].n,
  daily: await rows('SELECT day::text,checks,research FROM maintenance_daily_limits ORDER BY day') });
const route = (f, action) => '/api/admin/maintenance/research/' + f.id + '/' + action;
const reviewRoute = (f, action = '') => '/api/admin/maintenance/reviews/' + f.review + (action ? '/' + action : '');
const body = f => ({ confirm_supplement: true, note: f.reason, expected_result_sha256: f.hash });
const approval = f => ({ confirm_public: true, privacy_checked: true, acknowledge_gaps: true, note: f.reason, expected_result_sha256: f.hash });
function payload(id, url) {
  return researchResult({ research_id: id, origin: 'real', partial: true, summary: 'SYNTHETIC private result',
    scope: 'SYNTHETIC fixture only', as_of: null, review_note: 'SYNTHETIC no source actually read', gaps: ['Unread synthetic attachment'],
    evidence: [{ evidence_id: 'e1', document_id: 'd1', quote: 'SYNTHETIC original quote: spaces  中文。\nKeep verbatim.', locator: 'fixture paragraph 1' }],
    policies: [{ policy_id: 'p1', title: 'SYNTHETIC not a real policy', region: 'SYNTHETIC', topics: ['Fixture'],
      summary: 'SYNTHETIC', conditions: [], exceptions: [], gaps: [], next_step: null, as_of: null, checked_at: null,
      window: { status: 'unknown', start: null, end: null, note: 'Not a real window' }, evidence: ['e1'],
      documents: [{ document_id: 'd1', title: 'SYNTHETIC source', kind: 'html', source_url: url, read_at: null, parent_document_id: null, relation: null }] }],
  }, id);
}
async function files(f) {
  return Object.fromEntries(await Promise.all((await readdir(f.dir)).sort().map(async name => { const path=join(f.dir,name), meta=await stat(path);
    return [name,{bytes:(await readFile(path)).toString('base64'),mtime:meta.mtimeMs,ctime:meta.ctimeMs}]; })));
}
async function snapshot(f) {
  return repo.readGeography(async c => {
    const result = {};
    for (const [table, key, value, order] of [
      ['research', 'research_id', f.id, 'research_id'], ['maintenance_reviews', 'review_id', f.review, 'review_id'],
      ['maintenance_runs', 'run_id', f.run, 'run_id'], ['maintenance_review_revisions', 'review_id', f.review, 'revision'],
      ['events', 'research_id', f.id, 'seq'], ['maintenance_audit_events', 'watch_id', f.watch, 'event_id'],
      ['maintenance_watches', 'watch_id', f.watch, 'watch_id'], ['maintenance_sources', 'watch_id', f.watch, 'source_id'],
      ['maintenance_source_archives', 'source_id', f.source, 'sha256'],
      ['publications', 'research_id', f.id, 'public_id'],
    ]) result[table] = (await c.query('SELECT * FROM ' + table + ' WHERE ' + key + '=$1 ORDER BY ' + order, [value])).rows;
    return result;
  });
}
async function call(f, path, value, key = 'owner') {
  const headers = { Connection: 'close', ...(key ? { Authorization: 'Bearer ' + keys[key] } : {}) };
  if (value !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(f.base + path, { method: value === undefined ? 'GET' : 'POST', headers,
    ...(value === undefined ? {} : { body: JSON.stringify(value) }), redirect: 'error', signal: AbortSignal.timeout(10000) });
  const text = await response.text(); return { status: response.status, text, json: JSON.parse(text) };
}
async function ok(f, path, value) { const r = await call(f, path, value); assert.equal(r.status, 200, r.text); assert.equal(r.json.ok, true); return r.json.data; }
async function fail(f, path, value, status, code, key = 'owner') {
  const r = await call(f, path, value, key); assert.equal(r.status, status, r.text); assert.equal(r.json.ok, false);
  assert.equal(r.json.data, undefined); if (code) assert.equal(r.json.error.code, code); return r;
}
async function unchanged(f, state, disk, ledger, calls = 0) {
  assert.deepEqual(await snapshot(f), state); assert.deepEqual(await files(f), disk); assert.deepEqual(await accounting(), ledger); assert.equal(f.calls.length, calls);
}
async function fixture(t, label) {
  const id = prefix + '-' + label, f = { id, watch: id + '-w', source: id + '-s', run: id + '-r', review: id + '-v', calls: [] };
  f.session = id + '-synthetic-session'; f.thread = null; f.reason = 'SYNTHETIC_PRIVATE_REASON_' + label;
  f.url = 'https://fixture.gov.cn/' + id + '/notice.html';
  f.links = [{ url: 'https://fixture.gov.cn/' + id + '/attachment.pdf', title: 'SYNTHETIC PDF', kind: 'pdf' }];
  f.result = payload(id, f.url); f.hash = sha(f.result);
  f.input = { objective: 'SYNTHETIC private objective', region: 'SYNTHETIC', as_of: null, seed_urls: [f.url], limits: { max_runtime_seconds: 60, max_turns: 3 } };
  f.temp = await mkdtemp(join(tmpdir(), 'ops-evidence-test-')); f.dir = join(f.temp, 'research');
  t.after(async () => {
    try {
      f.server?.beginShutdown(); f.service?.stopAccepting();
      await f.server?.waitForHandlers();
      if (f.server?.listening) await new Promise((resolve, reject) => { f.server.close(e => e ? reject(e) : resolve()); f.server.closeAllConnections?.(); });
      await repo.writeGeography(async c => {
        for (const [table, key, value] of [['maintenance_audit_events','watch_id',f.watch], ['maintenance_review_revisions','review_id',f.review],
          ['maintenance_publication_versions','watch_id',f.watch], ['maintenance_reviews','review_id',f.review], ['maintenance_runs','run_id',f.run],
          ['maintenance_source_archives','source_id',f.source], ['maintenance_source_revisions','source_id',f.source],
          ['maintenance_sources','watch_id',f.watch], ['maintenance_watches','watch_id',f.watch], ['publications','research_id',f.id], ['research','research_id',f.id]])
          await c.query('DELETE FROM ' + table + ' WHERE ' + key + '=$1', [value]);
      });
    } finally { await rm(f.temp, { recursive: true, force: true }); } // Only the exact mkdtemp return value; never a production workdir.
  });
  await mkdir(f.dir); f.original = JSON.stringify(f.result, null, 2); f.report = '# SYNTHETIC private report\n' + f.result.evidence[0].quote;
  await writeFile(join(f.dir, 'policy-result.json'), f.original, { flag: 'wx' }); await writeFile(join(f.dir, 'report.md'), f.report, { flag: 'wx' });
  await repo.writeGeography(async c => {
    await c.query("INSERT INTO research(research_id,user_id,idempotency_key,input_hash,input_json,harness_session_id,status,stage,created_at,updated_at,started_at,finished_at,result_json,workdir,submit_started) VALUES($1,$2,$1,$3,$4::jsonb,$5,'completed','completed',now(),now(),now(),now(),$6::jsonb,$7,TRUE)", [id,owner,sha(f.input),JSON.stringify(f.input),f.session,JSON.stringify(f.result),f.dir]);
    await c.query("INSERT INTO maintenance_watches(watch_id,name,region,objective,seed_urls,enabled,auto_research,interval_hours,freshness_days,last_research_id,source_generation) VALUES($1,'SYNTHETIC','SYNTHETIC',$2,$3::jsonb,FALSE,FALSE,24,7,$4,1)", [f.watch,f.input.objective,JSON.stringify([f.url]),id]);
    const raw = Buffer.from('<title>SYNTHETIC</title><a href="' + f.links[0].url + '">SYNTHETIC PDF</a>');
    await c.query("INSERT INTO maintenance_sources(source_id,watch_id,url,kind,title,enabled,raw_sha256,content_sha256,digest_kind,last_http_status,last_checked_at,observed_links) VALUES($1,$2,$3,'seed','SYNTHETIC',TRUE,$4,$4,'text',200,now(),$5::jsonb)", [f.source,f.watch,f.url,bytesSha(raw),JSON.stringify(f.links)]);
    await c.query("INSERT INTO maintenance_source_archives(source_id,sha256,source_url,final_url,content_type,title,bytes) VALUES($1,$2,$3,$3,'text/html','SYNTHETIC',$4)", [f.source,bytesSha(raw),f.url,raw]);
    await c.query("INSERT INTO maintenance_runs(run_id,watch_id,run_key,owner_user_id,generation,basis_sha256,source_basis_json,watch_snapshot_json,status,research_id) VALUES($1,$2,$1,$3,1,$4,'[]'::jsonb,'{}'::jsonb,'awaiting_review',$5)", [f.run,f.watch,owner,sha([f.url]),id]);
    await c.query("INSERT INTO maintenance_reviews(review_id,run_id,watch_id,research_id,status,result_sha256,result_json) VALUES($1,$2,$3,$4,'pending',$5,$6::jsonb)", [f.review,f.run,f.watch,id,f.hash,JSON.stringify(f.result)]);
  });
  f.fake = { info: () => ({ kind: 'deepseek-harness', state: 'ready', configured: true, supports_reply: true, supports_cancel: true, supports_max_turns: true, version: null, message: 'SYNTHETIC fake only' }),
    supplementEvidence: async input => { f.calls.push(input); allCalls.push(input); assert.equal(input.sessionId, f.session); assert.equal(input.researchId, id); assert.equal(input.workdir, f.dir); assert.equal(f.thread, null); if (f.throwUnknown) throw Error('SYNTHETIC private unknown'); }, close: async () => {} };
  for (const method of ['createSession','submit','observe','reply','cancel']) f.fake[method] = async () => { forbidden.push(method); throw Error('Forbidden automatic fake call: ' + method); };
  const config = { root: f.temp, host: '127.0.0.1', port: 0, publicBaseUrl: null, database: {}, researchDir: f.temp,
    webDir: fileURLToPath(new URL('../web/', import.meta.url)), anonymousPublicRead: true, defaults: f.input.limits, ceilings: f.input.limits, pollIntervalMs: 60000, harness: {},
    apiKeys: Object.entries(keys).map(([key, token]) => ({ user_id: key === 'cross' ? prefix + '-other' : owner, digest: bytesSha(token), admin: key !== 'normal' })), maintenance: { ...DEFAULT_MAINTENANCE, enabled: false, owner_user_id: owner } };
  f.service = new ResearchService(repo, f.fake, config);
  // TS private properties are intentional test-only activation: never start() or schedule a timer.
  f.service.acceptingWrites = true; f.service.stopped = false;
  const maintenance = new MaintenanceService(store, repo, f.service, config.maintenance, async () => { throw Error('No source network allowed'); });
  f.server = createHttpServer({ config, repository: repo, research: f.service, policies: new PolicyService(repo, store), maintenance });
  await new Promise((resolve, reject) => { f.server.once('error', reject); f.server.listen(0, '127.0.0.1', resolve); });
  f.base = 'http://127.0.0.1:' + f.server.address().port; return f;
}
async function replacePartial(f) {
  const result = structuredClone(f.result); result.summary += ' changed'; const hash = sha(result);
  await repo.writeGeography(async c => {
    await c.query('UPDATE research SET result_json=$2::jsonb WHERE research_id=$1', [f.id,JSON.stringify(result)]);
    await c.query('UPDATE maintenance_reviews SET result_json=$2::jsonb,result_sha256=$3 WHERE review_id=$1', [f.review,JSON.stringify(result),hash]);
  }); return hash;
}
async function status(f) { return ok(f, route(f, 'supplement-status')); }
async function history(f) { const h = await ok(f, route(f, 'evidence-history')); assert.equal(h.research_id,f.id); assert.equal(h.review_id,f.review); return h.items; }
const dtoKeys = 'research_id review_id run_id review_status run_status research_status research_stage result_sha256 once_used history_count hint_count hints eligible blockers can_approve can_reject runtime_ready supports_supplement checked_at notice'.split(' ').sort();

describe('ops evidence HTTP / explicit TEST PG / synthetic acceptance is not native completion', { concurrency: false, skip: connectionString ? false : 'Explicit maintenance TEST URL unset; zero connections.' }, () => {
  before(async () => {
    sql = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 10000, statement_timeout: 15000 }); sql.on('error', e => losses.push(e));
    guard((await rows('SELECT current_database() AS name'))[0].name); // Before initialize or any fixture write.
    repo = new Repository({ connectionString, max: 6, connectionTimeoutMs: 10000, idleTimeoutMs: 30000, statementTimeoutMs: 15000, applicationName: prefix });
    await repo.initialize(); await repo.acquireRuntimeLock(e => losses.push(e)); store = new MaintenanceRepository(repo);
    assert.equal((await rows("SELECT count(*)::int n FROM research WHERE status IN ('queued','starting','running','needs_input','cancel_pending','interrupted')"))[0].n, 0, 'Dedicated TEST DB must already be idle.');
    assert.equal((await rows('SELECT count(*)::int n FROM maintenance_watches WHERE enabled'))[0].n, 0, 'Never disable or claim existing watches.');
  });
  after(async () => { try { await repo?.close(); } finally { await sql?.end(); } assert.deepEqual(losses, []); assert.deepEqual(forbidden, []); assert.equal(allCalls.length, 5); });

  it('repeated preflight is the complete read-only digest-bound DTO and review uses it', async t => {
    const f = await fixture(t, 'read'), state = await snapshot(f), disk = await files(f), ledger = await accounting();
    for (let i = 0; i < 2; i++) { const s = await status(f); assert.deepEqual(Object.keys(s).sort(),dtoKeys);
      assert.equal(s.eligible,true); assert.equal(s.once_used,false); assert.equal(s.history_count,0); assert.equal(s.hint_count,1); assert.deepEqual(s.blockers,[]);
      assert.equal(s.result_sha256,f.hash); assert.equal(s.review_id,f.review); assert.equal(s.run_id,f.run); assert.equal(s.research_status,'completed');
      assert.equal(s.can_approve,true); assert.equal(s.can_reject,true); assert.equal(s.runtime_ready,true); assert.equal(s.supports_supplement,true);
      assert.deepEqual(s.hints,[{ parent_url:f.url,attachments:f.links }]); assert.ok(Number.isFinite(Date.parse(s.checked_at)));
      const review = await ok(f,reviewRoute(f)); assert.deepEqual(Object.keys(review.operation_status).sort(),dtoKeys);
      const { checked_at: _first, ...first } = s, { checked_at: _review, ...operation } = review.operation_status; assert.deepEqual(operation,first); }
    assert.deepEqual(await history(f),[]); await unchanged(f,state,disk,ledger);
  });
  it('status and history are owner-admin only even with anonymous public catalog', async t => {
    const f = await fixture(t,'auth'), state = await snapshot(f), disk = await files(f), ledger = await accounting();
    for (const action of ['supplement-status','evidence-history']) {
      for (const [key,code] of [[null,401],['normal',403],['cross',action==='evidence-history'?404:403]]) await fail(f,route(f,action),undefined,code,undefined,key);
      await fail(f,route({id:prefix+'-missing'},action),undefined,404);
      const r = await ok(f,route(f,action)); const text = JSON.stringify(r);
      for (const privateValue of [f.dir,f.session,keys.owner,'workdir','harness_session_id','native_id']) assert.equal(text.includes(privateValue),false);
    }
    await fail(f,reviewRoute(f),undefined,403,undefined,'cross');
    const ownList=await call(f,'/api/admin/maintenance/reviews?status=pending');assert.ok(ownList.json.data.items.some(v=>v.review_id===f.review));
    const crossList=await call(f,'/api/admin/maintenance/reviews?status=pending',undefined,'cross');assert.equal(crossList.status,200);assert.deepEqual(crossList.json.data.items,[]);assert.equal(crossList.text.includes(f.reason),false);
    const catalog = await call(f,'/api/catalog',undefined,null); assert.equal(catalog.status,200); assert.equal(catalog.text.includes(f.reason),false);
    await unchanged(f,state,disk,ledger);
  });
  it('stale supplement CAS and malformed confirmations leave every snapshot and file intact', async t => {
    const f = await fixture(t,'cas'); await status(f); await replacePartial(f);
    const state = await snapshot(f), disk = await files(f), ledger = await accounting();
    await fail(f,route(f,'supplement-evidence'),body(f),409,'idempotency_conflict');
    for (const bad of [{...body(f),expected_result_sha256:'bad'},{...body(f),expected_result_sha256:undefined}, ...[undefined,false,'true',1].map(confirm_supplement=>({...body(f),confirm_supplement})), {...body(f),note:''}, {...body(f),note:undefined}])
      await fail(f,route(f,'supplement-evidence'),bad,400,'invalid_input');
    assert.equal((await status(f)).once_used,false); assert.deepEqual(await history(f),[]); await unchanged(f,state,disk,ledger);
  });
  it('two concurrent submissions accept once on the original session and preserve verbatim files/history', async t => {
    const f = await fixture(t,'race'), ledger = await accounting();
    const results = await Promise.all([call(f,route(f,'supplement-evidence'),body(f)),call(f,route(f,'supplement-evidence'),body(f))]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]); assert.equal(f.calls.length,1);
    assert.equal(await readFile(join(f.dir,'policy-result.before-supplement.json'),'utf8'),f.original);
    assert.equal(await readFile(join(f.dir,'report.before-supplement.md'),'utf8'),f.report);
    assert.deepEqual((await readdir(f.dir)).sort(),['observed-source-links.json','policy-result.before-supplement.json','report.before-supplement.md']);
    const links = JSON.parse(await readFile(join(f.dir,'observed-source-links.json'),'utf8')); assert.deepEqual(links.sources,[{parent_url:f.url,attachments:f.links}]);
    const h = await history(f); assert.equal(h.length,1); assert.equal(h[0].revision,1); assert.equal(h[0].result_sha256,f.hash); assert.equal(sha(h[0].result_json),f.hash);
    assert.deepEqual(h[0].result_json,f.result); assert.deepEqual(await accounting(),ledger); assert.equal((await status(f)).research_status,'running');
    await fail(f,reviewRoute(f,'approve'),approval(f),409,'invalid_state'); assert.equal(f.calls.length,1);
    const catalog=await call(f,'/api/catalog',undefined,null); assert.equal(catalog.status,200); assert.equal(catalog.text.includes(f.reason),false);
  });
  it('unknown fake acknowledgement retains once/history and rejects retry and rejection', async t => {
    const f = await fixture(t,'unknown'); f.throwUnknown = true; const ledger = await accounting();
    const r = await call(f,route(f,'supplement-evidence'),body(f)); assert.equal(r.status,500); assert.equal(r.text.includes('SYNTHETIC private unknown'),false);
    const s = await status(f); assert.equal(s.research_status,'interrupted'); assert.equal(s.research_stage,'evidence_supplement_unknown');
    assert.equal(s.once_used,true); assert.equal(s.eligible,false); assert.equal(s.can_approve,false); assert.equal(s.can_reject,false); assert.equal((await history(f)).length,1);
    const state = await snapshot(f), disk = await files(f); await fail(f,route(f,'supplement-evidence'),body(f),409);
    await fail(f,reviewRoute(f,'reject'),{note:f.reason,expected_result_sha256:f.hash},409,'invalid_state'); await unchanged(f,state,disk,ledger,1);
  });
  it('confirmed-terminal simulation allows only explicit rejection, preserving original revision', async t => {
    const f = await fixture(t,'terminal'), ledger = await accounting(); await ok(f,route(f,'supplement-evidence'),body(f));
    await repo.updateResearch(f.id,{status:'failed',stage:'runtime_failed',finished_at:new Date().toISOString()},['running']);
    const h = await history(f), s = await status(f); assert.equal(s.once_used,true); assert.equal(s.can_reject,true); assert.equal(s.can_approve,false);
    await ok(f,reviewRoute(f,'reject'),{note:f.reason,expected_result_sha256:f.hash});
    const state = await snapshot(f); assert.equal(state.maintenance_reviews[0].status,'rejected'); assert.equal(state.maintenance_runs[0].status,'dismissed');
    assert.deepEqual(await history(f),h); assert.equal(f.calls.length,1); assert.deepEqual(await accounting(),ledger);
  });
  it('corrupt historical JSON fails closed without disclosing a partial history body', async t => {
    const f = await fixture(t,'corrupt'); await ok(f,route(f,'supplement-evidence'),body(f)); const h = await history(f);
    const corrupt = {...h[0].result_json,summary:'CORRUPT_PRIVATE_TEXT_DO_NOT_DISCLOSE'};
    try {
      await repo.writeGeography(c=>c.query('UPDATE maintenance_review_revisions SET result_json=$2::jsonb WHERE review_id=$1 AND revision=1',[f.review,JSON.stringify(corrupt)]));
      const state = await snapshot(f), disk = await files(f), ledger = await accounting();
      const r = await fail(f,route(f,'evidence-history'),undefined,409,'invalid_state'); assert.equal(r.text.includes(corrupt.summary),false);
      assert.equal(r.text.includes('items'),false); await unchanged(f,state,disk,ledger,1);
    } finally { await repo.writeGeography(c=>c.query('UPDATE maintenance_review_revisions SET result_json=$2::jsonb WHERE review_id=$1 AND revision=1',[f.review,JSON.stringify(h[0].result_json)])); }
  });
  it('runtime/capability gates are read-only and published synthetic state keeps private history readable', async t => {
    const f = await fixture(t,'gates'), state = await snapshot(f), disk = await files(f), ledger = await accounting();
    f.service.stopAccepting(); let s = await status(f); assert.equal(s.eligible,false); assert.ok(s.blockers.includes('runtime_unavailable')); await unchanged(f,state,disk,ledger);
    f.service.closing=false; f.service.acceptingWrites=true; f.service.stopped=false; const supplement=f.fake.supplementEvidence; delete f.fake.supplementEvidence;
    s=await status(f); assert.equal(s.eligible,false); assert.equal(s.supports_supplement,false); assert.ok(s.blockers.includes('supplement_not_supported')); await unchanged(f,state,disk,ledger);
    f.fake.supplementEvidence=supplement; await ok(f,route(f,'supplement-evidence'),body(f));
    await repo.updateResearch(f.id,{status:'completed',stage:'completed',finished_at:new Date().toISOString()},['running']);
    s=await status(f); assert.equal(s.once_used,true); assert.equal(s.eligible,false); assert.ok(s.blockers.includes('supplement_used')); const h=await history(f);
    // State-only fixture, NOT a real publication or claimed native completion.
    await repo.writeGeography(c=>c.query("UPDATE maintenance_runs SET status='published' WHERE run_id=$1",[f.run]));
    s=await status(f); assert.equal(s.eligible,false); assert.ok(s.blockers.includes('run_not_awaiting_review')); assert.deepEqual(await history(f),h); assert.equal(f.calls.length,1); assert.deepEqual(await accounting(),ledger);
  });
  it('stale approve and reject hashes cannot decide a newly replaced legal partial snapshot', async t => {
    const f = await fixture(t,'decision'); await status(f); const fresh=await replacePartial(f), state=await snapshot(f), disk=await files(f), ledger=await accounting();
    await fail(f,reviewRoute(f,'approve'),{...approval(f),expected_result_sha256:undefined},400,'invalid_input');
    await fail(f,reviewRoute(f,'reject'),{note:f.reason},400,'invalid_input');
    await fail(f,reviewRoute(f,'approve'),approval(f),409,'idempotency_conflict');
    await fail(f,reviewRoute(f,'reject'),{note:f.reason,expected_result_sha256:f.hash},409,'idempotency_conflict'); await unchanged(f,state,disk,ledger);
    await ok(f,reviewRoute(f,'reject'),{note:f.reason,expected_result_sha256:fresh});
    const final=await snapshot(f); assert.equal(final.maintenance_reviews[0].status,'rejected'); assert.equal(final.maintenance_runs[0].status,'dismissed'); assert.equal(final.publications.length,0);
    assert.equal(f.calls.length,0); assert.deepEqual(await files(f),disk); assert.deepEqual(await accounting(),ledger);
  });
});
