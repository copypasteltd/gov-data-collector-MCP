# Repository publication verification / 仓库发布验证

## Same-site Skill delivery — deployed and verified

- Application regression: **288 passed**, 0 failed; ordinary 313 cases include 25 explicit PostgreSQL skips.
- Nine new real IPv4-loopback HTTP cases passed: all 19 resource bytes and HEAD responses, fixed short-link redirects, exact ZIP members/CRC, GET/HEAD-only behavior, malicious raw paths, internal/external symlink refusal, missing-resource errors and anonymous documentation separate from private authentication.
- Nineteen local browser checks passed on desktop and 390px mobile, including actual ZIP downloads matching the build; all test browsers were closed. No database/model work was used.
- Independent Python ZIP validation confirmed all 19 members match source bytes and the extracted client passes its 9 tests.
- Production is deployed and healthy on the existing application listener, port **38970**. **64 live read-only checks** passed: both aliases, exact GET/HEAD bytes for all 19 resources, ZIP identity, relative links, service metadata and real MCP initialization with seven tools. **16 production browser checks** passed on desktop/mobile, including actual ZIP downloads.
- All 25 release files match the verified source manifest. Before/after comparison preserved **5 public copies / 149 quotations**, declaration/version histories, candidate decisions and research accounting. No new model work or publication was performed. A domain and certificate were not supplied, so public HTTPS ingress remains operator configuration rather than an asserted test result.
- Hosted CI is checked on the exact delivered commit. [Ingress and URL guide](<reverse-proxy.md>) explains the application port, canonical relative-link path, download URL and explicit public base setting.

## R13 — exact public-version archives and selected historical delivery

The integration owner reports that the implementation is **deployed** and the following evidence is
complete. R12/R11 and older records below remain historical with their original counts. No new DDL,
MCP tool, model work, publication, quota or Cloudflare/TLS/download-limit relaxation is part of R13.

| Gate | Actual result / explicit boundary |
| --- | --- |
| Application | **279 PASS**; ordinary **304** contains **25 PG skips**, not passes. Includes **1 new historical-report unit**. |
| Real isolated PostgreSQL | **107 PASS** = **9 new public-version archive (including 1 real loopback HTTP case) + 13 discovery + 9 operations HTTP + 8 public-read + 28 maintenance + 8 declarations + 7 supplement + 5 archives + 5 public-service + 15 core**. |
| Archive correctness | Real v1 approval/declaration → v2 replacement proves old live-detail 404, exact old window/quote/document/hash and no inherited declaration. Metadata cursor/400/404, unchanged tables/no private fields, withdrawal visibility, cross-series/demo/unmanaged 404, nested private key/bad SHA 409 and concurrent external COMMIT withdrawal all pass. In-flight established RR stays complete; the next request is 404. |
| Real HTTP | Selected historical report bytes/headers, Content-Length, no-store, bad parameter 400, non-GET 405, anonymous-disabled 401 and ordinary-Key 200 pass; no admin role required. |
| Browser, simulated API | **29 Playwright PASS**, all intercepted, no production writes. **12 fixture versions** prove paging/failure preservation/same-cursor retry/drift stop, withdrawn unknown, exact inert CRLF/script/model note, mismatch whole-body/copy/report refusal, selected report links, copy identity and both 390 px mobile views. Simulated downloads validate links only. |
| Production GET-only | **52 PASS**, **0 production writes / 0 new model work / 0 new publication**. All **3 real managed series are v1-only**; production v2 is not invented. Original stored windows/quotes/hash/declarations and 3 real HTTP reports matched. |
| Actual browser attachment | Edge really downloaded **41,405 bytes**; SHA-256 `461275099d32941f8a643f7eb733e6418ade376454fcca19ec12abd158357c5f` matches HTTP. This is separate from simulated report-link checks. |
| Preserved production state | **5 public copies / 149 quotations**, declaration histories, candidates and usage unchanged; **2 unmanaged** targets get no invented version. **7 MCP tools**, schema **10**, actual UTC-day **441 checks / 4 research**, routine **2 research/day + 600 checks/day + pending 10**, and Cloudflare/TLS/download limits unchanged. |
| Content v14 ledger | **Passed:** active v14, 19 principles, 17 workflow steps, 18 workstreams; all prior IDs, 5 administrative changes and 40 issues retained. |
| Full independent backup/restore | **Passed:** schema 10, 11 research records, 5 public copies, 106 watches, 3 public versions, candidates 2 new / 2 admitted / 1 dismissed, original private revision/once flag, both declaration chains, 6 size observations and all 38 payload hashes / 2,845,171 bytes matched. Every public/version/candidate/parent/review/revision/declaration/source manifest and accounting 441 checks / 4 research matched; routine cap 2/day. |
| Portable MCP skill | Official format validation, 18 examples against live schemas, 9 local client tests, 13 real read-only checks and unpacked-package validation passed. No model or write-tool call. Global registration was denied by the approval channel; portable source and complete ZIP remain available. |
| Exact delivered-commit hosted CI | Check the workflow on the exact delivered commit; local and historical runs do not substitute. |

The API directory is metadata-only descending keyset, limit **1–20**, default **10**, optional
before_version **1–2147483647**, querying **limit + 1**. It is not 250 full snapshots sliced in a browser.
Evidence-reference labels warn that **policy/package two-layer saved records may repeat the same quote**;
counts are not unique citations. Strict snapshot/detail/report preserve the original public snapshot and
canonical SHA, windows and model note; no current inspection or today-calendar substitution. All new
routes are **GET / no-store**, share `repo.readPublicSnapshot` and require the same series' real current
public copy. Current withdrawal hides every old/current archive and declaration history with 404,
without proving retained history absent. Old live-detail 404 and legacy raw-history sanitizer/shape
compatibility remain; no private/current fallback or claim of newly strict/paginated legacy history.

The UI links from the current-detail declaration panel through `#/versions/:id` to actual policy
references at `#/versions/:id/:policyId`. It always marks saved history, even if selected is current.
Declaration version/hash/original approval time must match before any historical body/copy/report entry
renders. Page failure retains known data as uncertain for same-cursor manual retry; pointer/total/cursor
drift requires re-entry. Anonymous public calls omit Authorization.

## R12 — current-candidate admission and read-only diagnostics

Schema remains **10**. No DDL, new endpoint, seven-tool MCP change, model work or quota increase.
This section supersedes current candidate-admission behavior; R11/R10/R9 counts stay historical.

| Gate | Observed result |
| --- | --- |
| Red-before-fix regression | Old `158df73` normal-saveWatch TEST PG cases genuinely failed to reject an old-term candidate and an old-source candidate after current authorization changed. Unexpected children were exactly fixture-cleaned before repair. |
| Application | **278 PASS**; ordinary **294** includes **16 PG skips**, not passes. Two added pure-unit cases cover extraction/classifier agreement and nonmutation. |
| Isolated real PostgreSQL | **98 PASS** = **13 discovery (old 7 + new 6) + 9 owner HTTP + 8 public-read + 28 maintenance + 8 declarations + 7 supplement + 5 archives + 5 public-service + 15 core**. New cases cover current scope, retired source, later-valid selection, safe cross-government redirect, SELECT-only diagnostics/write agreement and preserved decisions/idempotency. |
| Browser, simulated API | **30 Playwright PASS**, all mutations intercepted fixtures, **0 production writes / 0 model calls**. Missing/malformed/stale advice and forced-enabled DOM clicks fail closed; 409/429 requires explicit refresh, never resend. |
| Production GET-only | **40 PASS** with **0 browser production writes / 0 real model calls**. Current candidate diagnostics and repeated snapshot facts, disabled admit/available dismiss, historical no-form, 401/403, header-only Key, logout, seven MCP tools and mobile without overflow passed. |
| Preservation | Before/after matches **new 2 / admitted 2 / dismissed 1**, **active children 2 / watches 106**, **5 public copies / 149 quotations**, declarations and public histories. No new child, candidate decision or real study. |
| Deployed service | Activated `candidate-admission` is healthy at schema **10**. Both new candidates have `eligible:false` and `automatic_eligible:false`, only `research_budget_exhausted`: **4 used / 2 limit**, pending **0**, unresearched children **0**. |
| Content v13 and full restore | **Passed:** schema 10, active content v13, 11 tasks, 5 public copies, 106 watches, 5 candidates (2 new / 2 admitted / 1 dismissed), 3 public versions, 1 original private revision/once flag, 2 valid declaration chains, 6 size observations and 38 original payload hashes / 2,845,171 bytes matched. Candidate decisions, parent scope, public/review/source manifests and accounting 441 checks / 4 admissions matched; routine cap 2/day verified. |
| Hosted CI | Check the workflow on the exact delivered commit; local success and older runs do not substitute. |

The production **2026-12-03T00:00:00Z** reset is conditional daily-budget information, not an execution
promise. Actual **4/2** is normal waiting, not a fault. Routine config remains **2 research/day +
600 checks/day + pending 10**; no usage reset or extra allowance. Read-only advice never reserves or
certifies runtime readiness. Existing advisory-40 and budget/capacity gates remain; safe historical
cross-government redirects are not retroactively invalidated, and legacy host provenance is not guessed.
Already reserved work keeps original submission gates without another new-admission daily-budget check.
For the complete contract see [API](<api.md>), [operations](<operations.md>) and [tests](<testing.md>).

## R11 — owner evidence operations and seen-result guards

Schema remains **10**, with no migration. The previously backend-only supplement and private-history
paths are now available in the owner UI. These results describe operation and authorization behavior,
not a new real model run or legal-policy certification.

| Gate | Observed result |
| --- | --- |
| Application | **276 passed**. The ordinary **292** entries include **16 PostgreSQL skips**, not passes. The new HTTP suite skips as a whole when its explicit TEST URL is unset. |
| Isolated real PostgreSQL | **92 passed**: 9 owner HTTP + 8 public-read + 28 maintenance + 8 declarations + 7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core. This includes the final owner-filter patch. |
| HTTP and simulated adapter | Nine cases make actual loopback HTTP requests and PG transactions. A fake Harness verifies original-session once-only submission, stale/missing result digest, unknown no-resend, terminal reject-only, corrupt history, ownership, original files and unchanged daily accounting. No real model or production supplement is invoked. |
| Browser with simulated APIs | **34 checks passed**: initially unchecked confirmations, double-submit once, exact CAS body, unknown/409 context invalidation, missing digest refusal, terminal reject-only, inert malicious HTML and exact multiline quotations, approved filter, privacy, logout and mobile layout. All mutation responses are fixtures. |
| Production read-only | **39 checks passed**, with all browser requests GET and **0 production writes**. Approved review readback, current state, used/published no-submit, unchanged private original hash, five unique quotes at both stored levels (ten literal fragments), reason/scope/gaps, no outbound private-document links, 401/403 boundaries, logout, seven MCP tools and desktop/mobile all passed. |
| Public preservation | All **5 public copies / 149 quotations**, public histories and operator declarations matched their pre-deployment values. Existing private results were not published. |
| Transactional seen-result checks | Supplement, approve and reject HTTP requests require the displayed 64-lowercase-hex `expected_result_sha256`. Missing/malformed returns 400; stale returns 409 before mutation. The same locked transaction checks state and current digest. Existing privacy, gaps, source-change and publication confirmations remain. |
| Advisory and uncertainty | GET eligibility consumes/reserves nothing. The actual POST rechecks once, current snapshot, original session, pending state, idle slot and observed hints. Runtime unavailable or capability missing does not consume an opportunity. Unknown/running/interrupted/cancel-pending work cannot be approved/rejected or resent. Confirmed terminal failed/cancelled supplements are reject-only. |
| Private history | Owning-admin only, at most one complete original snapshot. Stored digest is verified; corrupt history returns 409 without a partial body. Status and history failures remain independently unknown, not fabricated zero records. |
| Independent restore | **Passed**: active content v12, schema 10, 11 research records, 5 public copies, 3 public versions, 1 original private revision/once flag, 2 valid declaration chains, 6 size observations, all manifests and **38 payload hashes / 2,845,171 bytes** matched. Accounting **441 checks / 4 research** and routine cap **2/day** matched. |
| Hosted CI | Check the workflow on the exact delivered commit; local success and historical runs are not substitutes. |

This round used **0 new real model research or supplements** and no production supplement POST for
acceptance. Routine configuration remains **2 research/day + 600 source checks/day + pending 10**.
Earlier R10 and older results below are historical and are not added to these counts.

## R10 — public-read snapshot, 2026-12-03 Asia/Taipei / 2026-12-02 UTC

This checkpoint records isolated PostgreSQL race regressions, final live delivery and independent
restore evidence. R9/R8/R7 below retain their historical results and are not added to current totals.

| Gate | Confirmed evidence or explicit pending boundary |
| --- | --- |
| Pre-fix real reproduction | Old production baseline `1ce416c`, independent TEST DB, reproduced **before repair**: base policy plus later source 404 / valid declaration rev 2 could mix; catalog/search after withdrawal could fail hydration 404. This is mixed-time reading, not B declaration misbinding/private leakage; withdrawal fail-closed itself is not a vulnerability. |
| Application | **276 PASS**; ordinary **292** contains **16 PG skips**, not passes. Do not add historical counts. |
| Isolated real PostgreSQL | **83 PASS** = **8 public-read + 28 maintenance + 8 declarations + 7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core**. Fixtures do not certify authentic policy facts or legal completeness. |
| Eight public-read races | Detail atomic source 200 → 404 / valid rev 2; catalog withdrawal; search withdrawal; MCP service `getById`; report old quote / rev-1 hashes / 200 versus next new report; same-ID unmanaged concurrent positive control; actual approval B replacing A with existing gap/source-change gates; Asia/Shanghai 15:59:59.999 / 16:00:00.000 UTC boundary with one clock call. All eight real-PG cases passed. |
| Six unit cases | One client and one read-only BEGIN / nested reuse; write rejection; rollback/late-context rejection; parallel isolation; immutable Date copy; cross-repository refusal. |
| Snapshot contract | `Repository.readPublicSnapshot` callback uses same-repository AsyncLocalStorage through base policy/catalog, maintenance/source facts and declaration target/ledger. Existing catalog count/page/facets keep RR filters/order. Constructor `usesRepository` mismatch is `invalid_state`; inactive/expired contexts, nested writes/migrations and PG writes are rejected. |
| Time / hash / lifetime | One default DB transaction timestamp feeds SQL window assessment, JS window derivation and source freshness; process-only copied-Date test clock, no HTTP input. Compare statement/hash to exact stored snapshot, not dynamic window DTO. Report releases the client after DTO loading and before rendering. No global cache or model/browser/network-held read context. |
| Replacement / withdrawal boundary | Established old snapshot may finish coherently; new read sees committed withdrawal/replacement. New B does not inherit A's declaration; A retains original history scope. No retroactive erasure or cross-HTTP/pagination permanent snapshot promise. |
| Schema / healthy activation | Schema remains **10**, **no migration**. Activated public-read-snapshot service returned **health 200**; this does not imply final transport/UI/report acceptance. |
| Final real HTTP / MCP / browser / report | **57 checks passed:** all 5 copies and 149 verbatim quotations retained; policy/model note/scope/version/declaration/source facts unchanged; one catalogue assessment instant with matching summary/facets; seven MCP tools and matching public get/search; full reports, desktop/mobile layouts and no browser errors. |
| Schema 10 backup / independent restore; system-content v11 | **Passed:** active content v11, 11 tasks, 5 public copies, 3 public versions, 1 private original revision/once flag, 2 declaration chains, 3 size observations, all manifests and 38 payload hashes / 2,845,171 bytes matched. Recorded accounting 438 checks / 4 admissions and routine cap 2/day matched. No migration was needed. |
| Hosted CI | Verify the workflow on the exact delivered commit; local results or earlier hosted runs do not substitute. |
| Capacity / content preservation | **0 new model research or supplements**; actual UTC-day research **4**, configured **2 research/day + 600 source checks/day + pending 10**, unchanged. Preserve **5 public copies**, including **2 of the same national tax benefit**, **71 new-study / 149 total quotes**, content and declaration history. Final live preservation comparison passed. |
| Deployment boundary | No Docker/WSL, service TLS or Cloudflare change; **seven MCP tools** and private branches unchanged. No new API/HTTP transaction/client field. |

Detailed reproduction and race expectations are in [testing](<testing.md>); the public contract is in
[API](<api.md>) and scope lifecycle guidance is in [operations](<operations.md>).

## R9 — response-aware inspection, 2026-12-03 Asia/Taipei / 2026-12-02 UTC

This release records observed application, isolated PostgreSQL and live public-delivery results.
Source inspection limits remain unchanged; this was not a new model-research or complete source-reading run.

| Gate | Confirmed report or explicit unverified boundary |
| --- | --- |
| Application / real PG | **270 application passed; 75 isolated real-PG passed**: **28 maintenance + 8 declarations + 7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core**. Ordinary **278** has **8 PG skips**, not passes. Do not add historical counts or equate tests with policies/legal coverage. |
| Deployed schema | **10**, append-only nullable bounded sources `last_byte_limit INTEGER`, `last_declared_bytes BIGINT`; revisions `byte_limit`, `declared_bytes`. Migrations **1–9** unchanged; old HTTP 0/NULL metadata not backfilled. |
| Root-cause correction | Previously natively read Nansha ZIP **4,491,713 bytes** was later rejected by a **3 MiB** inspection, wrongly presented via HTTP 0 as unavailable. Actual response is **200**; current classification is `limited / body_too_large`, local limit **3145728**, declared length **4491713**, baseline **false**. Declaration is not actual downloaded volume. |
| Error observation / protection | `KnownFetchError` carries only real-response safe `response_observation` fields `http_status`, `content_type`, `byte_limit`, `declared_bytes`, `final_url`; no headers/body/partial hash. SSRF, all-DNS-public pinning, strict TLS, **3 MiB / 20 seconds** and model allowances unchanged. |
| State and history | Failure preserves hash/ETag/gaps/observed links, not current full reading. Same HTTP 200 error/metadata changes retain revision/audit; metadata-only changes do not dirty/generate/start research. Public HTTP unknown is null; 200 alone is not read. |
| One normal live source check | **3 Nansha sources**, checks **435 → 438**; ZIP as above, PDF **304** with old byte hash and `text_pending`, main HTML **200**. Research stays **4**, routine config **2/UTC day + 600 checks/UTC day + pending 10**, no reset, **0 new model work**. |
| Public counters | **3 response failures + 1 limited = attention 4**; recorded historical failures **11** remain, including limits. `unavailable_sources` excludes limits; `inspection_limited_sources` and `attention_sources` separate current dimensions. Admin recent failures retain every error with state/actual HTTP/size. |
| Public delivery contract | `maintenance.inspection` counts and at most **30** whitelisted items with scope notice; `inspection_limited`, response-error wording, stale/missing-baseline `review_due`; `unassessed` / `needs_review` validity. Web/full copy/Markdown must show HTTP, local limit, declared length, old baseline and text/OCR/effect boundaries. Byte-only `text_pending` does not negate earlier native full-text reading. |
| R9 live UI / MCP / report | **37 real checks passed:** actual HTTP 200 / local cap / server-declared length, no invented baseline, unchanged policy/50 quotes/model note/version history/operator declaration, split counters, retained admin record, seven MCP tools, matching `policy_get`, web/copy/report, privacy and desktop/mobile layout. |
| Schema 10 backup / restore; content v10 | **Passed:** independent restore matched 10 migrations, active content v10, 11 research tasks, 5 public copies, 3 public versions, 1 original private revision/once flag, 2 valid declaration chains, 3 size observations, all source/revision manifests and 38 payloads / 2,845,171 bytes. Real ZIP 200 / limited / 3145728 / 4491713 and accounting 438 checks / 4 research matched; routine cap 2/day verified. |
| Hosted CI | Observe the workflow on the exact delivered commit; local success is not a substitute. |

Original policies, quotations, public versions, approval dates and operational declarations remain
unchanged. No legal-validity certification, complete source reread or policy-count increase is implied.

## R8 — declaration-ledger deepening, 2026-12-03 Asia/Taipei / 2026-12-02 UTC (historical)

This checkpoint reports the integration owner's observed facts for the existing two approved public
copies; it is not another complete source-reading run. Both owner-UI declarations were recorded at
**2026-12-02 18:03 UTC**, independently of the original approval timestamps.

| Gate | Confirmed result / outstanding work |
| --- | --- |
| Application / real PG | **254 application checks passed; 68 real-PG cases passed**: **8 declarations + 21 maintenance + 7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core**. The ordinary **262** entries include **8 PG skips**, not passes. Historical totals below are not added. |
| Production / immutable migration | Current deployed schema **9**. Only `maintenance_public_review_declarations` is appended; migrations **1–8**, publication content and old version `snapshot_json` remain unchanged. |
| Public declaration separation | Model `review_note` remains verbatim and labelled as a research-generation historical record. A separate operator panel/report/copy shows self-described `human / delegated_ai / unspecified`, not verified identity/qualifications or official/legal certification; no private admin note is copied. |
| Subject / chain / CAS | Exact stored public-safe canonical JSON with recursively sorted keys, no runtime window assessment, independently recomputable snapshot and previous-linked declaration hashes, full-chain tamper fail-closed, max 100/version. Current-public drift is `invalid_state`; stale CAS 409 writes nothing and is never automatically resent. |
| Real owner / public acceptance | **48 checks, all PASS**: actor unselected/confirmations unchecked; explicit owner-UI declarations; historical text unchanged; SHA recomputation; CAS 409; public histories/panels, reports/copy, all **71 quotations**, desktop/mobile and privacy. This is bounded acceptance, not exhaustive legal/source/accessibility certification. |
| Two existing declarations | Nansha **50-quote** and Shenzhen **21-quote** copies each explicitly received `delegated_ai` revision **1**. New `declared_at` does not backdate `approved_at`; policies, history, scope, approval dates and private originals remain unchanged. |
| Scheduling safety | Explicit terminal failed/cancelled supplement rejection releases capacity only for the owning admin; approval remains blocked, no old-completed restoration/retry, uncertain/running states retained. All-seed-health SQL filtering before LIMIT 250 prevents a healthy 251st watch from starvation and debits only one reservation. |
| Research / capacity | **0 new model work** this round. Actual UTC-day research usage stays **4**, configuration **2 research admissions/day**, **600 source checks/day**, **pending 10**; no reset or enlarged allowance. |
| Schema 9 backup / restore | **PASS:** independent restore matched 9 migrations, active content v9, 11 research tasks, 5 public copies, 3 public versions, 1 private original revision/once flag, 2 public declarations and 38 originals / 2,845,171 bytes. All public/version/revision/declaration/source manifests, both snapshot/declaration chains and every payload SHA matched. UTC accounting 432 checks / 4 research admissions and routine research cap 2/day matched. |
| Final MCP / copy / input | **15 additional checks passed:** seven MCP tools remain; both `policy_get` declarations and all 71 quotations match public HTTP; complete copy includes revision and hashes; invalid multiline statement sends no POST; logout clears subject; unmanaged copies have no invalid history button; mobile hashes wrap and no browser error occurred. |
| Hosted CI | Consult the workflow for the exact delivered commit; local passing evidence is not a hosted-CI substitute. |

Older managed versions without declarations remain `not_declared` / `latest:null`, never automatic
human review; unmanaged content has `version:null`. Withdrawal hides public old history and declarations.
This pass does not deploy Docker/WSL, service TLS or Cloudflare. See [testing](<testing.md>),
[API](<api.md>) and [operations](<operations.md>) for exact bounds. The sections below are historical.

## R7 — two-document acceptance checkpoint, 2026-12-02 UTC (historical)

The authorized increment is exactly two new managed candidate studies, Nansha then Shenzhen in one
native slot. Actual daily admissions increased2→4 without resetting the original2. The configured
limit was restored to2/day before service startup; source600/day and pending10 remained unchanged.
Nansha’s one-time same-session supplement adds a real model turn, not a third study; admissions do
not impose a hard fee, turn or cancellation limit.

| Gate | Confirmed result / outstanding work |
| --- | --- |
| Current application and isolated PG | **240 application checks;57 real-PG cases passed** (7 supplement +18 maintenance +7 discovery +5 archives +5 public-service +15 core). These totals exclude earlier historical counts. |
| Source repair / migration | Static hidden attachment anchors are retained separately from body text and ordinary discovery:40 attachment links versus120 ordinary HTML links, same-host observed URL/title/kind, no script execution.200 replaces persisted links;304/failure preserves them; changed attachment URLs advance generation. Schema8 appends link storage, private evidence/review revisions and durable supplement-once state;1–7 stay immutable. |
| Nansha study | Completed with17 PDF pages read in two calls, ZIP listing14 entries and two selected DOCX members of34/29 paragraphs. Independent full-page/paragraph matching passed50/50 quotes and source/member hash checks. The pre-supplement5-quote JSON/review digest remains revision1; the five original quotations are unchanged. |
| Shenzhen study | Completed with3 official documents (notice,2025 extension,2023 rules) and21/21 independent full-paragraph quote matches. |
| Evidence limits | Both remain partial. Nansha11/6–11/27 window is closed. Shenzhen retains unknown start,12/31 end and “24时前成功提交”; no fabricated timestamp precision/timezone. Rules/templates not fully read and later changes remain explicit gaps. |
| Review / public history / downloads |8 explicit owner-UI AI operational review checks,10 private delivery checks and37 real public-delivery checks passed. Two new independently versioned policy copies were published; all71 quotations, scope/gaps, MCP search/get, desktop/mobile details, histories and report downloads matched. All3 previous public copies remain. This is not a human legal certification. |
| Private/public separation | The older private Nansha5-quote and Shenzhen27-quote studies stay unchanged and unpublished. Post-publication catalogue:5 copies,including2 of the same tax benefit; copy count is not unique-policy count. |
| Backup | Final schema8 independent restore passed:8 migrations,11 research tasks,5 public copies,106 watches,3 public versions,1 original private revision/once flag and38 originals/2,845,171 bytes matched. Public/review/revision/source manifests and every payload SHA-256 matched; active system content v8 and daily431 checks/4 admissions matched, routine cap2/day verified. |
| Hosted CI | Verify the workflow result on the exact delivered commit; [workflow runs](https://github.com/copypasteltd/gov-data-collector-MCP/actions) are authoritative. Local passing evidence is not substituted for hosted CI. |

The release target is usable delivery of these two bounded cases, including actual review and public
report download. Study completion alone does not satisfy that target, and this update does not certify
nationwide policy coverage, legal completeness, hard cancellation or all future unattended operation.
Earlier evidence below is historical and is not added to current totals.

## R5 — observed directory title completion (historical)

A real Nansha directory exposed an ellipsized visible label while its `title` attribute carried the
full third-payment application-notice title. The inert inspector now uses that attribute only when it
strictly extends the same ellipsized prefix (at least8 characters), is not itself truncated and remains
within400 characters. Complete labels and unrelated attributes are not replaced. Metadata stays
untrusted; it is neither policy evidence nor an instruction.

Only a `new` candidate can receive this completion; its ID, URL and first-seen time stay unchanged.
Admitted/dismissed titles and decisions remain frozen. A scheduled source check omits conditional
headers when pending truncated titles still need a full response, within existing source budgets.
The real candidate completed its full title in production while all five candidate identities/statuses
and the dismissed title stayed unchanged; model usage remained2. The actual notices include ended
application periods and unread supporting material, so title completion never implies eligibility or
current availability.

Verified:226 application checks and46 real PostgreSQL cases:7 discovery,14 maintenance,5 archives,
5 public-service and15 core. The public/core suites were repeated successfully before final delivery. No schema or research budget change; two new
real candidate research results remain outstanding.

## R4 candidate/archive checkpoint — 2026-12-02

These historical integration results describe the r4 checkpoint. Implementation/testing alone does
not complete external-service acceptance; current r7 gates are listed above.

| Check | Reported evidence / remaining boundary |
| --- | --- |
| Application suite | **220 passed**, including private raw-byte handoff, missing-archive baseline refresh, archive-failure isolation and discovery regressions. |
| Isolated real PostgreSQL | **45 passed**:6 discovery +14 maintenance +5 public-service +15 core +5 dedicated archives. Includes active-versus-historical source health and recovered-result capacity/no-new-debit checks. Fixtures are synthetic, not policy findings. |
| Dedicated archive PG run | All **5 cases passed** in a focused real-PG rerun: restart persistence, bounded parallel retention,304 semantics, stale-source rejection and corrupt-payload refusal. |
| Candidate UI | **15 bounded live checks passed**:5 real candidates; non-admin403; blank-note block; budget429 without child; mode round trip, no browser storage, logout and mobile. Existing published Nansha same-URL candidate was dismissed, retaining1 history and4 new candidates. This is no new-policy native research. |
| Deployed accumulation | Healthy schema7 / HTTP200 reported. Two authorized parent topics only: Nansha talent/employment/entrepreneurship/subsidies and Shenzhen employment/entrepreneurship/training subsidies, each discovery limit5. Source inspection limit changed240→600/UTC with240 consumed checks preserved; verification snapshot390/600, never-checked0, due0 and18 active exceptions;19 recorded failures include one retired source. Zero backlog is not every-source success. Research2/day and pending10 unchanged. |
| Archive activation and UI | **10 archive unit and12 real UI checks passed**. Production retained12 originals/654,105 bytes at the verification snapshot. The official ZIP251,816 bytes downloaded through the owner browser and rehashed to `eca573ee78b1f6e69778135653057e0988415221b66b09c93a7e5808c25089a4`; anonymous401/non-admin403, fixed binary filename, no inline execution, no credential storage, logout cleanup and mobile layout passed. Responses use octet-stream, attachment, nosniff, sandbox CSP and no-store. |
| New document-native execution | Two fresh-document native studies have **not run**. Today’s2 research admissions were consumed; unanswered extra-quota requests are not permission. No continuous policy/data growth is claimed. |
| Private/public boundary | The27-quote Shenzhen study explicitly marked private stays private. Public catalogue remains3 copies, including2 copies of the same national tax benefit;3 is not3 unique policy identities. Private material is not repurposed to fill the catalogue. |
| Schema7 delivery restore | A fresh dump restored to an independent verification DB:7 migrations,9 research,3 public copies,104 watches,5 candidate decisions,12 originals/654,105 bytes and UTC390 checks/2 research matched. All12 original payload SHA-256 values and the archive manifest matched. |
| Hosted CI / broad readiness | No new CI execution, nationwide coverage, legal-current completeness or all-future unattended-operation claim. |

The stored-original capture, private download and independently restored schema7 bytes/metadata are verified.
An authorized real new-document research/review cycle remains outstanding. Candidate/source/archive
counts alone cannot satisfy those gates. Maintenance raw attachment checks preserve
attachment_text_unavailable; they do not prove DOCX/XLSX/ZIP text extraction. Existing native document
and PDF evidence remains separate. Current [API](<api.md>) and [operations](<operations.md>) describe
these boundaries; earlier verification sections below are historical.

## R3 document and report delivery — 2026-12-02

The following results are the integration owner’s reports. This documentation pass only read local
files and edited the eight authorized documentation files; it did not run Git, databases, SSH, network,
browser, credential, Docker or WSL operations. Private IDs/hosts/credentials are omitted.

| R3 check | Reported result / remaining boundary |
| --- | --- |
| Application suite | **185 passed**:151 prior +30 report +4 provenance. Supersedes the151 total below; not an additional185 plus151. |
| Native document safety/registration | **41 passed**, including actual official `defineTool` registration. Windows workers were slow but exit0. Standard-library Python3 only; no new pip dependencies. |
| Isolated PostgreSQL | **31 passed**:5 public-service +15 core +11 maintenance. Original29 reran successfully; two new failure/provenance cases passed. All fixtures are synthetic, not authentic policies. |
| Real official ZIP/core read | Nansha ZIP251,816 bytes, SHA-256 `eca573ee78b1f6e69778135653057e0988415221b66b09c93a7e5808c25089a4`. Selected DOCX returned all58 paragraphs with no next page; repeated reads matched byte hashes and blocks exactly. |
| Nested coverage/name handling | Two-member nested chain read with explicit partial5/32 coverage. Legacy names retained their observed opaque CP437 form; no claim of correct Chinese decoding. |
| Official bundle preflight | Independent SDK session/workdir handshake passed without a model prompt. Earlier failed probe retained separately; no automatic replay or retroactive pass. |
| Original service activation | Health confirmed after r3 activation; schema remains5, stored counts/budgets preserved. No new publication or coverage count implied. |
| Actual native attachment study | Private study completed with two observed `read_policy_document` calls, one policy/five quotes at P7/P15/P17/P42/P43, and persisted source/member hashes, final URL, exact member chain/version. Only selected58-paragraph text read; other attachments/rules stay unverified, partial retained and no publication. |
| Direct HTTP reports | Public200,45,430 bytes/67 quotes; owner200,29,918 bytes/27 quotes. Attachment/nosniff verified, private anonymous401 and cross-owner404. |
| Live report UI/MCP | **15 checks passed**: seven MCP tools, report27 private quotes, public download67 quotes, owner Blob without Key leakage, button recovery, no browser storage, logout, mobile layout and no browser errors. Bounded acceptance, not universal client certification. |
| Independent native evidence check | Five of five quotes matched whole paragraphs at the exact locator in a separate trusted core read; source/member SHA-256 and the exact member chain also matched. The real study remained private and partial. |
| Delivery backup restore | A fresh dump restored to an independent verification DB with 5 migrations, 9 research tasks, 3 publications, 104 watches, 1 managed version, identical UTC240/2 usage and the retained document-provenance record. Reports remain derived from the restored structured results. |
| Hosted CI | No new green-CI claim without observed execution. |

Implemented scope: native `read_policy_document` for bounded DOCX/XLSX/ZIP reads; optional observed
source/member hashes, final URL, member chain and extractor version; saved-structure Markdown export
through existing `research_get(view:"report")`, owner HTTP download and public detail download.
The public MCP count remains seven; existing PDF support remains separate. Reports do not rerun a model
or read a native report file. Failed partial results retain their failed state, missing results return409,
and public exports use whitelisted public context only. No automatic publication, schema6, data-scope
backfill, service TLS or Cloudflare change is part of this update.

[API](<api.md>), [runtime setup](<runtime-setup.md>) and [testing](<testing.md>) retain the exact
selection, provenance, safe-download and evidence boundaries. Earlier sections below are historical.

## R2 reliability verification — 2026-12-02

Implementation descriptions are source-backed; results below are reports from the integration owner,
not reruns by the documentation author. The integration owner additionally verified the deployed
process, real browser flow and ordinary strict source fetch below. Private IDs, hosts and credentials
are not included.

| R2 check | Reported result / remaining boundary |
| --- | --- |
| DB-free suite | **151 passed**: prior 97 + 34 window + 7 TLS + 12 queue + 1 private-window service. Not a live-runtime, DB or deployment claim. |
| Public-service PG | **3 passed**, including 240 JS/SQL boundary comparisons, read-only evidence and publication scope isolation. Comparisons are inside the three cases. |
| Core PG rerun | **15 passed**, after updating two old fixture expectations for assessed windows. |
| Maintenance PG rerun | **11 passed**, including fresh seed baseline and approved review context; combined current isolated PG count is **29**, not 29 plus 240. |
| Migration | Migration **5** applied to the original service DB; prior migrations 1–4 stayed immutable. Original publications/watches and UTC 240/2 usage were preserved. No private-scope auto-backfill or stored-window rewrite. |
| Staging / deployed process / service API | Verified HTTP health and migration 5 after a runtime-file preflight. A first incomplete release was rolled back before correction; it is not counted as a successful activation. |
| New desktop/mobile UI and copy | 14 bounded live checks passed: actual usage/backlog/waiting, current versus recorded windows, explicitly published scope, unchanged quote, owner Key memory/logout, mobile width, and explicit withdrawal of the temporary real-study copy. |
| Live ordinary source TLS fetch | Ordinary inspectSource returned 200 with title/content hash on the authorized Linux host using strict certificate verification and one exact EC-point compatibility retry. Source compatibility does not deploy service HTTPS/Cloudflare. |
| Real MCP client / zero-seed research | Seven-tool/public/private isolation rerun passed. A new URL-free private study autonomously found the official Shenzhen notice and completed with 27/27 quotations matched to a separate full-text fetch. It kept partial and unknown unified application dates and remained unpublished. |
| Hosted CI | Not claimed green until actual execution is inspected. |

The already-reviewed 67-quote version 1 is not silently replaced by the later invalid-date study; that
study remains nonpublic unless explicit evidence-gated recovery and separate review succeed.
Scope remains seven MCP tools, scoped HTTP owner publication, PostgreSQL-only storage and maintenance
safe defaults off/120 checks; no Docker/WSL, external ingress or new account platform.
See [API](<api.md>), [operations](<operations.md>) and [test boundaries](<testing.md>).

## Previous continuous service verification — 2026-12-02

This earlier integration pass superseded the original repository DB-free count below, not its diagram
provenance. The following **historical v1 evidence** came from the authorized HTTP service and
separate PostgreSQL verification databases; it is not a new r2 deployment/browser run:

| Check | Observed result and boundary |
| --- | --- |
| Previous build and DB-free suite | TypeScript build, 97 checks passed; database bodies are separate |
| Maintenance PostgreSQL | 9 guarded cases passed, including UTC budgets/restart leases, ETag rollback, immutable review/version, replacement rollback, explicit region links and same-topic cooldown |
| Native result contract | Staged pure validator was executed during a real non-admin client's bounded research; the result completed with one quotation, partial=true and no automatic publication |
| Real incremental publication | Official notification and archived ZIP/DOCX extracts supported 67/67 exact quotations; real owner UI sent no approval before acknowledgements, then one explicit approval creating managed version 1 |
| Console/browser | Desktop/mobile, Key memory/no-storage, edit/save/pause, disabled-new-theme, logout, source status and public partial/version display verified; bounded checks, not a complete accessibility audit |
| Client separation | Original seven MCP tools discovered; public search/detail worked; non-admin management denied and another owner's private research inaccessible |
| Runtime continuity | After restart, UTC maintenance usage remained 240 checks / 2 research admissions; no budget reset or prompt replay |
| Backup restore | A new PG dump restored successfully into an independent verification DB; 4 migrations, 7 research tasks, 3 publications, 104 watches, 374 sources, 1 review, 1 managed version, 5 geography links and the same daily usage matched |
| System-internal content | Immutable method v2 imported into the original PostgreSQL content surface, keeping administrative and legal-effect gaps; v1 remains unchanged |

The catalogue's three copies are not three unique policy identities: two older entries describe the
same national tax benefit. One later maintenance study retained an invalid window and stayed failed;
it was not silently published or merged into the reviewed result. Source checks, legal validity,
coverage and publication remain separate facts. TLS/CF exposure remains the operator's later work.
Private configurations, keys, business IDs, native sessions, backup archives and browser artifacts
are not distributed in this public source repository. The hosted CI result must still be read after push.

## Earlier repository release evidence

Verified against an independent export of the staged files. No personal environment files, running application, model, production database, Docker or WSL were used. Source-backed diagrams pin commit `7ba6e551f82b2682fd5b1c1fee98d24275487ae8`; documentation/public-data changes do not alter those cited source bytes.

| Check | Observed result |
| --- | --- |
| Locked installation | `npm ci --prefix build` succeeded in the clean export |
| TypeScript | `npm run build --prefix build` succeeded |
| Application checks | 71 passed, 0 failed: 70 unit checks + 1 pure geography fixture check; real DB suite bodies were not executed without explicit test URLs |
| PDF boundaries | 10 passed, 0 failed, 1 native registration test explicitly skipped because the official native dependencies were not installed in the application tree |
| Public distribution | Both import-compatible datasets validated; policy_links empty and mapped research counters zero; IDs, sources, evidence and method-area references checked |
| Documentation links | 26 Markdown files and 382 relative references passed before this final report was added; the final link checker runs again for the commit |
| Publication scan | Actual staged blobs and tracked content checked for credential patterns, deployed private addresses, host-local paths and deployed business identifiers; no findings. This is defense in depth, not a guarantee that every possible secret format is detected. |
| Exact archived bytes | Git attributes preserve evidence and standalone HTML bytes rather than normalizing their original whitespace or invalidating hashes |
| Archify | Both candidates passed showcase validation, delivery and strict source/provenance checks; automated browser gate failed in the Windows toolchain. No browser or visual pass is claimed. |
| draw.io | Editable four-page XML, source semantics and structural checks passed; 28 connector crossing warnings remain, no node overlaps or through-node routes. PNG/SVG are XML-subset previews, not native exports. |
| Roadmap | Bilingual dates/dependency graph/calendar consistency checked; dates are estimates, not commitments; no scheduler created |

GitHub Actions is supplied in the repository; its result must be inspected separately after push. Local success is not presented as a completed hosted-CI run. See [diagram atlas](<diagrams/README.md>), [test boundaries](<testing.md>) and [data provenance](<data-provenance.md>).

本次验证的是公开仓库的干净检出，不是重新认证全部政策来源或当前法定区划完整性。私密客户端配置、密钥、模型中转地址、研究会话、生产业务映射、数据库备份、浏览器资料和旧原型均未纳入仓库。政府归档脚本只作不可信原件保存，不执行。
