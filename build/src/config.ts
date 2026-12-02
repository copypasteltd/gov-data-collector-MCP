import { access, mkdir, readFile, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './domain/errors.js';
import { integer, object, string } from './domain/validation.js';
import type { Limits } from './domain/types.js';
import type { HarnessOptions } from './harness/index.js';
import type { DatabaseOptions } from './storage/repository.js';
import { DEFAULT_MAINTENANCE, type MaintenanceConfig } from './maintenance/types.js';
export interface ApiKeyConfig { user_id: string; digest: string; admin: boolean }
export interface AppConfig {
  root: string; host: string; port: number; publicBaseUrl: string | null; database: DatabaseOptions; researchDir: string; webDir: string;
  anonymousPublicRead: boolean; apiKeys: ApiKeyConfig[]; defaults: Limits; ceilings: Limits;
  pollIntervalMs: number; harness: HarnessOptions; maintenance: MaintenanceConfig; admission?: {max_pending_per_user:number;max_research_per_day:number};
}
export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function configObject(value: unknown, name: string, allowed: readonly string[]): Record<string, unknown> {
  const parsed = object(value, name);
  const unknown = Object.keys(parsed).filter(field => !allowed.includes(field));
  if (unknown.length) throw new AppError('invalid_input', name + '包含不支持的字段（请检查拼写）：' + unknown.slice(0, 8).map(field => JSON.stringify(field.slice(0, 80))).join(', ') + '。');
  return parsed;
}
function localPath(root: string, value: unknown, fallback: string): string {
  const s = string(value, 'path', 3000) || fallback;
  if (/[\x00-\x1f\x7f]/.test(s)) throw new AppError('invalid_input', '本地路径不能包含控制字符。');
  return resolve(root, s);
}
async function readableLocalFile(root: string, value: string, name: string): Promise<string> {
  const path = localPath(root, value, '');
  try {
    if (!(await stat(path)).isFile()) throw new Error();
    await access(path, constants.R_OK);
  }
  catch { throw new AppError('runtime_unavailable', name + '必须是已存在且可读取的本地文件。', 503); }
  return path;
}
function finiteBoolean(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new AppError('invalid_input', '配置开关必须为boolean。');
  return value;
}
export async function loadConfig(): Promise<AppConfig> {
  const root = projectRoot;
  const configFile = resolve(root, process.env.POLICY_CONFIG ?? 'config/local.json');
  let data: Record<string, unknown>;
  try { data = configObject(JSON.parse(await readFile(configFile, 'utf8')), 'config', ['server', 'database', 'paths', 'api_keys', 'defaults', 'ceilings', 'harness', 'maintenance']); }
  catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof SyntaxError) throw new AppError('invalid_input', '配置必须是有效JSON；未输出可能包含凭据的原文。');
    throw new AppError('runtime_unavailable', '未能读取配置。请先根据config/example.json建立本地配置，未自动读取其他DSH凭据。', 503);
  }
  const server = configObject(data.server === undefined ? {} : data.server, 'server', ['host', 'port', 'public_base_url', 'anonymous_public_read', 'poll_interval_ms', 'max_pending_per_user', 'max_research_per_day']);
  const paths = object(data.paths === undefined ? {} : data.paths, 'paths');
  if ('database' in paths) throw new AppError('invalid_input', 'paths.database文件数据库配置已移除，请配置database.connection_env。');
  configObject(paths, 'paths', ['research_dir']);
  const db = configObject(data.database, 'database', ['connection_env', 'pool_max', 'connection_timeout_ms', 'idle_timeout_ms', 'statement_timeout_ms', 'application_name']);
  const connectionEnv = string(db.connection_env, 'database.connection_env', 200, true);
  if (!/^[A-Z_][A-Z0-9_]*$/.test(connectionEnv)) throw new AppError('invalid_input', 'database.connection_env必须是环境变量名。');
  const connectionString = process.env[connectionEnv];
  if (!connectionString) throw new AppError('runtime_unavailable', 'PostgreSQL连接环境变量未配置。', 503);
  try { const url = new URL(connectionString); if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) throw new Error(); } catch { throw new AppError('invalid_input', '数据库连接必须为有效PostgreSQL连接地址。'); }
  const database: DatabaseOptions = { connectionString, max: integer(db.pool_max, 'database.pool_max', 8, 2, 64), connectionTimeoutMs: integer(db.connection_timeout_ms, 'database.connection_timeout_ms', 5000, 500, 120000), idleTimeoutMs: integer(db.idle_timeout_ms, 'database.idle_timeout_ms', 30000, 1000, 600000), statementTimeoutMs: integer(db.statement_timeout_ms, 'database.statement_timeout_ms', 15000, 1000, 600000), applicationName: string(db.application_name, 'database.application_name', 100) || 'policy-harness' };
  const defaults = configObject(data.defaults === undefined ? {} : data.defaults, 'defaults', ['max_runtime_seconds', 'max_turns']);
  const ceilings = configObject(data.ceilings === undefined ? {} : data.ceilings, 'ceilings', ['max_runtime_seconds', 'max_turns']);
  const upper: Limits = { max_runtime_seconds: integer(ceilings.max_runtime_seconds, 'max_runtime_seconds', 3600, 30, 86400), max_turns: integer(ceilings.max_turns, 'max_turns', 100, 1, 1000) };
  const normal: Limits = { max_runtime_seconds: integer(defaults.max_runtime_seconds, 'max_runtime_seconds', 900, 30, upper.max_runtime_seconds), max_turns: integer(defaults.max_turns, 'max_turns', 30, 1, upper.max_turns) };
  const keys: ApiKeyConfig[] = [];
  if (data.api_keys !== undefined && !Array.isArray(data.api_keys)) throw new AppError('invalid_input', 'api_keys必须是数组。');
  for (const entry of (data.api_keys ?? []) as unknown[]) {
    const v = configObject(entry, 'api_key', ['user_id', 'key_env', 'key_sha256', 'admin']);
    const userId = string(v.user_id, 'user_id', 100, true);
    if (!/^[a-zA-Z0-9_-]+$/.test(userId)) throw new AppError('invalid_input', 'user_id格式不正确。');
    const envName = string(v.key_env, 'key_env', 200);
    const configuredDigest = string(v.key_sha256, 'key_sha256', 64);
    if ((envName ? 1 : 0) + (configuredDigest ? 1 : 0) !== 1) throw new AppError('invalid_input', '每个Key配置必须且只能指定key_env或key_sha256。');
    let digest = configuredDigest;
    if (envName) {
      if (!/^[A-Z_][A-Z0-9_]*$/.test(envName)) throw new AppError('invalid_input', 'key_env格式不正确。');
      const secret = process.env[envName];
      if (!secret || secret.length < 20 || secret.length > 1000 || /[\x00-\x20\x7f]/.test(secret)) throw new AppError('runtime_unavailable', '配置的API Key环境变量必须为20至1000字符且不能含空白或控制字符。', 503);
      digest = createHash('sha256').update(secret).digest('hex');
    }
    if (!/^[0-9a-fA-F]{64}$/.test(digest)) throw new AppError('invalid_input', 'key_sha256必须为SHA-256摘要。');
    if (keys.some(k => k.digest === digest.toLowerCase())) throw new AppError('invalid_input', 'API Key配置重复。');
    keys.push({ user_id: userId, digest: digest.toLowerCase(), admin: finiteBoolean(v.admin, false) });
  }
  const h = configObject(data.harness === undefined ? {} : data.harness, 'harness', ['kind', 'command', 'args', 'cwd', 'profileDir', 'sessionDir', 'env', 'env_from', 'requestTimeoutMs', 'startTimeoutMs', 'initialize']);
  if (h.kind !== undefined && h.kind !== 'jsonrpc-stdio') throw new AppError('invalid_input', 'harness.kind只支持jsonrpc-stdio。');
  const env = object(h.env === undefined ? {} : h.env, 'harness.env');
  const envValues: Record<string, string | undefined> = Object.create(null);
  for (const [name, value] of Object.entries(env)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || ['DSH_HOME', 'DSH_AGENTS_HOME'].includes(name.toUpperCase())) throw new AppError('invalid_input', 'harness.env必须为有效环境变量名；原生home由profileDir统一管理。');
    envValues[name] = string(value, 'harness.env', 10000);
  }
  const inheritedNames = h.env_from === undefined ? [] : h.env_from;
  if (!Array.isArray(inheritedNames) || inheritedNames.length > 20 || inheritedNames.some(name => typeof name !== 'string' || !/^[A-Z_][A-Z0-9_]*$/.test(name) || ['DSH_HOME', 'DSH_AGENTS_HOME'].includes(name))) throw new AppError('invalid_input', 'harness.env_from必须是明确的环境变量名称数组。');
  for (const name of inheritedNames as string[]) {
    if (Object.hasOwn(envValues, name)) throw new AppError('invalid_input', 'harness.env和env_from不应重复指定变量。');
    const value = process.env[name];
    if (!value || value.length > 10000 || value.includes('\0')) throw new AppError('runtime_unavailable', '显式允许的Harness环境变量未设置或无效。', 503);
    envValues[name] = value;
  }
  if (h.args !== undefined && (!Array.isArray(h.args) || h.args.length > 64 || h.args.some(a => typeof a !== 'string' || !a.trim() || a.length > 3000 || /[\x00-\x1f\x7f]/.test(a)))) throw new AppError('invalid_input', 'harness.args必须是有界、非空且无控制字符的字符串数组。');
  const harnessCommand = string(h.command, 'harness.command', 3000);
  if (/[\x00-\x1f\x7f]/.test(harnessCommand)) throw new AppError('invalid_input', 'harness.command不能包含控制字符。');
  const harnessArgs = [...(h.args ?? []) as string[]];
  const harnessCwd = localPath(root, h.cwd, 'runtime');
  const profileDir = localPath(root, h.profileDir, 'runtime/profile');
  const expectedSessionDir = resolve(profileDir, 'sessions');
  const sessionDir = localPath(root, h.sessionDir, expectedSessionDir);
  const samePath = process.platform === 'win32' ? sessionDir.toLowerCase() === expectedSessionDir.toLowerCase() : sessionDir === expectedSessionDir;
  if (!samePath) throw new AppError('invalid_input', 'harness.sessionDir必须与profileDir/sessions一致；此字段不会改写原生会话存储配置。');
  if (harnessCommand) {
    // Native launcher options must precede all app arguments; only a Node entry file may precede them.
    const profiles = harnessArgs.flatMap((arg, index) => arg === '--profile' ? [index] : []);
    const profileIndex = profiles[0] ?? -1;
    if (profiles.length !== 1 || profileIndex > 1 || harnessArgs[profileIndex + 1] !== 'sdk' || harnessArgs.some(arg => arg.startsWith('--profile=')) || (profileIndex === 1 && harnessArgs[0]!.startsWith('-'))) throw new AppError('invalid_input', '本服务要求唯一的--profile sdk；仅可在此前放置本地入口脚本，之后放置--patch路径对。不接受其他app参数或--profile=；模型路由由initialize指定。');
    if (profileIndex === 1) harnessArgs[0] = await readableLocalFile(harnessCwd, harnessArgs[0]!, 'harness入口脚本');
    for (let index = profileIndex + 2; index < harnessArgs.length; index += 2) {
      if (harnessArgs[index] !== '--patch' || !harnessArgs[index + 1] || harnessArgs[index + 1]!.startsWith('-')) throw new AppError('invalid_input', 'harness.args在--profile sdk之后只接受--patch <本地文件>。');
      harnessArgs[index + 1] = await readableLocalFile(harnessCwd, harnessArgs[index + 1]!, 'harness补丁');
    }
    harnessArgs.push('--patch', await readableLocalFile(root, 'runtime/policy.patch.yml', '项目原生安全补丁'));
  } else if (harnessArgs.length) throw new AppError('invalid_input', '配置harness.args时必须同时指定harness.command。');
  const initialize = h.initialize === undefined ? undefined : configObject(h.initialize, 'harness.initialize', ['provider', 'model', 'reasoningEffort', 'maxTokens', 'approvalRequests', 'userQuestions']);
  let init: HarnessOptions['initialize'];
  if (initialize) {
    init = { provider: string(initialize.provider, 'provider', 150, true), model: string(initialize.model, 'model', 150, true) };
    if (initialize.reasoningEffort !== undefined) init.reasoningEffort = string(initialize.reasoningEffort, 'reasoningEffort', 100, true);
    if (initialize.maxTokens !== undefined) init.maxTokens = integer(initialize.maxTokens, 'maxTokens', 8192, 1, 1000000);
    if (initialize.approvalRequests !== undefined) init.approvalRequests = finiteBoolean(initialize.approvalRequests, false);
    if (initialize.userQuestions !== undefined) init.userQuestions = finiteBoolean(initialize.userQuestions, true);
  }
  const publicBaseUrl = string(server.public_base_url, 'public_base_url', 1000) || null;
  if (publicBaseUrl) {
    try { const url = new URL(publicBaseUrl); if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) throw new Error(); }
    catch { throw new AppError('invalid_input', 'public_base_url必须是有效HTTP(S)入口基址，不能含凭据、查询或片段。'); }
  }
  const m = configObject(data.maintenance === undefined ? {} : data.maintenance, 'maintenance', Object.keys(DEFAULT_MAINTENANCE));
  const maintenance: MaintenanceConfig = {
    enabled: finiteBoolean(m.enabled,false), owner_user_id: string(m.owner_user_id,'maintenance.owner_user_id',100)||'owner',
    auto_research:finiteBoolean(m.auto_research,false), poll_interval_ms:integer(m.poll_interval_ms,'maintenance.poll_interval_ms',60000,10000,3600000),
    max_checks_per_cycle:integer(m.max_checks_per_cycle,'maintenance.max_checks_per_cycle',4,1,20),max_checks_per_day:integer(m.max_checks_per_day,'maintenance.max_checks_per_day',120,1,2000),
    max_research_per_day:integer(m.max_research_per_day,'maintenance.max_research_per_day',2,0,20),max_pending_reviews:integer(m.max_pending_reviews,'maintenance.max_pending_reviews',10,1,100),
    max_discovered_per_watch:integer(m.max_discovered_per_watch,'maintenance.max_discovered_per_watch',30,0,200),research_max_runtime_seconds:integer(m.research_max_runtime_seconds,'maintenance.research_max_runtime_seconds',300,30,upper.max_runtime_seconds),
    refresh_days:integer(m.refresh_days,'maintenance.refresh_days',7,1,365), research_max_turns:normal.max_turns,
    archive_enabled:finiteBoolean(m.archive_enabled,true),archive_max_total_bytes:integer(m.archive_max_total_bytes,'maintenance.archive_max_total_bytes',67108864,1,268435456),archive_max_versions_per_source:integer(m.archive_max_versions_per_source,'maintenance.archive_max_versions_per_source',2,1,10),archive_max_document_bytes:integer(m.archive_max_document_bytes,'maintenance.archive_max_document_bytes',3145728,1,3145728)
  };
  if (maintenance.enabled && !keys.some(key=>key.user_id===maintenance.owner_user_id&&key.admin)) throw new AppError('invalid_input','持续维护须指定已有admin拥有者，不能借用普通用户归属。');
  const config: AppConfig = {
    root, host: string(server.host, 'host', 200) || '127.0.0.1', port: integer(server.port, 'port', 8790, 1024, 65535), publicBaseUrl,
    database, researchDir: localPath(root, paths.research_dir, 'research'), webDir: resolve(root, 'web'),
    anonymousPublicRead: finiteBoolean(server.anonymous_public_read, true), apiKeys: keys, defaults: normal, ceilings: upper, maintenance,
    admission:{max_pending_per_user:integer(server.max_pending_per_user,'server.max_pending_per_user',10,1,100),max_research_per_day:integer(server.max_research_per_day,'server.max_research_per_day',20,1,1000)},
    pollIntervalMs: integer(server.poll_interval_ms, 'poll_interval_ms', 2500, 1000, 60000),
    harness: { workspaceRoot: localPath(root, paths.research_dir, 'research'), kind: 'jsonrpc-stdio', command: harnessCommand, args: harnessArgs, cwd: harnessCwd, profileDir, sessionDir, env: envValues, requestTimeoutMs: integer(h.requestTimeoutMs, 'requestTimeoutMs', 30000, 1000, 300000), startTimeoutMs: integer(h.startTimeoutMs, 'startTimeoutMs', 30000, 1000, 300000), initialize: init }
  };
  await mkdir(config.researchDir, { recursive: true });
  return config;
}
