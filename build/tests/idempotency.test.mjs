import test from 'node:test';
import assert from 'node:assert/strict';
import { Repository } from '../dist/storage/repository.js';
import { startInput } from '../dist/domain/validation.js';
import { AppError } from '../dist/domain/errors.js';

const defaults = { max_runtime_seconds: 900, max_turns: 30 };
const ceilings = { max_runtime_seconds: 3600, max_turns: 100 };
const input = () => startInput({ objective: 'Test objective', region: 'Test region', idempotency_key: 'unit-key', seed_urls: ['https://example.invalid/a', 'https://example.invalid/b'] }, defaults, ceilings).input;

// Test only createResearch's normalization/hash/reuse control flow. Avoid the
// constructor entirely: no pg Pool or real transaction/SQL/connection is created.
// These stubs do NOT verify PostgreSQL constraints, locks or concurrency.
function inMemorySeam() {
  const repository = Object.create(Repository.prototype);
  const rows = new Map();
  const events = [];
  const state = { inserts: 0, transactionCalls: 0 };
  repository.transaction = async callback => { state.transactionCalls++; return callback({ unitTestClient: true }); };
  repository.one = async (sql, values) => {
    if (sql.startsWith('SELECT * FROM research WHERE user_id = $1 AND idempotency_key = $2')) return rows.get(JSON.stringify(values));
    assert.ok(sql.startsWith('INSERT INTO research ('), 'stub must not silently accept an unreviewed query');
    const [research_id, user_id, idempotency_key, input_hash, encoded, status, stage, created_at, workdir] = values;
    const key = JSON.stringify([user_id, idempotency_key]);
    if (rows.has(key)) return undefined;
    const row = { research_id, user_id, idempotency_key, input_hash, input_json: JSON.parse(encoded), harness_session_id: null, status, stage, question_json: null, created_at, updated_at: created_at, started_at: null, finished_at: null, result_path: null, result_json: null, error_json: null, workdir, submit_started: false, cancel_reason: null };
    rows.set(key, row); state.inserts++;
    return row;
  };
  repository.addEventInTransaction = async (_client, id, kind, message) => { events.push({ id, kind, message }); };
  return { repository, rows, events, state };
}
const conflict = operation => assert.rejects(operation, error => error instanceof AppError && error.code === 'idempotency_conflict');

test('canonical input hashing reuses identical normalized content across key insertion order', async () => {
  const { repository, state, events } = inMemorySeam();
  const firstInput = input();
  let factories = 0;
  const factory = id => { factories++; return '/unit-test-not-created/' + id; };
  const first = await repository.createResearch('owner_1', firstInput, 'unit-key', factory);
  const reordered = { limits: { max_turns: firstInput.limits.max_turns, max_runtime_seconds: firstInput.limits.max_runtime_seconds }, seed_urls: [...firstInput.seed_urls], as_of: firstInput.as_of, region: firstInput.region, objective: firstInput.objective };
  const second = await repository.createResearch('owner_1', reordered, 'unit-key', factory);
  assert.equal(first.reused, false);
  assert.equal(second.reused, true);
  assert.equal(second.record.research_id, first.record.research_id);
  assert.equal(second.record.input_hash, first.record.input_hash);
  assert.deepEqual(second.record.input, firstInput);
  assert.equal(state.inserts, 1);
  assert.equal(factories, 1);
  assert.equal(events.length, 1);
});

test('same key rejects changed objective limits date or seed order before another factory runs', async () => {
  const variations = [
    value => ({ ...value, objective: 'Different objective' }),
    value => ({ ...value, limits: { ...value.limits, max_turns: 31 } }),
    value => ({ ...value, as_of: '2026-12' }),
    value => ({ ...value, seed_urls: value.seed_urls.toReversed() }),
  ];
  for (const vary of variations) {
    const { repository, state } = inMemorySeam();
    let factories = 0;
    const factory = id => { factories++; return '/unit-test-not-created/' + id; };
    const original = input();
    await repository.createResearch('owner_1', original, 'unit-key', factory);
    await conflict(() => repository.createResearch('owner_1', vary(structuredClone(original)), 'unit-key', factory));
    assert.equal(state.inserts, 1);
    assert.equal(factories, 1);
  }
});

test('idempotency key reuse is scoped to an owner rather than a shared global key', async () => {
  const { repository, state } = inMemorySeam();
  const first = await repository.createResearch('owner_1', input(), 'shared-key', id => '/unit-test/' + id);
  const second = await repository.createResearch('owner_2', input(), 'shared-key', id => '/unit-test/' + id);
  assert.equal(first.reused, false); assert.equal(second.reused, false);
  assert.notEqual(first.record.research_id, second.record.research_id);
  assert.equal(state.inserts, 2);
});

test('input snapshot and hash are captured before workdirFactory can mutate caller input', async () => {
  const { repository } = inMemorySeam();
  const mutable = input();
  const before = structuredClone(mutable);
  const created = await repository.createResearch('owner_1', mutable, 'key_1', id => {
    mutable.objective = 'Factory mutated this';
    mutable.limits.max_turns = 1;
    mutable.seed_urls.reverse();
    return '/unit-test/' + id;
  });
  assert.deepEqual(created.record.input, before);
  const independent = inMemorySeam();
  const expected = await independent.repository.createResearch('owner_1', before, 'key_2', id => '/unit-test/' + id);
  assert.equal(created.record.input_hash, expected.record.input_hash);
});

test('an empty INSERT readback only reuses a verified winner and never double-adds the queued event', async () => {
  const canonical = inMemorySeam();
  const established = await canonical.repository.createResearch('owner_1', input(), 'unit-key', id => '/unit-test/' + id);
  const winner = [...canonical.rows.values()][0];
  const seam = inMemorySeam();
  let query = 0;
  seam.repository.one = async (sql, values) => {
    query++;
    if (query === 1) { assert.ok(sql.startsWith('SELECT')); return undefined; }
    if (query === 2) { assert.ok(sql.startsWith('INSERT')); assert.equal(values[3], winner.input_hash); return undefined; }
    assert.equal(query, 3); assert.ok(sql.startsWith('SELECT')); return winner;
  };
  const reused = await seam.repository.createResearch('owner_1', input(), 'unit-key', id => '/unit-test/' + id);
  assert.equal(reused.reused, true);
  assert.equal(reused.record.research_id, established.record.research_id);
  assert.equal(seam.events.length, 0);
  assert.equal(query, 3);
});
