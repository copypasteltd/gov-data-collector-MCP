import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../dist/domain/errors.js';
import { startInput, policyQuery, researchResult, sourceUrl } from '../dist/domain/validation.js';

const defaults = { max_runtime_seconds: 900, max_turns: 30 };
const ceilings = { max_runtime_seconds: 3600, max_turns: 100 };
const invalid = fn => assert.throws(fn, error => error instanceof AppError && error.code === 'invalid_input');
function policy(overrides = {}) {
  return { policy_id: 'policy_1', title: '政策事项', region: '测试地区', topics: ['  创新  ', '创新'], summary: '仅为单元测试，不是真实政策。', conditions: [], exceptions: [], window: { status: 'unknown', start: null, end: null, note: null }, next_step: null, documents: [{ document_id: 'doc_1', title: '测试文档', kind: 'main', source_url: 'https://example.invalid/policy', read_at: '2026-12-01', parent_document_id: null, relation: null }], evidence: [{ evidence_id: 'evidence_1', document_id: 'doc_1', quote: '  不得超过上限。\n保留原文。  ', locator: '第1段' }], gaps: [], as_of: '2026-12', checked_at: '2026-12-01', ...overrides };
}
function result(overrides = {}) {
  return { research_id: 'research_1', summary: '测试结果', scope: '只测试结构，不涉及真实资料。', as_of: '2026', policies: [policy()], evidence: [], gaps: [], partial: false, origin: 'demo', review_note: '合成单元测试，未声明人工审定。', ...overrides };
}
const parse = value => researchResult(value, 'research_1');

test('start input trims ordinary fields, preserves date precision, and applies bounded defaults', () => {
  const parsed = startInput({ objective: '  测试目标  ', idempotency_key: ' key-1 ', as_of: ' 2026-12 ', seed_urls: ['https://example.invalid'] }, defaults, ceilings);
  assert.deepEqual(parsed, { idempotencyKey: 'key-1', input: { objective: '测试目标', region: null, as_of: ' 2026-12 ', seed_urls: ['https://example.invalid/'], limits: defaults } });
});

test('start input rejects extra fields, unsupported limits, empty objectives, and unsafe URLs', () => {
  for (const input of [
    { objective: '目标', idempotency_key: 'key', unsupported: true },
    { objective: '目标', idempotency_key: 'key', limits: { max_turns: 101 } },
    { objective: '目标', idempotency_key: 'key', limits: { max_runtime_seconds: 29 } },
    { objective: '目标', idempotency_key: 'key', limits: { parallel: 2 } },
    { objective: '  ', idempotency_key: 'key' },
    { objective: '目标', idempotency_key: 'key', seed_urls: ['file:///tmp/test'] },
    { objective: '目标', idempotency_key: 'key', seed_urls: ['https://user:password@example.invalid/'] },
    { objective: '目标\u0001', idempotency_key: 'key' },
  ]) invalid(() => startInput(input, defaults, ceilings));
});

test('source URLs accept only HTTP(S) without embedded credentials', () => {
  assert.equal(sourceUrl(null), null);
  assert.equal(sourceUrl(' https://example.invalid/a '), 'https://example.invalid/a');
  for (const url of ['javascript:alert(1)', 'data:text/plain,a', 'not a url', 'https://user@example.invalid/']) invalid(() => sourceUrl(url));
});

test('policy query enforces the public versus private collection boundary and pagination', () => {
  assert.deepEqual(policyQuery({}), { query: '', region: '', topic: '', window: '', collection: 'public', research_id: undefined, limit: 20, offset: 0 });
  assert.equal(policyQuery({ collection: 'research', research_id: 'research_1', limit: 1 }).research_id, 'research_1');
  for (const input of [{ collection: 'research' }, { collection: 'public', research_id: 'research_1' }, { limit: 51 }, { offset: -1 }, { window: 'approved' }, { limit: '20' }, { typo: true }]) invalid(() => policyQuery(input));
});

test('a structurally complete synthetic result keeps quotes, dates, limits and origin without invented gaps', () => {
  const parsed = parse(result());
  assert.equal(parsed.policies[0].evidence[0].quote, '  不得超过上限。\n保留原文。  ');
  assert.equal(parsed.policies[0].as_of, '2026-12');
  assert.deepEqual(parsed.policies[0].topics, ['创新']);
  assert.equal(parsed.as_of, '2026');
  assert.equal(parsed.origin, 'demo');
  assert.equal(parsed.partial, false);
  assert.deepEqual(parsed.gaps, []);
});

test('result rejects missing mandatory arrays, research mismatch, absent origin and absent partial', () => {
  for (const field of ['policies', 'evidence', 'gaps', 'partial', 'origin']) { const value = result(); delete value[field]; invalid(() => parse(value)); }
  invalid(() => parse(result({ research_id: 'other' })));
  invalid(() => parse(result({ partial: 'false' })));
  const incomplete = policy(); delete incomplete.exceptions;
  invalid(() => parse(result({ policies: [incomplete] })));
});

test('calendar precision is retained; invalid dates and timezone-less full times are rejected', () => {
  for (const as_of of ['2024', '2024-02', '2024-02-29', '2026-12-01T00:00:00.123456789+08:00']) assert.equal(parse(result({ as_of })).as_of, as_of);
  for (const as_of of ['0000', '2023-02-29', '2026-13', '2026-04-31', '2026-12-01T00:00:00', '2026-12-01T24:00:00Z', '2026-12-01T00:00:00+24:00']) invalid(() => parse(result({ as_of })));
});

test('window comparison rejects reversed equal-precision dates and timezone-equivalent instants', () => {
  const pairs = [ ['2026-12-02', '2026-12-01'], ['2027', '2026'], ['2026-12-01T00:00:00.123456790Z', '2026-12-01T08:00:00.123456789+08:00'] ];
  for (const [start, end] of pairs) invalid(() => parse(result({ policies: [policy({ window: { status: 'unknown', start, end } })] })));
  assert.equal(parse(result({ policies: [policy({ window: { status: 'open', start: '2026-12-01T08:00:00+08:00', end: '2026-12-01T00:00:00Z' } })] })).partial, false);
});

test('mixed date precision and unknown-offset instants become explicit gaps, never synthetic dates', () => {
  for (const [start, end] of [['2027', '2026-12-01'], ['2026-12-01T00:00:00-00:00', '2026-12-01T00:00:00Z']]) {
    const parsed = parse(result({ policies: [policy({ window: { status: 'unknown', start, end } })] }));
    assert.equal(parsed.policies[0].window.start, start);
    assert.equal(parsed.policies[0].window.end, end);
    assert.equal(parsed.partial, true);
    assert.ok(parsed.policies[0].gaps.some(gap => gap.includes('无法直接判定先后')));
  }
});

test('document relation missing parents and cycles are rejected', () => {
  const document = policy().documents[0];
  invalid(() => parse(result({ policies: [policy({ documents: [{ ...document, parent_document_id: 'missing' }] })] })));
  invalid(() => parse(result({ policies: [policy({ documents: [{ ...document, parent_document_id: 'doc_2' }, { ...document, document_id: 'doc_2', parent_document_id: 'doc_1' }] })] })));
});

test('document and evidence identities cannot alias conflicting content across policies', () => {
  invalid(() => parse(result({ policies: [policy(), policy({ policy_id: 'policy_2', documents: [{ ...policy().documents[0], title: 'different document' }] })] })));
  invalid(() => parse(result({ evidence: [{ ...policy().evidence[0], quote: 'different quote' }] })));
  invalid(() => parse(result({ evidence: [{ ...policy().evidence[0], document_id: 'missing' }] })));
  invalid(() => parse(result({ policies: [policy(), policy()] })));
});

test('observable source gaps force partial but never invent URLs or timestamps', () => {
  const parsed = parse(result({ policies: [policy({ documents: [{ ...policy().documents[0], source_url: null, read_at: null }], evidence: [{ ...policy().evidence[0], locator: null }], checked_at: null })] }));
  assert.equal(parsed.partial, true);
  assert.equal(parsed.policies[0].documents[0].source_url, null);
  assert.equal(parsed.policies[0].documents[0].read_at, null);
  assert.equal(parsed.policies[0].checked_at, null);
  assert.equal(parsed.policies[0].gaps.length, 4);
  assert.ok(parsed.gaps.some(gap => gap.includes('部分事项仍有')));
});

test('empty result and unspecified partial coverage remain explicit unknowns', () => {
  const empty = parse(result({ policies: [] }));
  assert.equal(empty.partial, true);
  assert.ok(empty.gaps.some(gap => gap.includes('不代表研究范围内不存在政策')));
  const partial = parse(result({ partial: true }));
  assert.ok(partial.gaps.some(gap => gap.includes('未列明具体缺口')));
});

// A finite, deterministic boundary matrix: no new property-test dependency and
// no claim that this enumerates the full domain. Every generated case is valid.
test('result normalization is idempotent and nonmutating across 288 boundary combinations', () => {
  const dates = [null, '2026', '2026-12', '2026-12-01', '2026-12-01T08:00:00.123456789+08:00', ' 2026-12 '];
  const quotes = ['  Preserve spaces.  ', '不得超过上限。\n\t附件原文。', 'Unicode e\u0301 👩‍💻'];
  let cases = 0;
  for (const origin of ['real', 'demo']) for (const partial of [false, true]) for (const as_of of dates) for (const completeness of ['complete', 'missing-url', 'unread', 'mixed-window']) for (const quote of quotes) {
    const entry = policy({ as_of, evidence: [{ ...policy().evidence[0], quote }] });
    if (completeness === 'missing-url') entry.documents[0].source_url = null;
    if (completeness === 'unread') { entry.documents[0].read_at = null; entry.checked_at = null; }
    if (completeness === 'mixed-window') entry.window = { status: 'unknown', start: '2026', end: '2026-12-01', note: null };
    const input = result({ origin, partial, as_of, policies: [entry] });
    const before = structuredClone(input);
    const once = parse(input);
    assert.deepEqual(input, before, 'normalization must not mutate caller material');
    assert.deepEqual(parse(once), once, 'normalized output must be a fixed point');
    assert.equal(once.policies[0].evidence[0].quote, quote);
    assert.equal(once.as_of, as_of);
    cases++;
  }
  assert.equal(cases, 288);
});

test('normalization is idempotent for empty-policy and already annotated partial results', () => {
  for (const partial of [false, true]) for (const gaps of [[], ['Known gap'], ['Known gap', 'Known gap']]) {
    const normalized = parse(result({ policies: [], partial, gaps }));
    assert.deepEqual(parse(normalized), normalized);
    assert.equal(new Set(normalized.gaps).size, normalized.gaps.length);
  }
});

test('start input normalization is stable for 180 URL date Unicode and limit combinations', () => {
  let cases = 0;
  const objectives = ['  Goal  ', '\tUnicode 目标 👩‍💻\n', 'x'.repeat(6000)];
  const dates = [undefined, '2026', '2026-12', '2026-12-01', '2026-12-01T08:00:00+08:00'];
  const seeds = [undefined, [], ['https://EXAMPLE.invalid:443/a'], ['https://example.invalid/a?x=%2F#section', 'http://example.invalid:80/b']];
  const limits = [undefined, { max_turns: 1 }, { max_runtime_seconds: 3600, max_turns: 100 }];
  for (const objective of objectives) for (const as_of of dates) for (const seed_urls of seeds) for (const limit of limits) {
    const raw = { objective, idempotency_key: '  unit-key  ', as_of, seed_urls, limits: limit };
    const before = structuredClone(raw);
    const once = startInput(raw, defaults, ceilings);
    const twice = startInput({ ...once.input, idempotency_key: once.idempotencyKey }, defaults, ceilings);
    assert.deepEqual(twice, once);
    assert.deepEqual(raw, before);
    cases++;
  }
  assert.equal(cases, 180);
});

test('public and owner-scoped query normalization remain fixed points across filtering boundaries', () => {
  let cases = 0;
  for (const collection of ['public', 'research']) for (const query of ['', ' Policy ', '政策']) for (const window of ['', 'unknown', 'open']) for (const limit of [1, 50]) {
    const once = policyQuery({ collection, query, window, limit, offset: 100000, ...(collection === 'research' ? { research_id: 'research_1' } : {}) });
    assert.deepEqual(policyQuery(once), once);
    cases++;
  }
  assert.equal(cases, 36);
});

test('policy evidence IDs resolve only to explicit top-level objects without changing quotes', () => {
  const citation = policy().evidence[0];
  const raw = result({ policies: [policy({ evidence: ['evidence_1'] })], evidence: [citation] });
  const parsed = parse(raw);
  assert.deepEqual(parsed.policies[0].evidence, [citation]);
  assert.equal(parsed.policies[0].evidence[0].quote, citation.quote);
  assert.deepEqual(parse(parsed), parsed);
  invalid(() => parse(result({ policies: [policy({ evidence: ['missing'] })], evidence: [citation] })));
  invalid(() => parse(result({ policies: [policy({ evidence: ['evidence_1'] })], evidence: [citation, citation] })));
});

test('bounded next-step text arrays normalize deterministically without changing source evidence', () => {
  const original = result({policies:[policy({next_step:['先核对原文，不保证获批。','如附件缺失则保留未知。']})]});
  const value = parse(original);
  assert.equal(value.policies[0].next_step,'先核对原文，不保证获批。\n如附件缺失则保留未知。');
  assert.deepEqual(value.policies[0].evidence,original.policies[0].evidence);
  assert.deepEqual(parse(value),value);
  invalid(()=>parse(result({policies:[policy({next_step:[{url:'https://example.invalid'}]})]})));
  invalid(()=>parse(result({policies:[policy({next_step:Array(31).fill('x')})]})));
});
