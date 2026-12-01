import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { AppConfig } from './config.js';
import { AppError } from './domain/errors.js';
import type { Principal } from './domain/types.js';
export function principalFromRequest(request: IncomingMessage, config: AppConfig): Principal | null {
  let authorizationCount = 0, alternateCount = 0;
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    const name = request.rawHeaders[index]!.toLowerCase();
    if (name === 'authorization') authorizationCount += 1;
    if (name === 'x-api-key') alternateCount += 1;
  }
  const authorization = request.headers.authorization;
  const alternate = request.headers['x-api-key'];
  if (authorizationCount > 1 || alternateCount > 1 || Array.isArray(authorization) || Array.isArray(alternate)) throw new AppError('invalid_input', 'API Key请求头重复。', 401);
  if (authorization !== undefined && alternate !== undefined) throw new AppError('invalid_input', '请只用一种API Key请求头。', 401);
  if (authorization === undefined && alternate === undefined) return null;
  let token: string | undefined;
  if (authorization !== undefined) {
    const match = /^Bearer ([^\x00-\x20\x7f]+)$/i.exec(authorization);
    if (!match) throw new AppError('invalid_input', 'API Key认证格式不正确。', 401);
    token = match[1];
  } else token = alternate;
  if (!token || token.length > 1000 || /[\x00-\x20\x7f]/.test(token)) throw new AppError('invalid_input', 'API Key不正确。', 401);
  const digest = createHash('sha256').update(token).digest();
  const found = config.apiKeys.find(k => timingSafeEqual(digest, Buffer.from(k.digest, 'hex')));
  if (!found) throw new AppError('not_found', 'API Key不正确。', 401);
  return { user_id: found.user_id, admin: found.admin };
}
export function requirePrincipal(principal: Principal | null): Principal {
  if (!principal) throw new AppError('not_found', '此操作需要API Key。', 401);
  return principal;
}
