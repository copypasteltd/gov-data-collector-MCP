import test from 'node:test';
import assert from 'node:assert/strict';
// The main build owns dist; isolated verification may load the erasable TypeScript source.
const { renderResearchReport, renderPublicPolicyReport } = await import(process.env.REPORT_TEST_MODULE ?? '../dist/domain/report.js');

function policy(extra = {}) {
  return { policy_id: 'policy1', title: '政策标题', region: '地区甲', topics: ['产业'], summary: '事项摘要', conditions: ['条件甲'], exceptions: ['例外甲'], window: { status: 'unknown', start: '2026', end: '2026-12', note: '以通知为准' }, next_step: '核对原文', documents: [{ document_id: 'doc1', title: '主文', kind: 'main', source_url: 'https://example.invalid/policy', read_at: '2026-12-01', parent_document_id: null, relation: null }], evidence: [{ evidence_id: 'ev1', document_id: 'doc1', quote: '逐字原文', locator: '第二段' }], gaps: ['待核附件'], as_of: '2026', checked_at: '2026-12', ...extra };
}
function fixture(extra = {}) {
  return { research: { research_id: 'private-research', input: { objective: '私有用户目标', region: '请求地区', as_of: '2027', seed_urls: [], limits: { max_runtime_seconds: 900, max_turns: 20 } }, harness_session_id: 'private-session', status: 'completed', stage: 'completed', question: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', started_at: null, finished_at: '2026-12-01T00:00:00Z', error: null, cancel_reason: null }, result: { research_id: 'private-research', summary: '研究摘要', scope: '实际只读地区甲主文', as_of: '2026', policies: [policy()], evidence: [], gaps: ['包级覆盖缺口'], partial: true, origin: 'real', review_note: '未声明人工审定', ...extra } };
}
function publicData(item = policy(), extra = {}) {
  return { policy: item, public_id: 'public1', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', origin: 'real', partial: true, research_gaps: ['公开包缺口'], review_note: '公开审阅说明', public_scope: null, as_of: null, ...extra };
}
function freeze(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const item of Object.values(value)) freeze(item, seen);
  return Object.freeze(value);
}
const occurrences = (text, value) => text.split(value).length - 1;
const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_[\]{}()#+\-.!|~]/g, '\\$&');

test('private report labels execution, partial status, actual scope and private objective independently', () => {
  const data = freeze(fixture());
  const before = JSON.stringify(data);
  const report = renderResearchReport(data);
  assert.equal(JSON.stringify(data), before);
  for (const value of ['completed仅表示执行结束', 'partial：部分结果', '实际覆盖范围（scope）', '实际只读地区甲主文', '用户目标（私有请求，非实际覆盖范围）', '私有用户目标', '包级覆盖缺口', '未声明人工审定', '事项摘要', '条件甲', '例外甲', '核对原文', '待核附件']) assert.ok(report.includes(value), value);
  assert.ok(!report.includes('private-session'));
  assert.ok(!report.includes('private-research'));
  assert.equal(renderResearchReport(data), report);
});

for (const status of ['failed', 'interrupted', 'cancel_pending', 'cancelled', 'running']) {
  test(status + ' does not claim execution success', () => {
    const data = fixture(); data.research.status = status;
    const report = renderResearchReport(data);
    assert.ok(report.includes(escape(status)));
    assert.ok(report.includes('该状态不是研究成功声明'));
    assert.ok(!report.includes('completed仅表示执行结束'));
  });
}

test('all 67 policies, 67 documents and all local and package quotes are rendered', () => {
  const policies = Array.from({ length: 67 }, (_, index) => policy({ policy_id: 'p' + index, title: 'POLICYTITLE' + index + 'END', documents: [{ document_id: 'd' + index, title: 'DOCUMENT' + index + 'END', kind: 'main', source_url: 'https://example.invalid/' + index, read_at: null, parent_document_id: null, relation: null }], evidence: [{ evidence_id: 'e' + index, document_id: 'd' + index, quote: 'LOCALQUOTE' + index + 'END', locator: 'locator' + index }] }));
  const evidence = policies.map((p, i) => ({ evidence_id: 'top' + i, document_id: p.documents[0].document_id, quote: 'PACKAGEQUOTE' + i + 'END', locator: null }));
  const report = renderResearchReport(freeze(fixture({ policies, evidence })));
  assert.equal(occurrences(report, '\n## 政策事项 '), 67);
  for (let i = 0; i < 67; i++) for (const prefix of ['POLICYTITLE', 'DOCUMENT', 'LOCALQUOTE', 'PACKAGEQUOTE']) assert.ok(report.includes(prefix + i + 'END'));
});

for (const quote of [
  '  原文行尾空格  \n\t第二行\r\n末行  ',
  '```\n<script>alert(1)</script>\n``````\n[标题](javascript:alert(2))\n',
  '\n\n > 已有前缀保持\t\r\n',
  '无换行',
  '````````````````````',
]) {
  test('quotes retain original bytes with safe dynamic fences: ' + JSON.stringify(quote.slice(0, 18)), () => {
    const data = freeze(publicData(policy({ evidence: [{ evidence_id: 'ev1', document_id: 'doc1', quote, locator: '定位' }] })));
    const report = renderPublicPolicyReport(data);
    const max = Math.max(0, ...(quote.match(/`+/g) ?? []).map(run => run.length));
    const fence = '`'.repeat(Math.max(3, max + 1));
    const expected = fence + '\n' + quote + (quote.endsWith('\n') ? '' : '\n') + fence + '\n';
    assert.ok(report.includes(expected));
    assert.ok(report.includes('分隔换行不属于原文'));
    const begin = report.indexOf(fence + '\n') + fence.length + 1;
    assert.deepEqual(Buffer.from(report.slice(begin, begin + quote.length)), Buffer.from(quote));
  });
}

test('every non-quote external field neutralizes raw HTML and Markdown injection', () => {
  const payload = '<img src=x onerror=alert(1)>\n![x](javascript:alert(1))\n```\n# injected &copy;';
  const p = policy({ title: payload, region: payload, topics: [payload], summary: payload, conditions: [payload], exceptions: [payload], next_step: payload, gaps: [payload], window: { status: 'unknown', start: null, end: null, note: payload }, documents: [{ document_id: 'doc1', title: payload, kind: payload, source_url: null, read_at: null, parent_document_id: null, relation: payload }], evidence: [{ evidence_id: 'ev1', document_id: 'doc1', quote: 'SAFEQUOTE', locator: payload }] });
  const report = renderPublicPolicyReport(publicData(p, { public_scope: payload, scope_notice: payload, review_note: payload, research_gaps: [payload], maintenance: { note: payload } }));
  assert.ok(!report.includes('<img'));
  assert.ok(!report.includes('![x]'));
  assert.ok(!report.includes('\n# injected'));
  assert.ok(report.includes(escape(payload)));
  assert.ok(report.includes('&lt;img'));
  assert.ok(report.includes('&amp;copy;'));
});

for (const source_url of ['javascript:alert(1)', 'data:text/html,<script>x</script>', 'file:///C:/private', 'https://someone:SECRETPASSWORD@example.invalid/a', 'https://someone@example.invalid/a', 'https://example.invalid/\nBAD', '//example.invalid/a']) {
  test('source URLs reject unsafe schemes, credentials and controls: ' + source_url.split(':')[0], () => {
    const p = policy(); p.documents[0].source_url = source_url;
    const report = renderPublicPolicyReport(publicData(p));
    assert.ok(report.includes('来源链接未展示'));
    assert.ok(!report.includes('SECRETPASSWORD'));
    assert.ok(!report.includes('[打开原文]'));
  });
}

test('safe HTTP(S) URL brackets cannot escape the Markdown link destination', () => {
  const p = policy(); p.documents[0].source_url = 'https://example.invalid/a[1](x)?q=[hello]&other=(yes)';
  const report = renderPublicPolicyReport(publicData(p));
  assert.ok(report.includes('[打开原文](<https://example.invalid/a%5B1%5D%28x%29?q=%5Bhello%5D&amp;other=%28yes%29>)'));
});

test('public renderer never touches private, arbitrary, circular or toJSON properties', () => {
  const data = publicData();
  const secret = 'PRIVATE_SENTINEL_DO_NOT_EXPORT';
  const forbidden = { get() { throw new Error('private property was read'); }, enumerable: true };
  for (const object of [data, data.policy, data.policy.documents[0], data.policy.evidence[0]]) {
    for (const key of ['objective', 'input', 'workdir', 'user_id', 'research_id', 'result', 'privateResult', 'toJSON']) Object.defineProperty(object, key, forbidden);
    object.extra = { secret, cycle: object };
  }
  data.maintenance = { note: '维护公开说明', reviewed_at: '2026', last_source_check_at: '2026-12', freshness: 'review_due', validity: 'needs_review', version: 3, watch_id: secret, research_id: secret, run_input: { objective: secret }, result: data };
  const report = renderPublicPolicyReport(data);
  assert.ok(!report.includes(secret));
  assert.ok(!report.includes('私有用户目标'));
  assert.ok(report.includes('公开研究范围未单独确认'));
  assert.ok(report.includes('公开截至口径未确认'));
  assert.ok(report.includes('维护公开说明'));
  assert.ok(!report.includes('watch_id'));
});

test('public NULL scope and date never fall back to private or item fields', () => {
  const report = renderPublicPolicyReport(publicData(policy({ as_of: '2042' }), { input: { objective: 'PRIVATEOBJECTIVE', as_of: '2099' }, result: fixture().result, scope: 'PRIVATESCOPE' }));
  assert.ok(report.includes('公开研究范围未单独确认'));
  assert.ok(report.includes('公开截至口径未确认'));
  assert.ok(!report.includes('PRIVATEOBJECTIVE'));
  assert.ok(!report.includes('PRIVATESCOPE'));
  assert.ok(!report.includes('2099'));
  assert.ok(report.includes('2042'));
});

test('raw window precision and recorded/current statuses remain separate without re-assessment', () => {
  const p = policy({ window: { status: 'unknown', recorded_status: 'open', start: '2026', end: '2026-12', note: '原始备注', assessed_at: '2026-12-02T09:00:00.123456789Z', assessment_basis: 'insufficient_precision', timezone: 'Asia/Shanghai', notice: '缺少日精度' }, as_of: '2026-12' });
  const before = structuredClone(p);
  const report = renderPublicPolicyReport(freeze(publicData(p, { as_of: '2026-11' })));
  assert.ok(report.includes('记录状态（recorded_status）：** open'));
  assert.ok(report.includes('当前评估状态（status）：** unknown'));
  assert.ok(report.includes(escape('2026-12-02T09:00:00.123456789Z')));
  assert.ok(report.includes(escape('2026-12')));
  assert.ok(!report.includes('2026-12-01'));
  assert.deepEqual(p, before);
});

test('document parent edges and SHA/member metadata render exact named fields only', () => {
  const p = policy();
  p.documents.push({ document_id: 'doc2', title: '附件', kind: 'attachment', source_url: 'https://example.invalid/archive', read_at: '2026', parent_document_id: 'doc1', relation: '主文附件', source_sha256: 'a'.repeat(64), member_sha256: 'b'.repeat(64), member_path: ['outer.zip', 'nested/<file>[1].pdf'], final_url: 'https://example.invalid/final-archive', extractor_version: 'policy-document-stdlib/1.0', arbitrary: 'PRIVATEEXTRA' });
  const report = renderPublicPolicyReport(freeze(publicData(p)));
  for (const value of ['主文附件', 'a'.repeat(64), 'b'.repeat(64), escape('outer.zip'), escape('nested/<file>[1].pdf')]) assert.ok(report.includes(value), value);
  assert.ok(!report.includes('PRIVATEEXTRA'));
  assert.ok(report.includes('https://example.invalid/archive'));
  assert.ok(report.includes('https://example.invalid/final-archive'));
  assert.ok(report.includes(escape('policy-document-stdlib/1.0')));
});

test('duplicate evidence IDs never overwrite quotes or associate documents by evidence ID', () => {
  const p = policy({ documents: [{ document_id: 'first', title: 'FIRST', kind: 'main', source_url: 'https://example.invalid/first', read_at: null, parent_document_id: null, relation: null }, { document_id: 'second', title: 'SECOND', kind: 'main', source_url: 'https://example.invalid/second', read_at: null, parent_document_id: 'first', relation: 'attachment' }], evidence: [{ evidence_id: 'same', document_id: 'second', quote: 'FIRSTQUOTE', locator: 'L1' }, { evidence_id: 'same', document_id: 'first', quote: 'SECONDQUOTE', locator: 'L2' }, { evidence_id: 'first', document_id: 'missing', quote: 'ORPHANQUOTE', locator: null }] });
  const report = renderPublicPolicyReport(freeze(publicData(p)));
  const citations = report.slice(report.indexOf('#### 原文引用与定位'));
  assert.ok(citations.includes('FIRSTQUOTE')); assert.ok(citations.includes('SECONDQUOTE')); assert.ok(citations.includes('ORPHANQUOTE'));
  const first = citations.slice(0, citations.indexOf('##### 引用 2'));
  assert.ok(first.includes('https://example.invalid/second')); assert.ok(!first.includes('https://example.invalid/first'));
  const orphan = citations.slice(citations.indexOf('##### 引用 3'));
  assert.ok(orphan.includes('关联文档未唯一匹配')); assert.ok(!orphan.includes('[打开原文]'));
});

test('document graph cycles stay finite and only explicit parent IDs are rendered', () => {
  const p = policy(); p.documents[0].parent_document_id = 'doc1';
  const report = renderPublicPolicyReport(freeze(publicData(p)));
  assert.equal(occurrences(report, '##### 文档 '), 1);
});

test('empty result reports an unformed result instead of claiming no policy exists', () => {
  const report = renderResearchReport(freeze(fixture({ policies: [], evidence: [], gaps: [], partial: false })));
  assert.ok(report.includes('本次未形成政策事项，不代表研究范围内不存在政策'));
});

test('validated maximum title length is retained without truncation', () => {
  const title = '长'.repeat(1000);
  const report = renderPublicPolicyReport(freeze(publicData(policy({ title }))));
  assert.ok(report.includes(title));
});

test('output limit applies to UTF-8 bytes including escaping amplification', () => {
  assert.throws(() => renderResearchReport(fixture({ summary: '<'.repeat(3 * 1024 * 1024) })), { name: 'RangeError' });
  assert.throws(() => renderResearchReport(fixture({ summary: '汉'.repeat(4 * 1024 * 1024) })), { name: 'RangeError' });
});

test('public operator declarations are separate from untouched historical model notes and private admin fields',()=>{
 const declaration={public_id:'public1',version:1,revision:2,approved_at:'2026-12-01T00:00:00.000Z',declared_at:'2026-12-03T00:00:00.000Z',actor_kind:'delegated_ai',statement:'公开方法<script>不执行</script>',limitations:['未核后续变化','不是人工法律审定'],snapshot_sha256:'a'.repeat(64),previous_sha256:'b'.repeat(64),declaration_sha256:'c'.repeat(64),private_admin_note:'PRIVATE-NOTE',declared_by:'PRIVATE-ACTOR'};
 const state={status:'declared',public_id:'public1',version:1,approved_at:declaration.approved_at,snapshot_sha256:declaration.snapshot_sha256,latest:declaration,notice:'自述不认证身份'};
 const report=renderPublicPolicyReport(publicData(policy(),{review_note:'原模型：本次未公开',operational_review:state}));assert.ok(report.includes('原模型：本次未公开'));assert.ok(report.includes('研究生成时说明'));assert.ok(report.includes('受委托AI复核'));assert.ok(report.includes('本次声明时间'));assert.ok(report.includes(escape(declaration.declared_at)));assert.ok(report.includes(declaration.snapshot_sha256));assert.ok(report.includes(declaration.declaration_sha256));assert.ok(report.includes('&lt;script&gt;'));assert.ok(!report.includes('<script>'));assert.ok(!report.includes('PRIVATE-NOTE'));assert.ok(!report.includes('PRIVATE-ACTOR'));assert.ok(report.includes('逐字原文'));
});

test('legacy and unmanaged public records cannot imply a human reviewer or invent a declaration',()=>{
 for(const status of ['not_declared','unmanaged']){const report=renderPublicPolicyReport(publicData(policy(),{operational_review:{status,public_id:'public1',version:status==='unmanaged'?null:1,approved_at:null,snapshot_sha256:null,latest:null,notice:'未登记不代表人工审阅'}}));assert.ok(report.includes('复核方式未登记')||report.includes('尚未登记公开复核方式'));assert.ok(!report.includes('运营者自述：人工复核'));assert.ok(!report.includes('本条声明SHA'))}
});

test('public source inspection report separates a received HTTP response, local read cap, old baseline and original research quotes',()=>{
 const inspection={counts:{total:1,checked:0,limited:1,failed:0,unobserved:0,baseline_missing:1,stale:0,text_pending:1,byte_only:1},items:[{source_url:'https://fixture.gov.cn/data.zip',kind:'evidence',last_checked_at:'2026-12-02T00:00:00.000Z',http_status:200,state:'limited',error_code:'body_too_large',byte_limit:3145728,declared_bytes:4491713,baseline_available:false,byte_only:true,text_pending:true,lease_token:'PRIVATE-LEASE',owner:'PRIVATE-OWNER'}],notice:'巡检不等于正文核验'};
 const report=renderPublicPolicyReport(publicData(policy(),{maintenance:{freshness:'inspection_limited',validity:'needs_review',inspection}}));assert.ok(report.includes('来源巡检事实与边界'));assert.ok(report.includes('巡检读取受限'));assert.ok(report.includes('200'));assert.ok(report.includes('3145728'));assert.ok(report.includes('4491713'));assert.ok(report.includes('服务器声明长度（不是实际下载量）'));assert.ok(report.includes('不据此认定官网失联'));assert.ok(report.includes('原研究阅读与此次巡检是不同记录'));assert.ok(report.includes('逐字原文'));assert.ok(!report.includes('PRIVATE-LEASE'));assert.ok(!report.includes('PRIVATE-OWNER'));
 inspection.items[0].http_status=null;inspection.items[0].byte_limit=null;inspection.items[0].declared_bytes=null;const legacy=renderPublicPolicyReport(publicData(policy(),{maintenance:{inspection}}));assert.ok(legacy.includes('本次未取得HTTP状态，不倒填或猜测'));assert.ok(!legacy.includes('3145728'));assert.ok(!legacy.includes('4491713'));
});

test('historical report binds the stored version and window without borrowing current source facts',()=>{
 const d=publicData(policy({window:{status:'open',start:'2020-01-01',end:'2020-01-31',note:'保存时原记录'}}),{archive:{version:2,reviewed_at:'2020-01-02T00:00:00Z',is_current:false,current_public_id:'pub-current',snapshot_sha256:'a'.repeat(64),mode:'stored_public_snapshot',notice:'历史不是当前受理判断'},maintenance:{freshness:'sources_unavailable',last_source_check_at:'PRIVATE-NOW',inspection:{items:[{source_url:'https://fixture.gov.cn/current',http_status:404,state:'failed'}]}}});
 const before=JSON.stringify(d),report=renderPublicPolicyReport(d);assert.ok(report.startsWith('# 历史公开快照报告'));assert.ok(report.includes('保存版本'));assert.ok(report.includes('2020'));assert.ok(report.includes('a'.repeat(64)));assert.ok(report.includes('pub\\-current'));assert.ok(report.includes('保存时原记录'));assert.ok(report.includes('窗口展示保存时原值'));assert.ok(report.includes('当时的巡检快照未随本公开版本留存'));assert.ok(report.includes('逐字原文'));assert.ok(!report.includes('PRIVATE-NOW'));assert.ok(!report.includes('sources_unavailable'));assert.ok(!report.includes('fixture.gov.cn/current'));assert.ok(!report.includes('维护状态（公开摘要）'));assert.equal(JSON.stringify(d),before);
});
