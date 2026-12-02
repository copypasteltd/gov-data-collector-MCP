import { AppError } from './errors.js';
import {documentProvenance} from './provenance.js';
import type { Evidence, Limits, Policy, PolicyDocument, PolicyQuery, PolicyWindow, ResearchInput, ResearchResult } from './types.js';
export const statuses = ['queued', 'starting', 'running', 'needs_input', 'cancel_pending', 'interrupted', 'completed', 'failed', 'cancelled'] as const;
export function object(value: unknown, name = 'input'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('invalid_input', name + '必须是对象。');
  return value as Record<string, unknown>;
}
export function fields(value: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new AppError('invalid_input', '包含不支持的字段。');
}
/** Validate source text without rewriting whitespace, line breaks or Unicode. */
export function sourceText(value: unknown, name: string, max: number, required = false): string {
  if (value === undefined || value === null) { if (required) throw new AppError('invalid_input', name + '不能为空。'); return ''; }
  if (typeof value !== 'string' || value.length > max) throw new AppError('invalid_input', name + '必须是有界文本。');
  if (required && !value.trim()) throw new AppError('invalid_input', name + '不能为空。');
  if (Array.from(value).some(char => { const c = char.charCodeAt(0); return c < 32 && c !== 9 && c !== 10 && c !== 13; })) throw new AppError('invalid_input', name + '包含控制字符。');
  return value;
}
export function string(value: unknown, name: string, max = 4000, required = false): string {
  return sourceText(value, name, max, required).trim();
}
export function integer(value: unknown, name: string, fallback: number, min: number, max: number): number {
  const number = value === undefined ? fallback : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < min || number > max) throw new AppError('invalid_input', name + '必须在允许的整数范围内。');
  return number;
}
export function id(value: unknown, name: string): string {
  const result = string(value, name, 160, true);
  if (!/^[a-zA-Z0-9_-]+$/.test(result)) throw new AppError('invalid_input', name + '格式不正确。');
  return result;
}
export function key(value: unknown): string { return string(value, 'idempotency_key', 128, true); }
export function textList(value: unknown, name: string, maxItems = 200, maxLength = 6000): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw new AppError('invalid_input', name + '必须是有界数组。');
  return value.map(item => string(item, name, maxLength, true));
}
export function sourceUrl(value: unknown): string | null {
  const s = string(value, 'source_url', 3000); if (!s) return null;
  try { const u = new URL(s); if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error(); return u.href; }
  catch { throw new AppError('invalid_input', '来源链接格式不正确。'); }
}
/** Preserve source precision. Do not invent a day, time or timezone. */
export function dateValue(value: unknown, name: string): string | null {
  const raw = sourceText(value, name, 80), s = raw.trim(); if (!s) return null;
  const match = /^([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/.exec(s);
  const validDate = (year: number, month: number, day: number) => {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= (days[month - 1] ?? 0);
  };
  if (match) {
    const year = Number(match[1]), month = match[2] === undefined ? 1 : Number(match[2]), day = match[3] === undefined ? 1 : Number(match[3]);
    if (validDate(year, month, day)) return raw;
  } else {
    const instant = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:[.][0-9]{1,9})?(Z|[+-]([0-9]{2}):([0-9]{2}))$/.exec(s);
    if (instant && validDate(Number(instant[1]), Number(instant[2]), Number(instant[3])) && Number(instant[4]) < 24 && Number(instant[5]) < 60 && Number(instant[6]) < 60 && (instant[7] === 'Z' || (Number(instant[8]) < 24 && Number(instant[9]) < 60)) && Number.isFinite(Date.parse(s))) return raw;
  }
  throw new AppError('invalid_input', name + '日期格式不正确：保留年、年月、日期，完整时间必须含时区。');
}
/** Only compare equally precise calendar values or two explicit timezone instants. */
function compareWindowDates(start: string, end: string): number | null {
  const left = start.trim(), right = end.trim();
  const calendar = /^[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?$/;
  if (calendar.test(left) && calendar.test(right)) return left.length === right.length ? (left === right ? 0 : left > right ? 1 : -1) : null;
  const instant = /^(.{19})(?:[.]([0-9]{1,9}))?(Z|[+-][0-9]{2}:[0-9]{2})$/;
  const a = instant.exec(left), b = instant.exec(right);
  if (!a?.[1] || !a[3] || !b?.[1] || !b[3] || a[3] === '-00:00' || b[3] === '-00:00') return null;
  const aSecond = Date.parse(a[1] + a[3]), bSecond = Date.parse(b[1] + b[3]);
  if (aSecond !== bSecond) return aSecond > bSecond ? 1 : -1;
  // Date.parse truncates sub-millisecond digits; compare source fractions separately.
  const aFraction = (a[2] ?? '').padEnd(9, '0'), bFraction = (b[2] ?? '').padEnd(9, '0');
  return aFraction === bFraction ? 0 : aFraction > bFraction ? 1 : -1;
}
function addGap(gaps: string[], message: string): void {
  if (gaps.includes(message)) return;
  if (gaps.length >= 200) throw new AppError('invalid_input', 'gaps超过允许数量；请合并重复提醒并保留实际缺口。');
  gaps.push(message);
}
export function startInput(value: unknown, defaults: Limits, ceilings: Limits): { input: ResearchInput; idempotencyKey: string } {
  const v = object(value); fields(v, ['objective', 'idempotency_key', 'region', 'as_of', 'seed_urls', 'limits']);
  const l = v.limits === undefined ? {} : object(v.limits, 'limits'); fields(l, ['max_runtime_seconds', 'max_turns']);
  const seeds = textList(v.seed_urls, 'seed_urls', 20, 3000).map(s => sourceUrl(s) as string);
  return { idempotencyKey: key(v.idempotency_key), input: {
    objective: string(v.objective, 'objective', 6000, true), region: string(v.region, 'region', 200) || null,
    as_of: dateValue(v.as_of, 'as_of'), seed_urls: seeds,
    limits: { max_runtime_seconds: integer(l.max_runtime_seconds, 'max_runtime_seconds', defaults.max_runtime_seconds, 30, ceilings.max_runtime_seconds), max_turns: integer(l.max_turns, 'max_turns', defaults.max_turns, 1, ceilings.max_turns) }
  } };
}
export function policyQuery(value: unknown): PolicyQuery {
  const v = object(value); fields(v, ['query', 'region', 'topic', 'window', 'collection', 'research_id', 'limit', 'offset']);
  const collection = v.collection ?? 'public';
  if (collection !== 'public' && collection !== 'research') throw new AppError('invalid_input', 'collection必须为public或research。');
  const researchId = v.research_id === undefined ? undefined : id(v.research_id, 'research_id');
  if (collection === 'research' && !researchId) throw new AppError('invalid_input', '查询研究内容必须指定research_id。');
  if (collection === 'public' && researchId) throw new AppError('invalid_input', '公开查询不接受research_id。');
  const window = string(v.window, 'window', 30);
  if (window && !['open', 'closed', 'upcoming', 'unknown', 'not_applicable'].includes(window)) throw new AppError('invalid_input', 'window不支持该值。');
  return { query: string(v.query, 'query', 500), region: string(v.region, 'region', 200), topic: string(v.topic, 'topic', 200), window, collection, research_id: researchId, limit: integer(v.limit, 'limit', 20, 1, 50), offset: integer(v.offset, 'offset', 0, 0, 100000) };
}
function doc(value: unknown): PolicyDocument {
  const v = object(value, 'document');
  return {...documentProvenance(v),document_id: id(v.document_id, 'document_id'), title: string(v.title, 'document.title', 1000, true), kind: string(v.kind, 'document.kind', 80) || 'unknown', source_url: sourceUrl(v.source_url), read_at: dateValue(v.read_at, 'read_at'), parent_document_id: v.parent_document_id ? id(v.parent_document_id, 'parent_document_id') : null, relation: string(v.relation, 'relation', 200) || null };
}
function evidence(value: unknown): Evidence {
  const v = object(value, 'evidence');
  return { evidence_id: id(v.evidence_id, 'evidence_id'), document_id: id(v.document_id, 'document_id'), quote: sourceText(v.quote, 'quote', 20000, true), locator: string(v.locator, 'locator', 2000) || null };
}
function array<T>(value: unknown, name: string, parse: (v: unknown) => T, max = 500): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) throw new AppError('invalid_input', name + '必须是有界数组。');
  return value.map(parse);
}
function unique(values: string[], name: string): void { if (new Set(values).size !== values.length) throw new AppError('invalid_input', name + '重复。'); }
function policy(value: unknown, topEvidence: Map<string, Evidence>): Policy {
  const v = object(value, 'policy');
  for (const field of ['documents', 'evidence', 'conditions', 'exceptions', 'gaps', 'topics'] as const) if (!Array.isArray(v[field])) throw new AppError('invalid_input', '事项必须显式包含数组' + field + '，未知使用空数组并列明缺口。');
  const documents = array(v.documents, 'documents', doc, 200), citations = array(v.evidence, 'evidence', item => {
    if (typeof item !== 'string') return evidence(item);
    const reference = topEvidence.get(id(item, 'evidence_id'));
    if (!reference) throw new AppError('invalid_input', '事项引用ID在顶层evidence中不存在，未补造引用。');
    return { ...reference };
  });
  unique(documents.map(d => d.document_id), 'document_id'); unique(citations.map(e => e.evidence_id), 'evidence_id');
  const knownDocs = new Set(documents.map(d => d.document_id));
  const byId = new Map(documents.map(d => [d.document_id, d]));
  for (const document of documents) {
    const ancestors = new Set<string>([document.document_id]);
    let parent = document.parent_document_id;
    while (parent) {
      if (!knownDocs.has(parent)) throw new AppError('invalid_input', '文档关系缺少父文档。');
      if (ancestors.has(parent)) throw new AppError('invalid_input', '文档关系存在循环，不能生成错误资料链。');
      ancestors.add(parent); parent = byId.get(parent)?.parent_document_id ?? null;
    }
  }
  for (const e of citations) if (!knownDocs.has(e.document_id)) throw new AppError('invalid_input', '引用缺少关联文档。');
  const w = v.window == null ? {} : object(v.window, 'window'); const status = w.status ?? 'unknown';
  if (typeof status !== 'string' || !['open', 'closed', 'upcoming', 'unknown', 'not_applicable'].includes(status)) throw new AppError('invalid_input', 'window.status不支持。');
  const start = dateValue(w.start, 'window.start'), end = dateValue(w.end, 'window.end');
  const gaps = [...new Set(textList(v.gaps, 'gaps'))];
  if (start !== null && end !== null) {
    const order = compareWindowDates(start, end);
    if (order !== null && order > 0) throw new AppError('invalid_input', 'window.start不能晚于window.end；仅比较相同精度日期或明确带区时间。');
    if (order === null) addGap(gaps, '窗口起止时间精度不同或时区口径不明，无法直接判定先后；未补造日期或时区，需回原文确认。');
  }
  const nextStepValue = Array.isArray(v.next_step) ? textList(v.next_step, 'next_step', 30, 8000).join('\n') : v.next_step;
  return { policy_id: id(v.policy_id, 'policy_id'), title: string(v.title, 'title', 1000, true), region: string(v.region, 'region', 200) || null, topics: [...new Set(textList(v.topics, 'topics', 30, 200))], summary: string(v.summary, 'summary', 20000, true), conditions: textList(v.conditions, 'conditions'), exceptions: textList(v.exceptions, 'exceptions'), window: { status: status as PolicyWindow['status'], start, end, note: string(w.note, 'window.note', 4000) || null }, next_step: string(nextStepValue, 'next_step', 8000) || null, documents, evidence: citations, gaps, as_of: dateValue(v.as_of, 'as_of'), checked_at: dateValue(v.checked_at, 'checked_at') };
}
export function researchResult(value: unknown, researchId: string): ResearchResult {
  const v = object(value, 'result');
  for (const field of ['policies', 'evidence', 'gaps'] as const) if (!Array.isArray(v[field])) throw new AppError('invalid_input', '研究结果必须显式包含数组' + field + '，不得将缺字段当成空结果。');
  if (v.research_id !== undefined && v.research_id !== researchId) throw new AppError('invalid_input', '结果research_id与任务不一致。');
  if (v.origin !== 'real' && v.origin !== 'demo') throw new AppError('invalid_input', '结果必须明确origin=real或demo。');
  if (typeof v.partial !== 'boolean') throw new AppError('invalid_input', '结果必须明确partial。');
  const citations = array(v.evidence, 'evidence', evidence, 1000);
  unique(citations.map(item => item.evidence_id), '顶层evidence_id');
  const topEvidence = new Map(citations.map(item => [item.evidence_id, item]));
  const policies = array(v.policies, 'policies', item => policy(item, topEvidence), 200); unique(policies.map(p => p.policy_id), 'policy_id');
  const documentIndex = new Map<string, string>();
  for (const document of policies.flatMap(p => p.documents)) {
    const encoded = JSON.stringify(document);
    const previous = documentIndex.get(document.document_id);
    if (previous !== undefined && previous !== encoded) throw new AppError('invalid_input', '同document_id引用了不同文档。');
    documentIndex.set(document.document_id, encoded);
  }
  const allDocs = new Set(documentIndex.keys());
  for (const e of citations) if (!allDocs.has(e.document_id)) throw new AppError('invalid_input', '顶层引用缺少事项文档。');
  const evidenceIndex = new Map<string, string>();
  for (const citation of [...policies.flatMap(p => p.evidence), ...citations]) {
    const encoded = JSON.stringify(citation);
    const previous = evidenceIndex.get(citation.evidence_id);
    if (previous !== undefined && previous !== encoded) throw new AppError('invalid_input', '同evidence_id引用了不同证据。');
    evidenceIndex.set(citation.evidence_id, encoded);
  }
  // Completion is a process state, not proof of source coverage or human review.
  // Only report observable structural gaps; never infer a missing policy or approval.
  for (const item of policies) {
    const docs = new Set(item.documents.map(document => document.document_id));
    const related = [...item.evidence, ...citations.filter(citation => docs.has(citation.document_id))];
    if (!item.documents.length) addGap(item.gaps, '尚未提供来源文档，无法沿资料链核对事项内容。');
    const missingUrls = item.documents.filter(document => !document.source_url);
    if (missingUrls.length) addGap(item.gaps, '有' + missingUrls.length + '份文档缺少原文来源链接，需逐项查看documents[].source_url。');
    const unread = item.documents.filter(document => !document.read_at);
    if (unread.length) addGap(item.gaps, '有' + unread.length + '份文档未标注实际读取时间，需逐项查看documents[].read_at；不能视为已阅读全文。');
    if (!related.length) addGap(item.gaps, '尚未提供关联原文引用；仅有摘要或链接不代表结论已核实。');
    if (related.some(citation => !citation.locator)) addGap(item.gaps, '部分原文引用没有定位信息，需回来源文档查找；未补造页码或段落。');
    if (!item.checked_at) addGap(item.gaps, '未提供内容检查时间标注（checked_at），无法据此判断是否已核查；非空时间标记本身也不等于已核实。');
  }
  const gaps = [...new Set(textList(v.gaps, 'gaps'))];
  if (!policies.length) addGap(gaps, '本次未形成政策事项，不代表研究范围内不存在政策；需结合scope核实实际覆盖。');
  if (policies.some(item => item.gaps.length)) addGap(gaps, '部分事项仍有来源、核实或覆盖缺口，请逐项查看policies[].gaps；任务结束不等于内容审定。');
  if (v.partial && !gaps.length) addGap(gaps, '研究声明为部分结果但未列明具体缺口，仍需补充未覆盖范围或未解决问题。');
  return { research_id: researchId, summary: string(v.summary, 'summary', 50000, true), scope: string(v.scope, 'scope', 4000, true), as_of: dateValue(v.as_of, 'as_of'), policies, evidence: citations, gaps, partial: v.partial || gaps.length > 0, origin: v.origin, review_note: string(v.review_note, 'review_note', 4000) || 'DeepSeek Harness机器整理，未声明人工审定。' };
}
