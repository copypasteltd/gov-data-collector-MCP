import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Repository } from '../dist/storage/repository.js';
import { GeographyRepository, validateDataset } from '../dist/storage/geography.js';

// REAL PostgreSQL, not mocks. Run only on the authorized remote test host after build:
// POLICY_GEO_TEST_DATABASE_URL=... node --test tests/geography.integration.test.mjs
// Dedicated DB avoids runtime-lock collisions with postgres.integration.test.mjs.
// NEVER fall back to DATABASE_URL, POLICY_TEST_DATABASE_URL, or service config.
// No PostgreSQL/server/Harness/SSH/Docker/WSL/source requests are started here.
// Every record below is SYNTHETIC, even origin=real publication fixtures. They are
// legal only in this independent TEST DB, not genuine policies/official registry.
// All evidence/source/document URLs use .invalid; nothing fetches those URLs.
const DATABASE = 'policy_harness_verify_geo';
function guardDatabaseName(name) {
  if (name !== DATABASE) throw new Error('Refusing geography integration tests: database must be exactly policy_harness_verify_geo.');
  return name;
}
const configuredUrl = process.env.POLICY_GEO_TEST_DATABASE_URL;
let connectionString;
let expectedDatabase;
if (configuredUrl !== undefined) {
  connectionString = configuredUrl.trim();
  if (!connectionString) throw new Error('POLICY_GEO_TEST_DATABASE_URL was provided but is empty.');
  let url;
  try { url = new URL(connectionString); }
  catch { throw new Error('POLICY_GEO_TEST_DATABASE_URL must be an explicit PostgreSQL TEST DB URL.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('POLICY_GEO_TEST_DATABASE_URL must use postgres: or postgresql:.');
  let database;
  try { database = decodeURIComponent(url.pathname.slice(1)); }
  catch { throw new Error('POLICY_GEO_TEST_DATABASE_URL has an invalid database path.'); }
  expectedDatabase = guardDatabaseName(database);
}

const runId = randomUUID();
const datasets = new Set();
const owners = new Set();
const lockLosses = [];
const options = { connectionString, max: 6, connectionTimeoutMs: 10_000, idleTimeoutMs: 30_000,
  statementTimeoutMs: 15_000, applicationName: 'policy-geo-integration-' + runId };
let repository, geography, sql;
let databaseVerified = false;
let previousActive = null;
const codeIs = code => error => error?.code === code;
const evidence = { url: 'https://fixture.invalid/registry', title: 'SYNTHETIC TEST FIXTURE, not official evidence', sha256: null, as_of: 'fixture', locator: null };
const expected = { province: 1, city: 21, county: 122, township: 1609, town: 1113, rural_township: 4, ethnic_township: 7, street: 485 };
const node = (area_id, parent_id, name, level, kind, extra = {}) => ({ area_id, parent_id, name, level, kind,
  is_administrative: true, city_name: null, county_name: null, service_code: null, aliases: [],
  verification: 'candidate', evidence: [evidence], gaps: ['Synthetic incomplete fixture'], ...extra });
const source = (source_id, area_id, extra = {}) => ({ source_id, area_id, name: 'SYNTHETIC source ' + source_id,
  kind: 'service_directory', url: 'https://fixture.invalid/' + source_id, discovered_from: evidence.url,
  check_status: 'official_link_observed', http_status: null, title: null, checked_at: null, service_code: null, gaps: [], ...extra });
function dataset(label) {
  const dataset_id = 'geo-it-' + runId + '-' + label + '-' + randomUUID();
  datasets.add(dataset_id);
  return { dataset_id, name: 'SYNTHETIC topology fixture, NOT official registry', as_of: 'fixture',
    fetched_at: '2026-01-02T00:00:00Z', authority: 'TEST DATABASE ONLY', source_url: evidence.url,
    expected: { ...expected }, status: 'partial', summary: { fixture: true }, evidence: [evidence], gaps: ['Only three cities are present; NOT complete Guangdong'],
    nodes: [node('province', null, '广东省', 1, 'province'),
      node('dongguan', 'province', '东莞市', 2, 'city'), node('guangzhou', 'province', '广州市', 2, 'city'), node('zhongshan', 'province', '中山市', 2, 'city'),
      node('changan', 'dongguan', '长安镇', 4, 'town', { city_name: '东莞市' }),
      node('conghua', 'guangzhou', '从化区', 3, 'district', { city_name: '广州市' }), node('zengcheng', 'guangzhou', '增城区', 3, 'district', { city_name: '广州市' }),
      node('gz-town-a', 'conghua', '同名测试镇', 4, 'town', { city_name: '广州市', county_name: '从化区' }),
      node('gz-town-b', 'zengcheng', '同名测试镇', 4, 'town', { city_name: '广州市', county_name: '增城区' }),
      node('xiaolan', 'zhongshan', '小榄镇', 4, 'town', { city_name: '中山市' }),
      node('functional', 'zengcheng', '测试功能园区', 4, 'functional_area', { is_administrative: false, verification: 'service_observed' })],
    sources: [source('checked', 'changan', { check_status: 'http_checked', http_status: 200, checked_at: '2026-01-02T00:00:00Z', title: 'SYNTHETIC checked page' }),
      source('observed', 'guangzhou'), source('unmatched', null, { check_status: 'unmatched', gaps: ['No area match'] })], policy_links: [] };
}
const link = (publication, area_id, relation = 'research_context', applicability_kind = 'national') => ({
  public_id: publication.public_id, policy_id: publication.policies[0].policy_id, area_id, relation, applicability_kind,
  evidence: 'SYNTHETIC explicit relation evidence; not inferred from a title or source registration.' });
const policy = (extra = {}) => ({ policy_id: 'private-fixture', title: 'SYNTHETIC policy fixture, NOT an actual policy', region: '全国', topics: ['Fixture'],
  summary: 'TEST DATABASE ONLY; this policy is fake.', conditions: [], exceptions: [], window: { status: 'unknown', start: null, end: null, note: 'Fixture' },
  next_step: 'No real application action', documents: [{ document_id: 'fixture-doc', title: 'SYNTHETIC document', kind: 'notice', source_url: 'https://fixture.invalid/policy', read_at: null, parent_document_id: null, relation: null }],
  evidence: [{ evidence_id: 'fixture-evidence', document_id: 'fixture-doc', quote: 'Synthetic quote only', locator: null }], gaps: ['Synthetic'], as_of: 'fixture', checked_at: null, ...extra });
async function publish(policies = [policy()], origin = 'real', published = true) {
  const user = 'geo-it-user-' + runId + '-' + randomUUID();
  owners.add(user);
  const { record } = await repository.createResearch(user, { objective: 'SYNTHETIC TEST DATABASE ONLY', region: null, as_of: 'fixture', seed_urls: ['https://fixture.invalid/policy'], limits: { max_runtime_seconds: 60, max_turns: 3 } },
    'geo-it-key-' + randomUUID(), id => '/not-created/geo-integration/' + id);
  const result = { research_id: record.research_id, summary: 'PRIVATE synthetic fixture', scope: 'Fixture', as_of: 'fixture', policies,
    evidence: [], gaps: ['Synthetic'], partial: true, origin, review_note: 'TEST DATABASE ONLY; fake policy fixture.' };
  await repository.updateResearch(record.research_id, { status: 'completed', stage: 'completed', result }, ['queued']);
  return { user, id: record.research_id, result, publication: published ? await repository.publishResearch(user, record.research_id) : null };
}

it('pure validation rejects self/cyclic/orphan topology and invalid evidence without opening PostgreSQL', () => {
  const valid = validateDataset(dataset('pure-valid'));
  assert.equal(valid.counts.city, 3);
  assert.equal(valid.counts.township, 4);
  assert.equal(valid.counts.non_admin, 1);
  for (const mutate of [
    d => { d.nodes.find(n => n.area_id === 'changan').parent_id = 'changan'; },
    d => { d.nodes.find(n => n.area_id === 'conghua').parent_id = 'gz-town-a'; },
    d => { d.nodes.find(n => n.area_id === 'gz-town-a').parent_id = 'absent'; },
    d => { d.nodes.find(n => n.area_id === 'gz-town-a').parent_id = 'guangzhou'; },
    d => { d.nodes.find(n => n.area_id === 'functional').is_administrative = true; },
    d => { d.sources[0].checked_at = null; },
    d => { d.sources[0].area_id = 'absent'; },
    d => { d.policy_links = [{ public_id: 'pub-fixture', policy_id: 'pub-policy-pub-fixture-0', area_id: 'absent', relation: 'research_context', applicability_kind: 'national', evidence: 'Synthetic' }]; },
  ]) { const d = dataset('pure-invalid'); mutate(d); assert.throws(() => validateDataset(d), codeIs('invalid_input')); }
});

describe('GeographyRepository / REAL PostgreSQL in independent geography TEST DB only', {
  concurrency: false,
  skip: connectionString ? false : 'Set POLICY_GEO_TEST_DATABASE_URL to policy_harness_verify_geo; no service/shared DB fallback.',
}, () => {
  before(async () => {
    sql = new Pool({ connectionString, max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000,
      statement_timeout: 15_000, application_name: 'policy-geo-inspector-' + runId });
    sql.on('error', error => lockLosses.push(error));
    // Read-only actual-name guard MUST precede Repository initialization/migrations.
    const actual = (await sql.query('SELECT current_database() AS name')).rows[0]?.name;
    guardDatabaseName(actual);
    assert.equal(actual, expectedDatabase, 'Refuse URL/database overrides.');
    databaseVerified = true;
    repository = new Repository(options);
    geography = new GeographyRepository(repository);
    await repository.initialize();
    previousActive = (await sql.query('SELECT dataset_id FROM geo_datasets WHERE active')).rows[0]?.dataset_id ?? null;
  });

  after(async () => {
    const failures = [];
    try {
      if (databaseVerified && sql) {
        const client = await sql.connect();
        try {
          await client.query('BEGIN');
          await client.query('LOCK TABLE geo_datasets IN SHARE ROW EXCLUSIVE MODE');
          // Exact run-owned IDs only. CASCADE cleans areas/sources/links; no DROP/TRUNCATE.
          await client.query('DELETE FROM geo_datasets WHERE dataset_id = ANY($1::text[])', [[...datasets]]);
          if (previousActive) await client.query('UPDATE geo_datasets SET active = TRUE WHERE dataset_id = $1 AND NOT EXISTS (SELECT 1 FROM geo_datasets WHERE active)', [previousActive]);
          await client.query('DELETE FROM research WHERE user_id = ANY($1::text[])', [[...owners]]);
          await client.query('COMMIT');
        } catch (error) { await client.query('ROLLBACK'); throw error; }
        finally { client.release(); }
        assert.equal((await sql.query('SELECT count(*) AS count FROM geo_datasets WHERE dataset_id = ANY($1::text[])', [[...datasets]])).rows[0].count, '0');
        assert.equal((await sql.query('SELECT count(*) AS count FROM research WHERE user_id = ANY($1::text[])', [[...owners]])).rows[0].count, '0');
      }
    } catch (error) { failures.push(error); }
    finally {
      try { if (repository) await repository.close(); } catch (error) { failures.push(error); }
      try { if (sql) await sql.end(); } catch (error) { failures.push(error); }
    }
    if (lockLosses.length) failures.push(new AggregateError(lockLosses, 'Unexpected PostgreSQL connection/runtime lock loss.'));
    if (failures.length) throw new AggregateError(failures, 'Geography PostgreSQL integration teardown failed.');
  });

  it('schema v2 is repeatable; import is denied before runtime lock, accepted after it, and denied to a contender', async () => {
    const d = dataset('lock');
    try {
      await assert.rejects(() => geography.importDataset(d), codeIs('runtime_unavailable'));
      assert.equal((await sql.query('SELECT count(*) AS count FROM geo_datasets WHERE dataset_id = $1', [d.dataset_id])).rows[0].count, '0');
    } finally { await repository.acquireRuntimeLock(error => lockLosses.push(error)); }
    assert.equal((await geography.importDataset(d)).reused, false);
    const installed = (await sql.query('SELECT version,name,checksum,applied_at FROM schema_migrations ORDER BY version')).rows;
    assert.ok(installed.some(m => m.version === 2 && m.name === 'postgres_geography_snapshots'));
    const contender = new Repository({ ...options, applicationName: 'policy-geo-contender-' + runId });
    const contenderGeography = new GeographyRepository(contender);
    try {
      await contender.initialize();
      assert.deepEqual((await sql.query('SELECT version,name,checksum,applied_at FROM schema_migrations ORDER BY version')).rows, installed);
      await assert.rejects(() => contender.acquireRuntimeLock(error => lockLosses.push(error)), codeIs('runtime_unavailable'));
      await assert.rejects(() => contenderGeography.importDataset(dataset('contender')), codeIs('runtime_unavailable'));
      await repository.acquireRuntimeLock(error => lockLosses.push(error));
    } finally { await contender.close(); }
    await assert.rejects(() => contenderGeography.importDataset(d), codeIs('runtime_unavailable'));
  });

  it('same dataset ID and canonical content hash are idempotent; changed content cannot overwrite the snapshot', async () => {
    const d = dataset('idempotent');
    const first = await geography.importDataset(d);
    const replay = await geography.importDataset({ ...d, nodes: [...d.nodes].reverse(), sources: [...d.sources].reverse() });
    assert.equal(first.reused, false); assert.equal(replay.reused, true);
    assert.equal(first.datahash, replay.datahash); assert.equal(first.datahash, validateDataset(d).datahash);
    assert.match(first.datahash, /^[a-f0-9]{64}$/);
    await assert.rejects(() => geography.importDataset({ ...d, name: 'Different synthetic content' }), codeIs('idempotency_conflict'));
    assert.equal((await geography.summary(d.dataset_id)).dataset.datahash, first.datahash);
    assert.equal((await sql.query('SELECT count(*) AS count FROM geo_areas WHERE dataset_id = $1', [d.dataset_id])).rows[0].count, String(d.nodes.length));
  });

  it('snapshot activation/history keep the same node IDs isolated and composite FKs never borrow another snapshot parent', async () => {
    const { publication } = await publish();
    const a = dataset('history-a'); a.policy_links = [link(publication, 'gz-town-a')];
    await geography.importDataset(a);
    const b = dataset('history-b');
    b.nodes = b.nodes.filter(n => n.area_id !== 'conghua');
    Object.assign(b.nodes.find(n => n.area_id === 'gz-town-a'), { parent_id: 'zengcheng', county_name: '增城区', name: '新版测试镇' });
    b.policy_links = [link(publication, 'gz-town-a')];
    await geography.importDataset(b);
    assert.equal((await geography.summary()).dataset.dataset_id, b.dataset_id);
    assert.deepEqual((await geography.detail('gz-town-a', a.dataset_id)).breadcrumbs.map(n => n.area_id), ['province', 'guangzhou', 'conghua', 'gz-town-a']);
    assert.deepEqual((await geography.detail('gz-town-a')).breadcrumbs.map(n => n.area_id), ['province', 'guangzhou', 'zengcheng', 'gz-town-a']);
    await assert.rejects(() => sql.query('UPDATE geo_areas SET parent_id = $1 WHERE dataset_id = $2 AND area_id = $3', ['conghua', b.dataset_id, 'gz-town-a']), codeIs('23503'));
    await assert.rejects(() => sql.query('UPDATE geo_sources SET area_id = $1 WHERE dataset_id = $2 AND source_id = $3', ['conghua', b.dataset_id, 'checked']), codeIs('23503'));
    await assert.rejects(() => sql.query('UPDATE geo_policy_links SET area_id = $1 WHERE dataset_id = $2', ['conghua', b.dataset_id]), codeIs('23503'));
    assert.equal((await geography.importDataset(a)).reused, true);
    assert.equal((await geography.summary()).dataset.dataset_id, a.dataset_id);
    assert.equal((await geography.detail('gz-town-a', b.dataset_id)).node.parent_id, 'zengcheng');
    assert.equal((await sql.query('SELECT count(*) AS count FROM geo_datasets WHERE active')).rows[0].count, '1');
  });

  it('default listing returns the three imported cities, not fabricated 21 cities or a hard-coded expected count', async () => {
    const d = dataset('cities'); await geography.importDataset(d);
    const page = await geography.list({});
    assert.equal(page.total, 3); assert.equal(page.items.length, 3);
    assert.deepEqual(page.items.map(n => n.area_id).sort(), ['dongguan', 'guangzhou', 'zhongshan']);
    assert.ok(page.items.every(n => n.level === 2 && n.is_administrative));
    const summary = await geography.summary();
    assert.equal(summary.counts.city, 3); assert.equal(summary.expected.city, 21);
    assert.equal(summary.coverage.registry.status, 'partial'); assert.equal(summary.coverage.registry.missing_by_level.city, 18);
  });

  it('summary separates incomplete registry, registered/checked sources and current real-public policy research', async () => {
    const baseline = (await geography.summary()).coverage.research.public_policy_items;
    const { publication } = await publish([policy(), policy({ title: 'Second fake policy' })]);
    await publish([policy()], 'demo'); await publish([policy()], 'real', false);
    const d = dataset('dimensions'); d.policy_links = [link(publication, 'guangzhou')]; await geography.importDataset(d);
    const summary = await geography.summary();
    assert.equal(summary.counts.city, 3); assert.equal(summary.coverage.registry.missing_by_level.county, 120);
    assert.deepEqual(summary.coverage.sources, { nodes_with_sources: 2, source_count: 3, checked_sources: 1, unmatched_sources: 1, administrative_by_level: {
      1: { administrative_nodes: 1, nodes_with_registered_sources: 0, nodes_without_registered_sources: 1 },
      2: { administrative_nodes: 3, nodes_with_registered_sources: 1, nodes_without_registered_sources: 2 },
      3: { administrative_nodes: 2, nodes_with_registered_sources: 0, nodes_without_registered_sources: 2 },
      4: { administrative_nodes: 4, nodes_with_registered_sources: 1, nodes_without_registered_sources: 3 }
    } });
    assert.equal(summary.coverage.research.public_policy_items, baseline + 2, 'Demo and private real research do not count as public policy items.');
    assert.equal(summary.coverage.research.context_areas, 1); assert.equal(summary.coverage.research.local_policy_items, 0);
    assert.match(summary.coverage.research.notice, /独立维度/);
    const gz = summary.cities.find(n => n.area_id === 'guangzhou');
    assert.equal(gz.actual.county, 2); assert.equal(gz.actual.township, 2); assert.equal(gz.source_count, 1); assert.equal(gz.context_policy_count, 1);
    assert.equal(summary.cities.find(n => n.area_id === 'dongguan').actual.township, 1);
  });

  it('detail exposes correct breadcrumbs, recorded source verification and only public allowlisted policy-link fields', async () => {
    const { publication } = await publish([policy({ region: '东莞市' })]);
    const d = dataset('detail'); d.policy_links = [link(publication, 'changan', 'explicit_applicability', 'subnational')]; await geography.importDataset(d);
    const detail = await geography.detail('changan');
    assert.deepEqual(detail.breadcrumbs.map(n => n.area_id), ['province', 'dongguan', 'changan']);
    assert.equal(detail.node.parent_id, 'dongguan'); assert.equal(detail.node.public_policy_item_count, 1); assert.equal(detail.node.source_count, 1);
    assert.deepEqual(detail.sources, [d.sources[0]]);
    assert.equal(detail.sources[0].http_status, 200); assert.equal(detail.sources[0].checked_at, d.sources[0].checked_at);
    assert.equal(detail.policy_links[0].policy_id, publication.policies[0].policy_id);
    assert.deepEqual(Object.keys(detail.policy_links[0]).sort(), ['public_id', 'policy_id', 'area_id', 'relation', 'applicability_kind', 'evidence', 'title', 'region', 'summary', 'origin'].sort());
    assert.equal(detail.policy_links[0].origin, 'real');
    assert.equal((await geography.summary()).coverage.research.local_policy_items, 1);
    assert.deepEqual((await geography.detail('gz-town-a')).breadcrumbs.map(n => n.area_id), ['province', 'guangzhou', 'conghua', 'gz-town-a']);
    await assert.rejects(() => geography.detail('missing'), codeIs('not_found'));
    await assert.rejects(() => geography.detail('changan', 'missing-dataset'), codeIs('not_found'));
  });

  it('same names under different parents remain distinct; non-administrative functional units do not inflate administrative counts', async () => {
    const d = dataset('nonadmin'); await geography.importDataset(d);
    const same = await geography.list({ query: '同名测试镇' });
    assert.equal(same.total, 2); assert.deepEqual(same.items.map(n => n.parent_id).sort(), ['conghua', 'zengcheng']);
    const all = await geography.list({ level: 4 }); const administrative = await geography.list({ level: 4, administrative_only: true });
    assert.equal(all.total, 5); assert.equal(administrative.total, 4);
    assert.ok(administrative.items.every(n => n.area_id !== 'functional'));
    const detail = await geography.detail('zengcheng');
    assert.equal(detail.children_summary.total, 2); assert.equal(detail.children_summary.township, 1); assert.equal(detail.children_summary.non_admin, 1);
    const summary = await geography.summary(); assert.equal(summary.counts.township, 4); assert.equal(summary.counts.non_admin, 1);
  });

  it('national city research-context links do not inherit to towns or turn into local applicability', async () => {
    const { publication } = await publish();
    const d = dataset('national'); d.policy_links = [link(publication, 'dongguan')]; await geography.importDataset(d);
    const city = await geography.detail('dongguan'); const town = await geography.detail('changan');
    assert.equal(city.policy_links.length, 1); assert.equal(city.policy_links[0].relation, 'research_context'); assert.equal(city.policy_links[0].applicability_kind, 'national');
    assert.deepEqual(town.policy_links, []); assert.equal(town.node.public_policy_item_count, 0);
    assert.equal((await geography.list({ parent_id: 'dongguan' })).items[0].area_id, 'changan');
    assert.equal((await geography.list({ parent_id: 'dongguan' })).items[0].level, 4, 'Dongguan city-to-town level 2->4 is legal, without an invented county.');
    const summary = await geography.summary(); assert.equal(summary.coverage.research.context_areas, 1); assert.equal(summary.coverage.research.local_policy_items, 0);
  });

  it('republishing a different policy at the same public position invalidates old snapshot links, including after idempotent reimport', async () => {
    const published = await publish(); const oldPolicy = published.publication.policies[0];
    const d = dataset('republish'); d.policy_links = [link(published.publication, 'guangzhou')]; await geography.importDataset(d);
    assert.equal((await geography.detail('guangzhou')).policy_links.length, 1);
    await repository.updateResearch(published.id, { result: { ...published.result, policies: [policy({ summary: 'CHANGED synthetic policy body at the same array position' })] } });
    const replacement = await repository.publishResearch(published.user, published.id);
    assert.equal(replacement.public_id, published.publication.public_id); assert.equal(replacement.policies[0].policy_id, oldPolicy.policy_id);
    assert.notDeepEqual(replacement.policies[0], oldPolicy);
    assert.equal((await geography.importDataset(d)).reused, true);
    assert.deepEqual((await geography.detail('guangzhou')).policy_links, []);
    assert.equal((await geography.list({ area_id: 'guangzhou' })).items[0].public_policy_item_count, 0);
    assert.equal((await geography.summary()).coverage.research.context_areas, 0);
    assert.deepEqual((await sql.query('SELECT policy_snapshot FROM geo_policy_links WHERE dataset_id = $1', [d.dataset_id])).rows[0].policy_snapshot, oldPolicy, 'Idempotent import must not silently rebind stale evidence.');
  });

  it('pagination stays one row per node and query metacharacters/quotes are literal, not wildcard or injection syntax', async () => {
    const d = dataset('paging'); const marker = 'geosearch' + runId.replaceAll('-', '');
    const backslash = String.fromCharCode(92);
    const suffixes = ['%Alpha', 'XAlpha', '_Beta', 'XBeta', '!Gamma', 'Gamma', backslash + 'Delta', 'Delta', "' OR 1=1 --"];
    suffixes.forEach((suffix, index) => { d.nodes[index].aliases = [marker + suffix]; });
    d.sources.push(source('extra-checked-area', 'changan'));
    await geography.importDataset(d);
    for (const [suffix, index] of [['%', 0], ['_', 2], ['!', 4], [backslash, 6], ["' OR 1=1 --", 8]]) {
      const page = await geography.list({ query: marker + suffix });
      assert.equal(page.total, 1, 'Literal query must not broaden matches.'); assert.deepEqual(page.items.map(n => n.area_id), [d.nodes[index].area_id]);
    }
    assert.equal((await geography.list({ query: '  ' + marker.toUpperCase() + '%  ' })).total, 1);
    const full = await geography.list({ query: marker }); const seen = [];
    assert.equal(full.total, 9);
    for (let offset = 0; offset < full.total; offset += 2) {
      const page = await geography.list({ query: marker, limit: 2, offset }); seen.push(...page.items.map(n => n.area_id));
      assert.equal(page.total, 9); assert.equal(page.next_offset, offset + 2 < 9 ? offset + 2 : null);
    }
    assert.deepEqual(seen, full.items.map(n => n.area_id)); assert.equal(new Set(seen).size, 9);
    assert.equal((await geography.list({ area_id: 'changan' })).items[0].source_count, 2);
    const beyond = await geography.list({ query: marker, limit: 2, offset: 20 }); assert.deepEqual(beyond.items, []); assert.equal(beyond.total, 9); assert.equal(beyond.next_offset, null);
    for (const query of [{ limit: 0 }, { limit: 201 }, { offset: -1 }, { offset: Number.MAX_SAFE_INTEGER }, { level: 5 }, { administrative_only: 'true' }]) await assert.rejects(() => geography.list(query), codeIs('invalid_input'));
  });

  it('only existing real-public positional policy identities can link; demo/private/missing/mismatched links roll back completely', async () => {
    const real = await publish(); const demo = await publish([policy()], 'demo'); const privateOnly = await publish([policy()], 'real', false);
    const active = (await geography.summary()).dataset.dataset_id;
    const privatePublicId = 'pub-' + privateOnly.id;
    const candidates = [link(demo.publication, 'guangzhou'),
      { ...link(real.publication, 'guangzhou'), public_id: privatePublicId, policy_id: 'pub-policy-' + privatePublicId + '-0' },
      { ...link(real.publication, 'guangzhou'), policy_id: 'pub-policy-' + real.publication.public_id + '-999' },
      { ...link(real.publication, 'guangzhou'), public_id: 'pub-missing-' + runId },
      { ...link(real.publication, 'guangzhou'), policy_id: 'private-fixture' }];
    for (const candidate of candidates) {
      const d = dataset('bad-link'); d.policy_links = [candidate];
      await assert.rejects(() => geography.importDataset(d), codeIs('invalid_input'));
      for (const table of ['geo_datasets', 'geo_areas', 'geo_sources', 'geo_policy_links']) assert.equal((await sql.query('SELECT count(*) AS count FROM ' + table + ' WHERE dataset_id = $1', [d.dataset_id])).rows[0].count, '0');
      assert.equal((await geography.summary()).dataset.dataset_id, active, 'Failed imports must not change active snapshot.');
    }
    const d = dataset('unpublished'); d.policy_links = [link(real.publication, 'guangzhou')]; await geography.importDataset(d);
    assert.equal((await geography.detail('guangzhou')).policy_links.length, 1);
    await repository.unpublishResearch(real.user, real.id);
    assert.deepEqual((await geography.detail('guangzhou')).policy_links, []);
    assert.equal((await sql.query('SELECT count(*) AS count FROM geo_policy_links WHERE dataset_id = $1', [d.dataset_id])).rows[0].count, '0');
  });
});
