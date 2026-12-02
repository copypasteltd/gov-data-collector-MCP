import { AppError } from './errors.js';
import { policyQuery, sourceText, dateValue } from './validation.js';
import { deriveWindow } from './window-assessment.js';
import {renderPublicPolicyReport} from './report.js';
import type { Evidence, Page, Policy, PolicyListItem, PolicyQuery, Principal, Publication } from './types.js';
import type { Repository } from '../storage/repository.js';
import type { MaintenanceRepository } from '../maintenance/repository.js';
import type {PublicReviewDeclarationStore}from'../maintenance/review-declarations.js';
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
  constructor(private readonly repository: Repository, private readonly maintenance?: MaintenanceRepository, private readonly clock?:()=>Date,private readonly declarations?:PublicReviewDeclarationStore) {
    if(maintenance&&!maintenance.usesRepository(repository)||declarations&&!declarations.usesRepository(repository))throw new AppError('invalid_state','公开读取的存储、维护和声明必须使用同一仓储。');
  }
  async search(principal: Principal | null, input: unknown): Promise<Page<PolicyListItem>> {
    const q = policyQuery(input);
    if (q.collection !== 'research') return this.repository.readPublicSnapshot(async()=>{const page=await this.repository.searchPublic(q);return this.withMaintenance(page);},this.clock?.());
    if (!principal || !q.research_id) throw new AppError('not_found', '需要当前用户的研究任务。', 404);
    const task = await this.repository.getResearch(principal.user_id, q.research_id);
    if (!task.result) throw new AppError('not_ready', '该任务尚无结构化结果。', 409);
    const at=(this.clock?.()??new Date());
    const selected = task.result.policies.map(policy=>({...policy,window:deriveWindow(policy.window,at)})).filter(p => matches(p, q));
    const offset = q.offset ?? 0, limit = q.limit ?? 20;
    return { items: selected.slice(offset, offset + limit).map(p => policySummary(p, task.result!.origin)), total: selected.length, limit, offset, next_offset: offset + limit < selected.length ? offset + limit : null };
  }
  async get(principal: Principal | null, policyId: string, collection: string, researchId?: string) {
    if (collection === 'research') {
      if (!principal || !researchId) throw new AppError('not_found', '研究事项不存在。', 404);
      const task = await this.repository.getResearch(principal.user_id, researchId);
      const policy = task.result?.policies.find(p => p.policy_id === policyId);
      if (!policy || !task.result) throw new AppError(task.result ? 'not_found' : 'not_ready', task.result ? '事项不存在。' : '研究结果尚未就绪。', task.result ? 404 : 409);
      return { policy: {...withTopLevelEvidence(policy, task.result.evidence),window:deriveWindow(policy.window,(this.clock?.()??new Date()))}, origin: task.result.origin, review_note: task.result.review_note, partial: task.result.partial, research_gaps: task.result.gaps };
    }
    return this.repository.readPublicSnapshot(async at=>{const found=await this.repository.getPublicPolicyById(policyId);return this.publicView(found.publication,found.policy,at);},this.clock?.());
  }
  async catalog(input: unknown) {
    const q = policyQuery(input);
    if (q.collection !== 'public') throw new AppError('invalid_input', '公共目录不查询私人任务。');
    return this.repository.readPublicSnapshot(async()=>{const catalog=await this.repository.catalog(q);return this.withMaintenance(catalog);},this.clock?.());
  }
  async publicDetail(publicId: string, policyId: string) {
    return this.repository.readPublicSnapshot(async at=>{
      const {publication,policy}=await this.repository.getPublicPolicy(publicId,policyId);
      if(publication.origin!=='real')throw new AppError('not_found','公开事项不存在。',404);
      return this.publicView(publication,policy,at);
    },this.clock?.());
  }
  async publicReport(publicId:string,policyId:string){return{format:'markdown',report:renderPublicPolicyReport(await this.publicDetail(publicId,policyId))};}
  private async withMaintenance<T extends {items:PolicyListItem[]}>(page:T):Promise<T> {
    if (!this.maintenance&&!this.declarations) return page;
    const ids=[...new Set(page.items.map(item=>item.public_id).filter((value):value is string=>!!value))];
    const declarations=this.declarations?await this.declarations.states(ids):null;
    const statuses = this.maintenance?await this.maintenance.publicationStatus([...new Set(page.items.map(item=>item.public_id).filter((value):value is string=>!!value))]):{};
    return {...page,items:page.items.map(item=>({...item,maintenance:item.public_id?statuses[item.public_id]??null:null,...(declarations&&item.public_id?{operational_review:declarations[item.public_id]}:{})}))};
  }
  private async publicView(publication: Publication, policy: Policy,at:Date) {
    const maintenance = this.maintenance ? (await this.maintenance.publicationStatus([publication.public_id]))[publication.public_id]??null : null;
    const operational_review=this.declarations?await this.declarations.state(publication.public_id):undefined;
    return {...(operational_review?{operational_review}:{}),public_scope:publication.public_scope??null,as_of:publication.as_of??null,scope_notice:publication.public_scope?'公开范围经拥有者确认；未覆盖部分不作穷尽声明。':'该副本未单独确认公开研究范围；不能据此推定已全面检索。',maintenance, public_id: publication.public_id, published_at: publication.published_at, updated_at: publication.updated_at, origin: publication.origin, partial: publication.partial, research_gaps: publication.gaps, review_note: publication.review_note, policy: {...withTopLevelEvidence(policy, publication.evidence),window:deriveWindow(policy.window,at)} };
  }
  async publish(principal: Principal, researchId: string, title?: string, publicContext?:{public_scope?:unknown;as_of?:unknown}) {
    const context=publicContext?{...(publicContext.public_scope!==undefined?{public_scope:publicContext.public_scope===null?null:sourceText(publicContext.public_scope,'public_scope',20000,true)}:{}),...(publicContext.as_of!==undefined?{as_of:dateValue(publicContext.as_of,'as_of')}:{})}:undefined;
    const publication = await this.repository.publishResearch(principal.user_id, researchId, title,context);
    return { public_id: publication.public_id, published_at: publication.published_at, updated_at: publication.updated_at, origin: publication.origin, partial: publication.partial, policy_count: publication.policies.length };
  }
  async unpublish(principal: Principal, researchId: string) { return { removed: await this.repository.unpublishResearch(principal.user_id, researchId) }; }
}
