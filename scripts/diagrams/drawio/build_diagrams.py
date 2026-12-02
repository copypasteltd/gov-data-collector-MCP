#!/usr/bin/env python3
"""Offline source-backed Diagram IR -> draw.io. All writes are diagram-scoped.
The local XML-subset SVG/PNG preview is NOT native draw.io output.
"""
from __future__ import annotations
import argparse,copy,hashlib,heapq,json,math,re,subprocess,sys
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[3]
OUT=ROOT/'docs/diagrams/drawio'; REVIEW=OUT/'review'
N={}; E=[]; TABLES={}
COLORS={'module':('#dae8fc','#6c8ebf'),'gateway':('#ffe6cc','#d79b00'),'security':('#e1d5e7','#9673a6'),'database':('#d5e8d4','#82b366'),'external':('#f5f5f5','#666666'),'artifact':('#fff2cc','#d6b656')}
def source(p):return (ROOT/p).read_text(encoding='utf-8')
def write_json(p,obj):p.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def provenance(p,l,end=None):return {'path':p,'line':l,'end_line':end or l}
def node(id,label,kind,p,l,end=None,**props):
    fill,stroke=COLORS[kind]
    N[id]={'id':id,'label':label,'kind':kind,'properties':{'evidence_authority':'source_read','trust_boundary':props.pop('boundary','business-process'),**props},'provenance':provenance(p,l,end),'width':310,'height':150,'style':f'rounded=1;whiteSpace=wrap;html=1;convertToSvg=1;fillColor={fill};strokeColor={stroke};fontColor=#172033;fontFamily=Microsoft YaHei;fontSize=15;spacing=12;strokeWidth=1.5;'}
def edge(a,b,label,p,l,end=None,kind='relation',protocol='in-process',**props):
    E.append({'id':f'{a}--{b}--{len(E)+1}','source':a,'target':b,'label':label,'kind':kind,'properties':{'protocol':protocol,'evidence_authority':'source_read',**props},'provenance':provenance(p,l,end),'style':'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;endArrow=classic;endFill=1;strokeColor=#4b5563;fontColor=#172033;fontFamily=Microsoft YaHei;fontSize=13;labelBackgroundColor=#ffffff;strokeWidth=1.5;'})
def split_sql(s):
    items=[];start=0;depth=0;quoted=False
    for i,c in enumerate(s):
        if c=="'":quoted=not quoted
        if not quoted:
            if c=='(':depth+=1
            elif c==')':depth-=1
            elif c==',' and depth==0:items.append(s[start:i].strip());start=i+1
    return items+[s[start:].strip()]
def extract_schema():
    paths=['build/src/storage/schema.ts','build/src/storage/geography-schema.ts','build/src/storage/geography-content.ts','build/src/storage/repository.ts']
    for p in paths:
        s=source(p)
        for m in re.finditer(r'CREATE TABLE(?: IF NOT EXISTS)?\s+(\w+)\s*\(',s):
            i=m.end();j=i;depth=1;quoted=False
            while depth:
                c=s[j]
                if c=="'":quoted=not quoted
                if not quoted:
                    if c=='(':depth+=1
                    elif c==')':depth-=1
                j+=1
            name=m[1];line=s[:m.start()].count('\n')+1;end=s[:j].count('\n')+1
            cols=[];constraints=[];refs=[]
            for item in split_sql(re.sub(r'--[^\n]*','',s[i:j-1])):
                if re.match(r'^(PRIMARY|UNIQUE|FOREIGN|CHECK)\b',item):
                    constraints.append(item)
                    f=re.search(r'FOREIGN KEY\s*\(([^)]+)\)\s+REFERENCES\s+(\w+)\s*\(([^)]+)\)',item)
                    if f:refs.append({'columns':f[1],'target':f[2],'target_columns':f[3],'cascade':'ON DELETE CASCADE' in item})
                    continue
                c=re.match(r'(\w+)\s+(TEXT|JSONB|TIMESTAMPTZ|BIGINT|SMALLINT|INTEGER|BOOLEAN|BOOL)\b(.*)',item,re.S)
                if not c:raise ValueError('Unsupported source SQL column')
                col,typ,tail=c.groups();cols.append({'name':col,'type':typ,'nullable':'NOT NULL' not in tail and 'PRIMARY KEY' not in tail,'primary_key':'PRIMARY KEY' in tail,'unique':'UNIQUE' in tail,'source_definition':item})
                f=re.search(r'REFERENCES\s+(\w+)\s*\(([^)]+)\)',tail)
                if f:refs.append({'columns':col,'target':f[1],'target_columns':f[2],'cascade':'ON DELETE CASCADE' in tail})
            for constraint in constraints:
                f=re.match(r'PRIMARY KEY\s*\(([^)]+)\)',constraint)
                if f:
                    for c in cols:
                        if c['name'] in [v.strip() for v in f[1].split(',')]:c['primary_key']=True;c['nullable']=False
            TABLES[name]={'path':p,'line':line,'end_line':end,'columns':cols,'constraints':constraints,'foreign_keys':refs}
            lines=[name]+[('PK ' if c['primary_key'] else '')+c['name']+' : '+c['type']+(' ?' if c['nullable'] else ' !')+(' UQ' if c['unique'] else '') for c in cols]
            lines += [re.sub(r'\s+',' ',c) for c in constraints if c.startswith(('PRIMARY KEY','UNIQUE'))]
            if name=='research':lines+=['9 status values; queued is a row state']
            if name=='geo_datasets':lines+=['partial UNIQUE active WHERE active']
            if name=='geo_system_content':lines+=['partial UNIQUE dataset_id WHERE active']
            node('table:'+name,'\n'.join(lines),'database',p,line,end,boundary='postgres',physical_table=True,internal=name=='schema_migrations',columns=cols,constraints=constraints,foreign_keys=refs)
            N['table:'+name]['width']=440 if name=='research' else 400
            N['table:'+name]['height']=math.ceil((44+(len(lines)-1)*21)/10)*10
            N['table:'+name]['style']=N['table:'+name]['style'].replace('rounded=1','rounded=0').replace('fontSize=15','fontSize=14')+'align=left;verticalAlign=top;'
    for name,t in TABLES.items():
        for f in t['foreign_keys']:
            cs=[x.strip() for x in f['columns'].split(',')];optional=any(c['nullable'] for c in t['columns'] if c['name'] in cs)
            label=('0..1' if optional else '1')+' : '+('0..1' if name=='publications' else '0..N')+' | '+f['columns']
            edge('table:'+f['target'],'table:'+name,label,t['path'],t['line'],t['end_line'],kind='foreign-key',protocol='PostgreSQL',columns=f['columns'],references=f['target_columns'],on_delete='CASCADE' if f['cascade'] else 'NO ACTION')

def define_model():
    nodes=[
      ('clients','Web / MCP clients\n公开浏览与持 Key 请求','external','build/src/http.ts',94,159,{'boundary':'client'}),
      ('http','HTTP server\n静态资源 · REST · /mcp','gateway','build/src/http.ts',76,162,{}),
      ('auth','API-key principal\nBearer 或 X-API-Key\nSHA-256 / timingSafeEqual','security','build/src/auth.ts',6,32,{}),
      ('mcp','Stateless MCP transport\n7 tools · 每 HTTP 请求实例','gateway','build/src/mcp.ts',12,25,{}),
      ('research-service','ResearchService\n持久受理 · 定时观察 · 单执行槽\n业务层不自建 Agent loop','module','build/src/domain/research-service.ts',49,68,{}),
      ('policy-service','PolicyService\n公开目录 / 私有结果\n显式发布与撤回','module','build/src/domain/policy-service.ts',19,59,{}),
      ('area-service','AreaService\nsummary / list / detail\n只读 HTTP 地区目录','module','build/src/domain/area-service.ts',5,16,{}),
      ('repository','Repository / pg Pool\n参数化 SQL · 事务\n运行锁专用连接','module','build/src/storage/repository.ts',299,335,{}),
      ('geography-repository','GeographyRepository\n快照 / 血缘 / 公开关联\n受限研究上下文','module','build/src/storage/geography.ts',254,260,{}),
      ('prompt','Research prompt\n目标 / 参数 / 系统线索\n结果字段与缺口约定','module','build/src/domain/prompt.ts',2,19,{}),
      ('adapter','DeepSeekHarnessAdapter\n原生 session / prompt / wait\n不自建检索或 LLM 循环','module','build/src/harness/adapter.ts',339,426,{}),
      ('postgres','PostgreSQL\n9 business + 1 internal table\n权威任务 / 结果 / 公开库','database','build/src/storage/schema.ts',10,88,{'boundary':'postgres','runtime':'PostgreSQL'}),
      ('workspace','Research workspace\ninput / context / result / report\n材料副本；PG 结果为权威','artifact','build/src/domain/research-service.ts',166,181,{'boundary':'filesystem'}),
      ('native','Owned Harness child\n--profile sdk · JSON-RPC stdio\n执行能力取决于独立配置','external','build/src/harness/adapter.ts',543,587,{'boundary':'owned-native-process','runtime':'native child'}),
      ('config','Configuration boundary\n独立 profile / 显式 provider+model\n不复制个人凭据','security','build/src/config.ts',105,145,{'runtime':'application configuration'}),
      ('patch','Project safety patch\ngoal / schedule disabled\noptional query index: never open','security','build/runtime/policy.patch.yml',1,17,{'boundary':'owned-native-process'}),
      ('native-history','Native Session history\nJSONL in independent profile\n不是业务 PostgreSQL表','artifact','build/runtime/README.md',8,11,{'boundary':'filesystem'}),
      ('configured-tools','Model / search / read tools\n配置可用性 ≠ 来源已核验\n外部调用由原生内核负责','external','build/runtime/README.md',49,53,{'boundary':'external-tools'}),
      ('dataset-input','AreaDataset input\nannual / reconciled snapshot\nobserved URLs + gaps','artifact','build/src/storage/geography.ts',19,40,{}),
      ('dataset-validator','validateDataset\nidentity / parent DAG / counts\nservice provenance / canonical hash','module','build/src/storage/geography.ts',101,201,{}),
      ('content-import','System-content import\ncontent_id + datahash immutable\nissues / changes scoped by ancestry','module','build/src/storage/geography-content.ts',64,82,{}),
      ('public-whitelist','Current real-public whitelist\norigin + positional public ID\nfull JSONB policy_snapshot equality','module','build/src/storage/geography.ts',204,219,{}),
      ('coverage','Coverage summaries\nregistry ≠ source ≠ policy\nnational/context ≠ local applicability','module','build/src/storage/geography.ts',275,313,{}),
      ('area-detail','Area detail projection\nsame-dataset breadcrumbs / sources\nno private research / owner fields','module','build/src/storage/geography.ts',349,376,{}),
      ('context','researchContext(region)\nunique path/name; ambiguity explicit\nmethods + ≤12 sources\nnot freshly verified policy facts','module','build/src/storage/geography.ts',380,406,{})]
    for id,label,kind,p,l,end,props in nodes:node(id,label,kind,p,l,end,**props)
    relationships=[
      ('clients','http','HTTP requests','build/src/http.ts',94,159,'relation','HTTP'),
      ('http','auth','request principal','build/src/http.ts',94,99,'relation','in-process'),
      ('http','mcp','/mcp','build/src/http.ts',94,99,'relation','in-process'),
      ('mcp','research-service','start / get / reply / cancel','build/src/mcp.ts',45,52,'relation','in-process'),
      ('mcp','policy-service','policy_search / policy_get','build/src/mcp.ts',39,43,'relation','in-process'),
      ('http','policy-service','catalog / publish / unpublish','build/src/http.ts',122,141,'relation','in-process'),
      ('http','area-service','/api/areas GET','build/src/http.ts',107,120,'relation','in-process'),
      ('area-service','geography-repository','summary / list / detail','build/src/domain/area-service.ts',6,16,'relation','in-process'),
      ('research-service','repository','idempotency / state / events','build/src/domain/research-service.ts',62,68,'write','in-process'),
      ('policy-service','repository','public copy / owner scoped read','build/src/domain/policy-service.ts',21,59,'read','in-process'),
      ('geography-repository','repository','snapshot / write transaction','build/src/storage/geography.ts',380,413,'read','in-process'),
      ('repository','postgres','SQL + advisory locks','build/src/storage/repository.ts',307,335,'data','PostgreSQL'),
      ('research-service','geography-repository','systemContext(region)','build/src/main.ts',20,21,'relation','in-process'),
      ('research-service','prompt','buildResearchPrompt','build/src/domain/research-service.ts',168,181,'relation','in-process'),
      ('research-service','adapter','create / submit / observe','build/src/domain/research-service.ts',175,206,'relation','in-process'),
      ('research-service','workspace','write input/context; read result','build/src/domain/research-service.ts',166,181,'write','local filesystem'),
      ('adapter','native','spawn + session JSON-RPC','build/src/harness/adapter.ts',554,587,'relation','JSON-RPC stdio'),
      ('config','adapter','explicit route + profile dirs','build/src/config.ts',105,145,'relation','configuration'),
      ('config','patch','append final --patch','build/src/config.ts',114,124,'relation','local file reference'),
      ('patch','native','native profile overlay','build/src/config.ts',124,124,'relation','CLI --patch'),
      ('native','native-history','native persistence','build/runtime/README.md',8,11,'write','JSONL filesystem'),
      ('native','workspace','working-directory/set','build/src/harness/adapter.ts',376,377,'relation','local filesystem'),
      ('native','configured-tools','configured native capabilities','build/runtime/README.md',49,53,'relation','runtime dependent'),
      ('dataset-input','dataset-validator','strict schema + canonical digest','build/src/storage/geography.ts',102,107,'relation','in-process'),
      ('dataset-validator','table:geo_datasets','immutable import / single active','build/src/storage/geography.ts',409,423,'write','PostgreSQL'),
      ('table:geo_datasets','table:geo_areas','same snapshot; ordered inserts','build/src/storage/geography.ts',423,426,'data','PostgreSQL'),
      ('table:geo_datasets','table:geo_sources','preserve observed URLs','build/src/storage/geography.ts',428,430,'data','PostgreSQL'),
      ('content-import','table:geo_system_content','validate dataset / activate','build/src/storage/geography-content.ts',69,81,'write','PostgreSQL'),
      ('table:publications','table:geo_policy_links','pin real-public policy JSONB','build/src/storage/geography.ts',432,439,'data','PostgreSQL'),
      ('table:geo_policy_links','public-whitelist','recheck full snapshot','build/src/storage/geography.ts',213,218,'read','PostgreSQL'),
      ('table:publications','public-whitelist','current real-public items','build/src/storage/geography.ts',205,211,'read','PostgreSQL'),
      ('table:geo_areas','coverage','administrative denominator only','build/src/storage/geography.ts',275,282,'read','PostgreSQL'),
      ('public-whitelist','coverage','distinct; explicit + subnational','build/src/storage/geography.ts',280,302,'read','in-process'),
      ('table:geo_sources','area-detail','registered / checked separately','build/src/storage/geography.ts',362,369,'read','PostgreSQL'),
      ('table:geo_areas','area-detail','same-dataset ancestry','build/src/storage/geography.ts',354,360,'read','PostgreSQL'),
      ('public-whitelist','area-detail','only selected-area valid links','build/src/storage/geography.ts',363,376,'read','in-process'),
      ('table:geo_system_content','context','scoped issues / changes','build/src/storage/geography.ts',385,405,'read','PostgreSQL'),
      ('table:geo_areas','context','unique match or ambiguity','build/src/storage/geography.ts',387,405,'read','PostgreSQL'),
      ('context','prompt','methods + leads; reverify','build/src/domain/prompt.ts',16,18,'data','in-process')]
    for a,b,label,p,l,end,kind,protocol in relationships:edge(a,b,label,p,l,end,kind,protocol)
    extract_schema()

def define_views():
    return [
     {'id':'components','name':'01 System components / 系统组件','nodes':['clients','http','auth','mcp','research-service','policy-service','area-service','repository','geography-repository','prompt','adapter','postgres','workspace'],'layers':[['clients'],['http'],['auth','mcp','area-service'],['research-service','policy-service','geography-repository'],['prompt','adapter','repository','workspace'],['postgres']],'note':'SOURCE MODEL / 源码模型（不是部署实测） | REST + MCP share domain services. No invented broker, Agent loop or extra cache.','exclude_kinds':['foreign-key']},
     {'id':'execution','name':'02 Execution boundaries / 执行边界','nodes':['clients','http','mcp','research-service','repository','postgres','adapter','native','workspace','native-history','config','patch','configured-tools'],'layers':[['clients','config'],['http','mcp','patch'],['research-service','repository'],['adapter','postgres'],['native'],['workspace','native-history','configured-tools']],'note':'DECLARED BOUNDARIES | One runtime advisory lock. queued is a PG row state, not a broker. cancel_pending is not hard cancellation. No TLS termination asserted.','exclude_kinds':['foreign-key']},
     {'id':'erd','name':'03 PostgreSQL physical ERD / 全部物理表','nodes':['table:'+x for x in TABLES],'note':'10 PHYSICAL TABLES = 9 business + schema_migrations internal. All physical columns. ! NOT NULL / ? nullable / UQ unique. Documents/evidence remain JSONB.','include_kinds':['foreign-key']},
     {'id':'geography','name':'04 Geography lineage / 地区治理血缘','nodes':['dataset-input','dataset-validator','table:geo_datasets','table:geo_areas','table:geo_sources','content-import','table:geo_system_content','table:publications','table:geo_policy_links','public-whitelist','coverage','area-detail','context','prompt'],'layers':[['dataset-input','content-import','table:publications'],['dataset-validator','table:geo_system_content','table:geo_policy_links'],['table:geo_datasets','public-whitelist'],['table:geo_areas','table:geo_sources'],['coverage','area-detail','context'],['prompt']],'note':'NO DOWNWARD PROPAGATION / national + research_context 不自动下传县镇。 Local count requires explicit_applicability + subnational. Sources ≠ policy coverage.','exclude_kinds':['foreign-key']}
    ]
