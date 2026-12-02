import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import type {Repository} from '../storage/repository.js';
import {ADVISORY_NAMESPACE} from '../storage/schema.js';
import {AppError} from '../domain/errors.js';
import type {Principal,Publication} from '../domain/types.js';
import {documentProvenance} from '../domain/provenance.js';
export type ReviewActorKind='human'|'delegated_ai'|'unspecified';
export interface DeclarationInput {expected_revision:number;expected_snapshot_sha256:string;actor_kind:ReviewActorKind;statement:string;limitations:string[];confirm_public_statement:true;privacy_checked:true;no_legal_certification:true}
export interface DeclarationDTO {public_id:string;version:number;revision:number;approved_at:string;declared_at:string;snapshot_sha256:string;actor_kind:ReviewActorKind;statement:string;limitations:string[];previous_sha256:string|null;declaration_sha256:string}
export interface SnapshotSubject {public_id:string;version:number;approved_at:string;snapshot_sha256:string;latest_revision:number;publication:Omit<Publication,'user_id'|'research_id'>;notice:string}
export interface OperationalReviewState {status:'declared'|'not_declared'|'unmanaged';public_id:string;version:number|null;approved_at:string|null;snapshot_sha256:string|null;latest:DeclarationDTO|null;notice:string}
export const PUBLIC_REVIEW_DECLARATION_NOTICE='运营者另行公开的自述声明；actor_kind由声明者自报，不认证真人身份或资质，不等于模型审阅注记或法律效力认证。SHA-256仅绑定公开快照和声明文本，不证明来源真实性。未声明不代表人工审阅。';
const invalid=():never=>{throw new AppError('invalid_state','公开审阅声明或原快照完整性校验失败。');};
const missing=():never=>{throw new AppError('not_found','公开结果不存在。');};
const hash=z.string().regex(/^[a-f0-9]{64}$/),str=z.string(),nullable=str.nullable(),strings=z.array(str);
const actor=z.enum(['human','delegated_ai','unspecified']);
const bounded=(max:number)=>z.string().refine(s=>!/[\x00-\x1f\x7f-\x9f]/.test(s)).transform(s=>s.trim()).pipe(z.string().min(1).max(max));
const inputSchema=z.object({expected_revision:z.number().int().min(0).max(99),expected_snapshot_sha256:hash,actor_kind:actor,statement:bounded(1500),limitations:z.array(bounded(500)).min(1).max(10),confirm_public_statement:z.literal(true),privacy_checked:z.literal(true),no_legal_certification:z.literal(true)}).strict();
const evidence=z.object({evidence_id:str,document_id:str,quote:str,locator:nullable}).strict();
const doc=z.object({document_id:str,title:str,kind:str,source_url:nullable,read_at:nullable,parent_document_id:nullable,relation:nullable,final_url:nullable.optional(),extractor_version:nullable.optional(),source_sha256:hash.nullable().optional(),member_sha256:hash.nullable().optional(),member_path:strings.optional()}).strict();
const policy=z.object({policy_id:str,title:str,region:nullable,topics:strings,summary:str,conditions:strings,exceptions:strings,window:z.object({status:z.enum(['open','closed','upcoming','unknown','not_applicable']),start:nullable,end:nullable,note:nullable}).strict(),next_step:nullable,documents:z.array(doc),evidence:z.array(evidence),gaps:strings,as_of:nullable,checked_at:nullable}).strict();
const snapshotSchema=z.object({public_id:str,title:str,published_at:str,updated_at:str,origin:z.literal('real'),policies:z.array(policy),evidence:z.array(evidence),review_note:str,partial:z.boolean(),gaps:strings,public_scope:nullable.optional(),as_of:nullable.optional()}).strict();
function canonical(v:unknown):string {
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype)return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}';
 return invalid();
}
const digest=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
/** Exact stored public JSON only; strict recursive whitelist refuses unknown/private keys rather than hashing hidden payloads. */
export function projectPublicReviewSnapshot(snapshot:unknown):SnapshotSubject['publication'] {
 try {const out=snapshotSchema.parse(snapshot);for(const p of out.policies)for(const d of p.documents)documentProvenance(d);if(canonical(out)!==canonical(snapshot))invalid();return out;}catch{return invalid();}
}
export const canonicalPublicSnapshotSha256=(snapshot:unknown):string=>digest(projectPublicReviewSnapshot(snapshot));
const dtoSchema=z.object({public_id:str,version:z.number().int().positive(),revision:z.number().int().min(1).max(100),approved_at:z.string().datetime(),declared_at:z.string().datetime(),snapshot_sha256:hash,actor_kind:actor,statement:bounded(1500),limitations:z.array(bounded(500)).min(1).max(10),previous_sha256:hash.nullable()}).strict();
/** Content digest, not a signature or an assertion of actor identity. approved_at is stable version metadata. */
export function publicReviewDeclarationSha256(value:Omit<DeclarationDTO,'declaration_sha256'>):string {try {const parsed=dtoSchema.parse(value);if(canonical(parsed)!==canonical(value))invalid();return digest(parsed);}catch{return invalid();}}
type Row=Record<string,any>;
const iso=(v:unknown)=>{const date=v instanceof Date?v:new Date(String(v));if(!Number.isFinite(date.valueOf()))invalid();return date.toISOString();};
const one=async(c:PoolClient,sql:string,args:unknown[]=[])=> (await c.query(sql,args)).rows[0] as Row|undefined;
const idSchema=z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const publicId=(id:string)=>{if(!idSchema.safeParse(id).success)missing();return id;};
const admin=(p:Principal)=>{if(!p.admin)throw new AppError('not_found','此操作需要管理员权限。',403);};
export class PublicReviewDeclarationStore {
 constructor(private readonly repo:Repository) {}
 usesRepository(repository:Repository):boolean{return this.repo===repository;}
 private async target(c:PoolClient,id:string,lock=false):Promise<Row|undefined> {
  const row=await one(c,"SELECT v.*,w.current_public_id,row_to_json(current_public) live_publication FROM maintenance_publication_versions v JOIN maintenance_watches w USING(watch_id) JOIN publications current_public ON current_public.public_id=w.current_public_id WHERE v.public_id=$1 AND current_public.origin='real'"+(lock?' FOR UPDATE OF w,current_public,v':''),[id]);
  if(row&&row.current_public_id===id){const p=row.live_publication,s=row.snapshot_json;const live={public_id:p.public_id,title:p.title,published_at:iso(p.published_at),updated_at:iso(p.updated_at),origin:p.origin,policies:p.policies_json,evidence:p.evidence_json,review_note:p.review_note,partial:p.partial,gaps:p.gaps_json,...(s.public_scope!==undefined||p.public_scope!=null?{public_scope:p.public_scope??null}:{}),...(s.as_of!==undefined||p.as_of!=null?{as_of:p.as_of??null}:{})};if(canonicalPublicSnapshotSha256(live)!==canonicalPublicSnapshotSha256(s))invalid();}
  return row;
 }
 private async writable(c:PoolClient,p:Principal,id:string,lock=false):Promise<Row> {
  const target=await this.target(c,id,lock);if(!target)return missing();
  const row=await one(c,"SELECT r.owner_user_id,r.research_id,m.status,m.public_id,p.user_id,p.research_id publication_research FROM maintenance_reviews m JOIN maintenance_runs r ON r.run_id=m.run_id JOIN publications p ON p.public_id=m.public_id WHERE m.review_id=$1 AND m.watch_id=$2 AND p.public_id=$3 AND p.origin='real'",[target.review_id,target.watch_id,id]);
  if(!row||target.current_public_id!==id||row.status!=='approved'||row.public_id!==id)return missing();
  if(row.owner_user_id!==p.user_id||row.user_id!==p.user_id||row.research_id!==row.publication_research)throw new AppError('not_found','只能为自己的已公开审核版本声明。',403);
  return target;
 }
 private subjectValue(target:Row):SnapshotSubject {
  const publication=projectPublicReviewSnapshot(target.snapshot_json);if(publication.public_id!==target.public_id)invalid();
  return {public_id:target.public_id,version:target.version,approved_at:iso(target.reviewed_at),snapshot_sha256:canonicalPublicSnapshotSha256(publication),latest_revision:0,publication,notice:PUBLIC_REVIEW_DECLARATION_NOTICE};
 }
 private async ledger(c:PoolClient,target:Row,subject:SnapshotSubject):Promise<DeclarationDTO[]> {
  const data=(await c.query('SELECT * FROM maintenance_public_review_declarations WHERE watch_id=$1 AND version=$2 ORDER BY revision LIMIT 101',[target.watch_id,target.version])).rows;
  if(data.length>100)invalid();let previous:string|null=null;const out:DeclarationDTO[]=[];
  for(const row of data){
   const value:Omit<DeclarationDTO,'declaration_sha256'>={public_id:row.public_id,version:row.version,revision:row.revision,approved_at:subject.approved_at,declared_at:iso(row.declared_at),snapshot_sha256:row.snapshot_sha256,actor_kind:row.actor_kind,statement:row.statement,limitations:row.limitations,previous_sha256:row.previous_sha256};
   if(value.public_id!==subject.public_id||value.version!==subject.version||value.revision!==out.length+1||value.snapshot_sha256!==subject.snapshot_sha256||value.previous_sha256!==previous||publicReviewDeclarationSha256(value)!==row.declaration_sha256)invalid();
   previous=row.declaration_sha256;out.push({...value,declaration_sha256:previous!});
  }return out;
 }
 async subject(principal:Principal,id:string):Promise<SnapshotSubject> {
  admin(principal);publicId(id);return this.repo.readGeography(async c=>{const target=await this.writable(c,principal,id),subject=this.subjectValue(target);subject.latest_revision=(await this.ledger(c,target,subject)).length;return subject;});
 }
 private async stateIn(c:PoolClient,id:string):Promise<OperationalReviewState> {
  const target=await this.target(c,id);
  if(!target){if(!await one(c,"SELECT public_id FROM publications WHERE public_id=$1 AND origin='real' AND NOT EXISTS(SELECT 1 FROM maintenance_publication_versions WHERE public_id=$1)",[id]))missing();return {status:'unmanaged',public_id:id,version:null,approved_at:null,snapshot_sha256:null,latest:null,notice:PUBLIC_REVIEW_DECLARATION_NOTICE};}
  const subject=this.subjectValue(target),items=await this.ledger(c,target,subject),latest=items.at(-1)??null;
  return {status:latest?'declared':'not_declared',public_id:id,version:subject.version,approved_at:subject.approved_at,snapshot_sha256:subject.snapshot_sha256,latest,notice:PUBLIC_REVIEW_DECLARATION_NOTICE};
 }
 async state(id:string):Promise<OperationalReviewState> {publicId(id);return this.repo.readGeography(c=>this.stateIn(c,id));}
 async states(ids:string[]):Promise<Record<string,OperationalReviewState>> {
  if(!Array.isArray(ids)||ids.length>250)throw new AppError('invalid_input','每次最多查询250个公开结果。');const keys=[...new Set(ids.map(publicId))].sort();
  return this.repo.readGeography(async c=>{const output:Record<string,OperationalReviewState>=Object.create(null);for(const id of keys)output[id]=await this.stateIn(c,id);return output;});
 }
 async declare(principal:Principal,id:string,input:unknown):Promise<DeclarationDTO> {
  admin(principal);publicId(id);const parsed=inputSchema.safeParse(input);if(!parsed.success)throw new AppError('invalid_input','请提供有界公开声明、明确审阅者类型及全部公开确认；不接受额外字段。');const value=parsed.data;
  return this.repo.writeGeography(async c=>{
   await c.query('SELECT pg_advisory_xact_lock($1::int,$2::int)',[ADVISORY_NAMESPACE,40]);
   const target=await this.writable(c,principal,id,true),subject=this.subjectValue(target),items=await this.ledger(c,target,subject);
   if(items.length>=100)throw new AppError('invalid_state','此版本已达到100条声明上限，不再接受追加。');
   if(value.expected_revision!==items.length||value.expected_snapshot_sha256!==subject.snapshot_sha256)throw new AppError('idempotency_conflict','声明修订号或公开快照已变化，请重新读取；不会自动重复提交。');
   const body:Omit<DeclarationDTO,'declaration_sha256'>={public_id:id,version:subject.version,revision:items.length+1,approved_at:subject.approved_at,declared_at:new Date().toISOString(),snapshot_sha256:subject.snapshot_sha256,actor_kind:value.actor_kind,statement:value.statement,limitations:value.limitations,previous_sha256:items.at(-1)?.declaration_sha256??null},dto={...body,declaration_sha256:publicReviewDeclarationSha256(body)};
   await c.query('INSERT INTO maintenance_public_review_declarations(watch_id,version,revision,public_id,declared_at,declared_by,snapshot_sha256,actor_kind,statement,limitations,previous_sha256,declaration_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)',[target.watch_id,dto.version,dto.revision,id,dto.declared_at,principal.user_id,dto.snapshot_sha256,dto.actor_kind,dto.statement,JSON.stringify(dto.limitations),dto.previous_sha256,dto.declaration_sha256]);
   await c.query('INSERT INTO maintenance_audit_events(event_id,watch_id,review_id,actor,action,detail_json) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[randomUUID(),target.watch_id,target.review_id,principal.user_id,'public_review_declared',JSON.stringify({public_id:id,version:dto.version,revision:dto.revision,snapshot_sha256:dto.snapshot_sha256,declaration_sha256:dto.declaration_sha256})]);return dto;
  });
 }
 async publicHistory(id:string,options:{limit?:number;before_revision?:number}={}):Promise<{public_id:string;version:number;snapshot_sha256:string;items:DeclarationDTO[];total:number;next_before_revision:number|null;notice:string}> {
  publicId(id);const limit=options.limit??20,before=options.before_revision;if(!Number.isInteger(limit)||limit<1||limit>50||before!==undefined&&(!Number.isSafeInteger(before)||before<1))throw new AppError('invalid_input','声明分页参数无效。');
  return this.repo.readGeography(async c=>{const target=await this.target(c,id);if(!target)return missing();const subject=this.subjectValue(target),all=await this.ledger(c,target,subject),eligible=all.filter(v=>before===undefined||v.revision<before).reverse(),items=eligible.slice(0,limit);return {public_id:id,version:subject.version,snapshot_sha256:subject.snapshot_sha256,items,total:all.length,next_before_revision:eligible.length>items.length?items.at(-1)!.revision:null,notice:PUBLIC_REVIEW_DECLARATION_NOTICE};});
 }
}
