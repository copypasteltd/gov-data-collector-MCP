#!/usr/bin/env python3
"""Fetch one search-discovered public HTTP official spelling source.
Does not disable TLS validation: original search result itself uses HTTP.
"""
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError,URLError
from datetime import datetime,timezone
import hashlib,json,sys
sys.stdout.reconfigure(encoding="utf-8")
root=Path(__file__).resolve().parents[2]/"data"/"guangdong"/"raw-official"
url="http://www.puning.gov.cn/jypnhxxzf/gkmlpt/index"
try:
    response=urlopen(Request(url,headers={"User-Agent":"Guangdong-public-data-registry/1.0","Accept-Encoding":"identity"}),timeout=25)
except HTTPError as error:
    response=error
except URLError as error:
    print(json.dumps({"url":url,"error":str(error)},ensure_ascii=False))
    raise SystemExit(1)
with response:
    body=response.read(2*1024*1024+1)
    assert len(body)<=2*1024*1024
    meta={"url":url,"final_url":response.geturl(),"http_status":response.code,"headers":dict(response.headers),"fetched_at":datetime.now(timezone.utc).isoformat(),"bytes":len(body),"sha256":hashlib.sha256(body).hexdigest(),"body_path":"puning-houxi-http-official-directory.html","source_tier":"primary_official" if response.code==200 else "official_endpoint_failed_response_not_data","coverage":"One plain-HTTP official directory spelling source only; no legal date/currentness assertion" if response.code==200 else "UNAVAILABLE error response only; no township spelling evidence","max_attempts":1}
(root/meta["body_path"]).write_bytes(body)
(root/"puning-houxi-http-official-directory.meta.json").write_text(json.dumps(meta,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps(meta,ensure_ascii=False))
