import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';

// REAL PostgreSQL integration tests, not mocks. Run only against an independent
// TEST DATABASE, NEVER the production/service database. No service, Harness,
// network policy source, filesystem workdir, SSH, or local PostgreSQL is started.
// Build first, then on the authorized remote test host run:
//   POLICY_TEST_DATABASE_URL=... node --test tests/postgres.integration.test.mjs
// There is intentionally NO fallback to DATABASE_URL or the service config.
// Ordinary synthetic results are origin=demo. A few catalog cases explicitly use
// origin=real ONLY inside the guarded test DB; they are not authentic policies and
// MUST NOT be published/imported into production. All source URLs use .invalid.

function guardDatabaseName(name) {
  const lower = name.toLowerCase();
  if (!lower.startsWith('policy_harness_verify') && !/(^|[_-])test([_-]|$)/.test(lower)) {
    throw new Error('Refusing PostgreSQL integration tests: database must start with policy_harness_verify or contain a delimited test marker.');
  }
  return name;
}

const configuredUrl = process.env.POLICY_TEST_DATABASE_URL;
let connectionString;
let expectedDatabase;
if (configuredUrl !== undefined) {
  connectionString = configuredUrl.trim();
  if (!connectionString) throw new Error('POLICY_TEST_DATABASE_URL was provided but is empty.');
  let url;
  try { url = new URL(connectionString); }
  catch { throw new Error('POLICY_TEST_DATABASE_URL must be an explicit PostgreSQL URL for an independent test database.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('POLICY_TEST_DATABASE_URL must use postgres: or postgresql:.');
  let database;
  try { database = decodeURIComponent(url.pathname.slice(1)); }
  catch { throw new Error('POLICY_TEST_DATABASE_URL has an invalid database path.'); }
  if (!database || database.includes('/') || database.includes('\0')) throw new Error('POLICY_TEST_DATABASE_URL must name exactly one test database.');
  expectedDatabase = guardDatabaseName(database);
}

const runId = randomUUID();
const owners = new Set();
const lockLosses = [];
const options = {
  connectionString,
  max: 12,
  connectionTimeoutMs: 10_000,
  idleTimeoutMs: 30_000,
  statementTimeoutMs: 15_000,
  applicationName: 'policy-pg-integration-' + runId,
};
let repository;
let sql;
let databaseVerified = false;

function context(label) {
  const user = 'pg-it-' + runId + '-' + label + '-' + randomUUID();
  owners.add(user);
  return { user, key: 'pg-it-key-' + randomUUID(), marker: 'pgit' + randomUUID().replaceAll('-', '') };
}

function input(overrides = {}) {
  return {
    objective: 'Synthetic DEMO repository test; not a real policy inquiry',
    region: null,
    as_of: '2026-01',
    seed_urls: ['https://fixture.invalid/a', 'https://fixture.invalid/b'],
    limits: { max_runtime_seconds: 60, max_turns: 3 },
    ...overrides,
  };
}

function create(ctx, value = input(), key = ctx.key) {
  // A string only: Repository never creates this directory and the tests do not.
  return repository.createResearch(ctx.user, value, key, id => '/not-created/pg-integration/' + id);
}

const codeIs = code => error => error?.code === code;
const sortedKeys = value => Object.keys(value).sort();
const policyId = (publication, index) => 'pub-policy-' + publication.public_id + '-' + index;
const sequence = length => Array.from({ length }, (_, index) => index + 1);

// Let every admitted concurrent operation settle even when an assertion fails;
// otherwise teardown could race an in-flight write or leave a rejected promise.
async function parallel(operations) {
  const settled = await Promise.allSettled(operations);
  const failures = settled.filter(item => item.status === 'rejected').map(item => item.reason);
  if (failures.length) throw new AggregateError(failures, 'Concurrent PostgreSQL operations failed.');
  return settled.map(item => item.value);
}

async function state(ctx, id) {
  const result = await sql.query(
    'SELECT status, stage, question_json, error_json, runtime_cursor, event_seq, updated_at, ' +
    '(SELECT count(*) FROM events e WHERE e.research_id = r.research_id) AS event_count, ' +
    '(SELECT state FROM replies q WHERE q.research_id = r.research_id AND q.user_id = r.user_id) AS reply_state ' +
    'FROM research r WHERE research_id = $1 AND user_id = $2', [id, ctx.user],
  );
  assert.equal(result.rowCount, 1);
  return result.rows[0];
}

function policy(overrides = {}) {
  return {
    policy_id: 'private-policy-fixture', title: 'DEMO policy fixture', region: 'Fixture region',
    topics: ['Fixture topic'], summary: 'Synthetic test content, not an actual policy.',
    conditions: ['Fixture condition'], exceptions: ['Fixture exception'],
    window: { status: 'unknown', start: null, end: null, note: 'DEMO fixture' },
    next_step: 'No real application action',
    documents: [
      { document_id: 'doc-a', title: 'DEMO document A', kind: 'notice', source_url: 'https://fixture.invalid/a', read_at: null, parent_document_id: null, relation: null },
      { document_id: 'doc-b', title: 'DEMO document B', kind: 'guide', source_url: 'https://fixture.invalid/b', read_at: null, parent_document_id: 'doc-a', relation: 'explains' },
    ],
    evidence: [{ evidence_id: 'ev-a', document_id: 'doc-a', quote: 'Synthetic quoted fixture', locator: 'Fixture paragraph 1' }],
    gaps: ['Fixture gap'], as_of: '2026-01', checked_at: '2026-01-02',
    ...overrides,
  };
}

function result(id, policies = [policy()], origin = 'demo', overrides = {}) {
  return {
    research_id: id, summary: 'Private DEMO research summary', scope: 'Private fixture scope',
    as_of: '2026-01', policies,
    evidence: [{ evidence_id: 'top-ev', document_id: 'doc-a', quote: 'Top-level synthetic evidence', locator: null }],
    gaps: ['Top-level fixture gap'], partial: true, origin,
    review_note: 'TEST DATABASE ONLY; synthetic fixture, not an official policy.',
    ...overrides,
  };
}

async function publish(ctx, policies, origin = 'demo') {
  const { record } = await create(ctx);
  await repository.updateResearch(record.research_id, {
    status: 'completed', stage: 'completed', result: result(record.research_id, policies, origin),
  }, ['queued']);
  const publication = await repository.publishResearch(ctx.user, record.research_id);
  return { id: record.research_id, publication };
}

async function questionResearch(ctx, status = 'needs_input') {
  const { record } = await create(ctx);
  const question = { question_id: 'question-' + randomUUID(), text: 'DEMO clarification?', answered: false };
  const updated = await repository.updateResearch(record.research_id, {
    status, stage: status, question, harness_session_id: 'fixture-session-' + randomUUID(),
  }, ['queued']);
  assert.ok(updated);
  return { id: record.research_id, question };
}

async function migrations() {
  return (await sql.query('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version')).rows;
}

describe('Repository / real PostgreSQL integration (independent TEST DB only)', {
  concurrency: false,
  skip: connectionString ? false : 'Set POLICY_TEST_DATABASE_URL to an independent policy_harness_verify test database; no service DB fallback.',
}, () => {
  before(async () => {
    sql = new Pool({
      connectionString, max: 4, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000,
      statement_timeout: 15_000, application_name: 'policy-pg-integration-inspector-' + runId,
    });
    sql.on('error', error => lockLosses.push(error));
    // Read-only second guard happens BEFORE Repository can initialize/migrate.
    const actual = (await sql.query('SELECT current_database() AS name')).rows[0]?.name;
    assert.equal(typeof actual, 'string');
    guardDatabaseName(actual);
    assert.equal(actual, expectedDatabase, 'URL and actual current_database must agree; refuse database overrides.');
    databaseVerified = true;
    repository = new Repository(options);
    await repository.initialize();
    await repository.acquireRuntimeLock(error => lockLosses.push(error));
  });

  after(async () => {
    const failures = [];
    try {
      if (databaseVerified && owners.size) {
        // Exact unique run-owned user IDs only; FK CASCADE removes their events,
        // replies and publications. Never TRUNCATE, DROP, or delete others' rows.
        await sql.query('DELETE FROM research WHERE user_id = ANY($1::text[])', [[...owners]]);
        const remaining = await sql.query('SELECT count(*) AS count FROM research WHERE user_id = ANY($1::text[])', [[...owners]]);
        assert.equal(remaining.rows[0].count, '0');
      }
    } catch (error) { failures.push(error); }
    finally {
      try { if (repository) await repository.close(); } catch (error) { failures.push(error); }
      try { if (sql) await sql.end(); } catch (error) { failures.push(error); }
    }
    if (lockLosses.length) failures.push(new AggregateError(lockLosses, 'Unexpected PostgreSQL connection/lock loss.'));
    if (failures.length) throw new AggregateError(failures, 'PostgreSQL integration teardown failed.');
  });

  it('schema initialize/reinitialize is idempotent across Repository instances and preserves records', { concurrency: false }, async () => {
    const installed = await migrations();
    assert.ok(installed.length > 0);
    for (const migration of installed) {
      assert.ok(Number.isSafeInteger(migration.version) && migration.version > 0);
      assert.match(migration.checksum, /^[a-f0-9]{64}$/);
    }
    const tables = (await sql.query("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY($1::text[])", [
      ['research', 'events', 'replies', 'publications', 'schema_migrations'],
    ])).rows.map(row => row.table_name).sort();
    assert.deepEqual(tables, ['events', 'publications', 'replies', 'research', 'schema_migrations']);
    const ctx = context('schema');
    const { record } = await create(ctx);
    await parallel([repository.initialize(), repository.initialize()]);
    const reopened = new Repository({ ...options, applicationName: 'policy-pg-reinitialize-' + runId });
    try {
      await parallel([reopened.initialize(), reopened.initialize()]);
      assert.deepEqual(await migrations(), installed);
      assert.deepEqual(await reopened.getResearch(ctx.user, record.research_id), record);
      const events = await reopened.events(ctx.user, record.research_id);
      assert.equal(events.items.length, 1);
      assert.equal(events.items[0].kind, 'queued');
    } finally { await reopened.close(); }
  });

  it('a second Repository cannot acquire the held runtime lock or perform writes', { concurrency: false }, async () => {
    const ctx = context('lock');
    const contender = new Repository({ ...options, applicationName: 'policy-pg-contender-' + runId });
    try {
      await contender.initialize();
      await assert.rejects(() => contender.acquireRuntimeLock(error => lockLosses.push(error)), codeIs('runtime_unavailable'));
      await assert.rejects(() => contender.createResearch(ctx.user, input(), ctx.key, id => '/not-created/' + id), codeIs('runtime_unavailable'));
      assert.equal((await repository.listResearch(ctx.user)).total, 0);
      await repository.acquireRuntimeLock(error => lockLosses.push(error)); // Holding it again is a no-op.
    } finally { await contender.close(); }
  });

  it('concurrent same-key creates reuse exactly one ID and one queued event, including canonical key order', { concurrency: false }, async () => {
    const ctx = context('same-key');
    const normal = input();
    const reordered = {
      limits: { max_turns: normal.limits.max_turns, max_runtime_seconds: normal.limits.max_runtime_seconds },
      seed_urls: [...normal.seed_urls], as_of: normal.as_of, region: normal.region, objective: normal.objective,
    };
    const created = await parallel(Array.from({ length: 20 }, (_, index) => create(ctx, index % 2 ? reordered : normal)));
    const ids = new Set(created.map(item => item.record.research_id));
    assert.equal(ids.size, 1);
    assert.equal(created.filter(item => !item.reused).length, 1);
    assert.equal(new Set(created.map(item => item.record.input_hash)).size, 1);
    const page = await repository.listResearch(ctx.user);
    assert.equal(page.total, 1);
    assert.deepEqual(page.items[0].input, normal);
    const events = await repository.events(ctx.user, page.items[0].research_id);
    assert.deepEqual(events.items.map(item => [item.seq, item.kind]), [[1, 'queued']]);
    assert.equal(events.has_more, false);
  });

  it('same-key changed inputs conflict and concurrent incompatible first creates never overwrite the winner', { concurrency: false }, async () => {
    const ctx = context('conflicts');
    const normal = input();
    const first = await create(ctx, normal);
    for (const changed of [
      { ...normal, objective: 'Different synthetic objective' },
      { ...normal, region: 'Different fixture region' },
      { ...normal, as_of: '2025-12' },
      { ...normal, limits: { ...normal.limits, max_turns: 2 } },
      { ...normal, seed_urls: [...normal.seed_urls].reverse() },
    ]) {
      await assert.rejects(() => create(ctx, changed), codeIs('idempotency_conflict'));
    }
    assert.deepEqual((await repository.getResearch(ctx.user, first.record.research_id)).input, normal);
    assert.equal((await repository.events(ctx.user, first.record.research_id)).items.length, 1);
    const racing = context('conflict-race');
    const variants = [input({ objective: 'Synthetic race A' }), input({ objective: 'Synthetic race B' })];
    const outcomes = await Promise.allSettled(variants.map(value => create(racing, value)));
    assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1);
    const rejected = outcomes.find(item => item.status === 'rejected');
    assert.equal(rejected.reason.code, 'idempotency_conflict');
    const winnerIndex = outcomes.findIndex(item => item.status === 'fulfilled');
    const winner = outcomes[winnerIndex].value;
    assert.equal(winner.reused, false);
    assert.deepEqual((await repository.getResearch(racing.user, winner.record.research_id)).input, variants[winnerIndex]);
    assert.equal((await repository.listResearch(racing.user)).total, 1);
    assert.equal((await repository.events(racing.user, winner.record.research_id)).items.length, 1);
  });

  it('owner boundaries isolate idempotency, reads, events, reply settlement and publication mutations', { concurrency: false }, async () => {
    const owner = context('owner');
    const other = context('other-owner');
    const { id, question } = await questionResearch(owner);
    const otherCreated = await create(other, input(), owner.key);
    assert.notEqual(otherCreated.record.research_id, id);
    assert.equal(otherCreated.reused, false);
    await repository.updateResearch(id, { result: result(id) });
    await repository.publishResearch(owner.user, id);
    const beforeState = await state(owner, id);
    await assert.rejects(() => repository.getResearch(other.user, id), codeIs('not_found'));
    await assert.rejects(() => repository.events(other.user, id), codeIs('not_found'));
    await assert.rejects(() => repository.reserveReply(other.user, id, question.question_id, other.key, 'Synthetic answer'), codeIs('not_found'));
    await assert.rejects(() => repository.settleReply(other.user, id, question.question_id, other.key, 'submitted'), codeIs('not_found'));
    await assert.rejects(() => repository.publishResearch(other.user, id), codeIs('not_found'));
    await assert.rejects(() => repository.unpublishResearch(other.user, id), codeIs('not_found'));
    await repository.releaseUnsentReply(other.user, id, question.question_id, other.key);
    assert.deepEqual(await state(owner, id), beforeState);
    assert.deepEqual((await repository.listResearch(other.user)).items.map(item => item.research_id), [otherCreated.record.research_id]);
    assert.deepEqual((await repository.listResearch(owner.user)).items.map(item => item.research_id), [id]);
  });

  it('concurrent addEvent assigns unique contiguous increasing sequences and supports lossless cursor pagination', { concurrency: false }, async () => {
    const ctx = context('events');
    const { record } = await create(ctx);
    const appended = await parallel(Array.from({ length: 40 }, (_, index) => repository.addEvent(record.research_id, 'fixture-event', 'DEMO event ' + index)));
    assert.equal(new Set(appended.map(item => item.seq)).size, 40);
    assert.deepEqual(appended.map(item => item.seq).sort((a, b) => a - b), sequence(41).slice(1));
    const collected = [];
    let cursor = 0;
    while (true) {
      const page = await repository.events(ctx.user, record.research_id, cursor, 7);
      collected.push(...page.items);
      assert.equal(page.next_seq, page.items.at(-1)?.seq ?? cursor);
      if (!page.has_more) { cursor = page.next_seq; break; }
      assert.ok(page.next_seq > cursor);
      cursor = page.next_seq;
    }
    assert.deepEqual(collected.map(item => item.seq), sequence(41));
    assert.equal(new Set(collected.slice(1).map(item => item.message)).size, 40);
    assert.deepEqual(await repository.events(ctx.user, record.research_id, cursor, 7), { items: [], next_seq: 41, has_more: false });
    const persisted = await state(ctx, record.research_id);
    assert.equal(persisted.event_seq, '41');
    assert.equal(persisted.event_count, '41');
  });

  it('updateResearch stores optional events atomically, honors status CAS, and rolls back on a real SQL event error', { concurrency: false }, async () => {
    const ctx = context('update-atomic');
    const { record } = await create(ctx);
    const id = record.research_id;
    const startedAt = '2026-01-02T03:04:05.000Z';
    const updated = await repository.updateResearch(id, { status: 'running', stage: 'researching', started_at: startedAt, submit_started: true }, ['queued'], { kind: 'started', message: 'DEMO work started' });
    assert.equal(updated.status, 'running');
    assert.equal(updated.started_at, startedAt);
    const persisted = await state(ctx, id);
    assert.equal(persisted.status, 'running');
    assert.equal(persisted.event_count, '2');
    assert.deepEqual((await repository.events(ctx.user, id)).items.map(item => item.kind), ['queued', 'started']);
    assert.equal(await repository.updateResearch(id, { status: 'failed' }, ['queued'], { kind: 'must-not-exist', message: 'Stale CAS' }), null);
    assert.equal(await repository.updateResearch(id, { status: 'failed' }, [], { kind: 'must-not-exist', message: 'Empty CAS' }), null);
    assert.deepEqual(await state(ctx, id), persisted);
    // null is intentionally invalid for events.message (NOT NULL). This is a
    // server-side constraint failure after the research UPDATE, not a mock.
    await assert.rejects(() => repository.updateResearch(id, { status: 'failed', stage: 'must-rollback' }, ['running'], { kind: 'must-rollback', message: null }), error =>
      error?.code === '23502' && error.storage_transaction?.outcome === 'rolled_back');
    assert.deepEqual(await state(ctx, id), persisted);
    await repository.updateResearch(id, { stage: 'without-event' }, ['running']);
    assert.equal((await state(ctx, id)).event_count, '2');
    const finalEvent = await repository.addEvent(id, 'after-rollback', 'Sequence increment was rolled back too');
    assert.equal(finalEvent.seq, 3);
  });

  it('runtime event ingestion and cursor advancement are atomic, monotonic and idempotent under duplicate concurrent batches', { concurrency: false }, async () => {
    const ctx = context('runtime');
    const { record } = await create(ctx);
    const id = record.research_id;
    const batch = [
      { seq: 3, kind: 'runtime', message: 'DEMO runtime three' },
      { seq: 1, kind: 'runtime', message: 'DEMO runtime one' },
      { seq: 2, kind: 'runtime', message: 'DEMO runtime two' },
      { seq: 2, kind: 'runtime', message: 'Duplicate must be ignored' },
    ];
    await parallel(Array.from({ length: 8 }, () => repository.ingestRuntimeEvents(id, batch, 3)));
    assert.equal(await repository.getRuntimeCursor(id), 3);
    assert.deepEqual((await repository.events(ctx.user, id)).items.slice(1).map(item => item.message), ['DEMO runtime one', 'DEMO runtime two', 'DEMO runtime three']);
    const beforeState = await state(ctx, id);
    // PostgreSQL text rejects U+0000 after an earlier event was already inserted.
    await assert.rejects(() => repository.ingestRuntimeEvents(id, [
      { seq: 4, kind: 'runtime', message: 'Must roll back with cursor' },
      { seq: 5, kind: 'runtime', message: 'Invalid SQL text\0' },
    ], 5), error => error?.code === '22021' && error.storage_transaction?.outcome === 'rolled_back');
    assert.deepEqual(await state(ctx, id), beforeState);
    await repository.ingestRuntimeEvents(id, [{ seq: 4, kind: 'runtime', message: 'DEMO runtime four' }], 6);
    await repository.ingestRuntimeEvents(id, [{ seq: 5, kind: 'runtime', message: 'Below stored cursor: ignore' }], 2);
    await parallel([repository.setRuntimeCursor(id, 8), repository.setRuntimeCursor(id, 7), repository.setRuntimeCursor(id, 1)]);
    assert.equal(await repository.getRuntimeCursor(id), 8);
    await repository.ingestRuntimeEvents(id, [{ seq: 8, kind: 'runtime', message: 'At stored cursor: ignore' }, { seq: 9, kind: 'runtime', message: 'DEMO runtime nine' }], 8);
    assert.equal(await repository.getRuntimeCursor(id), 9);
    assert.deepEqual((await repository.events(ctx.user, id)).items.map(item => item.seq), sequence(6));
    assert.equal((await repository.events(ctx.user, id)).items.at(-1).message, 'DEMO runtime nine');
  });

  it('concurrent reply reservations deduplicate identical answers and reject changed keys/answers', { concurrency: false }, async () => {
    const ctx = context('reserve');
    const { id, question } = await questionResearch(ctx);
    const beforeState = await state(ctx, id);
    const answer = 'Synthetic answer; no real submission';
    const reserved = await parallel(Array.from({ length: 12 }, () => repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer)));
    assert.equal(reserved.filter(item => !item.reused).length, 1);
    assert.ok(reserved.every(item => item.state === 'reserved'));
    await assert.rejects(() => repository.reserveReply(ctx.user, id, question.question_id, 'other-' + ctx.key, answer), codeIs('idempotency_conflict'));
    await assert.rejects(() => repository.reserveReply(ctx.user, id, question.question_id, ctx.key, 'Changed answer'), codeIs('idempotency_conflict'));
    const current = await state(ctx, id);
    assert.equal(current.reply_state, 'reserved');
    assert.deepEqual(current.question_json, beforeState.question_json);
    assert.equal(current.status, 'needs_input');
    assert.equal(current.event_count, beforeState.event_count);
    const rows = await sql.query('SELECT count(*) AS count FROM replies WHERE research_id = $1 AND user_id = $2', [id, ctx.user]);
    assert.equal(rows.rows[0].count, '1');
  });

  it('submitted settlement atomically updates reply, question and event; replay is inert and unknown cannot downgrade submitted', { concurrency: false }, async () => {
    const ctx = context('settle');
    const { id, question } = await questionResearch(ctx);
    const answer = 'DEMO submitted fixture answer';
    await repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer);
    const reservedState = await state(ctx, id);
    // Force the final event INSERT to fail via the real event_seq CHECK, after
    // reply/question UPDATEs. Only this test user's research row is modified.
    await sql.query('UPDATE research SET event_seq = $3::bigint WHERE research_id = $1 AND user_id = $2', [id, ctx.user, '9007199254740991']);
    const blockedState = await state(ctx, id);
    try {
      await assert.rejects(() => repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'submitted'), error =>
        error?.code === '23514' && error.storage_transaction?.outcome === 'rolled_back');
      assert.deepEqual(await state(ctx, id), blockedState);
    } finally {
      await sql.query('UPDATE research SET event_seq = $3::bigint WHERE research_id = $1 AND user_id = $2', [id, ctx.user, reservedState.event_seq]);
    }
    const submitted = await repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'submitted');
    assert.equal(submitted.status, 'running');
    assert.equal(submitted.stage, 'researching');
    assert.equal(submitted.question.answered, true);
    assert.equal(submitted.question.question_id, question.question_id);
    const submittedState = await state(ctx, id);
    assert.equal(submittedState.reply_state, 'submitted');
    assert.equal(submittedState.question_json.answered, true);
    assert.equal(submittedState.event_count, '2');
    assert.equal((await repository.events(ctx.user, id)).items.at(-1).kind, 'reply');
    await parallel(Array.from({ length: 5 }, () => repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'submitted')));
    assert.deepEqual(await repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer), { reused: true, state: 'submitted' });
    await assert.rejects(() => repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'unknown'), codeIs('invalid_state'));
    await repository.releaseUnsentReply(ctx.user, id, question.question_id, ctx.key);
    assert.deepEqual(await state(ctx, id), submittedState);
    await repository.updateResearch(id, { status: 'completed', stage: 'completed', question: null });
    const advanced = await state(ctx, id);
    assert.deepEqual(await repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer), { reused: true, state: 'submitted' });
    await repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'submitted');
    assert.deepEqual(await state(ctx, id), advanced);
  });

  it('unknown settlement remains unknown, unsent reservations can release, and submitted replies preserve cancellation', { concurrency: false }, async () => {
    const ctx = context('unknown-reply');
    const { id, question } = await questionResearch(ctx);
    const answer = 'DEMO delivery-uncertain answer';
    await repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer);
    await repository.releaseUnsentReply(ctx.user, id, question.question_id, 'wrong-' + ctx.key);
    assert.equal((await state(ctx, id)).reply_state, 'reserved');
    await repository.releaseUnsentReply(ctx.user, id, question.question_id, ctx.key);
    assert.equal((await state(ctx, id)).reply_state, null);
    await repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer);
    const uncertain = await repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'unknown');
    assert.equal(uncertain.status, 'interrupted');
    assert.equal(uncertain.stage, 'reply_uncertain');
    assert.equal(uncertain.question, null);
    assert.equal(uncertain.error.code, 'runtime_unavailable');
    const unknownState = await state(ctx, id);
    assert.equal(unknownState.reply_state, 'unknown');
    assert.equal((await repository.events(ctx.user, id)).items.at(-1).kind, 'reply_uncertain');
    await repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'unknown');
    await assert.rejects(() => repository.settleReply(ctx.user, id, question.question_id, ctx.key, 'submitted'), codeIs('invalid_state'));
    assert.deepEqual(await repository.reserveReply(ctx.user, id, question.question_id, ctx.key, answer), { reused: true, state: 'unknown' });
    assert.deepEqual(await state(ctx, id), unknownState);
    const cancelling = context('cancelling-reply');
    const pending = await questionResearch(cancelling, 'cancel_pending');
    await repository.reserveReply(cancelling.user, pending.id, pending.question.question_id, cancelling.key, answer);
    const settled = await repository.settleReply(cancelling.user, pending.id, pending.question.question_id, cancelling.key, 'submitted');
    assert.equal(settled.status, 'cancel_pending');
    assert.equal(settled.stage, 'cancel_pending');
    assert.equal(settled.question.answered, true);
  });

  it('publication requires an explicit result and persists only allowlisted policy/document/evidence fields', { concurrency: false }, async () => {
    const ctx = context('publication');
    const { record } = await create(ctx, input({ objective: 'PRIVATE objective must not become public title' }));
    const id = record.research_id;
    await assert.rejects(() => repository.publishResearch(ctx.user, id), codeIs('not_ready'));
    const fixture = policy({
      private_notes: 'PRIVATE policy notes',
      window: { status: 'open', start: '2026-01', end: null, note: null, private_window: 'omit' },
    });
    fixture.documents[0].private_path = '/private/document';
    fixture.evidence[0].internal_debug = 'omit evidence debug';
    const raw = result(id, [fixture], 'demo', { private_result: 'omit result metadata' });
    raw.evidence[0].internal_debug = 'omit top-level debug';
    await repository.updateResearch(id, { result: raw, result_path: '/private/result.json', error: { code: 'fixture', message: 'PRIVATE error' } });
    // No result may be synthesized from objective/summary; malformed explicit
    // results fail without inserting a public copy.
    await repository.updateResearch(id, { result: { ...raw, policies: undefined } });
    await assert.rejects(() => repository.publishResearch(ctx.user, id), codeIs('invalid_state'));
    assert.equal((await sql.query('SELECT count(*) AS count FROM publications WHERE research_id = $1 AND user_id = $2', [id, ctx.user])).rows[0].count, '0');
    await repository.updateResearch(id, { result: raw });
    const published = await repository.publishResearch(ctx.user, id);
    assert.equal(published.title, '政策研究');
    assert.equal(published.origin, 'demo');
    assert.deepEqual(sortedKeys(published), ['public_id', 'research_id', 'user_id', 'title', 'published_at', 'updated_at', 'origin', 'policies', 'evidence', 'review_note', 'partial', 'gaps','public_scope','as_of'].sort());
    const projected = published.policies[0];
    assert.equal(projected.policy_id, policyId(published, 0));
    assert.deepEqual(sortedKeys(projected), ['policy_id', 'title', 'region', 'topics', 'summary', 'conditions', 'exceptions', 'window', 'next_step', 'documents', 'evidence', 'gaps', 'as_of', 'checked_at'].sort());
    assert.deepEqual(sortedKeys(projected.window), ['status', 'start', 'end', 'note'].sort());
    assert.deepEqual(sortedKeys(projected.documents[0]), ['document_id', 'title', 'kind', 'source_url', 'read_at', 'parent_document_id', 'relation'].sort());
    assert.deepEqual(sortedKeys(projected.evidence[0]), ['evidence_id', 'document_id', 'quote', 'locator'].sort());
    assert.deepEqual(sortedKeys(published.evidence[0]), ['evidence_id', 'document_id', 'quote', 'locator'].sort());
    assert.equal(projected.documents[0].source_url, fixture.documents[0].source_url);
    assert.equal(projected.documents[0].document_id, fixture.documents[0].document_id);
    const stored = (await sql.query('SELECT policies_json, evidence_json FROM publications WHERE research_id = $1 AND user_id = $2', [id, ctx.user])).rows[0];
    assert.deepEqual(stored.policies_json, published.policies);
    assert.deepEqual(stored.evidence_json, published.evidence);
    assert.deepEqual((await repository.getResearch(ctx.user, id)).result, raw, 'Private original is retained, not destructively sanitized.');
    const renamed = await repository.publishResearch(ctx.user, id, 'Explicit public fixture title');
    const replay = await repository.publishResearch(ctx.user, id);
    assert.equal(replay.public_id, published.public_id);
    assert.equal(replay.published_at, published.published_at);
    assert.equal(replay.title, renamed.title);
    assert.equal((await sql.query('SELECT count(*) AS count FROM publications WHERE research_id = $1 AND user_id = $2', [id, ctx.user])).rows[0].count, '1');
    const detail = await repository.getPublicPolicy(published.public_id, projected.policy_id);
    assert.deepEqual(detail.policy, projected);
    await assert.rejects(() => repository.getPublicPolicyById(projected.policy_id), codeIs('not_found'));
    assert.equal(await repository.unpublishResearch(ctx.user, id), true);
    assert.equal(await repository.unpublishResearch(ctx.user, id), false);
    await assert.rejects(() => repository.getPublicPolicy(published.public_id, projected.policy_id), codeIs('not_found'));
  });

  it('SQL public search treats %, _, !, backslash and quotes as literal text rather than wildcard/injection syntax', { concurrency: false }, async () => {
    const ctx = context('search');
    const m = ctx.marker;
    const policies = [
      policy({ title: m + '%Alpha' }), policy({ title: m + 'XAlpha' }),
      policy({ title: m + '_Beta' }), policy({ title: m + 'XBeta' }),
      policy({ title: m + '!Gamma' }), policy({ title: m + 'Gamma' }),
      policy({ title: m + '\\Delta' }), policy({ title: m + 'Delta' }),
      policy({ title: m + "' OR 1=1 --" }),
    ];
    const { publication } = await publish(ctx, policies);
    for (const [needle, index] of [[m + '%', 0], [m + '_', 2], [m + '!', 4], [m + '\\', 6], [m + "' OR 1=1 --", 8]]) {
      const page = await repository.searchPublic({ collection: 'public', origin: 'demo', query: needle });
      assert.equal(page.total, 1, 'Literal query: ' + needle);
      assert.deepEqual(page.items.map(item => item.policy_id), [policyId(publication, index)]);
      assert.equal(page.next_offset, null);
    }
    assert.equal((await repository.searchPublic({ origin: 'demo', query: '  ' + m.toUpperCase() + '%  ' })).total, 1);
    assert.equal((await repository.searchPublic({ query: m })).total, 0, 'Default public search excludes demo publications.');
  });

  it('real TEST-DB catalog counts policies not child rows, filters summaries, keeps global facets, paginates, and excludes demo', { concurrency: false }, async () => {
    const ctx = context('catalog');
    const m = ctx.marker;
    const north = m + '-North';
    const south = m + '-South';
    const topicA = m + '-TopicA';
    const topicB = m + '-TopicB';
    const first = policy({ title: m + '-first', region: north, topics: [topicA, topicA, topicB], window: { status: 'open', start: '2000-01-01', end: '9999-12-31', note: 'SYNTHETIC complete calendar boundaries; no online acceptance claim' }, checked_at: '2026-04', gaps: ['a', 'b'] });
    first.documents.push({ ...first.documents[0], document_id: 'duplicate-url' }, { ...first.documents[0], document_id: 'no-url', source_url: null });
    const fixtures = [
      first,
      policy({ title: m + '-second', region: south, topics: [topicB], window: { status: 'closed', start: null, end: null, note: null }, checked_at: '2026-04-01T00:00:00+08:00' }),
      policy({ title: m + '-third', region: null, topics: [], window: { status: 'unknown', start: null, end: null, note: null }, checked_at: null }),
    ];
    const { publication } = await publish(ctx, fixtures, 'real'); // Guarded TEST DB only.
    const demo = context('catalog-demo');
    const demoOnly = m + '-DemoOnly';
    await publish(demo, [policy({ title: m + '-demo', region: demoOnly, topics: [demoOnly] })]);
    const page = await repository.catalog({ query: m, limit: 1, offset: 0 });
    assert.equal(page.origin, 'real');
    assert.equal(page.total, 3);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].policy_id, policyId(publication, 0));
    assert.equal(page.items[0].source_count, 2);
    assert.equal(page.items[0].gap_count, 2);
    assert.deepEqual(sortedKeys(page.items[0]), ['policy_id', 'public_id', 'title', 'region', 'topics', 'summary', 'window', 'as_of', 'checked_at', 'source_count', 'gap_count', 'origin'].sort());
    assert.equal(page.next_offset, 1);
    assert.equal(page.summary.policy_count, 3);
    assert.equal(page.summary.region_count, 2);
    assert.equal(page.summary.topic_count, 2);
    assert.equal(page.summary.latest_checked_at, fixtures[1].checked_at, 'Preserve the lexical source label without timezone/date coercion.');
    assert.deepEqual(Object.fromEntries(page.summary.regions.map(item => [item.name, item.count])), { [north]: 1, [south]: 1 });
    assert.deepEqual(Object.fromEntries(page.summary.topics.map(item => [item.name, item.count])), { [topicA]: 1, [topicB]: 2 });
    assert.deepEqual(Object.fromEntries(page.summary.windows.map(item => [item.name, item.count])), { open: 1, closed: 1, unknown: 1 });
    const filtered = await repository.catalog({ query: m, region: north.toLowerCase(), topic: topicB.toUpperCase(), window: 'open', limit: 1 });
    assert.equal(filtered.total, 1);
    assert.equal(filtered.summary.policy_count, 1);
    assert.equal(filtered.summary.region_count, 1);
    assert.equal(filtered.summary.topic_count, 2);
    assert.equal(filtered.summary.latest_checked_at, '2026-04');
    assert.equal(filtered.next_offset, null);
    assert.deepEqual(filtered.facets, page.facets, 'Facets ignore all selected filters and pagination.');
    assert.ok(filtered.facets.regions.includes(south));
    assert.ok(filtered.facets.topics.includes(topicA));
    assert.ok(!page.facets.regions.includes(demoOnly));
    assert.ok(!page.facets.topics.includes(demoOnly));
    const second = await repository.catalog({ query: m, limit: 1, offset: 1 });
    const third = await repository.catalog({ query: m, limit: 1, offset: 2 });
    const beyond = await repository.catalog({ query: m, limit: 1, offset: 3 });
    assert.equal(second.items[0].policy_id, policyId(publication, 1));
    assert.equal(second.next_offset, 2);
    assert.equal(third.items[0].policy_id, policyId(publication, 2));
    assert.equal(third.next_offset, null);
    assert.deepEqual(beyond.items, []);
    assert.equal(beyond.total, 3);
    assert.equal(beyond.next_offset, null);
    assert.deepEqual(beyond.summary, page.summary);
    const empty = await repository.catalog({ query: m, region: m + '-missing' });
    assert.equal(empty.total, 0);
    assert.equal(empty.summary.policy_count, 0);
    assert.equal(empty.summary.latest_checked_at, null);
    assert.deepEqual(empty.summary.topics, []);
    assert.deepEqual(empty.facets, page.facets);
    const publicSearch = await repository.searchPublic({ query: m, limit: 10 });
    assert.equal(publicSearch.total, 3);
    assert.ok(publicSearch.items.every(item => item.origin === 'real'));
    const detail = await repository.getPublicPolicyById(policyId(publication, 0));
    assert.equal(detail.publication.public_id, publication.public_id);
    assert.equal(detail.policy.title, first.title);
  });

  it('catalog page, filtered summary and global facets remain one coherent snapshot during concurrent publication replacement', { concurrency: false }, async () => {
    const ctx = context('catalog-snapshot');
    const m = ctx.marker;
    const topic = m + '-SnapshotTopic';
    const regionA = m + '-SnapshotA';
    const regionB = m + '-SnapshotB';
    const policyA = policy({ title: m + '-A', region: regionA, topics: [topic], checked_at: '2026-01' });
    const policyB = policy({ title: m + '-B', region: regionB, topics: [topic], checked_at: '2026-02' });
    const { id } = await publish(ctx, [policyA], 'real'); // Guarded TEST DB only.
    const snapshots = [];
    const writer = async () => {
      for (let index = 0; index < 18; index++) {
        const policies = index % 2 ? [policyA] : [policyA, policyB];
        await repository.updateResearch(id, { result: result(id, policies, 'real') });
        await repository.publishResearch(ctx.user, id);
      }
    };
    const reader = async () => {
      for (let index = 0; index < 24; index++) {
        const catalog = await repository.catalog({ topic, limit: 10 });
        snapshots.push(catalog);
        assert.ok([1, 2].includes(catalog.total));
        assert.equal(catalog.total, catalog.items.length);
        assert.equal(catalog.summary.policy_count, catalog.total);
        assert.equal(catalog.summary.region_count, catalog.total);
        assert.equal(catalog.summary.topic_count, 1);
        assert.deepEqual(catalog.summary.topics, [{ name: topic, count: catalog.total }]);
        assert.equal(catalog.summary.latest_checked_at, catalog.total === 1 ? '2026-01' : '2026-02');
        const currentRegions = catalog.items.map(item => item.region).sort();
        assert.deepEqual(catalog.summary.regions.map(item => item.name).sort(), currentRegions);
        assert.deepEqual(catalog.facets.regions.filter(name => name === regionA || name === regionB).sort(), currentRegions);
        assert.ok(catalog.items.every(item => item.origin === 'real'));
      }
    };
    await parallel([writer(), reader()]);
    assert.equal(snapshots.length, 24);
    assert.equal((await repository.catalog({ topic, limit: 10 })).total, 1);
  });
});
