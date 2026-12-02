import { AppError } from './errors.js';
import { policyQuery } from './validation.js';
import type { Evidence, Page, Policy, PolicyListItem, PolicyQuery, Principal, Publication } from './types.js';
import type { Repository } from '../storage/repository.js';
import type { MaintenanceRepository } from '../maintenance/repository.js';
export function policySummary(policy: Policy, origin: 'real' | 'demo', publicId?: string): PolicyListItem {
  return { policy_id: policy.policy_id, ...(publicId ? { public_id: publicId } : {}), title: policy.title, region: policy.region, topics: policy.topics, summary: policy.summary, window: policy.window, as_of: policy.as_of, checked_at: policy.checked_at, source_count: new Set(policy.documents.map(d => d.source_url).filter(Boolean)).size, gap_count: policy.gaps.length, origin };
}
function matches(policy: Policy, q: PolicyQuery): boolean {
  const query = q.query?.toLocaleLowerCase() ?? '';
  const haystack = [policy.title, policy.region ?? '', policy.summary, policy.next_step ?? '', ...policy.topics, ...policy.conditions, ...policy.exceptions, ...policy.gaps, ...policy.documents.map(d => d.title + ' ' + (d.source_url ?? ''))].join(' ').toLocaleLowerCase();
  return (!query || haystack.includes(query)) && (!q.region || (policy.region ?? '').toLocaleLowerCase() === q.region.toLocaleLowerCase()) && (!q.topic || policy.topics.some(t => t.toLocaleLowerCase() === q.topic!.toLocaleLowerCase())) && (!q.window || policy.window.status === q.window);
}
function withTopLevelEvidence(policy: Policy, evidence: Evidence[]): Policy {
  const docs = new Set(policy.documents.map(d => d.document_id));
  const combined = new Map(policy.evidence.map(e => [e.evidence_id, e]));
  for (const item of evidence) if (docs.has(item.document_id) && !combined.has(item.evidence_id)) combined.set(item.evidence_id, item);
  return { ...policy, evidence: [...combined.values()] };
}
export class PolicyService {
  constructor(private readonly repository: Repository, private readonly maintenance?: MaintenanceRepository) {}
  async search(principal: Principal | null, input: unknown): Promise<Page<PolicyListItem>> {
    const q = policyQuery(input);
    if (q.collection !== 'research') { const page = await this.repository.searchPublic(q); return this.withMaintenance(page); }
    if (!principal || !q.research_id) throw new AppError('not_found', '需要当前用户的研究任务。', 404);
    const task = await this.repository.getResearch(principal.user_id, q.research_id);
    if (!task.result) throw new AppError('not_ready', '该任务尚无结构化结果。', 409);
    const selected = task.result.policies.filter(p => matches(p, q));
    const offset = q.offset ?? 0, limit = q.limit ?? 20;
    return { items: selected.slice(offset, offset + limit).map(p => policySummary(p, task.result!.origin)), total: selected.length, limit, offset, next_offset: offset + limit < selected.length ? offset + limit : null };
  }
  async get(principal: Principal | null, policyId: string, collection: string, researchId?: string) {
    if (collection === 'research') {
      if (!principal || !researchId) throw new AppError('not_found', '研究事项不存在。', 404);
      const task = await this.repository.getResearch(principal.user_id, researchId);
      const policy = task.result?.policies.find(p => p.policy_id === policyId);
      if (!policy || !task.result) throw new AppError(task.result ? 'not_found' : 'not_ready', task.result ? '事项不存在。' : '研究结果尚未就绪。', task.result ? 404 : 409);
      return { policy: withTopLevelEvidence(policy, task.result.evidence), origin: task.result.origin, review_note: task.result.review_note, partial: task.result.partial, research_gaps: task.result.gaps };
    }
    const found = await this.repository.getPublicPolicyById(policyId);
    return this.publicView(found.publication, found.policy);
  }
  async catalog(input: unknown) {
    const q = policyQuery(input);
    if (q.collection !== 'public') throw new AppError('invalid_input', '公共目录不查询私人任务。');
    const catalog = await this.repository.catalog(q); return this.withMaintenance(catalog);
  }
  async publicDetail(publicId: string, policyId: string) {
    const { publication, policy } = await this.repository.getPublicPolicy(publicId, policyId);
    if (publication.origin !== 'real') throw new AppError('not_found', '公开事项不存在。', 404);
    return this.publicView(publication, policy);
  }
  private async withMaintenance<T extends {items:PolicyListItem[]}>(page:T):Promise<T> {
    if (!this.maintenance) return page;
    const statuses = await this.maintenance.publicationStatus([...new Set(page.items.map(item=>item.public_id).filter((value):value is string=>!!value))]);
    return {...page,items:page.items.map(item=>({...item,maintenance:item.public_id?statuses[item.public_id]??null:null}))};
  }
  private async publicView(publication: Publication, policy: Policy) {
    const maintenance = this.maintenance ? (await this.maintenance.publicationStatus([publication.public_id]))[publication.public_id]??null : null;
    return { maintenance, public_id: publication.public_id, published_at: publication.published_at, updated_at: publication.updated_at, origin: publication.origin, partial: publication.partial, research_gaps: publication.gaps, review_note: publication.review_note, policy: withTopLevelEvidence(policy, publication.evidence) };
  }
  async publish(principal: Principal, researchId: string, title?: string) {
    const publication = await this.repository.publishResearch(principal.user_id, researchId, title);
    return { public_id: publication.public_id, published_at: publication.published_at, updated_at: publication.updated_at, origin: publication.origin, partial: publication.partial, policy_count: publication.policies.length };
  }
  async unpublish(principal: Principal, researchId: string) { return { removed: await this.repository.unpublishResearch(principal.user_id, researchId) }; }
}
