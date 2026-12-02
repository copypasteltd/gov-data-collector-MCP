import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const moduleUrl = process.env.HARNESS_ADAPTER_MODULE
  ? pathToFileURL(resolve(process.env.HARNESS_ADAPTER_MODULE)).href : new URL('../dist/harness/adapter.js', import.meta.url).href;
const { DeepSeekHarnessAdapter } = await import(moduleUrl);
const fixture = fileURLToPath(new URL('./fixtures/harness-supplement.mjs', import.meta.url));
const limits = { max_runtime_seconds: 900, max_turns: 30 };
const identity = researchId => 'policy-research-' + createHash('sha256').update(researchId).digest('hex');
const errorCode = code => error => error?.code === code;
async function setup(t, mode = 'complete') {
  const workdir = await mkdtemp(join(tmpdir(), 'policy-supplement-'));
  const logPath = join(workdir, 'rpc.jsonl');
  const adapter = new DeepSeekHarnessAdapter({ command: process.execPath, args: [fixture, mode, logPath],
    cwd: workdir, requestTimeoutMs: 3000, startTimeoutMs: 5000,
    initialize: { provider: 'offline', model: 'fixture' } });
  t.after(async () => { await adapter.close(); await rm(workdir, { recursive: true, force: true }); });
  const input = { researchId: 'supplement-test', sessionId: identity('supplement-test'), workdir,
    prompt: 'Read only the previously missing PDF and ZIP links.', limits };
  const requests = async () => {
    try { return (await readFile(logPath, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  return { adapter, input, requests };
}
async function settle(adapter, sessionId, wanted = 'completed') {
  for (let i = 0; i < 100; i++) {
    const observation = await adapter.observe({ sessionId, afterSequence: 0 });
    if (observation.state === wanted) return observation;
    await delay(5);
  }
  assert.fail('offline session did not reach ' + wanted);
}
async function complete(adapter, input, wanted = 'completed') {
  const created = await adapter.createSession(input);
  assert.equal(created.sessionId, input.sessionId);
  await adapter.submit({ ...input, prompt: 'Original research prompt.', resultFile: 'policy-result.json' });
  return settle(adapter, input.sessionId, wanted);
}

test('completed session supplements same ID once, preserving cursor and replacing raw output', async t => {
  const { adapter, input, requests } = await setup(t);
  const original = await complete(adapter, input);
  await adapter.supplementEvidence({ ...input, afterSequence: original.next_sequence });
  const observation = await settle(adapter, input.sessionId);
  assert.equal(observation.raw_output, 'fixture-output-2');
  const supplement = observation.events.find(event => event.kind === 'evidence_supplement');
  assert.equal(supplement.seq, original.next_sequence + 1);
  assert.equal(supplement.message, 'one evidence supplement in the original native session started');
  assert.equal(observation.events.some(event => event.message.includes(input.prompt)), false);
  await assert.rejects(() => adapter.supplementEvidence(input), errorCode('invalid_state'));
  const calls = await requests();
  assert.equal(calls.filter(call => call.method === 'session/prompt').length, 2);
  assert.equal(calls.filter(call => call.method === 'session/wait').length, 2);
  assert.equal(calls.filter(call => call.method === 'session/resume').length, 0);
  assert.equal(calls.filter(call => call.method === 'session/working-directory/set').length, 1);
  assert.ok(calls.filter(call => call.sessionId).every(call => call.sessionId === input.sessionId));
});

test('fresh adapter uses resume then exact path then one prompt and wait with carried cursor', async t => {
  const { adapter, input, requests } = await setup(t);
  await adapter.supplementEvidence({ ...input, afterSequence: 45 });
  const observation = await settle(adapter, input.sessionId);
  assert.equal(observation.events.find(event => event.kind === 'evidence_supplement').seq, 46);
  const calls = await requests();
  assert.deepEqual(calls.map(call => call.method), ['initialize', 'session/resume', 'session/working-directory/set', 'session/prompt', 'session/wait']);
  assert.equal(calls[2].path, resolve(input.workdir));
  assert.ok(calls.filter(call => call.sessionId).every(call => call.sessionId === input.sessionId));
  assert.equal(calls[3].blockCount, 1);
  assert.equal(calls[3].textLength, input.prompt.length);
});

test('parallel supplement attempts consume one reservation and send only one new prompt', async t => {
  const { adapter, input, requests } = await setup(t);
  const results = await Promise.allSettled([adapter.supplementEvidence(input), adapter.supplementEvidence(input)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === 'invalid_state').length, 1);
  await settle(adapter, input.sessionId);
  assert.equal((await requests()).filter(call => call.method === 'session/prompt').length, 1);
});

test('active, interrupted and other nonterminal sessions block supplement without a new prompt', async t => {
  for (const mode of ['active', 'interrupted']) {
    const { adapter, input, requests } = await setup(t, mode);
    await adapter.createSession(input);
    await adapter.submit({ ...input, resultFile: 'policy-result.json' });
    if (mode === 'interrupted') await settle(adapter, input.sessionId, 'cancelled');
    await assert.rejects(() => adapter.supplementEvidence(input), errorCode('invalid_state'));
    const other = { ...input, researchId: 'other', sessionId: identity('other') };
    if (mode === 'active') await assert.rejects(() => adapter.supplementEvidence(other), errorCode('invalid_state'));
    assert.equal((await requests()).filter(call => call.method === 'session/prompt').length, 1);
  }
});

test('resume and prompt missing acknowledgements stay unknown and cannot replay', async t => {
  for (const mode of ['resume-noack', 'resume-error', 'prompt-noack']) {
    const { adapter, input, requests } = await setup(t, mode);
    await assert.rejects(() => adapter.supplementEvidence(input), errorCode('runtime_unavailable'));
    const observation = await adapter.observe({ sessionId: input.sessionId, afterSequence: 0 });
    assert.equal(observation.state, 'unknown');
    assert.equal(observation.stage, 'evidence_supplement_unknown');
    await assert.rejects(() => adapter.supplementEvidence(input), errorCode('invalid_state'));
    const calls = await requests();
    assert.equal(calls.filter(call => call.method === 'session/resume').length, 1);
    assert.equal(calls.filter(call => call.method === 'session/prompt').length, mode === 'prompt-noack' ? 1 : 0);
    assert.equal(calls.filter(call => call.method === 'session/wait').length, 0);
  }
});

test('wrong identity and invalid prompt refuse before any runtime I/O; bound workdir refuses changes', async t => {
  const { adapter, input, requests } = await setup(t);
  for (const patch of [{ sessionId: 'external-session' }, { researchId: 'wrong-owner' }, { prompt: ' ' }, { prompt: 'x'.repeat(200001) }, { workdir: '' }]) {
    await assert.rejects(() => adapter.supplementEvidence({ ...input, ...patch }));
    assert.deepEqual(await requests(), []);
  }
  await complete(adapter, input);
  await assert.rejects(() => adapter.supplementEvidence({ ...input, workdir: join(input.workdir, 'other') }), errorCode('invalid_state'));
  assert.equal((await requests()).filter(call => call.method === 'session/prompt').length, 1);
});

test('fresh path readback mismatch consumes attempt and refuses prompt or replacement', async t => {
  const { adapter, input, requests } = await setup(t, 'path-mismatch');
  await assert.rejects(() => adapter.supplementEvidence(input), errorCode('runtime_unavailable'));
  await assert.rejects(() => adapter.supplementEvidence(input), errorCode('invalid_state'));
  const observation = await adapter.observe({ sessionId: input.sessionId, afterSequence: 0 });
  assert.equal(observation.state, 'unknown');
  assert.deepEqual((await requests()).map(call => call.method), ['initialize', 'session/resume', 'session/working-directory/set']);
});
