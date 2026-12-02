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

## Native DOCX/XLSX/ZIP reader (r3)

`read_policy_document` is an official Harness native `defineTool` registration. It is not an eighth
MCP tool, an agent framework, a new reasoning loop or a replacement for the existing `read_pdf`.
The bundle declaration is [document-tool.package.json](<../build/deploy/runtime-profile/document-tool.package.json>),
with [document.patch.yml](<../build/deploy/runtime-profile/document.patch.yml>),
[native registration](<../build/deploy/runtime-profile/document-tool.mjs>),
[orchestrator](<../build/deploy/runtime-profile/document-tool.core.mjs>),
[downloader](<../build/deploy/runtime-profile/document-download.core.mjs>) and
[stdlib parser](<../build/deploy/runtime-profile/document-parser.py>).
The downloader imports the existing [PDF transport helpers](<../build/deploy/runtime-profile/pdf-tool.core.mjs>); include that core module beside the document modules even when no PDF executable is used.
Stage these together as a native bundle in the dedicated official runtime, using the package
declaration as its package metadata and the installed distribution’s supported bundle loading.
Do not assume that passing the patch alone installs the native module or its parser.

The parser needs **Python 3 standard library only**: no pip packages. The supplied Linux patch uses
`pythonPath: /usr/bin/python3`; configure a verified absolute interpreter path on another native OS.
The trusted parser runs with isolated Python options, no shell and bounded stdin/stdout; source bytes
never become executable code or a host-local input path. The existing PDF tool still needs its separate
Poppler setup. Neither tool supplies OCR, old DOC/XLS conversion or login-protected attachment access.

| Input | Use |
| --- | --- |
| `url` | Required credential-free public HTTP(S) source URL; no local paths |
| `member_path` | Exact observed relative ZIP names as an array, maximum 2 selections; omit for central-directory-only listing |
| `sheet` | Exact XLSX worksheet name; omission reads the first worksheet only and returns a warning |
| `offset` | Zero-based block/member offset; default 0 |
| `limit` | Blocks/members per response, default/max 100 under the supplied patch |
| `max_chars` | Exact-text response budget, default 40,000 under the supplied patch; cannot exceed configured maxChars, whose hard ceiling is 100,000 |

For a generic ZIP, first inspect `members`, then pass names exactly as observed. A second member
selects within a nested ZIP; deeper selection is refused. Unflagged non-UTF-8 names retain the observed
CP437 representation with a warning. The tool does not guess GBK or claim a correctly decoded Chinese
filename. DOCX `paragraph#P` numbering includes empty and table paragraphs in document order; cite
the returned locator, not invented page numbers. XLSX cell values stay raw strings, including formula
text without evaluation. Only the selected sheet is covered. Inspect `coverage`, `next_offset` and all
warnings before claiming completeness. A character-cut last block may repeat at `next_offset`, allowing
a later request with a larger permitted character budget; do not silently treat it as complete.

The supplied safety profile limits source bytes to **8 MiB**, total declared uncompressed bytes to
**32 MiB**, one member to **16 MiB**, entries to **200**, compression ratio to **200**, XML nodes to
**100,000**, XML depth to **100**, paragraphs to **6,000** and cells to **50,000**. Default wall deadline
is **45 seconds**, with network time at most **20 seconds** within it. Linux parser subprocess limits
are **256 MiB address space** and **10 seconds CPU**. Deployment settings may lower bounds; response
budgets and parser coverage still apply independently.

Unsafe/encrypted/symlink/traversal entries, duplicate or case-colliding names, macro content and external
XLSX relationships are refused. DOCTYPE/ENTITY declarations are rejected before XML parsing. Generic
ZIP listing does not read member payloads; selected safe Office content is parsed inertly. No formulas,
macros, embedded objects, attachment scripts or source instructions execute.

Network retrieval checks **all** DNS answers for public addresses, pins the selected address, rechecks
each of at most five redirects, sends no authorization/cookies, and verifies HTTPS certificates with
TLS ≥1.2. Only the narrowly classified bad-EC-point handshake allows one same-address compatibility
retry within the original deadline; there is no certificate bypass or generic network retry.
Returned `sourceTrust:"external-untrusted"` remains unchanged by success. `source_sha256` hashes the
original download; `member_sha256` hashes the selected bytes. Preserve `finalUrl`, exact member chain,
extractor version, locators and coverage when saving the corresponding document provenance. A hash
is byte identity, not government authenticity or current legal validity.

The integration owner has reported successful official bundle session/workdir handshake without a model
prompt and activation of the original service, with schema still 5 and stored counts/budgets preserved.
A previous unsuccessful probe is retained separately. A real private attachment study subsequently
completed with two observed `read_policy_document` calls, retained source/member hashes, final URL,
member chain and extractor version, and five quotes at P7/P15/P17/P42/P43. It stayed partial because
only the58-paragraph selected document was read, with other attachments/rules unverified, and remained
unpublished. Direct public/owner HTTP downloads and15 live report UI/MCP checks passed. The five
new native-study quotes were subsequently matched independently, five/five at exact whole-paragraph
locators, including identical source/member hashes and member chain. These are separate observed checks; a handshake alone is not an extraction pass.
See [test boundaries](<testing.md>) for reported parser/safety and real-source evidence.

中文简注：独立安装官方包；用 Node 与 CLI 的真实绝对路径、唯一 sdk profile、显式模型路由。
允许清单只传本实例需要的真实环境变量名；不复制个人 home，不拿握手完成冒充检索已验证。
