import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PolicyService, policySummary } from '../dist/domain/policy-service.js';
import { ResearchService, researchView } from '../dist/domain/research-service.js';
import { principalFromRequest, requirePrincipal } from '../dist/auth.js';
import { AppError, failure } from '../dist/domain/errors.js';

const principal = { user_id: 'owner_1', admin: false };
function item(overrides = {}) {
  return { policy_id: 'policy_1', title: 'Test policy', region: 'Region-A', topics: ['Innovation'], summary: 'Synthesis for a DB-free unit test only.', conditions: ['Condition'], exceptions: [], window: { status: 'unknown', start: null, end: null, note: null }, next_step: null, documents: [{ document_id: 'doc_1', title: 'Main', source_url: 'https://example.invalid/main', read_at: null, parent_document_id: null, relation: null, kind: 'main' }], evidence: [{ evidence_id: 'ev_1', document_id: 'doc_1', quote: 'Quoted test content', locator: null }], gaps: ['Unverified synthetic data'], as_of: '2026', checked_at: null, ...overrides };
}
function record(overrides = {}) {
  return { research_id: 'research_1', user_id: 'owner_1', idempotency_key: 'test-key', input_hash: '0'.repeat(64), input: { objective: 'Test objective', region: null, as_of: null, seed_urls: [], limits: { max_runtime_seconds: 900, max_turns: 30 } }, harness_session_id: null, status: 'completed', stage: 'completed', question: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', started_at: null, finished_at: '2026-12-01T00:00:00Z', result_path: 'private-result-path', result: { research_id: 'research_1', summary: 'Synthetic result', scope: 'Test only', as_of: null, policies: [item()], evidence: [{ evidence_id: 'ev_top', document_id: 'doc_1', quote: 'Top-level citation', locator: null }, { evidence_id: 'ev_other', document_id: 'other_doc', quote: 'Unrelated', locator: null }], gaps: ['Test gap'], partial: true, origin: 'demo', review_note: 'Synthetic, not reviewed' }, error: null, workdir: 'private-workdir', submit_started: true, cancel_reason: null, ...overrides };
}
const unavailable = fn => assert.rejects(fn, error => error instanceof AppError && error.code === 'not_ready');

test('policy summary counts distinct nonempty URLs and retains gap/origin metadata', () => {
  const p = item();
  p.documents.push({ ...p.documents[0], document_id: 'duplicate_source' }, { ...p.documents[0], document_id: 'missing_source', source_url: null });
  const summary = policySummary(p, 'demo', 'publication_1');
  assert.equal(summary.source_count, 1);
  assert.equal(summary.gap_count, 1);
  assert.equal(summary.origin, 'demo');
  assert.equal(summary.public_id, 'publication_1');
});

test('public policy search passes normalized query to repository without private lookups', async () => {
  const expected = { items: [], total: 0, limit: 20, offset: 0, next_offset: null };
  const service = new PolicyService({readPublicSnapshot:fn=>fn(new Date()), searchPublic: async q => { assert.equal(q.collection, 'public'); assert.equal(q.query, 'Policy'); return expected; } });
  assert.strictEqual(await service.search(null, { query: ' Policy ' }), expected);
});

test('private search is owner-scoped, filters case insensitively and paginates deterministically', async () => {
  const task = record();
  task.result.policies.push(item({ policy_id: 'policy_2' }), item({ policy_id: 'policy_3', region: 'Elsewhere' }));
  let calls = 0;
  const service = new PolicyService({ getResearch: async (owner, id) => { calls++; assert.equal(owner, principal.user_id); assert.equal(id, 'research_1'); return task; } });
  const page = await service.search(principal, { collection: 'research', research_id: 'research_1', query: 'POLICY', region: 'region-a', topic: 'innovation', window: 'unknown', limit: 1, offset: 0 });
  assert.equal(page.total, 2); assert.equal(page.next_offset, 1); assert.equal(page.items[0].policy_id, 'policy_1');
  const last = await service.search(principal, { collection: 'research', research_id: 'research_1', region: 'region-a', limit: 1, offset: 1 });
  assert.equal(last.next_offset, null); assert.equal(last.items[0].policy_id, 'policy_2');
  await assert.rejects(() => service.search(null, { collection: 'research', research_id: 'research_1' }), error => error instanceof AppError && error.code === 'not_found');
  assert.equal(calls, 2);
});

test('unfinished research search and detail return not_ready rather than an empty-policy claim', async () => {
  const service = new PolicyService({ getResearch: async () => record({ status: 'running', result: null }) });
  await unavailable(() => service.search(principal, { collection: 'research', research_id: 'research_1' }));
  await unavailable(() => service.get(principal, 'policy_1', 'research', 'research_1'));
});

test('detail merges only citations for the policy documents without changing the stored result', async () => {
  const task = record();
  task.result.evidence.push({ ...task.result.policies[0].evidence[0] });
  const before = structuredClone(task);
  const service = new PolicyService({ getResearch: async (owner, id) => { assert.equal(owner, principal.user_id); assert.equal(id, 'research_1'); return task; } });
  const detail = await service.get(principal, 'policy_1', 'research', 'research_1');
  assert.deepEqual(detail.policy.evidence.map(e => e.evidence_id), ['ev_1', 'ev_top']);
  assert.equal(detail.partial, true);
  assert.equal(detail.origin, 'demo');
  assert.deepEqual(detail.research_gaps, ['Test gap']);
  assert.deepEqual(task, before);
});

test('public detail does not present synthetic publications as real public policy', async () => {
  const service = new PolicyService({readPublicSnapshot:fn=>fn(new Date()), getPublicPolicy: async () => ({ publication: { origin: 'demo' }, policy: item() }) });
  await assert.rejects(() => service.publicDetail('publication_1', 'policy_1'), error => error instanceof AppError && error.code === 'not_found');
});

test('researchView removes repository internals and result payload', () => {
  const view = researchView(record());
  for (const key of ['user_id', 'idempotency_key', 'input_hash', 'workdir', 'submit_started', 'result_path', 'result']) assert.equal(Object.hasOwn(view, key), false, key);
  assert.equal(view.research_id, 'research_1');
  assert.equal(view.status, 'completed');
});

test('research get status, results and events use owner-specific repository calls without runtime execution', async () => {
  const task = record();
  const service = new ResearchService({ getResearch: async (owner, id) => { assert.equal(owner, principal.user_id); assert.equal(id, 'research_1'); return task; }, events: async (owner, id, after) => { assert.equal(owner, principal.user_id); assert.equal(id, 'research_1'); assert.equal(after, 10); return { items: [], next_seq: 10 }; } }, { info: () => ({ configured: false }) }, { pollIntervalMs: 2500 });
  assert.equal((await service.get(principal, 'research_1', 'status')).next_poll_seconds, 3);
  assert.strictEqual((await service.get(principal, 'research_1', 'result')).result, task.result);
  assert.deepEqual(await service.get(principal, 'research_1', 'events', 10), { research_id: 'research_1', items: [], next_seq: 10 });
});

test('new research mutations cannot run before service readiness or after stopAccepting', async () => {
  const service = new ResearchService({}, {}, {});
  const unavailable = fn => assert.rejects(fn, error => error instanceof AppError && error.code === 'runtime_unavailable');
  await unavailable(() => service.startResearch(principal, {}));
  await unavailable(() => service.reply(principal, 'research_1', 'q1', 'answer', 'key'));
  await unavailable(() => service.cancel(principal, 'research_1'));
  service.stopAccepting();
  await unavailable(() => service.startResearch(principal, {}));
});

test('authentication accepts one synthetic Bearer or x-api-key header and never real credentials', () => {
  const token = 'unit-test-token-never-production';
  const config = { apiKeys: [{ user_id: 'owner_1', admin: false, digest: createHash('sha256').update(token).digest('hex') }] };
  const request = (name, value) => ({ headers: { [name]: value }, rawHeaders: [name, value] });
  assert.deepEqual(principalFromRequest(request('authorization', 'Bearer ' + token), config), principal);
  assert.deepEqual(principalFromRequest(request('x-api-key', token), config), principal);
  assert.equal(principalFromRequest({ headers: {}, rawHeaders: [] }, config), null);
  assert.strictEqual(requirePrincipal(principal), principal);
  assert.throws(() => requirePrincipal(null), error => error instanceof AppError && error.status === 401);
});

test('authentication rejects duplicate, ambiguous, malformed, whitespace and unknown headers', () => {
  const config = { apiKeys: [] };
  const invalidRequests = [
    { headers: { authorization: 'Bearer a' }, rawHeaders: ['Authorization', 'Bearer a', 'authorization', 'Bearer a'] },
    { headers: { 'x-api-key': 'a' }, rawHeaders: ['X-API-Key', 'a', 'x-api-key', 'a'] },
    { headers: { authorization: 'Bearer a', 'x-api-key': 'a' }, rawHeaders: ['authorization', 'Bearer a', 'x-api-key', 'a'] },
    { headers: { authorization: ['Bearer a'] }, rawHeaders: ['authorization', 'Bearer a'] },
    { headers: { authorization: 'Basic a' }, rawHeaders: ['authorization', 'Basic a'] },
    { headers: { 'x-api-key': 'white space' }, rawHeaders: ['x-api-key', 'white space'] },
    { headers: { 'x-api-key': 'unknown' }, rawHeaders: ['x-api-key', 'unknown'] },
  ];
  for (const request of invalidRequests) assert.throws(() => principalFromRequest(request, config), error => error instanceof AppError && error.status === 401);
});

test('failure envelope does not expose a raw error with arbitrary private details', () => {
  const error = failure(new Error('PRIVATE_TEST_SENTINEL'));
  assert.equal(error.ok, false);
  assert.equal(JSON.stringify(error).includes('PRIVATE_TEST_SENTINEL'), false);
  const known = failure(new AppError('not_ready', 'Bounded message'));
  assert.deepEqual(known, { ok: false, error: { code: 'not_ready', message: 'Bounded message' } });
});

test('current private-window filtering is conservative and never rewrites stored dates or quotes',async()=>{
 const task=record();task.result.policies[0].window={status:'open',start:'2026-12-01',end:'2026-12-02',note:'Original date-only notice'};const original=structuredClone(task);const service=new PolicyService({getResearch:async()=>task},undefined,()=>new Date('2026-12-02T16:00:00Z'));
 const closed=await service.search(principal,{collection:'research',research_id:task.research_id,window:'closed'});assert.equal(closed.total,1);assert.equal(closed.items[0].window.recorded_status,'open');assert.equal((await service.search(principal,{collection:'research',research_id:task.research_id,window:'open'})).total,0);const detail=await service.get(principal,'policy_1','research',task.research_id);assert.equal(detail.policy.window.status,'closed');assert.equal(detail.policy.evidence[0].quote,task.result.policies[0].evidence[0].quote);assert.deepEqual(task,original);
});
