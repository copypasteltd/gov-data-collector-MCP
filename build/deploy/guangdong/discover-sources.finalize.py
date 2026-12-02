#!/usr/bin/env python3
"""Offline final validation, scope normalization, and historical township source slots."""
import importlib.util, json, csv, hashlib, re
from pathlib import Path
from collections import Counter
s=importlib.util.spec_from_file_location('top',Path(__file__).with_name('discover-sources.topology.py'));top=importlib.util.module_from_spec(s);s.loader.exec_module(top)
m=top.m;OUT=m.OUT
load=top.load
AUTH=load(top.AUTH)
TOWNS=load(m.ROOT/'build/data/guangdong/raw-official/official-2024-topology.json')

def offline():
    rs=top.records();sanitized=[]
    city_hosts={r['parentcity']:(m.urllib.parse.urlparse(r['sourceURL']).hostname or '').lower().removeprefix('www.') for r in rs if r['kind']=='home' and r['level']=='city'}
    county_hosts={}
    for r in rs:
        if r['kind']=='home' and r['level']=='county':
            host=(m.urllib.parse.urlparse(r['sourceURL']).hostname or '').lower().removeprefix('www.')
            if host!=city_hosts[r['parentcity']]:county_hosts.setdefault((r['parentcity'],host),set()).add(r['name'])
    for r in rs:
        if r['kind'] not in ['home','township_home','department_home','navigation_reference']:
            host=(m.urllib.parse.urlparse(r['sourceURL']).hostname or '').lower().removeprefix('www.')
            owners=county_hosts.get((r['parentcity'],host),set())
            if r['level']=='city' and len(owners)==1:
                r['level']='county';r['name']=next(iter(owners));r['parent_name']=r['parentcity'];r['ownership_note']='Matched exact host of county official-link home candidate; not independent authority for administrative code'
            elif r['level']=='city' and host!=city_hosts[r['parentcity']] and not host.endswith('.'+city_hosts[r['parentcity']]):
                r['scope']='external_official_reference';r['slot_eligible']=False

        p=top.raw_parse(r)
        if p and p.title:r['title']=m.norm(p.title)
        label=r.get('label','')
        # Retain unsuitable link discoveries as explicit non-catalog reference navigation, not source-slot proof.
        if r['kind']=='county_directory' and re.search(r'动态|新闻|要闻',label):r['kind']='navigation_reference';r['slot_eligible']=False
        if r['kind']=='township_directory' and (re.search(r'动态|解读|园区及其部门',label) or re.fullmatch(r'.{1,8}(镇|乡|街道)',label)):
            r['kind']='navigation_reference';r['slot_eligible']=False
        if r['kind']=='department_home':
            if not re.search(r'财政|税务|工业和信息|工信|人力资源|人社|商务|发展和改革|发改|科技|科学技术',label):continue
            r['scope']='departmental';r['department_belongs_check']='not_assessed_reference_link_only';r['slot_eligible']=False
        if r['kind']=='home' and r['level']=='county':
            r['parent_name']=r['parentcity'];r['parent_county']=None
        elif r['level']=='city':r['parent_name']='广东省';r['parent_county']=None
        if r['level']=='township':
            exact=[t for t in TOWNS['townships'] if t['cityName']==r['parentcity'] and t['name']==r['name'] and (not r.get('parent_county') or t['parentName']==r['parent_county'])]
            if len(exact)==1:
                t=exact[0];r['parent_name']=t['parentName'];r['parent_county']=None if t['parentLevel']=='city' else t['parentName'];r['name_authority_check']='2024_annual_name_and_parent_match';r['historical_node_id']=t['id'];r['name_authority_as_of']='2024-12-31'
            else:r['name_authority_check']='unmatched_or_ambiguous_official_link_candidate';r['parent_name']=r.get('parent_name');r['parent_county']=r.get('parent_county');r['slot_eligible']=False
        r['belongsCode']=None
        r['source_id']=m.urlkey('|'.join((r['parentcity'],r['level'],r['name'],r.get('parent_county') or '',r['kind'],r['sourceURL'])))
        r['policy_research_status']='not_researched'
        r['policy_coverage_verified']=False
        if r.get('check_status')=='http_ok_title_present' and r['kind']=='home':m.attach_check(r,{**r,'title':r['title']})
        sanitized.append(r)
    unique={ (r['parentcity'],r['level'],r['name'],r.get('parent_county'),r['kind'],r['sourceURL']):r for r in sanitized }
    m.dump(OUT/'sources-all.json',list(unique.values()))
    top.emit(None)
    rs=top.records()
    # Add explicit parent and provenance fields to the minimal integration rows.
    rows=load(OUT/'sources-rows.json')
    idx={r['source_id']:r for r in rs}
    for r in rows:
        full=idx[r['source_id']]
        r.update({k:full.get(k) for k in ('parent_name','parent_county','parent_name','name_authority_check','historical_node_id','name_authority_as_of','department_belongs_check','slot_eligible','resolvedURL','decoded_path','sha256','transport_attempts')})
        r['provenanceURL']=r['discovered_from'];r['sourceURL']=r['url'];r['fetched_at']=r['checked_at'];r['policy_research_status']='not_researched';r['policy_coverage_verified']=False
    m.dump(OUT/'sources-rows.json',rows)
    with (OUT/'sources-rows.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    slots=[]
    for t in TOWNS['townships']:
        city=t['cityName'];parent=t['parentName'];direct=t['parentLevel']=='city'
        exact=[r for r in rs if r['level']=='township' and r['name']==t['name'] and r['parentcity']==city and r.get('parent_name')==parent and r['kind']=='township_home']
        directories=[r for r in rs if r['parentcity']==city and r['name']==parent and r['level']==('city' if direct else 'county') and r['kind']=='township_directory']
        checked_dirs=[r for r in directories if r.get('check_status')=='http_ok_title_present' and r.get('http_status')==200]
        slots.append({'name':t['name'],'city':city,'parent_name':parent,'parent_county':None if direct else parent,'parent_level':t['parentLevel'],'historical_node_id':t['id'],'administrativeCode':None,'administrative_as_of':'2024-12-31','administrative_sourceURL':t['sourceUrl'],'source_inventory_checked_at':m.now(),'kind':'township_directory','status':'shared_directory_pending_localization' if checked_dirs else ('shared_directory_candidate_unchecked_or_failed' if directories else 'not_discovered'),'shared_source':bool(directories),'source_ids':[r['source_id'] for r in directories],'sourceURLs':[r['sourceURL'] for r in directories],'parent_directory_checks':[{'source_id':r['source_id'],'http_status':r.get('http_status'),'title':r.get('title'),'check_status':r.get('check_status'),'fetched_at':r.get('fetched_at')} for r in directories],'township_link_candidate_ids':[r['source_id'] for r in exact],'independent_township_source_verified':False,'policy_research_status':'not_researched','policy_coverage_verified':False,'note':'父级共享目录已检查不等于本镇独立网页已检查；历史2024行政名称对接，不冒认2025/2026行政现状。'})
    m.dump(OUT/'township-source-slots-2024.json',slots)
    summary=load(OUT/'summary.json')
    summary['township_slots_2024']={'count':len(slots),'statuses':dict(Counter(r['status'] for r in slots)),'independent_verified':0,'administrative_as_of':'2024-12-31'}
    summary['department_reference_count']=sum(r['scope']=='departmental' for r in rs)
    summary['discovered_township_link_candidates']=sum(r['kind']=='township_home' for r in rs)
    summary['city_sources']=[{'city':c['name'],'kinds':dict(Counter(r['kind'] for r in rs if r['parentcity']==c['name'] and r['level']=='city')),'policy_catalog_checked':sum(r['kind']=='policy_catalog' and r.get('check_status')=='http_ok_title_present' and r.get('http_status')==200 for r in rs if r['parentcity']==c['name'] and r['level']=='city'),'govinfo_checked':sum(r['kind']=='govinfo' and r.get('check_status')=='http_ok_title_present' and r.get('http_status')==200 for r in rs if r['parentcity']==c['name'] and r['level']=='city'),'county_homes_discovered':len({r['name'] for r in rs if r['parentcity']==c['name'] and r['level']=='county' and r['kind']=='home'}),'county_expected':len(c['countyNames'])} for c in AUTH['cities']]
    m.dump(OUT/'summary.json',summary)
    # Machine-verifiable provenance/raw-body audit. No network, no inferred reachability.
    errors=[]
    seen=set()
    for r in rs:
        if r['source_id'] in seen:errors.append('duplicate_id:'+r['source_id'])
        seen.add(r['source_id'])
        if not r.get('sourceURL') or not r.get('provenanceURL'):errors.append('missing_url:'+r['source_id'])
        if not m.official_host(r['sourceURL']):errors.append('not_gov_url:'+r['source_id'])
        if r.get('check_status')=='unchecked' and (r.get('fetched_at') or r.get('http_status')):errors.append('unchecked_has_http:'+r['source_id'])
        if r.get('raw_path'):
            raw=OUT/r['raw_path']
            if not raw.exists():errors.append('missing_raw:'+r['source_id'])
            elif hashlib.sha256(raw.read_bytes()).hexdigest()!=r.get('sha256'):errors.append('raw_digest_mismatch:'+r['source_id'])
        if r['level']=='county' and r['name'] not in next(c['countyNames'] for c in AUTH['cities'] if c['name']==r['parentcity']):errors.append('not_legal_county:'+r['source_id'])
    for t in slots:
        if t['independent_township_source_verified']:errors.append('false_town_verified')
    audit={'generated_at':m.now(),'rows':len(rs),'unique_ids':len(seen),'city_homes':sum(r['level']=='city' and r['kind']=='home' for r in rs),'source_slots':len(load(OUT/'source-slots.json')),'township_slots_2024':len(slots),'raw_files_checked':sum(bool(r.get('raw_path')) for r in rs),'errors':errors,'passed':not errors,'network_requests_made_by_validation':0}
    m.dump(OUT/'validation.json',audit);print(json.dumps(audit,ensure_ascii=False))
    if errors:raise SystemExit(1)
if __name__=='__main__':offline()
