# Independent runtime setup

[Getting started](<getting-started.md>) · [API](<api.md>) · [中文入口](<../README.zh-CN.md>)

## Isolation and installation

The [dedicated package declaration](<../build/runtime/harness/package.json>) pins official
**@deepseek-ai/dsh@0.2.2-rc.5**. It is not the application's own dependency tree.
From the application directory, install it separately and print the actual launcher locations:

~~~bash
npm install --prefix runtime/harness
node -p 'process.execPath'
node --input-type=module -e 'import {realpathSync} from "node:fs"; console.log(realpathSync("runtime/harness/node_modules/@deepseek-ai/dsh/lib/bin.js"))'
~~~

Use those resolved absolute paths, not a guessed npm shim. The adapter spawns without a shell;
a Windows `.cmd` is not a reliable executable entry. **Never point this service at a desktop ASAR,
personal DSH home, shared agents directory, cookies, existing sessions, or personal credentials.**
The application uses its own profile. No account/provider settings are copied automatically.

## Local JSON configuration shape

Replace only the `harness` block in a local copy of the [example](<../build/config/example.json>).
The following values are **placeholders**, not a ready-to-run provider, path, or API key:

~~~json
{
  "kind": "jsonrpc-stdio",
  "command": "REPLACE_WITH_ABSOLUTE_NODE_EXECUTABLE",
  "args": [
    "REPLACE_WITH_ABSOLUTE_PROJECT_RUNTIME_DSH_LIB_BIN_JS",
    "--profile",
    "sdk"
  ],
  "cwd": "runtime",
  "profileDir": "runtime/profile",
  "sessionDir": "runtime/profile/sessions",
  "env": {},
  "env_from": ["PROVIDER_CREDENTIAL_ENV"],
  "requestTimeoutMs": 30000,
  "startTimeoutMs": 30000,
  "initialize": {
    "provider": "REPLACE_WITH_CONFIGURED_PROVIDER",
    "model": "REPLACE_WITH_CONFIGURED_MODEL",
    "userQuestions": true,
    "approvalRequests": false
  }
}
~~~

Replace `PROVIDER_CREDENTIAL_ENV` with the **actual variable name expected by your configured
provider**, then set/export it securely in the service environment. It is not a new supported
provider setting. Add other required search/provider variable names only after verifying their
real names in that independent distribution. `env_from` is an explicit allowlist (at most 20 names);
values are not inherited wholesale. Do not store credential values in shared JSON or this repository.
`env` is for non-secret explicit overrides; neither field may redirect `DSH_HOME`/`DSH_AGENTS_HOME`.

## Arguments, profile, and patches

The [loader](<../build/src/config.ts>) accepts exactly one `--profile sdk`, optionally preceded by
one readable CLI script. Only additional `--patch <readable-local-file>` pairs may follow it.
Provider/model are explicit **initialize** options, not extra CLI app arguments.
For an operator-owned patch the argument shape is `CLI, --profile, sdk, --patch, ABSOLUTE_PATCH`.
The loader then appends [policy overlay](<../build/runtime/policy.patch.yml>) **last** automatically.
It disables future goal/schedule wakeups and prevents opening the optional derived SQLite query index.
It does not claim to cancel old activity from another home or change every third-party dependency.

The adapter sets `DSH_HOME` to `profileDir` and `DSH_AGENTS_HOME` beneath it.
`sessionDir` must equal `profileDir/sessions`; it is not a magic native session-path override.
Native sessions persist as JSONL. Process cwd is the runtime directory; initialize cwd is the shared
research root; working-directory/set selects each research subdirectory. This is not a hard sandbox.

## Configure and prove tools, not only startup

Prepare provider/model and web/search configuration using the installed official distribution's
supported profile settings or an operator-owned patch; this guide intentionally invents no plugin
credential schema. SDK is the required profile, not sdk-minimal's restricted coding-only toolset.
The optional [PDF tool](<../build/deploy/runtime-profile/pdf-tool.mjs>) requires actual native tool
registration plus external Poppler utilities; its [patch](<../build/deploy/runtime-profile/pdf.patch.yml>)
alone does not install them. No OCR is provided. See [testing](<testing.md>) before enabling it.

Start the application with exported variables. `/api/service` reports `not_started` until the first
research triggers native initialization; `ready` means the SDK handshake completed, not that every
source/tool works. Verify one authorized research end-to-end, citations and persisted result included.
No single-session hard cancel, hard max-turn limit, or hard cost cap is supported. Unknown submission
outcomes are not automatically retried; see [operations](<operations.md>).

中文简注：独立安装官方包；用 Node 与 CLI 的真实绝对路径、唯一 sdk profile、显式模型路由。
允许清单只传本实例需要的真实环境变量名；不复制个人 home，不拿握手完成冒充检索已验证。
