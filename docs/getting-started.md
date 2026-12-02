# Getting started

[English README](<../README.md>) · [中文 README](<../README.zh-CN.md>)

## 1. Prepare prerequisites

Use native **Node.js ≥24.15.0**, npm, and **PostgreSQL ≥14**; no Docker/WSL is needed.
Provision a dedicated database and role using your PostgreSQL administration workflow.
The application performs its own schema migrations; the role needs migration/read/write privileges.
Do not point a new installation or tests at a production database without a separate approved plan.

## 2. Build the application

The following commands use Bash syntax; use equivalent process-environment assignment in another shell.

~~~bash
git clone https://github.com/copypasteltd/gov-data-collector-MCP.git
cd gov-data-collector-MCP/build
npm ci
npm run build
cp config/example.json config/local.json
~~~

Review the [configuration example](<../build/config/example.json>) before editing the local JSON.
Paths are resolved relative to the application root, not an arbitrary launch directory.
`POLICY_CONFIG` optionally selects another config file; the default is `config/local.json`.
Unknown configuration fields are rejected rather than silently ignored.

## 3. Set process environment, not a copied dotenv file

~~~bash
read -rsp 'PostgreSQL URL: ' POLICY_DATABASE_URL; echo
export POLICY_DATABASE_URL
read -rsp 'Private service bearer key: ' POLICY_OWNER_API_KEY; echo
export POLICY_OWNER_API_KEY
npm start
~~~

The URL must name the dedicated PostgreSQL database. The service key is your own 20–1000-character,
non-whitespace value; do not use a documentation placeholder or put it in version control.
The [environment example](<../build/.env.example>) is comments only. **Nothing auto-loads dotenv**.
Copying it does not set process environment. Configure a service manager to supply values securely
when operating beyond a foreground development session.

## 4. Verify each layer separately

~~~bash
curl --fail http://127.0.0.1:8790/api/health
curl --fail http://127.0.0.1:8790/api/service
curl --fail http://127.0.0.1:8790/api/catalog
curl --fail http://127.0.0.1:8790/api/areas/summary
~~~

These are expected URLs with default config, not a promise they are already reachable.
The website is served at the same loopback origin. An empty catalogue is valid, not a loading error.
Runtime states distinguish `unconfigured`, `not_started`, `ready`, `unavailable`, and `closed`.
An HTTP health response does not prove model/search/PDF functionality.

## 5. Choose what to enable

- **Public/registry only:** keep the default empty Harness command; imported directories can be browsed.
- **Research:** follow [runtime setup](<runtime-setup.md>) for the separate official distribution,
  project-owned profile, explicit provider/model, and allowed credential environment names.
- **Guangdong registry/methods:** stop the service and follow [coverage imports](<data-coverage.md>).
  Clean import produces no public policies and does not start research.
- **MCP client:** connect with Streamable HTTP at `http://127.0.0.1:8790/mcp` and a bearer key.
  Create once with a unique idempotency key, then get/list/reply/cancel as documented in [API](<api.md>).

## 6. Before relying on output

Review original sources, dates, conditions, exceptions, `partial`, and coverage gaps.
Research is private until explicit owner publication; execution completion is not legal/policy approval.
Keep internal HTTP on a trusted network. External ingress/TLS is not provisioned here.
Run [tests](<testing.md>) and review [operational limits](<operations.md>); hard cancellation, hard
max-turn enforcement, and hard cost caps are not supported by the current native protocol.

中文简注：先建独立 PG 库并导出环境变量，再运行应用；复制环境示例不会加载变量。
默认空 command 只支持官网/目录层，真实研究须另装独立官方内核并逐项验证，不保证一键接通。
