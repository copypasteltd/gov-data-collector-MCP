# Application development layout

[English overview](<../README.md>) · [完整中文说明](<../README.zh-CN.md>)

This directory is the Node.js/TypeScript application, not generated release output.
Start with [getting started](<../docs/getting-started.md>) and [runtime setup](<../docs/runtime-setup.md>).
The source-defined default is internal HTTP at **127.0.0.1:8790**, MCP at **/mcp**.
No local configuration, credentials, native runtime installation, or production results are supplied.

The build command also creates the curated public Skill resources and a deterministic ZIP under
`web/skills/`, from the repository skill source. These generated artifacts stay untracked. A deployment
that copies only this application directory must supply the complete skill source with
`node scripts/build-public-skill.mjs --source /PATH/TO/policy-research-mcp` after compiling.
The published routes expose only the fixed file list, not the surrounding filesystem.

## Source entry points

| File | Responsibility |
| --- | --- |
| [Application entry](<src/main.ts>) | Config → migrations → runtime advisory lock → recovery → HTTP; drain on shutdown |
| [Configuration](<src/config.ts>) | Strict fields, explicit environment names, dedicated profile, final policy overlay |
| [Authentication](<src/auth.ts>) | Service bearer key digest → user ownership; no username/password login |
| [MCP](<src/mcp.ts>) | Seven tools; stateless Streamable HTTP transport per request |
| [HTTP](<src/http.ts>) | Website, public/registry reads, private owner reads, explicit publish/withdraw |
| [Research service](<src/domain/research-service.ts>) | One execution slot, durable acceptance, questions, uncertainty, results |
| [Policy service](<src/domain/policy-service.ts>) | Existing-content searches and public/private result views |
| [Validation](<src/domain/validation.ts>) | Bounds, source-date precision, structured-result validation |
| [Repository](<src/storage/repository.ts>) / [schema](<src/storage/schema.ts>) | PostgreSQL transactions, migrations, idempotency, snapshots, lock ownership |
| [Geography](<src/storage/geography.ts>) / [schema](<src/storage/geography-schema.ts>) | Versioned snapshots, hierarchy, source coverage, contextual leads |
| [System content](<src/storage/geography-content.ts>) | Immutable hashed method versions with one active version per dataset |
| [Harness adapter](<src/harness/adapter.ts>) | Thin native stdio JSON-RPC client, no custom model/tool reasoning loop |
| [Project overlay](<runtime/policy.patch.yml>) | Disable future goal/schedule wakeups and opening the optional SQLite query index |
| [Website](<web/index.html>) / [client](<web/app.js>) / [styles](<web/styles.css>) | Content dashboard; honest empty states, not a research admin login |
| [Application package](<package.json>) / [npm lock](<package-lock.json>) | Node ≥24.15.0; reproducible application npm install |
| [Config example](<config/example.json>) / [environment example](<.env.example>) | Local shape and variable names, not working secrets or dotenv loading |
| [Independent runtime dependency](<runtime/harness/package.json>) | Official @deepseek-ai/dsh@0.2.2-rc.5, installed separately |

## Common commands

~~~bash
npm ci
npm run build
npm test
# Supply local JSON config and exported PostgreSQL/key environment first:
npm start
~~~

PostgreSQL ≥14 is required to run the service, but DB-free tests do not need a database.
The empty Harness command in the example permits website/registry operation, not research.
Build output, dependencies, local profile, research materials, and local config are not source deliverables.

Use only the [new API guide](<../docs/api.md>), [coverage guide](<../docs/data-coverage.md>),
[operations](<../docs/operations.md>), and [testing](<../docs/testing.md>) as the public operational entry points.
[Diagrams](<../docs/diagrams/README.md>) and [roadmap](<../docs/roadmap.md>) are repository-level artifacts.

中文简注：此目录是真实应用源码入口。旧内部部署文档不属于公开发行说明；默认配置不代表模型已接通。
