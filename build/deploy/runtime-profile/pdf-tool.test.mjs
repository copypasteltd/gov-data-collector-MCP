import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { access } from 'node:fs/promises';
import { publicUrl, isPublicAddress, resolvePublic, downloadPdf, limits, pageText, readPublicPdf } from './pdf-tool.core.mjs';
const signal = () => AbortSignal.timeout(5000);
const publicDns = async () => [{ address: '93.184.215.14', family: 4 }];
const body = Buffer.from('%PDF-1.7\nmock');
function mock(responses, seen = []) {
  return (_url, options, callback) => {
    seen.push({url: _url.href, options});
    const req = new EventEmitter();
    req.end = () => queueMicrotask(() => {
      const spec = responses.shift();
      const stream = Readable.from(spec.chunks ?? [body]);
      stream.statusCode = spec.status ?? 200;
      stream.headers = spec.headers ?? { 'content-type': 'application/pdf' };
      callback(stream);
    });
    return req;
  };
}
test('blocks unsafe URLs including normalized IP representations', () => {
  for (const value of ['file:///etc/passwd','javascript:alert(1)','ftp://example.com/a','http://localhost/a','http://foo.internal/a',
    'http://127.1/a','http://2130706433/a','http://0x7f000001/a','http://169.254.169.254/','http://192.168.1.1/','http://100.64.0.1/',
    'http://[::1]/','http://[::ffff:127.0.0.1]/','http://[2002:7f00:1::]/','https://user:password@example.com/','http://example.com:22/'])
    assert.throws(() => publicUrl(value), undefined, value);
  assert.equal(publicUrl('https://example.com/a.pdf#x').href, 'https://example.com/a.pdf');
});
test('public IP allow policy is conservative', () => {
  for (const ip of ['10.0.0.1','172.16.1.1','192.168.1.1','198.18.0.1','192.0.0.1','0.0.0.0','224.1.2.3','255.255.255.255','fc00::1','fe80::1','2001:0000::1','2001:db8::1','2002::1','3fff::1']) assert.equal(isPublicAddress(ip),false,ip);
  for (const ip of ['8.8.8.8','93.184.215.14','2001:4860:4860::8888','2606:4700:4700::1111']) assert.equal(isPublicAddress(ip),true,ip);
});
test('mixed public/private DNS fails before request', async () => {
  await assert.rejects(resolvePublic(publicUrl('https://example.com'),signal(),async () => [{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}]),/non-public/);
});
test('redirect targets get URL and DNS revalidation', async () => {
  const seen=[];
  await assert.rejects(downloadPdf('https://example.com',limits(),signal(),{resolver:publicDns,request:mock([{status:302,headers:{location:'http://127.0.0.1/secret'}}],seen)}),/Non-public/);
  assert.equal(seen.length,1);
  let dnsCount=0;
  await assert.rejects(downloadPdf('https://example.com',limits(),signal(),{resolver:async () => ++dnsCount===1 ? publicDns() : [{address:'169.254.169.254',family:4}],request:mock([{status:302,headers:{location:'https://next.example.com/a'}}])}),/non-public/);
  assert.equal(dnsCount,2);
});
test('valid response pins validated DNS lookup and byte evidence', async () => {
  const seen=[]; const value=await downloadPdf('https://example.com/a',limits(),signal(),{resolver:publicDns,request:mock([{}],seen)});
  assert.equal(value.buffer.toString(),body.toString());
  assert.equal(seen[0].options.agent,false);
  seen[0].options.lookup('example.com',{},(err,address,family)=> { assert.equal(err,null); assert.equal(address,'93.184.215.14'); assert.equal(family,4); });
  seen[0].options.lookup('example.com',{all:true},(err,records)=> assert.deepEqual(records,[{address:'93.184.215.14',family:4}]));
});
test('bounds bytes from Content-Length and streaming without length', async () => {
  for (const spec of [{headers:{'content-type':'application/pdf','content-length':'999999999'}},{chunks:[Buffer.alloc(30)]}])
    await assert.rejects(downloadPdf('https://example.com',limits({maxBytes:20}),signal(),{resolver:publicDns,request:mock([spec])}),/byte limit/);
});
test('rejects HTML, compression, bogus magic, status and redirect loops', async () => {
  for (const [spec,pattern] of [[{headers:{'content-type':'text/html'}},/content type/],[{headers:{'content-encoding':'gzip'}},/Compressed/],[{chunks:[Buffer.from('not pdf at all')]},/signature/],[{status:403},/status 403/]])
    await assert.rejects(downloadPdf('https://example.com',limits(),signal(),{resolver:publicDns,request:mock([spec])}),pattern);
  await assert.rejects(downloadPdf('https://example.com',limits({maxRedirects:0}),signal(),{resolver:publicDns,request:mock([{status:302,headers:{location:'/again'}}])}),/redirect limit/);
});
test('page labels, Unicode text budget and empty-page honesty', () => {
  const parsed=pageText('one\f二😀三\f',7,2,5);
  assert.equal(parsed.pages[1].page,8); assert.equal(parsed.pages[1].text,'二😀'); assert.equal(parsed.truncated,true);
  assert.equal(pageText('\f',1,1,10).pages[0].text,'');
  assert.throws(()=>pageText('missing boundary',1,1,10),/boundaries/);
});
test('tool rejects excessive page/char arguments before network', async () => {
  for (const args of [{url:'https://example.com',startPage:0},{url:'https://example.com',startPage:1,endPage:99},{url:'https://example.com',maxChars:999999},{url:'https://example.com',path:'/etc/passwd'}])
    await assert.rejects(readPublicPdf(args),/limit|arguments/);
});
test('owned temp removed, URL never reaches executable argv, output page evidence', async () => {
  let inputPath;
  const result=await readPublicPdf({url:'https://example.com/a.pdf',startPage:2,endPage:3}, {}, signal(), {resolver:publicDns,request:mock([{}]),run:async (binary,args) => {
    assert(!args.some(arg=>arg.includes('http')));
    if(binary.endsWith('pdfinfo')) { inputPath=args[0]; return 'Pages: 4\n'; }
    assert.deepEqual(args.slice(0,4),['-f','2','-l','3']); return 'page two\fpage three\f';
  }});
  assert.equal(result.totalPages,4); assert.equal(result.pages[0].page,2); assert.equal(result.ocrPerformed,false); assert.equal(result.sha256.length,64);
  await assert.rejects(access(inputPath),/ENOENT/);
});
test('native registration uses actual defineTool and Config schema', async (t) => {
  let native;
  try { native = await import('./pdf-tool.mjs'); } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND' && /@deepseek-ai\/(?:schemastery|dsh-tools)/.test(error.message)) {
      t.skip('Install the dedicated official Harness runtime to test native registration; no substitute is used.'); return;
    }
    throw error;
  }
  const { apply, name, inject, Config } = native;
  const definitions=[];
  apply({tools:{register:def=>definitions.push(def)},systemPrompt:{section:()=>{},getSectionOrder:()=>50}},Config({}));
  assert.equal(name,'policy-tool-pdf'); assert.deepEqual(inject,['tools','systemPrompt']);
  assert.equal(definitions.length,1); assert.equal(definitions[0].name,'read_pdf');
  assert.equal(definitions[0].output.schema.properties.pages.items.properties.page.type,'integer');
  assert.equal(definitions[0].isConcurrencySafe(),false);
});
