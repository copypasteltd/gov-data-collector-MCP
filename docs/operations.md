# Operations and failure semantics

[Getting started](<getting-started.md>) · [Runtime setup](<runtime-setup.md>) · [API](<api.md>)

## Run a dedicated instance

Use Node ≥24.15.0, PostgreSQL ≥14, a dedicated database/role, and a project-owned official Harness
profile. Keep application config, service keys, provider/search credentials, sessions, and research
materials outside version-control staging. No personal home or desktop ASAR is a runtime dependency.
The default listener is `127.0.0.1:8790`. This application supplies internal HTTP only; restrict it to
a trusted network. Do not expose bearer traffic over an untrusted plain-HTTP connection.
TLS/Cloudflare/external ingress are separate operator decisions, not an automatic deployment step.

A service manager must supply the process environment explicitly. Dotenv is not auto-loaded.
Avoid putting secrets into command history, logs, issue reports, screenshots, or public examples.
Keys are mapped to user IDs by digest; using a new key with the same user ID preserves that ownership.
There is no username/password admin login, permission-management dashboard, or client compatibility promise.

## Startup, storage, and execution ownership

[Startup](<../build/src/main.ts>) loads config, initializes migrations, acquires a runtime advisory lock,
recovers tasks by observation, then listens. The dedicated lock connection consumes one pool slot;
the default pool size is 8 (minimum 2). Other connections serve queries and transactions.
Migrations have a separate transaction lock and version ledger. No SQLite/file-state fallback exists.

Application PostgreSQL holds tasks, idempotency, events, replies, runtime cursors, results, publications,
and versioned geography/methods. Research files hold source materials/reports. Native sessions remain
JSONL in the separate profile. Back up these layers coherently without confusing a file copy with
a transactionally consistent PostgreSQL backup. Test restore with independent credentials/database.
Do not publish backup archives or use synthetic test fixtures as official policy evidence.

## Observe without accidentally creating work

- `GET /api/health`: accepting state, worker error, storage, and native runtime metadata.
- `GET /api/service`: transport, tool names, and native configured/handshake state.
- `research_list`: find the owner's existing task across chats.
- `research_get`: inspect status; request events after the last sequence; read a saved result separately.
- A client disconnect ends only that response, never the durable task.
- One logical start/reply uses one unique idempotency key. Retry the same payload with that key.
- Never repeat start to poll, invent a replacement task for an uncertain response, or replay old prompts.

## Cancellation and uncertainty

The scheduler admits one active research interval. A queued task not yet submitted can be cancelled.
After native submission, the protocol has **no proven per-session hard cancel**: the task can remain
`cancel_pending`. Duration expiry requests cancellation, not guaranteed termination. `max_turns` is
research metadata, not native hard enforcement. No hard cost cap is implemented.

An uncertain create/submit/observe outcome becomes interrupted/unknown, retaining the execution slot
to prevent double execution. Recovery resumes observation of the mapped native session; it does not
resend the research objective or recreate pending question requests. A live question may be answered
while cancellation remains pending; that does not erase cancellation intent. Natural completion is
reported as completion, not forged cancellation. Preserve useful partial results and their gaps.

## Graceful shutdown and lock loss

SIGINT/SIGTERM stops accepting work, drains admitted HTTP handlers, settles research operations,
sends native shutdown/EOF, and waits for actual child close before releasing the PG lock/pool.
If native close is unconfirmed, HTTP stops but the process retains any still-held runtime lock and
reports failure; do not start a second instance blindly. A later orderly shutdown can confirm closure.
No per-task hard kill is promised. PostgreSQL lock loss stops acceptance/scheduling but does not prove
that already-issued native work stopped or had no effects. Investigate the actual process/session state.
The project overlay disables future goal/schedule wakeups for this independent instance, not unrelated homes.

## Explicit public copies and privacy review

Research stays private by default. The owner publishes using the [HTTP publication route](<api.md>)
with `confirm_public:true`, and withdraws with DELETE. There is no automatic publication on completion.
Public copies omit private objectives and session events, but result summaries, quoted evidence,
conditions, exceptions, and gaps may still contain sensitive data. Review them before confirmation.
Withdrawal removes the public copy, not the owner's private research. Partial/review notices remain public.

## Registry maintenance and safe diagnostics

Stop the service before [topology/method import](<data-coverage.md>); importers take the same runtime lock.
Publish new immutable dataset/content versions when evidence changes; do not reuse an ID for new bytes.
Check real API counts afterward. Clean release import has zero policy items despite historical method prose.
When reporting failures include bounded error codes, status/stage, runtime state, and redacted timing;
exclude connection strings, bearer keys, private objectives, personal paths, session contents, and raw secrets.
Never bypass an unresolved runtime with fake results or automatic resubmission.

中文简注：运维核心是 PG 权威存储、专用锁和原生状态真实确认。cancel_pending 不等于已停，
shutdown 未确认不能盲目开第二实例；发布前另做隐私审阅。内部 HTTP、外部入口和费用限制分开处理。
