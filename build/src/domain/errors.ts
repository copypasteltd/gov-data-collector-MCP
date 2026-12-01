import type { ErrorCode, Failure, Success } from './types.js';
export class AppError extends Error {
  constructor(public readonly code: ErrorCode, message: string, public readonly status = code === 'not_found' ? 404 : code === 'not_ready' || code === 'invalid_state' || code === 'idempotency_conflict' ? 409 : code === 'runtime_unavailable' ? 503 : 400) { super(message); this.name = 'AppError'; }
}
export function success<T>(data: T, warnings: string[] = []): Success<T> { return { ok: true, data, warnings }; }
export function failure(error: unknown): Failure {
  if (error instanceof AppError) return { ok: false, error: { code: error.code, message: error.message } };
  return { ok: false, error: { code: 'invalid_state', message: '服务未能完成此操作，请查看任务状态或服务日志。' } };
}
