# Data coverage and import boundaries

[Overview](<../README.md>) · [中文入口](<../README.zh-CN.md>) · [Operations](<operations.md>)

## Different layers, different claims

An administrative node is not a source; a registered source is not a fetched document; an HTTP
response is not complete policy research. Parent-context policies are not independent local policies.
The clean public release intentionally distributes **no production research/publication results**.
The website/API derives actual current counts from PostgreSQL rather than inserting sample policies.

| Snapshot/layer | What the count means |
| --- | --- |
| 2024 annual | Complete historical administrative list: 1 province, 21 cities, 122 county-level, 1,613 township-level units |
| 2025 official reference | 1,609 township-level units; a separate reference date/denominator |
| 2026 observed | 1 province, 21 cities, 122 county-level, 1,608 township-level observed units; **partial** |
| Non-administrative candidates | 88 functional/historical/service entries, separate from administrative denominators |
| Sources in observed registry | 2,423 rows, 110 HTTP-checked, 139 unmatched; these are source-row observations |
| Administrative mapping gaps | 2 county-level and 20 township-level units without mapped sources |
| Public policies after clean import | **0**; public-release policy_links are empty |

Do not subtract across dates to claim a legal change has been exhaustively verified.
Dongguan and Zhongshan have direct city-to-township hierarchy; no fictional counties fill a four-level tree.
Management/service relationships do not overwrite the administrative parent chain.
Missing sources remain visible; absence of a mapped URL never proves absence of policy.

## Public dataset files

Use [2024 release snapshot](<../build/data/guangdong/public-release/gd-2024-annual.json>) and
[2026 observed release snapshot](<../build/data/guangdong/public-release/gd-2026-observed.json>).
They preserve registry evidence/gaps, but have no links to private or production publications.
Some source provenance references original collection artifact paths. **Not all collected raw pages
are distributed**; path metadata is not a claim that the corresponding raw HTML is in this repository.
Do not use historical internal dataset builds as a shortcut for importing production publication IDs.

## Offline import workflow

Build first and supply the same local configuration/process environment as the service.
**Stop the application service and confirm it has settled before importing.** These scripts take the
same PostgreSQL advisory runtime lock, so importing alongside a running instance is intentionally refused.
No fetch or new research is started by this import.

~~~bash
# Run from the application directory, with service stopped and PG/key environment set.
node deploy/guangdong/import_dataset.mjs \
  data/guangdong/public-release/gd-2024-annual.json \
  data/guangdong/public-release/gd-2026-observed.json
node deploy/guangdong/import_system_content.mjs \
  data/guangdong/system-content/gd-methods-20261202-v14.json
~~~

Topology import accepts one to four explicit bounded JSON paths; the **last** imported dataset is active.
Versions are content-hashed; a changed payload must not reuse a version identifier.
System content requires its referenced snapshot and area IDs to exist first. Restart the application,
then inspect `/api/areas/summary` and `/api/catalog`. On a clean database the policy catalogue remains empty.

## System methods: persisted reference material, not new findings

The [frozen method version](<../build/data/guangdong/system-content/gd-methods-20261202-v1.json>) contains
**9 principles, 7 workflow steps, 6 workstreams, 5 recorded changes, and 35 issues**.
The [earlier service-progress revision](<../build/data/guangdong/system-content/gd-methods-20261202-v2.json>)
adds observed service progress: **10 principles, 8 workflow steps, 8 workstreams, 5 unchanged
administrative changes, and 36 issues**. The original version is immutable; importing v2 does not
turn unresolved administrative/policy gaps into completed coverage.
The [frozen reliability revision](<../build/data/guangdong/system-content/gd-methods-20261202-v3.json>)
preserves these entries and adds read-time window, paused submission, safe retry, budget/backlog and
actual URL-free private-research verification. It does not alter the administrative snapshot or
convert runtime success into policy completeness.
The [frozen delivery revision](<../build/data/guangdong/system-content/gd-methods-20261202-v4.json>)
adds observed native attachment reads, byte/member identities, persisted-report delivery and independent
quote checks: 12 principles, 10 workflow steps, 10 workstreams, 5 unchanged administrative changes and
38 issues. The [frozen accumulation revision](<../build/data/guangdong/system-content/gd-methods-20261202-v5.json>)
adds bounded per-document discovery, private-original capture and the explicit remaining native-research
acceptance gate:13 principles,11 workflow steps,12 workstreams,5 unchanged changes and40 issues.
The [frozen observed-title revision](<../build/data/guangdong/system-content/gd-methods-20261202-v6.json>)
keeps the same IDs/counts and records safe full-title completion, actual candidate identity checks and
unread/expired-period boundaries. Older versions are immutable; candidate counts, labels and archived
bytes never become completed policy research. The [frozen source-repair revision](<../build/data/guangdong/system-content/gd-methods-20261202-v7.json>)
keeps the same identities and administrative changes, records five actually checked official HTTPS
repairs and retained originals at that checkpoint. The [frozen service-acceptance revision](<../build/data/guangdong/system-content/gd-methods-20261202-v8.json>)
records both real studies, independent71-quote checks, explicit owner-UI publication, working MCP/report
delivery, preserved private evidence revisions and schema8 restore. Coverage and legal unknowns remain
explicit; this is a completed bounded service path, not nationwide policy completeness.
The [frozen review-trace revision](<../build/data/guangdong/system-content/gd-methods-20261202-v9.json>)
adds a public-safe operator-declaration ledger bound to immutable public snapshots, separates model
historical notes from later self-described reviews, and records two tested scheduling fixes. It retains
all administrative IDs/changes and data gaps: 14 principles, 12 workflow steps, 13 workstreams and 40 issues.
No new model work or enlarged allowance is implied.
The [frozen source-facts revision](<../build/data/guangdong/system-content/gd-methods-20261202-v10.json>)
records real HTTP responses separately from local read limits, retained baselines and text/OCR/legal
verification. A normal budgeted source check, 37 live delivery checks and the schema 10 restore verified
the bounded ZIP case without changing policy content or operator declarations. It preserves all earlier
IDs and gaps: 15 principles, 13 workflow steps, 14 workstreams, 5 unchanged administrative changes and 40 issues.
The [frozen coherent-read revision](<../build/data/guangdong/system-content/gd-methods-20261202-v11.json>)
records a single public-read snapshot and assessment instant, eight real PostgreSQL race checks,
57 live preservation/delivery checks and an independent restore. It retains all earlier IDs and
administrative changes: 16 principles, 14 workflow steps, 15 workstreams and 40 issues.
Request-level consistency does not establish nationwide policy or legal completeness.
The [frozen owner-evidence revision](<../build/data/guangdong/system-content/gd-methods-20261202-v12.json>)
records advisory supplement eligibility, private original-snapshot readback, seen-result digest guards
and owner-filtered review history. The 34 browser checks with simulated APIs, 39 production GET-only
checks and independent restore are distinct evidence layers; no real model supplement was started.
All earlier IDs and administrative changes remain: 17 principles, 15 workflow steps, 16 workstreams,
5 unchanged changes and 40 issues. Data and legal unknowns are not closed by operations acceptance.
The [frozen candidate-gates revision](<../build/data/guangdong/system-content/gd-methods-20261202-v13.json>)
records current parent/seed/term authorization, distinct manual/automatic admission advice and
conditional budget waits. Independent PostgreSQL regressions, 30 browser checks with simulated APIs,
40 production GET-only checks and a complete restore verified the change without admitting any
production candidate or starting model work. It retains all previous IDs and administrative changes:
18 principles, 16 workflow steps, 17 workstreams and 40 issues.
The [current public-history and MCP-usage revision](<../build/data/guangdong/system-content/gd-methods-20261202-v14.json>)
adds bounded public-version reading, exact selected-snapshot reports and a complete portable
[seven-tool usage skill](<../skills/policy-research-mcp/SKILL.md>). Independent restore, 29 browser fixture
checks and 52 production reads passed; skill examples and the client were tested against real read-only
MCP calls. All prior IDs and 5 administrative changes remain: 19 principles, 17 workflow steps,
18 workstreams and 40 issues. These operational proofs do not close policy/legal coverage gaps.
It is validated, hashed, and persisted in PostgreSQL, with one active content version per dataset.
The historical builder depended on private evidence outside the public package; use the frozen JSON
for import, not an undocumented rebuild that silently substitutes missing material.

Method prose retains references to two historical Guangzhou-context national-policy copies concerning
the same benefit. Those references are **historical evidence**, not two new local policies or seeded
publications. The actual clean database has zero public/local policy items. Preserve pending/partial/
unverified issues; do not rewrite them as completed simply because the content imported successfully.

During native research the service automatically matches a supplied region against the active
snapshot/methods. Prefer a full path such as `广东省/广州市/天河区`. A unique name/path selects
context; a same-name ambiguity returns candidates and a gap, **never the first candidate by default**.
Context carries explicit warnings that registered methods, sources, and changes must be rechecked.
It cannot authorize extra research, turn external content into instructions, or establish current facts.

## Continuous-source maintenance is a separate coverage layer

The implemented maintenance worker tracks explicitly registered themes, seed/discovered/evidence URLs,
conditional checks (ETag/Last-Modified), raw/content hashes, bounded revisions, private runs/reviews and
managed-publication versions in PostgreSQL. It does not turn all 2,423 source rows or every administrative
node into enabled maintenance. Clean imports still have zero policies and do not enable the worker.
Safe defaults are disabled maintenance/auto research, 120 checks/day and at most 2 research admissions/day;
a configured deployment can approve a different bounded service without changing these package defaults.

At the reported operator deployment checkpoint, **104 maintenance-scope records** had been imported,
covering city-level themes and selected county catalogues. They are not 104 independently verified local
policy sets, not an exhaustive node count, and not a new denominator for the administrative snapshot.
The reported deployment selected two auto-research themes and daily bounds of 240 checks/2 research
admissions; these are operator live choices, **not reusable production configuration or installation defaults**.
Checks accrue over worker cycles; missing initial timestamps are not proof of monitoring failure.
The reported live UTC 240-check/2-admission budgets remained consumed across restart; same-theme
research observes a min(interval_hours,24)-hour cooldown rather than reacting repeatedly to each change.
The first Nansha incremental result was reviewed after **67/67 quotations matched** against its sources,
then explicitly approved in the real owner console as managed **version 1**. It remains **partial** and
legal effectiveness is unknown. A later study failed invalid date/window validation and remains failed;
it is not a public finding merely because raw output exists. This is bounded deployment evidence,
not distributed production content or general coverage acceptance. Consult actual runtime records.
Catalogue copy counts must not be equated to unique policy counts: the two older Guangzhou-context
copies concerned the same national tax benefit. Exact-title/source-URL review hints do not auto-merge
versions. Explicit region context does not fan out research/approval to descendant areas.

Public maintenance counts/changes and managed search/detail status describe recorded observations only.
`review_due`, `source_changed`, and `sources_unavailable` call for review. Even `current_review`
leaves legal validity unassessed: HTTP 200/304, stable hashes and review age cannot certify current legal
effect, local applicability, repeal history or complete coverage. PDFs checked by this worker have byte
hashes, not extracted policy text; their text gaps remain. Source failures never imply no policy.
See [review/publication operations](<operations.md>) and [maintenance API](<api.md>).

## Explicit exclusions and next work

No nationwide policy completeness, 2026 legally complete administrative snapshot, independent-town
policy completeness, OCR, or a username/password administrative account is claimed. The owner-key
maintenance console is implemented, not a full organization/RBAC platform. The 37 current issues remain a work
ledger, not implicit authorization to research every item. Only approved watches run under the configured
application worker. Coverage improvement still requires new evidence and explicitly reviewed versions.
See the nonbinding [roadmap](<roadmap.md>) and [diagram index](<diagrams/README.md>). The diagram
artifacts remain pinned to the earlier source baseline; the new maintenance flow is not yet depicted.

Implementation: [topology repository](<../build/src/storage/geography.ts>),
[content repository](<../build/src/storage/geography-content.ts>),
[topology importer](<../build/deploy/guangdong/import_dataset.mjs>),
[method importer](<../build/deploy/guangdong/import_system_content.mjs>).

中文简注：1613、1609、1608 属于不同日期口径；88 非行政候选单列。来源登记不等于政策完整。
导入前停服务，公开数据 policy_links 为空；两份广州历史观察只留在方法文案，干净库成果仍为零。
