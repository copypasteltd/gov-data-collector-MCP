# Gov Data Collector MCP

**Evidence-led policy research, a versioned Guangdong coverage registry, and explicit publication.**

English (default) · [简体中文](<README.zh-CN.md>)

This Node.js/TypeScript service exposes seven MCP tools and an internal HTTP content site.
Actual model/tool execution belongs to a **separately installed official DeepSeek Harness**.
This project does not implement another agent reasoning loop or ship a national policy database.

> A clean installation has **no published policy results**. Administrative directories, source
> observations, methods, and verified policy conclusions are different layers. Installation and
> passing unit tests do not establish that your research runtime is connected.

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
`review_due`, `source_changed`, or `sources_unavailable`. **Freshness is not legal validity**:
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

For r3 the integration owner reports **185 application checks** (151 + 30 report + 4 provenance),
**41 document safety/native-registration checks**, and **31 isolated PostgreSQL cases**
(5 public-service + 15 core + 11 maintenance) passed. The real official Nansha ZIP was 251,816 bytes,
SHA-256 `eca573ee78b1f6e69778135653057e0988415221b66b09c93a7e5808c25089a4`; its selected DOCX
returned all 58 paragraphs with no next page, and two reads matched byte hashes and blocks exactly.
A two-member nested chain exposed partial coverage (5 of 32), not a complete read. The official SDK
bundle session/workdir handshake passed without a model prompt, and the original service was activated
with health confirmed, schema still 5 and stored counts/budgets preserved. A prior failed probe remains
recorded separately. A real private attachment study completed with two observed native document-tool
calls, one policy and five quotes at P7/P15/P17/P42/P43; it retained source/member identity and partial
coverage because other attachments/rules were not checked. It remained unpublished. Direct public
and owner HTTP reports returned200 with attachment/nosniff headers; anonymous private access returned401
and cross-owner access404. **Fifteen live report UI/MCP checks passed**, covering the seven-tool
interface,27 private/67 public quotes, owner Blob/no-Key-leak, restored buttons, no browser storage,
logout, mobile layout and no browser errors. The five new native-study quotes remain recorded source
observations pending separate independent matching. No new publication or coverage count is implied. These are integration-owner reports, not reruns by
the documentation author.

Historical r2 evidence: **151 DB-free checks passed** and **29 isolated PostgreSQL
cases passed**: 3 public-service (including 240 JS/SQL window comparisons), 15 core and 11 maintenance.
The original service applied migration 5 with budgets intact; 14 desktop/mobile scope/window/Key
checks and strict live source retrieval passed. A new URL-free private study completed autonomously
with **27/27 independently matched quotations**, keeping unknown application dates and partial gaps.
The prior **97 DB-free / 9 maintenance PG** results and following actual operations are historical,
not additional r2 passes. Earlier
desktop/mobile console checks covered Key/no-storage behavior, edit/save/pause, disabled new themes,
logout and explicit approval. The first Nansha incremental result had **67/67 quotations matched** to
its sources and became managed version 1 only after owner review; it remains **partial**, with legal
effectiveness unknown. These bounded observations do not establish universal readiness. Historical
12 geography/7 content/PDF evidence stays separate. A separate non-admin MCP client
verified all seven tools, public reads, admin/private-owner denial and one completed unpublished
research with the staged validator. **CI is not green until its execution is observed**.
Details: [testing](<docs/testing.md>).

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
