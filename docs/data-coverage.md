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
  data/guangdong/system-content/gd-methods-20261202-v1.json
~~~

Topology import accepts one to four explicit bounded JSON paths; the **last** imported dataset is active.
Versions are content-hashed; a changed payload must not reuse a version identifier.
System content requires its referenced snapshot and area IDs to exist first. Restart the application,
then inspect `/api/areas/summary` and `/api/catalog`. On a clean database the policy catalogue remains empty.

## System methods: persisted reference material, not new findings

The [frozen method version](<../build/data/guangdong/system-content/gd-methods-20261202-v1.json>) contains
**9 principles, 7 workflow steps, 6 workstreams, 5 recorded changes, and 35 issues**.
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

## Explicit exclusions and next work

No nationwide policy completeness, 2026 legally complete administrative snapshot, independent-town
policy completeness, OCR, or administrative login is claimed. The 35 issues are a work ledger, not
an implicit background task schedule. Coverage improvement requires new evidence and reviewed versions.
See the nonbinding [roadmap](<roadmap.md>) and [diagram index](<diagrams/README.md>).

Implementation: [topology repository](<../build/src/storage/geography.ts>),
[content repository](<../build/src/storage/geography-content.ts>),
[topology importer](<../build/deploy/guangdong/import_dataset.mjs>),
[method importer](<../build/deploy/guangdong/import_system_content.mjs>).

中文简注：1613、1609、1608 属于不同日期口径；88 非行政候选单列。来源登记不等于政策完整。
导入前停服务，公开数据 policy_links 为空；两份广州历史观察只留在方法文案，干净库成果仍为零。
