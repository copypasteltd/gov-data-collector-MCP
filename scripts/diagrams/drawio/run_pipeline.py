#!/usr/bin/env python3
"""Rebuild docs/diagrams/drawio offline; no Git or application runtime writes."""
import argparse,copy,hashlib,json,os,re,subprocess,sys
sys.dont_write_bytecode=True
from pathlib import Path
import xml.etree.ElementTree as ET
import build_diagrams as b
import render_diagrams as r
BASE_COMMIT='7ba6e551f82b2682fd5b1c1fee98d24275487ae8'
def safe(text,skill):
    for p in [str(b.ROOT),str(skill),str(Path.home()),str(Path(sys.executable).parent)]:
        for variant in [p,p.replace('\\','/'),json.dumps(p)[1:-1],json.dumps(p,ensure_ascii=False)[1:-1]]:text=text.replace(variant,'<local-path>')
    return text

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--skill-dir',type=Path,required=True);a=ap.parse_args();skill=a.skill_dir.resolve();b.OUT.mkdir(parents=True,exist_ok=True);b.REVIEW.mkdir(parents=True,exist_ok=True)
    b.define_model();views=b.define_views();ir={'schema':'drawio-skill/diagram-ir/v1','metadata':{'title':'Policy Harness source architecture','source_commit':BASE_COMMIT,'repository':'https://github.com/copypasteltd/gov-data-collector-MCP','authority':'static source read, not deployed-state attestation','preview':'local XML-subset; not native draw.io export'},'nodes':list(b.N.values()),'edges':b.E,'views':[{k:v for k,v in x.items() if k not in ['layers','note','include_kinds','exclude_kinds']} for x in views]}
    b.write_json(b.OUT/'policy-architecture.ir.json',ir);b.write_json(b.OUT/'physical-schema.json',b.TABLES)
    # Read exact bundled schema and verify the structural fields used by this model.
    schema=json.loads((skill/'data/diagram-ir.schema.json').read_text(encoding='utf-8'))
    assert set(schema['required'])<=set(ir)
    for collection in ['nodes','edges']:
        required=schema['properties'][collection]['items']['required']
        assert all(set(required)<=set(item) for item in ir[collection])
    records=[]
    def run(name,args,expected=0):
        env={**os.environ,'PYTHONIOENCODING':'utf-8','PYTHONUTF8':'1','PYTHONDONTWRITEBYTECODE':'1'}
        p=subprocess.run([sys.executable,str(skill/'scripts'/name),*map(str,args)],capture_output=True,text=True,encoding='utf-8',env=env)
        captured=p.stdout
        if args==['doctor'] and p.returncode==0:
            info=json.loads(captured)
            for value in info.values():
                if isinstance(value,dict) and 'path' in value:value['path']=None if value['path'] is None else '<tool-path-redacted>'
            captured=json.dumps(info,ensure_ascii=False,indent=2)
        records.append({'tool':name,'arguments':[safe(str(x),skill) for x in args],'exit_code':p.returncode,'stdout':safe(captured,skill),'stderr':safe(p.stderr,skill)})
        b.write_json(b.REVIEW/'pipeline.json',records)
        if p.returncode!=expected:raise RuntimeError(name+' failed; see pipeline.json')
        return p
    doctor=json.loads(run('diagramctl.py',['doctor']).stdout)
    b.write_json(b.REVIEW/'toolchain.json',{'drawio_cli_status':doctor['drawio']['status'],'exact_drawio_cli':doctor['drawio']['path'],'graphviz_status':doctor['graphviz']['status'],'native_export_available':doctor['capabilities']['native_export'],'browser_used':False,'no_install_performed':True,'schema_required_fields_validated':True,'schema_digest':hashlib.sha256((skill/'data/diagram-ir.schema.json').read_bytes()).hexdigest()})
    ids=set(views[0]['nodes']);component=copy.deepcopy(ir);component['nodes']=[n for n in component['nodes'] if n['id'] in ids];component['edges']=[e for e in component['edges'] if e['source'] in ids and e['target'] in ids and e['kind']!='foreign-key'];component['views']=[]
    intermediate=b.REVIEW/'component-build.ir.json';b.write_json(intermediate,component)
    run('diagramctl.py',['build',intermediate,'--from','ir','-o',b.REVIEW/'component-build.drawio'])
    run('diagramctl.py',['views',intermediate,'--views','system,deployment','-o',b.REVIEW/'builtin-views.drawio'])
    sys.path.insert(0,str(skill/'scripts'));import diagram_ir
    target=b.OUT/'policy-architecture.editable.drawio';diagram_ir.write_drawio(ir,target,views=ir['views'])
    geometry,pages=r.refine(target,views,b.N,b.E,b.COLORS,b.OUT)
    b.write_json(b.OUT/'policy-architecture.ir.json',ir);b.write_json(b.REVIEW/'geometry.json',geometry);b.write_json(b.REVIEW/'pages.json',pages)
    # Only the final four-page artifact is delivered; throwaway skill grids are not useful previews.
    for tmp in [intermediate,b.REVIEW/'component-build.drawio',b.REVIEW/'builtin-views.drawio']:tmp.unlink()
    lines=['# Source evidence / 源码证据','','Baseline source commit: '+BASE_COMMIT+'. Static source model, not a running deployment attestation.','No live credentials, host addresses, machine-local paths or production IDs are used.','','## Nodes','','| Semantic ID | Source |','|---|---|']
    def link(p):
        path=p['path'];l=p['line'];end=p['end_line'];return '['+path+':'+str(l)+'–'+str(end)+'](<../../../'+path+'#L'+str(l)+'-L'+str(end)+'>)'
    for n in ir['nodes']:lines.append('| '+n['id']+' | '+link(n['provenance'])+' |')
    for view in views:
        lines+=['','## '+view['name'],'','| Ref | Source → Target | Relation | Evidence |','|---|---|---|---|']
        for e in geometry[view['id']]['relations']:lines.append('| '+e['reference']+' | '+e['source']+' → '+e['target']+' | '+e['label']+' | '+link(e['provenance'])+' |')
    (b.OUT/'EVIDENCE.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    checks=[]
    def check(name,passed,detail):checks.append({'name':name,'passed':bool(passed),'detail':detail})
    expected={'research','events','replies','publications','geo_datasets','geo_areas','geo_sources','geo_policy_links','geo_system_content','schema_migrations'}
    check('exact_10_physical_tables',set(b.TABLES)==expected,sorted(b.TABLES))
    check('all_nodes_and_edges_have_source_provenance',all(x.get('provenance') for x in [*ir['nodes'],*ir['edges']]),'repository paths + exact line ranges')
    check('migration3_system_content','version: 3' in b.source('build/src/storage/schema.ts'),'9 business tables plus internal migration ledger')
    check('snapshot_composite_parent_fk',any(f['target']=='geo_areas' and f['columns']=='dataset_id, parent_id' for f in b.TABLES['geo_areas']['foreign_keys']),'parent identity cannot cross dataset')
    gs=b.source('build/src/storage/geography.ts')
    check('policy_snapshot_guard',"p.origin = 'real'" in gs and 'p.policy = l.policy_snapshot' in gs,'positional public ID and full JSONB equality are rechecked')
    check('local_applicability_is_explicit_subnational',"link.relation === 'explicit_applicability' && link.applicability_kind === 'subnational'" in gs,'national/research_context is not local applicability and does not create child links')
    check('native_cancel_not_hardcancel','supports_cancel: false' in b.source('build/src/harness/adapter.ts'),'cancel_pending retained until true terminal observation')
    raw=json.dumps(ir,ensure_ascii=False)
    check('no_private_values_in_ir',not re.search(r'(?i)(?:[A-Z]:\\|192\.168\.|10\.\d+\.\d+\.\d+|sk-[A-Za-z0-9]{15,}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})',raw),'no machine-local paths, private IPs, API secrets or production UUIDs')
    hits=[]
    for page,g in geometry.items():
        for e in g['relations']:
            for id,rect in g['positions'].items():
                if id in [e['source'],e['target']]:continue
                if any(r.hit(a,c,rect,0) for a,c in zip(g['routes'][e['id']],g['routes'][e['id']][1:])):hits.append([page,e['id'],id])
    check('no_edge_through_unrelated_node',not hits,hits)
    check('exact_four_page_scope',len(geometry)==4,list(geometry))
    b.write_json(b.REVIEW/'source-semantics.json',{'passed':all(c['passed'] for c in checks),'checks':checks,'authority':'source and XML geometry, not application runtime or native draw.io renderer'})
    b.write_json(b.OUT/'architecture-policy.json',{'rules':['no-direct-internet-to-database','trust-boundaries-use-protocol','accessible-contrast']})
    score=run('validate.py',[target,'--score']);(b.REVIEW/'validation.txt').write_text(safe(score.stdout+score.stderr,skill),encoding='utf-8')
    run('diagramctl.py',['test',target,'--rules',b.OUT/'architecture-policy.json','-o',b.REVIEW/'architecture-tests.json'])
    run('diagramctl.py',['inspect',target,'-o',b.REVIEW/'model-inspection.json'])
    paths=sorted({x['provenance']['path'] for x in [*ir['nodes'],*ir['edges']]})
    b.write_json(b.REVIEW/'source-digests.json',{'commit':BASE_COMMIT,'files':[{'path':p,'sha256':hashlib.sha256((b.ROOT/p).read_bytes()).hexdigest()} for p in paths]})
    print(json.dumps({'pages':pages,'nodes':len(ir['nodes']),'edges':len(ir['edges']),'source_semantics_passed':all(c['passed'] for c in checks),'native_drawio_export':False,'browser_used':False},ensure_ascii=False,indent=2))
    if not all(c['passed'] for c in checks):raise SystemExit(1)
if __name__=='__main__':main()
