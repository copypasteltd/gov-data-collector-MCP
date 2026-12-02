# MCP and HTTP API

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
| `research_get` | **research_id**; view = status/result/events (status); after_seq = nonnegative safe integer (0), used for events |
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
for managed publications; the original seven tools and their arguments remain unchanged.

Lifecycle: queued → starting → running/needs_input → completed/failed/cancelled, with
`cancel_pending` and `interrupted` representing unresolved native effects. Queued cancellation can
be confirmed; submitted cancellation is not a hard stop. Natural completion is not relabeled cancelled.
For events advance `after_seq` from `next_seq` and respect `has_more`; sequence numbers are business events.
List/status views omit internal storage paths and secrets. One unresolved interval can hold the single slot.

## HTTP routes (not additional MCP tools)

| Method and route | Access and semantics |
| --- | --- |
| GET /api/service, /api/health | Service/runtime metadata; no proof every tool works |
| GET /api/catalog | Public query: q, region, topic, window, limit, offset; list/facets/charts share one read snapshot |
| GET /api/catalog/{public_id}/{policy_id} | Public detail, citations, partial and package/item gaps |
| GET /api/areas/summary | Selected/active snapshot counts, source coverage, versioned methods; optional dataset_id |
| GET /api/areas | dataset_id, parent_id, area_id, q, level 1–4, administrative_only=true/false; limit 1–200 (100), offset |
| GET /api/areas/{area_id} | Area detail, hierarchy, sources, policy links, scoped methods; optional dataset_id |
| GET /api/research | Authenticated owner's list; limit/offset |
| GET /api/research/{research_id} | Owner; view=status/result/events, after_seq |
| POST /api/research/{research_id}/publication | Owner; JSON **confirm_public:true**, optional title ≤500 |
| DELETE /api/research/{research_id}/publication | Owner; withdraw public copy, keep private task |

Publication requires explicit confirmation and a saved result, not automatic completion publication.
POST on the ordinary publication route rejects maintenance-run results: those must use the review
approval route below so ownership, privacy, gaps, source generation and managed history are checked.
Example POST body: `{"confirm_public":true,"title":"Reviewed public title"}`. Review result text for privacy;
public copies exclude private objectives/events but still include the selected result's text and evidence.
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
| GET /api/admin/maintenance/reviews | Admin key; `status` pending/approved/rejected (pending), `limit` 1–100 (50) |
| GET /api/admin/maintenance/reviews/{review_id} | Admin key; stored result/digest, state and bounded exact-title/source-URL duplicate hints; not an automatic re-fetch or fuzzy merge |
| POST /api/admin/maintenance/reviews/{review_id}/approve | Owning admin key; explicit confirmation payload below; pending only; returns public_id, version, partial, policy_count |
| POST /api/admin/maintenance/reviews/{review_id}/reject | Owning admin key; `{"note":"Reason for rejection"}`, note ≤2000; pending only; no public copy |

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
  "dataset_id": null,
  "area_id": null
}
~~~

This is a shape example, **not an approved local-source or production watch**. Name ≤200, region
≤200 and objective ≤4000 are required; seeds contain 1–12 credential-free official gov.cn HTTP(S)
URLs on standard ports. Interval is 1–168 hours (24); freshness 1–90 days (7). A supplied area must
belong to its dataset; use actual returned identifiers. A theme may retain at most 30 sources;
removed seeds are retired, not erased. Theme switches cannot override disabled global maintenance
or auto-research configuration. Global config is not changed through these HTTP routes.

An approval request, **only after actual human review**, is:

~~~json
{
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
result is not silently published. Duplicate candidates only flag matching titles or source URLs for human comparison; different regional
contexts/versions are not automatically fuzzy-merged. Explicit geography context does not fan out
research coverage to children. Approval preserves an immutable public-only version snapshot and
replaces that watch's active public copy; it is not approval of all private tasks or a legal opinion.

Managed-publication metadata includes `watch_id`, `version`, `reviewed_at`,
`last_source_check_at`, `last_source_change_at`, `freshness`, `validity` and a notice.
Freshness is `current_review`, `review_due`, `source_changed` or `sources_unavailable`.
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
