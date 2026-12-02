# Gov Data Collector MCP

**Evidence-led policy research, a versioned Guangdong coverage registry, and explicit publication.**

English (default) · [简体中文](<README.zh-CN.md>)

This Node.js/TypeScript service exposes seven MCP tools and an internal HTTP content site.
Actual model/tool execution belongs to a **separately installed official DeepSeek Harness**.
This project does not implement another agent reasoning loop or ship a national policy database.

> A clean installation has **no published policy results**. Administrative directories, source
> observations, methods, and verified policy conclusions are different layers. Installation and
> passing unit tests do not establish that your research runtime is connected.

## Hosted Skill and HTTPS ingress

The same Web listener serves the site, Streamable HTTP MCP and public skill resources. The current
deployment uses application port **38970**; the source default **8790** applies only to an unconfigured
installation. PostgreSQL **38971** is not an HTTP upstream. See the [reverse-proxy guide](<docs/reverse-proxy.md>)
for root-domain HTTPS forwarding and explicit server.public_base_url configuration.

After deploying this revision, give a Chat the site URL `/skill.md` (307 to
`/skills/policy-research-mcp/SKILL.md`). Its relative references, examples and client scripts are hosted
on the same site, with a complete download at `/skills/policy-research-mcp.zip`. All resources are
GET/HEAD-only, public documentation; private research still requires its existing service key.
Reading the skill does not automatically connect a client or grant model access.

## Use the MCP with the complete skill

The [policy-research-mcp skill](<skills/policy-research-mcp/SKILL.md>) provides a practical workflow,
all seven tool contracts, evidence checks, seven useful application directions and a Python standard-library
client. Start with the [connection and first-query guide](<skills/policy-research-mcp/references/quickstart.md>)
and [ready-to-use scenarios](<skills/policy-research-mcp/references/use-cases.md>).

Install the complete skill folder in your client's supported skill directory, configure the operator-provided
Streamable HTTP endpoint and service key, then ask:

~~~text
Use $policy-research-mcp to search existing talent-support policies first.
List conditions, exclusions, verbatim evidence and unread attachments. Do not start new research.
~~~

For a terminal client, run Python 3.10+ from the skill folder:

~~~text
python scripts/policy_mcp.py check
python scripts/policy_mcp.py call policy_search --args-file examples/public-search.json --print-data
~~~

Set POLICY_MCP_URL and inject POLICY_MCP_API_KEY through your credential manager. For new research,
use the supplied start template after setting a bounded objective, date and unique logical request key;
use research_get/research_list for later reads. The package contains no credentials or deployment addresses.
Validation passed: official skill-format checker, 18 examples against live tool schemas, 9 local client
tests and 13 real read-only checks, with no new model work or write-tool calls.

## R13 — public version directory and exact saved-snapshot reading

The deployed service now exposes a read-only managed-publication version directory and an explicit
saved-history reader. From a current detail's operator-declaration panel, open `#/versions/:id`,
then select an actual saved policy reference at `#/versions/:id/:policyId`. The directory loads
**10 versions per page** with server-side descending keyset pagination, not 250 full snapshots followed
by client-side paging. Evidence-reference counts include both policy-level and package-level saved
records: **the two layers may repeat the same quotation; these are not unique-quote counts**.

- `GET /api/publications/:anchorId/versions` accepts `limit=1..20` (default **10**) and optional
  `before_version=1..2147483647`. It returns metadata, saved policy references, total and next cursor;
  `anchor_public_id` preserves the requested anchor, independently of `current_public_id`.
- `GET /api/publications/:id/snapshot` returns the exact approved public-only stored publication,
  selected-version operator declaration, original approval time and canonical SHA-256.
  `GET /api/publications/:id/snapshot/policies/:policyId` returns its public detail plus archive identity;
  appending `/report` downloads real Markdown for that selected snapshot, not the current detail.
- Saved windows keep their original status/dates/note; no today's-calendar derivation or current
  maintenance/source hydration is applied. Original quotations, document metadata and model note are
  preserved. Even `is_current:true` remains a **saved-history view**, never a current-status assessment.
- Each request shares `repo.readPublicSnapshot` repeatable-read consistency. The same managed series
  must still have a real current public copy. Withdrawal hides **all old/current archives and declaration
  history with 404**; this does not prove no history was retained. A replaced old live-detail ID still
  returns 404: no private/current fallback. Invalid parameters **400**, non-GET **405**, unknown **404**,
  corrupt nested private keys or SHA **409**, with no partial body or reconstructed original JSON.
- All new routes are **GET / no-store** and retain the existing public-read policy. When
  `anonymousPublicRead=false`, an ordinary Key suffices; no admin role is needed. Anonymous public
  requests send no Authorization. The old raw-history route keeps its sanitizer/shape compatibility;
  it has not been relabelled as paginated or strict stored-snapshot reading.

The historical UI keeps a prominent banner, exact inert text/CRLF/model notes, and version/hash/original
approval time in copied text. Report links point to the selected snapshot. Declaration version/hash/
approval-time mismatch refuses the entire historical body, copy and report entry. Failed page loads
retain read pages as uncertain and allow manual retry of the **same cursor**; cursor/total/current-pointer
drift stops paging and requires re-entry. Desktop and **390 px** mobile views passed without overflow.

**Completed evidence supplied by the integration owner:** **279 application PASS**; ordinary **304**
includes **25 PG skips**, not passes. **107 real-PG PASS** = **9 public-version archive + 13 discovery +
9 operations HTTP + 8 public-read + 28 maintenance + 8 declarations + 7 supplement + 5 archives +
5 public-service + 15 core**. **29 Playwright checks with fully simulated APIs PASS** (no production
writes; simulated downloads check links only). **52 production GET-only checks PASS**, including three
real managed series with **v1 only**, three HTTP reports and an actual Edge download of **41,405 bytes**,
SHA-256 `461275099d32941f8a643f7eb733e6418ade376454fcca19ec12abd158357c5f` matching HTTP.
No production v2 is claimed. All **5 public copies / 149 quotations**, declaration histories, candidates
and usage remained unchanged; two unmanaged copies acquire no invented version. **Seven MCP tools**,
**0 production writes / 0 new model work / 0 new publication**, schema **10**, actual UTC-day **441 checks /
4 research**, routine **2 research/day + 600 checks/day + pending 10**, and Cloudflare/TLS/download limits
remain unchanged.

Active content v14 and the full independent restore matched production: 3 public versions, candidate
decisions/parent scope, 1 original private revision/once flag, both declaration chains, source observations
and all 38 payload hashes / 2,845,171 bytes. Counts, manifests and recorded accounting 441 checks /
4 research matched. Hosted CI is checked on the exact delivered commit. Older counts below stay historical.
See [API](<docs/api.md>), [operations](<docs/operations.md>), [testing](<docs/testing.md>) and
[release verification](<docs/release-verification.md>).

## Features

- Search published policies or the current key owner's private research results.
- Start durable, idempotent research; retrieve progress, events, questions, and structured results.
- Answer a live native question without opening a replacement research session.
- Preserve conditions, exceptions, application windows, quotations, and coverage gaps.
- Keep tasks private; public copies require an explicit owner action.
- Browse a content dashboard with empty states, filters, charts, citations, and geography detail.
- Version Guangdong snapshots, source provenance, methods, recorded changes, and unresolved issues.
- Match regions to registered context without turning historical leads into newly verified facts.
- Maintain approved official sources with bounded checks, incremental research, a review inbox, and managed public-version history.
- Read public DOCX/XLSX and selected ZIP members through the native `read_policy_document` tool, retaining exact locators, byte hashes and explicit coverage.
- Download Markdown from saved structured research or a public policy detail, without rerunning a model.

## Architecture

~~~mermaid
flowchart LR
  C[MCP client] -->|Streamable HTTP /mcp| H[Internal HTTP service]
  W[Content site] -->|Public read APIs| H
  H --> R[Research and policy services]
  R --> P[(PostgreSQL authority)]
  R --> A[Thin stdio JSON-RPC adapter]
  A --> D[Independent official Harness SDK profile]
  D --> S[Configured model / search / web tools]
  R --> F[Research materials]
  P --> G[Versioned geography and methods]
~~~

PostgreSQL is the only authoritative **application** store for tasks, idempotency, replies,
events, results, publications, registry content, maintenance watches, source revisions, UTC daily budgets,
review decisions, and managed public-version history. Files contain research materials/reports;
there is no application SQLite branch or file-database fallback. Native Harness sessions remain
JSONL. The project overlay prevents its optional derived SQLite query index from opening;
this is not a claim that every third-party dependency is SQLite-free.

Startup migrates the schema, acquires a PostgreSQL advisory runtime lock, recovers existing tasks
by observation, then listens. One active research slot prevents duplicate execution.
The shared research root is **not** a per-task security sandbox.

[Diagram index](<docs/diagrams/README.md>): explorable architecture, editable draw.io, and skills views.
Those artifacts are pinned to an earlier source baseline; they do not yet depict the maintenance worker.
The Mermaid overview above is a manual high-level view, not a generated completeness guarantee.
[Roadmap](<docs/roadmap.md>): estimates start on **2026-12-03**, not delivery commitments.

## Quick start

Requirements: **Node.js ≥24.15.0**, npm, **PostgreSQL ≥14**, and a dedicated database/role.
Use a native OS installation; no Docker or WSL is required. These commands use Bash syntax.

~~~bash
git clone https://github.com/copypasteltd/gov-data-collector-MCP.git
cd gov-data-collector-MCP/build
npm ci
npm run build
cp config/example.json config/local.json

# Supply your own URL and key; do not commit either value.
# Service keys require 20–1000 characters without whitespace/control characters.
read -rsp 'PostgreSQL URL: ' POLICY_DATABASE_URL; echo
export POLICY_DATABASE_URL
read -rsp 'Private service bearer key: ' POLICY_OWNER_API_KEY; echo
export POLICY_OWNER_API_KEY
npm start
~~~

Create the database with your PostgreSQL administration workflow **before** startup.
The role needs schema-migration and application read/write privileges.
Default config reads `POLICY_DATABASE_URL` and `POLICY_OWNER_API_KEY` from the process environment.
**No dotenv loader runs.** The [environment example](<build/.env.example>) contains only comments;
copying it does not export variables, create a database, or configure a provider.
Default host/port: **127.0.0.1:8790**. Check service/runtime state:

~~~bash
curl --fail http://127.0.0.1:8790/api/health
curl --fail http://127.0.0.1:8790/api/service
~~~

The generated local config deliberately has an empty Harness command. With PostgreSQL and key
configuration supplied, public/registry APIs and the website can operate; research cannot run.
No demo research substitutes for a missing runtime. Continue with [runtime setup](<docs/runtime-setup.md>)
to configure an independent runtime, explicit provider/model, and real search/web tools.

## Independent runtime, not the desktop installation

The separate [runtime dependency](<build/runtime/harness/package.json>) pins
**@deepseek-ai/dsh@0.2.2-rc.5**. From the application directory:

~~~bash
npm install --prefix runtime/harness
node -p 'process.execPath'
node --input-type=module -e 'import {realpathSync} from "node:fs"; console.log(realpathSync("runtime/harness/node_modules/@deepseek-ai/dsh/lib/bin.js"))'
~~~

Use the printed **absolute Node executable** as `harness.command` and the verified absolute CLI
script as the first argument, followed by the unique `--profile sdk`. Only optional
`--patch <local-file>` pairs may follow. Config loading appends the project policy overlay **last**.
Set `initialize.provider` and `initialize.model` explicitly. Forward required credential environment
names through the `env_from` allowlist; see the placeholder-only example in the runtime guide.

Keep the project profile and sessions separate from personal homes. **Never reuse this desktop's
ASAR, personal DSH home, credentials, cookies, or sessions.** Model/search/web/PDF capabilities
must be configured and verified independently; this repository does not supply working credentials.

## Connect an MCP client

- URL: **http://127.0.0.1:8790/mcp**; transport: **Streamable HTTP**, not legacy SSE.
- Authenticate with `Authorization: Bearer <your-service-key>`, not username/password.
- Public reads may be anonymous by default; private research always requires key ownership.
- The application supplies **internal plain HTTP only**. Restrict it to a trusted network.
- TLS, external publishing, and Cloudflare are operator decisions, not automatically provisioned.

| Tool | Inputs (required in bold) | Purpose |
| --- | --- | --- |
| `policy_search` | query, region, topic, window, collection, research_id, limit, offset | Existing content; never starts research |
| `policy_get` | **policy_id**, collection, research_id | Detail and evidence |
| `research_start` | **objective**, **idempotency_key**, region, as_of, seed_urls, limits | Durable private task |
| `research_get` | **research_id**, view, after_seq | Status/result/events/report |
| `research_list` | status, limit, offset | Current owner's tasks |
| `research_reply` | **research_id**, **question_id**, **answer**, **idempotency_key** | Answer the live question |
| `research_cancel` | **research_id** | Request cancellation, not a hard stop |

Example `research_start` arguments (subsequent IDs are placeholders, not bundled records):

~~~json
{
  "objective": "Identify current support policies and document unknown coverage",
  "region": "广东省/广州市/天河区",
  "as_of": "2026-12-02",
  "seed_urls": [],
  "idempotency_key": "client-generated-unique-start-key",
  "limits": {"max_runtime_seconds": 900, "max_turns": 30}
}
~~~

Next: `research_get {"research_id":"RETURNED_ID","view":"status"}`;
`research_list {"limit":20,"offset":0}`;
`research_get {"research_id":"RETURNED_ID","view":"result"}` when a result exists.
For events use `view:"events"` and advance `after_seq`; never repeat start as polling.
If a question exists, use `research_reply` with its actual `question_id`, an `answer`, and a new
unique reply idempotency key. Cancel with `research_cancel {"research_id":"RETURNED_ID"}`.
Reuse a key only to retry the **same** operation/payload. [API reference](<docs/api.md>) has complete
examples, bounds, structured-result semantics, and HTTP publication routes.

## Private research and explicit publication

A completed execution is not policy approval. Review `partial`, `gaps`, `review_note`, dates,
conditions, exceptions, windows, and quotations before relying on results.
Ordinary publication accepts optional explicit `public_scope` and `as_of`; it never copies private
research `scope` automatically. Historical/null public scope means **not separately confirmed**, not
comprehensive coverage. Privacy-checked managed review publishes the approved result’s scope/as_of.
The owner publishes with **POST /api/research/{research_id}/publication** and
`{"confirm_public":true,"title":"Reviewed public title"}`; **DELETE** on the same route withdraws it.
Publication is not an eighth MCP tool. Public copies exclude private objectives and session events,
but result text/evidence still needs a privacy review. See [operations](<docs/operations.md>).

## R12 — current-scope candidate admission and visible waiting reasons

The candidate inbox now distinguishes **manual admission** from **automatic admission** for each new
candidate, with concrete blocking reasons, actual budget/capacity ratios and the assessment time.
Changing a topic's authorized terms or replacing a seed does not silently authorize old candidates:
admission rechecks the current parent, source and concrete-document rules. Old candidates remain
`new` for an explicit decision; admitted/dismissed history is preserved.

Manual admission is available in review or auto mode, subject to current scope, global switches,
research allowance and pending/child capacity. Automatic admission additionally requires auto mode
and an idle native/queued-research gate. Creating a child does **not** debit research; the existing
research reservation does. Already reserved work keeps its original submission gates and is not
charged or blocked again by the new-admission daily allowance. Accepted retries return the original
child even after configuration/budget changes; dismissed decisions are never revived.

The existing admin candidate GET includes read-only `admission` diagnostics. These are instantaneous
advice, **not a reservation or runtime-readiness certification**. The console requires a complete,
current `eligible:true` response before manual admission; missing/malformed/stale diagnostics fail
closed, including the click handler. Dismiss still requires a note, not eligibility. Any shared
mutation invalidates old advice; **409/429 never auto-resends** and requires an explicit refresh.
Historical decisions have no form. Header-only memory Key, logout and mobile behavior remain.

Confirmed checks: **278 application PASS**; ordinary **294** includes **16 PG skips**, not passes.
**98 isolated real-PG PASS** = **13 discovery + 9 owner HTTP + 8 public-read + 28 maintenance +
8 declarations + 7 supplement + 5 archives + 5 public-service + 15 core**.
**30 Playwright checks with simulated APIs passed**; all writes were intercepted fixtures,
with **0 production writes / 0 model calls** in those checks. The deployed
`candidate-admission` release is healthy. An observed production read shows both new
candidates blocked only by `research_budget_exhausted`: **4 used / 2 limit**, pending **0**,
unresearched children **0**, earliest UTC budget reset **2026-12-03T00:00:00Z**. This is normal waiting,
not a system fault or a promise to execute at that time.

**40 production GET-only checks passed**, preserving **2 new / 2 admitted / 1 dismissed candidates,
2 active children, 106 watches and all 5 public copies / 149 quotations**, declarations and histories.
The independent restore matched active content v13, candidate decisions and parent scope, private
original revisions, both declaration chains and all **38 payload hashes / 2,845,171 bytes**. Hosted CI
is checked on the exact delivered commit. Schema stays **10**, with **no DDL,
new endpoint, MCP-tool change, model work or allowance increase**. Configuration remains
**2 research/day + 600 checks/day + pending 10**. R11/R10/R9 counts below remain historical.
See [API](<docs/api.md>), [operations](<docs/operations.md>), [testing](<docs/testing.md>) and
[release gates](<docs/release-verification.md>).

## R11 — owner evidence inspection and digest-bound review

The owner console now exposes the previously backend-only supplement/history flow: a private research
inspector, read-only supplement preflight, the complete retained original snapshot, and explicit
pending / approved / rejected review filters. The UI requests at most **50** reviews in the active
filter; the HTTP endpoint still accepts up to **100**. Review reads include operation state in one
repeatable-read snapshot. The final current-principal owner-filter patch has been deployed and
verified healthy; the production read-only acceptance below includes the approved-filter readback.

`GET /api/admin/maintenance/research/{research_id}/supplement-status` is owning-admin-only and
advisory: it reserves nothing, consumes no once flag and calls no model. Status and history load
independently; a failed/unknown request is not a count of zero. History validates research/review
identity and SHA-256 before returning at most one complete original snapshot. The reader preserves
reason, scope, summary, conditions, exceptions, documents/member metadata, all verbatim quotations
and locators, and gaps as inert text. It neither executes embedded HTML/scripts nor publishes or
externally links a private draft; corrupt history fails closed with **409**, not partial JSON.

**HTTP compatibility change:** supplement, approve and reject now require
`expected_result_sha256`, exactly **64 lowercase hexadecimal characters**, from the result actually
inspected. Missing/malformed values return **400**; stale values return **409** with zero writes in
the original transaction. Internal helpers retain optional arguments for existing test callers;
that is not an HTTP exemption. Supplement also requires literal `confirm_supplement:true` and a
**1–2000-character** note. Confirmations start unchecked. Acceptance is not completion; global busy
state prevents double submission. After 409/404 or uncertain network delivery, discard context and
explicitly reread: never auto-resend, reset once, restore an old completed result or auto-publish.
Only a matching current completed result may be approved. Once-flagged failed/cancelled work with
its run still awaiting review may only be rejected; running/starting/interrupted/cancel-pending
work cannot be approved or rejected. Published or already-used results have no supplement form.

Final evidence: **276 application PASS**; ordinary **292** includes **16 PG skips**, not passes.
The final owner-filter patch passed **92 real-PG checks** = **9 owner HTTP
+ 8 public-read + 28 maintenance + 8 declarations + 7 supplement + 7 discovery + 5 archives
+ 5 public-service + 15 core**. The nine new cases use actual loopback HTTP and PostgreSQL with a
fake Harness, not a real model or new research. With their test environment unset, the whole suite
skips with **0 tests**, never nine passes. **34 Playwright checks passed with simulated API fixtures**;
they are not production evidence. Separately, **39 production read-only checks PASS**, including
operation/filter alignment, complete original text, owner boundaries, logout/header-only credentials,
desktop/mobile layout, seven MCP tools and unchanged five-copy / 149-quote / declaration history.
All production browser requests were GETs, with **0 production writes**. The full independent
restore matched system content v12, original private revision/once flag, reviews, declaration chains,
source observations and all **38 payload hashes / 2,845,171 bytes**. Hosted CI is checked on the
exact delivered commit.

Schema remains **10**, no migration. This round adds **0 real model research/supplements** and uses
no real production supplement POST for acceptance. Actual UTC-day research **4**, configured
**2 research/day + 600 source checks/day + pending 10** remain unchanged. Preserve the **5 public
copies / 149 quotations**, declarations and original private revision; the final before/after
comparison passed. No source, TLS, Cloudflare, Docker or WSL change. R10 and earlier counts below are historical.
See [API](<docs/api.md>), [operations](<docs/operations.md>), [testing](<docs/testing.md>) and
[release gates](<docs/release-verification.md>).

## R10 — one snapshot per public read, 2026-12-03 Asia/Taipei / 2026-12-02 UTC

Public detail/get, catalog and search now read base policy data, maintenance/source facts and
review-declaration target/ledger within one repository-bound snapshot. Nested reads reuse one
PoolClient and one `BEGIN REPEATABLE READ READ ONLY`; catalog count/page/facets keep their existing
repeatable-read sorting and filtering, with metadata extended into the same scope. Public reports
finish the DTO and release the connection before rendering. Private branches and all **seven MCP
tools** are unchanged; no API, HTTP transaction field or client parameter is added.

The default assessment instant is captured once from the database transaction timestamp for SQL
`policy_window_assessment`, JavaScript `deriveWindow` and source freshness. A process-only test clock
can supply one copied Date; it is not an HTTP input. Same-repository AsyncLocalStorage context is
request-isolated, not a global cache. Late/expired use, nested writes/migrations and cross-repository
composition are rejected; PostgreSQL read-only enforcement also prevents writes. Maintenance and
declaration stores must bind the constructor's exact repository or fail `invalid_state`. Stored
snapshot comparison and statement/hash verification never use a dynamically assessed window DTO.

The old production baseline `1ce416c` was reproduced in an independent TEST DB before repair: a base
policy could be combined with later source HTTP 404 / declaration revision 2, while catalog/search
could fail hydration after withdrawal. This is time-mixed reading, **not policy B's declaration bound
to A or private-data leakage**; withdrawal fail-closed itself is not a vulnerability. An already
established old snapshot may complete coherently after a commit; a new read observes the committed
change. Withdrawal does not retroactively erase delivered data, and no consistency across separate
HTTP requests or pagination requests is promised.

Confirmed integration results: **276 application PASS**; ordinary **292** contains **16 PG skips**,
not passes. **83 isolated real-PG PASS** = **8 public-read + 28 maintenance + 8 declarations +
7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core**. The eight public-read cases
cover old/new source and declarations, withdrawal, MCP service get, reports, concurrent same-ID
positive controls, approved replacement and the Asia/Shanghai day boundary. Schema stays **10**, with
no migration. **57 final live checks passed** across all five copies and 149 quotations, unchanged
content/histories/declarations/source facts, HTTP/MCP, reports and desktop/mobile layouts. The final
schema-10 independent restore matched system content v11, both declaration chains, all manifests and
all 38 payload hashes. Hosted CI is checked on the exact delivered commit.

This round adds **0 model research or supplements** and no allowance: actual UTC-day research **4**,
routine **2 research/day**, **600 source checks/day**, **pending 10**. The **5 public copies**, including
**2 copies of the same national tax benefit**, and existing **71 new-study / 149 total quotations**,
content and declaration history passed the final preservation comparison. This does not certify
policy validity or nationwide coverage. No Docker, WSL, TLS or Cloudflare change. R9/R8/R7 below
are historical. See
[testing](<docs/testing.md>) and [release gates](<docs/release-verification.md>).

## R9 — response-aware source inspection, 2026-12-03 Asia/Taipei / 2026-12-02 UTC

The integration owner reports deployed **schema 10**, **270 application checks passed** and
**75 isolated real-PG cases passed**: **28 maintenance + 8 declarations + 7 supplement + 7 discovery +
5 archives + 5 public-service + 15 core**. The ordinary **278-entry** suite includes **8 PG skips**,
not passes. These are tests, not policy counts or a legal-completeness assessment.

A Nansha ZIP previously read by native research is **4,491,713 bytes**. Its later maintenance check
received **HTTP 200** but exceeded the unchanged **3 MiB / 3,145,728-byte** local limit. Former HTTP 0
error presentation must not mean the official source disappeared. Only an actual response supplies safe
response metadata; unknown HTTP is public **null**. Schema 10 adds nullable bounded size metadata,
leaving migrations **1–9** unchanged and old HTTP 0 / NULL metadata unbackfilled. Failures preserve old
hashes, ETag, gaps and observed links, not a complete current-period read. Error/metadata changes at
the same HTTP 200 retain revision/audit evidence; metadata-only changes do not dirty a watch, advance
generation or start research. SSRF protection, all-DNS-public address pinning, strict TLS, **3 MiB**
and **20 seconds** remain unchanged; download and model allowances do not increase.

Public `maintenance.inspection` separates limited checks from response failures, with counts and at
most **30 source items**, explicitly scoped. Freshness adds `inspection_limited`; non-limit failures
retain `sources_unavailable`, labelled “巡检响应异常” in Chinese, not a disappeared official website.
Stale/missing baselines require `review_due`. PDF/ZIP byte-only `text_pending` describes maintenance
and **does not negate earlier native full-text reading**. Validity stays `unassessed` or `needs_review`,
never certified. Web detail, complete copy and Markdown must distinguish HTTP, local limit, server-
declared length (**not bytes downloaded**), old-baseline capability, text/OCR limits and legal effect.
Original policies, quotations, public versions and operator declarations remain unchanged.

One normal budgeted Nansha source-check cycle checked **3 sources**, advancing checks **435 → 438**:
ZIP **200 / limited / body_too_large / byte_limit 3145728 / declared_bytes 4491713 /
baseline_available false**; PDF **304**, existing byte hash and `text_pending`; main HTML **200**.
The public snapshot has **3 response failures + 1 limited = 4 attention sources**; **11 recorded
historical failures** remain. Actual UTC research usage stays **4**; configuration remains **2 research
admissions/UTC day**, **600 checks/UTC day**, **pending 10**; **0 new model work**, no counter reset.

**37 real public-delivery checks passed**, including matching source facts across HTTP/MCP, full copy
and Markdown, unchanged policy/quotes/history/declaration, privacy and mobile layout. Schema 10 was
independently restored with active content v10, both valid declaration chains, exact source-size facts
and all 38 payload hashes matching. Hosted CI is checked on the exact delivered commit. See
[API](<docs/api.md>), [operations](<docs/operations.md>) and
[release verification](<docs/release-verification.md>).

## Public operational review declarations (R8, historical)

R8 deepening checkpoint: **2026-12-03 Asia/Taipei / 2026-12-02 UTC**. Append-only schema **9**
adds the `maintenance_public_review_declarations` ledger; migrations **1–8**, existing publications
and old version `snapshot_json` remain unchanged. The original model `review_note` is displayed
verbatim as a historical record from research generation, not rewritten to imply a later human review.
A separate public panel, report section and copy action show the operator's declaration.

Only the current owning admin can inspect the complete original public-safe snapshot and explicitly
register a declaration for an approved, live managed publication. The actor is self-described as
`human`, `delegated_ai` or `unspecified`; this authenticates neither identity nor qualifications
and is **not official or legal certification**. Actor selection starts empty and all three declaration
confirmations start unchecked. Private admin notes are never copied into a public declaration.

The snapshot SHA-256 binds recursively key-sorted canonical JSON of the **exact stored public-safe
snapshot**, excluding runtime window assessments. Each declaration digest includes the previous digest;
readers can recompute both. Reads verify the entire chain and fail closed on tampering. A version has
at most 100 declarations; CAS checks the expected revision and snapshot hash. A stale submission returns
409 with no write: refresh and reconcile, never resend automatically. Drift between current live public
content and its stored snapshot rejects state/subject/declaration access with `invalid_state`.

Legacy managed versions without a ledger remain `not_declared` with no latest declaration, never
inferred human review; unmanaged content has `version:null`. Withdrawal hides public history and
declarations while retaining their private audit records. The two existing Nansha 50-quote and Shenzhen
21-quote copies each received an explicit owner-UI `delegated_ai` revision 1 at **2026-12-02 18:03 UTC**;
this is a later `declared_at`, not a backdated `approved_at` or a new source-reading run. Policies,
all **71 quotations**, history, scope and original approval dates remain unchanged. Seven MCP tools remain.
See the [API contract](<docs/api.md>) and [operating procedure](<docs/operations.md>).

## Observed attachment links and one-time evidence supplement (r7)

Static source inspection now retains up to40 same-official-host `attachment_links` (URL, title and
PDF/ZIP/DOCX/XLSX/unsupported kind) independently of the ordinary120 HTML-link limit. Hidden attachment
anchors remain link metadata; scripts are not executed and hidden text is not added to page prose.
Observed links persist in PostgreSQL:200 replaces them,304/failure preserves them, and changed
attachment URLs advance source generation. A reserved run pins bounded inert JSON context from actual
observations, preferring seed URLs (10 links/seed,20 total; complete objective with guard ≤6000).

An owning admin may explicitly supplement an unpublished, completed partial maintenance result once,
only with a pending review, an idle single queue and actual observed links. The original research and
native session are retained; the prior result/review digest stays in private revision history. The
durable once flag is set before native execution, so interruption/uncertainty cannot auto-retry.
This adds a model turn without adding a research admission or resetting daily usage; it is not a fee
cap. Approval/rejection is blocked while supplementing. Schema8 appends link/revision storage and the
once flag; migrations1–7 stay immutable. [API](<docs/api.md>) and [operations](<docs/operations.md>)
describe the explicit route and review boundary.

## Candidate discovery and private originals (r4)

Optional per-topic discovery defaults off. Review mode collects candidates for an admin’s explicit,
nonblank-note admission; auto mode prepares separate document children only while normal admission
budget is available. Concrete official same-host HTML/PDF links must match literal topic terms and
policy words; personal lists, statistics and batch subsidy notices are excluded. New candidates have
an independent `discovery_limit` capacity30 (configurable1–100); the legacy
`max_discovered_per_watch` caps source collection only. Admit/dismiss frees candidate slots and keeps decisions
for deduplication. Updating discovery clears conditional validators without advancing due time or
resetting counters. A candidate/source row is **not a policy**.

Children reference their parent, keep discovery off, and have independent publication series. Pausing
a parent gates child checks/new starts immediately, while submitted work may settle. The parent
directory itself does not reserve research; adding policy B never withdraws policy A. Single native
execution, unsettled/pending10 gates and default2 maintenance research admissions/UTC day remain.
An exhausted admission returns429 with no child or budget debit. Candidate filters and50-row pages
are in the owner console; [API](<docs/api.md>) defines the list/admit/dismiss contract.

Append-only schema6 adds candidates and schema7 adds private PostgreSQL bytea originals;1–5 stay
immutable. Normal HTTP200 inspections may save raw bytes with default64MiB total/2 versions/source/
3MiB per document, bounded by hard256MiB/10/3MiB ceilings and deterministic eviction. Archive errors
stay separate from inspection success. No model, OCR, unzip or source execution runs in this capture;
ZIP/DOCX/XLSX maintenance checks validate signatures and hash bytes, retaining attachment-text gaps.
An old hash without saved bytes causes a normal next inspection to omit validators, without extra
quota or a reset;304 reuses only actually saved bytes.

**查看私有巡检原件** downloads via an admin header/Blob, verifies SHA and serves safe .bin attachment
with octet-stream/nosniff/CSP sandbox/no-store, never inline original HTML. Public archive status has
stored_versions/total_bytes/notice only, without private URLs, bytes or objectives. Archive byte counts
do not count policies. See [operations](<docs/operations.md>) for defaults, privacy and restore scope.

## Documents, provenance and report downloads (r3)

`read_policy_document` is a native tool inside the independent official Harness; the public MCP
interface remains **seven tools**. DOCX paragraph locators count empty paragraphs and table paragraphs
in document order. XLSX returns raw cell strings and formula text without evaluation; select an exact
`sheet` explicitly, otherwise only the first worksheet is read and the warning remains. Generic ZIP
reads list central-directory metadata only; an exact observed `member_path` chain selects up to two
archive levels. Legacy non-UTF-8 names remain the observed CP437 names with a warning, not a claim of
correct Chinese decoding. No OCR, old DOC/XLS conversion, macro/formula execution or source-code
execution is provided. Bounds and independent Python setup: [runtime setup](<docs/runtime-setup.md>).

Optional document `final_url`, `source_sha256`, `member_sha256`, `member_path` and `extractor_version`
are validated and preserved through PostgreSQL, public whitelists/history and reports. Old records are
not guessed or backfilled. Hashes identify observed bytes, not government authenticity or current legal
effect; source text remains `external-untrusted`.

Owners use `research_get` with `view:"report"`, HTTP JSON `?view=report`, or download
**GET /api/research/{research_id}/report** with their bearer key. Public details offer
**GET /api/catalog/{public_id}/{policy_id}/report** under the existing public-read policy. Reports use
saved structured PostgreSQL data; they do not read the native report file or call a model again.
A missing structured result yields 409; a failed task with a valid saved partial result can be exported
with its actual failed status. Public reports contain confirmed `public_scope` or an unknown notice,
never private input/objective/user/workdir/research IDs or the private research summary. Markdown is
delivered as an attachment with `nosniff`/`no-store`; exact quotes use dynamic backtick fences without
trimming. It is text, not safe HTML to insert into a webpage. [API](<docs/api.md>) explains all three views.

## Current application windows (r2)

Search/detail reads project stored `open`/`upcoming` windows onto the current calendar without rewriting
the stored record. Valid, ordered day/day or known-offset timestamp/timestamp boundaries yield
`upcoming` before start, `open` through the inclusive end, and `closed` afterward. Day boundaries use
fixed UTC+08:00 (`Asia/Shanghai`); year/month-only, mixed precision, invalid or unknown-offset dates
are not expanded into invented days. A null start permits conservative closed only when a complete
end has already passed; no start is filled. Stored `closed`, `unknown` and `not_applicable` never reopen.
Returned windows retain `recorded_status`, `assessed_at`, `assessment_basis`, `timezone` and a notice;
filters, summary and facets use the same read snapshot. Calendar projection is **not a live acceptance
check or a legal-validity judgment**. See [API boundary rules](<docs/api.md>).

## Continuous maintenance: seven explicit stages

1. **Authorize and configure.** Maintenance is disabled by default: `enabled:false`, `auto_research:false`, 120 source checks/day and at most 2 research admissions/day. Installation/import does not enable it. Configure an existing admin owner and approved scope/budgets before enabling the same-process application worker.
2. **Register a topic.** At `#/admin`, enter that owner's API Key, then add a region, bounded objective, official `gov.cn` seed URLs, check interval, and review period. Enable source checks and, separately, incremental research only for authorized topics.
3. **Check sources.** The worker uses ETag/Last-Modified, raw/content hashes and source revisions; DNS/redirect/public-address validation and bounded fetches apply. Failed or missing checks remain gaps, not proof of no policy.
4. **Research incrementally.** Approved changes/refreshes use the existing official Harness and the same single native research slot. Daily admission budgets persist in PostgreSQL across restarts; they are not token/fee caps.
5. **Review privately.** A completed usable maintenance result enters the owner review inbox, not the public catalogue. Inspect original text, citations, dates, conditions, exceptions, windows, all gaps, and privacy before deciding.
6. **Confirm publication.** Explicit privacy/publication confirmation plus applicable gap/source-change acknowledgements creates a managed version. Replacements retain public-only history; ordinary private MCP tasks never auto-publish.
7. **Observe or pause.** `#/maintenance` is public read-only status; `#/admin` can request a budgeted check, edit/pause a topic, and approve/reject a review without a terminal each time. Global config changes require an orderly restart; stopping checks does not hard-cancel submitted research.

The console keeps the Key in page memory only, clearing it on refresh/exit; no new username/password,
OAuth, cookies, URL credentials or browser-storage login is introduced. Private console content is not a
public publication. Public search/detail exposes maintenance state when available: `current_review`,
`review_due`, `source_changed`, `inspection_limited`, or `sources_unavailable`. **Freshness is not legal validity**:
`current_review` still means validity is unassessed, not officially certified. A configured deployment can
run an explicitly authorized bounded daily service; this is not a persistent Harness goal or schedule-tool job.
Each task receives a pure result-format validator; an invalid format is not silently accepted. An owner-only
confirmed recovery can revalidate a format-failed result only with persisted native completion/wait evidence,
without retrying the research prompt. See [operations](<docs/operations.md>) and [API](<docs/api.md>).

The r2 worker requires all four global/live-theme enable/auto-research gates before any new
submission, including reserved-run recovery. Already accepted same-key work may still attach/reconcile.
Full submission input (including limits) and bounded 60-second-to-one-hour exponential backoff persist
in PostgreSQL; unknown submissions are never automatically recreated or charged another admission.
Stale seed checks cannot reserve new research. Public/admin usage/backlog are actual stored counts,
not inferred metrics. Source HTTPS keeps certificate verification and TLS ≥1.2; only the specific
bad-EC-point handshake (`ERR_SSL_BAD_ECPOINT` or the exact bounded local OpenSSL marker) permits one
same-address `prime256v1` retry within the original deadline,
not a certificate bypass, generic network retry or service HTTPS deployment.

## Guangdong data: coverage is layered

| Layer | Public-release statement |
| --- | --- |
| 2024 annual snapshot | Complete historical list: 21 cities, 122 county-level units, 1,613 township-level units |
| 2025 reference | Official reference: 1,609 township-level units; not the 2024 denominator |
| 2026 observed snapshot | 21 cities, 122 county-level units, 1,608 observed township-level units; **partial**, not legally complete |
| Other candidates | 88 non-administrative/historical/service candidates, excluded from administrative totals |
| Source registry | 2,423 rows; 110 HTTP-checked; 139 unmatched; registration ≠ policy research |
| Mapping gaps | 2 county-level and 20 township-level administrative units have no mapped sources |
| Clean-import public policies | **0**; release `policy_links` arrays are empty; production publications are not distributed |

Stop the application service before importing only the release snapshots:

~~~bash
node deploy/guangdong/import_dataset.mjs \
  data/guangdong/public-release/gd-2024-annual.json \
  data/guangdong/public-release/gd-2026-observed.json
node deploy/guangdong/import_system_content.mjs \
  data/guangdong/system-content/gd-methods-20261202-v1.json
~~~

Importers acquire the same runtime advisory lock; the **last** snapshot becomes active.
The methods version persists **9 principles, 7 workflow steps, 6 workstreams, 5 recorded changes,
and 35 issues** in PostgreSQL. References to two historical Guangzhou-context copies are historical
evidence, **not preloaded results**; actual clean-database policy counts remain zero.
Registered context is attached as leads for a matching region path. Same-name ambiguity is reported,
never silently resolved to the first candidate. Not all originally collected raw pages ship here.

This package does **not** claim nationwide coverage, 2026 legal completeness, independent-town
policy completeness, OCR, or a username/password administrative account. The owner-key maintenance
console is intentionally not a full RBAC platform. See [coverage](<docs/data-coverage.md>).

## Operational limits

- One active research interval; interrupted/unknown work retains its slot to prevent double execution.
- No native per-session hard cancel, hard max-turn limit, or hard cost cap is supported.
- Duration expiry requests cancellation; submitted work may remain `cancel_pending`.
- Shutdown/unknown outcomes are not proof of cancellation; prompts are not automatically resubmitted.
- Native question requests are process-local; old request IDs are not replayed after restart.
- PostgreSQL lock loss stops acceptance/scheduling; it does not prove native work had no effects.
- The project overlay disables future Harness goal/schedule wakeups in this independent instance;
  the explicitly configured application maintenance worker is separate and stops with the service.

## Verification and navigation

At the historical **R8 deepening checkpoint (2026-12-03 Asia/Taipei / 2026-12-02 UTC)**, the integration owner
reports **254 application checks passed** and **68 isolated real-PG cases passed**: **8 declarations +
21 maintenance + 7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core**. The ordinary
262-entry suite includes **8 PostgreSQL skips**, which are not passes and do not replace real-PG execution.
Production was on **schema 9** at R8. **48 real acceptance checks passed**, covering initially empty actor and
unchecked confirmations, unchanged historical notes/snapshots, independent snapshot/chain hashes,
stale CAS 409 with no write, both declaration histories, all **71 quotations**, reports/copy, desktop/mobile
and privacy. These are bounded reported acceptance results, not new source research or legal certification.

This round used **zero additional model work**; actual UTC-day usage remains **4**, with configuration
**2 research admissions/day**, **600 source checks/day** and **pending 10** unchanged. An additional
**15 MCP/copy/input checks passed**, separate from the 48 registration checks. The final schema 9
independent restore matched content v9, both declaration chains, five public copies, the original
private revision and all 38 payload hashes. Hosted CI is verified on the exact delivered commit. Details:
[release verification](<docs/release-verification.md>) and [testing](<docs/testing.md>).

### Historical R7 two-study checkpoint

The integration owner reports **240 application checks** and **57 isolated real-PG cases**
(7 supplement +18 maintenance +7 discovery +5 archives +5 public-service +15 core). Two explicitly
authorized candidate studies ran sequentially, Nansha then Shenzhen. UTC2026-12-02 research usage
rose2→4 without resetting the original2; configuration returned to2/day before service startup,
pending10 and source600/day unchanged. A one-time Nansha supplement is an additional model turn,
not a third new study or a hard cost limit.

The managed Nansha result retains50 independently matched quotations after reading a17-page PDF
and two exact ZIP/DOCX members; Shenzhen retains21/21 independently matched full-paragraph quotes
from three official documents. Both remain partial: unread rules/templates and later changes stay
unknown. Nansha’s11/6–11/27 window is closed; Shenzhen keeps an unknown start and a12/31 end with
the original “24时前成功提交” condition, without invented seconds/timezone. The original private
5-quote Nansha and27-quote Shenzhen studies remain unchanged and unpublished.

Both new managed results were explicitly approved through the owner UI after independent source
checks. Eight review checks, ten private-delivery checks and37 public-delivery checks passed, covering
MCP search/get, all71 quotations, both report downloads, independent version histories and privacy.
All three previous public copies remain; the catalogue now has five copies, including two for the same
tax benefit. Schema8 was independently restored with public/review/original-revision/source manifests
and all38 retained payload hashes matching. [Release verification](<docs/release-verification.md>)
records these bounded observed gates, not nationwide or legal completeness.
This bounded two-case result does not establish nationwide coverage or legal completeness. No new
hosted CI is inferred from local results; consult the [exact commit workflow](https://github.com/copypasteltd/gov-data-collector-MCP/actions). Detailed evidence: [testing](<docs/testing.md>).

| Guide | Read for |
| --- | --- |
| [Getting started](<docs/getting-started.md>) | Reproducible setup and first checks |
| [Runtime setup](<docs/runtime-setup.md>) | Official SDK, explicit routes, environment allowlist |
| [API](<docs/api.md>) | Seven tools, HTTP reads, explicit publication |
| [Data coverage](<docs/data-coverage.md>) | Dates, denominators, source gaps, imports |
| [Operations](<docs/operations.md>) | Ownership, shutdown, privacy, backups, failures |
| [Testing](<docs/testing.md>) | Local versus historical integration evidence |
| [Development layout](<build/README.md>) | Real source entry points |
| [Diagrams](<docs/diagrams/README.md>) / [roadmap](<docs/roadmap.md>) | Architecture artifacts and nonbinding plan |

## Rights and relationship

**No open-source license has been selected; no general reuse grant is implied.** See [notice](<NOTICE.md>).
Government sources, third-party dependencies, and trademarks retain their respective rights/terms.
This is not an official government service or an affiliate of those agencies. It is an independent
integration using DeepSeek Harness, not an endorsement by its vendor.
