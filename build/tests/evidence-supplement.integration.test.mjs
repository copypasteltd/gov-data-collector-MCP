import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';
import { MaintenanceRepository } from '../dist/maintenance/repository.js';
import { beginEvidenceSupplement, finishEvidenceSupplement, evidenceReviewHistory } from '../dist/domain/evidence-supplement.js';
import { researchResult } from '../dist/domain/validation.js';

// Actual PostgreSQL transactions against the exact opt-in TEST database only.
// Every source, result, quote and native-looking event below is SYNTHETIC TEST DATA.
// No adapter, browser, model, fetch, SSH, secret, Git, Docker or WSL is used.
// These cases verify persisted guards/transactions, not an actual native execution.
const DATABASE = 'policy_harness_verify_maintenance';
const configured = process.env.POLICY_MAINTENANCE_TEST_DATABASE_URL;
const guard = name => assert.equal(name, DATABASE, 'Dedicated maintenance TEST database required.');
let connectionString;
if (configured !== undefined) {
  connectionString = configured.trim();
  if (!connectionString) throw Error('Explicit maintenance TEST URL must not be empty.');
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw Error('Explicit PostgreSQL TEST URL required.');
  guard(decodeURIComponent(url.pathname.slice(1)));
  if ([...url.searchParams.keys()].some(k => ['dbname', 'database', 'host', 'hostaddr', 'port', 'service', 'options'].includes(k.toLowerCase()))) {
    throw Error('Connection override parameters are forbidden in the maintenance TEST URL.');
  }
}
const prefix = 'supplement-it-' + randomUUID();
const owner = { user_id: prefix + '-owner', admin: true };
const other = { user_id: prefix + '-other', admin: true };
const watchIds = new Set(), sourceIds = new Set(), researchIds = new Set(), reviewIds = new Set(), runIds = new Set();
const losses = [];
let repo, store, sql, verified = false;
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const bytesHash = value => createHash('sha256').update(value).digest('hex');
const one = async (text, args = []) => (await sql.query(text, args)).rows[0];
const rows = async (text, args = []) => (await sql.query(text, args)).rows;
const errorIs = (code, status) => error => error?.code === code && (status === undefined || error?.status === status);
const options = () => ({ connectionString, max: 6, connectionTimeoutMs: 10000, idleTimeoutMs: 30000,
  statementTimeoutMs: 15000, applicationName: prefix });
const approval = { confirm_public: true, privacy_checked: true, acknowledge_gaps: true, note: 'SYNTHETIC test only' };
async function reopen() {
  repo = new Repository(options());
  await repo.initialize();
  await repo.acquireRuntimeLock(error => losses.push(error));
  store = new MaintenanceRepository(repo);
}
async function accounting() {
  return {
    research: (await one('SELECT count(*)::int AS n FROM research')).n,
    // Preserve the entire shared daily ledger, including row presence; never reset or insert it.
    daily: await rows('SELECT day::text,checks,research FROM maintenance_daily_limits ORDER BY day'),
  };
}
async function state(f) {
  return repo.readGeography(async c => {
    const query = async (text, args) => (await c.query(text, args)).rows;
    return {
      research: await query('SELECT * FROM research WHERE research_id=$1', [f.id]),
      review: await query('SELECT * FROM maintenance_reviews WHERE review_id=$1', [f.review]),
      run: await query('SELECT * FROM maintenance_runs WHERE run_id=$1', [f.run]),
      revisions: await query('SELECT * FROM maintenance_review_revisions WHERE review_id=$1 ORDER BY revision', [f.review]),
      events: await query('SELECT * FROM events WHERE research_id=$1 ORDER BY seq', [f.id]),
      audit: await query('SELECT * FROM maintenance_audit_events WHERE watch_id=$1 ORDER BY event_id', [f.watch]),
      publications: await query('SELECT * FROM publications WHERE research_id=$1', [f.id]),
    };
  });
}
function payload(id, source, { quote = 'SYNTHETIC original quote: preserve punctuation, spaces  and 中文。', partial = true } = {}) {
  return researchResult({ research_id: id, origin: 'real', partial,
    summary: 'SYNTHETIC private test result; not a real policy', scope: 'SYNTHETIC fixture only', as_of: null,
    review_note: 'SYNTHETIC TEST DATA; no real evidence was read', gaps: partial ? ['SYNTHETIC unread attachment gap'] : [],
    evidence: [{ evidence_id: 'evidence-original', document_id: 'document-original', quote, locator: 'SYNTHETIC paragraph 1' }],
    policies: [{ policy_id: 'policy-fixture', title: 'SYNTHETIC policy fixture', region: 'SYNTHETIC', topics: ['Fixture'],
      summary: 'SYNTHETIC summary', conditions: [], exceptions: [], gaps: [],
      window: { status: 'unknown', start: null, end: null, note: 'Not a real application window' }, next_step: null,
      documents: [{ document_id: 'document-original', title: 'SYNTHETIC source', kind: 'html', source_url: source,
        read_at: '2000-01-01T00:00:00Z', parent_document_id: null, relation: null }],
      evidence: ['evidence-original'], as_of: null, checked_at: '2000-01-01T00:00:00Z' }],
  }, id);
}
async function fixture(t, label, extra = {}) {
  const key = prefix + '-' + label + '-' + randomUUID();
  const f = { id: key + '-research', watch: key + '-watch', source: key + '-source', run: key + '-run', review: key + '-review' };
  f.url = 'https://fixture.gov.cn/' + key + '/notice.html';
  f.links = [
    { url: 'https://fixture.gov.cn/' + key + '/attachment.pdf', title: 'SYNTHETIC attachment', kind: 'pdf' },
    { url: 'https://fixture.gov.cn/' + key + '/materials.zip', title: 'SYNTHETIC materials', kind: 'zip' },
  ];
  f.raw = Buffer.from('<!doctype html><title>SYNTHETIC TEST ONLY</title>' + f.links.map(link => '<a href="' + link.url + '">' + link.title + '</a>').join(''));
  f.result = payload(f.id, f.url, extra);
  f.hash = digest(f.result);
  const input = { objective: 'SYNTHETIC PRIVATE test objective', region: 'SYNTHETIC', as_of: null,
    seed_urls: [f.url], limits: { max_runtime_seconds: 60, max_turns: 3 } };
  for (const [set, value] of [[watchIds, f.watch], [sourceIds, f.source], [researchIds, f.id], [reviewIds, f.review], [runIds, f.run]]) set.add(value);
  await repo.writeGeography(async c => {
    await c.query("INSERT INTO research(research_id,user_id,idempotency_key,input_hash,input_json,harness_session_id,status,stage,created_at,updated_at,started_at,finished_at,result_json,workdir,submit_started,event_seq) VALUES($1,$2,$3,$4,$5::jsonb,$6,'completed','completed',now(),now(),now(),now(),$7::jsonb,$8,TRUE,2)",
      [f.id, owner.user_id, key, digest(input), JSON.stringify(input), key + '-synthetic-session', JSON.stringify(f.result), '/not-created/' + key]);
    await c.query("INSERT INTO maintenance_watches(watch_id,name,region,objective,seed_urls,enabled,auto_research,interval_hours,freshness_days,last_research_id,source_generation) VALUES($1,$2,'SYNTHETIC',$3,$4::jsonb,FALSE,FALSE,24,7,$5,1)",
      [f.watch, 'SYNTHETIC ' + label, input.objective, JSON.stringify([f.url]), f.id]);
    await c.query("INSERT INTO maintenance_sources(source_id,watch_id,url,kind,title,enabled,raw_sha256,content_sha256,digest_kind,last_http_status,last_checked_at,observed_links) VALUES($1,$2,$3,'seed','SYNTHETIC fixture',TRUE,$4,$4,'text',200,now(),$5::jsonb)",
      [f.source, f.watch, f.url, bytesHash(f.raw), JSON.stringify(extra.hints === false ? [] : f.links)]);
    await c.query("INSERT INTO maintenance_source_archives(source_id,sha256,source_url,final_url,content_type,title,bytes) VALUES($1,$2,$3,$3,'text/html','SYNTHETIC fixture raw HTML',$4)",
      [f.source, bytesHash(f.raw), f.url, f.raw]);
    await c.query("INSERT INTO maintenance_runs(run_id,watch_id,run_key,owner_user_id,generation,basis_sha256,source_basis_json,watch_snapshot_json,status,research_id) VALUES($1,$2,$3,$4,1,$5,$6::jsonb,$7::jsonb,'awaiting_review',$8)",
      [f.run, f.watch, key, owner.user_id, digest([f.url]), JSON.stringify([{ source_id: f.source, url: f.url, content_sha256: bytesHash(f.raw) }]), JSON.stringify({ watch_id: f.watch, name: label, region: 'SYNTHETIC' }), f.id]);
    await c.query("INSERT INTO maintenance_reviews(review_id,run_id,watch_id,research_id,status,result_sha256,result_json) VALUES($1,$2,$3,$4,'pending',$5,$6::jsonb)",
      [f.review, f.run, f.watch, f.id, f.hash, JSON.stringify(f.result)]);
    // Prior research completion is deliberately present; it must never authorize this supplement.
    await c.query("INSERT INTO events(research_id,seq,time,kind,message) VALUES($1,1,now(),'turn/end','turn ended: completed'),($1,2,now(),'wait_completed','wait completed; last turn=completed')", [f.id]);
  });
  t.after(async () => {
    // Failed assertions must not leave a singleton active slot blocking later fixtures.
    await repo.writeGeography(c => c.query("UPDATE research SET status='failed',stage='synthetic_test_settled',finished_at=now() WHERE research_id=$1 AND status IN ('queued','starting','running','needs_input','cancel_pending','interrupted')", [f.id]));
  });
  return f;
}
async function running(f) {
  const record = await repo.updateResearch(f.id, { status: 'running', stage: 'evidence_supplement_submitting' }, ['starting']);
  assert.equal(record?.status, 'running');
  return record;
}
async function completionEvents(f) {
  await repo.addEvent(f.id, 'turn/end', 'turn ended: completed');
  await repo.addEvent(f.id, 'wait_completed', 'wait completed; last turn=completed');
}
function supplemented(f) {
  const value = structuredClone(f.result);
  value.summary = 'SYNTHETIC supplemented private result';
  value.evidence.push({ evidence_id: 'evidence-new', document_id: 'document-original',
    quote: 'SYNTHETIC new quote: line one\nline two  保留原文。', locator: 'SYNTHETIC paragraph 2' });
  value.policies[0].evidence = ['evidence-original', 'evidence-new'];
  return researchResult(value, f.id);
}
async function rollbackAfterCallback(operation) {
  const original = repo.writeGeography;
  const injected = new Error('SYNTHETIC failure after callback, before COMMIT');
  repo.writeGeography = function (callback) {
    return original.call(this, async client => { await callback(client); throw injected; });
  };
  try { await assert.rejects(operation, error => error === injected); }
  finally { repo.writeGeography = original; }
}

describe('evidence supplement / actual isolated PostgreSQL transactions / synthetic source-valid fixtures', {
  concurrency: false,
  skip: connectionString ? false : 'Set POLICY_MAINTENANCE_TEST_DATABASE_URL to the exact dedicated TEST DB; no fallback.',
}, () => {
  before(async () => {
    sql = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 10000, statement_timeout: 15000 });
    sql.on('error', error => losses.push(error));
    // Server identity must pass BEFORE repository initialize, schema 8 or any fixture write.
    guard((await one('SELECT current_database() AS name')).name);
    verified = true;
    await reopen();
    assert.equal((await one("SELECT count(*)::int AS n FROM research WHERE status IN ('queued','starting','running','needs_input','cancel_pending','interrupted')")).n, 0,
      'Use a quiescent dedicated TEST DB; never alter existing active research.');
    assert.equal((await one('SELECT count(*)::int AS n FROM maintenance_watches WHERE enabled')).n, 0,
      'Use a quiescent dedicated TEST DB; never claim existing sources.');
  });
  after(async () => {
    const errors = [];
    try {
      if (verified && repo) await repo.writeGeography(async c => {
        const watches = [...watchIds], sources = [...sourceIds], research = [...researchIds], reviews = [...reviewIds], runs = [...runIds];
        // Exact owned IDs, reverse FK order. No shared table truncation or daily-ledger change.
        await c.query('DELETE FROM maintenance_audit_events WHERE watch_id=ANY($1::text[])', [watches]);
        await c.query('DELETE FROM maintenance_review_revisions WHERE review_id=ANY($1::text[])', [reviews]);
        await c.query('DELETE FROM maintenance_publication_versions WHERE watch_id=ANY($1::text[])', [watches]);
        await c.query('DELETE FROM maintenance_reviews WHERE review_id=ANY($1::text[])', [reviews]);
        await c.query('DELETE FROM maintenance_runs WHERE run_id=ANY($1::text[])', [runs]);
        await c.query('DELETE FROM maintenance_source_archives WHERE source_id=ANY($1::text[])', [sources]);
        await c.query('DELETE FROM maintenance_source_revisions WHERE source_id=ANY($1::text[])', [sources]);
        await c.query('UPDATE maintenance_sources SET parent_source_id=NULL WHERE source_id=ANY($1::text[])', [sources]);
        await c.query('DELETE FROM maintenance_sources WHERE source_id=ANY($1::text[])', [sources]);
        await c.query('UPDATE maintenance_watches SET current_public_id=NULL,last_research_id=NULL WHERE watch_id=ANY($1::text[])', [watches]);
        await c.query('DELETE FROM maintenance_watches WHERE watch_id=ANY($1::text[])', [watches]);
        await c.query('DELETE FROM publications WHERE research_id=ANY($1::text[])', [research]);
        await c.query('DELETE FROM research WHERE research_id=ANY($1::text[])', [research]);
      });
      if (verified && sql) {
        assert.equal((await one('SELECT count(*)::int AS n FROM research WHERE research_id=ANY($1::text[])', [[...researchIds]])).n, 0);
        assert.equal((await one('SELECT count(*)::int AS n FROM maintenance_watches WHERE watch_id=ANY($1::text[])', [[...watchIds]])).n, 0);
      }
    } catch (error) { errors.push(error); }
    finally {
      try { await repo?.close(); } catch (error) { errors.push(error); }
      try { await sql?.end(); } catch (error) { errors.push(error); }
    }
    if (errors.length || losses.length) throw new AggregateError([...errors, ...losses], 'Supplement test cleanup/runtime failure');
  });

  it('rejects non-admin, cross-owner, non-completed, non-partial and published records without consuming the opportunity', async t => {
    const f = await fixture(t, 'eligibility');
    const initial = await state(f), counts = await accounting();
    await assert.rejects(() => beginEvidenceSupplement(repo, { ...owner, admin: false }, f.id, 'SYNTHETIC note'), errorIs('not_found', 403));
    await assert.rejects(() => beginEvidenceSupplement(repo, other, f.id, 'SYNTHETIC note'), errorIs('not_found', 403));
    for (const status of ['failed', 'cancelled', 'running']) {
      await repo.writeGeography(c => c.query('UPDATE research SET status=$2 WHERE research_id=$1', [f.id, status]));
      await assert.rejects(() => beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC note'), errorIs('invalid_state'));
    }
    await repo.writeGeography(c => c.query("UPDATE research SET status='completed',result_json=$2::jsonb WHERE research_id=$1", [f.id, JSON.stringify({ ...f.result, partial: false })]));
    await assert.rejects(() => beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC note'), errorIs('invalid_state'));
    await repo.writeGeography(async c => {
      await c.query('UPDATE research SET result_json=$2::jsonb WHERE research_id=$1', [f.id, JSON.stringify(f.result)]);
      await c.query("INSERT INTO publications(public_id,research_id,user_id,title,published_at,updated_at,origin,policies_json,evidence_json,review_note) VALUES($1,$2,$3,'SYNTHETIC test publication',now(),now(),'demo','[]','[]','SYNTHETIC fixture, never exposed by a server')", [prefix + '-publication', f.id, owner.user_id]);
    });
    await assert.rejects(() => beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC note'), errorIs('invalid_state'));
    await repo.writeGeography(c => c.query('DELETE FROM publications WHERE research_id=$1', [f.id]));
    const result = await state(f);
    assert.equal(result.research[0].evidence_supplement_started, false);
    assert.equal(result.research[0].event_seq, initial.research[0].event_seq);
    assert.deepEqual(result.review, initial.review);
    assert.deepEqual(result.revisions, []);
    assert.deepEqual(result.audit, []);
    assert.deepEqual(await accounting(), counts);
  });

  it('requires observed attachment links and refuses every other queued or active research without setting the flag', async t => {
    const missing = await fixture(t, 'missing-observed-links', { hints: false });
    const before = await state(missing), counts = await accounting();
    await assert.rejects(() => beginEvidenceSupplement(repo, owner, missing.id, 'SYNTHETIC note'), errorIs('not_ready'));
    assert.deepEqual(await state(missing), before);
    await repo.writeGeography(c => c.query('UPDATE maintenance_sources SET observed_links=$2::jsonb WHERE source_id=$1', [missing.source, JSON.stringify(missing.links)]));
    const accepted = await beginEvidenceSupplement(repo, owner, missing.id, 'SYNTHETIC note after observed links');
    assert.deepEqual(accepted.hints, [{ parent_url: missing.url, attachments: missing.links }]);
    await repo.updateResearch(missing.id, { status: 'failed', stage: 'synthetic_test_settled' }, ['starting']);
    const target = await fixture(t, 'blocked-target'), blocker = await fixture(t, 'other-active');
    for (const status of ['queued', 'starting', 'running', 'needs_input', 'cancel_pending', 'interrupted']) {
      await repo.writeGeography(c => c.query('UPDATE research SET status=$2 WHERE research_id=$1', [blocker.id, status]));
      const unchanged = await state(target);
      await assert.rejects(() => beginEvidenceSupplement(repo, owner, target.id, 'SYNTHETIC note'), errorIs('not_ready'));
      assert.deepEqual(await state(target), unchanged);
    }
    await repo.updateResearch(blocker.id, { status: 'failed', stage: 'synthetic_test_settled' }, ['interrupted']);
    assert.deepEqual((await accounting()).daily, counts.daily);
  });

  it('concurrent begin commits one immutable revision and flag, and refuses reuse after repository close/reopen', async t => {
    const f = await fixture(t, 'concurrent');
    const old = await state(f), counts = await accounting();
    const outcomes = await Promise.allSettled([
      beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC first request'),
      beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC competing request'),
    ]);
    assert.equal(outcomes.filter(value => value.status === 'fulfilled').length, 1);
    assert.equal(outcomes.filter(value => value.status === 'rejected' && value.reason?.code === 'invalid_state').length, 1);
    const accepted = await state(f);
    assert.equal(accepted.research[0].status, 'starting');
    assert.equal(accepted.research[0].stage, 'evidence_supplement_preparing');
    assert.equal(accepted.research[0].evidence_supplement_started, true);
    assert.deepEqual(accepted.research[0].result_json, old.research[0].result_json);
    assert.deepEqual(accepted.review, old.review);
    assert.equal(accepted.revisions.length, 1);
    assert.equal(accepted.revisions[0].revision, 1);
    assert.equal(accepted.revisions[0].result_sha256, f.hash);
    assert.deepEqual(accepted.revisions[0].result_json, f.result);
    assert.equal(accepted.events.filter(event => event.kind === 'evidence_supplement_started').length, 1);
    assert.equal(accepted.audit.filter(event => event.action === 'evidence_supplement_started').length, 1);
    assert.deepEqual(await accounting(), counts);
    // Return to a fully eligible completed record so the persisted once flag, not status, rejects reuse.
    await repo.updateResearch(f.id, { status: 'completed', stage: 'completed' }, ['starting']);
    await repo.close();
    await reopen();
    assert.equal((await repo.getInternal(f.id)).evidence_supplement_started, true);
    await assert.rejects(() => beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC retry after restart'), errorIs('invalid_state'));
    const restarted = await state(f);
    assert.equal(restarted.revisions.length, 1);
    assert.deepEqual(restarted.revisions, accepted.revisions);
    assert.deepEqual(await accounting(), counts);
  });

  it('finish requires fresh completion plus wait after this start, and running review decisions are refused', async t => {
    const f = await fixture(t, 'fresh-completion-guard');
    const result = supplemented(f), counts = await accounting();
    assert.equal(await finishEvidenceSupplement(repo, await repo.getInternal(f.id), result, null), false);
    await beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC fresh-completion test');
    const record = await running(f), before = await state(f);
    await assert.rejects(() => finishEvidenceSupplement(repo, record, result, null), errorIs('invalid_state'));
    assert.deepEqual(await state(f), before); // The old completed/wait pair cannot finish this round.
    await assert.rejects(() => store.approveReview(f.review, approval, owner), errorIs('invalid_state'));
    await assert.rejects(() => store.rejectReview(f.review, 'SYNTHETIC reject while running', owner), errorIs('invalid_state'));
    assert.deepEqual(await state(f), before);
    await repo.addEvent(f.id, 'turn/end', 'turn ended: completed');
    const noWait = await state(f);
    await assert.rejects(() => finishEvidenceSupplement(repo, record, result, null), errorIs('invalid_state'));
    assert.deepEqual(await state(f), noWait);
    await repo.addEvent(f.id, 'wait_completed', 'wait completed; last turn=completed');
    await repo.addEvent(f.id, 'turn/end', 'turn ended: failed');
    const laterFailed = await state(f);
    await assert.rejects(() => finishEvidenceSupplement(repo, record, result, null), errorIs('invalid_state'));
    assert.deepEqual(await state(f), laterFailed);
    assert.deepEqual(await accounting(), counts);
  });

  it('finish atomically saves a normalized new quote and review digest while preserving the exact private old revision and ledger', async t => {
    const f = await fixture(t, 'successful-finish'), counts = await accounting();
    await beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC save private original revision');
    const originalRevision = (await one('SELECT row_to_json(v)::text AS bytes FROM maintenance_review_revisions v WHERE review_id=$1 AND revision=1', [f.review])).bytes;
    const record = await running(f), result = supplemented(f);
    assert.equal(typeof result.policies[0].evidence[1], 'object', 'Result is normalized through the actual parser before finish.');
    assert.equal(result.evidence[0].quote, f.result.evidence[0].quote);
    await completionEvents(f);
    assert.equal(await finishEvidenceSupplement(repo, record, result, '/not-created/SYNTHETIC-policy-result.json'), true);
    const saved = await state(f);
    assert.equal(saved.research[0].status, 'completed');
    assert.equal(saved.research[0].evidence_supplement_started, true);
    assert.equal(saved.review[0].status, 'pending');
    assert.equal(saved.run[0].status, 'awaiting_review');
    assert.deepEqual(saved.research[0].result_json, result);
    assert.deepEqual(saved.review[0].result_json, result);
    assert.equal(saved.review[0].result_sha256, digest(result));
    assert.notEqual(saved.review[0].result_sha256, f.hash);
    assert.equal((await one('SELECT row_to_json(v)::text AS bytes FROM maintenance_review_revisions v WHERE review_id=$1 AND revision=1', [f.review])).bytes, originalRevision);
    assert.equal(saved.revisions.length, 1);
    assert.equal(saved.publications.length, 0);
    assert.equal(saved.events.filter(event => event.kind === 'evidence_supplement_completed').length, 1);
    assert.deepEqual(saved.audit.map(event => event.action).sort(), ['evidence_supplement_completed', 'evidence_supplement_started']);
    const audit = saved.audit.find(event => event.action === 'evidence_supplement_completed');
    assert.equal(audit.detail_json.previous_sha256, f.hash);
    assert.equal(audit.detail_json.result_sha256, digest(result));
    const history = await evidenceReviewHistory(repo, owner, f.id);
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0].result_json.evidence[0].quote, f.result.evidence[0].quote);
    assert.equal(history.items[0].result_sha256, f.hash);
    await assert.rejects(() => evidenceReviewHistory(repo, other, f.id), errorIs('not_found', 404));
    await assert.rejects(() => evidenceReviewHistory(repo, { ...owner, admin: false }, f.id), errorIs('not_found', 403));
    assert.deepEqual(await accounting(), counts);
  });

  it('rolls back begin and finish records, revisions, flags, events and audit when the transaction callback throws after all writes', async t => {
    const f = await fixture(t, 'rollback'), counts = await accounting();
    const beforeBegin = await state(f);
    await rollbackAfterCallback(() => beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC injected rollback'));
    assert.deepEqual(await state(f), beforeBegin);
    await beginEvidenceSupplement(repo, owner, f.id, 'SYNTHETIC successful start after rollback');
    const record = await running(f);
    await completionEvents(f);
    const beforeFinish = await state(f), result = supplemented(f);
    await rollbackAfterCallback(() => finishEvidenceSupplement(repo, record, result, null));
    assert.deepEqual(await state(f), beforeFinish);
    assert.deepEqual(await accounting(), counts);
    // The failed write did not consume completion; a normal transaction can still finish it.
    assert.equal(await finishEvidenceSupplement(repo, record, result, null), true);
    assert.equal((await one('SELECT result_sha256 FROM maintenance_reviews WHERE review_id=$1', [f.review])).result_sha256, digest(result));
    assert.deepEqual(await accounting(), counts);
  });

  it('recovers only a supplement format failure from its own completed wait without another prompt or admission',async t=>{
    const f=await fixture(t,'supplement-format-recovery'),counts=await accounting();await beginEvidenceSupplement(repo,owner,f.id,'SYNTHETIC original supplement');const record=await running(f),result=supplemented(f);await completionEvents(f);
    await repo.updateResearch(f.id,{status:'failed',stage:'failed'},['running']);const original=await state(f);await assert.rejects(()=>finishEvidenceSupplement(repo,record,result,null),errorIs('invalid_state'));assert.deepEqual(await state(f),original);
    await repo.updateResearch(f.id,{status:'failed',stage:'result_format_error'},['failed']);const failed=await repo.getInternal(f.id);assert.equal(await finishEvidenceSupplement(repo,failed,result,null),true);const after=await state(f);assert.equal(after.research[0].status,'completed');assert.equal(after.review[0].result_sha256,digest(result));assert.equal(after.revisions.length,1);assert.equal(after.revisions[0].result_sha256,f.hash);assert.deepEqual(await accounting(),counts);
  });
});
