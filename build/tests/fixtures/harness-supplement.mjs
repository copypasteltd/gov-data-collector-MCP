// Offline native-protocol fixture. Logs method/identity/path only, never prompt text.
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
const [mode = 'complete', logPath] = process.argv.slice(2);
const send = frame => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n');
const reply = (request, result) => send({ id: request.id, result });
let prompts = 0;
let lastSession;
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const request = JSON.parse(line);
  if (!request.method) continue;
  const params = request.params ?? {};
  if (logPath) appendFileSync(logPath, JSON.stringify({ method: request.method,
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    ...(params.path ? { path: params.path } : {}),
    ...(params.contentBlocks ? { blockCount: params.contentBlocks.length,
      textLength: params.contentBlocks[0]?.text?.length } : {}) }) + '\n');
  if (request.method === 'initialize') reply(request, { serverInfo: { name: 'deepseek-harness-sdk-runtime', version: 'offline-fixture' } });
  else if (request.method === 'session/resume') {
    if (mode !== 'resume-noack') reply(request, mode === 'resume-error' ? { unexpected: true } : {});
  } else if (request.method === 'session/working-directory/set') {
    reply(request, { cwd: mode === 'path-mismatch' ? join(params.path, 'other') : params.path });
  } else if (request.method === 'session/prompt') {
    prompts++;
    lastSession = params.sessionId;
    if (mode === 'prompt-noack') continue;
    reply(request, { messageId: 'fixture-message-' + prompts });
    if (mode !== 'active') {
      send({ method: 'session.event', params: { sessionId: params.sessionId, event: { type: 'assistant/message', data: { text: 'fixture-output-' + prompts } } } });
      send({ method: 'session.event', params: { sessionId: params.sessionId, event: { type: 'turn/end', data: { reason: { kind: mode === 'interrupted' ? 'aborted' : 'completed' } } } } });
    }
  } else if (request.method === 'session/wait') {
    if (mode !== 'active' && request.params.sessionId === lastSession) reply(request, {});
  } else if (request.method === 'shutdown') {
    reply(request, {});
    process.exit(0);
  } else send({ id: request.id, error: { code: -32601, message: 'unsupported fixture method' } });
}
