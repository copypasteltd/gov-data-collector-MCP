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
events, results, publications, and registry content. Files contain research materials/reports;
there is no application SQLite branch or file-database fallback. Native Harness sessions remain
JSONL. The project overlay prevents its optional derived SQLite query index from opening;
this is not a claim that every third-party dependency is SQLite-free.

Startup migrates the schema, acquires a PostgreSQL advisory runtime lock, recovers existing tasks
by observation, then listens. One active research slot prevents duplicate execution.
The shared research root is **not** a per-task security sandbox.

[Diagram index](<docs/diagrams/README.md>): explorable architecture, editable draw.io, and skills views.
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
| `research_get` | **research_id**, view, after_seq | Status/result/events |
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
The owner publishes with **POST /api/research/{research_id}/publication** and
`{"confirm_public":true,"title":"Reviewed public title"}`; **DELETE** on the same route withdraws it.
Publication is not an eighth MCP tool. Public copies exclude private objectives and session events,
but result text/evidence still needs a privacy review. See [operations](<docs/operations.md>).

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
policy completeness, OCR, or an administrative login. See [coverage](<docs/data-coverage.md>).

## Operational limits

- One active research interval; interrupted/unknown work retains its slot to prevent double execution.
- No native per-session hard cancel, hard max-turn limit, or hard cost cap is supported.
- Duration expiry requests cancellation; submitted work may remain `cancel_pending`.
- Shutdown/unknown outcomes are not proof of cancellation; prompts are not automatically resubmitted.
- Native question requests are process-local; old request IDs are not replayed after restart.
- PostgreSQL lock loss stops acceptance/scheduling; it does not prove native work had no effects.
- The project overlay disables future goal/schedule wakeups in this independent instance.

## Verification and navigation

The clean staged-checkout run has **71 passing checks: 70 unit tests plus 1 pure PG-fixture check**; no live database was used. Prior deployment actually verified
15 PostgreSQL tests, 12 geography checks (11 DB-backed + 1 pure), and 7 content integration checks.
These are historical deployment evidence, not a fresh-install guarantee. The optional PDF tool
previously passed 11 tests. This publication reruns local checks; **CI is not claimed green before
it executes**. Commands and evidence levels: [testing](<docs/testing.md>).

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
