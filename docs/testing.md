# Testing and verification evidence

[Overview](<../README.md>) · [中文入口](<../README.zh-CN.md>) · [Operations](<operations.md>)

## Evidence levels

| Check | Evidence and limits |
| --- | --- |
| Current implementation DB-free run (integration-owner report) | **97 passed** in the final reported DB-free run. No live DB in this count; this documentation pass did not rerun it or invent a new category breakdown. |
| Current maintenance real PostgreSQL run (integration-owner report) | **9 isolated maintenance PG cases passed**, including ETag rollback; synthetic test data, not policy findings. Documentation author did not connect to a DB. |
| Earlier staged-checkout run | Historical 71 passes; superseded for the DB-free total above, not added again. |
| Actual maintenance console/browser (integration-owner report) | Desktop/mobile, owner Key/no browser storage, edit/save/pause, new theme disabled and logout passed. Unchecked approval sent 0 approve requests; four explicit confirmations then sent 1 approval and created managed version 1. Bounded checks only, not all-requirements acceptance. |
| Actual first incremental result (integration-owner report) | Nansha result had 67/67 quotations matched to sources and owner-reviewed version 1; still partial, legal effect unknown. |
| Validator and restart budgets (integration-owner report) | Actual native launch verified the per-task pure format validator; configured UTC 240-check/2-admission usage remained consumed after restart. Quantity limits are not fee caps. |
| Actual independent non-admin MCP client | Seven tools discovered; reviewed public search/detail with 67 quotes succeeded; admin 403 and owner-private 404/MCP failure were verified. A bounded real private research completed with one exact quotation, ran the per-task format validator, and remained unpublished. |
| Prior real PostgreSQL deployment | 15 PostgreSQL integration tests actually verified previously |
| Prior geography deployment | 12 checks: 11 DB-backed + 1 pure; not a current local PG run |
| Prior system-content deployment | 7 real content integration checks actually verified previously |
| Optional PDF tool | 11 tests passed in the prior configured runtime; local core/native split below |
| GitHub CI | Workflow execution must be observed before claiming green; configuration is not a result |

A DB-free pass does not prove PostgreSQL connectivity, model/search configuration, original-page
availability, native PDF registration, live research quality, or a new installation's readiness.
A skipped integration suite is **not** a passing DB integration run. Prior deployment evidence is
explicitly historical; this public repository contains no production research IDs or credential files.

## Local application suite

From the application directory, with Node ≥24.15.0:

~~~bash
npm ci
npm run build
npm test
~~~

Tests use the built output; build before testing. The application command runs the real test files,
including guarded integration suites that skip their DB cases when no explicit test URL is supplied.
For a DB-free run leave all four test-database environment variables below **unset**, not empty.
No local DB, Docker, WSL, SSH, live Harness, or policy-source fetch is required for that verification.
Read the test summary's pass/fail/skip counts; do not count skipped cases as executed success.

## Optional PDF checks

~~~bash
node --test deploy/runtime-profile/pdf-tool.test.mjs
~~~

The [test file](<../build/deploy/runtime-profile/pdf-tool.test.mjs>) exercises 10 core cases plus one
native registration case. The latter explicitly skips if the dedicated official native dependencies
are unavailable; it does not substitute a fake registration. All 11 require the tool to be staged
where actual native modules resolve; installing a sibling runtime alone is insufficient. Core mocks
verify URL/DNS restrictions, redirects, bounds, temporary cleanup, and page
metadata; they do not prove every live PDF can be downloaded/extracted. Real use needs native
registration and Poppler utilities. There is **no OCR** and no administrative-login attachment access.

## Real PostgreSQL integration, opt-in only

Provision **independent test databases**, never the service/production database. Use separate pools
and databases for suites to avoid runtime-lock collisions. Set/export the URLs securely; do not paste
real connection strings into logs or examples. There is no fallback to DATABASE_URL or service config.

| Test variable | Guarded database |
| --- | --- |
| `POLICY_TEST_DATABASE_URL` | Name starts with policy_harness_verify or contains a delimited test marker |
| `POLICY_GEO_TEST_DATABASE_URL` | Exactly policy_harness_verify_geo |
| `POLICY_CONTENT_TEST_DATABASE_URL` | Exactly policy_harness_verify_content |
| `POLICY_MAINTENANCE_TEST_DATABASE_URL` | Exactly policy_harness_verify_maintenance; no service/config URL fallback |

With only the corresponding variable configured, run each suite separately:

~~~bash
npm run test:postgres
node --test tests/geography.integration.test.mjs
node --test tests/geography-content.integration.test.mjs
node --test tests/maintenance.integration.test.mjs
~~~

These tests write synthetic fixtures and exercise real transactions/locks. Even a fixture marked
origin=real **inside the guarded test DB** is not an authentic policy. Never import it into production.
The suites do not start PostgreSQL, a service, native Harness, SSH, Docker, WSL, or external collection.
Relevant evidence: [PostgreSQL suite](<../build/tests/postgres.integration.test.mjs>),
[geography suite](<../build/tests/geography.integration.test.mjs>),
[content suite](<../build/tests/geography-content.integration.test.mjs>),
[maintenance suite](<../build/tests/maintenance.integration.test.mjs>).

## Maintenance verification boundaries

The reported maintenance unit/fetch cases check bounded source handling and worker logic, not a live
official-site crawl. Dedicated real-PG cases exercise persisted UTC budgets, reservations/idempotency,
source generation/leases, owner review, privacy/gap/source-change acknowledgements, atomic managed
replacement and public-only history. Inspect the actual test summary/source before extending claims.
A fixture tagged origin=real is still synthetic test data, not evidence of an actual policy approval.

The integration owner separately exercised the actual desktop/mobile UI and first explicit approval
as recorded above. That is not exhaustive accessibility, cross-client, legal-validity or all-scope
acceptance. Continue checking permission negatives, rejection and further replacement/history cases
when applicable; an implemented immutable history mechanism is not evidence of every UI test scenario.
This documentation pass used no browser, SSH, credentials, databases or live requests. A later invalid
date/window study remains failed, with gaps preserved; only owner-confirmed evidence-gated recovery
may revalidate its existing result, never blindly replay a research prompt.
The [diagram set](<diagrams/README.md>) remains pinned to an earlier source baseline and does not yet
include maintenance; diagram structural checks do not establish implementation freshness.

## Validate data and actual operation separately

Validate public snapshot hierarchy, expected/observed counts, provenance, empty policy_links, method
area references, and documented gaps before importing. Successful JSON validation is not an HTTP
source check or policy completeness proof. A clean import must still report zero public policies.
After authorized setup, verify service APIs, a real MCP handshake, one private research, actual
citations, saved partial/result, current-question handling, and explicit publication/withdrawal only
with reviewed non-sensitive output. Do not claim a hard cancellation or hard cost-cap test that the
native protocol cannot implement. Future CI/results belong in this evidence table only after execution.

中文简注：最终报告97项DB-free、9项维护真PG（含ETag回滚）通过；文档作者未连接DB重跑。
真实桌面/移动及未勾选0请求、4确认后1批准已观察；67/67引用核对，版本1仍partial，效力未知。
旧15PG/12geo/7content是历史，不累加冒充本轮；新独立非admin客户端真测尚不宣称完成。
PDF缺原生依赖时10 core＋1 skip，不是11全过。四个DB变量须为显式隔离测试库；skip不算通过，CI未执行不称绿。
