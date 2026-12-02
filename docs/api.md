# MCP and HTTP API

For practical seven-tool use, connection configuration, task templates and the standard-library client,
start with the [complete policy-research-mcp skill](<../skills/policy-research-mcp/SKILL.md>) and
[quickstart](<../skills/policy-research-mcp/references/quickstart.md>). Skill instructions do not add tools,
credentials, publication authority or model budget.

## Public skill resources

GET/HEAD `/skill.md` and `/SKILL.md` return a fixed 307 Location to
`/skills/policy-research-mcp/SKILL.md`. The canonical entry and exactly 18 supporting files are
served from a fixed allowlist; relative links stay within that skill directory. GET/HEAD
`/skills/policy-research-mcp.zip` returns the complete 19-file package as an attachment.
Markdown is inline UTF-8 text/markdown, scripts/YAML are text/plain and JSON is application/json.
Responses include no-cache, nosniff and a restrictive document CSP. Unknown paths, traversal and
symlink resources are not exposed. Other methods return 405; absent built files return 503/not_ready.

Skill documentation is anonymous even when anonymous policy reads are disabled; it grants no private
research access. `/api/service` adds `skill_url`, `skill_canonical_url` and `skill_download_url` alongside
`mcp_url`; all use the explicit public base URL when configured. Forwarded headers are not trusted to
select these addresses. The [HTTPS guide](<reverse-proxy.md>) explains port 38970 and root-domain ingress.

## R13 — public version directory and selected stored snapshots

These new **GET-only** routes use the existing public-read policy and return **Cache-Control: no-store**.
With `anonymousPublicRead=false` an ordinary authenticated Key is required (**401** without it); an admin
role is not required. Anonymous public UI requests omit Authorization. No new MCP tool, schema migration,
model call, publication or maintenance write is introduced. R12/R11 and older counts remain historical.

### Metadata-only version directory

`GET /api/publications/:anchorId/versions?limit=10&before_version=2`

- `limit`: integer **1–20**, default **10**. Optional `before_version`: integer **1–2147483647**.
- Select versions in descending order, using `version < before_version` when present and **limit + 1**
  for next-page detection. Read only directory metadata/policy references, not 250 complete snapshots
  followed by client-side pagination. `next_before_version` is the continuation cursor or null at the end.
- `anchor_public_id` preserves the caller's requested anchor, even when it is an older version;
  `current_public_id` identifies the same series' real current public copy.

~~~text
{
  anchor_public_id, current_public_id,
  items: [{
    version, public_id, reviewed_at, published_at, updated_at, title,
    partial, policy_count, evidence_count, is_current,
    policies: [{policy_id, title}]
  }],
  total, next_before_version, notice
}
~~~

Policy navigation uses the returned actual `policies` references. `evidence_count` counts saved
policy-level and package-level evidence records: **these two layers can repeat the same quote**.
It is a record-reference count, not a count of unique quotations, sources or legal conclusions.

### Exact selected-version snapshot and detail

`GET /api/publications/:id/snapshot`

~~~text
{
  archived: true, public_id, version, reviewed_at, is_current, current_public_id,
  snapshot_sha256, publication, operational_review, notice
}
~~~

`publication` is strictly the original stored public snapshot, not a current DTO or a reconstructed
JSON substitute. `operational_review` belongs to the **selected version**. Original approval/review time
is distinct from any later declaration time. Validation follows `projectPublicReviewSnapshot` and the
canonical SHA-256 contract; unexpected nested private keys, invalid stored shape or bad SHA fail closed
with **409**, without partial content, stripping-and-serving or original-JSON reconstruction.

`GET /api/publications/:id/snapshot/policies/:policyId` returns the existing public detail DTO for that
saved policy, with:

~~~text
archive: {
  version, reviewed_at, is_current, current_public_id, snapshot_sha256,
  mode: "stored_public_snapshot", notice
}
~~~

Saved application-window status, dates and note are unchanged. No `deriveWindow`/today-calendar
assessment runs; `maintenance` is omitted rather than filled from current inspection/source facts.
Original quotations, document locators/hashes and model `review_note` stay exact. A snapshot remains
an archive view even with `is_current:true`; it does not certify present availability or legal effect.

`GET /api/publications/:id/snapshot/policies/:policyId/report` is a **real Markdown attachment** for
the selected saved policy. Historical header/version, original approval time, snapshot hash, current
pointer, original quotations/document metadata and verbatim model note refer to that snapshot. It never
substitutes the current detail/source inspection or today's application-calendar assessment. The body
and download headers, including Content-Length, were checked separately from simulated UI links.

### Shared consistency, visibility and errors

Versions, snapshot, historical detail and report share **`repo.readPublicSnapshot`**, one repeatable-read
read-only request snapshot. The selected version must be from the same managed series and that series
must have a **real current public copy**. Cross-series/missing policy references, demo/unmanaged targets
and unknown IDs return **404**. Withdrawal of current makes **all old/current archives and public
declaration history 404**, without deleting or proving the absence of retained history. Already
established in-flight RR reads can complete consistently; the next request sees withdrawal and 404.
No permanent snapshot is promised across separate pages or HTTP requests.

Parameter errors return **400**; non-GET requests on these routes return **405**; unknown/unavailable
identities return **404**; corrupt stored snapshots return **409 without a partial body**. Replaced old
live IDs still return 404 from the current-detail route; neither private nor current fallback is added.
The older `GET /api/publications/:id/history` remains compatible with its original sanitizer and shape.
It is **not** retroactively changed to this metadata pagination or strict stored-snapshot contract.

### Browser archive contract

The current-detail operator-declaration panel links to `#/versions/:id`; directory policy references
link to `#/versions/:id/:policyId`. Directory pages contain **10** versions. The count label explicitly
warns that policy/package **two-layer records can repeat**, rather than presenting unique citations.
A strong historical banner is mandatory even when selected is current. Quotes/CRLF/scripts are inert
`textContent`, and the original model note is exact. Copy includes version/hash/original approval time;
report links target the selected snapshot route. Declaration version/hash/approved-time mismatch refuses
the **whole historical body plus copy/report entry**, not just a warning beside usable content.

On paging failure, retain already read pages as uncertain and allow explicit **same-cursor retry**.
Cursor/total/current-pointer changes stop paging and require re-entry; withdrawal/unknown is not an empty
successful directory. Anonymous calls omit Authorization; both **390 px** mobile views avoid overflow.

## R12 — current-candidate admission diagnostics (schema 10)

This extends the existing **admin-only** `GET /api/admin/maintenance/candidates`; there is no new
endpoint or public/MCP field. The existing page envelope and filters remain. Each HTTP item now
includes `admission` with these fields:

| Field | Meaning |
| --- | --- |
| `eligible` | Current manual-admission advice, not a reservation. |
| `automatic_eligible` | Current automatic-admission advice, including the extra automatic gates. |
| `blockers[]` / `automatic_blockers[]` | Concrete blocker codes for the corresponding mode. |
| `checked_at` | Assessment instant shared by that snapshot's diagnostics. |
| `earliest_budget_reset_at` | UTC daily-budget reset instant when a budget condition applies, otherwise `null`; not an execution time. |
| `budget` | Only `research_used`, `research_limit`, `unresolved_runs`, `pending_limit`, `unresearched_children`, `child_limit`. |
| `notice` | Scope/instantaneous-advice limitation. |

Global facts, page count, candidate page and parent/source joins are read within **one repeatable-read,
read-only snapshot**. Queries are SELECT-only: no daily-budget row creation/update, worker kick,
reservation or model call. No other user's private queue IDs, targets or identity are returned.
An older in-process `listCandidates` caller without configuration may retain its old payload;
HTTP always supplies diagnostics. `eligible` does not certify runtime availability/capabilities.

### Manual and automatic blocker codes

Manual admission rechecks the global enable/research switches, research budget, pending and
unresearched-child caps, plus the current parent/source/document authorization. Review **or** auto
parent mode permits manual registration even while executor work exists, but never bypasses those
budget/capacity gates. Automatic admission requires auto mode and additionally blocks on unsettled
native work or queued research. `automatic_blockers` includes the applicable manual blockers.

| Code | Condition |
| --- | --- |
| `candidate_not_new` | Already admitted/dismissed; no new decision form. An admitted retry still returns its existing child. |
| `maintenance_paused` | Global maintenance is disabled. |
| `auto_research_disabled` | Global research switch is disabled. |
| `research_budget_exhausted` | Actual UTC-day research usage has reached/exceeded the configured limit. |
| `pending_capacity_full` | Unresolved-run capacity is full. |
| `child_capacity_full` | Unresearched-child capacity is full. |
| `parent_nested` | Parent is itself nested. |
| `parent_paused` | Parent is paused. |
| `parent_research_disabled` | Parent research is disabled. |
| `parent_discovery_off` | Parent discovery is off. |
| `source_missing` | Referenced source cannot be resolved under the parent. |
| `source_not_seed` | Referenced source is not a seed. |
| `source_retired` | Referenced source is disabled/retired. |
| `source_not_current` | Source URL is no longer in the current parent's `seed_urls`. |
| `invalid_document` | Item type, concrete document path, policy-title signal or exclusion rules fail. |
| `terms_mismatch` | Candidate no longer matches current literal authorized terms. |
| `parent_review_required` | Automatic only: parent is review rather than auto. |
| `native_work_unsettled` | Automatic only: native work has not settled. |
| `research_queued` | Automatic only: research is already queued. |

### Current authorization and write semantics

`candidateDocumentBlockers` and `currentCandidateBlockers` share the pure extraction rules for
original item type, concrete-document path, literal keywords, policy-title signal and exclusions.
Admission rechecks source ownership by parent, `kind=seed`, enabled state and membership of its URL
in the current parent's `seed_urls`, together with current terms. The original advisory-40 lock and
budget gates stay in the write transaction. Parent paused/off/nested/research-disabled states block
new admission. Obsolete candidates stay `new`; they are neither deleted nor auto-dismissed.

This does **not** reconstruct an historical redirect's final host or require candidate host to equal
the original seed host. The existing safe cross-government redirect remains allowed; extraction's
same-host check is relative to its safely fetched page. Legacy host provenance is not guessed,
backfilled or given new DDL. The pure classifier does not mutate the observed candidate.

Automatic `admitNext` applies current-seed and literal-term necessary SQL prefilters **before its
bounded 250-row selection**, then runs the shared pure checks. Obsolete old-source/old-term heads
cannot starve the later valid regression candidate. This is a bounded candidate pass, not unlimited
whole-site scanning. Creating only a document child never debits research; the existing research
reservation is the debit point. The service handles existing pending/reserved submission first with
its original gates, without applying the new-admission daily limit again to already reserved work.
An admitted retry remains idempotent despite later configuration/budget changes; dismissed never
revives. Child publication series and nonrecursive discovery remain unchanged.

### Console contract

For each new candidate the console shows both admission modes, specific Chinese blockers, actual
usage/limits, `checked_at` and any conditional UTC reset. **4 used / 2 configured** is normal budget
waiting, not a service fault. Manual admission requires a complete, nonstale DTO with literal
`eligible:true`; missing/malformed/stale data disables it, and the click handler enforces the same
condition even if DOM `disabled` is removed. Dismissal needs a nonblank note but no eligibility.
Every shared mutation invalidates old diagnostics at its start. After **409/429**, explicitly refresh
and reread; never auto-resend. Admitted/dismissed history has no form. Header-only in-memory Key,
401/403 handling, logout cleanup and mobile behavior are preserved. See [operations](<operations.md>).

## R11 — private owner inspection, preflight and HTTP result CAS

Schema stays **10**, with no migration and still **seven MCP tools**. This section supersedes older
HTTP payload examples below where they omit the now-required result digest.

### Read-only supplement status and private original history

`GET /api/admin/maintenance/research/{research_id}/supplement-status` requires the owning admin.
It returns a read-only DTO with exactly these documented fields:

~~~text
{
  research_id, review_id, run_id, review_status, run_status,
  research_status, research_stage, result_sha256, once_used,
  history_count, hint_count,
  hints: [{ parent_url, attachments: [{ url, title, kind }] }],
  eligible, blockers, can_approve, can_reject,
  runtime_ready, supports_supplement, checked_at, notice
}
~~~

This is advisory, not reservation: no model call, once consumption or capacity hold. The POST must
revalidate eligibility and CAS. Hints are observed links, not proof their contents were read. Status
and evidence-history requests fail independently; unknown/failed is not an empty list or zero count.

The existing `GET .../evidence-history` validates research identity, review identity and SHA-256
integrity before returning at most **one complete original snapshot**. Do not trim it to metadata or
summary: retain old reason, scope, summary, conditions/exceptions, documents/member metadata, every
original quotation plus locator, and gaps. UI text uses original `textContent`, including quote
whitespace/CRLF; malicious HTML/scripts are inert text, never executable markup. No public history
route or external private-draft link is introduced. Corrupt history returns **409** fail closed,
never partial JSON. Anonymous access is **401**; a non-admin key is **403**; another owner's status
is **403** and evidence history is **404**. Use returned IDs, never a URL or Key as an ID. Browser
credentials exist only in memory and Authorization headers; logout clears private originals/forms.

### Required digest on supplement, approve and reject: compatibility change

All three HTTP POSTs require `expected_result_sha256` matching the actually inspected current
result: exactly **64 lowercase hex characters**. Missing or malformed is **400**. Stale is **409**,
with zero writes inside the existing transaction. The server rechecks the guarded SHA at write time;
a preflight response does not authorize a later changed result. An old tab cannot approve a new
supplement it has not read. Internal helper parameters remain optional for existing test callers;
HTTP clients must change and receive no such exemption.

~~~text
POST /api/admin/maintenance/research/{research_id}/supplement-evidence
{
  "expected_result_sha256": "<64 lowercase hex characters from the inspected result>",
  "confirm_supplement": true,
  "note": "Reason for this one-time extra model turn; 1–2000 characters"
}

POST /api/admin/maintenance/reviews/{review_id}/reject
{
  "expected_result_sha256": "<64 lowercase hex characters from the inspected result>",
  "note": "Reason for rejection"
}
~~~

Approve adds the same required digest to the existing privacy/gap/source-change/public-confirmation
payload; those gates remain mandatory as applicable and unchecked by default. Accepted supplement
submission is not completed evidence, approval or publication. It uses one extra turn in the original
native session, not new research. Preserve old files and the private PG revision before replacement.
Global busy state prevents double-click submission; after **409/404/network unknown**, clear the
context, explicitly reread and reconcile. Never automatically resend or reset the durable once flag.

### Owner review filters and operation state

`GET /api/admin/maintenance/reviews` filters by the current principal's ownership and accepts
pending / approved / rejected; endpoint limit remains **1–100**, default **50**. UI uses the active
status filter and at most **50**, including readback of approved/rejected entries. The final owner-
filter patch is deployed and verified healthy; approved-filter readback passed production acceptance. The review detail GET uses the same
repeatable-read scope and includes `operation_status`. Missing status, identity or digest, or a
mismatched run, gives no review form. Advisory capabilities cannot replace server enforcement.

- Only a matching current **completed** result can be approved.
- **running / starting / interrupted / cancel-pending** work cannot be approved or rejected.
- With the durable once flag set, actual research **failed/cancelled**, a pending review and run still
  **awaiting_review**, only explicit rejection is available. Do not restore old completed state,
  publish the old result or enable retry.
- Published or once-used results have no supplement submit form. An eligible form starts with its
  one-extra-model-turn confirmation unchecked and requires a note.

Evidence is separated in [testing](<testing.md>): the final owner-filter patch passed **9 HTTP /
92 total real-PG** checks and **34 simulated-API Playwright** checks. The final patch is deployed
and healthy; **39 production read-only checks PASS**, all browser GETs with zero production writes,
including five-copy / 149-quote / declaration preservation. Independent restore matched content v12,
the original private revision/once flag, reviews, declaration chains, source observations and all
38 payload hashes. Hosted CI is checked on the exact delivered commit. R10 and earlier counts are historical.

## R10 — public-read snapshot contract (schema 10, no new API)

`Repository.readPublicSnapshot` owns a callback-scoped, same-repository AsyncLocalStorage context.
Its outer read borrows **one PoolClient** and begins **one** `BEGIN REPEATABLE READ READ ONLY`.
Nested reads on that repository reuse the client and transaction without another borrow or BEGIN.
The scope covers base policies/catalog rows, maintenance/source facts and declaration target/ledger;
these layers must not be composed from unrelated repository instances.

`PolicyService` public detail/get/catalog/search paths enter this scope; private branches do not
change. Catalog count, page and facets were already repeatable-read: R10 extends their scope through
metadata hydration, preserving existing filters and ordering. The public report path obtains its
complete DTO in the scope, releases the connection, then renders. There are still **seven MCP tools**;
there is **no new endpoint, public API, HTTP transaction input or client parameter**.

| Invariant | Required behavior |
| --- | --- |
| Dependency binding | Constructor dependencies `MaintenanceRepository` and `PublicReviewDeclarationStore` must satisfy `usesRepository` for the exact same Repository. A mismatch is `invalid_state`; never stitch repositories together. |
| One assessment instant | By default, capture database `transaction_timestamp()` once and use it for SQL `policy_window_assessment`, JS `deriveWindow` and source freshness. A process-only injectable test clock supplies one defensively copied Date, not an HTTP field. |
| Lifecycle | Mark context inactive on every scope exit, including exceptions. Reject late callbacks or expired-client access; errors roll back and release the connection. Nested reads cannot extend an expired scope. |
| Read-only | Reject nested writes and migrations. PostgreSQL READ ONLY also rejects database writes; an application guard is not the only protection. |
| Isolation | Independent concurrent requests have independent contexts, including equal policy IDs in separate unmanaged data. No global cache, cross-repository composition or model/browser/network-held context. |
| Stored identity | Compare statement/hash integrity against the exact stored public-safe snapshot and verify the ledger chain. Runtime window DTOs are derived output, never digest subjects or replacement stored snapshots. |

### Visibility and withdrawal boundary

Once a read has established its old snapshot, a later committed source check, declaration revision,
withdrawal or approved replacement does not require that in-flight response to mix in the new state.
It may finish with the complete old policy, metadata and declaration. A new read sees changes
committed before its snapshot: a withdrawn detail is 404 and catalog/search omit it. Withdrawal
retains the existing public-history visibility gate; it is not a promise to erase previously delivered
data or to keep separate HTTP/page requests on one permanent snapshot.

Approved replacement A → B still requires the existing gap/source-change acknowledgements. New B
does not inherit A's declaration automatically; A's old declaration remains subject to the original
history scope. These are temporal consistency rules, not a relaxation of approval or privacy gates.

The isolated pre-fix baseline `1ce416c` reproduced mixed-time detail data after an atomic source
200 → 404 / valid declaration revision 2 commit, and catalog/search hydration 404 after withdrawal.
This was not B's declaration incorrectly bound to A or private-data leakage; withdrawal fail-closed
itself is not classified as a vulnerability. The same-ID unmanaged concurrency case is a positive
control, not a claimed old defect.

Integration results: **276 application PASS**, ordinary **292** with **16 PG skips** excluded; **83
real-PG PASS** = **8 public-read + 28 maintenance + 8 declarations + 7 supplement + 7 discovery +
5 archives + 5 public-service + 15 core**. Schema remains **10**, no migration. **57 final live
HTTP/MCP/browser/report checks passed**, preserving all five copies, 149 quotations, histories and
declarations. The schema-10 restore matched content v11, both declaration chains and all 38 payload
hashes; hosted CI is checked on the exact delivered commit. R9/R8/R7 below are historical; see
[testing](<testing.md>) and [release verification](<release-verification.md>).

## R9 — response-aware inspection contract (schema 10)

Only after a real HTTP response, `KnownFetchError` may carry the fixed safe `response_observation`
whitelist: `http_status`, `content_type`, `byte_limit`, `declared_bytes`, `final_url`. No response means
no fabricated response observation. No headers, body or partial hash are included. A server-declared
length is not a measurement of downloaded bytes; missing/unknown metadata stays null/absent as defined
by its layer. Unknown HTTP is public `null`, not HTTP 0 interpreted as official-site disappearance.
SSRF checks, all-DNS-public address pinning, strict TLS, **3 MiB / 3,145,728 bytes**, and the **20-second**
deadline are unchanged. This is not a larger-download or model-quota feature.

Append-only schema **10** adds only nullable bounded `last_byte_limit INTEGER` and
`last_declared_bytes BIGINT` to sources, and `byte_limit` / `declared_bytes` to source revisions.
Migrations **1–9** remain immutable. Existing HTTP 0 and NULL metadata are not backfilled. Failure
preserves the prior successful hash, ETag, gaps and observed links; these are retained baseline evidence,
not a complete read this period. A changed error or metadata at the same HTTP 200 still produces
revision/audit evidence. Metadata-only changes do not set dirty, advance generation or start research.

Public policy maintenance metadata adds `maintenance.inspection`:

| Field | Contract |
| --- | --- |
| `counts` | `total`, `checked`, `limited`, `failed`, `unobserved`, `baseline_missing`, `stale`, `text_pending`, `byte_only`; aggregate dimensions are not policy counts and need not be disjoint. |
| `items` | At most **30** items, only `source_url`, `kind`, `last_checked_at`, `http_status` (unknown **null**), `state`, `error_code`, `byte_limit`, `declared_bytes`, `baseline_available`, `byte_only`, `text_pending`. |
| Scope notice | Explain the bounded item range; a 30-item list is not every source, and aggregate last-check time is not every-source success. |

Freshness adds `inspection_limited` for inspection limits. Non-limit failures remain
`sources_unavailable`, with Chinese presentation “巡检响应异常”, not a claim that an official site
has vanished. Stale or missing baselines require `review_due`. Validity remains `unassessed` or
`needs_review`; no effective/legal certification follows from HTTP, hashes or freshness.
PDF/ZIP byte-only checks expose `text_pending` and explain text/OCR limits. This is the current
maintenance capability, **not a denial of earlier native full-text reading**.

Public aggregate `unavailable_sources` now excludes limit failures; `inspection_limited_sources`
counts limits, while `attention_sources` covers all active errors. Historical
`recorded_source_failures` retains failures including limits. Admin recent failures keep every error,
its inspection state, actual HTTP (unknown null) and size metadata. Public changes must not label an
HTTP 200 error/limited check as read. Web detail, complete copy and Markdown reports show actual HTTP,
local byte limit, server-declared length (**not downloaded bytes**), retained-baseline capability,
and text/OCR/legal-effect boundaries without changing policies, quotes, versions or declarations.

Integration-owner R9 evidence: schema **10** deployed; **270 application / 75 real-PG passed**
(**28 maintenance + 8 declarations + 7 supplement + 7 discovery + 5 archives + 5 public-service +
15 core**). Ordinary **278** includes **8 PG skips**, not passes. **37 live public-delivery checks**
and the **schema 10 independent restore** passed, including content v10, actual ZIP response/limit/size
metadata, preserved declaration chains and all 38 payload hashes. Hosted CI is checked for the exact
delivered commit. See
[release verification](<release-verification.md>); R8/R7 below retain historical scope.

[Overview](<../README.md>) · [中文入口](<../README.zh-CN.md>) · [Operations](<operations.md>)

## Transport and ownership

Default endpoint: `http://127.0.0.1:8790/mcp`, **Streamable HTTP**, not legacy SSE.
Use an MCP client that implements initialization and tools/call; the server uses a stateless transport
per request with JSON responses. Tasks survive a client disconnect. Closing a chat does not cancel them.
Send `Authorization: Bearer <your-service-key>`. `X-API-Key` is an alternative, not a second simultaneous
header. Username/password login is not implemented. Keys resolve to configured user ownership;
private reads/writes require that owner. Anonymous public reads default to enabled and are configurable.
Internal HTTP is not TLS; use a trusted network and operator-controlled ingress if separately required.

## Exactly seven tools

Required arguments are bold. Text is bounded and validated. Collection defaults to `public`.

| Tool | Arguments and constraints |
| --- | --- |
| `policy_search` | query ≤500, region/topic ≤200, window = empty/open/closed/upcoming/unknown/not_applicable; collection = public/research; research_id required only for research; limit 1–50 (20), offset 0–100000 (0) |
| `policy_get` | **policy_id**; collection; research_id required for research, forbidden for public |
| `research_start` | **objective** ≤6000, **idempotency_key** ≤128; region ≤200; as_of; seed_urls ≤20 HTTP(S) URLs without embedded credentials, each ≤3000; optional limits |
| `research_get` | **research_id**; view = status/result/events/report (status); after_seq = nonnegative safe integer (0), used for events |
| `research_list` | status from the lifecycle set below; limit 1–50 (20), offset 0–100000 (0) |
| `research_reply` | **research_id**, **question_id** ≤500, **answer** ≤10000, **idempotency_key** ≤128 |
| `research_cancel` | **research_id** |

Entity IDs are ≤160 characters using letters, digits, underscore or hyphen. Optional strings are not
permission to guess IDs: use returned IDs. Private search/get require the actual owner's research_id.
`as_of` preserves year/month/day precision or an explicit-timezone timestamp; it does not invent dates.
Limits accept `max_runtime_seconds` (30–86400) and `max_turns` (1–1000), further bounded by configured
ceilings (defaults 3600/100). Defaults are 900 seconds/30 turns. **Neither is a native hard execution/
cost guarantee**: duration expiry requests cancellation and native max_turns is not enforced.

## Tool-call examples

These are tools/call payloads after MCP initialization, not HTTP research-creation routes.
Generate a unique key per logical start or reply. Retry identical requests with that same key;
changing payload under an existing key conflicts. Never issue new starts just to poll.

~~~json
{"name":"research_start","arguments":{"objective":"Review current support policies and retain source gaps","region":"广东省/广州市/天河区","as_of":"2026-12-02","seed_urls":[],"idempotency_key":"CLIENT_UNIQUE_START_KEY","limits":{"max_runtime_seconds":900,"max_turns":30}}}
{"name":"research_get","arguments":{"research_id":"RETURNED_ID","view":"status"}}
{"name":"research_list","arguments":{"limit":20,"offset":0}}
{"name":"research_get","arguments":{"research_id":"RETURNED_ID","view":"events","after_seq":0}}
{"name":"research_reply","arguments":{"research_id":"RETURNED_ID","question_id":"RETURNED_QUESTION_ID","answer":"Limit the scope to the named district; keep unsupported conclusions unknown.","idempotency_key":"CLIENT_UNIQUE_REPLY_KEY"}}
{"name":"research_cancel","arguments":{"research_id":"RETURNED_ID"}}
{"name":"research_get","arguments":{"research_id":"RETURNED_ID","view":"result"}}
{"name":"research_get","arguments":{"research_id":"RETURNED_ID","view":"report"}}
{"name":"policy_search","arguments":{"collection":"public","query":"support","limit":20,"offset":0}}
{"name":"policy_get","arguments":{"collection":"research","research_id":"RETURNED_ID","policy_id":"RETURNED_POLICY_ID"}}
~~~

Send **one object per call**; the block is a sequence of examples, not one JSON document.
Reply only to a currently returned question; multiple native questions may require the JSON answer
format stated in the returned question text. An uncertain reply delivery is not replayed automatically.

## Responses, results, and states

Tools return text plus structuredContent using `{ok:true,data:...,warnings:[]}` or
`{ok:false,error:{code,message}}`; tool failures also set `isError`. Do not discard warnings.
Errors include invalid_input, not_found, idempotency_conflict, not_ready, invalid_state, runtime_unavailable.
Result reads before any structured result return `not_ready`, not an empty policy list.
Results retain summary, scope, as_of, policies, evidence, gaps, partial, origin, and review_note.
Policy records carry conditions, exceptions, windows, document relationships, evidence quotations,
next steps, and item-level gaps. A saved partial result may exist before a terminal state. Public
policy_search/policy_get and HTTP catalogue reads additionally return nullable maintenance metadata
for managed publications. R3 extends the existing `research_get.view` enum with `report`; the count
remains seven tools.

Lifecycle: queued → starting → running/needs_input → completed/failed/cancelled, with
`cancel_pending` and `interrupted` representing unresolved native effects. Queued cancellation can
be confirmed; submitted cancellation is not a hard stop. Natural completion is not relabeled cancelled.
For events advance `after_seq` from `next_seq` and respect `has_more`; sequence numbers are business events.
List/status views omit internal storage paths and secrets. One unresolved interval can hold the single slot.

## Document provenance and native attachment reading (r3)

`PolicyDocument` accepts optional observed metadata; absence on an old record stays absence:

| Field | Validation and meaning |
| --- | --- |
| `final_url` | Credential-free HTTP(S) URL, ≤3000 characters, or null; original `source_url` remains separate |
| `source_sha256` | 64 lowercase hexadecimal characters or null; original downloaded bytes |
| `member_sha256` | Same hash format; selected archive/document bytes |
| `member_path` | Array of at most 2 exact observed safe relative member names, each 1–1024 characters; no traversal, absolute path, backslash or control characters |
| `extractor_version` | Text ≤100 characters without control characters, or null |

Validation, private persistence, public whitelists, managed public history and report rendering retain
these fields. They are not recovered from URLs or invented for previous records. A matching hash is
byte identity, not government authenticity, current legal effect or complete document coverage.

`read_policy_document` belongs to the independent official Harness, not this MCP endpoint. Its inputs
are required `url` and optional `member_path`, `sheet`, zero-based `offset`, `limit`, `max_chars`.
A generic ZIP without member selection lists central-directory metadata only. Select exact returned
names for at most two levels; do not guess a differently decoded name. DOCX paragraphs include empty
and table paragraphs; XLSX cells are raw strings/formula text without calculation, with first-sheet-only
warning unless an exact `sheet` is selected. Keep returned coverage, warnings, locators and
`sourceTrust:"external-untrusted"`. Full setup and resource/refusal limits: [runtime setup](<runtime-setup.md>).

## Saved Markdown reports (r3)

`research_get` with `view:"report"` and owner `GET /api/research/{research_id}?view=report` return
`{research, format:"markdown", report:"..."}` within the usual successful data envelope.
`GET /api/research/{research_id}/report` downloads the same Markdown under the existing owner
authentication; use `Authorization: Bearer <your-service-key>`, never a URL credential.
`GET /api/catalog/{public_id}/{policy_id}/report` downloads the selected public policy under the
existing anonymous-public-read setting. Turning anonymous reads off requires the usual authentication.

All report views render PostgreSQL-saved structured data. They do not read a native report file, rerun
a model, re-fetch sources, publish a result or change execution state. No saved structured result gives
`not_ready` / HTTP **409**. A failed task with a valid saved partial result remains downloadable,
showing the actual failed state and gaps. Completed execution still does not mean research completeness.

Private reports include the owner’s request and saved research context. Public reports use public
whitelisted detail only: no private input/objective, user/workdir/research identifiers or private package
summary. Only separately confirmed `public_scope`/`as_of` are used; missing public context stays unknown.
Source metadata, exact evidence, recorded/current windows, notices, partial and gaps remain visible.
Quotes use dynamic backtick fences without trimming original whitespace. Markdown is not sanitized HTML.

Download responses use `Content-Type: text/markdown; charset=utf-8`,
`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
The public detail uses a download anchor. Owner list downloads use a same-origin authenticated Blob
request with no-store, an in-memory Key, abort/cleanup, 401 logout and Object URL revocation.
The integration owner reports direct public/owner HTTP downloads returned200, with private anonymous401
and cross-owner404. Fifteen live report UI/MCP checks also passed, including the existing seven-tool
interface, report quotes, public download, private Blob/Key isolation, cleanup/logout and mobile use.
These are integration-owner observations; they do not certify every client or policy’s legal validity.

## Read-only current-window assessment (r2)

`policy_search`/`policy_get` and HTTP catalogue reads return an assessed `window`; original stored
window/publication JSON is unchanged. Public SQL `policy_window_assessment` and private/detail JS
`deriveWindow` follow the same boundary contract:

- Stored `closed`, `unknown` or `not_applicable` stays as recorded; dates cannot reopen it.
- Only stored `open`/`upcoming` with valid ordered **day/day** or **timestamp/timestamp** boundaries
  can project upcoming before start, open from start through inclusive end, then closed after end.
- A day is a real `YYYY-MM-DD` Gregorian date, year 0001–9999, on the fixed UTC+08:00 business
  calendar (`timezone:"Asia/Shanghai"`), ending at 23:59:59.999. Historical Shanghai DST is not used.
- Timestamps require seconds, optional 1–3 fractional digits and a known `Z`/numeric offset. `-00:00`
  is an unknown offset, not UTC. No locale parsing, year/month expansion or mixed day/timestamp pair.
- Invalid/reversed/insufficient dates yield unknown rather than invented bounds. The conservative
  exception is `start:null` plus a valid complete end already passed: closed, without filling start.
  Missing start before/at end, missing end, year/month or invalid end remains unknown.

Returned fields are `status` (current projection), `recorded_status`, `assessed_at`, `assessment_basis`
(`calendar_only`, `recorded_only`, `insufficient_precision`), `timezone` and `notice`, alongside original
start/end/text. Search filtering, catalogue summary and facets use projected status in the same read
snapshot; assessment time is **not** original research verification time. Detail/copy retains the
recorded status and the calendar-only/non-real-time/non-legal-validity notice. Closed applications
do not imply a repealed policy; open is not a live acceptance guarantee.

## HTTP routes (not additional MCP tools)

| Method and route | Access and semantics |
| --- | --- |
| GET /api/service, /api/health | Service/runtime metadata; no proof every tool works |
| GET /api/catalog | Public query: q, region, topic, window, limit, offset; list/facets/charts share one read snapshot |
| GET /api/catalog/{public_id}/{policy_id} | Public detail, citations, partial and package/item gaps |
| GET /api/catalog/{public_id}/{policy_id}/report | Public-read policy; public-only Markdown attachment |
| GET /api/areas/summary | Selected/active snapshot counts, source coverage, versioned methods; optional dataset_id |
| GET /api/areas | dataset_id, parent_id, area_id, q, level 1–4, administrative_only=true/false; limit 1–200 (100), offset |
| GET /api/areas/{area_id} | Area detail, hierarchy, sources, policy links, scoped methods; optional dataset_id |
| GET /api/research | Authenticated owner's list; limit/offset |
| GET /api/research/{research_id} | Owner; view=status/result/events/report, after_seq for events |
| GET /api/research/{research_id}/report | Owner; saved structured Markdown attachment; missing result 409 |
| POST /api/research/{research_id}/publication | Owner; JSON **confirm_public:true**, optional title ≤500, public_scope ≤20000 and as_of (both nullable) |
| DELETE /api/research/{research_id}/publication | Owner; withdraw public copy, keep private task |

Publication requires explicit confirmation and a saved result, not automatic completion publication.
POST on the ordinary publication route rejects maintenance-run results: those must use the review
approval route below so ownership, privacy, gaps, source generation and managed history are checked.
Example POST body: `{"confirm_public":true,"title":"Reviewed public title"}`. Review result text for privacy;
public copies exclude private objectives/events but still include the selected result's text and evidence.
`public_scope` and `as_of` are separate nullable publication columns, **not** automatic copies of
private research scope/as_of. An ordinary caller may explicitly send them, for example
`{"confirm_public":true,"public_scope":"Reviewed public scope and exclusions","as_of":"2026-12-02"}`.
Omitted fields preserve existing confirmed values on republication, or stay null for a new copy;
explicit null clears them. A historical/null scope means “not separately confirmed for publication”,
not exhaustive coverage. No automatic backfill occurs. Public detail returns `public_scope`, `as_of`
and `scope_notice`; managed approval below deliberately supplies the privacy-checked approved result’s
scope/as_of. Neither pathway exposes a private objective or adds an MCP tool.
HTTP JSON request bodies must be uncompressed UTF-8 application/json and ≤128 KiB.
Contract evidence: [MCP registrations](<../build/src/mcp.ts>), [HTTP routing](<../build/src/http.ts>),
[validation](<../build/src/domain/validation.ts>), [result types](<../build/src/domain/types.ts>).

## Maintenance HTTP API and console

These are HTTP operations, **not extra MCP tools**. `#/maintenance` is the public read-only page;
`#/admin` is the existing owner/admin API-Key console. No username/password accounts, OAuth or
browser-storage login are added. The console Key stays in page memory and clears on refresh/exit.
All maintenance admin routes require a configured admin principal; approving/rejecting a review
also checks that its run belongs to that principal. Never put keys in URLs or shared HTML.
Admin writes reject an explicit cross-origin Origin; JSON/body limits above still apply.

| Method and route | Access and semantics |
| --- | --- |
| GET /api/maintenance/public | Public-read policy; read-only watch list, counts, aggregate check/change time, runtime switches/budgets/cycle/error and validity notice |
| GET /api/maintenance/changes | Public-read policy; `limit` 1–100 (30); recorded source revisions, not every check or full coverage |
| GET /api/publications/{public_id}/history | Public-read policy; public-only managed snapshots with version/review time while a current real public copy exists; bounded history |
| GET /api/admin/maintenance | Admin key; themes, run/failure state including source metadata/URLs and UTC daily usage; no new work |
| GET /api/admin/maintenance/watches | Admin key; registered themes |
| POST /api/admin/maintenance/watches | Admin key; create with full watch payload below; absent switches default false |
| PUT /api/admin/maintenance/watches/{watch_id} | Admin key; full watch payload, not a partial patch; disable with `enabled:false`, retaining other fields |
| POST /api/admin/maintenance/watches/{watch_id}/check | Admin key; JSON `{}`; make eligible checks due; returns queued, still budgeted, not completed and not a direct model start |
| POST /api/admin/maintenance/runs/{run_id}/recover-result | Owning admin key; JSON `{"confirm_recover":true}`; revalidate an eligible format-failed result from persisted native completion/wait evidence, never resubmit a prompt or auto-publish |
| GET /api/admin/maintenance/research/{research_id}/evidence-history | Owning admin key; private retained evidence/review revisions and digests; no model call or publication |
| GET /api/admin/maintenance/research/{research_id}/supplement-status | Owning admin key; advisory read-only preflight DTO above; no reservation, once consumption or model call |
| POST /api/admin/maintenance/research/{research_id}/supplement-evidence | Owning admin key; required `expected_result_sha256` (64 lowercase hex), literal `confirm_supplement:true`, note 1–2000; eligible completed partial pending result only; same session, one explicit extra model turn |
| GET /api/admin/maintenance/reviews | Admin key, current-principal owner filter; `status` pending/approved/rejected (pending), `limit` 1–100 (50); UI active-filter limit 50; final filter patch verification/deployment pending |
| GET /api/admin/maintenance/reviews/{review_id} | Owning admin key; stored result/digest, state and `operation_status` in the same RR read, bounded exact-title/source-URL duplicate hints; no automatic re-fetch/fuzzy merge |
| POST /api/admin/maintenance/reviews/{review_id}/approve | Owning admin key; required `expected_result_sha256` plus explicit confirmation payload below; matching current completed pending result only; returns public_id, version, partial, policy_count |
| POST /api/admin/maintenance/reviews/{review_id}/reject | Owning admin key; required `expected_result_sha256` and note ≤2000; pending and operation-state gates above; no public copy |

### Public operational review declaration ledger (R8)

The `publicReviewDeclaration` ledger is separate from research-time model `review_note`, private admin
review notes and publication approval. Append-only schema **9** adds
`maintenance_public_review_declarations` without modifying migrations **1–8**, publication content or
old version `snapshot_json`. The original model note remains verbatim and is labelled as a historical
research-generation record; declarations have their own public panel, report section and copy content.

| Method and route | Access and semantics |
| --- | --- |
| GET /api/admin/maintenance/publications/{public_id}/review-subject | Current owning admin only; approved, live managed version; inspect the complete original public-safe snapshot and its SHA-256 before declaring |
| POST /api/admin/maintenance/publications/{public_id}/review-declarations | Current owning admin only; explicit payload below; CAS registration returns **201**, stale revision/hash returns **409**, no write and no automatic resend |
| GET /api/publications/{public_id}/review-declarations | Existing public-read policy; `limit` **1–50**, default **20**; optional `before_revision > 0`; decreasing revision order |

A declaration submission requires all of:

- `expected_revision`: integer **0–99**, and `expected_snapshot_sha256` from the inspected subject;
- `actor_kind`: **human / delegated_ai / unspecified**, explicitly selected, never preselected;
- `statement`: **1–1500** characters, a single paragraph with no newline or control characters;
- `limitations`: **1–10** entries, each **1–500** characters, single paragraph, no newline/control characters;
- literal `confirm_public_statement:true`, `privacy_checked:true` and `no_legal_certification:true`.

These confirmations are separate from publication approval and initially unchecked in the console.
Actor kind is the declarant's self-description, **not authentication of identity or qualifications and
not official or legal certification**. `declared_at` records the actual registration time independently
of original `approved_at`; it is never backfilled to suggest earlier review. Public text must not copy
private admin notes. The Key is sent in the Authorization header, never in URLs or browser storage.

Policy detail, public list and existing MCP `policy_get` expose:

~~~text
operational_review: {
  status, public_id, version, approved_at, snapshot_sha256, latest, notice
}
latest: {
  public_id, version, revision, approved_at, declared_at, actor_kind,
  statement, limitations, snapshot_sha256, previous_sha256, declaration_sha256
}
~~~

A legacy managed version with no ledger remains `not_declared` / `latest:null`, never implicitly
`human`. Unmanaged content has `version:null`. Withdrawal of the current public copy also hides old
public history and declarations; retained audit records are not deleted or automatically published.

The subject hash is SHA-256 of recursively key-sorted canonical JSON of the **exact stored public-safe
snapshot**. Do not hash a read-time DTO containing runtime window assessments or rewrite the stored
snapshot. The declaration body's hash incorporates `previous_sha256`, permitting independent snapshot
and chain recomputation. Every read verifies the **entire chain**, not just its page/latest row, and
fails closed on tampering. Each version permits at most **100 declarations**. Drift between current
live public content and the original snapshot yields `invalid_state` on state, subject and declaration
paths; a stale CAS returns 409 with no write. Refresh/reconcile before any deliberate new submission.
No eighth MCP tool, model call, source reread or modification of an earlier declaration is introduced.

### Scheduling safety clarifications (R8)

A persisted `evidence_supplement_started:true` with an explicitly **failed/cancelled** research task
may be rejected explicitly by the owning admin to release pending-review/run capacity. Approval stays
refused; the old completed result is not restored and the supplement cannot be retried. Running,
unknown/interrupted and cancel-pending states remain blocked and keep capacity occupied.

Before applying the **250-row** reservation limit, SQL now filters the required all-seed-health
predicates. A regression with 250 unhealthy rows ahead of one healthy row proves the 251st eligible
watch can reserve with exactly **one** admission debit. Budgets, fallback/source gates and freshness
requirements are not relaxed.

### Observed attachment context and one-time supplement (r7)

Static inspection extracts `attachment_links` independently of ordinary HTML discovery: up to40
credential-free, same-official-host links with observed URL/title and PDF/ZIP/DOCX/XLSX/unsupported
kind. This includes static anchors hidden for later page-script display; no script runs and hidden
text is not added to body prose. The ordinary120 HTML-link cap cannot starve this attachment list.
`maintenance_sources.observed_links` retains the observation;200 replaces the list,304/failure
preserves it, and attachment-URL changes advance source generation. A reserved run pins seed URLs
first, up to10 links/seed and20 total, as inert source-context JSON. The full objective including
its untrusted-data guard is bounded to6000 characters; link context does not establish text was read.

`POST .../supplement-evidence` requires the owning admin, literal `confirm_supplement:true`, an
unpublished completed partial maintenance result with a pending review, an idle single queue and
actual observed links. It retains the original research ID and native session. Before a native
attempt, PostgreSQL persists `research.evidence_supplement_started`; retry, interruption or unknown
completion cannot consume another supplement automatically. Fresh resume sets the working directory,
sends one prompt and waits against the exact original native session. This is an additional model
turn, not a new research admission or daily-budget reset; no hard cancel/fee cap is implied.

Schema8 appends source-link storage, private evidence/review revisions and the once flag;1–7 remain
immutable. The old result JSON and review digest remain revision1 before replacement. The private
GET history route is owner/admin-only; public history/report routes expose approved public content
only. While a supplement runs, approve/reject is blocked. Completion still requires explicit review
and publication; uncertainty stays recorded without automatic prompt replay.

### Candidate discovery and admission (r4)

A directory observation is a **candidate, not a policy**. Optional watch fields are
`discovery_mode` (off by default), `discovery_terms` and `discovery_limit`.
Review mode only collects candidates for explicit admin admission; auto mode may prepare document
children only while the normal research-admission budget has room. The original reservation debits
research budget; candidate collection never grants an additional model allowance. The single native
slot, unsettled-work gate, global pending cap 10 and default 2 maintenance admissions/UTC day remain.

Candidates require an official same-host concrete HTML/PDF path, literal topic terms and policy words.
Personal lists, statistics and batch subsidy-disbursement notices are excluded. Only `new` candidates
consume the watch’s independent `discovery_limit` capacity (default30, configurable1–100);
admit/dismiss releases it while retaining prior decisions for deduplication.
`maintenance.max_discovered_per_watch` remains the legacy30-source collection cap; source rows do not
consume candidate slots. Changing discovery configuration clears ETag and
Last-Modified, without bringing next_due forward or resetting any budget.

| Method and route | Contract |
| --- | --- |
| GET /api/admin/maintenance/candidates | Admin; `status=new\|admitted\|dismissed\|all`, optional `watch_id`, `limit`, `offset`; returns `{items,total,limit,offset,next_offset}` |
| POST /api/admin/maintenance/candidates/{candidate_id}/admit | Admin; `{"note":"Reviewed official document and approved scope"}`; nonblank note required; reuses the same candidate identity for idempotent retry |
| POST /api/admin/maintenance/candidates/{candidate_id}/dismiss | Admin; `{"note":"Reason for dismissal"}`; nonblank note required; retains decision history |

Admission with no research allowance today returns429, persists no document child and spends no
research budget. Read state before retrying an uncertain write. The console filters new/admitted/
dismissed candidates and paginates 50 rows, with a waiting-phase state and a required decision note.
Each document child references its parent, keeps discovery off and has an independent publication
series. Pausing the parent immediately gates child checks and new starts; existing submitted work may
settle. A parent in discovery mode does not reserve research for the whole directory. Publishing new
policy B does not withdraw independently reviewed policy A.

### Private inspection-source archives (r4)

Append-only migration7 stores bounded raw HTTP200 response bytes in PostgreSQL bytea. Capture is
private, uses no model, and performs no OCR, decompression or source execution. Raw capture is
non-enumerable and must never appear through ordinary JSON serialization. Storage follows a completed
inspection only after exact source URL, last HTTP status, current raw SHA-256 and cleared lease agree;
archive failure records a separate `archive_error` and cannot fail the primary source inspection.

| Method and route | Contract |
| --- | --- |
| GET /api/admin/maintenance/sources?archived=true | Admin; stored archive sources only, at most250; ordinary `watch_id` source listing also returns at most250 and is **not all sources** |
| GET /api/admin/maintenance/sources/{source_id}/archives | Admin; metadata `{items,notice}`; no raw response body |
| GET /api/admin/maintenance/sources/{source_id}/archives/{sha256} | Admin; recompute SHA-256 before download and reject a mismatch; attachment only |

Downloads use `application/octet-stream`, a safe `.bin` filename, `nosniff`, CSP `sandbox` and
`no-store`. The console sends its memory-only Key in a header and downloads via Blob; it never inlines
original HTML or places a Key in the URL. The public maintenance archive summary is limited to
`{stored_versions,total_bytes,notice}`: private source URLs, raw byte objects and research objectives
are excluded. Stored byte/version counts are not policy counts.

Capture defaults: `archive_enabled:true`, `archive_max_total_bytes:67108864`,
`archive_max_versions_per_source:2`, `archive_max_document_bytes:3145728`. Hard ceilings are
256MiB total, 3MiB/document and10 versions/source; deterministic oldest-first eviction enforces total
and per-source limits. When an old hash has no saved original, the next normal budgeted inspection
omits conditional validators to obtain200, without an extra request debit or quota reset. A304 may
reuse only an actually saved SHA; it never fabricates archived bytes.

ZIP/DOCX/XLSX inspection validates signatures and hashes raw bytes only; it reports
`attachment_bytes` in the digest and `attachment_text_unavailable` as a gap. It extracts no attachment
text. Existing PDF handling and strict pinned TLS remain unchanged; separate native document reading
retains its own limits. Archive activation/download and restore evidence are tracked separately in
[release verification](<release-verification.md>).

### Actual maintenance usage and backlog (r2)

Both public/admin maintenance status return actual PostgreSQL-backed `usage` and `backlog` objects.
`usage` contains UTC `day`, consumed `checks`/`research`, clamped `checks_remaining`/
`research_remaining`, and next UTC midnight `resets_at`. These are admission counts, not tokens or fees.
`backlog` contains `due_sources` (enabled watch/source, due and unleased), `never_checked_sources`,
`leased_sources`, `paused_reserved_runs` (any global/live-theme gate off), and `eligible_reserved_runs`
(all gates on, retry due, no submission_unknown). Categories overlap and are not a grand total.
Missing optional metrics are not zero; do not invent a deferred/backoff total from other counts.
`runtime.next_cycle_at` identifies the scheduled next cycle; cycle_running=false while enabled means
waiting for the next cycle, not stopped. Budget exhaustion, paused reservations and never-checked
sources have different meanings and do not prove service failure or policy absence.

Admin runs expose `attempt_count`, `next_attempt_at`, `submission_error` and pinned `run_input`.
Four current global/watch enable/auto gates protect new submissions, including resumed reservations;
same-key attachment and terminal reconciliation may continue while paused. Input/limits stay pinned.
429 admission/runtime_unavailable retries persist exponential 60s→1h backoff without another admission
debit. invalid_input/idempotency_conflict becomes failed only after same-key lookup confirms null;
unknown/lookup failure never authorizes automatic creation. Each run’s failure is isolated so source
checks and other reconciliation can continue. An outdated seed baseline beyond freshness_days cannot
reserve a new run. See [worker](<../build/src/maintenance/service.ts>) and
[reservation/statistics transactions](<../build/src/maintenance/repository.ts>).

### Owner-confirmed format-result recovery

Use the returned run identifier, never a production ID copied from another deployment:

~~~text
POST /api/admin/maintenance/runs/RETURNED_RUN_ID/recover-result
Authorization: Bearer <your-owner-key>
Content-Type: application/json

{"confirm_recover":true}
~~~

Only the owning admin may invoke this route. An eligible research is failed at result_format_error,
with a mapped native session and persisted completed turn plus subsequent wait-completed evidence.
The existing raw result must still pass normal validation; invalid dates/windows remain failed until
validly resolved. Already-completed research is reused, not rerun. Recovery preserves original material,
records result_recovered, and settles the maintenance run into its usual review/empty/failure path.
Before a recovered failed run returns to awaiting_review, the global pending cap is checked again.
If all10 slots are occupied it returns429, retaining the result without re-prompting or another budget debit.
It sends **no prompt**, creates no replacement model session and does not approve/publicize a result.
Missing completion evidence, uncertainty or unrelated failure is not a reason to force recovery.

A full watch payload is:

~~~json
{
  "name": "Reviewed regional policy topic",
  "region": "广东省/广州市/南沙区",
  "objective": "Maintain only the approved topic; preserve original citations and unresolved gaps.",
  "seed_urls": ["https://www.gov.cn/zhengce/"],
  "enabled": false,
  "auto_research": false,
  "interval_hours": 24,
  "freshness_days": 7,
  "discovery_mode": "off",
  "discovery_terms": [],
  "discovery_limit": 5,
  "dataset_id": null,
  "area_id": null
}
~~~

This is a shape example, **not an approved local-source or production watch**. Name ≤200, region
≤200 and objective ≤4000 are required; seeds contain 1–12 credential-free official gov.cn HTTP(S)
URLs on standard ports. Interval is 1–168 hours (24); freshness 1–90 days (7). A supplied area must
belong to its dataset; use actual returned identifiers. Existing source limits and the independent
new-candidate capacity are separate; removed seeds are retired, not erased. Theme switches cannot override disabled global maintenance
or auto-research configuration. Global config is not changed through these HTTP routes.

An approval request, **only after explicit owner-authorized review**, is:

~~~json
{
  "expected_result_sha256": "<64 lowercase hex characters from the inspected result>",
  "confirm_public": true,
  "privacy_checked": true,
  "acknowledge_gaps": true,
  "acknowledge_source_change": true,
  "note": "Reviewed the stored result, privacy, original sources and explicitly retained limitations."
}
~~~

The first two confirmations must be true; acknowledge_gaps must be boolean and true when result/
source gaps exist. acknowledge_source_change is an optional boolean, but must be true if the source
generation changed since submission. Note ≤2000. UI confirmation boxes are not preselected and the
console requires all acknowledgements and a note. The server rechecks owner, pending/completed state
and the stored/current result digest inside the publishing transaction. A rejected/stale/changed
result is not silently published. Duplicate candidates only flag matching titles or source URLs for operator comparison; different regional
contexts/versions are not automatically fuzzy-merged. Explicit geography context does not fan out
research coverage to children. Approval preserves an immutable public-only version snapshot and
replaces that watch's active public copy; it is not approval of all private tasks or a legal opinion.
The same privacy-checked approval publishes the approved result’s `scope` as `public_scope` and
its `as_of` as publication `as_of`, including these in the public-only version snapshot.

Managed-publication metadata includes `watch_id`, `version`, `reviewed_at`,
`last_source_check_at`, `last_source_change_at`, `freshness`, `validity` and a notice.
Freshness is `current_review`, `review_due`, `source_changed`, `inspection_limited` or `sources_unavailable`.
Validity is `unassessed` even for current_review; otherwise `needs_review`, not a repeal judgment.
No metadata/null is not proof that an unmanaged copy was checked. Aggregate recent timestamps
cannot establish every source was inspected. Withdrawal keeps private/audit state but removes the
current public copy and its history exposure. Read status before retrying uncertain writes.

Implementation: [maintenance types](<../build/src/maintenance/types.ts>),
[worker](<../build/src/maintenance/service.ts>), [transactions/history](<../build/src/maintenance/repository.ts>),
[HTTP routing](<../build/src/http.ts>), [console](<../build/web/app.js>).
See [operations](<operations.md>) for safe defaults, UTC budgets, single-slot execution and source safety.

中文简注：七工具参数以注册源码为准；先 start 一次再 get/list，答复用真实问题 ID 与独立幂等键。
公开是 HTTP 显式操作，不是第八工具；cancel_pending/未知不能写成取消成功，partial 不等于政策审定。
