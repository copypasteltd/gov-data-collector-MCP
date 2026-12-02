# Dedicated Harness runtime / 独立运行时

The application reuses an independently installed official DeepSeek Harness SDK runtime; it does not bundle another agent loop. See [runtime setup](<../../docs/runtime-setup.md>) and the [application README](<../README.md>).

本应用复用独立安装的官方DeepSeek Harness，不复制桌面ASAR、个人配置、会话、cookie或凭据；详见[运行时配置](<../../docs/runtime-setup.md>)。

- [Package declaration](<harness/package.json>) pins the verified distribution version. Install it separately; a clone contains no runtime binary or credential.
- [Project overlay](<policy.patch.yml>) disables future goal/schedule wakeups and prevents the optional derived SQLite query provider from opening. Application authority remains PostgreSQL; native session history remains JSONL. This does not claim that every third-party dependency is SQLite-free.
- Configure an absolute Node executable, the installed `lib/bin.js` entry, `--profile sdk`, explicitly authorized provider/model, a dedicated `profileDir`, and any allowed model environment name via `env_from`. The adapter appends the project policy overlay after explicit patches.
- Runtime configuration, an SDK handshake, actual model/tool availability and verified research are separate facts. `command` is empty in the example and no synthetic result is substituted.
- The adapter uses `spawn` without a shell. On Windows, prefer Node plus a readable CLI script, not an assumed `.cmd` launcher.
- There is no native per-task hard cancel or hard turn/cost cap. Preserve `cancel_pending` and uncertain resume states; never restart a prompt merely to poll or repair an unclear submission.
- Research workdirs share a native workspace root; this is not an OS isolation sandbox. Operators must bound permissions and external effects.
