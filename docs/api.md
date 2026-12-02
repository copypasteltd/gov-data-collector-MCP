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
next steps, and item-level gaps. A saved partial result may exist before a terminal state.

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
Example POST body: `{"confirm_public":true,"title":"Reviewed public title"}`. Review result text for privacy;
public copies exclude private objectives/events but still include the selected result's text and evidence.
HTTP JSON request bodies must be uncompressed UTF-8 application/json and ≤128 KiB.
Contract evidence: [MCP registrations](<../build/src/mcp.ts>), [HTTP routing](<../build/src/http.ts>),
[validation](<../build/src/domain/validation.ts>), [result types](<../build/src/domain/types.ts>).

中文简注：七工具参数以注册源码为准；先 start 一次再 get/list，答复用真实问题 ID 与独立幂等键。
公开是 HTTP 显式操作，不是第八工具；cancel_pending/未知不能写成取消成功，partial 不等于政策审定。
