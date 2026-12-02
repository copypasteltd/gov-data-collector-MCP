import { createHash, randomUUID } from 'node:crypto';
import{AsyncLocalStorage}from'node:async_hooks';
import { Pool, type PoolClient, type QueryResult } from 'pg';
import { AppError } from '../domain/errors.js';
import {documentProvenance} from '../domain/provenance.js';
import type {
  DataOrigin, Evidence, HarnessEvent, Page, Policy, PolicyDocument, PolicyListItem,
  PolicyQuery, PolicyWindow, Publication, Question, ResearchEvent, ResearchInput,
  ResearchRecord, ResearchResult, ResearchStatus,
} from '../domain/types.js';
import { ADVISORY_NAMESPACE, MIGRATION_LOCK_KEY, MIGRATIONS, RUNTIME_LOCK_KEY } from './schema.js';

export interface DatabaseOptions {
  connectionString: string;
  max: number;
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
  statementTimeoutMs: number;
  applicationName: string;
}

export interface PolicyCatalog extends Page<PolicyListItem> {
  summary: {
    policy_count: number;
    region_count: number;
    topic_count: number;
    latest_checked_at: string | null;
    regions: { name: string; count: number }[];
    topics: { name: string; count: number }[];
    windows: { name: string; count: number }[];
  };
  facets: { regions: string[]; topics: string[]; windows: string[] };
  origin: 'real';
}

type Row = Record<string, unknown>;
type ReplyState = 'reserved' | 'submitted' | 'unknown';
type ResearchPatch = Partial<Pick<ResearchRecord,
  'status' | 'stage' | 'question' | 'harness_session_id' | 'started_at' |
  'finished_at' | 'result_path' | 'result' | 'error' | 'submit_started' | 'cancel_reason'
>>;
type TransactionMode = 'write' | 'snapshot' | 'migration';
interface PublicReadScope {client:PoolClient;active:boolean;at:Date;}

const STATUSES = new Set<ResearchStatus>([
  'queued', 'starting', 'running', 'needs_input', 'cancel_pending', 'interrupted', 'completed', 'failed', 'cancelled',
]);
const ORIGINS = new Set<DataOrigin>(['real', 'demo']);

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const output = Object.create(null) as Record<string, unknown>;
    for (const key of Object.keys(source).sort()) output[key] = canonicalize(source[key]);
    return output;
  }
  return value;
}

function json(value: unknown): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new AppError('invalid_input', '资料无法编码为JSON。');
  return encoded;
}

function nullableJson(value: unknown): string | null {
  return value === null || value === undefined ? null : json(value);
}

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function now(): string { return new Date().toISOString(); }

function numberValue(value: unknown, field: string): number {
  // pg intentionally leaves BIGINT/COUNT as decimal strings. Never coerce an unsafe count silently.
  if (typeof value !== 'number' && typeof value !== 'bigint' && !(typeof value === 'string' && /^[0-9]+$/.test(value))) {
    throw new AppError('invalid_state', '存储字段' + field + '不是整数。');
  }
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new AppError('invalid_state', '存储字段' + field + '不是非负安全整数。');
  return result;
}

function pageArgs(limit?: number, offset?: number): { limit: number; offset: number } {
  const actualLimit = limit ?? 20;
  const actualOffset = offset ?? 0;
  if (!Number.isSafeInteger(actualLimit) || actualLimit < 1 || actualLimit > 1000) throw new AppError('invalid_input', 'limit必须是1到1000的整数。');
  if (!Number.isSafeInteger(actualOffset) || actualOffset < 0 || actualOffset > Number.MAX_SAFE_INTEGER - actualLimit) throw new AppError('invalid_input', 'offset必须是不小于0且可安全计算的整数。');
  return { limit: actualLimit, offset: actualOffset };
}

function pageValue<T>(items: T[], total: number, page: { limit: number; offset: number }): Page<T> {
  return { items, total, ...page, next_offset: page.offset + page.limit < total ? page.offset + page.limit : null };
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new AppError('invalid_state', '存储字段' + field + '不是字符串。');
  return value;
}

function nullableText(value: unknown, field: string): string | null {
  return value === null || value === undefined ? null : text(value, field);
}

function timestamp(value: unknown, field: string): string {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) throw new AppError('invalid_state', '存储字段' + field + '不是有效时间。');
  return date.toISOString();
}

function nullableTimestamp(value: unknown, field: string): string | null {
  return value === null || value === undefined ? null : timestamp(value, field);
}

function booleanValue(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new AppError('invalid_state', '存储字段' + field + '不是布尔值。');
  return value;
}

function parsed<T>(value: unknown, field: string): T {
  // JSONB is decoded by pg already; do not JSON.parse objects or enable lossy global type parsers.
  if (value === null || typeof value !== 'object') throw new AppError('invalid_state', '存储字段' + field + '不是JSON对象或数组，原始资料已保留。');
  return value as T;
}

function parsedNullable<T>(value: unknown, field: string): T | null {
  return value === null || value === undefined ? null : parsed<T>(value, field);
}

function isStatus(value: unknown): value is ResearchStatus { return typeof value === 'string' && STATUSES.has(value as ResearchStatus); }
function isOrigin(value: unknown): value is DataOrigin { return typeof value === 'string' && ORIGINS.has(value as DataOrigin); }

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new AppError('invalid_state', '公开内容的字符串数组格式无效，原始结果保留不变。');
  }
  return value.slice() as string[];
}

function publicObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('invalid_state', '公开内容对象格式无效，原始结果保留不变。');
  }
  return value as Record<string, unknown>;
}

function publicNullableText(value: unknown, field: string): string | null {
  if (value === null) return null;
  return text(value, field);
}

function publicArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new AppError('invalid_state', '公开字段' + field + '不是数组，原始结果保留不变。');
  return value;
}

function windowValue(value: unknown): PolicyWindow {
  const source = publicObject(value);
  const status = source.status;
  if (status !== 'open' && status !== 'closed' && status !== 'upcoming' && status !== 'unknown' && status !== 'not_applicable') {
    throw new AppError('invalid_state', '公开内容window.status无效，原始结果保留不变。');
  }
  return {
    status,
    start: publicNullableText(source.start, 'window.start'),
    end: publicNullableText(source.end, 'window.end'),
    note: publicNullableText(source.note, 'window.note'),
    ...(typeof source.recorded_status==='string'&&['open','closed','upcoming','unknown','not_applicable'].includes(source.recorded_status)?{recorded_status:source.recorded_status as PolicyWindow['status'],assessed_at:typeof source.assessed_at==='string'?source.assessed_at:undefined,assessment_basis:source.assessment_basis as PolicyWindow['assessment_basis'],timezone:'Asia/Shanghai' as const,notice:typeof source.notice==='string'?source.notice:undefined}:{}),
  };
}

function documentValue(value: unknown): PolicyDocument {
  const source = publicObject(value);
  return {
    ...documentProvenance(source),
    document_id: text(source.document_id, 'document_id'),
    title: text(source.title, 'document.title'),
    kind: text(source.kind, 'document.kind'),
    source_url: publicNullableText(source.source_url, 'source_url'),
    read_at: publicNullableText(source.read_at, 'read_at'),
    parent_document_id: publicNullableText(source.parent_document_id, 'parent_document_id'),
    relation: publicNullableText(source.relation, 'relation'),
  };
}

function evidenceValue(value: unknown): Evidence {
  const source = publicObject(value);
  return {
    evidence_id: text(source.evidence_id, 'evidence_id'),
    document_id: text(source.document_id, 'evidence.document_id'),
    quote: text(source.quote, 'quote'),
    locator: publicNullableText(source.locator, 'locator'),
  };
}

function publicPolicy(value: unknown, publicId: string, index: number): Policy {
  const source = publicObject(value);
  // Explicit allowlist only; document/evidence local identifiers and source URLs are not remapped.
  return {
    policy_id: 'pub-policy-' + publicId + '-' + index,
    title: text(source.title, 'policy.title'),
    region: publicNullableText(source.region, 'region'),
    topics: stringArray(source.topics),
    summary: text(source.summary, 'policy.summary'),
    conditions: stringArray(source.conditions),
    exceptions: stringArray(source.exceptions),
    window: windowValue(source.window),
    next_step: publicNullableText(source.next_step, 'next_step'),
    documents: publicArray(source.documents, 'documents').map(documentValue),
    evidence: publicArray(source.evidence, 'evidence').map(evidenceValue),
    gaps: stringArray(source.gaps),
    as_of: publicNullableText(source.as_of, 'as_of'),
    checked_at: publicNullableText(source.checked_at, 'checked_at'),
  };
}

// One row per policy before filtering or aggregation. Lateral child arrays never fan out the policy count.
const POLICY_BASE = `
  WITH policies AS (
    SELECT publication.public_id, publication.origin, publication.updated_at,
           jsonb_set(item.policy,'{window}',policy_window_assessment(item.policy->'window',__PUBLIC_READ_AT__),true) AS policy, item.ordinality AS policy_index,
           'pub-policy-' || publication.public_id || '-' || (item.ordinality - 1)::text AS policy_id
    FROM publications AS publication
    CROSS JOIN LATERAL jsonb_array_elements(publication.policies_json) WITH ORDINALITY AS item(policy, ordinality)
    WHERE publication.origin = $1::text
  )
`;

const FILTERED_POLICIES = POLICY_BASE + String.raw`,
  filtered AS (
    SELECT p.* FROM policies AS p
    WHERE ($2::text IS NULL OR lower(coalesce(p.policy->>'region', '')) = lower($2::text))
      AND ($3::text IS NULL OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(p.policy->'topics') AS topic(value)
        WHERE lower(topic.value) = lower($3::text)
      ))
      AND ($4::text IS NULL OR p.policy#>>'{window,status}' = $4::text)
      AND ($5::text IS NULL OR lower(array_to_string(
        ARRAY[p.policy->>'title', coalesce(p.policy->>'region', ''), p.policy->>'summary', coalesce(p.policy->>'next_step', '')]
        || ARRAY(SELECT value FROM jsonb_array_elements_text(p.policy->'topics') AS topic(value))
        || ARRAY(SELECT value FROM jsonb_array_elements_text(p.policy->'conditions') AS condition(value))
        || ARRAY(SELECT value FROM jsonb_array_elements_text(p.policy->'exceptions') AS exception(value))
        || ARRAY(SELECT value FROM jsonb_array_elements_text(p.policy->'gaps') AS gap(value))
        || ARRAY(SELECT coalesce(doc.value->>'title', '') || ' ' || coalesce(doc.value->>'source_url', '')
                 FROM jsonb_array_elements(p.policy->'documents') AS doc(value)), ' '
      )) LIKE lower($5::text) ESCAPE '!')
  )
`;

const POLICY_PAGE = FILTERED_POLICIES + `
  SELECT f.public_id, f.origin, f.policy_id,
         jsonb_build_object(
           'title', f.policy->'title', 'region', f.policy->'region',
           'topics', f.policy->'topics', 'summary', f.policy->'summary',
           'window', f.policy->'window', 'as_of', f.policy->'as_of', 'checked_at', f.policy->'checked_at'
         ) AS policy,
         (SELECT count(DISTINCT doc.value->>'source_url')
          FROM jsonb_array_elements(f.policy->'documents') AS doc(value)
          WHERE doc.value->>'source_url' IS NOT NULL AND btrim(doc.value->>'source_url') <> '') AS source_count,
         jsonb_array_length(f.policy->'gaps') AS gap_count
  FROM filtered AS f
  ORDER BY updated_at DESC, public_id DESC, policy_index ASC
  LIMIT $6::bigint OFFSET $7::bigint
`;

function publicQueryArgs(query: PolicyQuery, origin: DataOrigin): unknown[] {
  if (query.collection !== undefined && query.collection !== 'public') throw new AppError('invalid_input', '公共查询只支持公开集合。');
  if (query.research_id !== undefined) throw new AppError('invalid_input', '公共查询不接受私有research_id。');
  for (const key of ['query', 'region', 'topic', 'window'] as const) {
    if (query[key] !== undefined && typeof query[key] !== 'string') throw new AppError('invalid_input', key + '必须是文本。');
  }
  if (query.window && !['open', 'closed', 'upcoming', 'unknown', 'not_applicable'].includes(query.window)) throw new AppError('invalid_input', 'window不是有效公开政策状态。');
  const needle = query.query?.trim();
  // ESCAPE '!' makes backslashes ordinary literals; escape !, %, _ and backslash explicitly.
  const pattern = needle ? '%' + needle.replace(/[!\\%_]/g, character => '!' + character) + '%' : null;
  return [origin, query.region || null, query.topic || null, query.window || null, pattern];
}

function namedCounts(rows: Row[]): { name: string; count: number }[] {
  return rows.map(row => ({ name: text(row.name, 'name'), count: numberValue(row.count, 'count') }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

function names(rows: Row[]): string[] { return rows.map(row => text(row.name, 'name')).sort(); }


export class Repository {
  private readonly pool: Pool;
  private readonly publicReadScope=new AsyncLocalStorage<PublicReadScope>();
  private initialized = false;
  private initializing: Promise<void> | null = null;
  private closed = false;
  private closing: Promise<void> | null = null;
  private runtimeClient: PoolClient | null = null;
  private runtimeCleanup: (() => void) | null = null;
  private acquiringLock: Promise<void> | null = null;
  private runtimeLockHeld = false;
  private runtimeLockLost = false;
  private readonly transactions = new Set<Promise<void>>();

  constructor(options: DatabaseOptions) {
    if (!options || typeof options.connectionString !== 'string' || !options.connectionString.trim()) throw new AppError('invalid_input', '必须配置PostgreSQL connectionString。');
    if (!Number.isSafeInteger(options.max) || options.max < 2) throw new AppError('invalid_input', 'PostgreSQL连接池max至少为2，运行锁专用连接占用一个名额。');
    for (const key of ['connectionTimeoutMs', 'idleTimeoutMs', 'statementTimeoutMs'] as const) {
      const value = options[key];
      if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) throw new AppError('invalid_input', key + '必须是正的32位毫秒整数。');
    }
    if (typeof options.applicationName !== 'string' || !options.applicationName.trim() || options.applicationName.includes('\0')) throw new AppError('invalid_input', '必须配置有效applicationName。');
    // Pool creation is lazy: the constructor performs no connection, migration, or filesystem work.
    this.pool = new Pool({
      connectionString: options.connectionString,
      max: options.max,
      connectionTimeoutMillis: options.connectionTimeoutMs,
      idleTimeoutMillis: options.idleTimeoutMs,
      statement_timeout: options.statementTimeoutMs,
      application_name: options.applicationName,
      keepAlive: true,
      // Deliberately no query_timeout: a client deadline is not proof of server cancellation/rollback.
    });
    this.pool.on('error', () => { /* pg removes failed idle clients; checked-out clients have their own handlers. */ });
  }

  async initialize(): Promise<void> {
    this.assertOpen();
    if (this.initialized) return;
    if (!this.initializing) this.initializing = this.applyMigrations();
    try { await this.initializing; }
    catch (error) { this.initializing = null; throw error; }
  }

  async acquireRuntimeLock(onLost: (error: Error) => void): Promise<void> {
    await this.initialize();
    this.assertOpen();
    if (this.runtimeLockLost) throw new AppError('runtime_unavailable', '运行锁连接已失效，必须停止服务并重新启动。');
    if (this.runtimeLockHeld) return;
    if (!this.acquiringLock) this.acquiringLock = this.acquireRuntimeClient(onLost);
    try { await this.acquiringLock; }
    finally { this.acquiringLock = null; }
  }

  async createResearch(userId: string, input: ResearchInput, idempotencyKey: string, workdirFactory: (id: string) => string, admission?: {max_pending_per_user:number;max_research_per_day:number}): Promise<{ record: ResearchRecord; reused: boolean }> {
    // Capture before a factory can mutate input. Conflict resolution compares canonical input hashes.
    const encodedInput = json(canonicalize(input));
    const hash = digest(encodedInput);
    return this.transaction(async client => {
      if (admission) await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::int,$2::int)',[userId,514]);
      const previous = await this.one('SELECT * FROM research WHERE user_id = $1 AND idempotency_key = $2', [userId, idempotencyKey], client);
      if (previous) return this.reusedResearch(previous, hash);
      if (admission) {
        const limits = await this.one("SELECT count(*) FILTER (WHERE status IN ('queued','starting','running','needs_input','cancel_pending','interrupted')) pending,count(*) FILTER (WHERE created_at >= date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') today FROM research WHERE user_id=$1",[userId],client);
        if (Number(limits?.pending??0)>=admission.max_pending_per_user || Number(limits?.today??0)>=admission.max_research_per_day) throw new AppError('runtime_unavailable','研究受理数量已达到当前用户待处理或UTC日上限；同幂等键仍可取回，稍后再试。',429);
      }
      const researchId = 'research-' + randomUUID();
      const workdir = workdirFactory(researchId);
      if (typeof workdir !== 'string' || !workdir) throw new AppError('invalid_state', 'workdirFactory未返回有效目录。');
      const created = now();
      const inserted = await this.one(
        'INSERT INTO research (research_id, user_id, idempotency_key, input_hash, input_json, status, stage, created_at, updated_at, workdir) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::timestamptz, $8::timestamptz, $9) ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING *',
        [researchId, userId, idempotencyKey, hash, encodedInput, 'queued', 'queued', created, workdir], client,
      );
      if (inserted) {
        await this.addEventInTransaction(client, researchId, 'queued', '研究目标已持久受理，等待独立Harness执行槽。');
        return { record: this.researchValue(inserted), reused: false };
      }
      // READ COMMITTED's next statement sees the concurrent winner after ON CONFLICT waits for it.
      const winner = await this.one('SELECT * FROM research WHERE user_id = $1 AND idempotency_key = $2', [userId, idempotencyKey], client);
      if (!winner) throw new AppError('invalid_state', '幂等写入冲突后无法读取既有记录。');
      return this.reusedResearch(winner, hash);
    });
  }

  async listResearch(userId: string, options: { status?: ResearchStatus; limit?: number; offset?: number } = {}): Promise<Page<ResearchRecord>> {
    const page = pageArgs(options.limit, options.offset);
    if (options.status !== undefined && !isStatus(options.status)) throw new AppError('invalid_input', 'status不是有效研究状态。');
    return this.transaction(async client => {
      const args = [userId, options.status ?? null];
      const count = await this.one('SELECT count(*) AS count FROM research WHERE user_id = $1 AND ($2::text IS NULL OR status = $2::text)', args, client);
      const rows = await this.many('SELECT * FROM research WHERE user_id = $1 AND ($2::text IS NULL OR status = $2::text) ORDER BY created_at DESC, research_id DESC LIMIT $3::bigint OFFSET $4::bigint', [...args, page.limit, page.offset], client);
      return pageValue(rows.map(row => this.researchValue(row)), numberValue(count?.count ?? 0, 'count'), page);
    }, 'snapshot');
  }

  async getResearch(userId: string, id: string): Promise<ResearchRecord> {
    const row = await this.one('SELECT * FROM research WHERE research_id = $1 AND user_id = $2', [id, userId]);
    if (!row) throw new AppError('not_found', '研究不存在。');
    return this.researchValue(row);
  }

  async getResearchByKey(userId:string,idempotencyKey:string):Promise<ResearchRecord|null> {
    const row=await this.one('SELECT * FROM research WHERE user_id=$1 AND idempotency_key=$2',[userId,idempotencyKey]);
    return row?this.researchValue(row):null;
  }

  async getInternal(id: string): Promise<ResearchRecord | null> {
    const row = await this.one('SELECT * FROM research WHERE research_id = $1', [id]);
    return row ? this.researchValue(row) : null;
  }

  async nextQueued(): Promise<ResearchRecord | null> {
    this.assertRuntimeLock();
    // Candidate only. The single locked service still claims it with updateResearch(..., ['queued']).
    const row = await this.one("SELECT * FROM research WHERE status = 'queued' ORDER BY created_at ASC, research_id ASC LIMIT 1");
    return row ? this.researchValue(row) : null;
  }

  async listUnsettled(): Promise<ResearchRecord[]> {
    return (await this.many("SELECT * FROM research WHERE status IN ('starting', 'running', 'needs_input', 'cancel_pending', 'interrupted') ORDER BY created_at ASC, research_id ASC"))
      .map(row => this.researchValue(row));
  }

  async updateResearch(id: string, patch: ResearchPatch, expectedStatuses?: ResearchStatus[], event?: { kind: string; message: string }): Promise<ResearchRecord | null> {
    this.assertRuntimeLock();
    if (expectedStatuses !== undefined) {
      if (expectedStatuses.some(status => !isStatus(status))) throw new AppError('invalid_input', 'expectedStatuses包含无效状态。');
      if (expectedStatuses.length === 0) return null;
    }
    if (patch.status !== undefined && !isStatus(patch.status)) throw new AppError('invalid_input', 'status不是有效研究状态。');
    const columns: Record<string, string> = {
      status: 'status', stage: 'stage', question: 'question_json', harness_session_id: 'harness_session_id',
      started_at: 'started_at', finished_at: 'finished_at', result_path: 'result_path', result: 'result_json',
      error: 'error_json', submit_started: 'submit_started', cancel_reason: 'cancel_reason',
    };
    const assignments: string[] = [];
    const values: unknown[] = [];
    for (const key of Object.keys(patch)) {
      const value = patch[key as keyof ResearchPatch];
      if (value === undefined) continue;
      const column = Object.prototype.hasOwnProperty.call(columns, key) ? columns[key] : undefined;
      if (!column) throw new AppError('invalid_input', '不允许更新该研究字段。');
      const jsonField = key === 'question' || key === 'result' || key === 'error';
      if (key === 'submit_started' && typeof value !== 'boolean') throw new AppError('invalid_input', 'submit_started必须是布尔值。');
      values.push(jsonField ? nullableJson(value) : value);
      const cast = jsonField ? '::jsonb' : key === 'started_at' || key === 'finished_at' ? '::timestamptz' : '';
      assignments.push(column + ' = $' + values.length + cast);
    }
    values.push(now());
    assignments.push('updated_at = $' + values.length + '::timestamptz');
    values.push(id);
    let where = 'research_id = $' + values.length;
    if (expectedStatuses !== undefined) {
      values.push(expectedStatuses);
      where += ' AND status = ANY($' + values.length + '::text[])';
    }
    return this.transaction(async client => {
      const row = await this.one('UPDATE research SET ' + assignments.join(', ') + ' WHERE ' + where + ' RETURNING *', values, client);
      if (!row) return null;
      if (event) await this.addEventInTransaction(client, id, event.kind, event.message);
      return this.researchValue(row);
    });
  }

  async addEvent(id: string, kind: string, message: string): Promise<ResearchEvent> {
    return this.transaction(client => this.addEventInTransaction(client, id, kind, message));
  }

  async ingestRuntimeEvents(id: string, events: HarnessEvent[], nextSequence: number): Promise<void> {
    if (!Number.isSafeInteger(nextSequence) || nextSequence < 0) throw new AppError('invalid_input', '运行时事件游标必须是不小于0的安全整数。');
    for (const event of events) {
      if (!Number.isSafeInteger(event.seq) || event.seq < 0 || typeof event.kind !== 'string' || typeof event.message !== 'string') throw new AppError('invalid_input', '运行时事件格式无效。');
    }
    await this.transaction(async client => {
      const row = await this.one('SELECT runtime_cursor FROM research WHERE research_id = $1 FOR UPDATE', [id], client);
      if (!row) throw new AppError('not_found', '研究不存在。');
      let cursor = numberValue(row.runtime_cursor, 'runtime_cursor');
      const ordered = events.slice().sort((a, b) => a.seq - b.seq);
      for (const event of ordered) {
        if (event.seq <= cursor) continue;
        await this.addEventInTransaction(client, id, event.kind, event.message);
        cursor = event.seq;
      }
      await this.execute('UPDATE research SET runtime_cursor = GREATEST(runtime_cursor, $2::bigint, $3::bigint) WHERE research_id = $1', [id, cursor, nextSequence], client);
    });
  }

  async events(userId: string, id: string, afterSeq = 0, limit = 100): Promise<{ items: ResearchEvent[]; next_seq: number; has_more: boolean }> {
    if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) throw new AppError('invalid_input', 'afterSeq必须是不小于0的整数。');
    const page = pageArgs(limit, 0);
    return this.transaction(async client => {
      if (!await this.one('SELECT research_id FROM research WHERE research_id = $1 AND user_id = $2', [id, userId], client)) throw new AppError('not_found', '研究不存在。');
      const rows = await this.many('SELECT seq, research_id, time, kind, message FROM events WHERE research_id = $1 AND seq > $2::bigint ORDER BY seq ASC LIMIT $3::bigint', [id, afterSeq, page.limit + 1], client);
      const hasMore = rows.length > page.limit;
      const items = rows.slice(0, page.limit).map(row => this.eventValue(row));
      return { items, next_seq: items.at(-1)?.seq ?? afterSeq, has_more: hasMore };
    }, 'snapshot');
  }

  async getRuntimeCursor(id: string): Promise<number> {
    const row = await this.one('SELECT runtime_cursor FROM research WHERE research_id = $1', [id]);
    if (!row) throw new AppError('not_found', '研究不存在。');
    return numberValue(row.runtime_cursor, 'runtime_cursor');
  }

  async setRuntimeCursor(id: string, seq: number): Promise<void> {
    if (!Number.isSafeInteger(seq) || seq < 0) throw new AppError('invalid_input', '运行时事件游标必须是不小于0的整数。');
    await this.transaction(async client => {
      const result = await this.execute('UPDATE research SET runtime_cursor = GREATEST(runtime_cursor, $2::bigint) WHERE research_id = $1', [id, seq], client);
      if (result.rowCount === 0) throw new AppError('not_found', '研究不存在。');
    });
  }


  async reserveReply(userId: string, researchId: string, questionId: string, key: string, answer: string): Promise<{ reused: boolean; state: ReplyState }> {
    return this.transaction(async client => {
      const research = await this.one('SELECT status, question_json, harness_session_id FROM research WHERE research_id = $1 AND user_id = $2 FOR UPDATE', [researchId, userId], client);
      if (!research) throw new AppError('not_found', '研究不存在。');
      // Resolve replays first: accepted answers remain replayable after the question/task advances.
      const existing = await this.one('SELECT idempotency_key, answer, state FROM replies WHERE user_id = $1 AND research_id = $2 AND question_id = $3', [userId, researchId, questionId], client);
      if (existing) {
        if (text(existing.idempotency_key, 'idempotency_key') !== key) throw new AppError('idempotency_conflict', '同一问题已经由其他幂等键保留，不能重复推动。');
        if (text(existing.answer, 'answer') !== answer) throw new AppError('idempotency_conflict', '同一答复幂等键对应了不同答案。');
        return { reused: true, state: this.replyState(existing.state) };
      }
      const question = parsedNullable<Question>(research.question_json, 'question_json');
      if ((research.status !== 'needs_input' && research.status !== 'cancel_pending') || !question || question.question_id !== questionId || question.answered !== false) {
        throw new AppError('invalid_state', '当前任务没有该未回答问题，不能保留新答复。');
      }
      if (typeof research.harness_session_id !== 'string' || !research.harness_session_id.trim()) throw new AppError('invalid_state', '当前研究缺少可继续的原会话。');
      const time = now();
      await this.execute("INSERT INTO replies (user_id, research_id, question_id, idempotency_key, answer, state, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, 'reserved', $6::timestamptz, $6::timestamptz)", [userId, researchId, questionId, key, answer, time], client);
      return { reused: false, state: 'reserved' as const };
    });
  }

  async releaseUnsentReply(userId: string, researchId: string, questionId: string, key: string): Promise<void> {
    await this.transaction(async client => {
      // The research row is the common serialization point for reserve/release/settle and question CAS.
      await this.one('SELECT research_id FROM research WHERE research_id = $1 AND user_id = $2 FOR UPDATE', [researchId, userId], client);
      await this.execute("DELETE FROM replies WHERE user_id = $1 AND research_id = $2 AND question_id = $3 AND idempotency_key = $4 AND state = 'reserved'", [userId, researchId, questionId, key], client);
    });
  }

  async settleReply(userId: string, researchId: string, questionId: string, key: string, state: 'submitted' | 'unknown'): Promise<ResearchRecord> {
    if (state !== 'submitted' && state !== 'unknown') throw new AppError('invalid_input', '答复结算状态无效。');
    return this.transaction(async client => {
      const research = await this.one('SELECT * FROM research WHERE research_id = $1 AND user_id = $2 FOR UPDATE', [researchId, userId], client);
      if (!research) throw new AppError('not_found', '研究不存在。');
      const row = await this.one('SELECT state FROM replies WHERE user_id = $1 AND research_id = $2 AND question_id = $3 AND idempotency_key = $4', [userId, researchId, questionId, key], client);
      if (!row) throw new AppError('not_found', '答复幂等记录不存在。');
      const current = this.replyState(row.state);
      if (current !== 'reserved' && current !== state) throw new AppError('invalid_state', '答复已经结算，不能改写交付状态。');
      if (current === state) return this.researchValue(research);
      const changed = await this.execute("UPDATE replies SET state = $5, updated_at = $6::timestamptz WHERE user_id = $1 AND research_id = $2 AND question_id = $3 AND idempotency_key = $4 AND state = 'reserved'", [userId, researchId, questionId, key, state, now()], client);
      if (changed.rowCount !== 1) throw new AppError('invalid_state', '答复保留已变化，不能覆盖。');
      let record = this.researchValue(research);
      if (record.question?.question_id === questionId && ['needs_input', 'cancel_pending', 'interrupted'].includes(record.status)) {
        const cancelling = record.status === 'cancel_pending';
        const nextStatus = cancelling ? 'cancel_pending' : state === 'submitted' ? 'running' : 'interrupted';
        const stage = state === 'unknown' ? 'reply_uncertain' : cancelling ? 'cancel_pending' : 'researching';
        const question = state === 'submitted' ? { ...record.question, answered: true } : null;
        const error = state === 'unknown' ? { code: 'runtime_unavailable', message: '答复交付未确认；没有自动重发。' } : null;
        const updated = await this.one('UPDATE research SET status = $3, stage = $4, question_json = $5::jsonb, error_json = $6::jsonb, updated_at = $7::timestamptz WHERE research_id = $1 AND user_id = $2 RETURNING *', [researchId, userId, nextStatus, stage, nullableJson(question), nullableJson(error), now()], client);
        if (!updated) throw new AppError('invalid_state', '答复结算时任务状态更新失败。');
        record = this.researchValue(updated);
      }
      await this.addEventInTransaction(client, researchId, state === 'submitted' ? 'reply' : 'reply_uncertain', state === 'submitted' ? '答复已写入原生通道；取消意图如有仍保留，未创建新研究。' : '答复写入效果不确定，保留原会话，不自动重复发送。');
      return record;
    });
  }

  async publishResearch(userId: string, id: string, title?: string, publicContext?:{public_scope?:string|null;as_of?:string|null}): Promise<Publication> {
    return this.transaction(client => this.publishResearchInTransaction(client, userId, id, title,publicContext));
  }

  /** Called only within an already lock-gated write transaction, including managed review approval. */
  public async publishResearchInTransaction(client: PoolClient, userId: string, id: string, title?: string, publicContext?:{public_scope?:string|null;as_of?:string|null}): Promise<Publication> {
      const row = await this.one('SELECT * FROM research WHERE research_id = $1 AND user_id = $2 FOR UPDATE', [id, userId], client);
      if (!row) throw new AppError('not_found', '研究不存在。');
      const result = parsedNullable<ResearchResult>(row.result_json, 'result_json');
      if (!result) throw new AppError('not_ready', '研究尚无可发布结果。');
      if (!isOrigin(result.origin)) throw new AppError('invalid_state', '研究结果origin无效。');
      if (!Array.isArray(result.policies) || !Array.isArray(result.evidence) || typeof result.review_note !== 'string' || typeof result.partial !== 'boolean') throw new AppError('invalid_state', '研究结果缺少可发布的policies、evidence、partial或review_note。');
      const existing = await this.one('SELECT * FROM publications WHERE research_id = $1 AND user_id = $2', [id, userId], client);
      const publicId = existing ? text(existing.public_id, 'public_id') : 'pub-' + randomUUID();
      const policies = result.policies.map((policy, index) => publicPolicy(policy, publicId, index));
      const evidence = result.evidence.map(evidenceValue);
      const gaps = stringArray(result.gaps);
      // Never use a private objective/summary as the publication title.
      const publicationTitle = title !== undefined ? title : existing ? text(existing.title, 'title') : '政策研究';
      const updated = now();
      const publication = await this.one(
        'INSERT INTO publications (public_id, research_id, user_id, title, published_at, updated_at, origin, policies_json, evidence_json, review_note, partial, gaps_json, public_scope, as_of) ' +
        'VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz, $6, $7::jsonb, $8::jsonb, $9, $10::bool, $11::jsonb, $12, $13) ' +
        'ON CONFLICT (research_id) DO UPDATE SET title = EXCLUDED.title, updated_at = EXCLUDED.updated_at, origin = EXCLUDED.origin, policies_json = EXCLUDED.policies_json, evidence_json = EXCLUDED.evidence_json, review_note = EXCLUDED.review_note, partial = EXCLUDED.partial, gaps_json = EXCLUDED.gaps_json, public_scope = EXCLUDED.public_scope, as_of = EXCLUDED.as_of ' +
        'WHERE publications.user_id = EXCLUDED.user_id RETURNING *',
        [publicId, id, userId, publicationTitle, updated, result.origin, json(policies), json(evidence), result.review_note, result.partial, json(gaps),publicContext?.public_scope===undefined?(existing?.public_scope??null):publicContext.public_scope,publicContext?.as_of===undefined?(existing?.as_of??null):publicContext.as_of], client,
      );
      if (!publication) throw new AppError('invalid_state', '发布后无法读取公共副本。');
      return this.publicationValue(publication);
  }

  async unpublishResearch(userId: string, id: string): Promise<boolean> {
    return this.transaction(async client => {
      if (!await this.one('SELECT research_id FROM research WHERE research_id = $1 AND user_id = $2 FOR UPDATE', [id, userId], client)) throw new AppError('not_found', '研究不存在。');
      const result = await this.execute('DELETE FROM publications WHERE research_id = $1 AND user_id = $2', [id, userId], client);
      return (result.rowCount ?? 0) > 0;
    });
  }

  async listPublications(): Promise<Publication[]> {
    // Administrative convenience only: catalog/search never depend on this whole-publication read.
    return (await this.many('SELECT * FROM publications ORDER BY updated_at DESC, public_id DESC')).map(row => this.publicationValue(row));
  }

  async searchPublic(query: PolicyQuery): Promise<Page<PolicyListItem>> {
    const page = pageArgs(query.limit, query.offset);
    const requestedOrigin = (query as PolicyQuery & { origin?: unknown }).origin;
    const origin = requestedOrigin ?? 'real';
    if (!isOrigin(origin)) throw new AppError('invalid_input', 'origin不是有效公开来源。');
    const args = publicQueryArgs(query, origin);
    return this.transaction(async client => {
      const count = await this.one(FILTERED_POLICIES + ' SELECT count(*) AS count FROM filtered', args, client);
      const rows = await this.many(POLICY_PAGE, [...args, page.limit, page.offset], client);
      return pageValue(rows.map(row => this.policyListValue(row)), numberValue(count?.count ?? 0, 'count'), page);
    }, 'snapshot');
  }

  async catalog(query: PolicyQuery): Promise<PolicyCatalog> {
    const page = pageArgs(query.limit, query.offset);
    const args = publicQueryArgs(query, 'real');
    return this.transaction(async client => {
      // All tables, summary charts, facets and the page use the same read-only REPEATABLE READ snapshot.
      // latest_checked_at is the greatest source label, not a cross-timezone/precision instant.
      // Preserve source precision/timezone; never cast source labels to SQL or JavaScript dates.
      const summary = await this.one(FILTERED_POLICIES + `
        SELECT count(*) AS policy_count,
               count(DISTINCT nullif(policy->>'region', '')) AS region_count,
               max(nullif(policy->>'checked_at', '')) AS latest_checked_at
        FROM filtered
      `, args, client);
      const regionRows = await this.many(FILTERED_POLICIES + " SELECT policy->>'region' AS name, count(*) AS count FROM filtered WHERE nullif(policy->>'region', '') IS NOT NULL GROUP BY policy->>'region'", args, client);
      // Nonexclusive counts: one policy can contribute to multiple different topics, never twice to the same topic.
      const topicRows = await this.many(FILTERED_POLICIES + `
        SELECT topic.value AS name, count(*) AS count
        FROM filtered AS f
        CROSS JOIN LATERAL (SELECT DISTINCT value FROM jsonb_array_elements_text(f.policy->'topics') AS item(value)) AS topic
        GROUP BY topic.value
      `, args, client);
      const windowRows = await this.many(FILTERED_POLICIES + " SELECT policy#>>'{window,status}' AS name, count(*) AS count FROM filtered GROUP BY policy#>>'{window,status}'", args, client);
      const rows = await this.many(POLICY_PAGE, [...args, page.limit, page.offset], client);
      // Facets intentionally ignore all selected filters, not just offset/limit.
      const facetRegions = await this.many(POLICY_BASE + " SELECT DISTINCT policy->>'region' AS name FROM policies WHERE nullif(policy->>'region', '') IS NOT NULL", ['real'], client);
      const facetTopics = await this.many(POLICY_BASE + " SELECT DISTINCT topic.value AS name FROM policies AS p CROSS JOIN LATERAL jsonb_array_elements_text(p.policy->'topics') AS topic(value)", ['real'], client);
      const facetWindows = await this.many(POLICY_BASE + " SELECT DISTINCT policy#>>'{window,status}' AS name FROM policies", ['real'], client);
      const total = numberValue(summary?.policy_count ?? 0, 'policy_count');
      return {
        ...pageValue(rows.map(row => this.policyListValue(row)), total, page),
        summary: {
          policy_count: total,
          region_count: numberValue(summary?.region_count ?? 0, 'region_count'),
          topic_count: topicRows.length,
          latest_checked_at: nullableText(summary?.latest_checked_at, 'latest_checked_at'),
          regions: namedCounts(regionRows), topics: namedCounts(topicRows), windows: namedCounts(windowRows),
        },
        facets: { regions: names(facetRegions), topics: names(facetTopics), windows: names(facetWindows) },
        origin: 'real' as const,
      };
    }, 'snapshot');
  }

  async getPublicPolicy(publicId: string, policyId: string): Promise<{ publication: Publication; policy: Policy }> {
    const row = await this.one('SELECT * FROM publications WHERE public_id = $1', [publicId]);
    return this.publicDetail(row, policyId);
  }

  async getPublicPolicyById(policyId: string): Promise<{ publication: Publication; policy: Policy }> {
    const publicId = /^pub-policy-(pub-.+)-([0-9]+)$/.exec(policyId)?.[1];
    if (!publicId) throw new AppError('invalid_input', 'policy_id必须使用公共唯一格式并携带public_id上下文。');
    const row = await this.one("SELECT * FROM publications WHERE public_id = $1 AND origin = 'real'", [publicId]);
    return this.publicDetail(row, policyId);
  }


  /** A public response reads its policy, source facts and declaration from one bounded PG snapshot.
   * The context belongs to this repository only; it is never a caller-supplied client or an HTTP input.
   */
  public async readPublicSnapshot<T>(fn:(at:Date)=>Promise<T>,at?:Date):Promise<T>{
    if(at!==undefined&&(!(at instanceof Date)||!Number.isFinite(at.getTime())))throw new AppError('invalid_input','公开读取时点必须是有效日期。');
    const fixedAt=at===undefined?undefined:new Date(at.getTime());
    const existing=this.publicReadScope.getStore();
    if(existing){this.assertPublicReadScope(existing);return fn(new Date(existing.at.getTime()));}
    return this.transaction(async client=>{
      const observed=fixedAt??(await client.query('SELECT CURRENT_TIMESTAMP AS public_read_at')).rows[0]?.public_read_at;
      const captured=observed instanceof Date?new Date(observed.getTime()):new Date(String(observed));
      if(!Number.isFinite(captured.getTime()))throw new AppError('invalid_state','无法确认公开读取时点。');
      const scope:PublicReadScope={client,active:true,at:captured};
      return this.publicReadScope.run(scope,async()=>{try{return await fn(new Date(scope.at.getTime()));}finally{scope.active=false;}});
    },'snapshot');
  }
  public publicSnapshotTime():Date|undefined{
    const scope=this.publicReadScope.getStore();if(!scope)return undefined;
    this.assertPublicReadScope(scope);return new Date(scope.at.getTime());
  }
  private assertPublicReadScope(scope:PublicReadScope):void{
    this.assertReady();
    if(!scope.active)throw new AppError('invalid_state','公开读取快照已结束，拒绝继续使用已释放连接。');
  }

  public readGeography<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.transaction(fn, 'snapshot');
  }

  public writeGeography<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.transaction(fn, 'write');
  }

  async close(): Promise<void> {
    if (!this.closing) this.closing = this.closePool();
    await this.closing;
  }

  private assertOpen(): void {
    if (this.closed) throw new AppError('runtime_unavailable', '存储连接池已关闭。');
  }

  private assertReady(): void {
    this.assertOpen();
    if (!this.initialized) throw new AppError('runtime_unavailable', '存储尚未initialize。');
  }

  private assertRuntimeLock(): void {
    this.assertReady();
    if (!this.runtimeLockHeld || this.runtimeLockLost) throw new AppError('runtime_unavailable', '服务未持有有效运行锁，拒绝新的写入或任务认领。');
  }

  private async applyMigrations(): Promise<void> {
    await this.transaction(async client => {
      await this.execute('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', [ADVISORY_NAMESPACE, MIGRATION_LOCK_KEY], client);
      await this.execute(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY CHECK (version > 0),
          name TEXT NOT NULL,
          checksum TEXT NOT NULL CHECK (length(checksum) = 64),
          applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `, [], client);
      const installed = await this.many('SELECT version, name, checksum FROM schema_migrations ORDER BY version', [], client);
      const known = new Map(MIGRATIONS.map(migration => [migration.version, migration]));
      for (const row of installed) {
        const migration = known.get(numberValue(row.version, 'version'));
        if (!migration || row.name !== migration.name || row.checksum !== digest(migration.sql)) throw new AppError('invalid_state', 'PostgreSQL迁移版本未知或源码校验和不一致，拒绝继续。');
      }
      const versions = new Set(installed.map(row => numberValue(row.version, 'version')));
      for (const migration of MIGRATIONS) {
        if (versions.has(migration.version)) continue;
        await this.execute(migration.sql, [], client);
        await this.execute('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [migration.version, migration.name, digest(migration.sql)], client);
      }
    }, 'migration');
    this.assertOpen();
    this.initialized = true;
  }

  private async acquireRuntimeClient(onLost: (error: Error) => void): Promise<void> {
    const client = await this.pool.connect();
    let active = true;
    let released = false;
    let acquired = false;
    let failure: Error | null = null;
    const dispose = (): void => {
      if (released) return;
      released = true;
      active = false;
      // Destroy exactly once; never return this dedicated session to the pool, including on clean close.
      client.release(true);
    };
    const lost = (error: Error): void => {
      if (!active) return;
      failure = error;
      this.runtimeLockHeld = false;
      this.runtimeLockLost = true;
      if (this.runtimeClient === client) { this.runtimeClient = null; this.runtimeCleanup = null; }
      dispose();
      if (acquired && !this.closed) {
        try { onLost(new AppError('runtime_unavailable', 'PostgreSQL运行锁连接已丢失；必须停止受理与worker，原生请求结果仍可能未知。')); }
        catch { /* a callback must not cause an unhandled EventEmitter error */ }
      }
    };
    client.on('error', lost);
    client.on('end', () => lost(new Error('PostgreSQL runtime-lock connection ended.')));
    // Handlers deliberately remain on the destroyed client to absorb late error/end events.
    try {
      this.assertOpen();
      const result = await client.query<Row>('SELECT pg_try_advisory_lock($1::integer, $2::integer) AS acquired', [ADVISORY_NAMESPACE, RUNTIME_LOCK_KEY]);
      if (failure || !active || this.closed) throw failure ?? new AppError('runtime_unavailable', '获取运行锁时连接失效或存储关闭。');
      if (result.rows[0]?.acquired !== true) throw new AppError('runtime_unavailable', '同一数据库中的本服务已经有运行实例，无法获得运行锁。');
      acquired = true;
      this.runtimeClient = client;
      this.runtimeCleanup = dispose;
      this.runtimeLockHeld = true;
    } catch (error) {
      dispose();
      throw error;
    }
  }

  private async closePool(): Promise<void> {
    this.closed = true;
    let failure: unknown;
    // Settle startup before selecting the held client so close cannot leak a concurrent acquisition.
    if (this.initializing) { try { await this.initializing; } catch { /* initialization caller owns its error */ } }
    if (this.acquiringLock) { try { await this.acquiringLock; } catch { /* acquisition caller owns its error */ } }
    // Reject new work first, then keep the service lock until admitted transactions have settled.
    await Promise.all([...this.transactions]);
    const client = this.runtimeClient;
    const dispose = this.runtimeCleanup;
    this.runtimeClient = null;
    this.runtimeCleanup = null;
    this.runtimeLockHeld = false;
    if (client) {
      try {
        const result = await client.query<Row>('SELECT pg_advisory_unlock($1::integer, $2::integer) AS released', [ADVISORY_NAMESPACE, RUNTIME_LOCK_KEY]);
        if (result.rows[0]?.released !== true) failure = new AppError('invalid_state', '关闭时未确认本服务运行锁已释放。');
      } catch (error) { failure = error; }
      finally { dispose?.(); }
    }
    try { await this.pool.end(); } catch (error) { failure ??= error; }
    if (failure !== undefined) throw failure;
  }

  private transaction<T>(fn: (client: PoolClient) => Promise<T>, mode: TransactionMode = 'write'): Promise<T> {
    const scope=this.publicReadScope.getStore();
    if(scope)return Promise.resolve().then(()=>{
      this.assertPublicReadScope(scope);
      if(mode!=='snapshot')throw new AppError('invalid_state','公开读取快照不接受写入或迁移操作。');
      return fn(scope.client);
    });
    const operation = this.performTransaction(fn, mode);
    const settled = operation.then(() => undefined, () => undefined);
    this.transactions.add(settled);
    void settled.then(() => this.transactions.delete(settled));
    return operation;
  }

  private async performTransaction<T>(fn: (client: PoolClient) => Promise<T>, mode: TransactionMode): Promise<T> {
    if (mode === 'migration') this.assertOpen();
    else if (mode === 'write') this.assertRuntimeLock();
    else this.assertReady();
    const client = await this.pool.connect();
    let connectionError: Error | null = null;
    const onError = (error: Error): void => { connectionError = error; };
    client.on('error', onError);
    let beginAttempted = false;
    let begun = false;
    let commitAttempted = false;
    let destroy = false;
    try {
      if (mode === 'migration') this.assertOpen();
      else if (mode === 'write') this.assertRuntimeLock();
      else this.assertReady();
      beginAttempted = true;
      await client.query(mode === 'snapshot' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      begun = true;
      const value = await fn(client);
      if (connectionError) throw connectionError;
      if (mode === 'write') this.assertRuntimeLock();
      else this.assertOpen();
      commitAttempted = true;
      await client.query('COMMIT');
      begun = false;
      return value;
    } catch (error) {
      let rollbackAcknowledged = false;
      if (begun && !connectionError) {
        try { await client.query('ROLLBACK'); rollbackAcknowledged = true; }
        catch { destroy = true; }
      }
      if ((beginAttempted && !begun) || commitAttempted || (begun && !rollbackAcknowledged)) destroy = true;
      // COMMIT/deadline failures can be indeterminate even if a later ROLLBACK responds.
      // Never report a client timeout as confirmed cancellation and never auto-retry a mutation.
      if (error instanceof Error) Object.assign(error, {
        storage_transaction: {
          commit_attempted: commitAttempted,
          rollback_acknowledged: rollbackAcknowledged,
          outcome: commitAttempted || !rollbackAcknowledged ? 'unknown' : 'rolled_back',
        },
      });
      throw error;
    } finally {
      client.removeListener('error', onError);
      client.release(destroy || connectionError !== null);
    }
  }

  private async execute(sql: string, params: unknown[] = [], client?: PoolClient): Promise<QueryResult<Row>> {
    const scope=this.publicReadScope.getStore();
    // This marker exists only in our fixed public-policy SQL, never in caller SQL or values.
    if(sql.includes('__PUBLIC_READ_AT__')){
      if(scope){this.assertPublicReadScope(scope);params=[...params,scope.at.toISOString()];sql=sql.replaceAll('__PUBLIC_READ_AT__','$'+params.length+'::timestamptz');}
      else sql=sql.replaceAll('__PUBLIC_READ_AT__','CURRENT_TIMESTAMP');
    }
    if(scope){
      this.assertPublicReadScope(scope);
      if(client&&client!==scope.client)throw new AppError('invalid_state','公开读取不接受其他事务连接。');
      return scope.client.query<Row>(sql,params);
    }
    if (client) return client.query<Row>(sql, params);
    this.assertReady();
    return this.pool.query<Row>(sql, params);
  }

  private async one(sql: string, params: unknown[] = [], client?: PoolClient): Promise<Row | undefined> {
    return (await this.execute(sql, params, client)).rows[0];
  }

  private async many(sql: string, params: unknown[] = [], client?: PoolClient): Promise<Row[]> {
    return (await this.execute(sql, params, client)).rows;
  }

  private reusedResearch(row: Row, hash: string): { record: ResearchRecord; reused: boolean } {
    if (row.input_hash !== hash) throw new AppError('idempotency_conflict', '同一用户的幂等键对应了不同输入。');
    return { record: this.researchValue(row), reused: true };
  }

  private replyState(value: unknown): ReplyState {
    if (value !== 'reserved' && value !== 'submitted' && value !== 'unknown') throw new AppError('invalid_state', '答复状态无效。');
    return value;
  }

  private async addEventInTransaction(client: PoolClient, id: string, kind: string, message: string): Promise<ResearchEvent> {
    // Increment plus insert in the caller's transaction: no SELECT MAX race.
    const row = await this.one('UPDATE research SET event_seq = event_seq + 1 WHERE research_id = $1 RETURNING event_seq', [id], client);
    if (!row) throw new AppError('not_found', '研究不存在。');
    const seq = numberValue(row.event_seq, 'event_seq');
    const time = now();
    await this.execute('INSERT INTO events (research_id, seq, time, kind, message) VALUES ($1, $2::bigint, $3::timestamptz, $4, $5)', [id, seq, time, kind, message], client);
    return { seq, research_id: id, time, kind, message };
  }

  private eventValue(row: Row): ResearchEvent {
    return { seq: numberValue(row.seq, 'seq'), research_id: text(row.research_id, 'research_id'), time: timestamp(row.time, 'time'), kind: text(row.kind, 'kind'), message: text(row.message, 'message') };
  }

  private researchValue(row: Row): ResearchRecord {
    if (!isStatus(row.status)) throw new AppError('invalid_state', '存储字段status不是有效研究状态。');
    return {
      evidence_supplement_started:row.evidence_supplement_started===true,
      research_id: text(row.research_id, 'research_id'), user_id: text(row.user_id, 'user_id'),
      idempotency_key: text(row.idempotency_key, 'idempotency_key'), input_hash: text(row.input_hash, 'input_hash'),
      input: parsed<ResearchInput>(row.input_json, 'input_json'), harness_session_id: nullableText(row.harness_session_id, 'harness_session_id'),
      status: row.status, stage: text(row.stage, 'stage'), question: parsedNullable<Question>(row.question_json, 'question_json'),
      created_at: timestamp(row.created_at, 'created_at'), updated_at: timestamp(row.updated_at, 'updated_at'),
      started_at: nullableTimestamp(row.started_at, 'started_at'), finished_at: nullableTimestamp(row.finished_at, 'finished_at'),
      result_path: nullableText(row.result_path, 'result_path'), result: parsedNullable<ResearchResult>(row.result_json, 'result_json'),
      error: parsedNullable<{ code: string; message: string }>(row.error_json, 'error_json'), workdir: text(row.workdir, 'workdir'),
      submit_started: booleanValue(row.submit_started, 'submit_started'), cancel_reason: nullableText(row.cancel_reason, 'cancel_reason'),
    };
  }

  private publicationValue(row: Row): Publication {
    const publicId = text(row.public_id, 'public_id');
    if (!isOrigin(row.origin)) throw new AppError('invalid_state', '存储字段origin不是有效来源。');
    const policies = publicArray(parsed<unknown>(row.policies_json, 'policies_json'), 'policies_json');
    const evidence = publicArray(parsed<unknown>(row.evidence_json, 'evidence_json'), 'evidence_json');
    return {
      public_id: publicId, research_id: text(row.research_id, 'research_id'), user_id: text(row.user_id, 'user_id'), title: text(row.title, 'title'),
      published_at: timestamp(row.published_at, 'published_at'), updated_at: timestamp(row.updated_at, 'updated_at'), origin: row.origin,
      policies: policies.map((policy, index) => publicPolicy(policy, publicId, index)), evidence: evidence.map(evidenceValue),
      public_scope:nullableText(row.public_scope??null,'public_scope'),as_of:nullableText(row.as_of??null,'as_of'),
      review_note: text(row.review_note, 'review_note'), partial: booleanValue(row.partial, 'partial'), gaps: stringArray(parsed<unknown>(row.gaps_json, 'gaps_json')),
    };
  }

  private policyListValue(row: Row): PolicyListItem {
    const policy = publicObject(row.policy);
    if (!isOrigin(row.origin)) throw new AppError('invalid_state', '存储字段origin不是有效来源。');
    return {
      policy_id: text(row.policy_id, 'policy_id'), public_id: text(row.public_id, 'public_id'), title: text(policy.title, 'policy.title'),
      region: publicNullableText(policy.region, 'region'), topics: stringArray(policy.topics), summary: text(policy.summary, 'policy.summary'),
      window: windowValue(policy.window), as_of: publicNullableText(policy.as_of, 'as_of'), checked_at: publicNullableText(policy.checked_at, 'checked_at'),
      source_count: numberValue(row.source_count, 'source_count'), gap_count: numberValue(row.gap_count, 'gap_count'), origin: row.origin,
    };
  }

  private publicDetail(row: Row | undefined, policyId: string): { publication: Publication; policy: Policy } {
    if (!row) throw new AppError('not_found', '公开内容不存在。');
    const publication = this.publicationValue(row);
    const policy = publication.policies.find(item => item.policy_id === policyId);
    if (!policy) throw new AppError('not_found', '公开政策事项不存在。');
    // PolicyService merges top-level evidence, not this storage layer.
    return { publication, policy };
  }
}
