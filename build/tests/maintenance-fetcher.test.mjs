import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { inspectSource } from '../dist/maintenance/fetcher.js';

// SYNTHETIC DNS and transport only. No sockets, native PDF, browser, real policies or live fetch.
const SOURCE = 'https://synthetic.gov.cn/policy/index.html';
const publicDns = async () => [{ address: '93.184.215.14', family: 4 }];
const sha = value => createHash('sha256').update(value).digest('hex');
function mock(responses, seen = []) {
  return (url, options, callback) => {
    const spec = responses.shift(); assert.ok(spec, 'Unexpected synthetic request');
    const req = new EventEmitter(); req.destroyed = false;
    req.destroy = () => { req.destroyed = true; return req; };
    const item = { url: url.href, options, req }; seen.push(item);
    req.end = () => queueMicrotask(() => {
      if (spec.error) { req.emit('error', new Error(spec.error)); return; }
      if (spec.stallHeaders) return;
      const response = spec.stream ?? Readable.from(spec.chunks ?? [Buffer.from(spec.body ?? '<html><body><main>SYNTHETIC policy</main></body></html>')]);
      response.statusCode = spec.status ?? 200;
      response.headers = spec.headers ?? { 'content-type': 'text/html; charset=utf-8' };
      item.response = response; callback(response);
    });
    return req;
  };
}
function opts(specs, seen = [], extra = {}) { return { resolver: publicDns, request_transport: mock(specs, seen), ...extra }; }
const code = expected => error => error instanceof Error && error.name === 'KnownFetchError' && error.code === expected;
async function rejectSource(url, expected, extra = {}) {
  const seen = []; await assert.rejects(inspectSource(url, opts([{}], seen, extra)), code(expected)); return seen;
}

test('official URL gate rejects credentials, IP variants, lookalikes, ports and mutation endpoints before transport', async () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,no', 'https://u:secret@synthetic.gov.cn/',
    'http://localhost/', 'http://127.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://169.254.169.254/',
    'http://[::ffff:127.0.0.1]/', 'http://[::1]/', 'https://synthetic.gov.cn:8443/', 'https://synthetic.gov.cn:80/',
    'https://gov.cn.evil.com/', 'https://notgov.cn/', 'https://synthetic.gov.cn/login', 'https://synthetic.gov.cn/a?action=delete', 'https://synthetic.gov.cn/a?delete=1',
    'https://synthetic.gov.cn/\u000a', 'https://synthetic.gov.cn/\\escape']) {
    const seen = []; await assert.rejects(inspectSource(url, opts([{}], seen)), e => e?.name === 'KnownFetchError'); assert.equal(seen.length, 0, url);
  }
  const seen = [];
  const result = await inspectSource('HTTPS://SYNTHETIC.GOV.CN.:443/path#fragment', opts([{}], seen));
  assert.equal(result.requested_url, 'https://synthetic.gov.cn/path'); assert.equal(seen[0].url, result.requested_url);
});

test('only explicit literal extra hostname roots widen gov.cn and limits/conditional headers reject injection', async () => {
  await rejectSource('https://policy.example.org/a', 'DOMAIN_NOT_ALLOWED');
  const value = await inspectSource('https://policy.example.org/a', opts([{}], [], { allowed_domains: ['example.org'] }));
  assert.equal(value.status, 200);
  for (const options of [{allowed_domains:['*.gov.cn']}, {allowed_domains:['http://gov.cn']}, {allowed_domains:['127.0.0.1']},
    {allowed_domains:['local.test']}, {max_links:121}, {max_links:-1}, {max_bytes:0}, {max_bytes:Infinity},
    {timeout_ms:30001}, {etag:'ok\r\nAuthorization: secret'}, {last_modified:'x\u0000'}, {fetch_impl:globalThis.fetch}]) {
    await rejectSource(SOURCE, 'INVALID_OPTIONS', options);
  }
});

test('mixed public/private DNS and all special IPv4/IPv6 ranges are denied, without a socket', async () => {
  const addresses = ['0.0.0.0','10.1.2.3','127.0.0.1','169.254.169.254','172.16.0.1','192.168.1.1','100.64.0.1',
    '192.0.0.1','192.0.2.1','198.18.0.1','198.51.100.4','203.0.113.4','224.0.0.1','255.255.255.255',
    '::1','::','::ffff:7f00:1','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1','2001:0000::1','2002:7f00:1::','3fff::1'];
  for (const address of addresses) {
    const records = [{address:'8.8.8.8',family:4},{address,family:address.includes(':')?6:4}];
    const seen = await rejectSource(SOURCE, 'UNSAFE_DNS', {resolver:async () => records}); assert.equal(seen.length, 0, address);
  }
  for (const records of [[], [{address:'8.8.8.8',family:6}]]) await rejectSource(SOURCE, 'UNSAFE_DNS', {resolver:async () => records});
});

test('request pins one validated DNS address and preserves Host/SNI, strict TLS, identity and no auth/cookies', async () => {
  const seen = []; let dns = 0;
  await inspectSource(SOURCE, opts([{}], seen, {resolver:async (host, options) => {
    dns++; assert.equal(host,'synthetic.gov.cn'); assert.deepEqual(options,{all:true,verbatim:true}); return publicDns();
  },etag:'"v1"',last_modified:'Tue, 01 Dec 2026 00:00:00 GMT'}));
  const o = seen[0].options;
  assert.equal(dns,1); assert.equal(o.agent,false); assert.equal(o.method,'GET'); assert.equal(o.rejectUnauthorized,true); assert.equal(o.servername,'synthetic.gov.cn');
  assert.match(o.headers['User-Agent'],/Maintenance/); assert.equal(o.headers['Accept-Encoding'],'identity'); assert.equal(o.headers.Cookie,undefined); assert.equal(o.headers.Authorization,undefined);
  assert.equal(o.headers['If-None-Match'],'"v1"'); assert.equal(o.headers['If-Modified-Since'],'Tue, 01 Dec 2026 00:00:00 GMT');
  o.lookup('synthetic.gov.cn',{},(err,ip,family)=> {assert.equal(err,null);assert.equal(ip,'93.184.215.14');assert.equal(family,4);});
  o.lookup('synthetic.gov.cn',{all:true},(err,records)=> {assert.equal(err,null);assert.deepEqual(records,[{address:'93.184.215.14',family:4}]);});
  assert.equal(dns,1); assert.equal(seen[0].response.destroyed,true);
});

test('every redirect repeats URL and all-DNS checks; rebinding and external/mutation redirects fail closed', async () => {
  for (const location of ['http://127.0.0.1/secret','https://evil.com/','https://synthetic.gov.cn/logout']) {
    const seen = []; await assert.rejects(inspectSource(SOURCE,opts([{status:302,headers:{location}}],seen)),e=>e?.name==='KnownFetchError');
    assert.equal(seen.length,1); assert.equal(seen[0].response.destroyed,true);
  }
  let dns = 0; const seen = [];
  await assert.rejects(inspectSource(SOURCE,opts([{status:302,headers:{location:'/new'}}],seen,{resolver:async()=> ++dns===1 ? publicDns() : [{address:'127.0.0.1',family:4}]})),code('UNSAFE_DNS'));
  assert.equal(dns,2); assert.equal(seen.length,1);
  const steps = [];
  const result = await inspectSource(SOURCE,opts([{status:302,headers:{location:'https://next.gov.cn/target#x'}},{}],steps,{etag:'"old"'}));
  assert.equal(result.final_url,'https://next.gov.cn/target'); assert.equal(steps[1].options.headers['If-None-Match'],undefined);
});

test('redirect count is at most six and malformed/missing location is a bounded safe error', async () => {
  const seen = []; const redirects = Array.from({length:7},()=>({status:302,headers:{location:'/again'}}));
  await assert.rejects(inspectSource(SOURCE,opts(redirects,seen)),code('REDIRECT_LIMIT')); assert.equal(seen.length,7);
  for (const headers of [{},{location:'http://['},{location:'/\r\nsecret'}]) await assert.rejects(inspectSource(SOURCE,opts([{status:301,headers}])),code('INVALID_REDIRECT'));
});

test('304 never consumes a body and returns null hashes and empty extraction; HTTP failures do not leak bodies', async () => {
  const blockedBody = () => new Readable({read(){throw new Error('Body must not be consumed');}});
  const seen = [];
  const value = await inspectSource(SOURCE,opts([{status:304,headers:{etag:'"v2"'},stream:blockedBody()}],seen,{etag:'"v1"',last_modified:'Tue, 01 Dec 2026 00:00:00 GMT'}));
  assert.equal(value.not_modified,true); assert.equal(value.raw_sha256,null); assert.equal(value.content_sha256,null); assert.equal(value.text_excerpt,''); assert.deepEqual(value.links,[]);
  assert.equal(value.etag,'"v2"'); assert.equal(value.last_modified,'Tue, 01 Dec 2026 00:00:00 GMT'); assert.ok(Number.isFinite(Date.parse(value.checked_at)));
  const failure = await inspectSource(SOURCE,opts([{status:403,headers:{},stream:blockedBody()}]));
  assert.equal(failure.error_code,'HTTP_403'); assert.equal(failure.raw_sha256,null); assert.equal(failure.text_excerpt,'');
});

test('Content-Length and chunk streaming enforce bytes, unsupported MIME/compression stop before reading', async () => {
  for (const spec of [{headers:{'content-type':'text/plain','content-length':'31'}},
    {headers:{'content-type':'text/plain','content-length':'bad'}}, {headers:{'content-type':'text/plain'},chunks:[Buffer.alloc(16),Buffer.alloc(16)]}]) {
    const seen = []; await assert.rejects(inspectSource(SOURCE,opts([spec],seen,{max_bytes:30})),code('BODY_TOO_LARGE')); assert.equal(seen[0].response.destroyed,true);
  }
  for (const [headers,expected] of [[{'content-type':'application/json'},'UNSUPPORTED_CONTENT_TYPE'],[{'content-type':'text/html','content-encoding':'gzip'},'UNSUPPORTED_ENCODING'],[{},'UNSUPPORTED_CONTENT_TYPE']]) {
    await assert.rejects(inspectSource(SOURCE,opts([{headers,stream:new Readable({read(){throw new Error('Must not read');}})}])),code(expected));
  }
});

test('one deadline covers hung DNS, response headers, streaming body and cleans resources', async () => {
  const never = () => new Promise(()=>{});
  await assert.rejects(inspectSource(SOURCE,opts([],[],{timeout_ms:15,resolver:never})),code('TIMEOUT'));
  const seen = [];
  await assert.rejects(inspectSource(SOURCE,opts([{stallHeaders:true}],seen,{timeout_ms:15})),code('TIMEOUT')); assert.equal(seen[0].req.destroyed,true);
  const body = new Readable({read(){}});
  await assert.rejects(inspectSource(SOURCE,opts([{stream:body}],[],{timeout_ms:15})),code('TIMEOUT')); assert.equal(body.destroyed,true);
});

test('raw digest changes while canonical main text survives random nav, scripts, comments, forms and whitespace', async () => {
  const page = (tick,space) => '<html><head><title>SYNTHETIC &amp; &#x653F;&#x7B56;</title><script>let x="<main>bad '+tick+'</main>";</script><style>'+tick+'</style></head><body>'+
    '<header>random '+tick+'</header><nav>'+tick+'</nav><!-- '+tick+' --><form><main>fake '+tick+'</main></form>'+
    '<main><article><p>“原文”'+space+'不得改写。</p><p>更新时间：2026-12-01</p><script>'+tick+'</script></article></main><footer>'+tick+'</footer></body></html>';
  const a=await inspectSource(SOURCE,opts([{body:page('111',' ')}])),b=await inspectSource(SOURCE,opts([{body:page('999','\u00a0 \t')} ]));
  assert.equal(a.title,'SYNTHETIC & 政策'); assert.notEqual(a.raw_sha256,b.raw_sha256); assert.equal(a.content_sha256,b.content_sha256);
  assert.match(a.text_excerpt,/“原文” 不得改写。/); assert.doesNotMatch(a.text_excerpt,/random|fake|111|bad/);
  const updated=await inspectSource(SOURCE,opts([{body:page('111',' ').replace('2026-12-01','2026-12-02')} ]));
  assert.notEqual(a.content_sha256,updated.content_sha256);
});

test('article/TRS_Editor preferred over body fallback; full UTF8 text is hashed before excerpt bounds', async () => {
  for (const wrapper of ['<article>','<div class="TRS_Editor">','<div id="content">']) {
    const close=wrapper.startsWith('<article')?'</article>':'</div>';
    const value=await inspectSource(SOURCE,opts([{body:'<body>noise'+wrapper+'正文 “逐字”'+close+'tail</body>'}])); assert.equal(value.text_excerpt,'正文 “逐字”');
  }
  const full='SYNTHETIC “引文”\u00a0\t'+'中'.repeat(13000)+'😀';
  const plain=await inspectSource(SOURCE,opts([{body:full,headers:{'content-type':'text/plain; charset=utf-8'}}]));
  assert.equal(plain.raw_sha256,sha(Buffer.from(full))); assert.equal(plain.content_sha256,sha(full.replace(/\s+/gu,' ').trim())); assert.equal(plain.text_excerpt.length,12000);
  const changed=await inspectSource(SOURCE,opts([{body:full+'tail',headers:{'content-type':'text/plain'}}])); assert.notEqual(plain.content_sha256,changed.content_sha256);
  assert.ok(plain.text_excerpt.includes('\u00a0\t'));
});

test('charset header takes precedence, GB18030/GBK and meta charset decode without dependencies', async () => {
  const gbk=Buffer.from([0xd5,0xfe,0xb2,0xdf]); // synthetic literal 政策
  for(const spec of [{headers:{'content-type':'text/plain; charset=gb18030'},chunks:[gbk]},
    {headers:{'content-type':'text/html; charset=gbk'},chunks:[Buffer.concat([Buffer.from('<meta charset=utf-8><main>'),gbk,Buffer.from('</main>')])]},
    {headers:{'content-type':'text/html'},chunks:[Buffer.concat([Buffer.from('<meta charset=gb18030><main>'),gbk,Buffer.from('</main>')])]}]) {
    const value=await inspectSource(SOURCE,opts([spec])); assert.equal(value.text_excerpt,'政策');
  }
  await assert.rejects(inspectSource(SOURCE,opts([{headers:{'content-type':'text/plain; charset=no-such-codec'}}])),code('UNSUPPORTED_CHARSET'));
  await assert.rejects(inspectSource(SOURCE,opts([{chunks:[Buffer.from([0xff])]}])),code('DECODE_ERROR'));
});

test('PDF has only raw byte evidence, no HTML discovery and bogus PDF cannot be promoted', async () => {
  const pdf=Buffer.from('%PDF-1.7\nSYNTHETIC <main>not html</main><a href="/a">not link</a>');
  const value=await inspectSource(SOURCE,opts([{headers:{'content-type':'application/pdf'},chunks:[pdf]}]));
  assert.equal(value.raw_sha256,sha(pdf)); assert.equal(value.content_sha256,null); assert.equal(value.title,null); assert.deepEqual(value.links,[]); assert.match(value.text_excerpt,/PDF正文待 native 读取/);
  await assert.rejects(inspectSource(SOURCE,opts([{headers:{'content-type':'application/pdf'},body:'<html>fake</html>'}])),code('INVALID_PDF'));
});

test('discovery is bounded, entity-decoded, fragment-free, deduplicated and official-only; never follows links', async () => {
  const body='<head><base href="https://evil.com/"><title>'+ '中'.repeat(1100)+'</title></head><body><main>'+[
    '<a href="../notice.html?a=1&amp;b=2#part">政策 &amp; &#x9644;件</a>', '<a href="/docs/file.PDF#p=2">PDF &quot;附件&quot;</a>',
    '<a href="https://next.gov.cn/a">外部官方</a>', '<a href="../notice.html?a=1&amp;b=2#other">重复</a>',
    '<a href="https://evil.com/">外部非官方</a>', '<a href="//localhost/x">local</a>', '<a href="javascript:alert(1)">js</a>', '<a href="data:text/plain,no">data</a>',
    '<a href="/login">登录</a>','<a href="/logout">登出</a>','<a href="/a?action=delete">删除</a>','<a href="/submit">提交</a>',
    '<a rel="nofollow" href="/no">nofollow</a>', '<a href="#fragment">self</a>', '<a href="/x.jpg">image</a>', '<a href="/'+ 'a'.repeat(3001)+'">oversize</a>',
    '<a href="/long">'+ '文'.repeat(450)+'</a>', ...Array.from({length:150},(_,i)=>'<a href="/extra/'+i+'">'+i+'</a>')].join('')+'</main></body>';
  const seen=[]; const value=await inspectSource(SOURCE,opts([{body}],seen)); assert.equal(seen.length,1); assert.equal(value.links.length,120); assert.equal(value.title.length,1000);
  assert.deepEqual(value.links.slice(0,3),[{url:'https://synthetic.gov.cn/notice.html?a=1&b=2',title:'政策 & 附件',kind:'html'},
    {url:'https://synthetic.gov.cn/docs/file.PDF',title:'PDF "附件"',kind:'pdf'},{url:'https://next.gov.cn/a',title:'外部官方',kind:'html'}]);
  assert.equal(value.links[3].title.length,400); assert.ok(value.links.every(x=>x.url.length<=3000&&!x.url.includes('#')));
  const fewer=await inspectSource(SOURCE,opts([{body}],[],{max_links:2}));assert.equal(fewer.links.length,2);
});

test('200 challenge pages are not policy changes; safe errors omit transport secrets and HTML complexity is bounded', async () => {
  const value=await inspectSource(SOURCE,opts([{body:'<title>Just a moment...</title><body><main>Verify you are human</main><a href="/next">Continue</a></body>'}]));
  assert.equal(value.error_code,'challenge_detected');assert.equal(value.content_sha256,null);assert.deepEqual(value.links,[]);assert.match(value.text_excerpt,/未绕过/);
  await assert.rejects(inspectSource(SOURCE,opts([{error:'secret password full-body https://u:secret@somewhere'}])),error=>code('NETWORK_ERROR')(error)&&!/secret|password|full-body/.test(error.message));
  await assert.rejects(inspectSource(SOURCE,opts([{body:'<div>'.repeat(260)+'deep'+'</div>'.repeat(260)}])),code('HTML_LIMIT'));
});
