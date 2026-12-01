# Contributing / 贡献指南

1. Read the [English README](<README.md>) or [中文 README](<README.zh-CN.md>) and [security boundary](<SECURITY.md>).
2. Install Node >=24.15, run `npm ci` and `npm run build` inside `build/`. No local Docker or WSL is required or used by this project’s documented workflow.
3. Run `npm test`; database suites require explicit dedicated test database URLs and otherwise skip. Never aim tests at an application/production database. See [testing](<docs/testing.md>).
4. Preserve API idempotency, owner scoping, partial/gaps, source precision, immutable migrations and runtime-lock behavior. Append migrations; do not rewrite checksums of applied versions.
5. Distinguish official annual snapshots, observed administrative changes, service-directory candidates and policy research. Do not “fix” counts by inventing units, dates, administrative codes or sources.
6. Supply source-backed tests/docs and update diagram evidence after changing the depicted code. Estimates in the roadmap are not delivery commitments.
7. Run the release checker and link checker; inspect staged files. Do not force-push or introduce private hostnames, model relays, credentials, browser state or deployed business identifiers.

贡献须先阅读安全边界；不要新增自建Agent循环、SQLite应用存储或合成政策兜底。真实来源/待核/未完成状态必须保留。导入、研究、公开是不同权限和状态，不应合并为自动全量发布。

Original project code currently has no selected project-wide open-source license. Discuss contribution/reuse terms with the owner; see [notices](<NOTICE.md>).
