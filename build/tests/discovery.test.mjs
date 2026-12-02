import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDiscoverySettings, extractCandidates, canonicalDiscoveryUrl,currentCandidateBlockers,candidateDocumentBlockers } from '../dist/maintenance/discovery.js';
const root={discovery_mode:'review',discovery_terms:['人才'],discovery_limit:30};
const source={kind:'seed',url:'https://fixture.gov.cn/tzgg/index.html'};
const link=(path='/content_123.html',title='人才补贴申报通知',kind='html')=>({url:'https://fixture.gov.cn'+path,title,kind});
const extract=(links,watch=root,final_url=source.url,s=source,seen=[])=>extractCandidates(watch,s,{final_url,links},seen);
const invalid=e=>e?.code==='invalid_input';
test('omitted discovery settings are safely off',()=>{
  assert.deepEqual(validateDiscoverySettings(),{discovery_mode:'off',discovery_terms:[],discovery_limit:30});assert.deepEqual(extract([link()],{}),[]);
});
test('settings normalize literal authorized terms and reject implicit broad discovery',()=>{
  assert.deepEqual(validateDiscoverySettings({discovery_mode:'auto',discovery_terms:[' 人才 ','人才','产业'],discovery_limit:100}),{discovery_mode:'auto',discovery_terms:['人才','产业'],discovery_limit:100});assert.throws(()=>validateDiscoverySettings({discovery_mode:'auto'}),invalid);
});
test('settings reject wrong modes, term types and unbounded limits',()=>{
  for(const extra of [{discovery_mode:'yes'},{discovery_terms:'人才'},{discovery_terms:[1]},{discovery_terms:[' ']},{discovery_terms:['a'.repeat(101)]},{discovery_terms:Array(31).fill('人才')},{discovery_limit:0},{discovery_limit:101},{discovery_limit:1.5},{discovery_limit:'30'}]) assert.throws(()=>validateDiscoverySettings({...root,...extra}),invalid);
});
test('children and non-seed sources cannot recursively expand',()=>{
  assert.deepEqual(extract([link()],{...root,parent_watch_id:'parent'}),[]);assert.deepEqual(extract([link()],root,source.url,{...source,kind:'evidence'}),[]);assert.throws(()=>validateDiscoverySettings({...root,parent_watch_id:'parent'}),invalid);
});
test('title requires a literal authorized term and policy signal',()=>{
  assert.equal(extract([link('/post_123.html','人才服务通知')]).length,1);assert.equal(extract([link('/post_123.html','产业补贴通知')]).length,0);assert.equal(extract([link('/post_123.html','人才发展工作动态')]).length,0);assert.equal(extract([link('/post_123.html','任意政策通知')],{...root,discovery_terms:['.*']}).length,0);
});
test('classifies content, post, article, dated and PDF documents',()=>{
  for(const path of ['/content_123.htm','/content/123.html','/post_123.html','/article/123.shtml','/2026/12/02/123.html','/20261202/123.html','/t20261202_123.html']) assert.equal(extract([link(path)]).length,1,path);assert.equal(extract([link('/files/notice.pdf','人才补贴申报指南','pdf')]).length,1);
});
test('index pages, section homes and unrelated paths are not documents',()=>{
  for(const path of ['/','/index.html','/list_1.htm','/content/index.html','/article/','/tzgg/','/tzgg','/news.html','/home.htm']) assert.equal(extract([link(path)]).length,0,path);assert.equal(extract([link('/files/notice.zip','人才补贴通知','pdf')]).length,0);
});
test('personal lists, statistics and news homes are excluded',()=>{
  for(const title of ['人才补贴个人名单公示公告','人才补贴拟享受人员名单公告','人才补贴名单公示通知','人才政策统计通知','人才政策新闻首页通知','人才政策网站首页通知']) assert.equal(extract([link('/post_123.html',title)]).length,0,title);
});
test('same host must be original seed or final official host',()=>{
  const links=[link(),{...link(),url:'https://final.gov.cn/post_456.html'},{...link(),url:'https://other.gov.cn/post_456.html'}];assert.equal(extract(links,root,'https://final.gov.cn/index.html').length,2);assert.equal(extract(links).length,1);
});
test('official URLs reject credentials, odd ports, protocols and suffix tricks',()=>{
  for(const url of ['https://evilgov.cn/post_1.html','https://fixture.gov.cn.evil.test/post_1.html','https://user:pass@fixture.gov.cn/post_1.html','https://fixture.gov.cn:444/post_1.html','ftp://fixture.gov.cn/post_1.html','javascript:alert(1)','https://fixture.gov.cn./post_1.html']) assert.equal(canonicalDiscoveryUrl(url),null,url);assert.equal(canonicalDiscoveryUrl('https://fixture.gov.cn:443/post_1.html'),'https://fixture.gov.cn/post_1.html');
});
test('canonical URL strips fragments and bounds raw and encoded length',()=>{
  assert.equal(canonicalDiscoveryUrl('https://fixture.gov.cn/post_1.html#part'),'https://fixture.gov.cn/post_1.html');assert.equal(canonicalDiscoveryUrl('https://fixture.gov.cn/'+'a'.repeat(3000)),null);assert.equal(canonicalDiscoveryUrl('https://fixture.gov.cn/'+'中'.repeat(400)),null);assert.equal(canonicalDiscoveryUrl('https://fixture.gov.cn/post_1.html'+String.fromCharCode(0)+''),null);
});
test('all links are considered without an eight-link prefix cut',()=>{
  const links=Array.from({length:40},(_,i)=>link('/post_'+i+'.html','栏目'));links.push(link('/post_999.html'));assert.equal(extract(links)[0].url,'https://fixture.gov.cn/post_999.html');
});
test('canonical duplicate URLs do not consume parent cap',()=>{
  assert.deepEqual(extract([link('/post_1.html#one'),link('/post_1.html#two'),link('/post_2.html'),link('/post_3.html')],{...root,discovery_limit:2}).map(v=>v.url),['https://fixture.gov.cn/post_1.html','https://fixture.gov.cn/post_2.html']);
});
test('known candidates remain refreshable after new-candidate cap',()=>{
  const known='https://fixture.gov.cn/post_old.html';assert.deepEqual(extract([link('/post_1.html'),link('/post_2.html'),link('/post_old.html')],{...root,discovery_limit:1},source.url,source,[known]).map(v=>v.url),['https://fixture.gov.cn/post_1.html',known]);
});
test('preserves actual title and canonical URL as inert data',()=>{
  const title='  人才补贴申报通知 <script>throw Error("untrusted")</script>  ';assert.deepEqual(extract([link('/post_123.html#part',title)])[0],{url:'https://fixture.gov.cn/post_123.html',title,document_kind:'html'});
});
test('batch subsidy recipient disclosures are not new policy documents',()=>{const w={...root,discovery_terms:['补贴','培训补贴']};assert.equal(extract([link('/post_123.html','2026年度第46批次职业技能提升补贴公示')],w).length,0);assert.equal(extract([link('/post_124.html','关于加快申报我市职业技能培训补贴业务的温馨提示')],w).length,1);});

test('candidate admission rechecks current seed membership and literal scope without rewriting historical candidate data',()=>{
 const value={status:'new',url:'https://fixture.gov.cn/post_1.html',title:'人才补贴申报通知',document_kind:'html'},w={...root,enabled:true,auto_research:true,seed_urls:[source.url]},s={...source,enabled:true};const saved=structuredClone([value,w,s]);
 assert.deepEqual(currentCandidateBlockers(value,w,s),[]);
 assert.ok(currentCandidateBlockers(value,{...w,discovery_terms:['产业']},s).includes('terms_mismatch'));
 assert.ok(currentCandidateBlockers(value,w,{...s,enabled:false}).includes('source_retired'));
 assert.ok(currentCandidateBlockers(value,{...w,seed_urls:['https://fixture.gov.cn/new/index.html']},s).includes('source_not_current'));
 assert.ok(currentCandidateBlockers(value,{...w,parent_watch_id:'nested'},s).includes('parent_nested'));
 assert.ok(currentCandidateBlockers({...value,status:'admitted'},w,s).includes('candidate_not_new'));
 assert.deepEqual([value,w,s],saved);
});
test('current-scope classification matches discovery document rules while preserving accepted redirect evidence boundaries',()=>{
 const w={...root,enabled:true,auto_research:true,seed_urls:[source.url]},s={...source,enabled:true};
 for(const title of ['人才服务通知','人才补贴个人名单公示公告','人才发展工作动态','产业补贴申报通知']){
  const l=link('/post_23.html',title),accepted=extract([l],w).length===1;
  assert.equal(candidateDocumentBlockers(w,{url:l.url,title:l.title,document_kind:l.kind}).length===0,accepted);
 }
 const redirected={status:'new',url:'https://final.gov.cn/post_23.html',title:'人才补贴申报通知',document_kind:'html'};
 assert.equal(extract([{url:redirected.url,title:redirected.title,kind:'html'}],w,'https://final.gov.cn/index.html').length,1);
 assert.deepEqual(currentCandidateBlockers(redirected,w,s),[],'Current-scope checking does not fabricate or reclassify past redirect-host provenance.');
 for(const url of ['javascript:alert(1)','https://evil.invalid/post_1.html','https://fixture.gov.cn/index.html'])assert.ok(currentCandidateBlockers({...redirected,url},w,s).includes('invalid_document'));
});
