#!/usr/bin/env python3
"""Offline integrity and topology acceptance checks; no network or model calls."""
from pathlib import Path
from collections import Counter
from datetime import datetime,timezone
import ast,hashlib,json,sys
sys.stdout.reconfigure(encoding="utf-8")
ROOT=Path(__file__).resolve().parents[2]/"data"/"guangdong"/"raw-official"
load=lambda name:json.loads((ROOT/name).read_text(encoding="utf-8"))
data=load("official-2024-topology.json")
summary=load("official-2025-summary.json")
checks=[]
def check(name,condition):
    checks.append({"name":name,"passed":bool(condition)})

check("2024 state clearly historical",data["asOfDate"]=="2024-12-31" and data["currentLegalStatusGuaranteed"] is False)
check("2025 summary clearly historical",summary["source"]["asOfDate"]=="2025-12-31" and summary["currentLegalStatusGuaranteed"] is False)
check("all row subtype counts agree",data["coverage"]["issues"]==[])
check("2024 precise statewide subtype totals",Counter(t["kind"] for t in data["townships"])==Counter({"town":1112,"township":4,"ethnic_township":7,"street":490}))
check("2024 county type totals",Counter(c["kind"] for c in data["counties"])==Counter({"district":65,"county_level_city":20,"county":34,"autonomous_county":3}))
check("2024 counts 1/21/122/1613",Counter(n["level"] for n in data["nodes"])==Counter({"province":1,"city":21,"county":122,"township":1613}))
check("2024 internal IDs unique",len({n["id"] for n in data["nodes"]})==len(data["nodes"]))
check("administrative codes not fabricated",all(n["administrativeCode"] is None for n in data["nodes"]))
ids={n["id"] for n in data["nodes"]}
check("all parents exist",all(n["parentId"] in ids for n in data["nodes"] if n["parentId"] is not None))
check("Dongguan direct parent city and count32",sum(t["cityName"]=="东莞市" and t["parentLevel"]=="city" for t in data["townships"])==32 and not any(c["cityName"]=="东莞市" for c in data["counties"]))
check("Zhongshan direct parent city and count23",sum(t["cityName"]=="中山市" and t["parentLevel"]=="city" for t in data["townships"])==23 and not any(c["cityName"]=="中山市" for c in data["counties"]))
for city in summary["cities"]:
    actual={c["name"] for c in data["counties"] if c["cityName"]==city["name"]}
    check("2024 HTML/image county roster matches 2025 image: "+city["name"],actual==set(city["countyNames"]))
check("2025 city totals sum1609",sum(c["townshipCounts"]["total"] for c in summary["cities"])==1609)
check("2025 subtype sum1110/4/7/488",all(sum(c["townshipCounts"][k] for c in summary["cities"])==n for k,n in {"town":1110,"township":4,"ethnicTownship":7,"street":488}.items()))
metas=[]
for path in ROOT.glob("*.meta.json"):
    meta=json.loads(path.read_text(encoding="utf-8"))
    body=ROOT/meta["body_path"]
    valid=body.is_file() and hashlib.sha256(body.read_bytes()).hexdigest()==meta["sha256"]
    check("raw-byte digest: "+body.name,valid)
    check("raw provenance fields: "+body.name,all(meta.get(f) is not None for f in ("url","http_status","fetched_at","coverage","sha256")))
    metas.append(meta)
for script in Path(__file__).parent.glob("discover-official.*.py"):
    ast.parse(script.read_text(encoding="utf-8"))
    check("script syntax: "+script.name,True)
ast.parse(Path(__file__).with_name("discover-official.py").read_text(encoding="utf-8"))
check("main downloader syntax",True)
report={"tested_at":datetime.now(timezone.utc).isoformat(),"all_passed":all(c["passed"] for c in checks),"checks_total":len(checks),"checks_passed":sum(c["passed"] for c in checks),"raw_body_records":len(metas),"raw_body_bytes":sum(m["bytes"] for m in metas),"http_status_counts":dict(Counter(str(m["http_status"]) for m in metas)),"checks":checks,"limitations":["Count/topology and digest checks cannot prove every spelling visually transcribed from PNG is error-free.","Passing a 2024 baseline test is not evidence of legal-current 2026 completeness."]}
(ROOT/"official-acceptance-report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps({k:v for k,v in report.items() if k!="checks"},ensure_ascii=False,indent=2))
if not report["all_passed"]:
    print(json.dumps([c for c in checks if not c["passed"]],ensure_ascii=False,indent=2))
    raise SystemExit(1)
