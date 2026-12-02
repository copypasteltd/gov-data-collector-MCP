import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
const git=process.env.GIT_EXECUTABLE||'git';
const staged=process.argv.includes('--staged'),candidates=process.argv.includes('--candidates');
const names=[...new Set(execFileSync(git,staged?['diff','--cached','--name-only','--diff-filter=ACMR','-z']:candidates?['ls-files','--cached','--others','--exclude-standard','-z']:['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean))];
const findings=[];let textFiles=0,totalBytes=0;
const blocked=/(?:^|\/)(?:node_modules|dist|vendor|\.local|sessions|profile|research)(?:\/|$)|(?:^|\/)(?:\.env(?:\..*)?|id_rsa.*|id_ed25519.*|config\/local\.json)$|\.(?:dump|sqlite\w*|db|pem|key|zip|tar\.gz)$/i;
const patterns=[
 ['private key',/-----BEGIN (?:OPENSSH |RSA |EC |DSA )?PRIVATE KEY-----/g],
 ['GitHub credential',/\b(?:gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
 ['API credential',/\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/g],
 ['literal Bearer credential',/Bearer\s+[A-Za-z0-9_-]{24,}/g],
 ['deployment network address',/192[.]168[.]196[.]\d{1,3}|43[.]160[.]221[.]28/g],
 ['private host filesystem path',/[A-Z]:[\\/](?:Users[\\/][^\s"'<>]+|dev[\\/]|dsh[\\/](?:app|data)[\\/])/gi],
 ['deployed business identifier',/\b(?:research|pub)-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\b/g],
];
// One read-only Git batch inspects actual staged blobs, not later working-tree edits.
let blobs=null,at=0;
if(staged&&names.length)blobs=execFileSync(git,['cat-file','--batch'],{input:names.map(n=>':'+n+'\n').join(''),maxBuffer:100*1024*1024});
for(const path of names){
 let buffer;
 if(blobs){const end=blobs.indexOf(10,at);const header=blobs.subarray(at,end).toString('utf8');const size=Number(header.split(' ').at(-1));if(end<0||!/^\w+ blob \d+$/.test(header)||!Number.isSafeInteger(size))throw new Error('Could not inspect staged blob: '+path);at=end+1;buffer=blobs.subarray(at,at+size);at+=size+1;}else buffer=await readFile(path);
 totalBytes+=buffer.length;
 if(path!=='build/.env.example'&&blocked.test(path)){findings.push({path,kind:'blocked publication path'});continue;}
 if(buffer.length>20*1024*1024)findings.push({path,kind:'file exceeds 20MiB review budget'});
 if(/\.(?:png|jpe?g|gif|webp|pdf|ico)$/i.test(path))continue;
 if(buffer.includes(0)){findings.push({path,kind:'unexpected binary payload'});continue;}
 textFiles++;const text=buffer.toString('utf8');
 for(const [kind,re] of patterns){re.lastIndex=0;for(const match of text.matchAll(re)){findings.push({path,kind,line:text.slice(0,match.index).split('\n').length});if(findings.length>100)break;}}
}
console.log(JSON.stringify({mode:staged?'staged-index':candidates?'publication-candidates':'tracked-worktree',files:names.length,text_files:textFiles,bytes:totalBytes,passed:findings.length===0,findings},null,2));
if(findings.length)process.exitCode=1;
