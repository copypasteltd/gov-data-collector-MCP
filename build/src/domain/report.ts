import type { Evidence, Policy, PolicyDocument, ResearchResult, ResearchView } from './types.js';
import type{OperationalReviewState}from'../maintenance/review-declarations.js';
import type{SourceInspectionSummary}from'../maintenance/inspection-state.js';

/** Only this public DTO is read; private research input is never a public fallback. */
export interface PublicPolicyReportData {
  policy: Policy; public_id: string; published_at: string; updated_at: string;
  origin: ResearchResult['origin']; partial: boolean; research_gaps: string[]; review_note: string;
  public_scope?: string | null; as_of?: string | null; scope_notice?: string;operational_review?:OperationalReviewState;
  archive?:{version:number;reviewed_at:string;is_current:boolean;current_public_id:string;snapshot_sha256:string;mode:'stored_public_snapshot';notice:string};
  maintenance?: { version?: number; reviewed_at?: string | null; last_source_check_at?: string | null; last_source_change_at?: string | null; freshness?: string; validity?: string; note?: string;inspection?:SourceInspectionSummary } | null;
}

const MAX_REPORT_BYTES = 10 * 1024 * 1024;
const encoder = new TextEncoder();

class Report {
  private readonly parts: string[] = [];
  private bytes = 0;
  add(...parts: string[]): void {
    for (const part of parts) {
      this.bytes += encoder.encode(part).byteLength;
      if (this.bytes > MAX_REPORT_BYTES) throw new RangeError('报告超过10MiB UTF-8上限。');
      this.parts.push(part);
    }
  }
  field(label: string, value: unknown, missing = '未提供／未确认'): void {
    this.add('- **', label, '：** ', markdown(typeof value === 'string' && value.length ? value : missing), '\n');
  }
  list(label: string, values: readonly string[], empty: string): void {
    this.add('\n#### ', label, '\n\n');
    if (!values.length) this.add(empty, '\n');
    for (const value of values) this.add('- ', markdown(value), '\n');
  }
  finish(): string { return this.parts.join(''); }
}

/** Escape Markdown punctuation and raw HTML outside verbatim source blocks. */
function markdown(value: unknown): string {
  if (typeof value !== 'string') return '未提供／未确认';
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]{}()#+\-.!|~]/g, '\\$&');
}

/** Fence length exceeds every backtick run; source bytes are never trimmed or prefixed. */
function quoteBlock(quote: string): string {
  let maximum = 0, run = 0;
  for (let i = 0; i < quote.length; i++) {
    if (quote.charCodeAt(i) === 96) { run++; if (run > maximum) maximum = run; } else run = 0;
  }
  const fence = '`'.repeat(Math.max(3, maximum + 1));
  return fence + '\n' + quote + (quote.endsWith('\n') ? '' : '\n') + fence + '\n';
}

function sourceLink(value: unknown): string {
  if (typeof value !== 'string' || !value) return '未提供来源链接';
  try {
    // Do not echo credential URLs, unsupported schemes or control-character variants.
    if (/[\u0000-\u0020\u007f]/.test(value) || !/^https?:\/\//i.test(value)) return '来源链接未展示：仅允许无凭据的HTTP(S)地址。';
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '来源链接未展示：仅允许无凭据的HTTP(S)地址。';
    const destination = url.href.replace(/[()[\]<>\\`"']/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase()).replace(/&/g, '&amp;');
    return '[打开原文](<' + destination + '>)';
  } catch { return '来源链接未展示：地址格式未确认。'; }
}

function documents(report: Report, items: readonly PolicyDocument[]): void {
  report.add('\n#### 来源文档与资料链\n\n');
  if (!items.length) report.add('未提供来源文档；不能视为已经阅读全文。\n');
  for (let i = 0; i < items.length; i++) {
    const document = items[i]!;
    report.add('\n##### 文档 ', String(i + 1), '\n\n');
    report.field('文档ID', document.document_id); report.field('标题', document.title);
    report.field('类型', document.kind);
    report.add('- **来源URL（原请求）：** ', sourceLink(document.source_url), '\n');
    const extraction = document as PolicyDocument & {final_url?: string | null; extractor_version?: string | null};
    if (extraction.final_url !== undefined) report.add('- **最终来源URL（final_url）：** ', sourceLink(extraction.final_url), '\n');
    if (extraction.extractor_version !== undefined) report.field('提取器版本', extraction.extractor_version);
    report.field('实际读取时间（read_at）', document.read_at);
    report.field('父文档ID', document.parent_document_id, '未提供父文档关系');
    report.field('关系', document.relation);
    // Optional integrity fields are deliberately allowlisted; do not serialize the object.
    const integrity = document as PolicyDocument & {source_sha256?: string | null; member_sha256?: string | null; member_path?: string[]};
    if (integrity.source_sha256 !== undefined) report.field('来源SHA-256', integrity.source_sha256);
    if (integrity.member_sha256 !== undefined) report.field('成员SHA-256', integrity.member_sha256);
    if (Array.isArray(integrity.member_path)) {
      report.add('- **成员路径（按外层到内层）：**\n');
      for (const member of integrity.member_path) report.add('  - ', markdown(member), '\n');
      if (!integrity.member_path.length) report.add('  - 未提供归档成员路径\n');
    }
  }
}

function citations(report: Report, items: readonly Evidence[], docs: readonly PolicyDocument[]): void {
  report.add('\n#### 原文引用与定位\n\n');
  report.add('以下围栏及块前后为排版补加的分隔换行不属于原文；围栏内正文逐字保留，未删改空白。\n');
  if (!items.length) report.add('未提供原文引用；摘要或链接不代表结论已核实。\n');
  for (let i = 0; i < items.length; i++) {
    const evidence = items[i]!;
    report.add('\n##### 引用 ', String(i + 1), '\n\n');
    report.field('证据ID', evidence.evidence_id); report.field('关联文档ID', evidence.document_id);
    report.field('定位', evidence.locator, '未提供定位；未补造页码或段落');
    // Resolve only exact document IDs, never evidence IDs or array positions. Ambiguous IDs remain unresolved.
    const matches = docs.filter(document => document.document_id === evidence.document_id);
    if (matches.length === 1) report.add('- **关联原文：** ', sourceLink(matches[0]!.source_url), '\n');
    else report.add('关联文档未唯一匹配，未推定来源。\n');
    report.add('\n', quoteBlock(evidence.quote));
  }
}

function policySection(report: Report, policy: Policy, index: number): void {
  report.add('\n## 政策事项 ', String(index + 1), '\n\n');
  report.field('事项ID', policy.policy_id); report.field('标题', policy.title);
  report.field('地区', policy.region); report.field('主题', policy.topics.join('、'), '未提供主题');
  report.field('事项截至口径（as_of，保留原精度）', policy.as_of);
  report.field('内容检查时间（checked_at）', policy.checked_at);
  report.add('\n### 事项摘要\n\n', markdown(policy.summary), '\n');
  report.list('条件', policy.conditions, '未提供条件；不能据此认定无条件。');
  report.list('例外与不适用情况', policy.exceptions, '未提供例外；不能据此认定无例外。');
  const window = policy.window;
  report.add('\n#### 时间窗口：原文值与状态口径\n\n');
  report.field('原始起始值', window.start); report.field('原始结束值', window.end); report.field('原文窗口备注', window.note);
  report.field('记录状态（recorded_status）', window.recorded_status ?? window.status);
  if (window.recorded_status !== undefined && window.assessed_at !== undefined) {
    report.field('当前评估状态（status）', window.status);
    report.field('评估时间（assessed_at）', window.assessed_at); report.field('评估依据', window.assessment_basis);
    report.field('评估时区', window.timezone);
  } else {
    report.add('当前评估：未提供完整评估口径；记录状态不代表当前仍可申报。\n');
  }
  if (window.notice !== undefined) report.field('窗口评估说明', window.notice);
  report.add('窗口状态及日历推导不等于资格、受理或政策有效性审定；未知不补造日期或时区。\n');
  report.add('\n#### 下一步\n\n', markdown(policy.next_step ?? '未提供下一步；需回原文核对后决定。'), '\n');
  documents(report, policy.documents); citations(report, policy.evidence, policy.documents);
  report.list('事项缺口', policy.gaps, '未列明事项缺口；这不证明覆盖完整。');
}

function quality(report: Report, partial: boolean, origin: ResearchResult['origin'], reviewNote: string): void {
  report.field('结果完整性', partial ? 'partial：部分结果，仍有未覆盖或未解决事项。' : '未标为partial；不代表检索穷尽或人工审定。');
  report.field('数据来源标识（origin）', origin);
  if (origin === 'demo') report.add('演示数据，不应作为真实政策判断依据。\n');
  report.field('审阅说明', reviewNote);
}

/** Pure Markdown export. Callers must authenticate owner access and supply validated DTOs.
 * Return as text/plain or text/markdown with nosniff; this string is not sanitized HTML. */
export function renderResearchReport(data: {research: ResearchView; result: ResearchResult}): string {
  const { research, result } = data;
  const report = new Report();
  report.add('# 政策研究报告（私有研究）\n\n');
  report.field('研究状态', research.status);
  report.add(research.status === 'completed' ? 'completed仅表示执行结束，不表示研究完整、政策已核实或人工审定。\n' : '该状态不是研究成功声明；已有内容仅为当前保留的结构化结果。\n');
  report.field('阶段', research.stage);
  quality(report, result.partial, result.origin, result.review_note);
  report.field('截至口径（as_of，保留原精度）', result.as_of);
  report.field('实际覆盖范围（scope）', result.scope, '实际覆盖范围未确认；不能推定全面检索。');
  report.field('用户目标（私有请求，非实际覆盖范围）', research.input.objective);
  report.field('用户请求截至口径（非结果口径）', research.input.as_of);
  report.field('用户请求地区（非覆盖证明）', research.input.region);
  report.add('\n## 研究摘要\n\n', markdown(result.summary), '\n');
  if (!result.policies.length) report.add('\n本次未形成政策事项，不代表研究范围内不存在政策；需结合实际覆盖范围核实。\n');
  for (let i = 0; i < result.policies.length; i++) policySection(report, result.policies[i]!, i);
  // Top-level evidence is rendered separately, without dropping duplicate IDs or inventing policy membership.
  report.add('\n## 研究包原文证据（顶层记录）\n');
  citations(report, result.evidence, result.policies.flatMap(policy => policy.documents));
  report.list('研究包缺口', result.gaps, '未列明研究包缺口；这不证明覆盖完整。');
  return report.finish();
}

function operationalReview(report:Report,state:OperationalReviewState|undefined):void{
  report.add('\n## 运营复核声明（独立于研究生成时说明）\n\n');
  if(!state){report.add('本视图未提供运营复核声明记录；不推定人工/AI复核或未审批。\n');return;}
  report.field('登记状态',state.status);report.field('原审批时间',state.approved_at);report.field('绑定公开版本',state.version===null?null:String(state.version));report.field('公开快照SHA-256',state.snapshot_sha256);
  const declaration=state.latest;
  if(!declaration){report.add(state.status==='unmanaged'?'未受管公开副本，复核方式未登记。\n':'尚未登记公开复核方式；未登记不等于未审批，也不推定人工或AI。\n');report.field('声明边界',state.notice);return;}
  const actor=({human:'运营者自述：人工复核',delegated_ai:'运营者自述：受委托AI复核',unspecified:'运营者自述：方式未说明'})[declaration.actor_kind];
  report.field('复核类型（自述，非身份认证）',actor);report.field('声明修订',String(declaration.revision));report.field('本次声明时间',declaration.declared_at);
  report.field('公开复核声明',declaration.statement);report.list('复核限制',declaration.limitations,'未列明，不能推定无限复核。');
  report.field('前一声明SHA-256',declaration.previous_sha256,'首条声明，无前一声明');report.field('本条声明SHA-256',declaration.declaration_sha256);report.field('声明边界',state.notice);
  report.add('声明时间不是原审批时间；哈希只绑定公开快照及声明，不认证身份、来源真实性或法律效力。\n');
}

function sourceInspection(report:Report,inspection:SourceInspectionSummary|undefined):void{
  report.add('\n### 来源巡检事实与边界\n\n');
  if(!inspection){report.add('本视图未提供巡检事实摘要，不能推定来源失联、读取成功或正文已核。\n');return;}
  report.field('巡检范围说明',inspection.notice);
  const states={checked:'有限巡检完成',limited:'巡检读取受限',failed:'巡检响应异常',unobserved:'巡检事实未完整观察'};
  for(const item of inspection.items){
    report.add('\n- **登记来源：** ',sourceLink(item.source_url),'\n');
    report.field('巡检状态',states[item.state]);report.field('最近巡检时间',item.last_checked_at);
    report.field('实际HTTP状态',item.http_status===null?null:String(item.http_status),'本次未取得HTTP状态，不倒填或猜测');
    report.field('巡检错误/限制码',item.error_code,'未记录限制或错误码');
    report.field('本地读取字节上限',item.byte_limit===null?null:String(item.byte_limit)+' bytes');
    report.field('服务器声明长度（不是实际下载量）',item.declared_bytes===null?null:String(item.declared_bytes)+' bytes');
    report.field('已有字节/文本基线',item.baseline_available?'有保留基线；不代表本期完整读取':'未取得可用完整基线');
    if(item.text_pending||item.byte_only)report.add('巡检只检测字节变化，未在本次巡检完成正文/OCR/法律核验；原研究阅读与此次巡检是不同记录。\n');
    if(item.state==='limited')report.add('本地读取受限，不据此认定官网失联；没有生成本期完整字节或正文证据。\n');
  }
}

/** Reads public fields only. Never inspect a private result, objective or arbitrary properties. */
export function renderPublicPolicyReport(data: PublicPolicyReportData): string {
  const report = new Report();
  if(data.archive){
    report.add('# 历史公开快照报告\n\n');
    report.field('保存版本',String(data.archive.version));report.field('原审批时间',data.archive.reviewed_at);
    report.field('公开快照SHA-256',data.archive.snapshot_sha256);report.field('当前系列公开副本ID',data.archive.current_public_id);
    report.field('是否系列最新保存版本',data.archive.is_current?'是；仍为保存快照视图':'否；本页为已替换的历史版本');
    report.field('历史视图边界',data.archive.notice);
    report.add('窗口展示保存时原值，未按今天重新推算；本报告不附当前来源巡检状态，不代表当前可受理性或政策法律效力。\n');
  }else report.add('# 公开政策事项报告\n\n');

  report.field('公开副本ID', data.public_id);
  report.field('发布时间', data.published_at); report.field('副本更新时间', data.updated_at);
  report.add('研究执行状态：公开视图未提供，不从公开记录反推completed或研究成功。\n');
  report.add('原研究生成时说明作为历史记录保留，不代表当前发布状态或后来复核方式。'+String.fromCharCode(10));
  quality(report, data.partial, data.origin, data.review_note);
  report.field('公开截至口径（as_of，保留原精度）', data.as_of, '公开截至口径未确认；不从私有请求或事项日期补造。');
  report.field('公开研究范围（public_scope）', data.public_scope, '公开研究范围未单独确认；不能推定全面检索。');
  if (data.scope_notice !== undefined) report.field('公开范围说明', data.scope_notice);
  operationalReview(report,data.operational_review);
  policySection(report, data.policy, 0);
  report.list('研究包缺口（公开视图）', data.research_gaps, '未列明研究包缺口；这不证明覆盖完整。');
  if(data.archive){report.add('\n## 历史来源状态边界\n\n当时的巡检快照未随本公开版本留存；不把当前巡检结果套入历史版本。\n');return report.finish();}
  report.add('\n## 维护状态（公开摘要）\n\n');
  const maintenance = data.maintenance;
  if (!maintenance) report.add('未提供维护状态；不推定内容已持续核实。\n');
  else {
    if (typeof maintenance.version === 'number' && Number.isFinite(maintenance.version)) report.field('版本', String(maintenance.version));
    report.field('审阅时间', maintenance.reviewed_at); report.field('最近来源检查时间', maintenance.last_source_check_at);
    report.field('最近来源变化时间', maintenance.last_source_change_at); report.field('新鲜度标识', maintenance.freshness);
    report.field('有效性标识', maintenance.validity); report.field('维护说明', maintenance.note);
    sourceInspection(report,maintenance.inspection);
    report.add('来源变化或检查成功不等于政策有效性审定。\n');
  }
  return report.finish();
}
