import test from 'node:test';
import assert from 'node:assert/strict';
// Optional isolated target avoids touching shared dist while another agent builds it.
const { deriveWindow, WINDOW_ASSESSMENT_NOTICE } = await import(process.env.WINDOW_ASSESSMENT_TEST_MODULE ?? '../dist/domain/window-assessment.js');

const FIXED_AT = '2026-06-15T04:00:00.000Z';
const dayWindow = (extra = {}) => ({ status: 'open', start: '2026-06-01', end: '2026-06-30', note: null, ...extra });
const assess = (window, at = FIXED_AT) => deriveWindow(window, new Date(at));
function expectAssessment(window, at, status, basis = 'calendar_only') {
  const result = assess(window, at);
  assert.equal(result.status, status);
  assert.equal(result.recorded_status, window.status);
  assert.equal(result.assessment_basis, basis);
  assert.equal(result.assessed_at, new Date(at).toISOString());
  assert.equal(result.timezone, 'Asia/Shanghai');
  for (const key of ['start', 'end', 'note']) assert.equal(result[key], window[key]);
  return result;
}

for (const recorded of ['open', 'upcoming']) {
  test(recorded + ': full dates produce upcoming before Shanghai start', () => {
    expectAssessment(dayWindow({ status: recorded }), '2026-05-31T15:59:59.999Z', 'upcoming');
  });
  test(recorded + ': start day begins at Shanghai midnight', () => {
    expectAssessment(dayWindow({ status: recorded }), '2026-05-31T16:00:00.000Z', 'open');
  });
  test(recorded + ': end day includes its entire Shanghai day', () => {
    expectAssessment(dayWindow({ status: recorded }), '2026-06-30T15:59:59.999Z', 'open');
    expectAssessment(dayWindow({ status: recorded }), '2026-06-30T16:00:00.000Z', 'closed');
  });
}

for (const status of ['not_applicable', 'closed', 'unknown']) {
  test(status + ': recorded evidence is never reopened or inferred from dates', () => {
    for (const at of ['1900-01-01T00:00:00Z', FIXED_AT, '9999-12-31T23:59:59Z']) {
      for (const dates of [{ start: '2026-06-01', end: '2026-06-30' }, { start: null, end: '2020-01-01' }, { start: 'invalid', end: '2026-02-31' }]) {
        expectAssessment(dayWindow({ status, ...dates }), at, status, 'recorded_only');
      }
    }
  });
}

test('timestamp boundary is precise and end equality remains open', () => {
  const window = dayWindow({ start: '2026-06-15T12:00:00+08:00', end: '2026-06-15T12:30:00+08:00' });
  expectAssessment(window, '2026-06-15T03:59:59.999Z', 'upcoming');
  expectAssessment(window, '2026-06-15T04:00:00.000Z', 'open');
  expectAssessment(window, '2026-06-15T04:30:00.000Z', 'open');
  expectAssessment(window, '2026-06-15T04:30:00.001Z', 'closed');
});

test('timestamps with Z and different explicit offsets are compared as instants', () => {
  const window = dayWindow({ start: '2026-06-15T12:00:00+08:00', end: '2026-06-14T23:00:00-05:00' });
  expectAssessment(window, FIXED_AT, 'open');
  expectAssessment(window, '2026-06-15T04:00:00.001Z', 'closed');
});

test('different timestamp fractions retain millisecond meaning', () => {
  const window = dayWindow({ start: '2026-06-15T04:00:00.1Z', end: '2026-06-15T04:00:00.120+00:00' });
  expectAssessment(window, '2026-06-15T04:00:00.099Z', 'upcoming');
  expectAssessment(window, '2026-06-15T04:00:00.120Z', 'open');
  expectAssessment(window, '2026-06-15T04:00:00.121Z', 'closed');
});

test('null start with strictly past full-day end may close but cannot invent opening', () => {
  const window = dayWindow({ start: null, end: '2026-06-15' });
  expectAssessment(window, FIXED_AT, 'unknown', 'insufficient_precision');
  expectAssessment(window, '2026-06-15T15:59:59.999Z', 'unknown', 'insufficient_precision');
  expectAssessment(window, '2026-06-15T16:00:00.000Z', 'closed');
});

test('null start with strictly past timestamp end closes only after the precise end', () => {
  const window = dayWindow({ start: null, end: '2026-06-15T04:00:00Z' });
  expectAssessment(window, FIXED_AT, 'unknown', 'insufficient_precision');
  expectAssessment(window, '2026-06-15T04:00:00.001Z', 'closed');
});

test('missing end or both dates cannot imply an unlimited or future window', () => {
  for (const start of [null, '2026-01-01', '2027-01-01', '2026-06-15T04:00:00Z']) {
    expectAssessment(dayWindow({ start, end: null }), FIXED_AT, 'unknown', 'insufficient_precision');
  }
});

test('year-only and year-month values do not fabricate days, including a past year end', () => {
  for (const start of [null, '2026', '2026-06', '2026-06-01']) {
    for (const end of ['2025', '2025-12', '2027', '2027-01']) {
      expectAssessment(dayWindow({ start, end }), FIXED_AT, 'unknown', 'insufficient_precision');
    }
  }
  expectAssessment(dayWindow({ start: '2025-01', end: '2025-01-31' }), FIXED_AT, 'unknown', 'insufficient_precision');
});

test('mixed day/timestamp precision stays unknown even when end has passed', () => {
  for (const dates of [
    { start: '2025-01-01', end: '2025-01-31T23:59:59+08:00' },
    { start: '2025-01-01T00:00:00+08:00', end: '2025-01-31' },
  ]) expectAssessment(dayWindow(dates), FIXED_AT, 'unknown', 'insufficient_precision');
});

test('reversed complete days and reversed timestamp instants are uncertainty not exceptions', () => {
  for (const dates of [
    { start: '2026-06-30', end: '2026-06-01' },
    { start: '2026-06-15T00:00:00-08:00', end: '2026-06-15T01:00:00+08:00' },
  ]) expectAssessment(dayWindow(dates), FIXED_AT, 'unknown', 'insufficient_precision');
});

test('impossible dates reject overflow normalization, invalid months and non-leap February', () => {
  for (const value of ['2026-02-31', '2026-02-29', '1900-02-29', '2100-02-29', '2026-04-31', '2026-00-01', '2026-13-01', '2026-01-00', '2026-01-32', '0000-01-01']) {
    expectAssessment(dayWindow({ start: value }), FIXED_AT, 'unknown', 'insufficient_precision');
    expectAssessment(dayWindow({ start: null, end: value }), FIXED_AT, 'unknown', 'insufficient_precision');
    expectAssessment(dayWindow({ start: null, end: value + 'T00:00:00Z' }), FIXED_AT, 'unknown', 'insufficient_precision');
  }
});

test('leap day is real, inclusive, and supported in leap century year 2000', () => {
  for (const year of ['2000', '2024', '2400']) {
    const window = dayWindow({ start: year + '-02-29', end: year + '-02-29' });
    expectAssessment(window, year + '-02-28T15:59:59.999Z', 'upcoming');
    expectAssessment(window, year + '-02-29T15:59:59.999Z', 'open');
    expectAssessment(window, year + '-02-29T16:00:00.000Z', 'closed');
  }
});

test('years 0001 through 0099 are not silently remapped to the twentieth century', () => {
  for (const year of ['0001', '0004', '0099']) {
    const window = dayWindow({ start: year + '-06-15', end: year + '-06-15' });
    expectAssessment(window, year + '-06-15T00:00:00Z', 'open');
    expectAssessment(window, year + '-06-15T16:00:00Z', 'closed');
  }
});

test('last accepted year supports inclusive full-day end without overflow', () => {
  const window = dayWindow({ start: '9999-12-31', end: '9999-12-31' });
  expectAssessment(window, '9999-12-31T15:59:59.999Z', 'open');
  expectAssessment(window, '9999-12-31T16:00:00.000Z', 'closed');
});

test('unknown offset -00:00 is rejected while known +00:00 remains valid', () => {
  const known = dayWindow({ start: '2026-06-15T04:00:00+00:00', end: '2026-06-15T04:00:00Z' });
  expectAssessment(known, FIXED_AT, 'open');
  expectAssessment({ ...known, start: '2026-06-15T04:00:00-00:00' }, FIXED_AT, 'unknown', 'insufficient_precision');
  expectAssessment({ ...known, start: null, end: '2025-01-01T00:00:00-00:00' }, FIXED_AT, 'unknown', 'insufficient_precision');
});

test('timestamps without offset, illegal time fields or unsupported fractions stay unknown', () => {
  for (const value of [
    '2026-06-15T04:00:00', '2026-06-15T04:00Z', '2026-06-15T24:00:00Z',
    '2026-06-15T04:60:00Z', '2026-06-15T04:00:60Z', '2026-06-15T04:00:00+24:00',
    '2026-06-15T04:00:00+08:60', '2026-06-15T04:00:00+0800', '2026-06-15T04:00:00.1234Z',
    '2026-06-15T04:00:00.Z', '2026-06-15 04:00:00Z', '2026-06-15t04:00:00z',
  ]) expectAssessment(dayWindow({ start: null, end: value }), '2030-01-01T00:00:00Z', 'unknown', 'insufficient_precision');
});

test('whitespace is preserved but is never silently trimmed into a valid boundary', () => {
  for (const value of [' 2026-06-01', '2026-06-01 ', '2026-06-01\n', '2026-06-01T00:00:00Z\n']) {
    const window = dayWindow({ start: value, note: '  原文、引号"及空格\n  ' });
    const result = expectAssessment(window, FIXED_AT, 'unknown', 'insufficient_precision');
    assert.equal(result.start, value);
    assert.equal(result.note, window.note);
  }
});

test('malformed stored fields and huge strings are bounded uncertainty rather than a crash', () => {
  for (const value of ['', 'x'.repeat(100_000), {}, [], true, 20260601, undefined]) {
    expectAssessment(dayWindow({ start: value }), FIXED_AT, 'unknown', 'insufficient_precision');
    expectAssessment(dayWindow({ start: null, end: value }), FIXED_AT, 'unknown', 'insufficient_precision');
  }
});

test('unsupported legacy status cannot silently authorize a calendar-based opening', () => {
  for (const status of ['OPEN', '', null, undefined]) {
    expectAssessment(dayWindow({ status }), FIXED_AT, 'unknown', 'insufficient_precision');
  }
});

test('assessment copies exact stored fields without mutating frozen input or publication JSON', () => {
  const window = Object.freeze(dayWindow({ note: ' 原始说明 "不得替换"\n ' }));
  const publication = { published_at: '2026-01-01T00:00:00Z', policies: [{ window, checked_at: '2025-12-31T00:00:00Z', as_of: '2025' }] };
  const before = JSON.stringify(publication);
  const assessed = expectAssessment(window, '2027-01-01T00:00:00Z', 'closed');
  assert.notEqual(assessed, window);
  assert.equal(JSON.stringify(publication), before);
  assert.equal(window.status, 'open');
  assert.equal(Object.hasOwn(window, 'recorded_status'), false);
  assessed.status = 'unknown';
  assert.equal(window.status, 'open');
});

test('assessment metadata does not pretend to be research checked_at or policy applicability', () => {
  const result = assess(dayWindow());
  assert.equal(result.notice, WINDOW_ASSESSMENT_NOTICE);
  assert.match(result.notice, /日历/);
  assert.match(result.notice, /不代表实时/);
  assert.match(result.notice, /关闭不等于政策失效/);
  assert.equal(Object.hasOwn(result, 'checked_at'), false);
  assert.equal(Object.hasOwn(result, 'as_of'), false);
});

test('invalid assessment Date throws RangeError instead of using a hidden current time', () => {
  for (const at of [new Date(NaN), new Date(Infinity), '2026-06-15', null, 0, {}]) {
    assert.throws(() => deriveWindow(dayWindow(), at), RangeError);
  }
  assert.throws(() => deriveWindow(dayWindow({ status: 'closed' }), new Date(NaN)), RangeError);
});

test('valid supplied at is serialized exactly and is not mutated or replaced by Date.now', () => {
  const at = new Date('2024-02-29T12:34:56.789Z');
  const before = at.getTime(), originalNow = Date.now;
  Date.now = () => { throw new Error('Unexpected hidden clock'); };
  try {
    const result = deriveWindow(dayWindow(), at);
    assert.equal(result.assessed_at, '2024-02-29T12:34:56.789Z');
    assert.equal(at.getTime(), before);
  } finally { Date.now = originalNow; }
});

test('default assessment time is a valid captured current Date', () => {
  const before = new Date().getTime();
  const result = deriveWindow(dayWindow());
  const after = new Date().getTime();
  const sampled = Date.parse(result.assessed_at);
  assert.ok(Number.isFinite(sampled) && sampled >= before && sampled <= after);
});

// Deterministic finite-domain invariants: no random state or new PBT dependency.
test('year/month domain preserves calendar ordering and inclusive single-day boundaries', () => {
  for (const year of [1, 4, 99, 100, 400, 1900, 2000, 2024, 2026, 2100, 9999]) {
    for (let month = 1; month <= 12; month++) {
      const date = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-15';
      const start = new Date(date + 'T00:00:00+08:00').getTime();
      for (const status of ['open', 'upcoming']) {
        const window = dayWindow({ status, start: date, end: date });
        const transitions = [-1, 0, 43_200_000, 86_399_999, 86_400_000].map(delta => assess(window, start + delta).status);
        assert.deepEqual(transitions, ['upcoming', 'open', 'open', 'open', 'closed'], date + '/' + status);
      }
    }
  }
});

test('all 24 hours and positive/negative offsets preserve the same instant across date boundaries', () => {
  for (let hour = 0; hour < 24; hour++) {
    for (const offset of ['-23:59', '-12:00', '-05:30', '+00:00', '+05:45', '+08:00', '+14:00', '+23:59']) {
      const encoded = '2026-01-01T' + String(hour).padStart(2, '0') + ':30:00' + offset;
      const instant = new Date(encoded).getTime();
      const window = dayWindow({ start: encoded, end: new Date(instant).toISOString() });
      assert.equal(assess(window, instant - 1).status, 'upcoming', encoded);
      assert.equal(assess(window, instant).status, 'open', encoded);
      assert.equal(assess(window, instant + 1).status, 'closed', encoded);
    }
  }
});
