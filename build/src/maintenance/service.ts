import { AppError } from '../domain/errors.js';
import { fields, object, string, integer, id } from '../domain/validation.js';
import type { Principal, ResearchRecord } from '../domain/types.js';
import type { ResearchService } from '../domain/research-service.js';
import type { Repository } from '../storage/repository.js';
import { MaintenanceRepository } from './repository.js';
import { inspectSource } from './fetcher.js';
import type { MaintenanceConfig, InspectionResult, WatchInput, MaintenanceRun } from './types.js';
const terminal=new Set(['completed','failed','cancelled']);
export function officialSourceUrl(value:unknown):string {
  let url:URL;try{url=new URL(string(value,'source_url',3000,true));}catch{throw new AppError('invalid_input','维护来源必须是有效官方URL。');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port&&!['80','443'].includes(url.port)||!/(^|\.)gov\.cn$/i.test(url.hostname))throw new AppError('invalid_input','维护来源只接受无凭据、标准端口的官方gov.cn HTTP(S) URL。');
  url.hash='';return url.href;
}
export class MaintenanceService {
  private timer:ReturnType<typeof setTimeout>|undefined;private cycle:Promise<void>|null=null;private stopped=true;private lastError:string|null=null;private lastCycle:string|null=null;
  readonly principal:Principal;
  constructor(readonly store:MaintenanceRepository,private readonly repository:Repository,private readonly research:ResearchService,readonly config:MaintenanceConfig,private readonly inspect:(url:string,options?:any)=>Promise<InspectionResult>=inspectSource){this.principal={user_id:config.owner_user_id,admin:true};}
  async start(){this.stopped=false;if(this.config.enabled)this.schedule(1000);}
  private schedule(delay=this.config.poll_interval_ms){if(this.stopped||!this.config.enabled)return;this.timer=setTimeout(()=>{void this.kick().finally(()=>this.schedule());},delay);this.timer.unref();}
  kick():Promise<void>{if(this.stopped)return Promise.resolve();if(!this.cycle)this.cycle=this.tick().finally(()=>{this.cycle=null;});return this.cycle;}
  async stop(){this.stopped=true;if(this.timer)clearTimeout(this.timer);await this.cycle;}
  runtime(){return{enabled:this.config.enabled,auto_research:this.config.enabled&&this.config.auto_research,stopped:this.stopped,cycle_running:!!this.cycle,last_cycle_at:this.lastCycle,last_error:this.lastError,budgets:{checks_per_day:this.config.max_checks_per_day,researches_per_day:this.config.max_research_per_day,pending_review_limit:this.config.max_pending_reviews},notice:'来源巡检不等于政策效力审定；新结果待审核后发布。原生任务无硬费用/取消保证，受理数量预算不等于实际token费用帽。'};}
  private async tick(){try{
    for(const {run} of await this.store.pendingRuns()){
      if(this.stopped)break;
      if(!run.research_id){await this.submitReserved(run);continue;}
      const record=await this.repository.getInternal(run.research_id);
      if(record&&terminal.has(record.status))await this.store.completeRun(run.run_id,record);
    }
    if(this.config.enabled&&!this.stopped){
      const sources=await this.store.claimSources(this.config);
      for(const source of sources){
        if(this.stopped)break;
        let result:InspectionResult;
        try{result=await this.inspect(source.url,{etag:source.etag,last_modified:source.last_modified});}
        catch(error){result={requested_url:source.url,final_url:source.url,status:0,checked_at:new Date().toISOString(),etag:null,last_modified:null,content_type:null,raw_sha256:null,content_sha256:null,title:null,text_excerpt:'',links:[],not_modified:false,error_code:typeof(error as any)?.code==='string'?String((error as any).code).slice(0,80):'source_check_failed'};}
        const relevant=/政策|通知|公告|申报|补贴|扶持|实施|办法|指南|解读|税|就业|创业|财政|政府信息公开|policy|notice/i;
        result.links=result.links.filter(link=>link.kind==='pdf'||relevant.test(link.title)).slice(0,this.config.max_discovered_per_watch);
        await this.store.recordInspection(source.source_id,{...result,lease_token:source.lease_token},this.config.max_discovered_per_watch);
      }
      // Never queue maintenance behind an unsettled personal/native task or duplicate an ambiguous submission.
      if(this.stopped)return;
      const unsettled=await this.repository.listUnsettled();
      const queued=await this.repository.nextQueued();
      if(!unsettled.length&&!queued&&this.config.auto_research){const reserved=await this.store.reserveRun(this.config);if(reserved)await this.submitReserved(reserved.run);}
    }
    this.lastError=null;this.lastCycle=new Date().toISOString();
  }catch(error){this.lastError=error instanceof AppError?error.code:'maintenance_cycle_failed';}}
  private async submitReserved(run:MaintenanceRun){
    const pending=(await this.store.pendingRuns()).find(item=>item.run.run_id===run.run_id);if(!pending||pending.run.research_id||this.stopped)return;
    const existing = this.repository.getResearchByKey ? await this.repository.getResearchByKey(this.principal.user_id,run.run_key) : null;
    if(existing){await this.store.attachResearch(run.run_id,existing.research_id);return;}
    const watch=pending.watch;
    const objective=watch.objective+'\n这是对已登记官方来源的增量维护研究。优先读取给定原文及本期通知、细则、附件，必要时自行检索后续变更/废止依据。只覆盖此地区与主题，记录实际检索范围及未覆盖项；网站内容变化不等于政策失效。逐字引用并附URL和定位，不把旧年度执行期当本期申报窗口。不要求用户回答可保留unknown的问题，不创建定时任务或持久goal，不执行申报/登录/外部写入。将供人工审核，不能自动公开。';
    const started=await this.research.startResearch(this.principal,{objective,region:watch.region,idempotency_key:run.run_key,seed_urls:watch.seed_urls,limits:{max_runtime_seconds:this.config.research_max_runtime_seconds}});
    await this.store.attachResearch(run.run_id,started.research.research_id);
  }
  async status(){return{...await this.store.publicStatus(),runtime:this.runtime()};}
  requireAdmin(principal:Principal|null):Principal{if(!principal)throw new AppError('not_found','运营入口需要API Key。',401);if(!principal.admin)throw new AppError('not_found','此操作需要管理权限。',403);return principal;}
  async adminStatus(principal:Principal|null){this.requireAdmin(principal);return{...await this.store.adminStatus(),runtime:this.runtime(),watches:await this.store.listWatches()};}
  async saveWatch(principal:Principal|null,input:unknown,watchId?:string){this.requireAdmin(principal);const v=object(input);fields(v,['name','region','objective','seed_urls','enabled','auto_research','interval_hours','freshness_days','dataset_id','area_id']);
    if(!Array.isArray(v.seed_urls)||v.seed_urls.length<1||v.seed_urls.length>12)throw new AppError('invalid_input','维护源URL须提供1至12个。');
    for(const key of ['enabled','auto_research'])if(v[key]!==undefined&&typeof v[key]!=='boolean')throw new AppError('invalid_input','维护开关必须是boolean。');
    const record:WatchInput={name:string(v.name,'name',200,true),region:string(v.region,'region',200,true),objective:string(v.objective,'objective',4000,true),seed_urls:[...new Set(v.seed_urls.map(officialSourceUrl))],enabled:v.enabled===true,auto_research:v.auto_research===true,interval_hours:integer(v.interval_hours,'interval_hours',24,1,168),freshness_days:integer(v.freshness_days,'freshness_days',7,1,90),dataset_id:v.dataset_id?id(v.dataset_id,'dataset_id'):null,area_id:v.area_id?id(v.area_id,'area_id'):null};
    return this.store.saveWatch(record,watchId?id(watchId,'watch_id'):undefined);
  }
  async requestCheck(principal:Principal|null,watchId:string){this.requireAdmin(principal);await this.store.requestCheck(id(watchId,'watch_id'));void this.kick();return{queued:true,notice:'按来源巡检日预算执行；不会绕过预算或直接重复启动模型研究。'};}
}
