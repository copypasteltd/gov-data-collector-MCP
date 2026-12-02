export type ResearchStatus = 'queued' | 'starting' | 'running' | 'needs_input' | 'cancel_pending' | 'interrupted' | 'completed' | 'failed' | 'cancelled';
export type DataOrigin = 'real' | 'demo';
export interface Limits { max_runtime_seconds: number; max_turns: number }
export interface ResearchInput { objective: string; region: string | null; as_of: string | null; seed_urls: string[]; limits: Limits }
export interface StartInput { objective: string; idempotency_key: string; region?: string; as_of?: string; seed_urls?: string[]; limits?: Partial<Limits> }
export interface Question { question_id: string; text: string; answered: boolean }
export interface Evidence { evidence_id: string; document_id: string; quote: string; locator: string | null }
export interface PolicyDocument { final_url?:string|null;extractor_version?:string|null;source_sha256?:string|null;member_sha256?:string|null;member_path?:string[];document_id: string; title: string; kind: string; source_url: string | null; read_at: string | null; parent_document_id: string | null; relation: string | null }
export interface PolicyWindow { status: 'open' | 'closed' | 'upcoming' | 'unknown' | 'not_applicable'; start: string | null; end: string | null; note: string | null; recorded_status?: PolicyWindow['status']; assessed_at?: string; assessment_basis?: 'calendar_only' | 'recorded_only' | 'insufficient_precision'; timezone?: 'Asia/Shanghai'; notice?: string }
export interface Policy { policy_id: string; title: string; region: string | null; topics: string[]; summary: string; conditions: string[]; exceptions: string[]; window: PolicyWindow; next_step: string | null; documents: PolicyDocument[]; evidence: Evidence[]; gaps: string[]; as_of: string | null; checked_at: string | null }
export interface ResearchResult { research_id: string; summary: string; scope: string; as_of: string | null; policies: Policy[]; evidence: Evidence[]; gaps: string[]; partial: boolean; origin: DataOrigin; review_note: string }
export interface ResearchRecord { evidence_supplement_started?:boolean;research_id: string; user_id: string; idempotency_key: string; input_hash: string; input: ResearchInput; harness_session_id: string | null; status: ResearchStatus; stage: string; question: Question | null; created_at: string; updated_at: string; started_at: string | null; finished_at: string | null; result_path: string | null; result: ResearchResult | null; error: { code: string; message: string } | null; workdir: string; submit_started: boolean; cancel_reason: string | null }
export type ResearchView = Omit<ResearchRecord, 'user_id' | 'idempotency_key' | 'input_hash' | 'workdir' | 'submit_started' | 'result_path' | 'result'>;
export interface ResearchEvent { seq: number; research_id: string; time: string; kind: string; message: string }
export interface Principal { user_id: string; admin: boolean }
export interface Publication { public_scope?: string | null; as_of?: string | null; public_id: string; research_id: string; user_id: string; title: string; published_at: string; updated_at: string; origin: DataOrigin; policies: Policy[]; evidence: Evidence[]; review_note: string; partial: boolean; gaps: string[] }
export interface PolicyListItem { policy_id: string; public_id?: string; title: string; region: string | null; topics: string[]; summary: string; window: PolicyWindow; as_of: string | null; checked_at: string | null; source_count: number; gap_count: number; origin: DataOrigin }
export interface PolicyQuery { query?: string; region?: string; topic?: string; window?: string; collection?: 'public' | 'research'; research_id?: string; limit?: number; offset?: number }
export interface Page<T> { items: T[]; total: number; limit: number; offset: number; next_offset: number | null }
export interface RuntimeInfo { kind: 'deepseek-harness'; state: 'unconfigured' | 'not_started' | 'ready' | 'unavailable' | 'closed'; configured: boolean; supports_reply: boolean; supports_cancel: boolean; supports_max_turns: boolean; version: string | null; message: string }
export interface HarnessEvent { seq: number; kind: string; message: string }
export interface HarnessObservation { state: 'running' | 'needs_input' | 'completed' | 'failed' | 'cancelled' | 'unknown'; stage?: string; message?: string; events: HarnessEvent[]; next_sequence: number; question?: Question | null; result?: unknown; raw_output?: string }
export interface HarnessAdapter {
  info(): RuntimeInfo;
  createSession(input: { researchId: string; workdir: string }): Promise<{ sessionId: string }>;
  submit(input: { sessionId: string; prompt: string; resultFile: string; limits: Limits }): Promise<void>;
  observe(input: { sessionId: string; afterSequence: number }): Promise<HarnessObservation>;
  supplementEvidence?(input:{sessionId:string;researchId:string;workdir:string;prompt:string;limits:Limits;afterSequence?:number}):Promise<void>;
  reply(input: { sessionId: string; questionId: string; answer: string }): Promise<void>;
  cancel(input: { sessionId: string }): Promise<{ confirmed: boolean; reason?: string }>;
  close(): Promise<void>;
}
export type ErrorCode = 'invalid_input' | 'not_found' | 'idempotency_conflict' | 'not_ready' | 'invalid_state' | 'runtime_unavailable';
export type Success<T> = { ok: true; data: T; warnings: string[] };
export type Failure = { ok: false; error: { code: ErrorCode; message: string } };
export type Envelope<T> = Success<T> | Failure;
