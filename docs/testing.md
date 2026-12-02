# Testing and verification evidence

[Overview](<../README.md>) · [中文入口](<../README.zh-CN.md>) · [Operations](<operations.md>)

## Evidence levels

| Check | Evidence and limits |
| --- | --- |
| Clean staged-checkout publication run | Lockfile install and build passed; 71 checks passed (70 unit + 1 pure PG-fixture), with no live database. Real PG suites were not executed. |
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
For a DB-free run leave the three test-database environment variables below **unset**, not empty.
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

With only the corresponding variable configured, run each suite separately:

~~~bash
npm run test:postgres
node --test tests/geography.integration.test.mjs
node --test tests/geography-content.integration.test.mjs
~~~

These tests write synthetic fixtures and exercise real transactions/locks. Even a fixture marked
origin=real **inside the guarded test DB** is not an authentic policy. Never import it into production.
The suites do not start PostgreSQL, a service, native Harness, SSH, Docker, WSL, or external collection.
Relevant evidence: [PostgreSQL suite](<../build/tests/postgres.integration.test.mjs>),
[geography suite](<../build/tests/geography.integration.test.mjs>),
[content suite](<../build/tests/geography-content.integration.test.mjs>).

## Validate data and actual operation separately

Validate public snapshot hierarchy, expected/observed counts, provenance, empty policy_links, method
area references, and documented gaps before importing. Successful JSON validation is not an HTTP
source check or policy completeness proof. A clean import must still report zero public policies.
After authorized setup, verify service APIs, a real MCP handshake, one private research, actual
citations, saved partial/result, current-question handling, and explicit publication/withdrawal only
with reviewed non-sensitive output. Do not claim a hard cancellation or hard cost-cap test that the
native protocol cannot implement. Future CI/results belong in this evidence table only after execution.

中文简注：本次干净副本71项＝70单元＋1纯校验，与历史真PG验证分开。PDF无原生依赖时为10 core通过、1 native skip，
不是 11 项全过。集成测试必须显式指定独立测试库，skip 不算已运行，CI 未执行不能写已绿。
