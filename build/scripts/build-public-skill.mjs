import{readFile,writeFile,mkdir,lstat,rename}from'node:fs/promises';
import{dirname,resolve,join}from'node:path';
import{fileURLToPath}from'node:url';
import{randomUUID,createHash}from'node:crypto';
import{PUBLIC_SKILL_FILES}from'../dist/public-skill.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
if(args.length&&!(args.length===2&&args[0]==='--source'))throw Error('Usage: node scripts/build-public-skill.mjs [--source SKILL_DIRECTORY]');
const source=args.length?resolve(args[1]):resolve(root,'../skills/policy-research-mcp');
const target=resolve(root,'web/skills/policy-research-mcp'),entries=[];
for(const name of PUBLIC_SKILL_FILES){const path=join(source,name),stat=await lstat(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>524288)throw Error('Invalid public skill source: '+name);const data=await readFile(path);if(data.includes(0)||data.length>524288)throw Error('Invalid public text: '+name);entries.push({name,data});}
if(entries.reduce((n,e)=>n+e.data.length,0)>2*1024*1024)throw Error('Skill source exceeds delivery bound');
async function publish(path,data){await mkdir(dirname(path),{recursive:true});const existing=await lstat(path).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));if(existing?.isSymbolicLink()||existing&&!existing.isFile())throw Error('Refuse unexpected output target');if(existing&&(await readFile(path)).equals(data))return;const temp=path+'.tmp-'+randomUUID();await writeFile(temp,data,{flag:'wx'});await rename(temp,path);}
for(const item of entries)await publish(join(target,item.name),item.data);
// Deterministic standard ZIP (stored entries, fixed timestamps): no external archiver or executable content.
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
let offset=0;const locals=[],central=[];
for(const item of entries){const name=Buffer.from('policy-research-mcp/'+item.name,'utf8'),crc=crc32(item.data),local=Buffer.alloc(30),record=Buffer.alloc(46);
 local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(0x21,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(item.data.length,18);local.writeUInt32LE(item.data.length,22);local.writeUInt16LE(name.length,26);
 record.writeUInt32LE(0x02014b50,0);record.writeUInt16LE(20,4);record.writeUInt16LE(20,6);record.writeUInt16LE(0x800,8);record.writeUInt16LE(0x21,14);record.writeUInt32LE(crc,16);record.writeUInt32LE(item.data.length,20);record.writeUInt32LE(item.data.length,24);record.writeUInt16LE(name.length,28);record.writeUInt32LE(offset,42);
 locals.push(local,name,item.data);central.push(record,name);offset+=local.length+name.length+item.data.length;
}
const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);const zip=Buffer.concat([...locals,directory,end]);await publish(resolve(target,'../policy-research-mcp.zip'),zip);
console.log(JSON.stringify({public_skill_files:entries.length,source_bytes:entries.reduce((n,e)=>n+e.data.length,0),zip_bytes:zip.length,zip_sha256:createHash('sha256').update(zip).digest('hex')}));
