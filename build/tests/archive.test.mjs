import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ArchiveStore, DEFAULT_ARCHIVE_CONFIG, ARCHIVE_NOTICE } from '../dist/maintenance/archive.js';
import { SOURCE_ARCHIVE_SQL } from '../dist/maintenance/archive-schema.js';

const hash = b => createHash('sha256').update(b).digest('hex');
const config = extra => ({ ...DEFAULT_ARCHIVE_CONFIG, max_total_bytes: 20, max_document_bytes: 20, ...extra });
const invalid = e => e?.code === 'invalid_input';
// A small SQL recorder, never a PG client. It models retained rows to exercise observable behavior.
class MemoryRepository {
  sources = new Map(); archives = new Map(); calls = []; reads = 0; writes = 0; tick = 0; locked = true;
  add(id = 'source-a', extra = {}) { const s = { source_id: id, url: 'https://fixture.gov.cn/' + id, raw_sha256: null, lease_token: null, lease_until: null, last_http_status: 200, error_code: null, objective: 'PRIVATE', user_id: 'PRIVATE', ...extra }; this.sources.set(id, s); return s; }
  result(id, text = 'AAAAA', extra = {}) { const s = this.sources.get(id), b = Buffer.from(text); s.raw_sha256 = hash(b); s.last_http_status = extra.status ?? 200; return { requested_url: s.url, final_url: s.url, status: 200, raw_sha256: hash(b), raw_body: b, content_type: 'text/plain', title: 'captured title', ...extra }; }
  key(id, sha) { return id + ':' + sha; }
  ordered(rows) { return rows.sort((a,b) => b.last_seen.localeCompare(a.last_seen) || b.first_seen.localeCompare(a.first_seen) || b.sha256.localeCompare(a.sha256)); }
  async readGeography(fn) { this.reads++; return fn(this); }
  async writeGeography(fn) { if (!this.locked) throw Object.assign(Error('runtime lock required'), { code: 'runtime_unavailable' }); this.writes++; const snapshot = new Map([...this.archives].map(([k,v]) => [k, { ...v }])); try { return await fn(this); } catch (e) { this.archives = snapshot; throw e; } }
  async query(sql, p = []) {
    this.calls.push({ sql, p }); const out = rows => ({ rows, rowCount: rows.length });
    const values = () => [...this.archives.values()], lookup = () => this.archives.get(this.key(p[0],p[1]));
    if (sql.startsWith('SELECT pg_advisory')) return out([]);
    if (sql.includes('FROM maintenance_sources')) return out(this.sources.has(p[0]) ? [{ ...this.sources.get(p[0]) }] : []);
    if (sql.startsWith('INSERT INTO maintenance_source_archives')) { const stamp = new Date(1700000000000 + ++this.tick).toISOString(); const r = { source_id:p[0], sha256:p[1], source_url:p[2], final_url:p[3], content_type:p[4], title:p[5], bytes:Buffer.from(p[6]), first_seen:stamp, last_seen:stamp }; this.archives.set(this.key(p[0],p[1]),r); return out([]); }
    if (sql.startsWith('UPDATE maintenance_source_archives')) { lookup().last_seen = new Date(1700000000000 + ++this.tick).toISOString(); return out([]); }
    if (sql.startsWith('DELETE FROM maintenance_source_archives a USING')) { const rows = this.ordered(values().filter(r => r.source_id === p[0])); rows.sort((a,b) => Number(b.sha256 === p[1])-Number(a.sha256 === p[1])); const victims = rows.slice(p[2]); for (const r of victims) this.archives.delete(this.key(r.source_id,r.sha256)); return out(victims); }
    if (sql.startsWith('DELETE FROM maintenance_source_archives WHERE')) { this.archives.delete(this.key(p[0],p[1])); return out([]); }
    if (sql.includes('row_number() OVER')) { const ranks = new Map(); for (const r of this.ordered(values())) { const n = (ranks.get(r.source_id) ?? 0)+1; ranks.set(r.source_id,n); r.rank = n; } return out(values().filter(r => r.source_id !== p[0] || r.sha256 !== p[1]).sort((a,b) => Number(a.rank===1)-Number(b.rank===1) || a.last_seen.localeCompare(b.last_seen) || a.source_id.localeCompare(b.source_id) || a.sha256.localeCompare(b.sha256)).map(r => ({ ...r, byte_count:r.bytes.length }))); }
    if (sql.includes('SUM(octet_length(bytes))')) return out([{ stored_versions:values().length, total_bytes:values().reduce((n,r)=>n+r.bytes.length,0) }]);
    if (sql.startsWith('SELECT octet_length')) return out(lookup() ? [{ byte_count:lookup().bytes.length }] : []);
    if (sql.startsWith('SELECT sha256,source_url')) return out(this.ordered(values().filter(r => r.source_id === p[0])).slice(0,p[1]).map(r => ({ ...r, byte_count:r.bytes.length })));
    if (sql.startsWith('SELECT bytes,content_type')) return out(lookup() && lookup().bytes.length >= 1 && lookup().bytes.length <= p[2] ? [{ ...lookup() }] : []);
    throw Error('Unexpected mock SQL: ' + sql);
  }
}
const fixture = () => { const repo = new MemoryRepository(); repo.add(); return { repo, store:new ArchiveStore(repo), id:'source-a' }; };

it('defaults and SQL enforce bounded real payload retention without historical completeness claims', () => {
  assert.deepEqual(DEFAULT_ARCHIVE_CONFIG,{enabled:true,max_total_bytes:67108864,max_versions_per_source:2,max_document_bytes:3145728});
  assert.match(SOURCE_ARCHIVE_SQL,/ON DELETE CASCADE/); assert.match(SOURCE_ARCHIVE_SQL,/octet_length\(bytes\) <= 3145728/); assert.match(SOURCE_ARCHIVE_SQL,/PRIMARY KEY \(source_id, sha256\)/);
  assert.match(ARCHIVE_NOTICE,/不是政策数/); assert.match(ARCHIVE_NOTICE,/不能恢复/);
});
it('disabled, failure, missing and oversize paths do not write; invalid config cannot raise hard caps', async () => {
  const {repo,store,id}=fixture(), r=repo.result(id);
  assert.equal((await store.record(id,r,config({enabled:false}))).state,'disabled');
  assert.equal((await store.record(id,{...r,status:503},config())).state,'skipped_failed');
  assert.equal((await store.record(id,{...r,raw_body:undefined},config())).state,'missing_body');
  assert.equal((await store.record(id,r,config({max_document_bytes:4}))).state,'too_large');
  assert.equal((await store.record(id,r,config({max_total_bytes:4}))).state,'too_large');
  for(const extra of [{enabled:1},{max_total_bytes:268435457},{max_document_bytes:3145729},{max_versions_per_source:11},{max_total_bytes:0},{max_versions_per_source:NaN}]) await assert.rejects(()=>store.record(id,r,config(extra)),invalid);
  assert.equal(repo.writes,0);
});
it('rejects serialized bodies, wrong digests, URL credentials and header injection before any write', async () => {
  const {repo,store,id}=fixture(),r=repo.result(id);
  for(const extra of [{raw_body:r.raw_body.toString('base64')},{raw_body:{type:'Buffer',data:[1]}},{raw_body:new Uint8Array([1])},{raw_sha256:'0'.repeat(64)},{final_url:'https://u:p@fixture.gov.cn/'},{requested_url:'http://127.0.0.1/'},{content_type:'text/html\r\nX: bad'},{status:99.5}]) await assert.rejects(()=>store.record(id,{...r,...extra},config()),invalid);
  assert.equal(repo.writes,0);
});
it('requires runtime lock and exact registered source, current digest, completed lease and status', async () => {
  const {repo,store,id}=fixture(),r=repo.result(id); repo.locked=false;
  await assert.rejects(()=>store.record(id,r,config()),e=>e.code==='runtime_unavailable');repo.locked=true;
  for(let n=0;n<99;n++) assert.equal((await store.record('wrong-'+n,r,config())).state,'stale');
  for(const extra of [{url:r.requested_url+'?x=1'},{raw_sha256:'0'.repeat(64)},{lease_token:'newer'},{lease_until:new Date()},{last_http_status:304}]) { const original={...repo.sources.get(id)};Object.assign(repo.sources.get(id),extra);assert.equal((await store.record(id,r,config())).state,'stale');repo.sources.set(id,original); }
  assert.equal(repo.archives.size,0);assert.ok(repo.calls.some(c=>c.sql.includes('pg_advisory_xact_lock')&&c.p[1]===43));
});
it('stores captured bytes once; reuse changes last_seen only and copies bytes before awaiting', async () => {
  const {repo,store,id}=fixture(),r=repo.result(id), original=Buffer.from(r.raw_body);
  const pending=store.record(id,r,config());r.raw_body.fill(0);r.final_url='https://changed.gov.cn/';const stored=await pending;assert.equal(stored.state,'stored');
  const before=(await store.list(id)).items[0];const next=repo.result(id,original.toString(),{title:'new title',final_url:'https://new.gov.cn/path'});
  assert.equal((await store.record(id,next,config())).state,'reused');const after=(await store.list(id)).items[0];
  assert.equal(after.first_seen,before.first_seen);assert.notEqual(after.last_seen,before.last_seen);assert.equal(after.title,before.title);assert.equal(after.final_url,before.final_url);assert.deepEqual((await store.get(id,stored.sha256)).bytes,original);assert.equal(repo.archives.size,1);
});
it('304 looks up only the committed source digest and never fabricates a response body', async () => {
  const {repo,store,id}=fixture(),r=repo.result(id);repo.sources.get(id).last_http_status=304;const n={...r,status:304,raw_sha256:null,raw_body:Buffer.from('invented')};
  assert.equal((await store.record(id,n,config())).state,'not_modified_missing');assert.equal(repo.archives.size,0);
  repo.sources.get(id).last_http_status=200;await store.record(id,r,config());repo.sources.get(id).last_http_status=304;
  assert.equal((await store.record(id,n,config())).state,'not_modified_reused');assert.deepEqual((await store.get(id,r.raw_sha256)).bytes,r.raw_body);
  assert.equal((await store.record(id,{...r,status:500},config())).state,'skipped_failed');assert.equal(repo.archives.size,1);
});
it('retains latest two source versions and evicts A after capturing A B C', async () => {
  const {repo,store,id}=fixture();const a=await store.record(id,repo.result(id,'AAAAA'),config());await store.record(id,repo.result(id,'BBBBB'),config());const c=await store.record(id,repo.result(id,'CCCCC'),config());
  assert.equal(c.evicted_versions,1);assert.equal((await store.list(id)).items.length,2);await assert.rejects(()=>store.get(id,a.sha256),e=>e.code==='not_found');assert.equal((await store.summary()).total_bytes,10);
});
it('global payload cap favors latest observed source versions and protects just captured bytes', async () => {
  const {repo,store,id}=fixture();repo.add('source-b');const a=await store.record(id,repo.result(id,'AAAAA'),config());await store.record(id,repo.result(id,'BBBBB'),config());const c=await store.record('source-b',repo.result('source-b','CCCCC'),config({max_total_bytes:10}));
  assert.equal(c.evicted_versions,1);await assert.rejects(()=>store.get(id,a.sha256),e=>e.code==='not_found');assert.equal((await store.summary()).total_bytes,10);
  const d=await store.record('source-b',repo.result('source-b','DDDDD'),config({max_total_bytes:5}));assert.equal(d.evicted_versions,2);assert.deepEqual((await store.get('source-b',d.sha256)).bytes,Buffer.from('DDDDD'));
});
it('list and summary project metadata only; exact source/hash get validates bytes on every read', async () => {
  const {repo,store,id}=fixture(),r=repo.result(id);await store.record(id,r,config());const list=await store.list(id);const summary=await store.summary();
  assert.deepEqual(Object.keys(summary).sort(),['notice','stored_versions','total_bytes']);assert.equal(summary.stored_versions,1);assert.equal(typeof list.items[0].bytes,'number');assert.ok(!JSON.stringify(list).includes('PRIVATE'));assert.ok(!Object.keys(list.items[0]).includes('raw_body'));
  assert.deepEqual(Object.keys(list.items[0]).sort(),['bytes','content_type','final_url','first_seen','last_seen','sha256','source_url','title']);
  for(const limit of [0,11,1.5,NaN]) await assert.rejects(()=>store.list(id,limit),invalid);for(const sha of ['../file',r.raw_sha256.toUpperCase(),'a'.repeat(63)]) await assert.rejects(()=>store.get(id,sha),invalid);
  await assert.rejects(()=>store.get('source-b',r.raw_sha256),e=>e.code==='not_found');repo.archives.get(repo.key(id,r.raw_sha256)).bytes=Buffer.from('WRONG');await assert.rejects(()=>store.get(id,r.raw_sha256),e=>e.code==='invalid_state');
  assert.ok(repo.calls.filter(c=>c.sql.startsWith('SELECT sha256,')).every(c=>!c.sql.includes('SELECT *')));
});
it('configured limits below a retained payload reject reuse without evicting or rewriting it', async () => {
  const {repo,store,id}=fixture(),r=repo.result(id);await store.record(id,r,config());const before=(await store.list(id)).items;repo.sources.get(id).last_http_status=304;
  assert.equal((await store.record(id,{...r,status:304,raw_body:undefined},config({max_total_bytes:4}))).state,'too_large');assert.deepEqual((await store.list(id)).items,before);assert.equal(repo.archives.size,1);
});
