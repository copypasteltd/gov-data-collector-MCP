import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GeographyRepository, validateDataset } from '../dist/storage/geography.js';
import { Repository } from '../dist/storage/repository.js';
import { GEOGRAPHY_SQL } from '../dist/storage/geography-schema.js';
import { MIGRATIONS } from '../dist/storage/schema.js';
import { AppError } from '../dist/domain/errors.js';

const expected = { province: 1,city: 21,county: 122,township: 1609,town: 1110,rural_township: 4,ethnic_township: 7,street: 488 };
const ev = { url: 'https://example.invalid/official',title: 'Synthetic fixture only',sha256: null,as_of: '2025',locator: null };
const node = (area_id,parent_id,name,level,kind,extra = {}) => ({ area_id,parent_id,name,level,kind,is_administrative: true,city_name: null,county_name: null,service_code: null,aliases: [],verification: 'official_annual',evidence: [ev],gaps: [],...extra });
const source = (area_id = 'county') => ({ source_id: 'source',area_id,name: 'Observed source',kind: 'service_directory',url: 'https://example.invalid/source',discovered_from: 'https://example.invalid/directory',check_status: 'official_link_observed',http_status: null,title: null,checked_at: null,service_code: null,gaps: [] });
const link = (area_id = 'city',relation = 'research_context',applicability_kind = 'national') => ({ public_id: 'pub-a',policy_id: 'pub-policy-pub-a-0',area_id,relation,applicability_kind,evidence: 'Explicit synthetic relation evidence, not a title match.' });
function dataset(extra = {}) {
  return { dataset_id: 'synthetic-only',name: 'Synthetic topology, not a real registry',as_of: '2025',fetched_at: '2026-12-01T00:00:00Z',authority: 'Unit test fixture',source_url: ev.url,expected: { ...expected },status: 'partial',summary: { city_expected: { city: { county: 1,township: 1,town: 1,rural_township: 0,ethnic_township: 0,street: 0 } } },evidence: [ev],gaps: ['Fixture is intentionally incomplete'],
    nodes: [node('province',null,'广东省',1,'province'),node('city','province','广州市',2,'city'),node('county','city','测试区',3,'district'),node('town','county','测试镇',4,'town')],sources: [],policy_links: [],...extra };
}
const invalid = fn => assert.throws(fn,error => error instanceof AppError && error.code === 'invalid_input');
const invalidAsync = fn => assert.rejects(fn,error => error instanceof AppError && error.code === 'invalid_input');
function metadata(d) { const { nodes,sources,policy_links,...result } = d; return result; }
function fakeRepository(answer) {
  const calls = [],modes = [];
  const client = { query: async (sql,args = []) => { calls.push({ sql,args }); const result = await answer(sql,args,calls); return { rows: result ?? [],rowCount: result?.length ?? 0 }; } };
  return { calls,modes,readGeography: async fn => { modes.push('snapshot'); return fn(client); },writeGeography: async fn => { modes.push('write'); return fn(client); } };
}
function selection(d) { return { dataset_id: d.dataset_id,datahash: validateDataset(d).datahash,metadata: metadata(d),active: true }; }

// Exhaustive permutations exercise hashing/order invariants without a new PBT dependency.
function* permutations(items) {
  if (!items.length) { yield []; return; }
  for (let index = 0; index < items.length; index++) for (const rest of permutations(items.filter((_,i) => i !== index))) yield [items[index],...rest];
}

test('partial registry retains null codes and separates administrative kinds and non-admin units', () => {
  const d = dataset(); d.nodes.push(node('functional','county','功能区',4,'functional_area',{ is_administrative: false }));
  const result = validateDataset(d);
  assert.deepEqual(result.counts,{ province: 1,city: 1,county: 1,township: 1,town: 1,rural_township: 0,ethnic_township: 0,street: 0,non_admin: 1 });
  assert.equal(result.missing_by_level.county,121); assert.equal(result.missing_by_level.township,1608);
  assert.equal(result.excess_by_level.county,0);
  assert.equal(result.dataset.nodes[0].service_code,null); assert.match(result.datahash,/^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(result,'coverage_ratio'),false);
  assert.deepEqual(d,dataset({ nodes: d.nodes }));
});

test('all node-order permutations preserve content hash and produce parent-before-child inserts', () => {
  const d = dataset(),hash = validateDataset(d).datahash;
  for (const nodes of permutations(d.nodes)) {
    const result = validateDataset({ ...d,nodes }); assert.equal(result.datahash,hash);
    const order = result.ordered_nodes.map(item => item.area_id);
    for (const item of nodes) if (item.parent_id !== null) assert.ok(order.indexOf(item.parent_id) < order.indexOf(item.area_id));
  }
  assert.notEqual(validateDataset({ ...d,name: 'Changed' }).datahash,hash);
});

test('duplicate identities/codes, orphan/self/cyclic/inverted topology and kind mismatches fail', () => {
  const mutations = [
    d => d.nodes.push({ ...d.nodes[0] }),
    d => { d.nodes[1].service_code = 'opaque-source-code'; d.nodes[2].service_code = 'opaque-source-code'; },
    d => { d.nodes[3].parent_id = 'missing'; },
    d => { d.nodes[3].parent_id = 'town'; },
    d => { d.nodes[1].parent_id = 'county'; },
    d => { d.nodes[2].level = 4; d.nodes[2].kind = 'town'; },
    d => { d.nodes[2].kind = 'province'; },
    d => { d.nodes[2].is_administrative = false; },
    d => { d.nodes[3].parent_id = null; },
    d => { d.nodes.push(node('province2',null,'第二省',1,'province')); },
  ];
  for (const mutate of mutations) { const d = dataset(); mutate(d); invalid(() => validateDataset(d)); }
});

test('Dongguan and Zhongshan permit city-to-township edges but other cities do not', () => {
  for (const name of ['东莞市','中山市','广州市']) {
    const d = dataset(); d.nodes[1].name = name; d.nodes[3].parent_id = 'city';
    if (name === '广州市') invalid(() => validateDataset(d)); else assert.equal(validateDataset(d).counts.township,1);
  }
});

test('reconciled requires exact all-level expectations; Guangdong anchors cannot be reduced to the fixture', () => {
  const d = dataset({ status: 'reconciled' }); invalid(() => validateDataset(d));
  const actual = { province: 1,city: 1,county: 1,township: 1,town: 1,rural_township: 0,ethnic_township: 0,street: 0 };
  d.expected = actual; invalid(() => validateDataset(d));
  d.nodes[0].name = '合成测试省'; assert.equal(validateDataset(d).dataset.status,'reconciled');
  d.expected.street = 1; invalid(() => validateDataset(d));
  d.expected = actual; d.summary.city_expected.city.county = 2; invalid(() => validateDataset(d));
});

test('complete synthetic Guangdong topology must match county122 and all1609 township subtypes exactly', () => {
  const d = dataset({ status: 'reconciled',summary: {},gaps: [] });
  d.nodes = [node('p',null,'广东省',1,'province')];
  for (let i = 0; i < 21; i++) d.nodes.push(node('c' + i,'p','合成市' + i,2,'city'));
  for (let i = 0; i < 122; i++) d.nodes.push(node('x' + i,'c' + (i % 21),'合成县' + i,3,'county'));
  const kinds = [['town',1110],['township',4],['ethnic_township',7],['street',488]];
  let index = 0;
  for (const [kind,count] of kinds) for (let i = 0; i < count; i++) d.nodes.push(node('t' + index,'x' + (index++ % 122),'合成乡级' + index,4,kind));
  assert.equal(validateDataset(d).counts.township,1609);
  d.nodes[d.nodes.length - 1].kind = 'town'; invalid(() => validateDataset(d));
  d.nodes[d.nodes.length - 1].kind = 'street';
  d.as_of = '2024-12-31'; d.expected = { ...expected,township: 1613,town: 1112,street: 490 };
  for (let i = 0; i < 4; i++) d.nodes.push(node('historical' + i,'x0','合成历史节点' + i,4,i < 2 ? 'town' : 'street'));
  assert.equal(validateDataset(d).counts.township,1613);
});

test('source identities, source/link orphans, HTTP evidence, unsafe URLs and blank policy evidence fail', () => {
  for (const mutate of [
    d => { d.sources = [source(),source()]; },
    d => { d.sources = [source('missing')]; },
    d => { d.sources = [{ ...source(),check_status: 'http_checked' }]; },
    d => { d.sources = [{ ...source(),url: 'javascript:alert(1)' }]; },
    d => { d.policy_links = [link('missing')]; },
    d => { d.policy_links = [link(),link()]; },
    d => { d.policy_links = [{ ...link(),evidence: '   ' }]; },
    d => { d.summary.loop = d.summary; },
    d => { d.summary.nan = NaN; },
  ]) { const d = dataset(); mutate(d); invalid(() => validateDataset(d)); }
  const d = dataset({ sources: [{ ...source(),area_id: null,check_status: 'unmatched' }] });
  assert.equal(validateDataset(d).dataset.sources[0].area_id,null);
});

test('service codes preserve exact source values and require same-area same-code provenance', () => {
  const d = dataset(),opaque = '440000123456789_service'; d.nodes[2].service_code = opaque;
  invalid(() => validateDataset(d));
  d.sources = [{ ...source(),service_code: opaque }];
  assert.equal(validateDataset(d).dataset.nodes[2].service_code,opaque);
  d.sources[0].area_id = 'city'; invalid(() => validateDataset(d));
});

test('migration one bytes remain unchanged and migration two declares four snapshot-safe tables', () => {
  assert.equal(createHash('sha256').update(MIGRATIONS[0].sql).digest('hex'),'0686583c5dd5a9bf41209bff31783fa2454e085d18583c0db2df6659bb26b6be');
  assert.equal(MIGRATIONS[1].sql,GEOGRAPHY_SQL);
  assert.equal((GEOGRAPHY_SQL.match(/CREATE TABLE /g) ?? []).length,4);
  assert.match(GEOGRAPHY_SQL,/FOREIGN KEY \(dataset_id, parent_id\) REFERENCES geo_areas\(dataset_id, area_id\)/);
  assert.match(GEOGRAPHY_SQL,/public_id TEXT NOT NULL REFERENCES publications\(public_id\) ON DELETE CASCADE/);
  assert.match(GEOGRAPHY_SQL,/policy_snapshot JSONB NOT NULL/);
  assert.doesNotMatch(GEOGRAPHY_SQL,/service_code TEXT NOT NULL/);
});

test('repository public wrappers delegate to shared snapshot and runtime-lock-gated write modes', async () => {
  const calls = [],callback = async () => 123;
  const receiver = { transaction: (fn,mode) => { calls.push({ fn,mode }); return Promise.resolve(mode); } };
  assert.equal(await Repository.prototype.readGeography.call(receiver,callback),'snapshot');
  assert.equal(await Repository.prototype.writeGeography.call(receiver,callback),'write');
  assert.deepEqual(calls,[{ fn: callback,mode: 'snapshot' },{ fn: callback,mode: 'write' }]);
});

test('import validates in one write callback, inserts topologically, pins public JSON and activates last', async () => {
  const d = dataset({ sources: [source()],policy_links: [link()] }); d.nodes.reverse();
  const storedPolicy = { policy_id: link().policy_id,title: 'Already public',summary: 'Public content',region: null };
  const repo = fakeRepository(sql => sql.startsWith('SELECT policy FROM') ? [{ policy: storedPolicy }] : []);
  const result = await new GeographyRepository(repo).importDataset(d);
  assert.equal(result.reused,false); assert.equal(result.nodes,4); assert.equal(result.policy_links,1); assert.deepEqual(repo.modes,['write']);
  const insertNodes = repo.calls.filter(call => call.sql.startsWith('INSERT INTO geo_areas'));
  assert.deepEqual(insertNodes.map(call => call.args[1]),['province','city','county','town']);
  const metadataInsert = repo.calls.find(call => call.sql.startsWith('INSERT INTO geo_datasets'));
  const storedMetadata = JSON.parse(metadataInsert.args[2]); assert.equal(Object.hasOwn(storedMetadata,'nodes'),false); assert.equal(Object.hasOwn(storedMetadata,'sources'),false);
  const publicRead = repo.calls.find(call => call.sql.startsWith('SELECT policy FROM'));
  assert.match(publicRead.sql,/p.origin = 'real'/); assert.match(publicRead.sql,/item.policy->>'policy_id'/); assert.deepEqual(publicRead.args,[link().public_id,link().policy_id]);
  const pin = repo.calls.find(call => call.sql.startsWith('INSERT INTO geo_policy_links'));
  assert.deepEqual(JSON.parse(pin.args[7]),storedPolicy);
  assert.match(repo.calls.at(-1).sql,/SET active = TRUE/);
  assert.ok(repo.calls.some(call => /FOR SHARE/.test(call.sql)));
});

test('same-id same-hash import is reused without overwrites; changed content fails before insert', async () => {
  const d = dataset(),hash = validateDataset(d).datahash;
  const repo = fakeRepository(sql => sql.startsWith('SELECT datahash') ? [{ datahash: hash }] : []),geo = new GeographyRepository(repo);
  assert.equal((await geo.importDataset(d)).reused,true); assert.equal(repo.calls.some(call => /INSERT|DELETE/.test(call.sql)),false);
  await assert.rejects(() => geo.importDataset({ ...d,name: 'Changed' }),error => error instanceof AppError && error.code === 'idempotency_conflict');
  assert.equal(repo.calls.some(call => /INSERT|DELETE/.test(call.sql)),false);
});

test('invalid import and non-public or stale policy IDs cannot commit activation', async () => {
  const repo = fakeRepository(() => []),geo = new GeographyRepository(repo);
  await invalidAsync(() => geo.importDataset(dataset({ policy_links: [{ ...link(),evidence: '' }] })));
  assert.equal(repo.calls.length,0); assert.deepEqual(repo.modes,['write']);
  await invalidAsync(() => geo.importDataset(dataset({ policy_links: [link()] })));
  assert.equal(repo.calls.some(call => /SET active = TRUE/.test(call.sql)),false);
});

test('list uses one snapshot, bounded safe page args, literal query and no ancestor policy fanout', async () => {
  const d = dataset(),injection = "x' OR true --%_!";
  const repo = fakeRepository(sql => {
    if (sql.startsWith('SELECT dataset_id')) return [selection(d)];
    if (sql.includes('SELECT count(*) AS count FROM filtered')) return [{ count: '1' }];
    if (sql.includes('FROM filtered a ORDER BY')) return [{ ...d.nodes[2],child_count: '1',source_count: '0',public_policy_item_count: '0' }];
    return [];
  });
  const geo = new GeographyRepository(repo),page = await geo.list({ query: injection,limit: 1 });
  assert.deepEqual(repo.modes,['snapshot']); assert.equal(page.items[0].child_count,1); assert.equal(page.total,1); assert.equal(page.next_offset,null);
  const count = repo.calls.find(call => call.sql.includes('FROM filtered'));
  assert.equal(count.sql.includes(injection),false); assert.equal(count.args[3],"%x' OR true --!%!_!!%"); assert.equal(count.args[6],false);
  assert.match(count.sql,/p.policy = l.policy_snapshot/); assert.match(count.sql,/length\(btrim\(l.evidence\)\) > 0/);
  const pageCall = repo.calls.at(-1); assert.match(pageCall.sql,/l.area_id = a.area_id/); assert.match(pageCall.sql,/count\(DISTINCT \(l.public_id,l.policy_id\)\)/);
  await geo.list({}); assert.equal(repo.calls.at(-1).args[6],true);
  for (const query of [{ limit: 201 },{ offset: -1 },{ level: 5 },{ administrative_only: 'true' }]) await invalidAsync(() => geo.list(query));
});

test('summary separates registry/source/research and deduplicates policy across parent/child context', async () => {
  const d = dataset();
  const repo = fakeRepository(sql => {
    if (sql.startsWith('SELECT dataset_id')) return [selection(d)];
    if (sql.startsWith('SELECT count(*) AS count FROM (')) return [{ count: '3' }];
    if (sql.startsWith('SELECT * FROM geo_areas')) return d.nodes;
    if (sql.includes('count(DISTINCT area_id)')) return [{ source_count: '10',nodes_with_sources: '2',checked_sources: '1',unmatched_sources: '8' }];
    if (sql.includes('SELECT area_id, public_id')) return [link('city'),link('county'),link('county','explicit_applicability','subnational'),link('city','explicit_applicability','subnational')];
    if (sql.startsWith('SELECT area_id, count(*)')) return [{ area_id: 'county',count: '2' }];
    return [];
  });
  const summary = await new GeographyRepository(repo).summary();
  assert.deepEqual(repo.modes,['snapshot']); assert.equal(summary.dataset.nodes,undefined); assert.equal(summary.counts.county,1);
  assert.equal(summary.coverage.registry.missing_by_level.county,121); assert.equal(summary.coverage.sources.source_count,10);
  assert.equal(summary.coverage.research.public_policy_items,3); assert.equal(summary.coverage.research.context_areas,2); assert.equal(summary.coverage.research.local_policy_items,1);
  assert.equal(summary.cities[0].context_policy_count,1); assert.equal(summary.cities[0].source_count,2); assert.equal(summary.cities[0].actual.township,1);
  assert.equal(summary.cities[0].expected.county,1); assert.match(summary.coverage.research.notice,/不代表/);
});

test('detail bounds recursive breadcrumbs and only returns explicit real-public whitelist fields', async () => {
  const d = dataset(),rawSource = { ...source(),private_source_extra: 'do not return' };
  const repo = fakeRepository(sql => {
    if (sql.startsWith('SELECT dataset_id')) return [selection(d)];
    if (sql.includes('SELECT a.*,') && sql.includes('public_policy_item_count')) return [{ ...d.nodes[2],child_count: '1',source_count: '1',public_policy_item_count: '1',private_node_extra: 'do not return' }];
    if (sql.startsWith('WITH RECURSIVE')) return d.nodes.slice(0,3);
    if (sql.startsWith('SELECT is_administrative')) return [d.nodes[3]];
    if (sql.startsWith('SELECT * FROM geo_sources')) return [rawSource];
    if (sql.includes('SELECT public_id,policy_id,area_id')) return [{ ...link('county'),title: 'Public title',region: null,summary: 'Public summary',user_id: 'PRIVATE',research_id: 'PRIVATE',private_extra: true }];
    return [];
  });
  const detail = await new GeographyRepository(repo).detail('county');
  assert.deepEqual(repo.modes,['snapshot']); assert.deepEqual(detail.breadcrumbs.map(n => n.area_id),['province','city','county']); assert.equal(detail.children_summary.town,1);
  assert.equal(detail.node.private_node_extra,undefined); assert.equal(detail.sources[0].private_source_extra,undefined);
  assert.equal(detail.policy_links[0].user_id,undefined); assert.equal(detail.policy_links[0].research_id,undefined); assert.equal(detail.policy_links[0].origin,'real');
  const ancestry = repo.calls.find(call => call.sql.startsWith('WITH RECURSIVE')); assert.match(ancestry.sql,/child.depth < 15/); assert.match(ancestry.sql,/NOT parent.area_id = ANY\(child.path\)/);
  const linkRead = repo.calls.find(call => call.sql.includes('SELECT public_id,policy_id,area_id'));
  assert.match(linkRead.sql,/p.policy = l.policy_snapshot/); assert.match(linkRead.sql,/item.policy->>'policy_id'/); assert.match(linkRead.sql,/p.origin = 'real'/);
});

test('absent registry has honest partial metadata but still counts current real-public items', async () => {
  const repo = fakeRepository(sql => sql.startsWith('SELECT count(*)') ? [{ count: '2' }] : []),geo = new GeographyRepository(repo);
  const summary = await geo.summary(); assert.equal(summary.dataset,null); assert.equal(summary.coverage.registry.status,'partial'); assert.equal(summary.coverage.registry.missing_by_level,null); assert.equal(summary.coverage.research.public_policy_items,2);
  assert.deepEqual(await geo.list({}),{ items: [],total: 0,limit: 50,offset: 0,next_offset: null });
  await assert.rejects(() => geo.detail('missing'),error => error instanceof AppError && error.code === 'not_found');
  await assert.rejects(() => geo.summary('missing'),error => error instanceof AppError && error.code === 'not_found');
});

test('different-period annual reference does not become a missing township claim', async () => {
  const d = dataset({ as_of: '2026-12-02', summary: { expected_reference_as_of: '2025-12-31', missing_by_level: { township: 1 } } });
  const repo = fakeRepository(sql => {
    if (sql.startsWith('SELECT dataset_id')) return [selection(d)];
    if (sql.startsWith('SELECT count(*) AS count FROM (')) return [{ count: '0' }];
    if (sql.startsWith('SELECT * FROM geo_areas')) return d.nodes;
    if (sql.includes('count(DISTINCT area_id)')) return [{ source_count: '0',nodes_with_sources: '0',checked_sources: '0',unmatched_sources: '0' }];
    return [];
  });
  const summary = await new GeographyRepository(repo).summary();
  assert.equal(summary.coverage.registry.comparable,false);
  assert.equal(summary.coverage.registry.expected_as_of,'2025-12-31');
  assert.equal(summary.coverage.registry.missing_by_level,null);
  assert.equal(summary.coverage.registry.excess_by_level,null);
  assert.equal(summary.dataset.summary.missing_by_level,null);
  assert.match(summary.coverage.registry.comparison_notice,/时点不同/);
});
