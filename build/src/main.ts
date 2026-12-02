import { loadConfig } from './config.js';
import { AppError } from './domain/errors.js';
function reportStartupError(error: unknown): void {
  // Our bounded messages are safe; do not print raw pg/config parsing errors or connection strings.
  if (error instanceof AppError) console.error('初始化失败 [' + error.code + ']：' + error.message);
  else console.error('应用初始化失败；请核配置、PostgreSQL和Harness说明。未输出可能带凭据的底层错误。');
}
import { Repository } from './storage/repository.js';
import { createHarnessAdapter } from './harness/index.js';
import { ResearchService } from './domain/research-service.js';
import { PolicyService } from './domain/policy-service.js';
import { GeographyRepository } from './storage/geography.js';
import { AreaService } from './domain/area-service.js';
import { createHttpServer } from './http.js';
import { MaintenanceRepository } from './maintenance/repository.js';
import { MaintenanceService } from './maintenance/service.js';
import {ArchiveStore}from'./maintenance/archive.js';
import{PublicReviewDeclarationStore}from'./maintenance/review-declarations.js';

async function main(): Promise<void> {
  const config = await loadConfig();
  const repository = new Repository(config.database);
  const harness = createHarnessAdapter(config.harness);
  const geography = new GeographyRepository(repository);
  const research = new ResearchService(repository, harness, config, region => geography.researchContext(region));
  const maintenanceRepository = new MaintenanceRepository(repository);
  const declarations=new PublicReviewDeclarationStore(repository);
  const maintenance = new MaintenanceService(maintenanceRepository, repository, research, config.maintenance,undefined,new ArchiveStore(repository),declarations);
  const policies = new PolicyService(repository, maintenanceRepository,undefined,declarations);
  const areas = new AreaService(geography);
  const server = createHttpServer({ config, repository, research, policies, areas, maintenance });
  let closing = false;
  let shutdownPromise: Promise<void> | null = null;
  let startup: Promise<void> = Promise.resolve();
  const shutdown = (exitCode: number): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    closing = true;
    server.beginShutdown();
    research.stopAccepting();
    shutdownPromise = (async () => {
      // A signal during migrations/lock acquisition must not close a pool still being initialized.
      await startup.catch(() => undefined);
      const closed = server.listening ? new Promise<void>(resolve => { server.close(() => resolve()); server.closeIdleConnections(); }) : Promise.resolve();
      await server.waitForHandlers();
      await maintenance.stop();
      try { await research.stop(); } catch {
        console.error('原生Harness进程关闭未确认；HTTP已停止，未主动关闭PostgreSQL或释放仍持有的运行锁。锁若已丢失则无法保证排他，原生状态仍未知；确认进程结束后可再次请求正常关闭。');
        server.closeAllConnections();
        await closed;
        process.exitCode = 1;
        shutdownPromise = null;
        return;
      }
      try { await repository.close(); } catch { console.error('PostgreSQL连接关闭未确认。'); }
      server.closeAllConnections();
      await closed;
      process.exitCode = exitCode;
    })();
    return shutdownPromise;
  };
  process.on('SIGINT', () => { void shutdown(0); });
  process.on('SIGTERM', () => { void shutdown(0); });
  startup = (async () => {
    await repository.initialize();
    if (closing) return;
    await repository.acquireRuntimeLock(() => {
      console.error('PostgreSQL执行归属连接已丢失，停止受理及调度；原生任务是否停稳需另核。');
      void shutdown(1);
    });
    if (closing) return;
    await research.start();
    await maintenance.start();
    if (closing) return;
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => { server.off('listening', onListening); reject(error); };
      const onListening = () => { server.off('error', onError); resolve(); };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(config.port, config.host);
    });
    if (closing) return;
    server.on('error', () => { console.error('HTTP服务发生监听错误。'); void shutdown(1); });
    console.log('Policy Harness HTTP service listening at ' + config.host + ':' + config.port + ' (PostgreSQL)');
  })();
  try { await startup; }
  catch (error) { reportStartupError(error); await shutdown(1); }
  if (closing && shutdownPromise) await shutdownPromise;
}
main().catch(error => { reportStartupError(error); process.exitCode = 1; });
