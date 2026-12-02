import { AppError } from '../domain/errors.js';
import { fields, object, string, integer, id } from '../domain/validation.js';
import type { Principal, ResearchRecord } from '../domain/types.js';
import type { ResearchService } from '../domain/research-service.js';
import type { Repository } from '../storage/repository.js';
import { MaintenanceRepository } from './repository.js';
import { inspectSource,KnownFetchError } from './fetcher.js';
import { maintenanceRunInput } from './types.js';
import {validateDiscoverySettings} from './discovery.js';
import {ArchiveStore,DEFAULT_ARCHIVE_CONFIG,type ArchiveConfig} from './archive.js';
import type{PublicReviewDeclarationStore}from'./review-declarations.js';
import type { MaintenanceConfig, InspectionResult, WatchInput, PendingMaintenanceRun, MaintenanceError, SubmissionError } from './types.js';
const terminal=new Set(['completed','failed','cancelled']);
export function officialSourceUrl(value:unknown):string {
  let url:URL;try{url=new URL(string(value,'source_url',3000,true));}catch{throw new AppError('invalid_input','维护来源必须是有效官方URL。');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port&&!['80','443'].includes(url.port)||!/(^|\.)gov\.cn$/i.test(url.hostname))throw new AppError('invalid_input','维护来源只接受无凭据、标准端口的官方gov.cn HTTP(S) URL。');
  url.hash='';if(url.href.length>3000)throw new AppError('invalid_input','规范化后的维护来源URL超长。');return url.href;
}
/** Preserve only metadata emitted by our validated source transport; arbitrary thrown objects are never observations. */
export function inspectionFailureResult(url:string,error:unknown,checkedAt=new Date().toISOString()):InspectionResult{
  const known=error instanceof KnownFetchError?error:null,observed=known?.response_observation;
  return{requested_url:url,final_url:observed?.final_url??url,status:observed?.http_status??0,checked_at:checkedAt,
    etag:null,last_modified:null,content_type:observed?.content_type??null,raw_sha256:null,content_sha256:null,
    title:null,text_excerpt:'',links:[],not_modified:false,error_code:known?.code??'source_check_failed',
    byte_limit:observed?.byte_limit??null,declared_bytes:observed?.declared_bytes??null};
}
export class MaintenanceService {
  private timer:ReturnType<typeof setTimeout>|undefined;private cycle:Promise<void>|null=null;private stopped=true;private lastError:MaintenanceError|null=null;private lastCycle:string|null=null;private nextCycle:string|null=null;private archiveError:string|null=null;
  readonly principal:Principal;
  constructor(readonly store:MaintenanceRepository,private readonly repository:Repository,private readonly research:ResearchService,readonly config:MaintenanceConfig,private readonly inspect:(url:string,options?:any)=>Promise<InspectionResult>=inspectSource,readonly archives?:ArchiveStore,readonly declarations?:PublicReviewDeclarationStore){this.principal={user_id:config.owner_user_id,admin:true};}
  async start(){this.stopped=false;this.schedule(1000);}
  private schedule(delay=this.config.poll_interval_ms){if(this.stopped)return;if(this.timer)clearTimeout(this.timer);this.nextCycle=new Date(Date.now()+delay).toISOString();this.timer=setTimeout(()=>{this.timer=undefined;this.nextCycle=null;void this.kick().finally(()=>this.schedule());},delay);this.timer.unref();}
  kick():Promise<void>{if(this.stopped)return Promise.resolve();if(!this.cycle)this.cycle=this.tick().finally(()=>{this.cycle=null;});return this.cycle;}
  async stop(){this.stopped=true;if(this.timer)clearTimeout(this.timer);this.timer=undefined;this.nextCycle=null;await this.cycle;}
  runtime(){return{enabled:this.config.enabled,auto_research:this.config.enabled&&this.config.auto_research,stopped:this.stopped,cycle_running:!!this.cycle,last_cycle_at:this.lastCycle,next_cycle_at:this.nextCycle,last_error:this.lastError,archive_error:this.archiveError,budgets:{checks_per_day:this.config.max_checks_per_day,researches_per_day:this.config.max_research_per_day,pending_review_limit:this.config.max_pending_reviews},notice:'来源巡检不等于政策效力审定；新结果待审核后发布。原生任务无硬费用/取消保证，受理数量预算不等于实际token费用帽。'};}
  private archiveConfig():ArchiveConfig{return{...DEFAULT_ARCHIVE_CONFIG,enabled:this.config.archive_enabled!==false,max_total_bytes:this.config.archive_max_total_bytes??DEFAULT_ARCHIVE_CONFIG.max_total_bytes,max_versions_per_source:this.config.archive_max_versions_per_source??DEFAULT_ARCHIVE_CONFIG.max_versions_per_source,max_document_bytes:this.config.archive_max_document_bytes??DEFAULT_ARCHIVE_CONFIG.max_document_bytes};}
  private async tick(){this.lastError=null;this.archiveError=null;try{
    for(const pending of await this.store.pendingRuns()){
      if(this.stopped)break;
      try {
        const {run}=pending;
        if(!run.research_id){await this.submitReserved(pending);continue;}
        const record=await this.repository.getInternal(run.research_id);
        if(record&&terminal.has(record.status))await this.store.completeRun(run.run_id,record,this.config.max_pending_reviews);
      } catch {this.lastError??='maintenance_run_failed';}
    }
    if(this.config.enabled&&!this.stopped){
      const sources=await this.store.claimSources(this.config);
      for(const source of sources){
        if(this.stopped)break;
        let result:InspectionResult;
        try{let useConditional=true;const capturing=this.archives&&this.config.archive_enabled!==false;if(capturing){const saved=await this.archives!.list(source.source_id,10);useConditional=saved.items.some(item=>item.sha256===source.raw_sha256);}
          if(source.kind==='seed'&&(source.etag||source.last_modified)&&await this.store.hasIncompleteCandidateTitle(source.source_id))useConditional=false;
          result=await this.inspect(source.url,{etag:useConditional?source.etag:null,last_modified:useConditional?source.last_modified:null,...(capturing?{capture_body:true}:{})});}
        catch(error){result=inspectionFailureResult(source.url,error);}
        // The persistent discovery classifier applies the authorized topic rules; do not truncate to legacy source slots first.
        result.links=result.links.slice(0,250);
        await this.store.recordInspection(source.source_id,{...result,lease_token:source.lease_token},this.config.max_discovered_per_watch);
        if(this.archives){try{await this.archives.record(source.source_id,result,this.archiveConfig());}catch{this.archiveError='archive_write_failed';}}
      }
      // Never queue maintenance behind an unsettled personal/native task or duplicate an ambiguous submission.
      if(this.stopped)return;
      const unsettled=await this.repository.listUnsettled();
      const queued=await this.repository.nextQueued();
      if(!unsettled.length&&!queued&&this.config.auto_research){await this.store.admitNextDiscovery(this.config);const reserved=await this.store.reserveRun(this.config);if(reserved)await this.submitReserved({...reserved,live_flags:{enabled:reserved.watch.enabled,auto_research:reserved.watch.auto_research}});}
    }
    }catch{this.lastError??='maintenance_cycle_failed';}finally{this.lastCycle=new Date().toISOString();}}
  private async submitReserved(pending:PendingMaintenanceRun){
    const {run,watch}=pending;if(run.research_id||this.stopped)return;
    const lookup=()=>this.repository.getResearchByKey(this.principal.user_id,run.run_key);
    try {
      // Reconciliation is allowed while paused/backing off; it cannot create work.
      const existing=await lookup();
      if(existing){await this.store.attachResearch(run.run_id,existing.research_id);return;}
      if(!this.config.enabled||!this.config.auto_research||!(pending.live_flags?.enabled ?? watch.enabled)||!(pending.live_flags?.auto_research ?? watch.auto_research))return;
      if(run.next_attempt_at&&Date.parse(run.next_attempt_at)>Date.now())return;
      if(run.submission_error==='submission_unknown'){await this.store.deferSubmission(run.run_id,'submission_unknown');return;}
      const pinned=run.run_input?run:await this.store.pinRunInput(run.run_id,maintenanceRunInput(watch,run.run_key,this.config));
      const flags=await this.store.getWatchFlags(run.watch_id);
      // Live flags are the last awaited read before start, never the pinned watch switches.
      if(this.stopped||!this.config.enabled||!this.config.auto_research||!flags?.enabled||!flags.auto_research)return;
      try {
        const started=await this.research.startResearch(this.principal,pinned.run_input!);
        await this.store.attachResearch(run.run_id,started.research.research_id);
      } catch(error) {
        const found=await lookup();
        if(found){await this.store.attachResearch(run.run_id,found.research_id);return;}
        const code:SubmissionError=error instanceof AppError ? error.status===429?'admission_limited':error.code==='runtime_unavailable'?'runtime_unavailable':error.code==='invalid_input'||error.code==='idempotency_conflict'?error.code:'submission_unknown' : 'submission_unknown';
        await this.store.deferSubmission(run.run_id,code,code==='invalid_input'||code==='idempotency_conflict');this.lastError=code;
      }
    } catch {
      // Unknown database/ack effects retain the original key without another auto-create.
      this.lastError='submission_unknown';await this.store.deferSubmission(run.run_id,'submission_unknown');
    }
  }
  async status(){return{...await this.store.publicStatus(this.config),...(this.archives?{archive:await this.archives.summary()} :{}),runtime:this.runtime()};}
  requireAdmin(principal:Principal|null):Principal{if(!principal)throw new AppError('not_found','运营入口需要API Key。',401);if(!principal.admin)throw new AppError('not_found','此操作需要管理权限。',403);return principal;}
  async adminStatus(principal:Principal|null){this.requireAdmin(principal);return{...await this.store.adminStatus(this.config),...(this.archives?{archive:await this.archives.summary()} :{}),runtime:this.runtime(),watches:await this.store.listWatches()};}
  async saveWatch(principal:Principal|null,input:unknown,watchId?:string){this.requireAdmin(principal);const v=object(input);fields(v,['name','region','objective','seed_urls','enabled','auto_research','interval_hours','freshness_days','dataset_id','area_id','discovery_mode','discovery_terms','discovery_limit']);
    if(!Array.isArray(v.seed_urls)||v.seed_urls.length<1||v.seed_urls.length>12)throw new AppError('invalid_input','维护源URL须提供1至12个。');
    for(const key of ['enabled','auto_research'])if(v[key]!==undefined&&typeof v[key]!=='boolean')throw new AppError('invalid_input','维护开关必须是boolean。');
    const record:WatchInput={name:string(v.name,'name',200,true),region:string(v.region,'region',200,true),objective:string(v.objective,'objective',4000,true),seed_urls:[...new Set(v.seed_urls.map(officialSourceUrl))],enabled:v.enabled===true,auto_research:v.auto_research===true,interval_hours:integer(v.interval_hours,'interval_hours',24,1,168),freshness_days:integer(v.freshness_days,'freshness_days',7,1,90),dataset_id:v.dataset_id?id(v.dataset_id,'dataset_id'):null,area_id:v.area_id?id(v.area_id,'area_id'):null};
    Object.assign(record,validateDiscoverySettings(v));
    return this.store.saveWatch(record,watchId?id(watchId,'watch_id'):undefined);
  }
  async requestCheck(principal:Principal|null,watchId:string){this.requireAdmin(principal);await this.store.requestCheck(id(watchId,'watch_id'));void this.kick();return{queued:true,notice:'按来源巡检日预算执行；不会绕过预算或直接重复启动模型研究。'};}
}
