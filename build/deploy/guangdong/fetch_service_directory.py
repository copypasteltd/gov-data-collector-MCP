import concurrent.futures, datetime, hashlib, json, pathlib, time, urllib.request, urllib.parse
ROOT=pathlib.Path(__file__).resolve().parents[2]/'data'/'guangdong'/'raw-service-directory'
ROOT.mkdir(parents=True,exist_ok=True)
ENDPOINT='https://www.gdzwfw.gov.cn/portal/api/v2/node/gdbsNav/current'
def fetch(code):
 path=ROOT/(code+'.json')
 if path.exists(): return json.loads(path.read_text(encoding='utf-8'))
 for attempt in range(3):
  try:
   body=urllib.parse.urlencode({'regCode':code}).encode()
   req=urllib.request.Request(ENDPOINT,data=body,headers={'Content-Type':'application/x-www-form-urlencoded','Referer':'https://www.gdzwfw.gov.cn/portal/v2/public/','User-Agent':'PolicyTopologyResearch/1.0 (public official directory)'})
   with urllib.request.urlopen(req,timeout=35) as response:
    raw=response.read(4000000); data=json.loads(raw)
    if not isinstance(data.get('hall'),list):raise ValueError('Unexpected official hall structure')
    record={'requested_code':code,'source_url':ENDPOINT,'source_method':'POST','source_parameters':{'regCode':code},'fetched_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'http_status':response.status,'sha256':hashlib.sha256(raw).hexdigest(),'data':data}
    path.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
    return record
  except Exception as error:
   if attempt==2: return {'requested_code':code,'error':str(error)[:200]}
   time.sleep(1+attempt)
def children(record):return record.get('data',{}).get('hall',[])
root=fetch('440000'); cities=children(root)
records=[root]
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 records+=list(pool.map(fetch,[str(x['ORGAREACODE']) for x in cities]))
parents=[]
for record in records[1:]:
 for child in children(record):
  code=str(child.get('ORGAREACODE',''))
  if len(code)==6 and code.startswith('44'):parents.append(code)
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 records+=list(pool.map(fetch,sorted(set(parents))))
manifest={'dataset_kind':'official_service_directory_observed_not_legal_register','root_code':'440000','fetched_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source_page':'https://www.gdzwfw.gov.cn/portal/v2/public/','endpoint':ENDPOINT,'requests':len(records),'failed':[x for x in records if 'error' in x],'city_rows':len(cities),'child_rows':sum(len(children(x)) for x in records),'parent_requests':sorted(set(parents)),'files':[{'requested_code':x['requested_code'],'sha256':x.get('sha256'),'rows':len(children(x))} for x in records]}
(ROOT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({key:value for key,value in manifest.items() if key not in ['files','parent_requests']},ensure_ascii=True))
