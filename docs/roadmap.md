# Gov Data Collector MCP — evidence-led roadmap

[简体中文](<roadmap.zh-CN.md>) · [English Gantt source](<roadmap.mmd>) · [中文甘特图源文件](<roadmap.zh-CN.mmd>) · [Calendar export](<roadmap.ics>)

> **As of 2026-12-02. Planning, not commitments.** A six-calendar-week engineering and research window starts **2026-12-03** and ends at the **2027-01-14 review gate**. It targets a defensible, bounded Guangdong pilot and the next decision—not exhaustive provincial or national policy coverage. No future task is marked done or in progress.
>
> Prepared with **/ai-software-gantt-roadmap**: dated phases, dependencies, point milestones, critical path, acceptance evidence, risks and calendar export. The implemented baseline is one completed observation milestone on 2026-12-02; no historical development durations are invented.

## Current implementation update — 2026-12-02

This supersedes obsolete mechanism-status wording below, **not the historical planning dates**.
Implemented this round: same-process bounded official-source checks; ETag/Last-Modified and hash/revision
tracking; gov.cn/DNS/redirect safety; PostgreSQL UTC daily admission budgets and durable runs/reviews;
shared single native slot; explicit owner privacy/gap/source-change approval; managed public versions/
history; public `#/maintenance` and memory-only owner-Key `#/admin`. Seven MCP tools stay unchanged.
Public search/detail carries freshness, **not legal-validity certification**. See [operations](<operations.md>),
[API](<api.md>) and [test evidence](<testing.md>).

Mechanisms are implemented; full-scope source checks, county/town policy coverage and current legal
completeness are **not implied complete**. The integration owner reports actual bounded desktop/mobile
console checks passed, including Key/no-storage behavior, edit/save/pause, new theme disabled and logout.
The first Nansha incremental result had 67/67 quotations matched to sources and became managed version 1
only after four explicit owner confirmations; it remains partial with legal effect unknown. The later
invalid date/window study remains failed, not a new public finding. Per-task format validation and
owner-confirmed recovery require real completed/wait evidence and never retry the research prompt.
The reported deployment imported 104 maintenance-scope records and selected two auto-research themes;
its UTC 240-check/2-admission usage persisted after restart, with same-theme cooldown. Package defaults
remain disabled/auto=false with 120 checks/day. New non-admin MCP-client end-to-end verification is not
yet claimed. This is internal HTTP, not a verified public-internet/TLS/Cloudflare launch.
Existing Gantt/calendar dates stay historical
estimates; no future gate is arbitrarily marked done or rescheduled. Other diagrams remain pinned to
the earlier source baseline; new maintenance diagrams are not yet synchronized. Manual Mermaid is
an overview, not a complete map.

## 1. Evidence before promises

The baseline below comes from the public documentation, frozen method content and source contracts, read without connecting to a deployment. These are **recorded/reported results, not tests rerun by this roadmap author**. Current local release verification and prior deployment checks are separate evidence levels. The public package omits production research/publication results and deployment-specific artifacts.

| Layer | Recorded baseline at the observation point | Boundary that must remain visible |
| --- | --- | --- |
| Product and runtime | Seven MCP tools; Node/TypeScript; thin native Harness adapter; PostgreSQL as the only authoritative application state; owner-controlled publication | No replacement agent loop, SQLite application fallback or new platform. Native session material is separate from application state. See [root entry](<../README.md>), [implementation entry](<../README.md>) and [runtime contract](<../build/src/domain/types.ts>). |
| Deployed core | Recorded build, real MCP/research/PDF, PostgreSQL integration, restart and restore checks; existing content pages had browser checks | Historical evidence only. The newer coverage interface explicitly lacks completed browser visual acceptance. See the [public testing summary](<testing.md>) and [coverage/method boundaries](<data-coverage.md>); deployment-specific artifacts are not included. |
| Administrative register | 21 cities / 122 county-level units; complete **2024 historical** register of 1,613 township-level units; **2026 observed** register of 1,608, explicitly partial | The 2025 official annual aggregate is 1,609, not a current complete name list. As-of dates differ: do not invent a missing town or backdate a 2026 change. See [register method](<data-provenance.md>) and [dataset report](<../build/data/guangdong/public-release/manifest.json>). |
| Sources | 2,423 registered rows **per integrated dataset**; 110 rows recorded as HTTP-checked; 139 unmatched ownership rows; 2 county + 20 township nodes without a unique source binding | Registration is not reachability, publisher identity, a policy corpus or research coverage. Intermediate discovery inventories have different denominators and must not be added to final totals. See [integrated topology](<data-coverage.md>) and [source method](<data-provenance.md>). |
| Policy research and clean import | The method text records two **historical** Guangzhou-context copies of the **same national benefit**, both partial. Those results are **not distributed**. A fresh public-data import has **0 public policies / policy mappings** and no private business results. | Historical copies are not two unique local policies or seeded sample results. National applicability must not mark descendants as researched. See [coverage boundaries](<data-coverage.md>), [public-release manifest](<../build/data/guangdong/public-release/manifest.json>) and [policy/evidence contract](<../build/src/domain/types.ts>). |
| Regression evidence | Final reported DB-free run has **97 passes**; **9 isolated maintenance PG cases**, including ETag rollback, passed separately. Prior deployment evidence separately records **15 PG cases**, **12 geography checks (11 DB-backed + 1 pure)** and **7 real system-content checks**. | The four guarded DB suites skip without explicit test database variables; skips are **not DB passes**. This roadmap author did not rerun remote DB tests. PDF native registration and new coverage-page visual acceptance have separate resource/evidence requirements. See [testing evidence and limits](<testing.md>). |

The backlog is grounded in the [frozen method and remaining-issue ledger](<../build/data/guangdong/system-content/gd-methods-20261202-v1.json>): **9 principles, 7 workflow steps, 6 workstreams, 5 recorded changes and 35 issues**. Use [public coverage boundaries](<data-coverage.md>), [provenance and source rights](<data-provenance.md>), [operational consistency](<operations.md>) and [geography contracts](<../build/src/domain/geography-types.ts>) together. Legal parentage, service-management parentage, source ownership and policy applicability remain separate; archived source content is untrusted evidence, not instructions.

## 2. Planning contract and resource gates

- **Dates and capacity.** Bars are calendar-day windows, not person-day estimates. No weekends or public holidays are excluded. Year-end availability is an explicit risk. Assume an engineering/source-operations stream and a domain-research/review stream, with a named human approver. Parallel work is conditional on capacity; otherwise replan rather than compress review.
- **Four-to-six-week expectation.** Four weeks is only a possible narrower pilot checkpoint. The displayed six weeks allow two small batches, evidence review, interface checks and buffer; there is no four-week delivery guarantee.
- **Approval before effects.** G1 approves counties, topics, as-of date, request/model budgets, people, allowed official sources, isolated test resources and the later browser window. This plan itself authorizes no collection, research submission, database migration, deployment or publication.
- **Single native execution slot.** Preserve the application constraint. Parallel lanes mean evidence analysis, HTTP/source work and UI work—not concurrent native model research jobs. Do not queue thousands of county/town tasks or create native goal/schedule jobs. The explicitly authorized bounded application worker is implemented; this dated pilot does not expand its scope.
- **Proposed pilot ceiling, subject to G1 and b0.** At most **3 named county-level units × 2 named topics**; batches A and B together at most **12 new source documents and 6 new research submissions**. A/B are disjoint slices of one manifest, not a doubling of the ceiling. These are workload caps, not promised output counts or evidence of universal coverage. Fix an as-of date and retain zero-result and unreachable-source cases. A direct-city-to-township case may replace one county slice only by explicit approval.
- **Budgets are decisions, not invented controls.** Approve HTTP concurrency, per-host rate, retry/body-size limits, observation time and model spend allowance before running. Check usage between submissions and pause new work at the allowance. These operational rules **cannot guarantee termination or a hard bill cap for an already-running native task**.
- **Publication and safety.** Results remain private until the owner explicitly publishes an accepted copy. Exports exclude private targets, identity data and credentials. Isolated test databases need separate authorization; this schedule is not permission to use production. Local Docker/WSL is not required or permitted by this plan.

## 3. Six-week Gantt

Red/critical bars identify the current estimated critical chain, not failed or already-running tasks. Future milestones are conditional review gates. A gate may accept a bounded result **with an explicit unresolved ledger**, or stop/re-scope the next phase; the drawing does not presume approval.

```mermaid
gantt
    title Gov Data Collector MCP - six-week planning estimate
    dateFormat YYYY-MM-DD
    axisFormat %m-%d
    todayMarker off
    %% Calendar days; bars are estimates; milestones are approval gates.
    %% Upstream hard cancellation and fee caps are intentionally undated.
    section Observed baseline
        Implemented baseline observed :done, milestone, m0, 2026-12-02, 0d
    section Approval and capacity
        Approve scope capacity and evidence rules :crit, p0, 2026-12-03, 3d
        G1 Scope approved :milestone, m1, after p0, 0d
    section Register and identity in parallel
        Review 2026 changes and official codes :r1, after m1, 6d
        Resolve source identity and ownership :crit, s1, after m1, 6d
        Reconcile versioned register evidence :r2, after r1, 2d
    section Source readiness
        Run bounded source HTTP checks :crit, s2, after s1, 5d
        Bind policy catalogs and departments :crit, s3, after s2 r2, 4d
        G2 Pilot sources approved :milestone, m2, after s3, 0d
    section County and topic pilot
        Approve county and topic batch manifest :crit, b0, after m2, 2d
        Batch A original policy texts :crit, b1, after b0, 4d
        Pilot sample review and corrections :crit, q1, after b1, 3d
        G3 Pilot go or no go :milestone, m3, after q1, 0d
    section Sample quality and legal status
        Batch B approved sample expansion :crit, b2, after m3, 4d
        Quality and duplicate reconciliation :crit, q2, after b2, 3d
        Validity dates and human review :crit, q3, after q2, 3d
    section Interface and permission boundaries
        Coverage UI and browser acceptance :u1, after m3, 4d
        Permission boundary and admin discovery :u2, after u1, 2d
        G4 Sample and interface accepted :milestone, m4, after q3 u2, 0d
    section Buffer and next decision
        Recheck and remediation buffer :crit, w1, after m4, 3d
        Disposition and next bounded backlog :crit, d1, after w1, 2d
        G5 Review and replan :milestone, m5, after d1, 0d
```

### Evidence gates at a glance

```mermaid
flowchart LR
    A["G1 Scope and resources"] --> B["Register and source identity"]
    B --> C["G2 Approved source subset"]
    C --> D["Batch A original texts"]
    D --> E["G3 Sample review"]
    E --> F["Batch B and quality review"]
    E --> G["UI and permission checks"]
    F --> H["G4 Accepted bounded pilot"]
    G --> H
    H --> I["Buffer and G5 replan"]
```

### Exact windows and dependency IDs

The right-hand bar date is **exclusive**: 2026-12-03 → 2026-12-06 means work planned on December 3–5, then the gate on December 6. Chart milestones have zero duration. The calendar represents each as a one-day all-day review/observation marker, not a one-day engineering task.

| ID | Work item | Start → exclusive end / gate date | Span | Depends on |
| --- | --- | --- | --- | --- |
| `m0` | Implemented baseline observed | 2026-12-02 | milestone | — |
| `p0` | Approve scope capacity and evidence rules | 2026-12-03 → 2026-12-06 | 3d | — |
| `m1` | G1 Scope approved | 2026-12-06 | milestone | p0 |
| `r1` | Review 2026 changes and official codes | 2026-12-06 → 2026-12-12 | 6d | m1 |
| `s1` | Resolve source identity and ownership | 2026-12-06 → 2026-12-12 | 6d | m1 |
| `r2` | Reconcile versioned register evidence | 2026-12-12 → 2026-12-14 | 2d | r1 |
| `s2` | Run bounded source HTTP checks | 2026-12-12 → 2026-12-17 | 5d | s1 |
| `s3` | Bind policy catalogs and departments | 2026-12-17 → 2026-12-21 | 4d | s2 + r2 |
| `m2` | G2 Pilot sources approved | 2026-12-21 | milestone | s3 |
| `b0` | Approve county and topic batch manifest | 2026-12-21 → 2026-12-23 | 2d | m2 |
| `b1` | Batch A original policy texts | 2026-12-23 → 2026-12-27 | 4d | b0 |
| `q1` | Pilot sample review and corrections | 2026-12-27 → 2026-12-30 | 3d | b1 |
| `m3` | G3 Pilot go or no go | 2026-12-30 | milestone | q1 |
| `b2` | Batch B approved sample expansion | 2026-12-30 → 2027-01-03 | 4d | m3 |
| `q2` | Quality and duplicate reconciliation | 2027-01-03 → 2027-01-06 | 3d | b2 |
| `q3` | Validity dates and human review | 2027-01-06 → 2027-01-09 | 3d | q2 |
| `u1` | Coverage UI and browser acceptance | 2026-12-30 → 2027-01-03 | 4d | m3 |
| `u2` | Permission boundary and admin discovery | 2027-01-03 → 2027-01-05 | 2d | u1 |
| `m4` | G4 Sample and interface accepted | 2027-01-09 | milestone | q3 + u2 |
| `w1` | Recheck and remediation buffer | 2027-01-09 → 2027-01-12 | 3d | m4 |
| `d1` | Disposition and next bounded backlog | 2027-01-12 → 2027-01-14 | 2d | w1 |
| `m5` | G5 Review and replan | 2027-01-14 | milestone | d1 |

## 4. Phase deliverables and acceptance evidence

| Phase / gate | Work and proposed evidence | Acceptance / stop rule | Accountable roles |
| --- | --- | --- | --- |
| **P0 / G1 — 2026-12-06** | Signed scope matrix, A/B ceilings, target dates, publication policy, reviewers, access/request/model budgets and test/browser resources. Freeze a baseline manifest linked to the evidence above. | Explicit human approval required. Missing approval, budget or legal/source access pauses downstream work and shifts dates. | Owner + engineering/source lead + domain reviewer |
| **P1 — r1, s1, r2** | In parallel: review 2026 formal-change candidates, starting with the recorded Wenlang candidate, dated original notices and official-code inventories; resolve 139 ownership exceptions and 22 unbound nodes with independent identity evidence. Disposition every existing exception as verified, rejected with evidence, or unresolved. Preserve rare-character names and legal/management-parent distinctions. | Change evidence needs original bytes/hash, publisher, exact quote/locator, distinct publication/as-of/effective dates and human sign-off. Candidates do not delete nodes. Unavailable official codes remain null, never internal hashes or service codes. Preserve versions and residuals; G2 need not claim all exceptions solved. | Domain reviewer for register; engineering/source lead for identity |
| **P2 / G2 — 2026-12-21** | Bounded HTTP checks on the approved source subset. Archive check time, status, final URL, title, TLS verification outcome and content hash. Bind pilot catalogs/departments to evidenced publisher and scope; distinguish parent-shared directories and external official references. | 100% of **approved pilot sources**, not all 2,423 rows, have a check/disposition and identity evidence. Unreachable sources remain gaps, not ready primary sources. Approve a usable original-text route per selected slice, or shrink/stop it. No TLS bypass to manufacture success. | Engineering/source lead + domain reviewer; owner approves subset |
| **P3 / G3 — 2026-12-30** | b0 fixes county/topic/as-of/source manifest. Batch A retrieves originals and allowed attachments through the existing contract. Preserve conditions, exceptions, windows, citations, retrieval dates, applicability and package/item gaps. Manually review every proposed public pilot item. | Accepted items need traceable official originals or explicit retrieval gaps, exact quote/document linkage and bounded conclusions. Correct, exclude or mark unsupported assertions unknown before expansion. Partial is allowed; a search snippet or HTTP 200 is not policy-content evidence. G3 explicitly approves, narrows or cancels batch B. | Domain researcher + independent human reviewer + owner |
| **P4 — b2, q2, q3** | Batch B uses only the approved remainder of the same ceiling. Produce sample-quality/defect and duplicate ledgers. Reconcile identical national policies across research copies without deleting distinct versions/evidence. Review amendments, repeal/supersession, issuing authority, windows and local applicability as of the approved date. | Review all proposed public items; account for every document attempt/submission, including failure and zero results. Report raw copies, distinct reviewed policy/version candidates and uncertain matches separately. Missing effective/repeal evidence stays unknown/partial; no AI legal certification or case-eligibility approval. | Domain reviewer; qualified policy/legal reviewer where needed |
| **P5 / G4 — 2027-01-09** | After G3, parallel u1 checks the **new coverage page**, true empty/error states, tree drill-down, direct-city-to-township cases, pagination, mobile width, complete evidence copy and no national-to-local coverage propagation. u2 verifies current owner/public boundaries and records bounded future admin/role requirements. Record approved-browser screenshots/checklist and isolated API/permission regressions; run affected builds/tests only with authorization. | G4 joins sample and interface/permission evidence. Historical core-page screenshots do not pass the new coverage page. Missing browser/access stays **not verified**. Negative cases include anonymous private access and cross-owner denial; no private targets in public outputs. Admin **discovery is not an implemented RBAC console**. | Engineering/source lead + owner + domain reviewer |
| **P6 / G5 — 2027-01-14** | Three calendar days of remediation/recheck buffer, then two days for measured metrics, unresolved source/validity/UI issues, resource use and next bounded backlog. Link evidence manifest, review decisions and any authorized isolated restore/regression results. | Close only accepted scope. Report each gate as accepted / partial / blocked, with residuals and next decision. No automatic release, publication, national rollout or complete-Guangdong-policy claim. Carry unfinished work forward with revised dates. | Owner signs disposition; both streams provide evidence |

## 5. Critical path, float and stop conditions

**Estimated critical path:** p0 → m1 → s1 → s2 → s3 → m2 → b0 → b1 → q1 → m3 → b2 → q2 → q3 → m4 → w1 → d1 → m5.

- Register reconciliation r1 → r2 has about **3 calendar days of float** before source binding. Identity/source access set the early pace under these assumptions; do not skip register review to preserve dates.
- The interface/permission lane u1 → u2 has about **4 calendar days of float** relative to q3. It is not optional: G4 waits for both lanes.
- w1 is **3 days of explicit buffer**, not hidden feature capacity. Longer outages, unresolved identity, a new schema requirement or unavailable reviewers move the gate or reduce scope. Dates do not override stop rules.

| Risk / dependency | Response and acceptance evidence |
| --- | --- |
| 2026 changes are not exhaustive; 2024/2025/2026 denominators differ | Versioned ledger and residuals; formal original notices only; no forced totals or blanket current-complete badge. |
| TLS mismatch, 412/521/502, blocked/shared-directory sources | Bounded retries, failure evidence and human-approved alternate official routes; no bypass, unlimited crawl or inference of no policy. |
| Year-end availability or two-stream capacity fails | Confirm staffing at G1 and each gate; serialize/shrink and replan. Holidays are not guaranteed staff capacity. |
| Single native slot; partial/interrupted/cancel-pending output | Preserve durable state/evidence; no blind resubmission or fake cancelled/completed states. Recovery needs human operational review. |
| Duplicate copies, legal status or applicability ambiguity | Separate copy/version/entity counts; review original amendments/dates; unknown effect stays partial. Do not inherit research coverage down the tree. |
| Browser or isolated test resources unavailable | Keep not verified; arrange access first. API success is not visual, accessibility or authorization acceptance. |

## 6. Undated, dependency-bound backlog

These items are **not on the dated critical path and not in the calendar**.

| Item | Why no delivery date is promised | Entry / acceptance gate |
| --- | --- | --- |
| Native per-task **hard cancellation**, hard turn/token limit and **hard fee cap** | The recorded upstream protocol does not provide these guarantees. Application timers and cancel requests cannot create them. | Wait for upstream capability plus explicit budget/upgrade approval. Prove task-specific confirmed stopping and billing semantics in isolated contract tests before changing guarantees. Until then preserve cancel_pending/interrupted and soft operational stop rules. See [integration limits](<operations.md>) and [runtime limits](<../README.md>). |
| Full organization/RBAC or broad operations platform beyond the owner-key maintenance/review console | A small owner-key theme/review console is now implemented; full organization/roles remain out of scope. Original u2 is historical discovery/negative-test planning. | Human product/security review, threat model, migration/access plan and a separate implementation estimate; no silent scope expansion. |
| All Guangdong counties/towns, other provinces, Hong Kong, all topics/years, OCR, full-scope/real-time monitoring or external ingress | Sample throughput/source access is not a census; Hong Kong is separate, scanned attachments/OCR require separate validation. | Independently approve scope, resources, lawful access and quality evidence. No nationwide-exhaustiveness or real-time guarantee. Authorized bounded application maintenance is implemented, not native goal/schedule jobs. |

## 7. Artifacts, calendar semantics and verification limits

- [English chart source](<roadmap.mmd>) and [Chinese chart source](<roadmap.zh-CN.mmd>) have identical IDs, durations, dependencies and resolved dates. GitHub can render the fenced Mermaid Gantt and gate diagram above; source files remain editable chart-as-code.
- [Calendar export](<roadmap.ics>) has **22 all-day events: 16 work windows + 6 milestones**. Future events are tentative; only the observed baseline marker is confirmed. Work-window DTEND is exclusive; each zero-duration chart milestone becomes a one-day calendar marker. No attendees, alarms, recurrence or actual calendar imports.
- Dates are date-only planning values anchored to the supplied observation date and start date, not UTC instants. The export is a local file, **not a scheduler**.
- This drafting pass only reads the repository and performs offline structural/date/link/calendar checks. It does not modify source/build code, install dependencies, deploy, access databases/credentials, write Git, call a browser, submit live research or create scheduled tasks.
- No Mermaid CLI was on PATH. No browser dependency was installed and no visual render is claimed. Offline checks cover syntax shape, graph/dates, bilingual parity, links, calendar framing/folding and no private-host/credential values. Real visual review remains a later approved step.

**Next decision:** approve or amend G1's bounded scope and resource assumptions before implementation or collection effects.
