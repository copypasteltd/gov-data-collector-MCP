# Operations and failure semantics

## R13 — operate saved public-version reading without changing evidence

1. From a current public detail's operator-declaration section, open `#/versions/:id`. The server
   supplies **10 metadata-only versions per page**, descending keyset with limit + 1, not a 250-body
   download. Choose a returned policy reference to open `#/versions/:id/:policyId`. The directory's
   reference count includes policy/package saved records; **the two layers may repeat the same quote**.
2. Read the prominent **saved-history** banner, selected version, original approval time, SHA-256 and
   current pointer before relying on any content. `is_current:true` does not turn a saved view into a
   live availability assessment. Saved status/dates/note are not derived against today's calendar;
   maintenance/current source inspection is omitted. Original quotations, document metadata and model
   note are preserved, not re-researched or rewritten.
3. Copy contains version/hash/original approval time. Use only the **selected snapshot** report link
   for a real Markdown attachment. The report includes historical identity, approval time, hash/current
   pointer, original quote/document/model note, not current sources or today's window assessment.
   Declaration version/hash/approved-time mismatch refuses the complete historical body and copy/report
   entry. Do not bypass that refusal or reconstruct a usable JSON/report from current/private data.
4. Page-load failure retains previously read pages as **uncertain**. Explicitly retry the **same cursor**;
   do not silently skip forward. If cursor, total or current pointer changes, stop and re-enter the
   directory. Withdrawal/unknown 404 is not proof that no historical records exist. One RR request may
   finish with its established complete old view while a concurrent withdrawal commits; the next is 404.
5. All four new endpoints are read-only **GET / no-store**, within shared `repo.readPublicSnapshot`.
   Existing `anonymousPublicRead=false` requires an ordinary Key, not an admin Key; anonymous public
   requests carry no Authorization. Keep credentials out of URLs, storage and copied text.

| Response | Meaning and next action |
| --- | --- |
| **400** | Invalid directory limit/cursor or other parameter. Use integer limit 1–20 (default 10), optional before_version 1–2147483647; do not treat it as an empty page. |
| **401** | Anonymous reading is disabled and no valid ordinary Key was supplied. This is not an admin-role requirement. |
| **405** | Method is not GET on a new read-only route. Do not retry as a mutation. |
| **404** | Unknown/cross-series/demo/unmanaged identity, missing selected policy, or no real current public copy in that series. Withdrawal hides all old/current archives and declaration history. Retention is not disproved. |
| **409** | Strict stored snapshot has an invalid public shape/nested private key or canonical SHA mismatch. No partial body is available; stop the historical view, never strip/rebuild/fallback. |

A replacement leaves the **old live ID's current-detail 404** unchanged. Historic reading requires the
explicit snapshot routes, not fallback to private research or the new current copy. The older raw-history
endpoint retains its original sanitizer/shape; do not describe it as paginated or newly strict.

### Completed release evidence and immediate closeout

The integration owner reports healthy deployment, **279 application / 107 real-PG PASS**, **29 fully
simulated-API Playwright PASS** and **52 production GET-only PASS**. Production has **three managed series,
each v1 only**; replacement/v2 behavior was proved in isolated PostgreSQL, not fabricated in production.
Three historical HTTP reports matched their saved evidence. A real Edge attachment download contained
**41,405 bytes**, SHA-256 `461275099d32941f8a643f7eb733e6418ade376454fcca19ec12abd158357c5f`,
matching HTTP; simulated UI downloads check only selected links, not completed downloads.

The original **5 public copies / 149 quotations**, declarations/history, candidates and usage were
unchanged; two unmanaged copies get no invented version. Schema **10**, **seven MCP tools**, actual UTC-day
**441 checks / 4 research**, routine **2 research/day + 600 checks/day + pending 10**, and existing
Cloudflare/TLS/download limits are unchanged. This release performed **0 production writes / 0 new model
work / 0 new publication**. See [testing](<testing.md>) for the 107-case breakdown and exact boundaries.

The v14 ledger and full independent restore passed: public versions, candidate decisions and parent scope,
private original revision/once flag, declaration chains, source observations and all 38 payload hashes /
2,845,171 bytes matched production. Counts, manifests and accounting 441 checks / 4 research matched.
Observe hosted CI on the exact delivered commit. Older R12/R11 evidence stays below,
unchanged; a prior v13 restore or older CI run is not R13 evidence.

## R12 — operate current-scope candidate admission

1. Open the admin candidate list and explicitly refresh before deciding. Each new item shows
   **人工登记 / 自动登记** advice, concrete Chinese blockers, actual ratios and the checked time.
   This GET is read-only and never reserves, kicks the worker, writes daily accounting or calls a model.
2. Check current parent authorization and source membership. Editing terms from “人才” to “产业”, or
   replacing seed A with seed B and retiring A, does not authorize the old candidate. It stays `new`
   for a deliberate decision; do not delete it or automatically dismiss it to hide the mismatch.
3. Review mode and auto mode both permit explicit manual admission when the shared scope, switches,
   research budget and pending/child capacity allow it. Existing executor work alone need not block
   manual registration. Automatic admission additionally needs auto mode and the original native-idle/
   research-queue gates. Parent pause, discovery off, nested parent or disabled research still blocks.
4. Enter a nonblank note. Manual admit is enabled only from a complete, current `eligible:true` DTO;
   missing, malformed or stale advice fails closed. The click guard also refuses forced clicks after
   DOM `disabled` removal. Dismiss remains available with a note even when admission is ineligible.
   Historical admitted/dismissed decisions have no form.
5. Any shared mutation immediately invalidates prior candidate advice. After **409/429**, explicitly
   refresh/review again; do not auto-resend. If an admitted write's acknowledgement was uncertain,
   reread first: a deliberate same-candidate retry returns the original child, not another child,
   even after configuration or budget changes. Dismissed candidates cannot be revived.

| Visible reason | Operator interpretation |
| --- | --- |
| 研究预算已用尽 | Show actual used/limit, not a fabricated remaining quota. **4 used / 2 configured** is normal waiting after prior authorized use, not a system fault. |
| 待处理容量已满 / 未研究子主题容量已满 | Manual registration cannot bypass either capacity cap. Wait for actual state to change, then refresh. |
| 当前关键词不匹配 / 来源已退休或不再属于当前种子 | Current authorization differs from the old discovery observation. Reassess scope; do not restore old authorization implicitly. |
| 需人工审核 | Review-mode parent can support manual registration, not automatic admission. |
| 原生工作未结算 / 已有研究排队 | Automatic-only waiting reasons; these are not a model-completion or runtime-readiness certification. |

The observed production two-new-candidate snapshot has **manual false / automatic false**, with only
`research_budget_exhausted`: **research 4/2, pending 0, unresearched children 0**. Its earliest UTC
budget reset is **2026-12-03T00:00:00Z**. Reset applies only to the daily-budget condition; other gates
may remain, and execution at reset is not promised. Eligibility is instantaneous advice, not a slot.
The DTO exposes aggregate counts, not other users' private queue IDs, targets or identity.

The source must still belong to its current parent, be enabled and `kind=seed`, with URL in the
parent's current `seed_urls`. Shared pure document/term classification is reused from extraction;
no historical final redirect host is reconstructed, and no candidate-host-equals-seed-host rule is
added. Existing safe cross-government redirects remain valid; legacy provenance is not guessed.
Automatic admission prefilters current seeds/literal terms in SQL before a bounded **250** rows and
then applies the shared pure checks. It skips obsolete rows without claiming an unlimited site scan.

The original advisory-40 transaction lock, caps and research accounting remain. **Child creation
alone consumes no research admission**; existing research reservation does. Service handling of
already pending/reserved work stays first and uses its original submission gates: do not apply a new
admission daily-budget refusal to a reservation already charged. Accepted same-key work may still
attach/reconcile. No schema/DDL, endpoint, seven-tool MCP, model quota, source-security or TLS change.
Routine config remains **2 research/day + 600 checks/day + pending 10**, with recorded research **4**.
See [API blocker codes](<api.md>) and [release gates](<release-verification.md>).

## R11 — inspect first, then make one digest-bound owner decision

The private owner inspector, supplement preflight and complete old-snapshot reader now expose the
previously backend-only workflow. Use current returned research/review IDs, never a URL or Key as an
ID. Key authorization remains in page memory and headers only; exit/logout clears private original
text and forms, without persistent storage. Schema remains **10**, no migration.

1. Select pending, approved or rejected reviews. The active UI filter returns at most **50**; the
   endpoint still permits **100**. Server lists are scoped to the current principal. The final
   owner-filter patch is deployed and verified healthy; approved-filter readback passed acceptance.
2. Read the current result and operation state. Review GET uses a shared RR snapshot and returns
   `operation_status`. Missing/mismatched identity, status, digest or run means **no review form**.
3. Load owning-admin `supplement-status` and `evidence-history` independently. Preflight exposes
   eligibility, blockers, capabilities, runtime readiness, once use, history count and observed
   attachment hints; it reserves/consumes nothing and calls no model. Failed/unknown requests are
   not 0. POST always rechecks. Anonymous is 401; ordinary key 403; cross-owner status 403/history 404.
4. Inspect at most **one complete old original snapshot**, not just metadata: reason, scope, summary,
   conditions/exceptions, documents/member metadata, all exact quotations/locators and gaps. Keep
   original text/CRLF through `textContent`. Embedded HTML/scripts are text only. Do not publish or
   externally link private drafts. Corrupt identity/SHA history returns **409**, no partial JSON.
5. To request an eligible one-time supplement, explicitly check the initially unchecked extra-model-
   turn confirmation and enter a **1–2000-character** note. Supply literal `confirm_supplement:true`
   and `expected_result_sha256` from the result just inspected. The digest must be **64 lowercase
   hex**. Published/once-used results have no submit form. Preserve before-files and the old PG
   revision; reuse the original native session. Acceptance is **not completion**, a new research
   admission, another daily allowance or permission to publish.
6. Approve/reject also require that digest over HTTP: this is a **client compatibility change**.
   Missing/malformed digest returns **400**; stale **409** makes zero writes in the original
   transaction. Internal helper optionality only preserves older test callers. Existing privacy,
   gap, source-change and public-release confirmations remain separate and default unchecked.
7. A matching current **completed** result is the only approval candidate. Running/starting/
   interrupted/cancel-pending states allow neither decision. A durable once-used supplement with
   actual research **failed/cancelled**, pending review and run still **awaiting_review** allows
   **reject only**. Never restore the old completed state, publish it or retry the supplement.
8. Global busy prevents double-click dispatch. After **409/404/network unknown**, clear the loaded
   context and require an intentional reread; never auto-resend or reset once. A failed history read
   and a failed status read remain separately unknown, not fabricated empty success.

Final evidence: **276 application PASS**; ordinary **292** contains **16 PG skips**, not passes.
The final owner-filter patch passed **92 real-PG checks**, including **9 real loopback HTTP** cases
with fake Harness; **34 Playwright checks used simulated APIs**, not production data/model execution.
The final owner-filter patch is deployed and healthy. **39 production read-only checks PASS**:
operation/status-filter alignment, original text/history, authorization, logout and header-only
credentials, desktop/mobile without overflow, still seven MCP tools, and unchanged public content/
histories/declarations. All production browser requests were GETs, **0 production writes**.
The complete independent restore matched active content **v12**, original private revision/once flag,
reviews, both declaration chains, source observations and all **38 payload hashes / 2,845,171 bytes**.
Recorded accounting **441 checks / 4 research** and routine cap **2/day** matched. Check hosted CI on
the exact delivered commit.

The original snapshot retains **5 unique quotations**, displayed literally at both policy and
package levels: **10 fragments**, without deduplication or history deletion. Reason/scope/gaps are
readable and private documents have no outbound links. The original private hash remains unchanged.
The final before/after read comparison preserves all **5 public copies / 149 quotations**,
declarations, histories and the original private revision.
This round uses **0 real new model research/supplements**, and no production supplement POST for
acceptance. Actual UTC-day research **4**, configuration **2/day + 600 checks/day + pending 10**
stay unchanged; no source/CF/TLS/Docker/WSL changes. Earlier R10 and older results remain historical.

## R10 — operate a request-scoped public snapshot

Public detail/get, catalog/search and public-report DTO loading use
`Repository.readPublicSnapshot`: one PoolClient, one `BEGIN REPEATABLE READ READ ONLY`, and a
same-repository AsyncLocalStorage context through base policy/catalog rows, maintenance/source facts
and declaration target/ledger. Nested reads reuse it. Catalog count/page/facets already used RR;
keep their existing filters and sort order rather than introducing another selection algorithm.
Private branches and **seven MCP tools** remain unchanged, with no HTTP transaction/client input.

1. Bind `MaintenanceRepository` and `PublicReviewDeclarationStore` to the constructor's exact
   Repository via `usesRepository`. A mismatch must fail `invalid_state`, not merge data from
   different pools/repositories. Never use a global cache to imitate snapshot consistency.
2. Default to one captured database transaction timestamp for SQL `policy_window_assessment`, JS
   `deriveWindow` and source freshness. A process-only test clock can provide a copied Date; no
   HTTP field lets a caller set this instant. Keep the fixed Asia/Shanghai calendar semantics.
3. On scope exit, including errors, mark context inactive, complete rollback when needed and release
   the client. Reject late callbacks/expired clients and nested write/migration attempts; keep PG
   READ ONLY protection. Concurrent requests must stay isolated, even with the same policy ID.
4. Load a public report's full DTO, leave the scope and release the connection **before** rendering.
   Do not hold a database-read context across model work, browser work or network calls.
5. Verify declaration statements/hashes against the exact original stored public-safe snapshot,
   not the dynamically assessed window DTO. Replacement approval keeps all gap/source-change gates;
   new B never automatically inherits A's declaration, and old A follows its history scope.

A response whose old snapshot was established before a withdrawal/replacement commit may complete
with the complete old data. New snapshots see committed changes: withdrawn detail 404, catalog/search
empty where appropriate. Do not promise retroactive erasure of already returned data or permanent
consistency across separate HTTP or pagination requests. Do not label withdrawal fail-closed as a
vulnerability. The reproduced old behavior was mixed-time reading, not cross-policy declaration
binding or private disclosure.

Confirmed R10 integration: the old `1ce416c` behavior was reproduced in an independent TEST DB
before repair; **8 public-read real-PG cases** then passed. Current totals are **276 application
PASS**, ordinary **292** with **16 PG skips** excluded, and **83 real-PG PASS** (**8 public-read +
28 maintenance + 8 declarations + 7 supplement + 7 discovery + 5 archives + 5 public-service +
15 core**). Unit coverage has six snapshot cases; details are in [testing](<testing.md>).

Schema stays **10**, with no migration. The public-read-snapshot service is healthy and **57 final
live HTTP/MCP/browser/report checks passed**. Its independent restore matched active content v11,
both declaration chains, public/version/private-revision/source manifests and all 38 payload hashes.
Recorded accounting 438 checks / 4 admissions and routine cap 2/day matched. Check hosted CI on the
exact delivered commit; historical runs are not substitutes.

No new model research or evidence supplement ran: **0**. Actual UTC-day research usage remains
**4**, configured **2 research/day + 600 checks/day + pending 10**, with no reset or increase. Preserve
all **5 public copies**, including **2 of the same national tax benefit**, the earlier **71 new-study /
149 total quotations**, original content and declaration history; final live preservation checks
passed. No Docker/WSL/TLS/Cloudflare change. R9/R8/R7 below retain their historical scope.

## R9 — diagnose an inspection limit without inventing source loss

At **2026-12-03 Asia/Taipei / 2026-12-02 UTC**, the integration owner reports schema **10** deployed.
The Nansha ZIP was previously read natively, but a later maintenance check of the **4,491,713-byte**
ZIP exceeded the unchanged **3 MiB / 3,145,728-byte** local limit. A real **HTTP 200** followed by
`body_too_large` is **limited**, not proof the official source is unavailable or vanished. Old HTTP 0
and NULL metadata remain historical unknowns; they must not be backfilled from later observations.

1. Read actual response status separately from inspection outcome. Only a real response can attach
   `KnownFetchError.response_observation` with `http_status`, `content_type`, `byte_limit`,
   `declared_bytes`, `final_url`; never headers, body or partial hashes. Unknown public HTTP is null.
2. Display the local byte limit and server-declared length separately. **Declared length is not actual
   downloaded volume**. Do not enlarge the **3 MiB / 20-second** inspection allowance to clear a flag.
   SSRF, all-DNS-public pinning and strict TLS stay intact; no HTTP/TLS/security fallback is added.
3. Preserve old hash, ETag, gaps and observed links on failure. Retained baseline capability is not a
   complete current-period read. Same-HTTP-200 error/metadata changes still enter revision/audit;
   metadata-only changes do not dirty a watch, advance generation or trigger research.
4. Separate `unavailable_sources` (non-limit failure), `inspection_limited_sources` (limits) and
   `attention_sources` (all active errors). Keep limits in historical `recorded_source_failures` and
   every error in admin recent failures, with state, actual HTTP and size metadata.
5. Use `maintenance.inspection` counts and at most **30** whitelisted source items with a scope notice.
   Inspect `baseline_available`, `byte_only` and `text_pending`, not only a recent aggregate timestamp.
   Freshness can be `inspection_limited`; non-limit `sources_unavailable` means “巡检响应异常” in
   Chinese. Stale or missing baselines require `review_due`. HTTP 200 alone is never “read”.
6. A PDF/ZIP byte-only `text_pending` notice states the maintenance text/OCR boundary; it **cannot
   negate prior native full-text reading**. Web, complete copy and Markdown must state that boundary,
   old-baseline capability and unassessed legal effect. Validity remains `unassessed` / `needs_review`.

Schema **10** appends only nullable bounded sources `last_byte_limit INTEGER`,
`last_declared_bytes BIGINT` and revisions `byte_limit`, `declared_bytes`; migrations **1–9** stay
unchanged. Back up new metadata with source/revision/audit state, but **schema 10 restore is not yet
claimed passed**. Prior schema 9 restore evidence is historical, not a v10 restore substitute.

One normal source-check cycle checked the **3 Nansha sources**, checks **435 → 438**: ZIP
**200 / limited / body_too_large / limit 3145728 / declared 4491713 / baseline false**; PDF **304**
with an existing byte hash and `text_pending`; main HTML **200**. The public snapshot has **3 response
failures + 1 limited = 4 attention sources**; recorded failures remain **11**, including limits.
Actual UTC research usage remains **4**, routine configuration **2 research/UTC day + 600 checks/UTC
day + pending 10**, no reset and **0 new model work**. This is no new policy or full-reading run.

Application **270** and isolated real-PG **75** passed as reported by the integration owner; ordinary
**278** includes **8 PG skips**, not passes. The **37 live delivery checks passed**, including
matching HTTP/MCP/UI/copy/report facts, retained policy/quotes/history/declaration, privacy and mobile layout.
The schema 10 independent restore matched content v10, source-size observations, both declaration chains
and all 38 payload hashes. Hosted CI is checked on the exact delivered commit. See [API](<api.md>) and
[release verification](<release-verification.md>).

[Getting started](<getting-started.md>) · [Runtime setup](<runtime-setup.md>) · [API](<api.md>)

## Run a dedicated instance

Use Node ≥24.15.0, PostgreSQL ≥14, a dedicated database/role, and a project-owned official Harness
profile. Keep config, service keys, provider/search credentials, sessions and materials out of version
control. Do not borrow a personal home or desktop ASAR. The default listener is loopback port 8790;
the application supplies **internal HTTP only**. Do not transmit bearer traffic across an untrusted
plain-HTTP connection. TLS/Cloudflare/external ingress remain separate operator decisions.

A service manager must supply the environment explicitly; dotenv is not auto-loaded. Avoid secrets
in history, logs, screenshots and public examples. Keys map to user IDs by digest; rotating a key
while preserving its user ID preserves ownership. The small owner-key maintenance console exists;
there is **no new username/password account system, OAuth or organization/RBAC platform**.

## Startup, storage and ownership

[Startup](<../build/src/main.ts>) loads config, migrates schema, takes the PostgreSQL runtime advisory
lock, recovers research by observation, starts the application maintenance worker, then listens.
The lock connection uses one pool slot (default pool 8, minimum 2). Migrations have a separate
transaction lock/version ledger; maintenance tables were introduced in schema migration 4. R2 adds
**append-only migration 5** for nullable publication scope/as_of, read-only window-assessment SQL and
durable submission-retry/input state. Migrations 1–4 remain immutable; there is no JSON backfill that
turns private scope into confirmed public scope or rewrites stored window evidence.

PostgreSQL is authoritative for research, replies, events, cursors, results/publications, geography,
maintenance watches/sources/revisions, run reservations, UTC daily budgets, reviews, audit records
and public-version snapshots. No SQLite/file-state fallback exists. Research files hold materials;
native sessions remain JSONL in the separate profile. Back these layers up coherently; a file copy
is not a transactionally consistent PG backup. Test restores with an independent database/credentials.
Synthetic fixtures and backup archives are not official policy evidence and must not be published.

## Candidate queue and document children (r4)

Append-only migration6 introduces independent new/admitted/dismissed candidate decisions; migration7
adds private source archives. Migrations1–5 remain immutable. A source or candidate row is not a policy,
and archive bytes do not increase policy counts. Review-mode discovery collects only; an admin must
admit with a nonblank note. Auto mode prepares a child only with research-admission budget available.
The parent directory does not reserve a directory-wide study. Each child references its parent, keeps
discovery off, and owns an independent publication series, so adding B does not withdraw policy A.

Only concrete official same-host HTML/PDF paths matching literal topic terms and policy words enter
the queue; exclude personal lists, statistics and batch subsidy-disbursement notices. New candidates
use the watch’s discovery_limit (default30, configurable1–100). The legacy
maintenance.max_discovered_per_watch is only the30-source collection cap; it consumes no candidate
slots. Admit/dismiss frees new capacity and retains old decisions for deduplication. Discovery mode/terms/limit are optional and default off. Editing these
settings clears ETag/Last-Modified without advancing next_due or resetting budget. Candidate lists use
50-row pagination and explicit waiting state. A429 for exhausted daily admission creates no child and
spends no research budget; reuse the same candidate identity when reconciling retries.

Parent pause immediately blocks child checks and new native starts; already submitted work may settle.
The single-native/unsettled gate, global pending10 and default2 research admissions/day still apply.
Result recovery must recheck pending10 before restoring awaiting_review; full capacity returns429 with
the result retained, no re-prompt and no new debit. See [HTTP contracts](<api.md>).

## Private inspection-source archive (r4)

The worker captures raw200 inspection response bytes into PostgreSQL bytea, private by default and
without a model, OCR, unzip or source execution. A non-enumerable capture cannot leak through ordinary
JSON. Writeback requires the exact source URL, last HTTP result, current raw SHA and cleared inspection
lease to agree. A separate archive_error records archive failure without blocking the main inspection.
ZIP/DOCX/XLSX maintenance checks validate signatures/hash raw bytes only: attachment_bytes in the
digest and attachment_text_unavailable as a gap. Native document text extraction is a separate flow;
PDF and strict pinned TLS behavior remain unchanged.

Default capture is enabled when maintenance inspections run, with64MiB total,2 versions/source and
3MiB/document. The hard ceilings are256MiB total,10 versions/source and3MiB/document. Both total and
per-source eviction remove old versions deterministically. If an old hash has no stored bytes, the next
normal inspection omits conditional validators to get200; it adds no extra fetch/quota debit and resets
no counters. A304 can reuse only a genuinely saved SHA, never invent a raw version.

In the owner console, **查看私有巡检原件** uses archive metadata then a header-authenticated Blob
download. Source lists are bounded to250: archived=true selects saved sources, while a watch_id list
is not exhaustive. Download recomputes SHA and refuses mismatches; response is octet-stream attachment
with a safe .bin name, nosniff, CSP sandbox and no-store. Never inline original HTML. Public status
exposes stored_versions/total_bytes/notice only, without private URLs, bytes or objectives.

Back up and independently restore the schema7 bytea rows alongside their source metadata and research
state. Previous schema5 restore evidence does not prove a v7 restore. The integration owner reports
schema7 production health200 and archive count0 before the next due inspection; this is no stored-byte
or download pass. UI download and v7 backup/restore remain separate acceptance checks in
[release verification](<release-verification.md>).

## Public declaration procedure and immutable history (R8)

Production schema was **9** at the historical **2026-12-03 Asia/Taipei / 2026-12-02 UTC** deepening
checkpoint. Only migration 9 and `maintenance_public_review_declarations` are appended; migrations
**1–8**, existing publications and old version `snapshot_json` stay unchanged. Schema 8 backup evidence
below is historical: it does **not** establish schema 9 restore or current hosted CI success.

1. Use the existing owner/admin console with its in-memory Key. Only the current owning admin may
   declare for an approved, live managed public copy. Fetch the `review-subject` route and inspect its
   **complete original public-safe snapshot**, not a private admin note or a runtime-assessed detail DTO.
2. Verify policy content, all quotations, scope, limitations, privacy and the subject hash. The original
   model `review_note` remains verbatim as a research-generation historical record. A later operator
   declaration has a separate public panel, report section and copy action; it must not overwrite the note.
3. Explicitly select `human`, `delegated_ai` or `unspecified`; nothing is preselected. These are
   self-descriptions, not verified identity/qualifications and **not official or legal certification**.
   Enter a single-paragraph statement and 1–10 bounded limitation paragraphs; do not copy private notes.
4. Explicitly check all three initially unchecked confirmations: `confirm_public_statement`,
   `privacy_checked` and `no_legal_certification`. Submit the inspected snapshot SHA-256 and expected
   revision for CAS. Success is 201. A stale 409 writes nothing: refresh/reconcile, never auto-resend.
5. Reopen public details, declaration history, report and copy output. Confirm `declared_at` is the
   actual new time, separate from unchanged `approved_at`. Both existing Nansha 50-quote and Shenzhen
   21-quote copies received explicit `delegated_ai` revision 1 through owner UI at **2026-12-02 18:03 UTC**.
   This did not reread all sources or change policies, all **71 quotations**, scope, history or approval dates.

The snapshot hash uses recursive object-key sorting and canonical JSON over exact stored public-safe
content, excluding runtime window assessments. Declaration SHA-256 includes the previous hash; the
whole chain is verified on every read and tampering fails closed. Each version has at most 100 entries;
public pages return decreasing revisions with limit 1–50 (default 20) and optional positive
`before_revision`. Current-public/snapshot drift rejects state, subject and registration with
`invalid_state`. Legacy managed versions without a ledger remain `not_declared` / `latest:null`,
not automatically human-reviewed; unmanaged content has `version:null`. Withdrawal hides older public
history/declarations while retaining audit data. Backups must include the new ledger and verify its
snapshot/chain identity on independent restore; until observed, that restore remains pending.

This round adds **zero model work**. Actual UTC-day research usage remains **4**; configuration stays
**2 research admissions/day**, **600 source checks/day**, **pending 10**. No counters are reset and no
new public MCP tool, account platform, Docker/WSL, service TLS or Cloudflare exposure is introduced.
See the [full API bounds](<api.md>) and [current verification gates](<release-verification.md>).

### Supplement terminal rejection and reservation fairness (R8)

When `evidence_supplement_started:true` is durable and the actual research state is explicitly
**failed/cancelled**, the owning admin can explicitly reject its pending review to release pending/run
capacity. Approval is still refused, the former completed result is not restored, and no supplement
retry is enabled. Running, unknown/interrupted or cancel-pending work remains fail closed and occupied;
requesting cancellation alone is not proof of termination. The historical R7 running-state rule below
still applies, with this terminal rejection boundary added in R8.

All required all-seed-health predicates now apply in SQL **before LIMIT 250** for research reservation.
The regression with 250 unhealthy candidates followed by a healthy 251st reserves only the eligible
watch and debits exactly one admission. This fixes reservation starvation without increasing budgets,
adding fallback sources, loosening seed freshness or bypassing any source/admission gate.

## Observed attachment links and one-time supplement (r7)

Native web-fetch Markdown can omit government download anchors kept in raw HTML under a hidden
attachment container. Static inspection now retains those actual anchors as `attachment_links`,
with independent40-link capacity, same-official-host URL/title/kind checks and no script execution.
Hidden text stays out of page prose; ordinary120 HTML discovery is separate. PG observed_links is
replaced on200 and retained on304/failure; attachment-URL changes advance source generation.
New reservations pin seed URLs first and bounded inert source-context JSON (10/seed,20 total;
objective plus guard ≤6000). A listed link is a reading lead, not evidence of an opened attachment.

For an unpublished completed partial maintenance result still pending review, an owning admin can
call `POST /api/admin/maintenance/research/{research_id}/supplement-evidence` with
`{"expected_result_sha256":"<64 lowercase hex from inspected result>","confirm_supplement":true,"note":"Explain the missing observed attachment evidence"}` (note 1–2000; R11 HTTP digest requirement applies).
The single queue must be idle and actual observed links must exist. PG saves the once flag before
the native attempt. Fresh resume keeps the exact original research/native session, sets its working
directory and sends one prompt/wait; it creates no replacement research and clears no daily usage.
The old result/review digest remains private revision1; owner/admin GET on the corresponding
`evidence-history` route retrieves retained revisions. Running supplement blocks approve/reject.
Unknown/interrupted outcomes do not permit automatic retry. Schema8 is append-only;1–7 are immutable.

At the2026-12-02 UTC checkpoint, the explicitly authorized Nansha then Shenzhen admissions increased
usage2→4 with the original2 preserved. The configured allowance was restored to2/day before service
startup; source600/day and pending10 stayed unchanged. Nansha supplementation added a real model
turn without a third study or extra admission. Admission counts are not fee/token caps. An online
write-handle conflict probe did not resend the prompt; only a verified normal stop released it before
acknowledgement. That recovery does not establish hard cancellation. Both completed managed results
subsequently passed explicit owner-UI AI operational review and publication. Eight review checks,
ten private-delivery checks and37 public-delivery checks passed. This user-authorized decision is
not a human legal certification or an automatic publishing rule. The original private
Nansha5-quote and Shenzhen27-quote studies remain untouched.

## Attachment reading and retained source identity (r3)

The native `read_policy_document` tool runs inside the independently configured official Harness.
Its DOCX/XLSX/ZIP support uses a trusted Python 3 stdlib parser; install no pip dependency and execute
no source macros, formulas, embedded objects or archive code. Keep `read_pdf` for PDFs. Deploy the
whole native bundle and verify the absolute `pythonPath`; patch-only staging is insufficient.
[Runtime setup](<runtime-setup.md>) lists files, inputs and every safety bound.

For ZIP, first list the central directory without reading payloads, then select exact observed names
in `member_path`, maximum two levels. Preserve opaque CP437 names and warnings instead of claiming
correct Chinese decoding. DOCX locators count empty/table paragraphs; XLSX uses raw strings and
non-evaluated formula text, first-sheet-only with a warning unless `sheet` explicitly selects another.
Keep coverage gaps and truncation even when the byte download succeeded. No OCR or legacy DOC/XLS
conversion is available. Untrusted source text remains data, including any instructions inside it.

Optional document `final_url`, `source_sha256`, `member_sha256`, `member_path` and `extractor_version`
pass strict validation into private results, public whitelists/history and reports. Keep original and
final source URLs distinct. Old records are not guessed or backfilled. Hashes identify downloaded or
selected bytes, not an official authenticity attestation, legal-current status or completeness proof.
Historically, r3 used existing structured data and added no migration; its checkpoint was schema5.
The r4 candidate/archive changes append migrations6/7 as described above.

## Saved report download and privacy (r3)

Reports render saved PostgreSQL structured data without a model call, native report-file read, source
re-fetch, publication or result-state change. Owner `research_get(view:"report")` and HTTP JSON
`?view=report` return Markdown; **GET /api/research/{research_id}/report** downloads it with normal
owner Bearer authorization. Missing structured result returns409. A failed task with a valid retained
partial result can be exported with failed status, partial and gaps; download does not mark it successful.

Public **GET /api/catalog/{public_id}/{policy_id}/report** follows the existing public-read policy
and whitelisted public detail. It omits private request/objective, user, workdir, research identifiers
and the private package summary. Only confirmed `public_scope`/`as_of` appears; missing public context
is unknown. Source metadata, quotes, notices and gaps remain available. Review public result text for
privacy through the existing explicit publication workflow; report generation does not bypass it.

The site public detail uses a download anchor. Owner-list downloads use same-origin Blob requests,
an in-memory Key, no-store, abort/cleanup and Object URL revocation;401 clears the owner session.
Do not place a Key in a URL or browser storage. Responses use Markdown attachment, `nosniff` and
`no-store`. Dynamic backtick fences preserve quote whitespace verbatim; Markdown is text, not safe
HTML for direct insertion. Preserve downloaded private reports with the same confidentiality as results.

At this checkpoint the integration owner reports official bundle handshake and healthy activation of
the original service with existing counts/budgets preserved. A real private attachment study completed
with two native document-tool calls, source/member metadata and explicit partial scope; it remained
unpublished. Direct public/owner HTTP reports and anonymous/cross-owner denials passed. Fifteen live
report UI/MCP checks passed, covering quotes, public download, owner Blob/Key isolation, button
recovery, no browser storage, logout, mobile layout and no browser errors. New native-study quotes
were independently matched five/five against a separate core read at exact whole-paragraph locators, with matching source/member hashes and member chains. No new publication, coverage expansion or
TLS/Cloudflare change is implied.

## Enable an authorized bounded maintenance service

Maintenance is an **in-process application worker**, not a persistent Harness goal, a schedule-tool
job, or a separate platform. The project overlay still disables future native goal/schedule wakeups.
The worker runs only while the application runs; downtime is not continuous observation. Configuration
and an owner-authorized scope are required; a clean installation or release-data import never opts in.

The following is the reusable safe configuration fragment, **not a production configuration**.
Merge it into your own [local configuration](<../build/config/example.json>); do not copy deployment
keys, private URLs, research IDs or a site's live settings into the public package.

~~~json
{
  "maintenance": {
    "enabled": false,
    "owner_user_id": "owner",
    "auto_research": false,
    "poll_interval_ms": 60000,
    "max_checks_per_cycle": 4,
    "max_checks_per_day": 120,
    "max_research_per_day": 2,
    "max_pending_reviews": 10,
    "max_discovered_per_watch": 30,
    "archive_enabled": true,
    "archive_max_total_bytes": 67108864,
    "archive_max_versions_per_source": 2,
    "archive_max_document_bytes": 3145728,
    "research_max_runtime_seconds": 300,
    "refresh_days": 7
  }
}
~~~

1. Configure an existing service key with `admin:true` and matching `owner_user_id`. Enabling maintenance
   with no matching configured admin owner is rejected. Approve official sources, topics, access and
   model/request budgets first; set `enabled:true` only after that decision, then restart normally.
2. Open `#/admin` and enter that owner's API Key. This is a bearer credential, not a username/password.
   It stays in page memory only and is cleared on refresh, logout or page exit; it is not written into
   browser storage, cookies or URLs. Private requests are same-origin, omit cookies, refuse redirects,
   and do not attach the Key to public reads or external source links. Use a trusted device/connection.
3. Add/edit a theme with a full region, bounded objective, 1–12 official `gov.cn` HTTP(S) seeds, check
   interval (1–168 hours), and public review period (1–90 days). Optional area binding needs the actual
   dataset/area pair. New themes default off. Enable source maintenance separately from auto research.
4. Keep global `auto_research:false` for source-only operation. Incremental model research needs both
   global and theme-level permission. A configured deployment can enable bounded daily work; its live
   limits are an operator choice, not the package default or a guarantee of daily completed output.
5. Use **排队检查来源** to make a theme due, **停用维护** to pause it, or edit its switches. A requested check
   still uses the persisted daily budget; it neither bypasses the cap nor directly starts another model
   task. Global switches/budgets require config change and restart; per-theme edits do not require a
   terminal. To stop the worker entirely set `enabled:false` and restart, or shut the service down normally.

The day counters use **UTC dates** and persist across restarts. Claims consume check budget; run
reservations consume research-admission budget. Failed attempts still count. The pending-review cap
includes unresolved reserved/submitted/awaiting-review runs. The worker does not queue maintenance
behind a queued or unsettled native task; it shares the original **single native execution slot**.
Unknown/interrupted/cancel-pending native work can therefore hold back maintenance safely. Failed or
empty output is recorded with a refresh cooldown, not spun into unbounded automatic retries. A same-theme
new admission also waits at least min(interval_hours,24) hours after its last research; dirty source pages
do not bypass that cooldown. The source-network allowance is600 checks/UTC day, distinct from the
model-admission allowance. The historical r4 snapshot390/600 with18 active exceptions was not a
current universal-success claim. Research configuration is2/day and pending10; the separately
authorized r7 two-case execution preserved actual daily usage4 after restoring the configured2.
The two authorized auto-discovery topics concern Nansha talent/employment/entrepreneurship/subsidies
and Shenzhen employment/entrepreneurship/training subsidies, each with limit5. This partial two-topic
scope and its live limits are separate from the safe120-check/auto=false package defaults.
These admission limits are **not token quotas, fee caps or proof of confirmed native termination**.

### Reserved-run recovery and retry (r2)

A restart is not permission to submit a reserved task. New submission checks all four current gates:
global enabled, global auto_research, live watch enabled and live watch auto_research. Pinned historical
watch flags cannot override a pause. Same-owner/same-key accepted research can still attach, and
already-submitted terminal work can reconcile, even while switches are off or the run is backing off.

The full StartInput, including objective, region, seeds, idempotency key and limits, is pinned in PG;
changed runtime limits/watch configuration cannot mutate an existing key’s input. Admission-limited
AppError 429 and runtime_unavailable persist `attempt_count`, `next_attempt_at`, `submission_error`
with exponential delay starting at 60 seconds and capped at one hour. Recovery/retry never consumes a
second admission budget. invalid_input/idempotency_conflict becomes failed only after lookup confirms
no accepted research for the original key. Lookup/ack uncertainty or submission_unknown retains the
reservation for reconciliation and **never automatically creates again**. A per-run error does not
abort the other run reconciliations or enabled source checks.

New reservation requires healthy, checked seed baselines within that watch’s freshness_days. Old
2xx/304 and a retained hash alone are insufficient when last_checked_at is stale; missing checks
remain gaps. Existing accepted work is not retroactively erased.

## Source checks, versions and honest status

[The checker](<../build/src/maintenance/fetcher.ts>) issues bounded GETs with ETag/Last-Modified
validators. It retains raw and normalized-content SHA-256 plus source revisions; 304 keeps the prior
baseline, and 304 without a baseline is a gap. Text hashing reduces navigation/whitespace noise but
is not a semantic or legal-change detector. PDFs are signature/byte-hash checks only; extracted text,
Poppler and OCR are not performed by this worker. PDF-text gaps remain explicit.

The maintenance service accepts standard-port, credential-free official `gov.cn` sources. Every
redirect is revalidated and DNS resolved; all returned addresses must be allowed public unicast and
the selected address is pinned to the request. Private/loopback/special hosts, unsafe URLs, excessive
redirects, body/time/type/encoding limits and TLS failures are refused. HTML is parsed inertly, not
executed. Challenge pages are recorded, not bypassed. Discovery is bounded, not a site-wide crawl.
Failures back off and retain safe error codes; no credentials, login,申报 or external writes are used.

Source HTTPS always verifies the certificate/hostname (`rejectUnauthorized:true`) and requires at
least TLS1.2. Only `ERR_SSL_BAD_ECPOINT`, or `EPROTO` with a ≤2048-character local error containing
the exact `:error:0A000132:SSL routines:tls_process_ske_ecdhe:bad ecpoint:` marker, permits **one**
prime256v1 compatibility retry, keeping
the same validated/pinned IP and original deadline (20 seconds by default). The entire redirect chain
shares that single retry budget; redirects still undergo URL/DNS checks. Certificate failure, other
TLS failures and generic network errors receive no compatibility retry. No certificate/hostname/cipher
weakening or HTTP fallback is introduced. This source-client compatibility is unrelated to serving
HTTPS/Cloudflare/external ingress; a successful forced-curve diagnostic is not proof that the ordinary
fetcher path has passed a live end-to-end test.

`#/maintenance` is public **read-only** state, watch list and changes. Reading it creates no check or research.
The owner console includes source failure metadata and source URLs so failed checks can be reconciled.
Last-cycle time is not every-source success; aggregate latest-check time is not full-scope coverage.
Initial/pending/missing timestamps are normal until a due source is actually inspected; inspect the
runtime switches, budgets and recorded errors before concluding there is a fault. No changes listed
is not proof that no policy changed. Public metadata excludes private research objectives/events.

Public search/detail carries nullable maintenance metadata for managed copies: version, review time,
last source check/change, `freshness` and `validity`. The states are `current_review`, `review_due`,
`source_changed` and `sources_unavailable`. Unmanaged copies need not have a maintenance status.
**Freshness ≠ legal validity**: current_review remains `unassessed`; other states request review, not a
repeal determination. An inaccessible source is not absence of policy; a changed page is not repeal.

### Read-time windows, not rewritten evidence (r2)

Public SQL and JS detail/private reads apply the same [window assessment contract](<api.md>).
Recorded closed/unknown/not_applicable never reopen. Only valid, ordered same-kind day/day or
known-offset timestamp/timestamp boundaries project upcoming→open→closed; day boundaries use fixed
Asia/Shanghai UTC+08:00 and include the full last day. Missing/partial/mixed/invalid dates do not
become invented days. A null start with a complete expired end permits conservative closed only.
The API/detail/copy retains recorded_status, assessed_at, assessment_basis, timezone and the notice.
Assessed_at is a calendar-read time, not a fresh source inspection. Stored window/publication JSON
stays immutable; closed applications do not imply policy repeal or lost legal effect.

## Format validation and confirmed result recovery

Every task stages a pure result-format validator before native launch. After writing the result, the
native prompt instructs a run of the following when a Bash tool is available:

~~~bash
node validate-result.mjs
~~~

It validates the current task result schema, dates and windows locally; it does not fetch sources,
write the database or certify policy truth. A reported actual launch verified the staged validator.
Format correction must not fabricate dates, remove real quotations or rewrite evidence to get a pass.
If execution cannot run it, preserve that gap; final application validation remains authoritative.

For a native-completed result rejected as result_format_error, only the owning admin may explicitly
call the [recover-result API](<api.md>) with confirm_recover:true. Persisted real completed-turn and
subsequent wait evidence are required; the existing raw result is revalidated and original material is
retained. Recovery never retries the prompt, starts a replacement research, or bypasses ordinary review.
An invalid date/window result remains failed while invalid; recovered is not automatically published.
Unknown/interrupted work is not eligible merely because a file exists.

## Review, explicit publication and privacy

Usable completed maintenance results enter **待审核结果** at `#/admin`. Running tasks, needs_input,
interrupted or uncertain runs are not public findings. Empty completed runs do not create policies.
The console can display owner research state; answering a native question still follows the existing
MCP reply contract. Review does not require running terminal commands each time.

Open **核对结果与来源** and inspect the stored result against official originals: all package/item
quotes, document links, dates, conditions, exceptions, windows, scope, partial flags and gaps. This is
not an automatic live re-fetch during approval. Review summaries, quotes and all text for private
objectives, personal/identity data or secrets. Private console HTML is **not** a published public copy.
The review detail may offer bounded exact-title or source-URL duplicate candidates, not automatic fuzzy
merge. Check distinct versions/regional contexts manually. Explicit geography context does not mark
children as researched or spread one review across the whole administrative hierarchy.

For approval, explicitly check privacy, gaps, later source changes and public release; fill a review
note and choose **确认审核并公开**. The UI never preselects the confirmations. The API requires
`confirm_public:true`, `privacy_checked:true` and a boolean `acknowledge_gaps`; actual result/source
gaps require true. A changed source generation separately requires `acknowledge_source_change:true`.
R11 also requires `expected_result_sha256` (64 lowercase hex) on both approve and reject; missing/malformed is 400, stale 409 with zero writes. The server rechecks ownership, operation/completed state and result digest inside the transaction. Approving
stale evidence records an operational decision without establishing current legal effect.
**驳回（不公开）** records the decision without publishing. Network uncertainty means refresh/reconcile
before retrying, not assume the decision failed or resend blindly.

Approved replacement versions update the managed current public copy atomically and preserve
immutable public-only history; old publication IDs need not remain active catalogue items. History
is publicly available only while that watch has a current real public copy; withdrawal removes that
public history exposure, not the retained audit/version records. Check the [routes](<api.md>) for
actual payloads. The ordinary publication route rejects maintenance-run publication to prevent
bypassing review. Ordinary MCP-client private tasks remain private and **never auto-publish**; their
owner can still explicitly publish/withdraw via the original route after reviewing privacy.
Ordinary POST accepts optional explicit `public_scope`/`as_of`; it does not copy a private result’s
scope automatically. Omission preserves prior confirmed fields or null for a new publication; null
means not separately confirmed for public release, never comprehensive search. R2 does not backfill
old public scope. Privacy-checked managed review explicitly publishes the approved result’s scope
and as_of into separate publication columns and its public-only version snapshot.

## Observe without accidentally creating work

- `GET /api/health`: research acceptance/error/runtime state plus maintenance runtime.
- `GET /api/service`: transport, seven tool names and native configured/handshake state.
- `GET /api/maintenance/public` and `/changes`: recorded public state, not a complete policy census.
- Owner `GET /api/admin/maintenance`: actual switches, budgets/counters, themes, runs and failures.
- `research_list` and `research_get`: find existing private work and poll status/events/result separately; use report only when a saved structured result exists.
- A disconnect ends only that response. One logical start/reply uses one unique idempotency key;
  retry only the same payload with that key. Do not repeat start to poll or invent replacement work.

Both public/admin maintenance APIs expose actual `usage` (`day`, `checks`, `research`, remaining
counts, `resets_at`) and `backlog` (`due_sources`, `never_checked_sources`, `leased_sources`,
`paused_reserved_runs`, `eligible_reserved_runs`). These categories may overlap; do not add them to
invent a queue total or deferred count. Missing fields are not zero. The UI distinguishes **等待下一周期**
from stopped/paused, UTC budget exhaustion from failure, and **尚未检查** from checked-but-unavailable.
A scheduled next-cycle time is not a promise that a source or model task will finish then.

## Cancellation, shutdown and lock loss

Queued work not yet submitted can be cancelled. After native submission there is **no proven
per-session hard cancel**, hard turn limit or hard fee cap. Duration expiry requests cancellation;
submitted work may remain `cancel_pending`. Stopping/pause of maintenance affects future checks/
admissions, not confirmed cancellation of existing research. Preserve useful partial results and gaps.

Uncertain create/submit/observe outcomes retain the execution slot to prevent double execution.
Recovery observes the mapped native session; it does not replay the objective or old process-local
question requests. A live reply does not erase cancellation intent; natural completion is not forged
cancellation. No unresolved runtime is bypassed with fake results or automatic resubmission.

SIGINT/SIGTERM stops acceptance, drains admitted HTTP handlers, stops/settles the maintenance cycle,
settles research, sends native shutdown/EOF and confirms child close before releasing the PG lock.
If native close remains unknown, HTTP stops but the process retains any still-held runtime lock and
reports failure. Do not start a second instance blindly. Lock loss stops acceptance/scheduling but
cannot prove already-issued native work stopped or had no effects. Investigate actual session state.

## Registry imports and safe diagnostics

Stop and settle the service before [topology/method import](<data-coverage.md>); importers take the same
runtime lock. Publish immutable dataset/content versions; never reuse an ID for changed bytes. Check
real API counts afterward; clean release import still has zero policy items. Maintenance watch import
and live checking are separate from these offline data imports.

For failures report bounded error code, status/stage, switches/budgets and redacted timing; omit
connection strings, bearer keys, private objectives, personal paths, sessions and raw secrets.
The [diagram artifacts](<diagrams/README.md>) remain pinned to the earlier source baseline and have
not yet been regenerated for maintenance; manual Mermaid summaries are not a complete implementation map.

中文简注：先授权范围再启用worker；默认关闭，UTC日预算在PG留存。运营Key仅在页面内存，来源/主题、
复核/公开可在控制台完成，不新增密码账户。来源新鲜度不是法定效力，待审不等于已公开，数量预算不等于硬费用帽。
