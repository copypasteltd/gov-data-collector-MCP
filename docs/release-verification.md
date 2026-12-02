# Repository publication verification / 仓库发布验证

## R2 reliability verification — 2026-12-02

Implementation descriptions are source-backed; results below are reports from the integration owner,
not reruns by the documentation author. The integration owner additionally verified the deployed
process, real browser flow and ordinary strict source fetch below. Private IDs, hosts and credentials
are not included.

| R2 check | Reported result / remaining boundary |
| --- | --- |
| DB-free suite | **151 passed**: prior 97 + 34 window + 7 TLS + 12 queue + 1 private-window service. Not a live-runtime, DB or deployment claim. |
| Public-service PG | **3 passed**, including 240 JS/SQL boundary comparisons, read-only evidence and publication scope isolation. Comparisons are inside the three cases. |
| Core PG rerun | **15 passed**, after updating two old fixture expectations for assessed windows. |
| Maintenance PG rerun | **11 passed**, including fresh seed baseline and approved review context; combined current isolated PG count is **29**, not 29 plus 240. |
| Migration | Migration **5** applied to the original service DB; prior migrations 1–4 stayed immutable. Original publications/watches and UTC 240/2 usage were preserved. No private-scope auto-backfill or stored-window rewrite. |
| Staging / deployed process / service API | Verified HTTP health and migration 5 after a runtime-file preflight. A first incomplete release was rolled back before correction; it is not counted as a successful activation. |
| New desktop/mobile UI and copy | 14 bounded live checks passed: actual usage/backlog/waiting, current versus recorded windows, explicitly published scope, unchanged quote, owner Key memory/logout, mobile width, and explicit withdrawal of the temporary real-study copy. |
| Live ordinary source TLS fetch | Ordinary inspectSource returned 200 with title/content hash on the authorized Linux host using strict certificate verification and one exact EC-point compatibility retry. Source compatibility does not deploy service HTTPS/Cloudflare. |
| Real MCP client / zero-seed research | Seven-tool/public/private isolation rerun passed. A new URL-free private study autonomously found the official Shenzhen notice and completed with 27/27 quotations matched to a separate full-text fetch. It kept partial and unknown unified application dates and remained unpublished. |
| Hosted CI | Not claimed green until actual execution is inspected. |

The already-reviewed 67-quote version 1 is not silently replaced by the later invalid-date study; that
study remains nonpublic unless explicit evidence-gated recovery and separate review succeed.
Scope remains seven MCP tools, scoped HTTP owner publication, PostgreSQL-only storage and maintenance
safe defaults off/120 checks; no Docker/WSL, external ingress or new account platform.
See [API](<api.md>), [operations](<operations.md>) and [test boundaries](<testing.md>).

## Previous continuous service verification — 2026-12-02

This earlier integration pass superseded the original repository DB-free count below, not its diagram
provenance. The following **historical v1 evidence** came from the authorized HTTP service and
separate PostgreSQL verification databases; it is not a new r2 deployment/browser run:

| Check | Observed result and boundary |
| --- | --- |
| Previous build and DB-free suite | TypeScript build, 97 checks passed; database bodies are separate |
| Maintenance PostgreSQL | 9 guarded cases passed, including UTC budgets/restart leases, ETag rollback, immutable review/version, replacement rollback, explicit region links and same-topic cooldown |
| Native result contract | Staged pure validator was executed during a real non-admin client's bounded research; the result completed with one quotation, partial=true and no automatic publication |
| Real incremental publication | Official notification and archived ZIP/DOCX extracts supported 67/67 exact quotations; real owner UI sent no approval before acknowledgements, then one explicit approval creating managed version 1 |
| Console/browser | Desktop/mobile, Key memory/no-storage, edit/save/pause, disabled-new-theme, logout, source status and public partial/version display verified; bounded checks, not a complete accessibility audit |
| Client separation | Original seven MCP tools discovered; public search/detail worked; non-admin management denied and another owner's private research inaccessible |
| Runtime continuity | After restart, UTC maintenance usage remained 240 checks / 2 research admissions; no budget reset or prompt replay |
| Backup restore | A new PG dump restored successfully into an independent verification DB; 4 migrations, 7 research tasks, 3 publications, 104 watches, 374 sources, 1 review, 1 managed version, 5 geography links and the same daily usage matched |
| System-internal content | Immutable method v2 imported into the original PostgreSQL content surface, keeping administrative and legal-effect gaps; v1 remains unchanged |

The catalogue's three copies are not three unique policy identities: two older entries describe the
same national tax benefit. One later maintenance study retained an invalid window and stayed failed;
it was not silently published or merged into the reviewed result. Source checks, legal validity,
coverage and publication remain separate facts. TLS/CF exposure remains the operator's later work.
Private configurations, keys, business IDs, native sessions, backup archives and browser artifacts
are not distributed in this public source repository. The hosted CI result must still be read after push.

## Earlier repository release evidence

Verified against an independent export of the staged files. No personal environment files, running application, model, production database, Docker or WSL were used. Source-backed diagrams pin commit `7ba6e551f82b2682fd5b1c1fee98d24275487ae8`; documentation/public-data changes do not alter those cited source bytes.

| Check | Observed result |
| --- | --- |
| Locked installation | `npm ci --prefix build` succeeded in the clean export |
| TypeScript | `npm run build --prefix build` succeeded |
| Application checks | 71 passed, 0 failed: 70 unit checks + 1 pure geography fixture check; real DB suite bodies were not executed without explicit test URLs |
| PDF boundaries | 10 passed, 0 failed, 1 native registration test explicitly skipped because the official native dependencies were not installed in the application tree |
| Public distribution | Both import-compatible datasets validated; policy_links empty and mapped research counters zero; IDs, sources, evidence and method-area references checked |
| Documentation links | 26 Markdown files and 382 relative references passed before this final report was added; the final link checker runs again for the commit |
| Publication scan | Actual staged blobs and tracked content checked for credential patterns, deployed private addresses, host-local paths and deployed business identifiers; no findings. This is defense in depth, not a guarantee that every possible secret format is detected. |
| Exact archived bytes | Git attributes preserve evidence and standalone HTML bytes rather than normalizing their original whitespace or invalidating hashes |
| Archify | Both candidates passed showcase validation, delivery and strict source/provenance checks; automated browser gate failed in the Windows toolchain. No browser or visual pass is claimed. |
| draw.io | Editable four-page XML, source semantics and structural checks passed; 28 connector crossing warnings remain, no node overlaps or through-node routes. PNG/SVG are XML-subset previews, not native exports. |
| Roadmap | Bilingual dates/dependency graph/calendar consistency checked; dates are estimates, not commitments; no scheduler created |

GitHub Actions is supplied in the repository; its result must be inspected separately after push. Local success is not presented as a completed hosted-CI run. See [diagram atlas](<diagrams/README.md>), [test boundaries](<testing.md>) and [data provenance](<data-provenance.md>).

本次验证的是公开仓库的干净检出，不是重新认证全部政策来源或当前法定区划完整性。私密客户端配置、密钥、模型中转地址、研究会话、生产业务映射、数据库备份、浏览器资料和旧原型均未纳入仓库。政府归档脚本只作不可信原件保存，不执行。
