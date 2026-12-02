import { AppError } from '../domain/errors.js';

export type DiscoveryMode = 'off'|'review'|'auto';
export type DiscoveryStatus = 'new'|'admitted'|'dismissed';
export interface DiscoverySettings { discovery_mode:DiscoveryMode; discovery_terms:string[]; discovery_limit:number; }
export interface CandidateAdmission {eligible:boolean;automatic_eligible:boolean;blockers:string[];automatic_blockers:string[];checked_at:string;earliest_budget_reset_at:string|null;budget:{research_used:number;research_limit:number;unresolved_runs:number;pending_limit:number;unresearched_children:number;child_limit:number};notice:string;}
export interface DiscoveryCandidate { admission?:CandidateAdmission; candidate_id:string; watch_id:string; source_id:string; url:string; title:string; document_kind:'html'|'pdf'; first_seen:string; last_seen:string; status:DiscoveryStatus; child_watch_id:string|null; decision_note:string|null; }
export interface DiscoveryPage { items:DiscoveryCandidate[]; total:number; limit:number; offset:number; next_offset:number|null; }
export interface CandidateLink { url:string; title:string; document_kind:'html'|'pdf'; }

// Pure validation only: omitted settings always leave discovery disabled.
export function validateDiscoverySettings(input:unknown = {}, parentWatchId?:string|null):DiscoverySettings {
  const value = input && typeof input==='object' && !Array.isArray(input) ? input as Record<string,unknown> : {};
  const mode=value.discovery_mode??'off', raw=value.discovery_terms??[], limit=value.discovery_limit??30;
  if (!['off','review','auto'].includes(String(mode)) || typeof mode!=='string') throw new AppError('invalid_input','发现模式必须是 off、review 或 auto。');
  if (!Array.isArray(raw) || raw.length>30 || raw.some(t=>typeof t!=='string'||!t.trim()||t.trim().length>100)) throw new AppError('invalid_input','发现关键词必须是最多30项、每项1至100字符的字符串数组。');
  const terms=[...new Set((raw as string[]).map(t=>t.trim()))];
  if (!Number.isInteger(limit) || Number(limit)<1 || Number(limit)>100) throw new AppError('invalid_input','发现候选上限必须是1至100的整数。');
  if (mode!=='off' && !terms.length) throw new AppError('invalid_input','开启发现必须明确授权至少一个关键词。');
  if ((parentWatchId??value.parent_watch_id) && mode!=='off') throw new AppError('invalid_input','文档子监测不得再次发现候选。');
  return {discovery_mode:mode as DiscoveryMode,discovery_terms:terms,discovery_limit:Number(limit)};
}

export function canonicalDiscoveryUrl(value:unknown):string|null {
  if (typeof value!=='string' || value.length>3000 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const u=new URL(value);
    if (!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!(u.hostname==='gov.cn'||u.hostname.endsWith('.gov.cn'))) return null;
    u.hash='';
    return u.href.length<=3000?u.href:null;
  } catch { return null; }
}

function documentLike(url:string,kind:'html'|'pdf'):boolean {
  const u=new URL(url), path=u.pathname.toLowerCase();
  if (path.endsWith('/') || /(?:^|\/)(?:index|default|home|list)(?:[_-]\d+)?(?:\.[a-z0-9]+)?$/.test(path)) return false;
  if (kind==='pdf') return /\.pdf$/i.test(path);
  return /(?:^|\/)(?:content(?:[_\/-]|$)|post[_\/-]|article(?:[_\/-]|$)|t\d{6,}[_\/.])/.test(path)
    || /\/(?:20\d{2})[-/]?\d{2}[-/]?\d{2}\/(?:[^/]+\.(?:html?|shtml))$/.test(path)
    || /(?:content|article)\.aspx?$/.test(path)&&[...u.searchParams.keys()].some(k=>/^(?:id|articleid|contentid)$/i.test(k)&&/^\d+$/.test(u.searchParams.get(k)??''));
}

/** Shared current-scope classification. Historical redirect-host provenance is not reconstructed here. */
export function candidateDocumentBlockers(watch:Partial<DiscoverySettings>,candidate:{url:unknown;title:unknown;document_kind:unknown}):string[]{
 const url=canonicalDiscoveryUrl(candidate.url),title=candidate.title,kind=candidate.document_kind;
 if(!url||!['html','pdf'].includes(String(kind))||typeof title!=='string'||!title.trim()||title.length>1000||!documentLike(url,kind as 'html'|'pdf'))return['invalid_document'];
 const terms=Array.isArray(watch.discovery_terms)?watch.discovery_terms.filter((term):term is string=>typeof term==='string'&&!!term.trim()):[];
 if(!terms.some(term=>title.includes(term)))return['terms_mismatch'];
 if(!/政策|通知|办法|指南|公告|申报|补贴/.test(title)||/统计|新闻首页|新闻中心|网站首页|栏目首页|(?:个人|人员|获奖|受助|拟享受|享受).{0,20}名单|名单.{0,20}公示|第.{1,10}批次.{0,30}补贴.{0,15}公示|补贴.{0,15}(?:发放|不符合).{0,15}公示/.test(title))return['invalid_document'];
 return[];
}
export function currentCandidateBlockers(
 candidate:{status:unknown;url:unknown;title:unknown;document_kind:unknown},
 parent:Partial<DiscoverySettings>&{parent_watch_id?:string|null;enabled?:boolean;auto_research?:boolean;seed_urls?:string[]},
 source:{kind?:string;enabled?:boolean;url?:string}|null,
):string[]{
 const blockers:string[]=[];
 if(candidate.status!=='new')blockers.push('candidate_not_new');
 if(parent.parent_watch_id)blockers.push('parent_nested');
 if(parent.enabled!==true)blockers.push('parent_paused');
 if(parent.auto_research!==true)blockers.push('parent_research_disabled');
 if(!['review','auto'].includes(String(parent.discovery_mode)))blockers.push('parent_discovery_off');
 if(!source)blockers.push('source_missing');
 else{
  if(source.kind!=='seed')blockers.push('source_not_seed');
  if(source.enabled!==true)blockers.push('source_retired');
  if(!Array.isArray(parent.seed_urls)||!parent.seed_urls.includes(String(source.url)))blockers.push('source_not_current');
 }
 blockers.push(...candidateDocumentBlockers(parent,candidate));return blockers;
}

// Link text and URLs are untrusted data. They never become instructions or policy records.
export function extractCandidates(
  watch:Partial<DiscoverySettings>&{parent_watch_id?:string|null},
  source:{kind:string;url:string},
  result:{final_url:string;links:{url:string;title:string;kind:string}[]},
  existingUrls:readonly string[] = [],
):CandidateLink[] {
  if (watch.parent_watch_id||source.kind!=='seed'||!watch.discovery_mode||watch.discovery_mode==='off') return [];
  const settings=validateDiscoverySettings(watch);
  const seed=canonicalDiscoveryUrl(source.url), final=canonicalDiscoveryUrl(result.final_url);
  if (!seed) return [];
  const hosts=new Set([new URL(seed).hostname,...(final?[new URL(final).hostname]:[])]), seen=new Set<string>(), output:CandidateLink[]=[];
  const existing=new Set(existingUrls); let fresh=0;
  for (const link of result.links) {
    const url=canonicalDiscoveryUrl(link.url), title=link.title;
    if (!url||seen.has(url)||!hosts.has(new URL(url).hostname)||!['html','pdf'].includes(link.kind)||typeof title!=='string'||!title.trim()||title.length>1000) continue;
    const kind=link.kind as 'html'|'pdf';
    if(candidateDocumentBlockers(settings,{url,title,document_kind:kind}).length)continue;
    if(!existing.has(url)&&fresh>=settings.discovery_limit) continue;
    seen.add(url);output.push({url,title,document_kind:kind});
    if(!existing.has(url)) fresh++;
  }
  return output;
}
