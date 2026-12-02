#!/usr/bin/env python3
"""Read-only Guangdong official source discovery. Never executes page scripts.
Only official-link descendants are candidates; HTTP/title checks are separate.
Writes only source-discovery output. Max concurrency: 4; default: 3.
"""
from __future__ import annotations
import argparse, concurrent.futures, csv, hashlib, html, json, re, sys, threading, time
import urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

if hasattr(sys.stdout, 'reconfigure'):sys.stdout.reconfigure(encoding='utf-8', errors='backslashreplace')

ROOT=Path(__file__).resolve().parents[3]
OUT=ROOT/'build/data/guangdong/source-discovery'
OUT.mkdir(parents=True, exist_ok=True)
UA='Mozilla/5.0 (compatible; OfficialSourceInventory/1.0; public read-only source verification)'
LOCK=threading.Lock()
HOST_LOCKS={}
LAST_FETCH={}

CITY_NAMES='广州 深圳 珠海 汕头 佛山 韶关 河源 梅州 惠州 汕尾 东莞 中山 江门 阳江 湛江 茂名 肇庆 清远 潮州 揭阳 云浮'.split()
SLOTS=('home','policy_catalog','govinfo','township_directory')
SKIP_LABEL=re.compile(r'新闻|发布会|解读|答问|一图|图解|热点|访谈|转载|工作动态|最新|要闻')
DEPARTMENT=re.compile(r'财政|税务|工业和信息|工信|人力资源|人社|商务局|发展和改革|发改|科技局|科学技术局|市场监督|教育局|农业农村|民政局|住建|住房和城乡|交通运输|卫生健康|生态环境|自然资源')
CATALOG=re.compile(r'^(政策文件库|政策法规库|政策库|政策文件|政策法规|政策文件查询|政府文件|市政府文件|政府规范性文件|规范性文件|规章和规范性文件|行政规范性文件|法律法规|政策文件数据库|政策服务|政策专题)$')
GOVINFO=re.compile(r'^(政务公开|政府信息公开|信息公开|政府信息公开平台|政府信息公开目录|信息公开目录|政府信息公开专栏|政府信息公开工作年度报告)$')
TOWNDIR=re.compile(r'乡镇街道|镇街|镇区|街镇|乡镇政府|镇政府|街道办事处|基层政务公开|基层政务|乡镇导航|镇街导航|乡镇网站|镇街网站')
COUNTYDIR=re.compile(r'区县|县区|各县|各区|市县|县市区|区市县|县\(市|区（县|区政府|县政府|县级|区划|网站地图|网站导航|友情链接')


def now():return datetime.now(timezone.utc).isoformat()
def dump(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
def norm(s):return re.sub(r'\s+',' ',html.unescape(s or '')).strip()
def urlkey(url):return hashlib.sha256(url.encode()).hexdigest()[:20]
def is_http(url):return urllib.parse.urlparse(url).scheme in ('http','https')
def official_host(url):
    host=(urllib.parse.urlparse(url).hostname or '').lower()
    return host=='gov.cn' or host.endswith('.gov.cn')

class Links(HTMLParser):
    def __init__(self,base):
        super().__init__(convert_charrefs=True);self.base=base;self.links=[];self.scripts=[];self.title='';self.meta={};self.a=None;self.opt=None;self.in_title=False;self.script=False;self.script_text=[]
    def handle_starttag(self,tag,attrs):
        d=dict(attrs)
        if tag=='base' and d.get('href'):
            self.base=urllib.parse.urljoin(self.base,d['href'])
        if tag=='title' and not self.title:self.in_title=True
        if tag=='meta':self.meta[d.get('name','').lower()]=d.get('content','')
        if tag=='a':self.a={'href':d.get('href',''),'label':'','title':d.get('title',''),'id':d.get('id',''),'class':d.get('class',''),'element':'a'}
        if tag=='img' and self.a:self.a['label']+=' '+d.get('alt','')
        if tag=='option':self.opt={'href':d.get('value',''),'label':'','element':'option'}
        if tag=='script':
            self.script=True;self.script_text=[]
            if d.get('src'):self.scripts.append({'url':urllib.parse.urljoin(self.base,d['src']),'element':'script_src'})
    def handle_data(self,data):
        if self.in_title:self.title+=data
        if self.a:self.a['label']+=data
        if self.opt:self.opt['label']+=data
        if self.script:self.script_text.append(data)
    def handle_endtag(self,tag):
        if tag=='title':self.in_title=False
        if tag=='a' and self.a:self.add(self.a);self.a=None
        if tag=='option' and self.opt:self.add(self.opt);self.opt=None
        if tag=='script':self.script=False
    def add(self,d):
        href=html.unescape(d['href']).strip()
        # Only literal, non-executed href/value HTTP links. javascript links stay out.
        if not href or href.startswith(('#','javascript:','mailto:','tel:','data:')):return
        u=urllib.parse.urljoin(self.base,href)
        if not is_http(u):return
        d['sourceURL']=u;d['label']=norm(d['label']) or norm(d.get('title',''));self.links.append(d)

def parse(text,url):
    p=Links(url)
    try:p.feed(text)
    except Exception:pass
    return p

def decode(data,ctype):
    m=re.search(r'charset[=\s]+["\']?([\w-]+)',ctype+' '+data[:4096].decode('ascii','ignore'),re.I)
    enc=m.group(1) if m else 'utf-8'
    try:return data.decode(enc),enc
    except (UnicodeDecodeError,LookupError):
        for e in ('utf-8','gb18030'):
            try:return data.decode(e),e
            except UnicodeDecodeError:pass
    return data.decode('utf-8','replace'),'utf-8-replacement'

def fetch(url,timeout=18):
    k=urlkey(url);dir=OUT/'raw';dir.mkdir(exist_ok=True)
    meta_path=dir/(k+'.json'); raw_path=dir/(k+'.body');text_path=dir/(k+'.html')
    if meta_path.exists():
        meta=json.loads(meta_path.read_text(encoding='utf-8'))
        if raw_path.exists():return meta,text_path.read_text(encoding='utf-8') if text_path.exists() else ''
    host=urllib.parse.urlparse(url).hostname or ''
    with LOCK:
        hostlock=HOST_LOCKS.setdefault(host,threading.Lock())
    with hostlock:
        delay=max(0,0.5-(time.monotonic()-LAST_FETCH.get(host,0)))
        if delay:time.sleep(delay)
        meta={'sourceURL':url,'fetched_at':now(),'http_status':None,'check_status':'fetch_failed','resolvedURL':None,'title':None,'site_name':None,'error':None,'raw_path':None,'response_headers':{}}
        data=b''
        try:
            req=urllib.request.Request(url,headers={'User-Agent':UA,'Accept':'text/html,application/json;q=0.9,*/*;q=0.5'})
            try:
                response=urllib.request.urlopen(req,timeout=timeout)
            except urllib.error.HTTPError as e:response=e
            with response:
                meta['http_status']=response.code;meta['resolvedURL']=response.geturl()
                meta['response_headers']={key:response.headers.get(key) for key in ('Content-Type','Content-Length','Last-Modified','ETag','Location') if response.headers.get(key)}
                data=response.read(6_000_001)
                meta['body_truncated']=len(data)>6_000_000
                data=data[:6_000_000]
                text,enc=decode(data,response.headers.get('Content-Type',''))
                meta['encoding']=enc;meta['bytes']=len(data);meta['sha256']=hashlib.sha256(data).hexdigest()
                raw_path.write_bytes(data);text_path.write_text(text,encoding='utf-8')
                meta['raw_path']=str(raw_path.relative_to(OUT)).replace('\\','/')
                meta['decoded_path']=str(text_path.relative_to(OUT)).replace('\\','/')
                p=parse(text,meta['resolvedURL'] or url)
                meta['title']=norm(p.title);meta['site_name']=p.meta.get('sitename')
                if 200<=response.code<300:
                    meta['check_status']='http_ok_title_present' if meta['title'] else 'http_ok_no_title'
                    if re.search(r'验证码|访问验证|安全验证|安全检查|访问拒绝|access denied|forbidden|not found|404|网站防火墙|页面不存在',meta['title'] or '',re.I):meta['check_status']='challenge_or_error_page'
                else:meta['check_status']='http_error'
        except Exception as e:
            text='';meta['error']=type(e).__name__+': '+str(e)
        LAST_FETCH[host]=time.monotonic();dump(meta_path,meta)
        print(json.dumps({'url':url,'status':meta['http_status'],'check':meta['check_status'],'title':meta['title'],'bytes':len(data)},ensure_ascii=False),flush=True)
        return meta,text

def candidate(city,level,name,kind,link,provenance,scope='government_main'):
    return {'source_id':urlkey('|'.join((city,level,name,kind,link['sourceURL']))),'name':name,'parentcity':city,'level':level,'belongsCode':None,'kind':kind,'label':link.get('label',''),'sourceURL':link['sourceURL'],'provenanceURL':provenance,'discovery_method':'official_html_link','link_element':link.get('element','a'),'original_href':link.get('href'),'discovered_at':now(),'fetched_at':None,'check_status':'unchecked','http_status':None,'title':None,'scope':scope}

def classify_links(city,level,name,p,provenance):
    records=[]
    for l in p.links:
        label=l['label'];url=l['sourceURL']
        if not official_host(url):continue
        label=norm(label).strip('·• -');l=dict(l,label=label)
        article=bool(re.search(r'/content/|/post_|/t[0-9]{6}|/ARTI|/c[0-9]{4}',url,re.I))
        if article or not label or len(label)>36:continue
        scope='departmental' if DEPARTMENT.search(label) and re.search(r'(局|厅|部|委员会|办公室|人社|工信|财政|税务)$',label) else 'government_main'
        if scope=='departmental':
            r=candidate(city,level,name,'department_home',l,provenance,scope);r['department_belongs_check']='not_assessed_reference_link_only';records.append(r);continue
        if CATALOG.match(label) or re.search(r'(政策文件库|政策法规库|政策库)$',label):records.append(candidate(city,level,name,'policy_catalog',l,provenance))
        if GOVINFO.match(label) and '年度报告' not in label:records.append(candidate(city,level,name,'govinfo',l,provenance))
        if TOWNDIR.search(label) and not SKIP_LABEL.search(label):records.append(candidate(city,level,name,'township_directory',l,provenance))
        if COUNTYDIR.search(label) and (re.search(r'网站|导航|链接|区划|县市区政府',label) or len(label)<=10):records.append(candidate(city,level,name,'county_directory',l,provenance))
    return records

def attach_check(r,meta):
    for key in ('fetched_at','check_status','http_status','title','site_name','resolvedURL','raw_path','decoded_path','sha256','bytes','body_truncated','error'):r[key]=meta.get(key)
    if r['check_status']=='http_ok_title_present':
        n=r['name'].removesuffix('市')
        title=(r.get('title') or '')+' '+(r.get('site_name') or '')
        if r['kind']=='home':r['identity_check']='name_and_government_marker' if n in title and re.search(r'政府|政务',title) else 'title_needs_review'
        else:r['identity_check']='official_link_title_read'
    else:r['identity_check']='not_confirmed'
    return r

def unique(records):
    out={}
    for r in records:
        key=(r['parentcity'],r['level'],r['name'],r.get('parent_county'),r['kind'],r['sourceURL'])
        if key not in out:out[key]=r
    return list(out.values())

def cities(args):
    seed=json.loads((OUT/'province-seed.json').read_text(encoding='utf-8'))
    def one(link):
        city=link['text'].removesuffix('市')+'市'
        l={'sourceURL':link['href'],'href':link['href'],'label':city+'人民政府'}
        r=candidate(city,'city',city,'home',l,seed['sourceURL'])
        meta,text=fetch(link['href']);attach_check(r,meta)
        # A transport variant preserves the official literal href. No domains or paths invented.
        if meta['check_status'] not in ('http_ok_title_present','http_ok_no_title') and link['href'].startswith('http://'):
            variant='https://'+link['href'][7:];m2,t2=fetch(variant)
            r['transport_attempts']=[{k:meta.get(k) for k in ('sourceURL','fetched_at','http_status','check_status','error','raw_path')}]
            r['transport_attempts'].append({k:m2.get(k) for k in ('sourceURL','fetched_at','http_status','check_status','error','raw_path')})
            r['transport_variant_note']='HTTPS scheme-only variant of literal official href; no inferred domain/path'
            if m2['check_status'] in ('http_ok_title_present','http_ok_no_title'):meta,text=m2,t2;attach_check(r,meta)
        p=parse(text,meta.get('resolvedURL') or link['href'])
        dump(OUT/'city-link-inventory'/(city+'.json'),{'name':city,'sourceURL':link['href'],'resolvedURL':meta.get('resolvedURL'),'fetched_at':meta['fetched_at'],'title':meta.get('title'),'links':p.links,'scripts':p.scripts,'meta':p.meta})
        return [r]+classify_links(city,'city',city,p,meta.get('resolvedURL') or link['href'])
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as ex:results=list(ex.map(one,seed['links']))
    records=unique([r for group in results for r in group]);dump(OUT/'sources-city-candidates.json',records)
    print(json.dumps({'city_homes':sum(r['kind']=='home' for r in records),'all_records':len(records)},ensure_ascii=False))

def checks(args):
    records=json.loads((OUT/args.input).read_text(encoding='utf-8'))
    pending=[r for r in records if r['kind'] in args.kinds.split(',') and r.get('check_status')=='unchecked']
    if args.limit:pending=pending[:args.limit]
    urls=list(dict.fromkeys(r['sourceURL'] for r in pending))
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as ex:results=dict(zip(urls,ex.map(fetch,urls)))
    for r in pending:attach_check(r,results[r['sourceURL']][0])
    dump(OUT/args.input,records)
    print(json.dumps({'records_checked':len(pending),'urls_checked':len(urls)},ensure_ascii=False))

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--stage',choices=['cities','checks'],required=True);parser.add_argument('--concurrency',type=int,default=3);parser.add_argument('--input',default='sources-city-candidates.json');parser.add_argument('--kinds',default='policy_catalog,govinfo,county_directory,township_directory');parser.add_argument('--limit',type=int,default=0)
    args=parser.parse_args()
    if not 1<=args.concurrency<=4:parser.error('concurrency must be between 1 and 4')
    {'cities':cities,'checks':checks}[args.stage](args)
if __name__=='__main__':main()
