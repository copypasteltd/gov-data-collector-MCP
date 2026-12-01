# Security / 安全

## Deployment boundary / 部署边界

- The server speaks internal HTTP and binds to loopback by default. Do not expose Bearer credentials over an untrusted network. External authentication, TLS/reverse proxy and rate limits are operator responsibilities, not silently provisioned features.
- There is no username/password admin dashboard, OAuth service or organization RBAC. Owner-scoped API Keys protect research and publication operations.
- Keep PostgreSQL local/private, use a dedicated least-privilege application role, and keep model credentials in protected environment variables. `env_from` is an explicit allowlist; do not copy a personal DSH_HOME.
- Use the project overlay with a dedicated Harness instance. Native single-task hard cancellation and hard cost/turn limits are unavailable. `cancel_pending` and `interrupted` must not be treated as confirmed cancellation.
- Source pages/PDF text and archived scripts are untrusted data. The PDF tool validates public addresses and redirects, bounds bytes/pages/time, runs Poppler without a shell, and performs no OCR.
- Public snapshots contain no deployed research results or publication mappings. Never commit actual API Keys, database URLs, private client configurations, sessions, research workdirs, backups or browser profiles.

默认仅在可信内网使用HTTP。无网页登录式管理后台。私有研究与显式发布使用拥有者Key；原文/网页指令不能扩大用户授权。不要把来源登记、HTTP成功或研究执行结束当成内容或资格审定。

## Reporting / 问题报告

Do not disclose exploitable details, tokens or private research in a public issue. Use the repository owner’s private contact or GitHub private vulnerability reporting if enabled. No private reporting address is invented by this document. Include the affected revision, redacted reproduction, expected/actual behavior and impact.

敏感漏洞请通过仓库所有者的私有渠道反馈；若 GitHub 已启用私密漏洞报告，可使用该入口。不要把真实密钥或私人研究贴进 issue。

## Publication checks / 发布检查

Run `node scripts/release/check_repository.mjs --staged` before committing and review the staged diff. The checker is a defense-in-depth pattern scan, not a proof that no secrets exist. Government archival HTML remains inert and may contain public site anti-forgery fields; such evidence exceptions are narrowly documented.
