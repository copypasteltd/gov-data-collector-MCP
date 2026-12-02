# Changelog / 变更记录

## Continuous service update — 2026-12-02

### R2 — current-window and submission reliability

- Added read-only JS/PG calendar window assessment with recorded status, assessment time/basis, fixed Asia/Shanghai day boundaries and non-live/non-legal-validity notices; filters, summaries and facets share the assessed snapshot. Stored evidence remains unchanged. Partial/invalid/mixed dates stay unknown; only a complete expired end may conservatively close a null-start window.
- Added separate nullable publication public_scope/as_of through append-only migration 5, leaving migrations 1–4 immutable. Ordinary owners supply public context explicitly; no private scope auto-copy/backfill. Privacy-checked managed approval publishes the approved scope/as_of into public-only history.
- Gated reserved new submissions on all four current global/watch enable/auto switches, while allowing accepted same-key attachment/terminal reconciliation. Persisted full StartInput/limits and 60s→1h exponential backoff isolate run failures without duplicate admissions or automatic unknown re-creation. Stale seed baselines cannot reserve.
- Exposed actual UTC used/remaining/reset and backlog fields, with distinct waiting-next-cycle, paused, budget-exhausted and never-checked UI meanings; no fabricated metrics.
- Kept source certificate verification/TLS1.2 minimum. A narrowly classified bad-EC-point handshake can use one pinned-address prime256v1 retry within the original deadline across all redirects; no generic-network/certificate retry, HTTP fallback or service HTTPS deployment is implied.
- Verified **151 DB-free checks; 29 real isolated PG cases (3 public-service including 240 JS/SQL comparisons + 15 core + 11 maintenance)**, production migration 5 with preserved budgets, 14 desktop/mobile scope/quote/withdrawal checks, real seven-tool client isolation and strict ordinary TLS source retrieval. A URL-free private study autonomously found the official notice and completed with 27/27 independently matched quotes, keeping partial/unknown windows and staying unpublished. A migration-five backup restored successfully; hosted CI is checked separately after push.

### V1 — earlier continuous-service evidence

- Added PostgreSQL-backed official-source monitoring, conditional checks, canonical/body fingerprints, bounded discovery, durable UTC admission budgets and lease-protected writeback.
- Reused the native single research slot for controlled incremental work; pinned submission inputs and same-topic cooldown prevent replay/duplicate storms. Uncertain native work is not automatically re-prompted.
- Added the in-memory owner-Key console, private review queue, explicit privacy/gap/source-change/publication acknowledgements, immutable managed publication history and bounded duplicate hints.
- Exposed maintenance/freshness without equating source changes, HTTP failure or application-window dates with legal validity. Reviewed region links remain explicit and never fan out to all descendants.
- Added a per-task pure format validator and completion-evidence-gated recovery; original materials and quotations remain unchanged.
- Verified 97 DB-free tests, 9 real isolated maintenance PostgreSQL cases, desktop/mobile owner-console behavior, a 67-quote real incremental publication, and a separate non-admin MCP client's public reads/private isolation and completed private research.
- Kept clean-install maintenance disabled, native persistent goals/schedules disabled, PostgreSQL authoritative, and TLS/CF deployment outside this change. This is not a claim of exhaustive county/town policy coverage or universal current legal validity.

## 0.1.0 — 2026-12-02

- Established the PostgreSQL-only MCP research application with seven tools, owner scoping, durable idempotency/events/replies, explicit public publication and a read-only dashboard.
- Reused an independently configured official DeepSeek Harness SDK runtime; no replacement agent runtime.
- Added versioned Guangdong administrative/source topology, historical and observed snapshot separation, and a bounded native PDF text tool.
- Persisted dataset-bound methodology, formal-change evidence, workstreams and regional pending checks; supplied them as re-verification context to subsequent native research.
- Prepared a sanitized source/data repository with bilingual documentation and source-backed diagrams. No deployed credentials, private research database, server backup or username/password admin dashboard is distributed.

已实现范围与未知项以源码及数据口径为准；首次Git发布日期不是所有功能开发工期的证明。未来计划见[路线图](<docs/roadmap.md>)，日期为估算而非承诺。
