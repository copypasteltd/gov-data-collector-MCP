#!/usr/bin/env python3
"""Offline name/topology parser for archived MCA annual tables. No web requests.
Identifiers are internal name-path IDs, never invented administrative codes.
"""
from pathlib import Path
from collections import Counter
from datetime import datetime, timezone
import hashlib, json, re, sys
sys.stdout.reconfigure(encoding="utf-8")
ROOT=Path(__file__).resolve().parents[2] / "data" / "guangdong" / "raw-official"

def load(name):
    return json.loads((ROOT/name).read_text(encoding="utf-8"))

def save(name,value):
    (ROOT/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

def node_id(level, city=None, parent=None, name=None):
    return "gd:mca:2024:"+level+":"+"/".join(x for x in (city,parent,name) if x)

def clean(value):
    return re.sub(r"[\s※*]", "", value)

def counts(text):
    result=Counter()
    for n,label in re.findall(r"(\d+)个?(民族乡|街道|镇|乡)",clean(text)):
        result[{"民族乡":"ethnic_township","街道":"street","镇":"town","乡":"township"}[label]]+=int(n)
    return result

def parse():
    summary=load("official-2025-summary.json")
    city_by_name={c["name"]:c for c in summary["cities"]}
    nodes=[{"id":"gd:mca:2024:province:广东省","name":"广东省","level":"province","parentId":None,"kind":"province","administrativeCode":None,"asOfDate":"2024-12-31"}]
    counties=[]
    townships=[]
    issues=[]
    city_counts=[]
    acquisition=load("acquisition-manifest.json")
    for entry in acquisition["city_links"]:
        city,slug=entry["name"],entry["slug"]
        city_id=node_id("city",name=city)
        source=load("smzt-2024-"+slug+".meta.json")
        nodes.append({"id":city_id,"name":city,"level":"city","kind":"prefecture_city","parentId":nodes[0]["id"],"administrativeCode":None,"asOfDate":"2024-12-31","sourceUrl":source["url"],"sourceBodySha256":source["sha256"]})
        data=load("smzt-2024-"+slug+".rows.json")
        method="HTML table parse"
        if not data["rows"]:
            visual=ROOT/("smzt-2024-"+slug+".visual-rows.json")
            if not visual.exists():
                issues.append({"city":city,"kind":"missing_visual_transcription"})
                continue
            data=load(visual.name)
            image=load("smzt-2024-"+slug+"-table.meta.json")
            source={**image,"page_url":source["url"]}
            method="read_image visual transcription + deterministic parser"
        for row_index,row in enumerate(data["rows"]):
            if len(row)!=3 or not re.search(r"(?:街道|民族乡|镇|乡)[：:]",row[1]):
                continue
            parent_name=clean(row[0])
            parent_level="city" if parent_name==city else "county"
            if parent_level=="county" and parent_name not in city_by_name[city]["countyNames"]:
                issues.append({"city":city,"kind":"unknown_county_name","name":parent_name,"row":row_index})
                continue
            parent_id=city_id if parent_level=="city" else node_id("county",city=city,name=parent_name)
            if parent_level=="county":
                county_kind="autonomous_county" if parent_name.endswith("自治县") else "county" if parent_name.endswith("县") else "county_level_city" if parent_name.endswith("市") else "district"
                counties.append({"id":parent_id,"name":parent_name,"level":"county","kind":county_kind,"parentId":city_id,"parentName":city,"parentLevel":"city","cityName":city,"administrativeCode":None,"asOfDate":"2024-12-31","sourceUrl":source.get("page_url",source["url"]),"sourceBodyUrl":source["url"],"sourceBodySha256":source["sha256"],"sourceRowIndex":row_index,"transcriptionMethod":method})
            # The literal official HTML separates these two town names by a blank, not a dunhao.
            # Keep the raw row immutable; make this bounded, evidenced tokenizer repair explicit.
            text=clean(row[1].replace("渔涝 杏花", "渔涝、杏花"))
            labels=list(re.finditer(r"(街道|民族乡|镇|乡)[：:]",text))
            row_actual=Counter()
            expected=counts(row[2])
            for i,label in enumerate(labels):
                chunk=text[label.end():labels[i+1].start() if i+1<len(labels) else len(text)]
                raw_names=[clean(n).strip("。、，,;；") for n in re.split(r"[、，,;；]",chunk)]
                raw_names=[n for n in raw_names if n]
                kind={"街道":"street","镇":"town","乡":"township","民族乡":"ethnic_township"}[label.group(1)]
                if kind=="township" and expected["ethnic_township"] and not expected["township"]:
                    kind="ethnic_township"
                for raw_name in raw_names:
                    suffix={"street":"街道","town":"镇","township":"乡","ethnic_township":"乡"}[kind]
                    name=raw_name if kind in ("ethnic_township","township") and raw_name.endswith("乡") else raw_name+suffix
                    townships.append({"id":node_id("township",city=city,parent=parent_name,name=name),"name":name,"rawName":raw_name,"level":"township","kind":kind,"parentId":parent_id,"parentName":parent_name,"parentLevel":parent_level,"cityName":city,"administrativeCode":None,"asOfDate":"2024-12-31","sourceUrl":source.get("page_url",source["url"]),"sourceBodyUrl":source["url"],"sourceBodySha256":source["sha256"],"sourceRowIndex":row_index,"sourceCategory":label.group(1),"transcriptionMethod":method})
                    row_actual[kind]+=1
            if row_actual!=expected:
                issues.append({"city":city,"county":parent_name,"kind":"row_subtype_count_mismatch","actual":dict(row_actual),"expected":dict(expected),"row":row_index,"sourceRow":row})
        actual=Counter(t["kind"] for t in townships if t["cityName"]==city)
        city_counts.append({"cityName":city,"countyCount":sum(1 for c in counties if c["cityName"]==city),"townshipCounts":dict(actual),"total":sum(actual.values())})
    duplicate_ids=[i for i,n in Counter(t["id"] for t in townships).items() if n>1]
    if duplicate_ids:
        issues.append({"kind":"duplicate_township_ids","ids":duplicate_ids})
    count=Counter(t["kind"] for t in townships)
    full=len(counties)==122 and len(townships)==1613 and count==Counter({"town":1112,"township":4,"ethnic_township":7,"street":490}) and not issues
    result={"schemaVersion":1,"datasetKind":"official_legal_annual_snapshot","asOfDate":"2024-12-31","currentLegalStatusGuaranteed":False,"generated_at":datetime.now(timezone.utc).isoformat(),"coverage":{"province":1,"city":21,"county":len(counties),"township":len(townships),"townshipTypes":dict(count),"completeFor2024AnnualSnapshot":full,"issues":issues,"cityCounts":city_counts},"nodes":nodes+counties+townships,"counties":counties,"townships":townships,"limitations":["Names and parent hierarchy from Guangdong Civil Affairs 2024 annual legal snapshot only; does NOT assert legal-current status.","administrativeCode=null because source tables have no codes. IDs are explicitly internal name-path identifiers.","Functional zones and statistical similar-township units are NOT legal county/township nodes in this snapshot.","17 HTML tables + 4 original image tables. Image-derived names retain their transcriptionMethod and digest.","Abbreviated source names are suffixed according to explicit table category, retaining rawName. Ethnic-township category in Lianzhou is taken from explicit row subtotal (2 ethnic townships), although label says xiang."]}
    save("official-2024-topology.json",result)
    save("official-2024-parse-validation.json",result["coverage"])
    print(json.dumps(result["coverage"],ensure_ascii=False,indent=2))
    return result

if __name__=="__main__":
    parse()
