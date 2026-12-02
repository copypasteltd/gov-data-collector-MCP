#!/usr/bin/env python3
"""Bounded supplement and URL probe log. Probes are not asserted sources."""
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError,URLError
from datetime import datetime,timezone
import hashlib,json,runpy,sys
sys.stdout.reconfigure(encoding="utf-8")
mod=runpy.run_path(str(Path(__file__).with_name("discover-official.py")))
root,fetch=mod["ROOT"],mod["fetch"]
records=[]
for url,slug,coverage in [
 ("https://www.boluo.gov.cn/zfxxgkml/hzsblxrmzf/gzwj/gsgg/content/post_5459072.html","boluo-2025-changning-merger","2025-02-11 final county government announcement: withdraw Changning/Futian, merge into new Changning"),
 ("https://www.heyuan.gov.cn/zjhy/hygk/ygqhyrk/content/post_693304.html","heyuan-2026-division-overview","2026-03-07 official overview: 5 counties+1 district; 94 towns+1 ethnic township+6 streets; not a full 2026 list"),
 ("https://www.puning.gov.cn/jypnhxxzf/gkmlpt/index","puning-houxi-official-directory","Independent official township-government directory spells Houxi as 后溪乡, unlike MCA2024 literal 鲘溪"),
 ("https://www.luoding.gov.cn/ldsrmzf/sy/ldxw/gzdt/content/post_1999554.html","luoding-liangtang-official-spelling","Independent official local-government article confirms rare 䓣塘镇 spelling")
]:
    try:
        meta=fetch(url,slug,coverage)
        records.append(meta)
        print(json.dumps({"url":url,"status":meta["http_status"],"bytes":meta["bytes"]},ensure_ascii=False))
    except Exception as e:
        records.append({"url":url,"error":str(e),"coverage":"unavailable"})
probes=[]
for slug in ("gzs","hzs","sws","zqs","jys"):
    url="https://smzt.gd.gov.cn/qhgk/gsqh/2025nd/"+slug+"/index.html"
    base="probe-smzt-2025-"+slug
    body_path=root/(base+".html")
    meta_path=root/(base+".meta.json")
    if body_path.exists() and meta_path.exists():
        probes.append(json.loads(meta_path.read_text(encoding="utf-8")))
        continue
    try:
        response=urlopen(Request(url,headers={"User-Agent":"Guangdong-public-data-registry/1.0","Accept-Encoding":"identity"}),timeout=25)
    except HTTPError as error:
        response=error
    except URLError as error:
        probes.append({"url":url,"fetched_at":datetime.now(timezone.utc).isoformat(),"error":str(error),"coverage":"unavailable","max_attempts":1})
        continue
    with response:
        body=response.read(1024*1024+1)
        assert len(body)<=1024*1024
        meta={"url":url,"final_url":response.geturl(),"http_status":response.code,"headers":dict(response.headers),"fetched_at":datetime.now(timezone.utc).isoformat(),"bytes":len(body),"sha256":hashlib.sha256(body).hexdigest(),"body_path":body_path.name,"coverage":"probe_only; guessed annual child route, not evidence of absent publication everywhere","max_attempts":1}
    body_path.write_bytes(body)
    meta_path.write_text(json.dumps(meta,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    probes.append(meta)
    print(json.dumps({"probe":url,"status":meta["http_status"],"bytes":len(body)},ensure_ascii=False))
(root/"supplemental-acquisition-manifest.json").write_text(json.dumps({"max_concurrent_official_requests":1,"records":records,"probes":probes},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
