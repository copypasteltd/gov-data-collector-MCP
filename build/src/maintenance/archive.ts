import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Repository } from '../storage/repository.js';
import { ADVISORY_NAMESPACE } from '../storage/schema.js';
import { AppError } from '../domain/errors.js';

export interface ArchiveConfig {
  enabled: boolean;
  max_total_bytes: number;
  max_versions_per_source: number;
  max_document_bytes: number;
}
export const DEFAULT_ARCHIVE_CONFIG: Readonly<ArchiveConfig> = Object.freeze({
  enabled: true, max_total_bytes: 64 * 1024 * 1024, max_versions_per_source: 2, max_document_bytes: 3 * 1024 * 1024,
});
export interface ArchiveReceipt {
  state: 'stored' | 'reused' | 'disabled' | 'missing_body' | 'not_modified_missing' | 'not_modified_reused' | 'skipped_failed' | 'too_large' | 'stale';
  sha256?: string; bytes?: number; evicted_versions?: number; notice: string;
}
export interface ArchiveResult {
  requested_url: string; final_url: string; status: number; raw_sha256: string | null;
  content_type: string | null; title?: string | null; raw_body?: Buffer;
}
export interface ArchiveMeta {
  sha256: string; source_url: string; final_url: string; content_type: string; title: string | null;
  bytes: number; first_seen: string; last_seen: string;
}
export const ARCHIVE_NOTICE = '原件仅按容量与版本上限有界留存；启用前、未捕获或已淘汰的历史不能恢复。原件版本数不是政策数；SHA-256仅校验字节一致性，不证明来源真实性、全文/OCR完整性或政策效力。';
const MAX_DOCUMENT_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const ARCHIVE_LOCK_KEY = 43; // Separate from maintenance/discovery locks; serializes the global payload budget.
type Row = Record<string, any>;
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const hex = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const receipt = (state: ArchiveReceipt['state'], detail: string, extra: Partial<ArchiveReceipt> = {}): ArchiveReceipt => ({ state, ...extra, notice: detail + ARCHIVE_NOTICE });
function sourceId(value: string): string {
  if (typeof value !== 'string' || value.length > 160 || !/^[a-zA-Z0-9_-]+$/.test(value)) throw new AppError('invalid_input', '归档source_id格式无效。');
  return value;
}
function officialUrl(value: string): string {
  try {
    if (typeof value !== 'string' || !value || value.length > 3000 || /[\x00-\x20\x7f]/.test(value)) throw Error();
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.hash || u.port && !['80', '443'].includes(u.port) || !/(^|\.)gov\.cn$/i.test(u.hostname)) throw Error();
    return value; // Exact stored request identity, not URL normalization supplied by a caller.
  } catch { throw new AppError('invalid_input', '归档只接受无凭据的有界官方HTTP(S)来源URL。'); }
}
function configValue(value: ArchiveConfig): ArchiveConfig {
  if (!value || typeof value.enabled !== 'boolean') throw new AppError('invalid_input', '归档enabled必须是boolean。');
  for (const [key, max] of [['max_total_bytes', MAX_TOTAL_BYTES], ['max_versions_per_source', 10], ['max_document_bytes', MAX_DOCUMENT_BYTES]] as const) {
    if (!Number.isSafeInteger(value[key]) || value[key] < 1 || value[key] > max) throw new AppError('invalid_input', '归档容量与版本数必须是硬上限以内的正整数。');
  }
  return { enabled: value.enabled, max_total_bytes: value.max_total_bytes, max_versions_per_source: value.max_versions_per_source, max_document_bytes: value.max_document_bytes };
}
function contentType(value: string | null): string {
  if (value === null) return 'application/octet-stream';
  if (typeof value !== 'string' || value.length > 300 || !/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+(?:[; ][\x20-\x7e]*)?$/.test(value)) throw new AppError('invalid_input', '归档content_type无效。');
  return value;
}
const timestamp = (value: unknown): string => {
  const result = value instanceof Date ? value.toISOString() : String(value);
  if (!Number.isFinite(Date.parse(result))) throw new AppError('invalid_state', '归档时间戳无效。');
  return result;
};
function count(value: unknown): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new AppError('invalid_state', '归档计数无效。');
  return n;
}
const one = async (c: PoolClient, sql: string, args: unknown[] = []): Promise<Row | undefined> => (await c.query(sql, args)).rows[0];

/** Internal store: HTTP/admin authorization belongs to the service. No fetching, filesystem, or model access. */
export class ArchiveStore {
  constructor(private readonly repository: Repository) {}

  async record(id: string, result: ArchiveResult, config: ArchiveConfig): Promise<ArchiveReceipt> {
    const limits = configValue(config);
    if (!limits.enabled) return receipt('disabled', '当前未开启原件归档。');
    sourceId(id);
    if (!result || !Number.isInteger(result.status) || result.status < 0 || result.status > 599) throw new AppError('invalid_input', '归档检查结果无效。');
    officialUrl(result.requested_url);
    if (result.status !== 200 && result.status !== 304) return receipt('skipped_failed', '本次不是成功的200响应或304，保留已有归档。');
    officialUrl(result.final_url);
    // Copy before the first await: a caller cannot mutate bytes while the transaction waits on its lock.
    let payload: Buffer | undefined;
    let type = 'application/octet-stream';
    let title: string | null = null;
    if (result.status === 200) {
      if (result.raw_body !== undefined && !Buffer.isBuffer(result.raw_body)) throw new AppError('invalid_input', '归档raw_body只接受Buffer，不接受base64或序列化对象。');
      if (!result.raw_body?.length) return receipt('missing_body', '本次未捕获非空原件，不能补造历史正文。');
      if (result.raw_body.length > limits.max_document_bytes || result.raw_body.length > limits.max_total_bytes) return receipt('too_large', '原件超过当前单件或总容量上限，已有归档未变。');
      payload = Buffer.from(result.raw_body);
      if (!hex(result.raw_sha256) || digest(payload) !== result.raw_sha256) throw new AppError('invalid_input', '原件SHA-256与捕获的字节不一致。');
      type = contentType(result.content_type);
      if (result.title != null) {
        if (typeof result.title !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(result.title)) throw new AppError('invalid_input', '归档标题无效。');
        title = result.title.slice(0, 1000);
      }
    }
    // Pin all primitive caller values before awaiting. 304 deliberately ignores caller-provided bytes/digest.
    const requestedUrl = result.requested_url, finalUrl = result.final_url, status = result.status, sha = result.raw_sha256;
    return this.repository.writeGeography(async c => {
      await c.query('SELECT pg_advisory_xact_lock($1::int,$2::int)', [ADVISORY_NAMESPACE, ARCHIVE_LOCK_KEY]);
      const source = await one(c, 'SELECT source_id,url,raw_sha256,lease_token,lease_until,last_http_status,error_code FROM maintenance_sources WHERE source_id=$1 FOR UPDATE', [id]);
      if (!source || source.url !== requestedUrl || source.lease_token != null || source.lease_until != null || source.last_http_status !== status || status === 200 && source.raw_sha256 !== sha) return receipt('stale', '来源不存在、检查仍持租约或当前检查已变化，未写归档。');
      if (status === 200 && source.error_code != null) return receipt('skipped_failed', '当前来源检查未成功，保留已有归档。');
      const currentSha = status === 304 ? source.raw_sha256 : sha;
      if (!hex(currentSha)) return receipt('not_modified_missing', '304没有已捕获的原件基线。');
      const existing = await one(c, 'SELECT octet_length(bytes) AS byte_count FROM maintenance_source_archives WHERE source_id=$1 AND sha256=$2', [id, currentSha]);
      if (status === 304 && !existing) return receipt('not_modified_missing', '304对应原件尚未捕获或已淘汰，不能从304重建。', { sha256: currentSha });
      if (existing && (count(existing.byte_count) > limits.max_document_bytes || count(existing.byte_count) > limits.max_total_bytes)) return receipt('too_large', '已存原件超过当前单件或总容量限制，未更新归档。');
      if (existing) {
        await c.query('UPDATE maintenance_source_archives SET last_seen=clock_timestamp() WHERE source_id=$1 AND sha256=$2', [id, currentSha]);
      } else {
        await c.query('INSERT INTO maintenance_source_archives(source_id,sha256,source_url,final_url,content_type,title,bytes) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, currentSha, source.url, finalUrl, type, title, payload]);
      }
      const evicted = await this.trim(c, id, currentSha, limits);
      return receipt(status === 304 ? 'not_modified_reused' : existing ? 'reused' : 'stored', status === 304 ? '304复用实际已存原件。' : existing ? '相同摘要仅更新最近见到时间，原件与元数据未覆盖。' : '已保存本次实际捕获的原件。', { sha256: currentSha, bytes: existing ? count(existing.byte_count) : payload!.length, evicted_versions: evicted });
    });
  }

  private async trim(c: PoolClient, id: string, sha: string, limits: ArchiveConfig): Promise<number> {
    // Keep the just-observed current version even if timestamps tie; all tie breaks are explicit.
    const perSource = await c.query('DELETE FROM maintenance_source_archives a USING (SELECT source_id,sha256 FROM maintenance_source_archives WHERE source_id=$1 ORDER BY (sha256=$2) DESC,last_seen DESC,first_seen DESC,sha256 DESC OFFSET $3) old WHERE a.source_id=old.source_id AND a.sha256=old.sha256 RETURNING a.source_id', [id, sha, limits.max_versions_per_source]);
    let evicted = perSource.rows.length;
    const usage = await one(c, 'SELECT COALESCE(SUM(octet_length(bytes)),0) AS total_bytes FROM maintenance_source_archives');
    let total = count(usage?.total_bytes);
    if (total > limits.max_total_bytes) {
      // Prefer each source's most recently observed version over its older versions.
      const victims = await c.query('SELECT source_id,sha256,octet_length(bytes) AS byte_count FROM (SELECT source_id,sha256,bytes,last_seen,first_seen,row_number() OVER (PARTITION BY source_id ORDER BY last_seen DESC,first_seen DESC,sha256 DESC) AS version_rank FROM maintenance_source_archives) ranked WHERE NOT (source_id=$1 AND sha256=$2) ORDER BY (version_rank=1) ASC,last_seen ASC,first_seen ASC,source_id ASC,sha256 ASC', [id, sha]);
      for (const victim of victims.rows) {
        if (total <= limits.max_total_bytes) break;
        await c.query('DELETE FROM maintenance_source_archives WHERE source_id=$1 AND sha256=$2', [victim.source_id, victim.sha256]);
        total -= count(victim.byte_count);
        evicted++;
      }
      if (total > limits.max_total_bytes) throw new AppError('invalid_state', '归档当前原件无法满足总容量上限。');
    }
    return evicted;
  }

  async list(id: string, limit = 10): Promise<{ items: ArchiveMeta[]; notice: string }> {
    sourceId(id);
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new AppError('invalid_input', '归档列表limit必须在1至10之间。');
    return this.repository.readGeography(async c => {
      const result = await c.query('SELECT sha256,source_url,final_url,content_type,title,octet_length(bytes) AS byte_count,first_seen,last_seen FROM maintenance_source_archives WHERE source_id=$1 ORDER BY last_seen DESC,first_seen DESC,sha256 DESC LIMIT $2', [id, limit]);
      return { items: result.rows.map(r => ({ sha256: r.sha256, source_url: r.source_url, final_url: r.final_url, content_type: r.content_type, title: r.title ?? null, bytes: count(r.byte_count), first_seen: timestamp(r.first_seen), last_seen: timestamp(r.last_seen) })), notice: ARCHIVE_NOTICE };
    });
  }

  async get(id: string, sha: string): Promise<{ bytes: Buffer; content_type: string; sha256: string; source_url: string; final_url: string }> {
    sourceId(id);
    if (!hex(sha)) throw new AppError('invalid_input', '归档sha256必须是64位小写十六进制。');
    return this.repository.readGeography(async c => {
      const r = await one(c, 'SELECT bytes,content_type,sha256,source_url,final_url FROM maintenance_source_archives WHERE source_id=$1 AND sha256=$2 AND octet_length(bytes) BETWEEN 1 AND $3', [id, sha, MAX_DOCUMENT_BYTES]);
      if (!r) throw new AppError('not_found', '原件未捕获或已按有界留存规则淘汰。');
      if (!Buffer.isBuffer(r.bytes) || r.bytes.length < 1 || r.bytes.length > MAX_DOCUMENT_BYTES || r.sha256 !== sha || digest(r.bytes) !== sha) throw new AppError('invalid_state', '归档字节摘要校验失败，拒绝返回原件。');
      return { bytes: Buffer.from(r.bytes), content_type: r.content_type, sha256: r.sha256, source_url: r.source_url, final_url: r.final_url };
    });
  }

  async sources(limit=250):Promise<{source_id:string;url:string;title:string|null;versions:number}[]>{
    if(!Number.isInteger(limit)||limit<1||limit>250)throw new AppError('invalid_input','归档来源列表上限为250。');
    return this.repository.readGeography(async c=>(await c.query('SELECT s.source_id,s.url,s.title,count(*)::int AS versions FROM maintenance_sources s JOIN maintenance_source_archives a USING(source_id) GROUP BY s.source_id,s.url,s.title ORDER BY max(a.last_seen) DESC,s.source_id LIMIT $1',[limit])).rows.map(r=>({source_id:r.source_id,url:r.url,title:r.title,versions:r.versions})));
  }
  async summary(): Promise<{ stored_versions: number; total_bytes: number; notice: string }> {
    return this.repository.readGeography(async c => {
      const r = await one(c, 'SELECT count(*) AS stored_versions,COALESCE(SUM(octet_length(bytes)),0) AS total_bytes FROM maintenance_source_archives');
      return { stored_versions: count(r?.stored_versions), total_bytes: count(r?.total_bytes), notice: ARCHIVE_NOTICE };
    });
  }
}
