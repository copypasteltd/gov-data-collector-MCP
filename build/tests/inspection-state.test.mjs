import { it } from 'node:test';
import assert from 'node:assert/strict';
import { sourceInspectionSummary, LIMITED_INSPECTION_CODES } from '../dist/maintenance/inspection-state.js';
const now=new Date('2026-12-03T00:00:00Z'),hash='a'.repeat(64);
const row=(extra={})=>({enabled:true,url:'https://fixture.gov.cn/policy',kind:'seed',last_checked_at:now,last_http_status:200,error_code:null,content_sha256:hash,digest_kind:'text',last_byte_limit:3145728,last_declared_bytes:'4708106',...extra});
const summary=(rows)=>sourceInspectionSummary(rows,7,now);
it('classifies only explicit local limits and keeps actual HTTP response status',()=>{
  const limits=LIMITED_INSPECTION_CODES.map(error_code=>row({error_code})),failures=['HTTP_403','HTTP_404','http_error','timeout','tls_error','tls_certificate_error'].map(error_code=>row({error_code}));
  const r=summary([...limits,...failures]);assert.equal(r.counts.limited,8);assert.equal(r.counts.failed,6);assert.equal(r.counts.checked,0);assert.ok(r.items.every(i=>i.http_status===200));assert.equal(summary([row({error_code:'body_too_large',last_http_status:0})]).items[0].http_status,null);
});
it('never invents a digest, checked status or observation from raw hash alone',()=>{
  const r=summary([row(),row({last_http_status:304}),row({content_sha256:null,raw_sha256:hash}),row({last_http_status:null}),row({last_checked_at:null}),row({content_sha256:'not-a-hash'}),row({enabled:false,error_code:'timeout'})]);
  assert.equal(r.counts.total,6);assert.equal(r.counts.checked,2);assert.equal(r.counts.unobserved,4);assert.equal(r.counts.baseline_missing,2);assert.equal(r.items[2].baseline_available,false);
});
it('byte-only baseline stays a text-pending bounded change detector and stale is separate',()=>{
  const r=summary([row({digest_kind:'pdf_bytes',gap_code:'pdf_text_unavailable'}),row({digest_kind:'attachment_bytes',gap_code:'attachment_text_unavailable'}),row({last_checked_at:'2026-11-25T00:00:00Z'}),row({last_checked_at:null})]);
  assert.equal(r.counts.checked,3);assert.equal(r.counts.byte_only,2);assert.equal(r.counts.text_pending,2);assert.equal(r.counts.stale,2);assert.match(r.notice,/不等于政策正文核验/);
});
it('accepts exact safe integer metadata without rounding, truncation or coercion',()=>{
  const good=summary([row({last_declared_bytes:'9007199254740991'}),row({last_declared_bytes:0n}),row({last_byte_limit:'20971520'})]);assert.equal(good.items[0].declared_bytes,Number.MAX_SAFE_INTEGER);assert.equal(good.items[1].declared_bytes,0);assert.equal(good.items[2].byte_limit,20971520);
  for(const value of ['9007199254740992',9007199254740992,'1.5','1e3',' 3','003','-1',-1,NaN,Infinity,true,{},9007199254740992n])assert.equal(summary([row({last_declared_bytes:value})]).items[0].declared_bytes,null);
  for(const value of [0,20971521,1.5,'',null])assert.equal(summary([row({last_byte_limit:value})]).items[0].byte_limit,null);
});
it('projects only safe public fields and declares bounded item coverage',()=>{
  const privateValue='PRIVATE-SECRET';const rows=Array.from({length:35},(_,i)=>row({url:'https://fixture.gov.cn/'+i,source_id:privateValue,watch_id:privateValue,lease_token:privateValue,headers:privateValue,workdir:privateValue,objective:privateValue}));
  const r=summary(rows);assert.equal(r.items.length,30);assert.equal(r.counts.total,35);assert.match(r.notice,/前30/);assert.equal(JSON.stringify(r).includes(privateValue),false);
  const bad=summary([row({error_code:'timeout '+privateValue,kind:privateValue,url:'https://user:password@fixture.gov.cn/p'})]).items[0];assert.equal(bad.error_code,'inspection_failed');assert.equal(bad.kind,'unknown');assert.equal(bad.source_url,'');
  assert.deepEqual(Object.keys(bad).sort(),['source_url','kind','last_checked_at','http_status','state','error_code','byte_limit','declared_bytes','baseline_available','byte_only','text_pending'].sort());
});
