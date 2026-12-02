import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { inspectSource, KnownFetchError } from '../dist/maintenance/fetcher.js';

// SYNTHETIC DNS and transport only. No sockets, native PDF, browser, real policies or live fetch.
const SOURCE = 'https://synthetic.gov.cn/policy/index.html';
const publicDns = async () => [{ address: '93.184.215.14', family: 4 }];
const sha = value => createHash('sha256').update(value).digest('hex');
const transportError = code => Object.assign(new Error('SYNTHETIC secret host/password/raw peer error'), {code, host:'secret.host', opensslErrorStack:['secret'], cert:{raw:'secret'}});
function strictTls(options, host = 'synthetic.gov.cn') {
  assert.equal(options.agent,false); assert.equal(options.rejectUnauthorized,true); assert.equal(options.minVersion,'TLSv1.2'); assert.equal(options.servername,host);
  for (const key of ['ciphers','maxVersion','secureOptions','secureProtocol','checkServerIdentity','ca','cert','key','pfx']) assert.equal(options[key],undefined,key);
}
function safeError(error, expected, failure) {
  assert.equal(code(expected)(error),true); assert.equal(error.tls_failure,failure);
  assert.equal(error.cause,undefined); assert.equal(error.host,undefined); assert.equal(error.cert,undefined); assert.equal(error.opensslErrorStack,undefined);
  assert.doesNotMatch(error.message+' '+JSON.stringify(error),/secret|password|raw peer/); return true;
}
function mock(responses, seen = []) {
  return (url, options, callback) => {
    const spec = responses.shift(); assert.ok(spec, 'Unexpected synthetic request');
    const req = new EventEmitter(); req.destroyed = false;
    req.destroy = () => { req.destroyed = true; return req; };
    const item = { url: url.href, options, req }; seen.push(item);
    req.end = () => queueMicrotask(() => {
      if (spec.error) { req.emit('error', typeof spec.error === 'string' ? new Error(spec.error) : spec.error); return; }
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
  const o = seen[0].options; strictTls(o); assert.equal(o.ecdhCurve,undefined);
  assert.equal(dns,1); assert.equal(o.agent,false); assert.equal(o.method,'GET'); assert.equal(o.rejectUnauthorized,true); assert.equal(o.servername,'synthetic.gov.cn');
  assert.match(o.headers['User-Agent'],/Maintenance/); assert.equal(o.headers['Accept-Encoding'],'identity'); assert.equal(o.headers.Cookie,undefined); assert.equal(o.headers.Authorization,undefined);
  assert.equal(o.headers['If-None-Match'],'"v1"'); assert.equal(o.headers['If-Modified-Since'],'Tue, 01 Dec 2026 00:00:00 GMT');
  o.lookup('synthetic.gov.cn',{},(err,ip,family)=> {assert.equal(err,null);assert.equal(ip,'93.184.215.14');assert.equal(family,4);});
  o.lookup('synthetic.gov.cn',{all:true},(err,records)=> {assert.equal(err,null);assert.deepEqual(records,[{address:'93.184.215.14',family:4}]);});
  assert.equal(dns,1); assert.equal(seen[0].response.destroyed,true);
});

test('only structured bad EC point triggers one strict P-256 retry on the same public pin and deadline', async () => {
  let dns = 0; const seen = [];
  const result = await inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{}],seen,{resolver:async()=>{dns++;return publicDns();}}));
  assert.equal(result.status,200); assert.equal(dns,1); assert.equal(seen.length,2); assert.equal(seen[0].req.destroyed,true);
  assert.equal(seen[0].url,SOURCE); assert.equal(seen[1].url,SOURCE); assert.equal(seen[0].options.ecdhCurve,undefined); assert.equal(seen[1].options.ecdhCurve,'prime256v1');
  assert.equal(seen[0].options.signal,seen[1].options.signal);
  for (const {options} of seen) { strictTls(options); options.lookup('synthetic.gov.cn',{},(err,ip,family)=>{assert.equal(err,null);assert.equal(ip,'93.184.215.14');assert.equal(family,4);}); }
});

test('certificate failures never retry, including after a compatibility attempt; TLS errors remain safe classified evidence', async () => {
  for (const certificate of ['CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','CERT_REVOKED','ERR_TLS_CERT_ALTNAME_INVALID',
    'DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CA_MD_TOO_WEAK']) {
    for (const fallback of [false,true]) {
      const seen = [], specs = [...(fallback ? [{error:transportError('ERR_SSL_BAD_ECPOINT')}] : []),{error:transportError(certificate)},{}];
      await assert.rejects(inspectSource(SOURCE,opts(specs,seen)),error=>safeError(error,'TLS_CERTIFICATE_ERROR','certificate'));
      assert.equal(seen.length,fallback?2:1); assert.equal(specs.length,1); assert.ok(seen.every(({req})=>req.destroyed));
      for(const {options} of seen) strictTls(options);
    }
  }
  for (const raw of ['ERR_SSL_WRONG_VERSION_NUMBER','ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE','ERR_TLS_DH_PARAM_SIZE']) {
    const seen=[]; await assert.rejects(inspectSource(SOURCE,opts([{error:transportError(raw)},{}],seen)),error=>safeError(error,'TLS_ERROR','handshake')); assert.equal(seen.length,1);
  }
});

test('fallback is never message-based, HTTP-based or an unbounded retry, even across redirects', async () => {
  const seen = [];
  await assert.rejects(inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{error:transportError('ERR_SSL_BAD_ECPOINT')},{}],seen)),error=>safeError(error,'TLS_ERROR','bad_ec_point'));
  assert.equal(seen.length,2);
  for (const error of [new Error('ERR_SSL_BAD_ECPOINT SSL routines::bad ecpoint'),transportError('ECONNRESET'),transportError('ERR_SSL_BAD_ECPOINT secret'),{code:{toString(){throw new Error('Must not coerce');}}}]) {
    const attempts=[]; await assert.rejects(inspectSource(SOURCE,opts([{error},{}],attempts)),failure=>safeError(failure,'NETWORK_ERROR',null)); assert.equal(attempts.length,1);
  }
  const http=[]; await assert.rejects(inspectSource(SOURCE.replace('https:','http:'),opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{}],http)),code('NETWORK_ERROR')); assert.equal(http.length,1);
  const hops=[]; let dns=0;
  await assert.rejects(inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{status:302,headers:{location:'https://next.gov.cn/target'}},{error:transportError('ERR_SSL_BAD_ECPOINT')},{}],hops,{resolver:async()=>{dns++;return publicDns();}})),error=>safeError(error,'TLS_ERROR','bad_ec_point'));
  assert.equal(dns,2); assert.equal(hops.length,3); assert.equal(hops[2].options.ecdhCurve,undefined); strictTls(hops[2].options,'next.gov.cn');
});

test('retry preserves full public DNS validation and redirect checks, without address fallback', async () => {
  const blocked=[];
  await assert.rejects(inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{}],blocked,{resolver:async()=>[{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}]})),code('UNSAFE_DNS')); assert.equal(blocked.length,0);
  const seen=[]; let dns=0;
  await assert.rejects(inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{status:302,headers:{location:'/next'}}],seen,{resolver:async()=>++dns===1?publicDns():[{address:'127.0.0.1',family:4}]})),code('UNSAFE_DNS'));
  assert.equal(seen.length,2); assert.equal(dns,2); assert.equal(seen[1].response.destroyed,true);
  const ips=[]; await inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{}],ips,{resolver:async()=>[{address:'8.8.8.8',family:4},{address:'1.1.1.1',family:4}]}));
  for(const {options} of ips) options.lookup('synthetic.gov.cn',{},(err,ip)=>{assert.equal(err,null);assert.equal(ip,'8.8.8.8');});
});

test('synchronous TLS failures use the same safe single-retry classification', async () => {
  const seen=[]; const success=mock([{}],seen); let attempts=0;
  const request_transport=(...args)=>{if(++attempts===1)throw transportError('ERR_SSL_BAD_ECPOINT');return success(...args);};
  assert.equal((await inspectSource(SOURCE,{resolver:publicDns,request_transport})).status,200); assert.equal(attempts,2); strictTls(seen[0].options); assert.equal(seen[0].options.ecdhCurve,'prime256v1');
  attempts=0; await assert.rejects(inspectSource(SOURCE,{resolver:publicDns,request_transport(){attempts++;throw transportError('ERR_TLS_CERT_ALTNAME_INVALID');}}),error=>safeError(error,'TLS_CERTIFICATE_ERROR','certificate')); assert.equal(attempts,1);
});

test('compatibility retry spends the original deadline and aborts a stalled fresh request', async () => {
  const seen=[];
  await assert.rejects(inspectSource(SOURCE,opts([{error:transportError('ERR_SSL_BAD_ECPOINT')},{stallHeaders:true}],seen,{timeout_ms:15})),code('TIMEOUT'));
  assert.equal(seen.length,2); assert.equal(seen[0].req.destroyed,true); assert.equal(seen[1].req.destroyed,true);
  assert.equal(seen[0].options.signal,seen[1].options.signal); assert.equal(seen[1].options.signal.aborted,true);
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

test('the exact local OpenSSL EPROTO EC-point marker permits one verified retry, not arbitrary EPROTO text',async()=>{
 const local=Object.assign(Error('write EPROTO ABC:error:0A000132:SSL routines:tls_process_ske_ecdhe:bad ecpoint:source.c:2422:'),{code:'EPROTO'}),seen=[];
 const result=await inspectSource(SOURCE,opts([{error:local},{}],seen));assert.equal(result.status,200);assert.equal(seen.length,2);assert.equal(seen[1].options.ecdhCurve,'prime256v1');for(const attempt of seen)strictTls(attempt.options);
 for(const message of ['bad ecpoint','write EPROTO error:0A000132:SSL routines:other:bad ecpoint:','ERR_SSL_BAD_ECPOINT']){const calls=[];await assert.rejects(inspectSource(SOURCE,opts([{error:Object.assign(Error(message),{code:'EPROTO'})},{}],calls)),code('NETWORK_ERROR'));assert.equal(calls.length,1);}
});

// Valid empty ZIP and binary PK fixtures; no archive or Office parser is executed.
const emptyZip=Buffer.concat([Buffer.from([0x50,0x4b,0x05,0x06]),Buffer.alloc(18)]);
const attachmentMimes=['application/zip','application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const attachmentSpec=(body=emptyZip,mime='application/zip',headers={})=>({chunks:[body],headers:{'content-type':mime,...headers}});
function rawOnly(value,bytes){
  assert.equal(value.raw_sha256,sha(bytes));assert.equal(value.content_sha256,null);assert.equal(value.title,null);assert.deepEqual(value.links,[]);assert.equal(value.error_code,null);
  for(const pattern of [/仅检查/,/未读取正文/,/read_policy_document/,/不判断政策内容或效力/])assert.match(value.text_excerpt,pattern);
}

test('ZIP and OpenXML MIME accept actual PK bytes as raw evidence only',async()=>{
  const bodies=[emptyZip,Buffer.from([0x50,0x4b,0x03,0x04,0x14,0,0,0]),Buffer.from([0x50,0x4b,0x07,0x08,0,0,0,0])];
  for(const mime of attachmentMimes)for(const body of bodies){
    const seen=[],value=await inspectSource(SOURCE,opts([attachmentSpec(body,mime)],seen));rawOnly(value,body);assert.equal(value.content_type,mime);assert.equal(seen[0].response.destroyed,true);strictTls(seen[0].options);
    assert.equal(seen[0].options.headers.Cookie,undefined);assert.equal(seen[0].options.headers.Authorization,undefined);
  }
  for(const body of [Buffer.alloc(0),Buffer.from([0x50,0x4b,0x03,0x04,0,0,0]),Buffer.from('PK0304-not-binary'),Buffer.from([0x50,0x4b,0x01,0x02,0,0,0,0])])
    await assert.rejects(inspectSource(SOURCE,opts([attachmentSpec(body)])),e=>safeError(e,'INVALID_ATTACHMENT',null));
});

test('attachment raw digest is stable for identical bytes and changes for any byte revision',async()=>{
  const bytes=Buffer.concat([emptyZip,Buffer.from('<main>SYNTHETIC-not-body</main><a href="/next">not-link</a>')]);
  const a=await inspectSource(SOURCE,opts([attachmentSpec(bytes)])),b=await inspectSource(SOURCE,opts([attachmentSpec(Buffer.from(bytes),'application/x-zip-compressed')]));
  const revised=Buffer.from(bytes);revised[revised.length-1]^=1;const c=await inspectSource(SOURCE,opts([attachmentSpec(revised)]));
  rawOnly(a,bytes);rawOnly(b,bytes);rawOnly(c,revised);assert.equal(a.raw_sha256,b.raw_sha256);assert.notEqual(a.raw_sha256,c.raw_sha256);assert.doesNotMatch(a.text_excerpt,/SYNTHETIC-not-body|not-link/);
  const cached=await inspectSource(SOURCE,opts([{status:304,headers:{etag:'"same"'}}]));assert.equal(cached.raw_sha256,null);assert.equal(cached.content_sha256,null);assert.deepEqual(cached.links,[]);
});

test('octet-stream permits only final URL pathname ZIP DOCX XLSX suffix',async()=>{
  for(const path of ['/p.ZIP','/p.docx?download=1','/p.%78lsx'])rawOnly(await inspectSource(new URL(path,SOURCE).href,opts([attachmentSpec(emptyZip,'application/octet-stream')])),emptyZip);
  for(const path of ['/download?filename=p.zip','/p.zip.exe','/p.zip/','/p.zip;download','/p','/p.docm','/p.xlsm']){
    const seen=[];await assert.rejects(inspectSource(new URL(path,SOURCE).href,opts([attachmentSpec(emptyZip,'application/octet-stream')],seen)),code('UNSUPPORTED_CONTENT_TYPE'));assert.equal(seen[0].response.destroyed,true);
  }
  const redirected=await inspectSource(SOURCE,opts([{status:302,headers:{location:'/p.docx'}},attachmentSpec(emptyZip,'application/octet-stream')]));rawOnly(redirected,emptyZip);assert.equal(redirected.final_url,'https://synthetic.gov.cn/p.docx');
  await assert.rejects(inspectSource('https://synthetic.gov.cn/p.zip',opts([{status:302,headers:{location:'/download'}},attachmentSpec(emptyZip,'application/octet-stream')])),code('UNSUPPORTED_CONTENT_TYPE'));
});

test('legacy OLE Office and macro suffixes or MIME cannot become attachment evidence',async()=>{
  for(const path of ['/p.doc','/p.xls','/p.DOCM','/p.xlsm','/p.%64ocm'])for(const mime of [...attachmentMimes,'text/html']){
    const seen=[];await assert.rejects(inspectSource(new URL(path,SOURCE).href,opts([attachmentSpec(emptyZip,mime)],seen)),code('UNSUPPORTED_CONTENT_TYPE'));assert.equal(seen[0].response.destroyed,true);
  }
  for(const mime of ['application/msword','application/vnd.ms-excel','application/vnd.ms-word.document.macroenabled.12','application/vnd.ms-excel.sheet.macroenabled.12'])await assert.rejects(inspectSource(SOURCE,opts([attachmentSpec(emptyZip,mime)])),code('UNSUPPORTED_CONTENT_TYPE'));
  const ole=Buffer.concat([Buffer.from('d0cf11e0a1b11ae1','hex'),Buffer.alloc(16)]);
  for(const mime of [...attachmentMimes,'text/plain'])await assert.rejects(inspectSource(SOURCE,opts([attachmentSpec(ole,mime)])),e=>safeError(e,'UNSUPPORTED_CONTENT_TYPE',null));
});

test('HTML fake attachments and PK disguised as HTML never become policy body or links',async()=>{
  const html=Buffer.from('<html><main>fake attachment PK0304</main><a href="/next">bad</a></html>');
  for(const mime of attachmentMimes)await assert.rejects(inspectSource(SOURCE,opts([attachmentSpec(html,mime)])),code('INVALID_ATTACHMENT'));
  for(const mime of ['text/html','application/xhtml+xml','text/plain']){
    await assert.rejects(inspectSource('https://synthetic.gov.cn/p.zip',opts([attachmentSpec(html,mime)])),code('UNSUPPORTED_CONTENT_TYPE'));
    await assert.rejects(inspectSource(SOURCE,opts([attachmentSpec(Buffer.concat([emptyZip,html]),mime)])),code('UNSUPPORTED_CONTENT_TYPE'));
  }
});

test('attachment default 3MiB cap and declared or streamed overruns clean responses',async()=>{
  for(const spec of [attachmentSpec(emptyZip,'application/zip',{'content-length':String(3*1024*1024+1)}),{headers:{'content-type':'application/zip'},chunks:[emptyZip,Buffer.alloc(3*1024*1024)]}]){
    const seen=[];await assert.rejects(inspectSource(SOURCE,opts([spec],seen)),code('BODY_TOO_LARGE'));assert.equal(seen[0].response.destroyed,true);
  }
  const seen=[];await assert.rejects(inspectSource(SOURCE,opts([attachmentSpec(emptyZip)],seen,{max_bytes:8})),code('BODY_TOO_LARGE'));assert.equal(seen[0].response.destroyed,true);
  const body=new Readable({read(){}});await assert.rejects(inspectSource(SOURCE,opts([{headers:{'content-type':'application/zip'},stream:body}],[],{timeout_ms:15})),code('TIMEOUT'));assert.equal(body.destroyed,true);
});

test('attachment encodings stay refused before reading and discovery stays HTML PDF only',async()=>{
  for(const encoding of ['gzip','br','unknown','identity, gzip',['identity']]){
    const stream=new Readable({read(){throw Error('Must not read encoded attachment');}});
    await assert.rejects(inspectSource(SOURCE,opts([{headers:{'content-type':'application/zip','content-encoding':encoding},stream}])),code('UNSUPPORTED_ENCODING'));assert.equal(stream.destroyed,true);
  }
  const page='<main>'+['p.zip','p.docx','p.xlsx','p.pdf','p.html'].map(path=>'<a href="/'+path+'">'+path+'</a>').join('')+'</main>';
  const value=await inspectSource(SOURCE,opts([{body:page}]));assert.deepEqual(value.links.map(x=>x.kind),['pdf','html']);assert.ok(value.links.every(x=>!/[.](zip|docx|xlsx)$/.test(new URL(x.url).pathname)));
});

test('optional raw-body handoff preserves bytes privately without JSON serialization or 304 fabrication',async()=>{
 const html='<article>政策原文</article>';const got=await inspectSource(SOURCE,opts([{body:html,headers:{'content-type':'text/html'}}],[],{capture_body:true}));
 assert.equal(Buffer.isBuffer(got.raw_body),true);assert.equal(got.raw_body.toString('utf8'),html);assert.equal(JSON.stringify(got).includes('raw_body'),false);assert.equal(Object.keys(got).includes('raw_body'),false);
 const absent=await inspectSource(SOURCE,opts([{body:html,headers:{'content-type':'text/html'}}]));assert.equal(absent.raw_body,undefined);
 const notModified=await inspectSource(SOURCE,opts([{status:304,headers:{},chunks:[]}],[],{capture_body:true}));assert.equal(notModified.raw_body,undefined);
});

test('observed attachment hrefs preserve exact official URL query, title and format without reading them',async()=>{
  const base='https://www.gzns.gov.cn/zwgk/tzgg/content/post_123.html',seen=[];
  const page='<main>政策原文<a href="../../files/附件.PDF?download=1&amp;token=a%2Fb#page=2">附件一 &amp; 申报指南</a><a href="/files/forms.docx">表格</a><a href="/files/list.xlsx">清单</a><a href="/files/files.zip">材料包</a></main>';
  const value=await inspectSource(base,opts([{body:page}],seen));
  assert.deepEqual(value.attachment_links,[
    {url:'https://www.gzns.gov.cn/zwgk/files/%E9%99%84%E4%BB%B6.PDF?download=1&token=a%2Fb',title:'附件一 & 申报指南',kind:'pdf'},
    {url:'https://www.gzns.gov.cn/files/forms.docx',title:'表格',kind:'docx'},
    {url:'https://www.gzns.gov.cn/files/list.xlsx',title:'清单',kind:'xlsx'},
    {url:'https://www.gzns.gov.cn/files/files.zip',title:'材料包',kind:'zip'}]);
  assert.equal(seen.length,1);assert.equal(seen[0].url,base);assert.equal(value.raw_body,undefined);
  assert.deepEqual(value.links.map(x=>x.kind),['pdf']);
});

test('attachment budget is independent after ordinary HTML cap and remains bounded at forty',async()=>{
  const body='<main>'+Array.from({length:150},(_,i)=>'<a href="/post_'+i+'.html">导航</a>').join('')+Array.from({length:50},(_,i)=>'<a href="/files/'+i+'.zip">材料'+i+'</a>').join('')+'</main>';
  for(const max_links of [0,1,120]){
    const seen=[],value=await inspectSource(SOURCE,opts([{body}],seen,{max_links}));
    assert.equal(value.links.length,max_links);assert.equal(value.attachment_links.length,40);assert.equal(value.attachment_links[39].url,'https://synthetic.gov.cn/files/39.zip');assert.equal(seen.length,1);
  }
});

test('attachment scan retains the fixed ten thousand anchor limit',async()=>{
  const navigation=Array.from({length:9999},(_,i)=>'<a href="/p/'+i+'">页</a>').join('');
  const value=await inspectSource(SOURCE,opts([{body:'<main>'+navigation+'<a href="/last.zip">边界附件</a><a href="/outside.pdf">超出</a></main>'}],[],{max_links:1}));
  assert.deepEqual(value.attachment_links,[{url:'https://synthetic.gov.cn/last.zip',title:'边界附件',kind:'zip'}]);
});

test('unsafe attachment candidates are excluded and challenge pages provide no hints',async()=>{
  const bad=['javascript:alert(1)','data:application/pdf,no','https://user:password@synthetic.gov.cn/a.pdf','https://evil.example/a.zip','https://synthetic.gov.cn:8443/a.pdf','http://127.1/a.pdf','/logout/a.pdf','/a.pdf?action=logout','/a.zip?delete=1','/bad\\path.zip','/bad&#10;.pdf'];
  const body='<main>'+bad.map(href=>'<a href="'+href+'">拒绝</a>').join('')+'<a href="/ok.pdf">安全</a></main>';
  const seen=[],value=await inspectSource(SOURCE,opts([{body}],seen));assert.deepEqual(value.attachment_links,[{url:'https://synthetic.gov.cn/ok.pdf',title:'安全',kind:'pdf'}]);assert.equal(seen.length,1);
  const challenged=await inspectSource(SOURCE,opts([{body:'<title>Just a moment</title><main>Verify you are human<a href="/a.zip">材料</a></main>'}]));assert.equal(challenged.error_code,'challenge_detected');assert.deepEqual(challenged.attachment_links,[]);
});

test('legacy DOC XLS RAR remain unsupported hints with bounded deduplicated titles',async()=>{
  const body='<main><a href="/a.doc#one">旧文档</a><a href="/a.doc#two">重复</a><a href="/b.xls">旧表格</a><a href="/c.rar">旧压缩包</a><a href="/long.zip">'+'文'.repeat(450)+'</a></main>';
  const seen=[],value=await inspectSource(SOURCE,opts([{body}],seen));assert.equal(seen.length,1);assert.deepEqual(value.attachment_links.slice(0,3).map(x=>x.kind),['unsupported','unsupported','unsupported']);assert.equal(value.attachment_links.length,4);assert.equal(value.attachment_links[3].title.length,400);assert.deepEqual(value.links,[]);
});

test('attachment href changes do not alter canonical policy text and 304 fabricates no list',async()=>{
  const result=async suffix=>inspectSource(SOURCE,opts([{body:'<main>政策正文<a href="/files/'+suffix+'.zip">同名附件</a></main>'}]));
  const a=await result('a'),b=await result('b');assert.equal(a.content_sha256,b.content_sha256);assert.notEqual(a.raw_sha256,b.raw_sha256);assert.notDeepEqual(a.attachment_links,b.attachment_links);
  const cached=await inspectSource(SOURCE,opts([{status:304,headers:{},chunks:[]}]));assert.equal(cached.attachment_links,undefined);assert.equal(cached.content_sha256,null);
});

test('directory full titles recover ellipsized labels without changing links or accepting unrelated attributes',async()=>{
 const full='关于开展2023-2024年南沙区新引进学历人才生活补贴（第三次发放）申请工作的通知',short='关于开展2023-2024年南沙区新引进学历人才生活补贴（第...';const seen=[];
 const html='<main><a href="/post_123.html" title="'+full+'">'+short+'</a><a href="/post_124.html" title="人才补贴名单公示">完整人才补贴申报通知</a><a href="/post_125.html" title="无关声明">人才生活补贴申请通知...</a></main>';
 const value=await inspectSource(SOURCE,opts([{body:html}],seen));assert.equal(seen.length,1);assert.equal(value.links[0].title,full);assert.equal(value.links[0].url,'https://synthetic.gov.cn/post_123.html');assert.equal(value.links[1].title,'完整人才补贴申报通知');assert.equal(value.links[2].title,'人才生活补贴申请通知...');
});

test('script-revealed official attachment containers expose href hints without hidden text or page execution',async()=>{
 const html='<main>可见政策正文</main><li id="fj" style="display:none">隐藏说明<a id="fujian" href="/attachment/a.pdf">附件指南.pdf</a><a href="/attachment/b.zip">申请材料.zip</a><a href="/post_999.html">隐藏政策</a></li><script>throw Error("Do not execute")</script>';
 const seen=[],r=await inspectSource(SOURCE,opts([{body:html}],seen));assert.equal(seen.length,1);assert.deepEqual(r.attachment_links,[{url:'https://synthetic.gov.cn/attachment/a.pdf',title:'附件指南.pdf',kind:'pdf'},{url:'https://synthetic.gov.cn/attachment/b.zip',title:'申请材料.zip',kind:'zip'}]);assert.equal(r.text_excerpt,'可见政策正文');assert.deepEqual(r.links,[]);assert.ok(!r.text_excerpt.includes('隐藏'));
 for(const body of ['<form id="fj" hidden><a href="/bad.pdf">form</a></form>','<nav id="fj" hidden><a href="/bad.pdf">nav</a></nav>','<div hidden><a href="/bad.pdf">not attachment container</a></div>','<script>"<li id=fj><a href=/bad.pdf>bad</a></li>"</script>']){const safe=await inspectSource(SOURCE,opts([{body:'<main>政策</main>'+body}]));assert.deepEqual(safe.attachment_links,[]);}
});

const responseFields=['http_status','content_type','byte_limit','declared_bytes','final_url'];
function observation(error,expected,fields){
  assert.equal(safeError(error,expected,null),true);
  assert.deepEqual(error.response_observation,fields);assert.equal(Object.isFrozen(error.response_observation),true);
  assert.deepEqual(Object.keys(error.response_observation),responseFields);
  for(const key of ['raw_sha256','content_sha256','raw_body','body','links','attachment_links','text_excerpt','headers','rawError','cause','truncated']){
    assert.equal(error[key],undefined,key);assert.equal(error.response_observation[key],undefined,key);
  }
  return true;
}
const observed=(content_type,declared_bytes=null,final_url=SOURCE,byte_limit=3*1024*1024)=>({http_status:200,content_type,byte_limit,declared_bytes,final_url});

test('observed declared oversize ZIP preserves HTTP 200 and 3MiB cap without consuming body or hashing',async()=>{
  let reads=0;const stream=new Readable({read(){reads++;throw Error('Body must not be consumed');}}),seen=[];
  const declared=4708106;
  await assert.rejects(inspectSource(SOURCE,opts([{stream,headers:{'content-type':'Application/ZIP; arbitrary=ignored','content-length':String(declared),'set-cookie':'secret','authorization':'secret'}}],seen,{capture_body:true})),e=>observation(e,'BODY_TOO_LARGE',observed('application/zip',declared)));
  assert.equal(reads,0);assert.equal(stream.destroyed,true);assert.equal(seen.length,1);
});

test('observed streaming overrun and invalid Content-Length never fabricate declared size or partial evidence',async()=>{
  const seen=[];
  await assert.rejects(inspectSource(SOURCE,opts([{headers:{'content-type':'application/zip'},chunks:[emptyZip,Buffer.alloc(3*1024*1024)]}],seen,{capture_body:true})),e=>observation(e,'BODY_TOO_LARGE',observed('application/zip')));
  assert.equal(seen[0].response.destroyed,true);
  for(const length of ['bad','-1','+22','1e2','22.0',' 22','22 ','22,22','9007199254740992',['22']]){
    await assert.rejects(inspectSource(SOURCE,opts([{headers:{'content-type':'application/zip','content-length':length}}])),e=>observation(e,'BODY_TOO_LARGE',observed('application/zip')));
  }
});

test('observed MIME rejection and body parse errors retain only safe MIME tokens and fixed response facts',async()=>{
  for(const [mime,expected]of [['application/json','application/json'],['not a MIME secret',null],['text/plain\r\nsecret',null],['text/plain\u0085secret',null],['application/'+ 'x'.repeat(200),null]]){
    let reads=0;const stream=new Readable({read(){reads++;throw Error('Must not consume');}});
    await assert.rejects(inspectSource(SOURCE,opts([{stream,headers:{'content-type':mime}}])),e=>observation(e,'UNSUPPORTED_CONTENT_TYPE',observed(expected)));
    assert.equal(reads,0);assert.equal(stream.destroyed,true);
  }
  for(const [spec,expected,mime]of [[{headers:{'content-type':'application/pdf'},body:'invalid pdf'},'INVALID_PDF','application/pdf'],[attachmentSpec(Buffer.from('invalid zip')),'INVALID_ATTACHMENT','application/zip'],[{headers:{'content-type':'text/plain; charset=no-such-codec'}},'UNSUPPORTED_CHARSET','text/plain'],[{chunks:[Buffer.from([255])]},'DECODE_ERROR','text/html']]){
    await assert.rejects(inspectSource(SOURCE,opts([spec],[],{capture_body:true})),e=>observation(e,expected,observed(mime)));
  }
});

test('304 returns bounded declaration metadata without reading payload or fabricating hashes and captured body',async()=>{
  let reads=0;const stream=new Readable({read(){reads++;throw Error('No 304 payload read');}});
  const value=await inspectSource(SOURCE,opts([{status:304,stream,headers:{'content-type':'application/zip','content-length':'00022'}}],[],{capture_body:true}));
  assert.equal(value.byte_limit,3*1024*1024);assert.equal(value.declared_bytes,22);assert.equal(value.raw_sha256,null);assert.equal(value.content_sha256,null);assert.equal(value.raw_body,undefined);assert.equal(value.text_excerpt,'');assert.deepEqual(value.links,[]);assert.equal(reads,0);assert.equal(stream.destroyed,true);
  for(const length of ['no','9007199254740992','+22']){
    const invalid=await inspectSource(SOURCE,opts([{status:304,headers:{'content-length':length}}]));assert.equal(invalid.declared_bytes,null);
  }
  const ok=await inspectSource(SOURCE,opts([{body:'ok',headers:{'content-type':'text/plain','content-length':'2'}}]));assert.equal(ok.byte_limit,3*1024*1024);assert.equal(ok.declared_bytes,2);
});

test('before-header network TLS DNS and timeouts have no response observation',async()=>{
  for(const [raw,expected,failure]of [[transportError('ECONNRESET'),'NETWORK_ERROR',null],[transportError('CERT_HAS_EXPIRED'),'TLS_CERTIFICATE_ERROR','certificate'],[transportError('ERR_TLS_DH_PARAM_SIZE'),'TLS_ERROR','handshake']]){
    const seen=[];await assert.rejects(inspectSource(SOURCE,opts([{error:raw}],seen)),e=>{assert.equal(e.response_observation,undefined);return safeError(e,expected,failure);});assert.equal(seen.length,1);
  }
  for(const [extra,expected]of [[{resolver:async()=>new Promise(()=>{})},'TIMEOUT'],[{},'TIMEOUT'],[{resolver:async()=>{throw Error('secret');}},'DNS_ERROR']]){
    await assert.rejects(inspectSource(SOURCE,opts([{stallHeaders:true}],[],{timeout_ms:15,...extra})),e=>{assert.equal(e.response_observation,undefined);return safeError(e,expected,null);});
  }
});

test('after-header hung body TIMEOUT retains HTTP 200 observation and destroys the response',async()=>{
  const stream=new Readable({read(){}}),seen=[];
  await assert.rejects(inspectSource(SOURCE,opts([{stream,headers:{'content-type':'application/zip','content-length':'22'}}],seen,{timeout_ms:15,capture_body:true})),e=>observation(e,'TIMEOUT',observed('application/zip',22)));
  assert.equal(stream.destroyed,true);assert.equal(seen[0].options.signal.aborted,true);assert.equal(seen.length,1);
});

test('observation final URL is the received safe redirect response, never an unsafe redirect target or DNS address',async()=>{
  const final='https://next.gov.cn/observed.zip',seen=[];
  await assert.rejects(inspectSource(SOURCE,opts([{status:302,headers:{location:final+'#fragment'}},{headers:{'content-type':'application/zip','content-length':'3145729'}}],seen)),e=>observation(e,'BODY_TOO_LARGE',observed('application/zip',3145729,final)));
  assert.equal(seen.length,2);assert.ok(seen.every(x=>x.response.destroyed));
  for(const target of ['http://127.0.0.1/private','https://u:secret@synthetic.gov.cn/target','https://evil.com/target']){
    await assert.rejects(inspectSource(SOURCE,opts([{status:302,headers:{location:target}}])),e=>{assert.equal(e.response_observation,undefined);assert.doesNotMatch(JSON.stringify(e),/127[.]0|private|secret|evil/);return e instanceof KnownFetchError;});
  }
  let calls=0;const unsafe=[];
  await assert.rejects(inspectSource(SOURCE,opts([{status:302,headers:{location:'https://next.gov.cn/private'}}],unsafe,{resolver:async()=>++calls===1?publicDns():[{address:'127.0.0.1',family:4}]})),e=>{assert.equal(e.response_observation,undefined);assert.doesNotMatch(JSON.stringify(e),/next[.]gov|127[.]0|private/);return code('UNSAFE_DNS')(e);});assert.equal(unsafe.length,1);
});

test('KnownFetchError third argument copies frozen fixed fields only and old two-argument TLS classification remains',async()=>{
  const metadata={...observed('Application/ZIP; discarded=secret',22),headers:{cookie:'secret',authorization:'secret'},rawError:transportError('ECONNRESET'),cause:'secret',unknown:'secret'};
  const error=new KnownFetchError('BODY_TOO_LARGE',null,metadata);
  assert.equal(observation(error,'BODY_TOO_LARGE',observed('application/zip',22)),true);assert.notEqual(error.response_observation,metadata);
  metadata.http_status=403;metadata.declared_bytes=99;assert.equal(error.response_observation.http_status,200);assert.equal(error.response_observation.declared_bytes,22);
  assert.throws(()=>{error.response_observation.http_status=403;},TypeError);
  for(const final_url of ['https://u:secret@synthetic.gov.cn/','http://127.0.0.1/','file:///secret'])assert.equal(new KnownFetchError('BODY_TOO_LARGE',null,{...observed('application/zip'),final_url}).response_observation,undefined);
  assert.equal(new KnownFetchError('BODY_TOO_LARGE',null,observed('application/zip',null,SOURCE,20*1024*1024+1)).response_observation,undefined);
  assert.equal(safeError(new KnownFetchError('TLS_ERROR','handshake'),'TLS_ERROR','handshake'),true);assert.equal(safeError(new KnownFetchError('TLS_CERTIFICATE_ERROR'),'TLS_CERTIFICATE_ERROR','certificate'),true);
  const thrown=Object.assign(new KnownFetchError('INVALID_ATTACHMENT'),{cause:'secret',headers:{cookie:'secret'},rawError:transportError('ECONNRESET'),unknown:'secret'});
  const stream=new Readable({read(){this.destroy(thrown);}});
  await assert.rejects(inspectSource(SOURCE,opts([{stream,headers:{'content-type':'application/zip'}}])),e=>{assert.equal(e.unknown,undefined);return observation(e,'INVALID_ATTACHMENT',observed('application/zip'));});
  const broken=new Readable({read(){this.destroy(transportError('ECONNRESET'));}});
  await assert.rejects(inspectSource(SOURCE,opts([{stream:broken,headers:{'content-type':'application/zip'}}])),e=>observation(e,'NETWORK_ERROR',observed('application/zip')));
});
