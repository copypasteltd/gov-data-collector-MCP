import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../dist/config.js';
import { AppError } from '../dist/domain/errors.js';

// These are deliberately synthetic values. loadConfig only parses the URI and
// creates an isolated research directory; no Pool, runtime, listener or request is used.
const names = {
  database: 'POLICY_UNITTEST_DATABASE_URL',
  model: 'POLICY_UNITTEST_MODEL_TOKEN',
  extra: 'POLICY_UNITTEST_EXTRA',
  unlisted: 'POLICY_UNITTEST_UNLISTED_TOKEN',
};
const syntheticToken = 'synthetic-unit-test-token-not-a-credential';
async function fixture(harness, envOverrides, operation) {
  const directory = await mkdtemp(join(dirname(fileURLToPath(import.meta.url)), '.config-fixture-'));
  const env = {
    POLICY_CONFIG: join(directory, 'config.json'),
    [names.database]: 'postgresql://unit_test:unit_test@127.0.0.1:1/unit_test',
    [names.model]: syntheticToken,
    [names.extra]: '  exact synthetic value\nwith spaces  ',
    [names.unlisted]: 'synthetic-unlisted-value',
    ...envOverrides,
  };
  const before = new Map(Object.keys(env).map(key => [key, process.env[key]]));
  try {
    const data = {
      database: { connection_env: names.database },
      paths: { research_dir: join(directory, 'research') },
      harness: { cwd: directory, profileDir: join(directory, 'profile'), ...harness },
    };
    await writeFile(env.POLICY_CONFIG, JSON.stringify(data), 'utf8');
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    return await operation();
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
}
function rejectsConfig(code, operation) {
  return assert.rejects(operation, error => error instanceof AppError && error.code === code && !error.message.includes(syntheticToken));
}

test('config env_from copies only explicit names, retains exact values and leaves env untouched', async () => {
  await fixture({ env: { STATIC_UNIT_TEST: ' static ' }, env_from: [names.model, names.extra] }, {}, async () => {
    const config = await loadConfig();
    assert.equal(config.harness.env[names.model], syntheticToken);
    assert.equal(config.harness.env[names.extra], process.env[names.extra]);
    assert.equal(config.harness.env.STATIC_UNIT_TEST, 'static');
    assert.deepEqual(Object.keys(config.harness.env).sort(), [names.model, names.extra, 'STATIC_UNIT_TEST'].sort());
    assert.equal(Object.hasOwn(config.harness.env, names.database), false);
    assert.equal(Object.hasOwn(config.harness.env, names.unlisted), false);
    assert.equal(Object.getPrototypeOf(config.harness.env), null);
    config.harness.env[names.model] = 'changed-local-copy';
    assert.equal(process.env[names.model], syntheticToken);
    const reloaded = await loadConfig();
    assert.equal(reloaded.harness.env[names.model], syntheticToken);
  });
});

test('config defaults never forward unrelated inherited variables when env_from is absent or empty', async () => {
  for (const harness of [{}, { env_from: [] }]) {
    await fixture(harness, {}, async () => {
      const config = await loadConfig();
      assert.deepEqual(Object.keys(config.harness.env), []);
      assert.equal(config.harness.command, '');
      assert.equal(config.harness.sessionDir, join(config.harness.profileDir, 'sessions'));
    });
  }
});

test('config env_from rejects nonarray, invalid, excessive and reserved variable names', async () => {
  const badValues = [null, names.model, {}, [null], [''], ['1BAD'], ['lowercase'], ['A B'], ['BAD=NAME'], ['NAME\n'], ['DSH_HOME'], ['DSH_AGENTS_HOME'], Array.from({ length: 21 }, (_, index) => 'UNIT_TEST_' + index)];
  for (const env_from of badValues) {
    await fixture({ env_from }, {}, () => rejectsConfig('invalid_input', () => loadConfig()));
  }
});

test('config env_from rejects duplicate inheritance and collisions with static env entries', async () => {
  await fixture({ env_from: [names.model, names.model] }, {}, () => rejectsConfig('invalid_input', () => loadConfig()));
  await fixture({ env: { [names.model]: 'synthetic-static-value' }, env_from: [names.model] }, {}, () => rejectsConfig('invalid_input', () => loadConfig()));
});

test('config env_from fails closed for missing, empty and overlong synthetic values without printing them', async () => {
  for (const value of [undefined, '', 'x'.repeat(10001)]) {
    await fixture({ env_from: [names.model] }, { [names.model]: value }, () => rejectsConfig('runtime_unavailable', () => loadConfig()));
  }
});

test('config env_from accepts exact 10000-character values and rejects reserved static env keys', async () => {
  await fixture({ env_from: [names.model] }, { [names.model]: 'x'.repeat(10000) }, async () => {
    const config = await loadConfig();
    assert.equal(config.harness.env[names.model].length, 10000);
  });
  for (const key of ['DSH_HOME', 'dsh_home', 'DSH_AGENTS_HOME', 'dsh_agents_home']) {
    await fixture({ env: { [key]: 'synthetic-home-not-forwarded' } }, {}, () => rejectsConfig('invalid_input', () => loadConfig()));
  }
});
