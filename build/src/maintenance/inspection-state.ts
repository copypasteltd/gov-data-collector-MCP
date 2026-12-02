/** Local capability limits, not assertions that an official source is offline. */
export const LIMITED_INSPECTION_CODES = Object.freeze(['body_too_large','too_large','unsupported_content_type','unsupported_content','unsupported_encoding','unsupported_charset','html_limit','pdf_tool_missing'] as const);
const limited = new Set<string>(LIMITED_INSPECTION_CODES);
const safeCodes = new Set(['inspection_failed','timeout','dns_failed','blocked_address','unsafe_url','fetch_failed','network_error','http_error','pdf_parse_failed','pdf_text_unavailable','attachment_text_unavailable','parse_error','too_many_redirects','baseline_missing','invalid_digest','research_failed','research_cancelled','invalid_result','challenge_detected','invalid_options','invalid_url','domain_not_allowed','dns_error','unsafe_dns','redirect_limit','invalid_redirect','invalid_response','invalid_pdf','invalid_attachment','decode_error','tls_error','tls_certificate_error','admission_limited','runtime_unavailable','invalid_input','idempotency_conflict','submission_unknown',...LIMITED_INSPECTION_CODES]);
export function safeInspectionCode(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') return 'inspection_failed';
  if (/^HTTP_[1-5][0-9]{2}$/.test(value)) return value;
  const code=value.toLowerCase(); return safeCodes.has(code)?code:'inspection_failed';
}
/** Accept only exact safe decimal integers; never truncate, round or coerce objects. */
export function safeInspectionInteger(value: unknown, min: number, max: number): number | null {
  if (typeof value === 'string') { if (!/^(?:0|[1-9][0-9]*)$/.test(value) || value.length>16) return null; value=Number(value); }
  else if (typeof value === 'bigint') { if (value<BigInt(min)||value>BigInt(max)) return null; value=Number(value); }
  return typeof value === 'number' && Number.isSafeInteger(value) && value>=min && value<=max ? value : null;
}
const date = (value:unknown): string|null => { if (!(value instanceof Date) && typeof value!=='string') return null; const d=value instanceof Date?value:new Date(value);return Number.isFinite(d.getTime())?d.toISOString():null; };
const sourceUrl = (value:unknown):string => { if(typeof value!=='string'||value.length>3000||[...value].some(c=>c.charCodeAt(0)<=32||c.charCodeAt(0)===127||c.charCodeAt(0)===92))return '';try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!(u.hostname==='gov.cn'||u.hostname.endsWith('.gov.cn')))return '';u.hash='';return u.href;}catch{return '';} };
export interface SourceInspectionItem {
  source_url:string;kind:'seed'|'discovered'|'evidence'|'unknown';last_checked_at:string|null;http_status:number|null;
  state:'checked'|'limited'|'failed'|'unobserved';error_code:string|null;byte_limit:number|null;declared_bytes:number|null;
  baseline_available:boolean;byte_only:boolean;text_pending:boolean;
}
export interface SourceInspectionSummary {
  counts:{total:number;checked:number;limited:number;failed:number;unobserved:number;baseline_missing:number;stale:number;text_pending:number;byte_only:number};
  items:SourceInspectionItem[];notice:string;
}
/** Explicit allowlist projection. No source/watch/lease/header/private runtime fields escape. */
export function sourceInspectionSummary(rows: readonly Record<string,unknown>[], freshnessDays:number, now:Date=new Date()):SourceInspectionSummary {
  const counts={total:0,checked:0,limited:0,failed:0,unobserved:0,baseline_missing:0,stale:0,text_pending:0,byte_only:0};
  const items:SourceInspectionItem[]=[];
  const days=Number.isFinite(freshnessDays)&&freshnessDays>0?freshnessDays:0,cutoff=now.getTime()-days*86400000;
  for(const row of rows){
    if(row.enabled!==true)continue;
    counts.total++;
    const last=date(row.last_checked_at),http=safeInspectionInteger(row.last_http_status,100,599),error=safeInspectionCode(row.error_code);
    const baseline=typeof row.content_sha256==='string'&&/^[a-f0-9]{64}$/.test(row.content_sha256);
    const bytes=baseline&&(row.digest_kind==='pdf_bytes'||row.digest_kind==='attachment_bytes');
    const pending=bytes&&typeof row.gap_code==='string'&&row.gap_code.length>0;
    const state:SourceInspectionItem['state']=error?(limited.has(error)?'limited':'failed'):last&&baseline&&http!==null&&(http>=200&&http<300||http===304)?'checked':'unobserved';
    counts[state]++;if(!baseline)counts.baseline_missing++;if(!last||Date.parse(last)<cutoff)counts.stale++;if(bytes)counts.byte_only++;if(pending)counts.text_pending++;
    if(items.length<30)items.push({source_url:sourceUrl(row.url),kind:row.kind==='seed'||row.kind==='discovered'||row.kind==='evidence'?row.kind:'unknown',last_checked_at:last,http_status:http,state,error_code:error,byte_limit:safeInspectionInteger(row.last_byte_limit,1,20971520),declared_bytes:safeInspectionInteger(row.last_declared_bytes,0,Number.MAX_SAFE_INTEGER),baseline_available:baseline,byte_only:bytes,text_pending:pending});
  }
  return {counts,items,notice:'巡检仅反映来源响应与有限基线，不等于政策正文核验或法律有效性认定；字节基线不是已读正文。'+(counts.total>items.length?'仅展示前30个来源，计数包含全部启用来源。':'')};
}
