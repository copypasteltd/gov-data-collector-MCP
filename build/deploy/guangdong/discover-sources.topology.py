#!/usr/bin/env python3
"""Bounded city/county/town source-slot discovery; no policy-content mining."""
import importlib.util, json, re, argparse, csv
from pathlib import Path
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
spec=importlib.util.spec_from_file_location('collector',Path(__file__).with_name('discover-sources.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
OUT=m.OUT
AUTH=m.ROOT/'build/data/guangdong/raw-official/official-2025-summary.json'

def load(p):return json.loads(p.read_text(encoding='utf-8'))
def records():return load(OUT/'sources-all.json')
def save(rs):m.dump(OUT/'sources-all.json',m.unique(rs))
def raw_parse(r):
    if not r.get('decoded_path'):return None
    f=OUT/r['decoded_path']
    if not f.exists():return None
    return m.parse(f.read_text(encoding='utf-8'),r.get('resolvedURL') or r['sourceURL'])

def name_match(label,names,city):
    label=m.norm(label).strip('·• -');label=label.replace(city,'').strip()
    label=re.sub(r'(人民政府门户网站|政府门户网站|人民政府网站|人民政府网|人民政府|政府网站|政府网|政府|网站|门户)$','',label)
    for n in names:
        if label==n or label==n[:-1]:return n
    return None

def extra(city,level,name,p,url,county_names):
    rs=[]
    for l in p.links:
        if not m.official_host(l['sourceURL']):continue
        n=name_match(l['label'],county_names,city)
        if n and not re.search(r'/content/|post_|/t\d{6}',l['sourceURL']):
            r=m.candidate(city,'county',n,'home',l,url);r['name_authorityURL']=load(AUTH)['source']['url'];r['parent_name']=city;rs.append(r)
        label=m.norm(l['label']).strip('·• -')
        if re.fullmatch(r'.{1,8}(镇|乡|街道)(人民政府|政府|办事处)?',label) and not re.search(r'/content/|post_|/t\d{6}',l['sourceURL']):
            n=re.sub(r'(人民政府|政府|办事处)$','',label)
            r=m.candidate(city,'township',n,'township_home',l,url);r['parent_name']=name;r['parent_county']=None if level=='city' else name;r['name_authority_check']='linked_official_name_pending_township_join';rs.append(r)
    return rs

def prepare(args):
    auth=load(AUTH);citynames={c['name']:c.get('countyNames',[]) for c in auth['cities']}
    old=load(OUT/'sources-city-candidates.json');rs=[r for r in old if r['kind']=='home']
    for r in list(rs):
        p=raw_parse(r)
        if not p:continue
        # Reparse first actual HTML title (exclude SVG title text in cached first parser).
        if p.title:r['title']=m.norm(p.title)
        url=r.get('resolvedURL') or r['sourceURL']
        rs+=m.classify_links(r['parentcity'],'city',r['name'],p,url)
        rs+=extra(r['parentcity'],'city',r['name'],p,url,citynames[r['name']])
        townlinks=[l for l in p.links if re.fullmatch(r'.{1,8}(镇|乡|街道)(人民政府|政府|办事处)?',m.norm(l['label']))]
        countylinks=[l for l in p.links if name_match(l['label'],citynames[r['name']],r['name'])]
        if countylinks:
            d=m.candidate(r['name'],'city',r['name'],'county_directory',{'sourceURL':url,'label':'市政府门户所列区县政府链接','href':r['sourceURL']},url);m.attach_check(d,r);d['directory_embedded']=True;d['listed_names']=list(dict.fromkeys(name_match(l['label'],citynames[r['name']],r['name']) for l in countylinks));rs.append(d)
        if townlinks:
            d=m.candidate(r['name'],'city',r['name'],'township_directory',{'sourceURL':url,'label':'市政府门户所列镇街页面链接','href':r['sourceURL']},url);m.attach_check(d,r);d['directory_embedded']=True;d['shared_source']=True;d['listed_links_count']=len({l['sourceURL'] for l in townlinks});rs.append(d)
    save(rs);emit(args)

def check(args):
    rs=records();kinds=args.kinds.split(',');pending=[r for r in rs if r['kind'] in kinds and r.get('check_status')=='unchecked']
    if args.level:pending=[r for r in pending if r['level']==args.level]
    if args.limit:pending=pending[:args.limit]
    urls=list(dict.fromkeys(r['sourceURL'] for r in pending))
    with ThreadPoolExecutor(max_workers=args.concurrency) as ex:got=dict(zip(urls,ex.map(m.fetch,urls)))
    for r in pending:m.attach_check(r,got[r['sourceURL']][0])
    save(rs);emit(args)

def expand(args):
    rs=records();auth=load(AUTH);cn={c['name']:c.get('countyNames',[]) for c in auth['cities']};new=[]
    for r in rs:
        if r.get('check_status')!='http_ok_title_present' or r.get('scope')=='departmental' or r.get('expanded'):continue
        if r['kind'] not in ['county_directory','govinfo','township_directory','policy_catalog','home']:continue
        p=raw_parse(r)
        if not p:continue
        url=r.get('resolvedURL') or r['sourceURL'];r['expanded']=True
        new+=m.classify_links(r['parentcity'],r['level'],r['name'],p,url)
        new+=extra(r['parentcity'],r['level'],r['name'],p,url,cn[r['parentcity']] if r['level']=='city' else [])
        townlinks=[l for l in p.links if re.fullmatch(r'.{1,8}(镇|乡|街道)(人民政府|政府|办事处)?',m.norm(l['label']))]
        if r['level']=='county' and townlinks:
            d=m.candidate(r['parentcity'],'county',r['name'],'township_directory',{'sourceURL':url,'label':'县政府页面所列乡镇街道链接','href':url},url);m.attach_check(d,r);d['directory_embedded']=True;d['shared_source']=True;d['listed_links_count']=len({l['sourceURL'] for l in townlinks});new.append(d)
    save(rs+new);emit(args)

def emit(args):
    rs=records();auth=load(AUTH)
    # Bind cached checks to the exact same URL without issuing network requests.
    for r in rs:
        if r.get('check_status')=='unchecked':
            p=OUT/'raw'/(m.urlkey(r['sourceURL'])+'.json')
            if p.exists():m.attach_check(r,load(p))
    save(rs)
    rows=[{'name':r['name'],'city':r['parentcity'],'url':r['sourceURL'],'kind':r['kind'],'discovered_from':r['provenanceURL'],'check_status':r['check_status'],'http_status':r.get('http_status'),'title':r.get('title'),'checked_at':r.get('fetched_at'),'source_id':r['source_id'],'level':r['level'],'belongsCode':r.get('belongsCode'),'scope':r.get('scope'),'identity_check':r.get('identity_check'),'raw_path':r.get('raw_path'),'shared_source':r.get('shared_source',False),'label':r.get('label')} for r in rs]
    m.dump(OUT/'sources-rows.json',rows)
    slots=[]
    for c in auth['cities']:
        for level,name in [('city',c['name'])]+[('county',n) for n in c['countyNames']]:
            matches=[r for r in rs if r['parentcity']==c['name'] and r['name']==name and r['level']==level]
            for kind in m.SLOTS:
                found=[r for r in matches if r['kind']==kind and r.get('slot_eligible',True) and r.get('scope')=='government_main']
                checked=[r for r in found if r.get('http_status')==200 and r.get('check_status')=='http_ok_title_present']
                slots.append({'name':name,'city':c['name'],'level':level,'kind':kind,'belongsCode':None,'status':'http_title_checked' if checked else ('discovered_unchecked_or_failed' if found else 'not_discovered'),'source_ids':[r['source_id'] for r in found],'sourceURLs':[r['sourceURL'] for r in found],'verified_policy_coverage':False,'notes':'有网站/目录≠有政策研究/完整覆盖；乡镇来源优先县级共享目录，尚未逐镇定位。'})
    m.dump(OUT/'source-slots.json',slots)
    summary={'schemaVersion':1,'generated_at':m.now(),'city_count_expected':21,'county_count_expected':122,'rows':len(rows),'levels':dict(Counter(r['level'] for r in rs)),'kinds':dict(Counter(r['kind'] for r in rs)),'checks':dict(Counter(r['check_status'] for r in rs)),'city_homes':[{k:r.get(k) for k in ['name','sourceURL','resolvedURL','check_status','http_status','title','fetched_at']} for r in rs if r['kind']=='home' and r['level']=='city'],'county_home_names_discovered':len({(r['parentcity'],r['name']) for r in rs if r['kind']=='home' and r['level']=='county'}),'county_home_names_http_title_checked':len({(r['parentcity'],r['name']) for r in rs if r['kind']=='home' and r['level']=='county' and r.get('http_status')==200 and r.get('check_status')=='http_ok_title_present'}),'slots':dict(Counter(s['status'] for s in slots)),'limitations':['来源候选来自实际已抓官方页面的链接；不是推断gov.cn根URL。','HTTP200和标题读取不等于内容范围或政策覆盖验收。','代码权威未获，belongsCode为空；以name,parentcity精确连接。','部门来源与政府主站分离，仅保留已发现、不穷举。','未抓取政策正文；真实政策仍只有Guangzhou两份既有副本。','有网站/目录≠有政策研究/完整覆盖。']}
    m.dump(OUT/'summary.json',summary)
    with (OUT/'sources-rows.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]) if rows else []);w.writeheader();w.writerows(rows)
    print(json.dumps({k:v for k,v in summary.items() if k not in ['city_homes','limitations']},ensure_ascii=False))

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--stage',choices=['prepare','check','expand','emit'],required=True);p.add_argument('--concurrency',type=int,default=3);p.add_argument('--kinds',default='policy_catalog,govinfo,county_directory,township_directory');p.add_argument('--limit',type=int,default=0);p.add_argument('--level')
    a=p.parse_args()
    if not 1<=a.concurrency<=4:p.error('concurrency must be <=4')
    {'prepare':prepare,'check':check,'expand':expand,'emit':emit}[a.stage](a)
if __name__=='__main__':main()
