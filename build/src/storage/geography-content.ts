import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import type { Repository } from './repository.js';
import { AppError } from '../domain/errors.js';
const id = z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/);
const text = z.string().min(1).max(12000).refine(v => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v));
const texts = z.array(text).max(40);
const url = z.string().max(4000).refine(v => { try { const u = new URL(v); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; } });
const step = z.object({ id, title:text, body:text, checks:texts }).strict();
const contentSchema = z.object({
  content_id:id, dataset_id:id, title:text, updated_at:z.union([z.string().datetime({offset:true}),z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const date=new Date(v+'T00:00:00Z');return !Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===v;})]), scope:text, notice:text,
  principles:z.array(step.extend({ evidence_urls:z.array(url).max(20) }).strict()).min(1).max(20),
  workflow:z.array(step).min(1).max(20),
  workstreams:z.array(z.object({ id,title:text,status:z.enum(['recorded','pending','partial','verified']),body:text,acceptance:texts }).strict()).max(20),
  changes:z.array(z.object({ id,title:text,city_name:text,county_name:text,before:texts,after:texts,announcement_on:text.nullable(),published_on:text.nullable(),effective_on:text.nullable(),source_url:url,quote:text,tls_verified:z.boolean().nullable(),gaps:texts,area_ids:z.array(id).max(30) }).strict()).max(40),
  issues:z.array(z.object({ id,title:text,kind:id,priority:z.enum(['P0','P1','P2']),status:z.enum(['pending','partial','unverified']),area_ids:z.array(id).max(40),body:text,next_steps:texts,acceptance:texts,source_urls:z.array(url).max(20) }).strict()).max(200),
}).strict();
export type SystemContent = z.infer<typeof contentSchema>;
function canonical(v: unknown, seen = new Set<object>(), depth = 0): unknown {
  if (depth > 30) throw new AppError('invalid_input','系统方法JSON嵌套过深。');
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (!v || typeof v !== 'object' || seen.has(v)) throw new AppError('invalid_input','系统方法必须是无循环JSON内容。');
  if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw new AppError('invalid_input','系统方法只接受普通JSON对象。');
  seen.add(v);
  const result = Array.isArray(v) ? v.map(x=>canonical(x,seen,depth+1)) : Object.fromEntries(Object.keys(v).sort().map(k => [k,canonical((v as Record<string,unknown>)[k],seen,depth+1)]));
  seen.delete(v); return result;
}
export function validateSystemContent(input: unknown): { content:SystemContent; datahash:string } {
  const raw = JSON.stringify(canonical(input));
  if (Buffer.byteLength(raw)>2*1024*1024) throw new AppError('invalid_input','系统方法内容超过2MiB。');
  const parsed = contentSchema.safeParse(input);
  if (!parsed.success) throw new AppError('invalid_input','系统方法内容格式无效：'+parsed.error.issues.slice(0,4).map(x=>x.path.join('.')+' '+x.message).join('；'));
  const content=parsed.data;
  for (const group of [content.principles,content.workflow,content.workstreams,content.changes,content.issues]) {
    if (new Set(group.map(x=>x.id)).size !== group.length) throw new AppError('invalid_input','系统方法同组内容ID重复。');
  }
  const json=JSON.stringify(canonical(content));
  if (Buffer.byteLength(json)>2*1024*1024) throw new AppError('invalid_input','系统方法内容超过2MiB。');
  return {content,datahash:createHash('sha256').update(json).digest('hex')};
}
export async function systemContentFor(client: PoolClient, datasetId:string): Promise<SystemContent|null> {
  const r=await client.query('SELECT payload FROM geo_system_content WHERE dataset_id=$1 AND active',[datasetId]);
  return r.rows[0]?.payload ?? null;
}
export function scopedSystemContent(content:SystemContent|null, areaIds:string[]) {
  if (!content) return null;
  const ids=new Set(areaIds);
  return { ...content, issues:content.issues.filter(x=>!x.area_ids.length||x.area_ids.some(k=>ids.has(k))), changes:content.changes.filter(x=>x.area_ids.some(k=>ids.has(k))) };
}
export function contentNextSteps(content: ReturnType<typeof scopedSystemContent>, slots:{kind:string;registered:number;http_checked:number}[], isAdministrative:boolean) {
  const result:{kind:string;title:string;status:string;body:string;acceptance:string[];source_urls:string[]}[]=[];
  if (!isAdministrative) result.push({kind:'classification',title:'先核清候选单位的性质与法定归属',status:'pending',body:'当前是非行政候选。先核对是否功能区、历史名称或服务管理单位，不能将其计入法定县镇分母。',acceptance:['取得正式依据及与行政节点的明确关系后另版发布；保留原始目录记录。'],source_urls:[]});
  for (const issue of content?.issues ?? []) result.push({kind:issue.kind,title:issue.title,status:issue.status,body:issue.body,acceptance:[...issue.next_steps,...issue.acceptance],source_urls:issue.source_urls});
  const names:Record<string,string>={government_home:'政府主站',policy_catalog:'政策目录',govinfo:'政务公开',service_directory:'政务服务入口',township_directory:'镇街目录'};
  for (const slot of slots) {
    if (slot.kind==='township_directory'&&!isAdministrative) continue;
    if (!slot.registered) result.push({kind:'source_discovery',title:'补充'+(names[slot.kind]??slot.kind),status:'pending',body:'本轮尚未登记该类来源；从上级政府/主管部门的官方导航发现并核验，不猜网址，也不推断没有政策。',acceptance:['记录原始URL、发现页、实际检查时间与结果；明确是否父级共享栏目。'],source_urls:[]});
    else if (!slot.http_checked) result.push({kind:'source_check',title:'核验'+(names[slot.kind]??slot.kind)+'的可达性与身份',status:'pending',body:'已有目录链接不等于目标页已读取。保留异常原因，不将HTTP200当作政策内容完整。',acceptance:['核对政府身份、页面用途与正文/附件获取情况；失败仍保留缺口。'],source_urls:[]});
  }
  return result.slice(0,40);
}
export class GeographyContentRepository {
  constructor(private readonly repository:Repository) {}
  async importContent(input:unknown) {
    const {content,datahash}=validateSystemContent(input);
    return this.repository.writeGeography(async client=>{
      await client.query('LOCK TABLE geo_system_content IN SHARE ROW EXCLUSIVE MODE');
      const dataset=await client.query('SELECT dataset_id FROM geo_datasets WHERE dataset_id=$1',[content.dataset_id]);
      if (!dataset.rows.length) throw new AppError('invalid_input','系统方法对应的区划快照不存在。');
      const ids=[...new Set([...content.issues,...content.changes].flatMap(x=>x.area_ids))];
      if (ids.length) {
        const exists=await client.query('SELECT area_id FROM geo_areas WHERE dataset_id=$1 AND area_id=ANY($2::text[])',[content.dataset_id,ids]);
        if (exists.rows.length!==ids.length) throw new AppError('invalid_input','系统方法引用了不属于该快照的地区。');
      }
      const old=await client.query('SELECT datahash FROM geo_system_content WHERE content_id=$1',[content.content_id]);
      if (old.rows.length&&old.rows[0].datahash!==datahash) throw new AppError('idempotency_conflict','系统方法版本已对应不同内容，请发布新版本。');
      if (!old.rows.length) await client.query('INSERT INTO geo_system_content(content_id,dataset_id,datahash,payload,active) VALUES($1,$2,$3,$4::jsonb,FALSE)',[content.content_id,content.dataset_id,datahash,JSON.stringify(content)]);
      await client.query('UPDATE geo_system_content SET active=FALSE WHERE dataset_id=$1 AND active',[content.dataset_id]);
      await client.query('UPDATE geo_system_content SET active=TRUE WHERE content_id=$1',[content.content_id]);
      return {content_id:content.content_id,dataset_id:content.dataset_id,reused:!!old.rows.length,datahash,principles:content.principles.length,workflow:content.workflow.length,changes:content.changes.length,issues:content.issues.length};
    });
  }
}
export const GEOGRAPHY_CONTENT_SQL = `
  CREATE TABLE geo_system_content (
    content_id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES geo_datasets(dataset_id),
    datahash TEXT NOT NULL CHECK (length(datahash)=64),
    payload JSONB NOT NULL CHECK(jsonb_typeof(payload)='object'),
    active BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX geo_system_content_one_active ON geo_system_content(dataset_id) WHERE active;
`;
