import{readFile}from'node:fs/promises';import{createHash}from'node:crypto';
import{validateDataset}from'../../build/dist/storage/geography.js';
import{validateSystemContent}from'../../build/dist/storage/geography-content.js';
const root=new URL('../../build/data/guangdong/',import.meta.url),results=[];
for(const name of ['gd-2024-annual','gd-2026-observed']){
 const bytes=await readFile(new URL('public-release/'+name+'.json',root));const raw=JSON.parse(bytes.toString('utf8'));const checked=validateDataset(raw);
 if(raw.policy_links.length!==0)throw new Error('Public snapshots must not contain deployment business mappings');
 for(const key of ['mapped_existing_publications','mapped_policy_items','research_context_areas'])if(raw.summary.research_coverage[key]!==0)throw new Error('Public clone must not claim seeded policy results');
 const expected=name.includes('2024')?{province:1,city:21,county:122,township:1613,non_admin:88}:{province:1,city:21,county:122,township:1608,non_admin:88};
 for(const [key,value]of Object.entries(expected))if(checked.counts[key]!==value)throw new Error('Registry count mismatch');
 for(const city of ['东莞市','中山市']){const node=raw.nodes.find(x=>x.name===city&&x.level===2);const children=raw.nodes.filter(x=>x.parent_id===node.area_id&&x.is_administrative);if(children.length!==(city==='东莞市'?32:23)||children.some(x=>x.level!==4))throw new Error('Direct city/township topology mismatch');}
 results.push({dataset_id:raw.dataset_id,status:raw.status,counts:checked.counts,sources:raw.sources.length,policy_links:raw.policy_links.length,sha256:createHash('sha256').update(bytes).digest('hex')});
}
const methodsVersions=await Promise.all(['v1','v2','v3','v4','v5','v6','v7','v8','v9','v10','v11','v12','v13','v14'].map(async version=>validateSystemContent(JSON.parse(await readFile(new URL('system-content/gd-methods-20261202-'+version+'.json',root),'utf8'))).content));
const observed=JSON.parse(await readFile(new URL('public-release/gd-2026-observed.json',root),'utf8'));const ids=new Set(observed.nodes.map(x=>x.area_id));
for(const methods of methodsVersions)for(const x of [...methods.issues,...methods.changes])for(const id of x.area_ids)if(!ids.has(id))throw new Error('Methods reference absent area');
console.log(JSON.stringify({passed:true,datasets:results,system_content:methodsVersions.map(methods=>({content_id:methods.content_id,principles:methods.principles.length,workflow:methods.workflow.length,workstreams:methods.workstreams.length,issues:methods.issues.length})),notice:'Registry/source validation is not a policy coverage or current legal completeness guarantee.'},null,2));
