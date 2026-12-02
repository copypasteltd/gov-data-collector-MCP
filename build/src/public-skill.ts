import type{IncomingMessage,ServerResponse}from'node:http';
import{open,lstat,realpath}from'node:fs/promises';
import{constants}from'node:fs';
import{join,resolve,sep}from'node:path';
import{AppError}from'./domain/errors.js';

/** Curated public skill resources only; this is not a generic static directory server. */
export const PUBLIC_SKILL_FILES=[
 'SKILL.md','agents/openai.yaml',
 'examples/mcp-config.json','examples/public-search.json','examples/research-start.json',
 'examples/research-status.json','examples/research-report.json','examples/research-reply.json','examples/tool-calls.json',
 'references/quickstart.md','references/tool-contract.md','references/tool-schemas.json',
 'references/research-method.md','references/use-cases.md','references/troubleshooting.md',
 'references/public-versions.md','references/validation.md','scripts/policy_mcp.py','scripts/test_client.py',
]as const;
export const PUBLIC_SKILL_ROOT='/skills/policy-research-mcp/';
export const PUBLIC_SKILL_CANONICAL=PUBLIC_SKILL_ROOT+'SKILL.md';
const aliases=new Set(['/skill.md','/SKILL.md']);
const resources=new Map<string,string>(PUBLIC_SKILL_FILES.map(file=>[PUBLIC_SKILL_ROOT+file,'skills/policy-research-mcp/'+file]));
resources.set('/skills/policy-research-mcp.zip','skills/policy-research-mcp.zip');
const limit=4*1024*1024;

export async function servePublicSkill(req:IncomingMessage,res:ServerResponse,webDir:string):Promise<boolean>{
 const raw=(req.url??'/').split('?')[0]!;
 if(!aliases.has(raw)&&!raw.startsWith('/skills/'))return false;
 // Match the raw target before WHATWG path normalization. No decoding, traversal or directory listing.
 if(!aliases.has(raw)&&!resources.has(raw))throw new AppError('not_found','公开技能资源不存在。');
 if(!['GET','HEAD'].includes(req.method??'')){res.setHeader('Allow','GET, HEAD');throw new AppError('invalid_input','公开技能资源仅支持GET/HEAD。',405);}
 if(aliases.has(raw)){
  res.writeHead(307,{'Location':PUBLIC_SKILL_CANONICAL,'Content-Length':0,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"});res.end();return true;
 }
 const relative=resources.get(raw)!,root=await realpath(webDir),segments=relative.split('/');let current=root;
 for(const segment of segments){
  current=join(current,segment);let info;
  try{info=await lstat(current);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')throw new AppError('not_ready','公开技能资源尚未构建，请联系运营者。',503);throw error;}
  if(info.isSymbolicLink())throw new AppError('not_found','公开技能资源不存在。');
 }
 const target=await realpath(current);
 if(!target.startsWith(resolve(root)+sep))throw new AppError('not_found','公开技能资源不存在。');
 const file=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW);
 let bytes:Buffer;
 try{const info=await file.stat();if(!info.isFile()||info.size>limit)throw new AppError('invalid_state','公开技能资源不完整。');bytes=await file.readFile();if(bytes.length!==info.size||bytes.length>limit)throw new AppError('invalid_state','公开技能资源读取不完整。');}finally{await file.close();}
 if(res.destroyed||res.writableEnded)return true;
 const zip=raw.endsWith('.zip'),contentType=zip?'application/zip':raw.endsWith('.md')?'text/markdown; charset=utf-8':raw.endsWith('.json')?'application/json; charset=utf-8':'text/plain; charset=utf-8';
 res.writeHead(200,{'Content-Type':contentType,'Content-Length':bytes.length,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'",...(zip?{'Content-Disposition':'attachment; filename="policy-research-mcp.zip"'}:{'Content-Disposition':'inline'})});
 res.end(req.method==='HEAD'?undefined:bytes);return true;
}
