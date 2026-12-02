# Interactive architecture diagrams / 交互式架构图

- [System architecture / 系统架构](<policy-mcp.html>) — 10 semantic roles, 13 relationships.
- [Research lifecycle / 研究生命周期](<policy-research.html>) — 9 persisted states, 32 transitions.
- [Verification summary / 验证摘要](<verification.json>)
- Frozen authoring inputs: [Architecture candidate](<policy-mcp.candidate.json>), [Lifecycle candidate](<policy-research.candidate.json>).

## Open offline / 离线打开

Download either HTML file and open it in a modern browser. Each is standalone with embedded viewer, styles and fonts; no application server is needed. GitHub displays the source, not the interactive page: use **Download raw file**, then open locally. Source citations intentionally use `local-only`; use the links below in a repository checkout.

下载 HTML 后在现代浏览器中打开；页面自带 Viewer、样式和字体，无须启动应用。GitHub 不直接执行仓库 HTML，需先下载。图中来源使用 `local-only`，并固定到下述源码提交。

## Verification boundary / 验证边界

Both diagrams passed showcase validation (9/9, zero errors and warnings), atomic delivery, committed-source verification and strict provenance checks. **The automated browser gate failed** with `viewer/browser-check-runtime`: Windows Edge DevTools pipe closed before any response (zero received bytes). The cause was not established. A supported local Edge selection was attempted; no sandbox/de-elevation bypass or package update was used. `finalize` therefore returned non-zero. Browser containment, themes, runtime controls and projected text were **not measured**. No screenshots were requested, captured or visually reviewed.

两图均通过 showcase 静态验证（9/9、零错误、零警告）、交付、已提交源码核验及严格 provenance 检查。但自动浏览器门未通过：Windows Edge 的 DevTools 管道在任何响应前关闭，根因未确认。因此 finalize 整体非成功；不得据此声称浏览器、视觉或运行交互已验收。无截图、无人眼视觉审查。

Public HTML and candidate files are byte-identical copies of the frozen artifacts and inputs under the ignored local artifact folders. Candidate `meta.output` intentionally names the original relative staging HTML, **not this derived public copy**. Original receipts stay local because they contain machine paths. This public summary records the corresponding hashes without pretending to be a new Archify delivery receipt.

公开 HTML 与候选文件是本地冻结产物的逐字节副本。候选的 `meta.output` 保留原暂存相对路径，不改造回执来源；公开副本不是另一次 Archify provenance 交付。带本机路径的原始回执未纳入公开文档。

## Read the diagrams / 关键解读

- Owner API Key maps to `user_id`; MCP uses stateless-per-request Streamable HTTP. Native model/web/file execution belongs to Harness, not a custom business agent loop.
- ResearchService serializes task operations and occupies one unsettled execution slot. PostgreSQL is authoritative; native JSONL is runtime-owned persistence **contract evidence** from the committed profile, not inspected native writer implementation. Material files are not database fallback.
- Public reads are catalog + geography/source/method projections of registered data and real publication snapshots. Authentication remains configuration-dependent; owner publishing requires Key + `confirm_public=true` + an existing structured result. Publishing does not require completed and never happens automatically.
- Cancellation before dispatch is confirmed. After dispatch it is intent, not hard stop. Reply keeps cancel intent; restart with missing mapping has its explicitly shown uncertainty exception. completed means execution ended, not policy approval or human adjudication.

- 用户 Key 决定任务归属；模型、网页与文件工具由原生 Harness 执行。
- 业务调度只占一个未结任务执行槽；PG 是权威业务状态，JSONL 是原生会话契约，材料不替代状态库。
- 公共页只读公开快照及地区/来源/方法视图；发布必须归属 Key 与明确确认，且有结构化结果；完成不会自动公开。
- 未提交可确认取消；提交后不能保证强停；答复保留取消意图；重启不自动重发目标。完成不等于政策审定。

## Pinned source evidence / 固定源码证据

Repository identity: `git@github.com:copypasteltd/gov-data-collector-MCP.git` · revision `7ba6e551f82b2682fd5b1c1fee98d24275487ae8` · `link_mode: local-only`. Ranges were read in this task; committed source bytes were verified by Archify. Other concurrent documentation/build metadata edits are not source evidence.

| Responsibility / 职责 | Source / 来源 |
|---|---|
| API Key principal + gate | [auth.ts:6–32](<../../../build/src/auth.ts#L6-L32>) |
| MCP tool ownership, scope + no implied approval | [mcp.ts:22–52](<../../../build/src/mcp.ts#L22-L52>) |
| Public GET + explicit publish consent | [http.ts:107–141](<../../../build/src/http.ts#L107-L141>) |
| Single-slot launch + uncertain submit | [research-service.ts:140–187](<../../../build/src/domain/research-service.ts#L140-L187>) |
| Actual observed state writes + cancel retention | [research-service.ts:190–241](<../../../build/src/domain/research-service.ts#L190-L241>) |
| Final result + material persistence | [research-service.ts:260–313](<../../../build/src/domain/research-service.ts#L260-L313>) |
| Queued insert + expected-status SQL | [repository.ts:338–435](<../../../build/src/storage/repository.ts#L338-L435>) |
| Reply SQL preserves cancellation | [repository.ts:519–542](<../../../build/src/storage/repository.ts#L519-L542>) |
| Owner publication SQL | [repository.ts:547–578](<../../../build/src/storage/repository.ts#L547-L578>) |
| Native process + model initialize | [adapter.ts:543–621](<../../../build/src/harness/adapter.ts#L543-L621>) |
| Per-session cancel unsupported | [adapter.ts:476–484](<../../../build/src/harness/adapter.ts#L476-L484>) |
| Native barrier + resume without prompt | [adapter.ts:791–875](<../../../build/src/harness/adapter.ts#L791-L875>) |
| Geography/source/method calls | [geography.ts:350–405](<../../../build/src/storage/geography.ts#L350-L405>) |
| Registered method reads | [geography-content.ts:43–62](<../../../build/src/storage/geography-content.ts#L43-L62>) |
| Native JSONL contract | [policy.patch.yml:13–17](<../../../build/runtime/policy.patch.yml#L13-L17>) |
| Official-source discovery + research limits | [prompt.ts:4–16](<../../../build/src/domain/prompt.ts#L4-L16>) |
