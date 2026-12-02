import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type {
  HarnessAdapter,
  HarnessEvent,
  HarnessObservation,
  Limits,
  Question,
  RuntimeInfo,
} from '../domain/types.js';
import { AppError } from '../domain/errors.js';

/** The process-level model route sent in the native SDK initialize handshake. */
export interface HarnessInitializeOptions {
  provider?: string;
  model?: string;
  reasoningEffort?: string;
  maxTokens?: number;
  approvalRequests?: boolean;
  userQuestions?: boolean;
}

/** Configuration for one project-owned DeepSeek Harness SDK runtime. */
export interface HarnessOptions {
  /** The only supported transport in this adapter. */
  kind?: 'jsonrpc-stdio';
  /** Executable entry, for example a separately installed dsh launcher. */
  command?: string;
  /** Arguments are passed verbatim; the adapter does not discover or rewrite them. */
  args?: readonly string[];
  /** Child-process working directory and default SDK initialize cwd. */
  cwd?: string;
  /** Shared native session header cwd, covering all per-research directories. */
  workspaceRoot?: string;
  /** Explicit project-owned DSH_HOME. Never defaults to the user's current DSH home. */
  profileDir?: string;
  /** Expected native session root. Configure non-default roots with a native --patch; no private env is invented. */
  sessionDir?: string;
  /** Explicit non-secret environment overrides. Credential values are never copied from the parent. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Control-request timeout. Native session/wait is a single long-lived waiter without this deadline. */
  requestTimeoutMs?: number;
  /** Timeout for the initial process initialize handshake. */
  startTimeoutMs?: number;
  /** Native SDK initialize parameters. */
  initialize?: HarnessInitializeOptions;
}

type JsonRpcId = string | number;

type SessionState = HarnessObservation['state'];

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

interface PendingQuestion {
  requestId: JsonRpcId;
  sessionId: string;
  sourceQuestions: NativeQuestion[];
  question: Question;
  settled: boolean;
}

interface SessionRuntime {
  sessionId: string;
  researchId: string;
  workdir: string;
  resultFile?: string;
  events: HarnessEvent[];
  nextSequence: number;
  state: SessionState;
  stage: string;
  message?: string;
  question?: Question | null;
  promptAccepted: boolean;
  resumed: boolean;
  lastTurnReason?: string;
  rawOutput: string;
  promptStarted: boolean;
  waitStarted: boolean;
  createConfirmed: boolean;
  terminal: boolean;
}

interface NativeQuestion {
  id: string;
  question: string;
  detail?: string;
  options: string[];
  multiSelect: boolean;
  intent?: string;
}

class JsonRpcRemoteError extends Error {
  constructor(readonly wireCode: number | undefined, message: string) {
    super(message);
    this.name = 'JsonRpcRemoteError';
  }
}

class JsonRpcTimeoutError extends Error {
  constructor(readonly method: string, readonly timeoutMs: number) {
    super('JSON-RPC request timed out: ' + method);
    this.name = 'JsonRpcTimeoutError';
  }
}

/** Minimal newline JSON-RPC client matching dsh-sdk-protocol framing semantics. */
class JsonRpcPeer {
  private readonly pending = new Map<string, PendingRpc>();
  private failure?: Error;

  constructor(private readonly output: NodeJS.WritableStream) {}

  request(method: string, params: Record<string, unknown> | undefined, timeoutMs: number): Promise<unknown> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    const id = 'req_' + randomUUID().replaceAll('-', '');
    const frame: Record<string, unknown> = { jsonrpc: '2.0', id, method };
    if (params !== undefined) frame.params = params;
    return new Promise<unknown>((resolvePromise, rejectPromise) => {
      let settled = false;
      const settle = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        fn();
      };
      const pending: PendingRpc = {
        resolve: value => settle(() => {
          if (pending.timer !== undefined) clearTimeout(pending.timer);
          resolvePromise(value);
        }),
        reject: error => settle(() => {
          if (pending.timer !== undefined) clearTimeout(pending.timer);
          rejectPromise(error);
        }),
      };
      if (timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          this.pending.delete(id);
          pending.reject(new JsonRpcTimeoutError(method, timeoutMs));
        }, timeoutMs);
      }
      this.pending.set(id, pending);
      try {
        this.write(frame);
      } catch (error) {
        this.pending.delete(id);
        pending.reject(asError(error));
      }
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    const frame: Record<string, unknown> = { jsonrpc: '2.0', method };
    if (params !== undefined) frame.params = params;
    this.write(frame);
  }

  respond(id: JsonRpcId, result: unknown): void {
    this.write({ jsonrpc: '2.0', id, result });
  }

  /** Wait for the pipe write callback, not a synthetic acknowledgement from the native question. */
  respondConfirmed(id: JsonRpcId, result: unknown, timeoutMs: number): Promise<void> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    return new Promise<void>((resolvePromise, rejectPromise) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return; settled = true;
        rejectPromise(new JsonRpcTimeoutError('user-question answer write', timeoutMs));
      }, timeoutMs);
      const done = (error?: Error | null): void => {
        if (settled) return; settled = true; clearTimeout(timer);
        if (error) { this.close(error); rejectPromise(error); }
        else if (this.failure !== undefined) rejectPromise(this.failure);
        else resolvePromise();
      };
      try { this.output.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n', done); }
      catch (error) { done(asError(error)); }
    });
  }

  respondError(id: JsonRpcId, code: number, message: string): void {
    this.write({ jsonrpc: '2.0', id, error: { code, message } });
  }

  resolveResponse(frame: Record<string, unknown>): void {
    const id = frame.id;
    if (typeof id !== 'string' && typeof id !== 'number') return;
    const key = String(id);
    const pending = this.pending.get(key);
    if (pending === undefined) return;
    this.pending.delete(key);
    if (frame.error !== null && typeof frame.error === 'object') {
      const error = frame.error as Record<string, unknown>;
      pending.reject(new JsonRpcRemoteError(typeof error.code === 'number' ? error.code : undefined, typeof error.message === 'string' ? error.message : 'JSON-RPC error'));
      return;
    }
    if (!Object.hasOwn(frame, 'result')) {
      pending.reject(new Error('JSON-RPC response omitted result'));
      return;
    }
    pending.resolve(frame.result);
  }

  close(reason: Error): void {
    this.failure ??= reason;
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const item of pending) item.reject(this.failure);
  }

  private write(frame: Record<string, unknown>): void {
    if (this.failure !== undefined) throw this.failure;
    const line = JSON.stringify(frame) + '\n';
    try {
      this.output.write(line, (error?: Error | null) => { if (error) this.close(error); });
    } catch (error) {
      const failure = asError(error);
      this.close(failure);
      throw failure;
    }
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function runtimeUnavailable(message: string): AppError {
  return new AppError('runtime_unavailable', message, 503);
}

function invalidState(message: string): AppError {
  return new AppError('invalid_state', message, 409);
}

function textFrom(value: unknown, depth = 0): string {
  if (depth > 8 || value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(item => textFrom(item, depth + 1)).filter(Boolean).join('');
  if (typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  if (typeof record.type === 'string' && record.type !== 'text' && record.type !== 'assistant') return '';
  if (typeof record.text === 'string') return record.text;
  if (record.content !== undefined) return textFrom(record.content, depth + 1);
  if (record.message !== undefined) return textFrom(record.message, depth + 1);
  if (record.blocks !== undefined) return textFrom(record.blocks, depth + 1);
  return '';
}

function nativeEventSummary(type: string, data: unknown): string {
  if (type === 'turn/end' && data !== null && typeof data === 'object') {
    const reason = (data as Record<string, unknown>).reason;
    if (reason !== null && typeof reason === 'object' && typeof (reason as Record<string, unknown>).kind === 'string') {
      return 'turn ended: ' + String((reason as Record<string, unknown>).kind);
    }
  }
  if (type === 'assistant/message') {
    const text = textFrom(data);
    if (text.length > 0) return text.slice(0, 1000);
  }
  if (type === 'tool/call' && data !== null && typeof data === 'object') {
    const name = (data as Record<string, unknown>).name;
    if (typeof name === 'string') return 'tool call: ' + name;
  }
  return type;
}

function nativeSessionId(researchId: string): string {
  return 'policy-research-' + createHash('sha256').update(researchId).digest('hex');
}

/**
 * Thin adapter over the shipped Harness SDK JSON-RPC server. It owns only the
 * child process, wire framing, lifecycle bookkeeping, and native output;
 * all model/tool/agent behavior stays inside the native Harness runtime.
 */
export class DeepSeekHarnessAdapter implements HarnessAdapter {
  private readonly sessions = new Map<string, SessionRuntime>();
  private readonly questions = new Map<string, PendingQuestion>();
  private readonly recoveries = new Map<string, Promise<SessionRuntime>>();
  private readonly supplementStarted = new Set<string>();
  private readonly stdoutDecoder = new StringDecoder('utf8');
  private readonly requestTimeoutMs: number;
  private readonly startTimeoutMs: number;
  private readonly options: HarnessOptions;
  private process?: ChildProcessWithoutNullStreams;
  private peer?: JsonRpcPeer;
  private stdoutBuffer = '';
  private stderrBuffer = '';
  private runtimeFailure?: Error;
  private runtimeVersion?: string;
  private startPromise?: Promise<void>;
  private closePromise?: Promise<void>;
  private childClosePromise?: Promise<void>;
  private childClosed = false;
  private shutdownRequested = false;
  private runtimeAttempted = false;
  private closed = false;

  constructor(options: HarnessOptions) {
    this.options = { ...options, kind: options.kind ?? 'jsonrpc-stdio' };
    this.requestTimeoutMs = positiveOr(options.requestTimeoutMs, 30_000);
    this.startTimeoutMs = positiveOr(options.startTimeoutMs, 15_000);
  }

  info(): RuntimeInfo {
    const configured = this.options.kind === 'jsonrpc-stdio' && typeof this.options.command === 'string'
      && this.options.command.trim().length > 0;
    let message: string;
    if (!configured) {
      message = '未配置独立Harness stdio command；createSession将返回runtime_unavailable。';
    } else if (this.runtimeFailure !== undefined) {
      message = 'Harness运行时不可用；不会自动重试或重复提交。';
    } else if (this.closed) {
      message = '独立Harness通道已关闭。';
    } else if (this.runtimeVersion) {
      message = '独立Harness原生SDK握手已完成；这不保证每个来源或附件可读取。单会话cancel、硬max_turns与硬费用封顶仍不支持。';
    } else {
      message = '独立Harness配置已提供，将在首个研究时启动握手；未把配置存在当作模型/检索已验证。单会话cancel与硬max_turns仍不支持。';
    }
    return {
      kind: 'deepseek-harness',
      state: this.closed ? 'closed' : !configured ? 'unconfigured' : this.runtimeFailure ? 'unavailable' : this.runtimeVersion ? 'ready' : 'not_started',
      configured,
      supports_reply: this.options.initialize?.userQuestions !== false,
      supports_cancel: false,
      supports_max_turns: false,
      version: this.runtimeVersion ?? null,
      message,
    };
  }

  async createSession(input: { researchId: string; workdir: string }): Promise<{ sessionId: string }> {
    if (!this.isConfigured()) throw runtimeUnavailable('DeepSeek Harness command未配置。');
    if (this.closed) throw runtimeUnavailable('Harness adapter已关闭。');
    const sessionId = nativeSessionId(input.researchId);
    const workdir = resolve(input.workdir);
    const existing = this.sessions.get(sessionId);
    if (existing !== undefined) {
      if (existing.workdir !== workdir) throw invalidState('同一researchId已绑定不同Harness工作目录。');
      if (!existing.createConfirmed) throw runtimeUnavailable('原会话创建结果不确定；禁止重试创建。');
      return { sessionId };
    }
    await this.ensureRuntime(workdir);
    // A new queued research starts only after the previous terminal state was saved by the service.
    // Reclaim this observer's buffers, not native Session state (the wire has no session-close API).
    for (const [previousId, previous] of this.sessions) if (previousId !== sessionId && previous.terminal) {
      this.sessions.delete(previousId); this.recoveries.delete(previousId);
      for (const [questionId, question] of this.questions) if (question.sessionId === previousId) this.questions.delete(questionId);
    }
    if (this.sessions.has(sessionId)) throw runtimeUnavailable('同一researchId的原生会话正由另一个调用创建；未重复创建。');
    const record: SessionRuntime = {
      sessionId,
      researchId: input.researchId,
      workdir,
      events: [],
      nextSequence: 1,
      state: 'unknown',
      stage: 'session_creating',
      promptAccepted: false,
      resumed: false,
      rawOutput: '',
      promptStarted: false,
      waitStarted: false,
      createConfirmed: false,
      terminal: false,
    };
    this.sessions.set(sessionId, record);
    try {
      const response = asRecord(await this.rpc().request('session/working-directory/set', { sessionId, path: workdir }, this.requestTimeoutMs));
      if (typeof response.cwd !== 'string' || resolve(response.cwd) !== workdir) throw new Error('native working directory mismatch');
      record.createConfirmed = true;
      record.stage = 'session_ready';
      record.message = 'native SDK session ready';
      this.addEvent(record, 'session_ready', 'native session working directory configured');
      return { sessionId };
    } catch (error) {
      record.stage = 'session_create_unknown';
      record.message = 'native session creation outcome is uncertain; it will not be retried';
      this.addEvent(record, 'session_create_unknown', record.message);
      throw runtimeUnavailable('Harness会话创建失败或结果不确定；未重复创建。');
    }
  }

  async submit(input: { sessionId: string; prompt: string; resultFile: string; limits: Limits }): Promise<void> {
    const record = this.session(input.sessionId);
    if (record.promptStarted) throw invalidState('该Harness session已经提交过研究，拒绝重复submit。');
    if (!record.createConfirmed || this.closed) throw runtimeUnavailable('Harness session未确认就绪或adapter已关闭。');
    if (input.prompt.trim().length === 0) throw new AppError('invalid_input', '研究prompt不能为空。');
    if (this.runtimeFailure !== undefined) throw runtimeUnavailable('Harness运行时不可用，未重复submit。');
    record.promptStarted = true;
    record.resultFile = resolve(record.workdir, input.resultFile);
    record.state = 'running';
    record.stage = 'submit_started';
    record.message = 'submitting native SDK prompt';
    this.addEvent(record, 'submit_started', 'native session/prompt request started');
    this.addEvent(record, 'limits', 'max_turns is not enforced by the native SDK protocol; max_runtime_seconds is host metadata only');
    try {
      const result = await this.rpc().request('session/prompt', {
        sessionId: input.sessionId,
        contentBlocks: [{ type: 'text', text: input.prompt }],
      }, this.requestTimeoutMs);
      const receipt = asRecord(result);
      if (typeof receipt.messageId !== 'string' || receipt.messageId.length === 0) throw new Error('native prompt receipt missing messageId');
      const messageId = receipt.messageId;
      record.promptAccepted = true;
      record.stage = 'prompt_accepted';
      record.message = 'native prompt accepted: ' + messageId;
      this.addEvent(record, 'prompt_accepted', record.message);
      this.startWait(record);
    } catch (error) {
      record.state = 'unknown';
      record.stage = 'submit_unknown';
      record.message = 'prompt submission outcome is uncertain; it will not be retried';
      this.addEvent(record, 'submit_unknown', record.message);
      throw runtimeUnavailable('Harness提示词提交失败或结果不确定；未重复submit。');
    }
  }

  /** One service-authorized evidence turn in the original completed native Session. */
  async supplementEvidence(input: {
    sessionId: string; researchId: string; workdir: string; prompt: string; limits: Limits; afterSequence?: number;
  }): Promise<void> {
    // Validate identity before runtime startup or any native I/O. A fresh adapter
    // trusts the service's persisted research/workdir binding and eligibility gate.
    if (typeof input.sessionId !== 'string' || !/^policy-research-[0-9a-f]{64}$/.test(input.sessionId)
      || typeof input.researchId !== 'string' || input.researchId.length === 0
      || input.sessionId !== nativeSessionId(input.researchId)) {
      throw invalidState('补证只能使用该researchId的原生Harness session。');
    }
    if (typeof input.prompt !== 'string' || input.prompt.trim().length === 0 || input.prompt.length > 200_000) {
      throw new AppError('invalid_input', '补证prompt不能为空且不能超过200000字符。');
    }
    if (typeof input.workdir !== 'string' || input.workdir.trim().length === 0 || input.workdir.includes('\0')) {
      throw new AppError('invalid_input', '补证工作目录无效。');
    }
    if (input.afterSequence !== undefined && (!Number.isSafeInteger(input.afterSequence)
      || input.afterSequence < 0 || input.afterSequence >= Number.MAX_SAFE_INTEGER)) {
      throw new AppError('invalid_input', '补证事件游标无效。');
    }
    const workdir = resolve(input.workdir);
    if (this.supplementStarted.has(input.sessionId)) throw invalidState('该Harness session已开始过补证，禁止重试。');
    if (this.closed || !this.isConfigured()) throw runtimeUnavailable('Harness adapter未就绪，未补证。');
    const existing = this.sessions.get(input.sessionId);
    if (existing !== undefined && (existing.workdir !== workdir || !existing.terminal
      || existing.state !== 'completed' || !existing.createConfirmed || existing.waitStarted)) {
      throw invalidState('补证要求原会话已完成且工作目录完全一致。');
    }
    if ([...this.sessions.values()].some(record => record.sessionId !== input.sessionId && !record.terminal)
      || (existing === undefined && this.recoveries.has(input.sessionId))) {
      throw invalidState('已有未结束的Harness session，拒绝补证。');
    }
    // Synchronous reservation precedes every await; uncertain outcomes consume it.
    this.supplementStarted.add(input.sessionId);
    const record: SessionRuntime = existing ?? {
      sessionId: input.sessionId, researchId: input.researchId, workdir, events: [],
      nextSequence: (input.afterSequence ?? 0) + 1,
      state: 'unknown', stage: 'evidence_supplement', rawOutput: '', promptStarted: false,
      promptAccepted: false, resumed: true, waitStarted: false, createConfirmed: false, terminal: false,
    };
    record.rawOutput = '';
    record.promptStarted = false;
    record.promptAccepted = false;
    record.waitStarted = false;
    record.terminal = false;
    record.lastTurnReason = undefined;
    record.question = null;
    record.state = 'unknown';
    record.stage = 'evidence_supplement';
    record.message = 'one evidence supplement in the original native session started';
    record.resultFile = join(workdir, 'policy-result.json');
    this.sessions.set(input.sessionId, record);
    this.addEvent(record, 'evidence_supplement', record.message);
    try {
      await this.ensureRuntime(workdir);
      if (existing === undefined) {
        // Do not recoverSession/startWait here: idle restored work must not
        // satisfy a waiter before this new prompt has actually been submitted.
        const ack = await this.rpc().request('session/resume', { sessionId: input.sessionId }, this.requestTimeoutMs);
        if (ack === null || typeof ack !== 'object' || Array.isArray(ack) || Object.keys(ack).length !== 0) {
          throw new Error('native resume acknowledgement mismatch');
        }
        const response = asRecord(await this.rpc().request('session/working-directory/set', {
          sessionId: input.sessionId, path: workdir,
        }, this.requestTimeoutMs));
        if (response.cwd !== workdir) throw new Error('native working directory mismatch');
        record.createConfirmed = true;
      }
      await this.submit({ sessionId: input.sessionId, prompt: input.prompt,
        resultFile: record.resultFile, limits: input.limits });
    } catch {
      record.state = 'unknown';
      record.stage = 'evidence_supplement_unknown';
      record.message = 'evidence supplement outcome is uncertain; it will not be retried';
      this.addEvent(record, 'evidence_supplement_unknown', record.message);
      throw runtimeUnavailable('Harness补证失败或结果不确定；原会话补证机会已消耗，未重复提交。');
    }
  }

  async observe(input: { sessionId: string; afterSequence: number }): Promise<HarnessObservation> {
    const record = this.sessions.get(input.sessionId) ?? await this.recoverSession(input.sessionId, input.afterSequence);
    if (record.promptAccepted && !record.terminal && this.runtimeFailure === undefined && !this.closed) this.startWait(record);
    const after = Number.isSafeInteger(input.afterSequence) && input.afterSequence >= 0 ? input.afterSequence : 0;
    const events = record.events.filter(event => event.seq > after);
    const first = record.events[0];
    if (first !== undefined && after < first.seq - 1) events.unshift({ seq: first.seq - 1, kind: 'observer_buffer_truncated', message: 'Earlier event summaries were evicted from the bounded observer buffer; native Session history remains in native persistence.' });
    return {
      state: record.state,
      ...(record.stage.length > 0 ? { stage: record.stage } : {}),
      ...(record.message === undefined ? {} : { message: record.message }),
      events,
      next_sequence: record.nextSequence - 1,
      question: record.question ?? null,
      ...(record.rawOutput.length === 0 ? {} : { raw_output: record.rawOutput }),
    };
  }

  async reply(input: { sessionId: string; questionId: string; answer: string }): Promise<void> {
    const key = this.questions.has(input.questionId) ? input.questionId : undefined;
    const pending = key === undefined ? undefined : this.questions.get(key);
    if (pending === undefined || pending.sessionId !== input.sessionId || pending.settled) {
      throw new AppError('not_ready', '没有可回答的原生Harness问题，或问题已被运行时取消。', 409);
    }
    const answers = parseReply(pending.sourceQuestions, input.answer);
    pending.settled = true;
    this.questions.delete(input.questionId);
    try {
      await this.rpc().respondConfirmed(pending.requestId, { answers }, this.requestTimeoutMs);
    } catch (error) {
      const record = this.sessions.get(input.sessionId);
      if (record && !record.terminal) {
        this.refreshQuestion(record);
        record.state = 'unknown';
        record.stage = 'reply_uncertain';
        record.message = 'native question answer delivery uncertain; pending request is not replayed';
        this.addEvent(record, 'reply_uncertain', record.message);
      }
      throw runtimeUnavailable('Harness问题答复写入效果不确定；旧问题不再呈现为可再次答复。');
    }
    const record = this.sessions.get(input.sessionId);
    if (record !== undefined && !record.terminal && this.runtimeFailure === undefined && !this.closed) {
      this.refreshQuestion(record);
      record.state = record.question ? 'needs_input' : 'running';
      record.stage = 'question_answered';
      record.message = 'native user-question answer sent';
      this.addEvent(record, 'question_answered', 'native user-question/ask answered');
    }
  }

  async cancel(input: { sessionId: string }): Promise<{ confirmed: boolean; reason?: string }> {
    const record = this.session(input.sessionId);
    record.stage = 'cancel_unsupported';
    record.message = 'native SDK JSON-RPC has no per-session or per-prompt cancel method';
    this.addEvent(record, 'cancel_unsupported', record.message);
    return {
      confirmed: false,
      reason: 'DeepSeek Harness SDK协议未提供逐session或逐prompt取消；为避免误杀独立运行时，未关闭进程。',
    };
  }

  async close(): Promise<void> {
    if (this.closePromise !== undefined) return this.closePromise;
    const closing = this.closeRuntime();
    this.closePromise = closing;
    try { await closing; } catch (error) { if (this.closePromise === closing) this.closePromise = undefined; throw error; }
  }

  private async closeRuntime(): Promise<void> {
    this.closed = true;
    const child = this.process;
    const peer = this.peer;
    if (child === undefined) return;
    if (!this.shutdownRequested) {
      this.shutdownRequested = true;
      try { if (peer) await peer.request('shutdown', undefined, this.requestTimeoutMs); }
      catch { /* A lost RPC response is not confirmed process closure. Wait for close below. */ }
      finally {
        peer?.close(new Error('Harness adapter closing'));
        try { child.stdin.end(); } catch { /* already closed */ }
      }
    }
    if (this.childClosed) return;
    const closed = this.childClosePromise;
    if (!closed) throw runtimeUnavailable('原生进程关闭状态不可确认，未释放执行归属。');
    await new Promise<void>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => rejectPromise(runtimeUnavailable('原生进程尚未确认close；未强杀，应用必须保留执行锁。')), this.requestTimeoutMs);
      void closed.then(() => { clearTimeout(timer); resolvePromise(); });
    });
  }

  private isConfigured(): boolean {
    return this.options.kind === 'jsonrpc-stdio'
      && typeof this.options.command === 'string'
      && this.options.command.trim().length > 0;
  }

  private session(sessionId: string): SessionRuntime {
    const record = this.sessions.get(sessionId);
    if (record === undefined) throw new AppError('not_found', 'Harness session不存在。', 404);
    return record;
  }

  private rpc(): JsonRpcPeer {
    if (this.peer === undefined) throw runtimeUnavailable('Harness JSON-RPC通道尚未就绪。');
    return this.peer;
  }

  private ensureRuntime(startupCwd: string): Promise<void> {
    if (this.runtimeFailure !== undefined) return Promise.reject(runtimeUnavailable('Harness运行时不可用，未自动重试。'));
    if (this.startPromise !== undefined) return this.startPromise;
    if (this.runtimeAttempted) return Promise.reject(runtimeUnavailable('Harness启动结果不确定，未重复启动。'));
    this.runtimeAttempted = true;
    this.startPromise = this.startRuntime(startupCwd);
    return this.startPromise;
  }

  private async startRuntime(startupCwd: string): Promise<void> {
    const command = this.options.command;
    if (command === undefined || command.trim().length === 0) throw runtimeUnavailable('DeepSeek Harness command未配置。');
    const init = this.options.initialize;
    if (!init || typeof init.provider !== 'string' || init.provider.trim().length === 0 || typeof init.model !== 'string' || init.model.trim().length === 0) {
      throw runtimeUnavailable('必须显式配置Harness initialize.provider与model；不会继承当前DSH账户模型。');
    }
    const cwd = resolve(this.options.cwd ?? startupCwd);
    const profileHome = this.profileHome(cwd);
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(command, [...(this.options.args ?? [])], {
        cwd,
        env: this.childEnvironment(profileHome),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      const failure = asError(error);
      this.failRuntime(failure);
      throw runtimeUnavailable('DeepSeek Harness进程无法启动。');
    }
    this.process = child;
    this.childClosePromise = new Promise(resolvePromise => { child.once('close', () => { this.childClosed = true; resolvePromise(); }); });
    this.peer = new JsonRpcPeer(child.stdin);
    child.stdout.on('data', chunk => this.consumeStdout(chunk));
    child.stderr.on('data', chunk => this.consumeStderr(chunk));
    child.stdin.on('error', error => this.failRuntime(error));
    child.stdout.on('error', error => this.failRuntime(error));
    child.stdout.on('end', () => this.failRuntime(new Error('Harness stdout closed')));
    child.on('error', error => this.failRuntime(error));
    child.on('exit', (code, signal) => this.handleExit(code, signal));
    try {
      const response = await this.peer.request('initialize', {
        cwd: resolve(this.options.workspaceRoot ?? startupCwd),
        provider: init.provider,
        model: init.model,
        ...(init.reasoningEffort === undefined ? {} : { reasoningEffort: init.reasoningEffort }),
        ...(init.maxTokens === undefined ? {} : { maxTokens: init.maxTokens }),
        ...(init.approvalRequests === undefined ? {} : { approvalRequests: init.approvalRequests }),
        capabilities: { userQuestions: init.userQuestions !== false },
      }, this.startTimeoutMs);
      const info = asRecord(asRecord(response).serverInfo);
      if (info.name !== 'deepseek-harness-sdk-runtime' || typeof info.version !== 'string') throw new Error('Unexpected native SDK handshake');
      this.runtimeVersion = info.version;
    } catch (error) {
      const failure = asError(error);
      this.failRuntime(failure);
      throw runtimeUnavailable('DeepSeek Harness initialize握手失败或超时；未重复启动。');
    }
  }

  private profileHome(cwd: string): string {
    if (this.options.profileDir !== undefined && this.options.profileDir.trim().length > 0) {
      return resolve(this.options.profileDir);
    }
    return join(cwd, '.runtime', 'harness-home');
  }

  private childEnvironment(profileHome: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    const inheritedNames = [
      'PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP',
      'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ComSpec', 'PATHEXT',
      'LANG', 'LC_ALL',
    ];
    for (const name of inheritedNames) {
      const value = process.env[name];
      if (value !== undefined) env[name] = value;
    }
    env.DSH_HOME = profileHome;
    for (const [name, value] of Object.entries(this.options.env ?? {})) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
    // profileDir is the isolation boundary; an env override cannot redirect it to the user's home.
    env.DSH_HOME = profileHome;
    env.DSH_AGENTS_HOME = join(profileHome, 'agents');
    return env;
  }

  private consumeStdout(chunk: Buffer | string): void {
    this.stdoutBuffer += typeof chunk === 'string' ? chunk : this.stdoutDecoder.write(chunk);
    if (this.stdoutBuffer.length > 8 * 1024 * 1024) {
      this.stdoutBuffer = '';
      this.broadcast('protocol_noise', 'Harness stdout frame exceeded 8 MiB and was discarded');
      return;
    }
    for (;;) {
      const newline = this.stdoutBuffer.indexOf('\n');
      if (newline < 0) return;
      const line = this.stdoutBuffer.slice(0, newline).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      if (line.length === 0) continue;
      let frame: unknown;
      try {
        frame = JSON.parse(line);
      } catch {
        this.broadcast('protocol_noise', 'non-JSON stdout was ignored; stdout must contain JSON-RPC frames only');
        continue;
      }
      if (frame === null || typeof frame !== 'object' || Array.isArray(frame)) continue;
      const record = frame as Record<string, unknown>;
      if (record.jsonrpc !== '2.0') { this.broadcast('protocol_noise', 'non-JSON-RPC stdout object ignored'); continue; }
      const id = record.id;
      if ((typeof id === 'string' || typeof id === 'number') && typeof record.method === 'string') {
        this.handleInboundRequest(id, record.method, asRecord(record.params));
      } else if (typeof id === 'string' || typeof id === 'number') {
        this.peer?.resolveResponse(record);
      } else if (typeof record.method === 'string') {
        this.handleNotification(record.method, asRecord(record.params));
      }
    }
  }

  private consumeStderr(chunk: Buffer | string): void {
    this.stderrBuffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    if (this.stderrBuffer.length > 64 * 1024) this.stderrBuffer = this.stderrBuffer.slice(-64 * 1024);
  }

  private handleInboundRequest(id: JsonRpcId, method: string, params: Record<string, unknown>): void {
    if (method === 'user-question/ask') {
      this.acceptQuestion(id, params);
      return;
    }
    if (method === 'approval/request') {
      try {
        this.rpc().respond(id, { outcome: 'cancelled' });
      } catch {
        // The runtime will fail closed when the transport is gone.
      }
      this.broadcast('approval_rejected', 'approval/request was cancelled because no approval surface is exposed by HarnessAdapter');
      return;
    }
    try {
      this.rpc().respondError(id, -32601, 'method not found: ' + method);
    } catch {
      // Process failure is handled by the child exit path.
    }
  }

  private acceptQuestion(id: JsonRpcId, params: Record<string, unknown>): void {
    const sessionId = typeof params.sessionId === 'string' ? params.sessionId : '';
    const record = this.sessions.get(sessionId);
    const sourceQuestions = parseQuestions(params.questions);
    const text = sourceQuestions.map(item => [
      '[' + item.id + '] ' + item.question,
      item.detail ?? '',
      item.options.length ? '选项：' + item.options.join(' / ') : '',
      item.intent ? '原生意图：' + item.intent : '',
    ].filter(Boolean).join('\n')).join('\n\n')
      + (sourceQuestions.length > 1 ? '\n请在answer字符串中传入JSON：{"answers":[{"id":"原问题id","selected":[],"custom":"你的回答"}]}，逐项回答，不会复制同一答案到全部问题。' : '');
    if (record === undefined || sourceQuestions.length === 0) {
      try { this.rpc().respondError(id, -32602, 'user-question/ask payload is invalid'); } catch { /* child exit */ }
      return;
    }
    const requestId = typeof params.requestId === 'string' && params.requestId.length > 0 ? params.requestId : String(id);
    const question: Question = { question_id: requestId, text, answered: false };
    const pending: PendingQuestion = { requestId: id, sessionId, sourceQuestions, question, settled: false };
    this.questions.set(question.question_id, pending);
    this.refreshQuestion(record);
    record.state = 'needs_input';
    record.stage = 'needs_input';
    record.message = text || 'Harness requested user input';
    this.addEvent(record, 'needs_input', 'native user-question/ask received; question_id=' + question.question_id);
  }

  private handleNotification(method: string, params: Record<string, unknown>): void {
    if (method === 'session.event') {
      this.handleSessionEvent(params);
      return;
    }
    if (method === 'session.status') {
      const sessionId = typeof params.sessionId === 'string' ? params.sessionId : '';
      const record = this.sessions.get(sessionId);
      if (record === undefined) return;
      const status = params.status;
      if (status === 'running') {
        record.state = record.terminal ? record.state : record.question ? 'needs_input' : 'running';
        record.stage = 'running';
        this.addEvent(record, 'status', 'native session.status=running');
      } else if (status === 'idle' && !record.terminal && !record.question) {
        record.stage = 'idle_waiting_for_terminal';
        this.addEvent(record, 'status', 'native session.status=idle; waiting for session/wait or turn/end');
      }
      return;
    }
    if (method === 'user-question.cancelled') {
      const requestId = typeof params.requestId === 'string' ? params.requestId : '';
      const pending = this.questions.get(requestId);
      if (pending !== undefined) {
        pending.settled = true;
        this.questions.delete(requestId);
        const record = this.sessions.get(pending.sessionId);
        if (record !== undefined && !record.terminal && this.runtimeFailure === undefined && !this.closed) {
          this.refreshQuestion(record);
          record.state = record.question ? 'needs_input' : 'running';
          record.stage = 'question_cancelled_by_runtime';
          this.addEvent(record, 'question_cancelled', 'native runtime cancelled the pending question');
        }
      }
      return;
    }
    if (method === 'session.query.completed') {
      const sessionId = typeof params.sessionId === 'string' ? params.sessionId : '';
      const record = this.sessions.get(sessionId);
      if (record !== undefined) this.addEvent(record, 'query_completed', 'native session.query.completed received');
      return;
    }
    if (method === 'subagent.started' || method === 'subagent.finished') {
      const sessionId = typeof params.parentSessionId === 'string' ? params.parentSessionId : '';
      const record = this.sessions.get(sessionId);
      if (record !== undefined) this.addEvent(record, method.replace('.', '_'), method + ' received');
    }
  }

  private handleSessionEvent(params: Record<string, unknown>): void {
    const sessionId = typeof params.sessionId === 'string' ? params.sessionId : '';
    const record = this.sessions.get(sessionId);
    if (record === undefined) return;
    const nativeEvent = params.event;
    if (nativeEvent === null || typeof nativeEvent !== 'object') return;
    const event = nativeEvent as Record<string, unknown>;
    const type = typeof event.type === 'string' ? event.type : 'session.event';
    const data = event.data;
    const summary = nativeEventSummary(type, data);
    this.addEvent(record, type, summary);
    if (type === 'assistant/message') {
      const text = textFrom(data);
      if (text.length > 0) record.rawOutput = (record.rawOutput + (record.rawOutput ? '\n\n' : '') + text).slice(-5_000_000);
    }
    if (type === 'turn/end') {
      this.handleTurnEnd(record, data);
      // Live terminal evidence can establish accepted work even when its prompt
      // receipt was lost. Reconcile with a read-only wait, never another prompt.
      if (record.promptStarted && !record.promptAccepted) this.startWait(record);
    }
  }

  private handleTurnEnd(record: SessionRuntime, data: unknown): void {
    const reason = asRecord(asRecord(data).reason);
    record.lastTurnReason = typeof reason.kind === 'string' ? reason.kind : 'unknown';
    // A root turn may finish before managed descendants cause further root work.
    // Only the native session/wait barrier can establish the whole interval ended.
    record.stage = 'turn_ended_waiting_for_quiescence';
    record.message = 'native turn ended: ' + record.lastTurnReason + '; awaiting session/wait';
  }

  private startWait(record: SessionRuntime): void {
    if (record.waitStarted || record.terminal || this.closed || this.runtimeFailure !== undefined) return;
    record.waitStarted = true;
    // Intentionally no local request deadline: this is a native lifecycle barrier,
    // not a model request. One waiter per Session remains until completion or EOF.
    // The host may request cancellation at its own wall-clock limit, but this
    // protocol cannot enforce that request or an associated hard cost ceiling.
    void this.rpc().request('session/wait', { sessionId: record.sessionId }, 0).then(
      result => {
        record.waitStarted = false;
        if (record.terminal) return;
        if (result === null || typeof result !== 'object' || Array.isArray(result) || Object.keys(result).length !== 0) {
          record.state = 'unknown';
          record.stage = 'wait_protocol_mismatch';
          this.addEvent(record, 'wait_protocol_mismatch', 'unexpected session/wait response');
          return;
        }
        if (record.question) {
          record.state = 'needs_input';
          record.stage = 'needs_input';
          return;
        }
        record.terminal = true;
        const reason = record.lastTurnReason;
        record.stage = 'wait_completed';
        record.message = 'native session/wait reached quiescence; last turn=' + String(reason ?? 'not observed');
        if (reason === 'completed') record.state = 'completed';
        else if (reason === 'error' || reason === 'blocked' || reason === 'max-tokens') record.state = 'failed';
        else if (reason === 'aborted') record.state = 'cancelled';
        else record.state = 'unknown';
        this.addEvent(record, 'wait_completed', record.message);
      },
      error => {
        record.waitStarted = false;
        if (record.terminal) return;
        // Native RPC rejection is an observed failure only when the channel is
        // alive. EOF/process loss leaves effects unknown rather than cancelled.
        record.state = error instanceof JsonRpcRemoteError && this.runtimeFailure === undefined ? 'failed' : 'unknown';
        record.stage = record.state === 'failed' ? 'wait_failed' : 'wait_unavailable';
        record.message = record.state === 'failed' ? 'native session/wait rejected' : 'native session/wait unavailable; no prompt was retried';
        if (record.state === 'failed') record.terminal = true;
        this.addEvent(record, record.stage, record.message);
      },
    );
  }

  private refreshQuestion(record: SessionRuntime): void {
    record.question = [...this.questions.values()].find(question => question.sessionId === record.sessionId && !question.settled)?.question ?? null;
  }

  private recoverSession(sessionId: string, afterSequence: number): Promise<SessionRuntime> {
    const previous = this.recoveries.get(sessionId);
    if (previous !== undefined) return previous;
    const task = this.resumeSession(sessionId, afterSequence);
    this.recoveries.set(sessionId, task);
    return task;
  }

  private async resumeSession(sessionId: string, afterSequence: number): Promise<SessionRuntime> {
    if (!/^policy-research-[0-9a-f]{64}$/.test(sessionId)) throw runtimeUnavailable('不是本适配器创建的sessionId；未接管外部DSH会话。');
    if (!this.options.cwd) throw runtimeUnavailable('恢复原生会话需要显式Harness cwd；未创建替代会话。');
    if (this.closed) throw runtimeUnavailable('Harness adapter已关闭；未恢复会话。');
    await this.ensureRuntime(resolve(this.options.cwd));
    const cursor = Number.isSafeInteger(afterSequence) && afterSequence >= 0 ? afterSequence : 0;
    const record: SessionRuntime = {
      sessionId, researchId: '', workdir: resolve(this.options.cwd), events: [], nextSequence: cursor + 1,
      state: 'unknown', stage: 'resuming', rawOutput: '', promptStarted: true, promptAccepted: false,
      resumed: true, waitStarted: false, createConfirmed: false, terminal: false,
    };
    this.sessions.set(sessionId, record);
    try {
      await this.rpc().request('session/resume', { sessionId }, this.requestTimeoutMs);
      record.createConfirmed = true;
      // Resume sends no prompt. Historical events are not replayed by this wire.
      // Observe may wait for new live activity, but an idle restored Session with
      // no newly observed turn/end must remain unknown, never fabricated success.
      record.promptAccepted = true;
      record.stage = 'resumed_without_resubmit';
      this.addEvent(record, 'resumed', 'native session/resume succeeded; historical outcome was not replayed');
      this.startWait(record);
      return record;
    } catch {
      record.stage = 'resume_unknown';
      record.message = 'native session/resume failed or timed out; no replacement or prompt created';
      this.addEvent(record, 'resume_unknown', record.message);
      return record;
    }
  }

  private handleExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.closed) return;
    const message = 'Harness process exited before adapter completion (code=' + String(code) + ', signal=' + String(signal) + ')';
    this.failRuntime(new Error(message));
    for (const record of this.sessions.values()) {
      if (record.terminal) continue;
      record.state = 'unknown';
      record.stage = 'runtime_exit';
      record.message = 'native runtime exited; completion is unknown';
      this.addEvent(record, 'runtime_exit', record.message);
    }
  }

  private failRuntime(error: Error): void {
    if (this.runtimeFailure === undefined) this.runtimeFailure = error;
    this.peer?.close(this.runtimeFailure);
    for (const record of this.sessions.values()) {
      if (record.terminal) continue;
      record.state = 'unknown';
      record.stage = 'runtime_unavailable';
      record.message = 'native runtime transport unavailable; effects remain uncertain and prompts are not retried';
      this.addEvent(record, 'runtime_unavailable', record.message);
    }
    this.questions.clear();
    for (const record of this.sessions.values()) record.question = null;
  }

  private addEvent(record: SessionRuntime, kind: string, message: string): void {
    record.events.push({ seq: record.nextSequence, kind, message });
    record.nextSequence += 1;
    if (record.events.length > 2000) record.events.splice(0, record.events.length - 2000);
  }

  private broadcast(kind: string, message: string): void {
    for (const record of this.sessions.values()) this.addEvent(record, kind, message);
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function parseQuestions(value: unknown): NativeQuestion[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) return [];
  const result: NativeQuestion[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    const source = asRecord(item);
    if (typeof source.id !== 'string' || source.id.length === 0 || ids.has(source.id)
      || typeof source.question !== 'string' || source.question.length === 0) return [];
    ids.add(source.id);
    const options: string[] = [];
    if (source.options !== undefined) {
      if (!Array.isArray(source.options)) return [];
      for (const option of source.options) {
        const label = asRecord(option).label;
        if (typeof label !== 'string') return [];
        options.push(label);
      }
    }
    const intent = asRecord(source.intent).kind;
    result.push({
      id: source.id, question: source.question, options,
      multiSelect: source.multiSelect === true,
      ...(typeof source.detail === 'string' ? { detail: source.detail } : {}),
      ...(typeof intent === 'string' ? { intent } : {}),
    });
  }
  return result;
}

/** Never synthesize selections, approvals or answers to other questions. */
function parseReply(questions: readonly NativeQuestion[], answer: string): { id: string; selected: string[]; custom?: string }[] {
  if (answer.trim().length === 0 || answer.length > 200_000) throw new AppError('invalid_input', 'answer不能为空且不能超过200000字符。');
  let batch: unknown;
  try {
    const decoded = JSON.parse(answer) as unknown;
    const object = asRecord(decoded);
    if (Array.isArray(object.answers)) batch = object.answers;
  } catch {
    // A single ordinary question may accept the human's literal free text.
  }
  if (batch === undefined) {
    const question = questions[0];
    if (questions.length !== 1 || question === undefined) throw new AppError('invalid_input', '多问题须用answer中的JSON answers逐项作答。');
    if (question.options.includes(answer)) return [{ id: question.id, selected: [answer] }];
    if (question.intent === 'approval' || question.intent === 'plan-review') {
      throw new AppError('invalid_input', '原生审批或计划审阅需明确选择一个原始选项标签，不会将自由文本解释成批准。');
    }
    return [{ id: question.id, selected: [], custom: answer }];
  }
  const values = batch as unknown[];
  if (values.length !== questions.length) throw new AppError('invalid_input', '须恰好回答每个原生问题一次。');
  const seen = new Set<string>();
  return values.map(value => {
    const item = asRecord(value);
    const question = questions.find(q => q.id === item.id);
    if (question === undefined || seen.has(question.id) || !Array.isArray(item.selected)
      || !item.selected.every(label => typeof label === 'string')
      || (item.custom !== undefined && typeof item.custom !== 'string')) {
      throw new AppError('invalid_input', '原生答案需要唯一id、selected字符串数组和可选custom字符串。');
    }
    seen.add(question.id);
    const selected = item.selected as string[];
    if (new Set(selected).size !== selected.length || selected.some(label => !question.options.includes(label))
      || (!question.multiSelect && selected.length > 1)
      || (!question.multiSelect && selected.length > 0 && typeof item.custom === 'string' && item.custom.length > 0)) {
      throw new AppError('invalid_input', '所选标签或单选/多选组合不符合原生问题。');
    }
    if ((question.intent === 'approval' || question.intent === 'plan-review') && selected.length !== 1) {
      throw new AppError('invalid_input', '原生审批或计划审阅需要一项明确选择，不会自动批准。');
    }
    return { id: question.id, selected, ...(typeof item.custom === 'string' ? { custom: item.custom } : {}) };
  });
}

function positiveOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export function createHarnessAdapter(options: HarnessOptions): HarnessAdapter {
  return new DeepSeekHarnessAdapter(options);
}
