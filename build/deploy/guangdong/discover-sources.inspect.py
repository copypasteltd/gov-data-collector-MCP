import importlib.util, json
from pathlib import Path
s=importlib.util.spec_from_file_location('collector',Path(__file__).with_name('discover-sources.py')); m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
rs=json.loads((m.OUT/'sources-city-candidates.json').read_text(encoding='utf-8'))
print(json.dumps({'homes':[{k:r.get(k) for k in ['name','sourceURL','check_status','http_status','title']} for r in rs if r['kind']=='home'],'kinds':{kind:sum(r['kind']==kind for r in rs) for kind in sorted({r['kind'] for r in rs})}},ensure_ascii=False))
for name in ['广州市','深圳市','中山市']:
    j=json.loads((m.OUT/'city-link-inventory'/(name+'.json')).read_text(encoding='utf-8'))
    print(json.dumps({'name':name,'links':[l for l in j['links'] if len(l['label'])<28 and ('政策' in l['label'] or '政务公开' in l['label'] or '信息公开' in l['label'] or __import__('re').match(r'^.{1,7}(镇|街道|区|县)(人民政府|政府|政府网|人民政府网)?$',l['label']))],'scripts':j['scripts']},ensure_ascii=False))
