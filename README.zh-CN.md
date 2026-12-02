# Gov Data Collector MCP｜政府政策研究与覆盖登记

**保留原文证据、区分覆盖层次、研究默认私有、公开必须显式确认。**

[English (default)](<README.md>) · 简体中文

这是 Node.js/TypeScript 服务，提供七个 MCP 工具及内部 HTTP 内容网站。
实际模型与工具执行委托给**另行安装的官方独立 DeepSeek Harness**，不自建 Agent 推理循环。
本仓库不是全国政策数据库，也不把政府网站名录当作已完成的政策研究。

> 干净安装的公开政策数为 **0**。行政名录、来源观察、研究方法与已核政策结论分层保存。
> 安装依赖、编译成功或单元测试通过，不等于当前机器已经接通模型、搜索和真实研究。

## 同站 Skill 与 HTTPS 反代

当前部署应用端口为 **38970**，网页、`/mcp`与Skill共用它；**38971是PostgreSQL，不是反代目标**。
源码默认8790不代表当前部署。域名根路径整站反代、公开基址和Nginx示例见
[HTTPS反代与Chat使用说明](<docs/reverse-proxy.md>)。

部署此版本后，可直接让Chat读取本站`/skill.md`；它会307跳转到
`/skills/policy-research-mcp/SKILL.md`，相对参考文档、示例和脚本也由本站提供。
完整包为`/skills/policy-research-mcp.zip`。Skill公开GET/HEAD不需要Key，私有研究仍保持原认证。
读取Skill是取得用法，客户端仍须配置MCP连接和服务Key，不会自动获得工具或额度。

## 直接使用完整 MCP Skill

[policy-research-mcp 完整技能](<skills/policy-research-mcp/SKILL.md>)包含接入、真实七工具契约、
有效研究方法、七个高价值使用方向、可复制任务与 Python 标准库客户端。先读
[接入与首次查询](<skills/policy-research-mcp/references/quickstart.md>)，再按
[场景模板](<skills/policy-research-mcp/references/use-cases.md>)提出问题。

将完整技能目录放入客户端支持的 Skill 目录，配置运营者提供的 Streamable HTTP 地址和服务 Key，然后说：

~~~text
使用 $policy-research-mcp，先查询已有的人才补贴。
逐项列出适用条件、互斥事项、原文证据和未读附件，不启动新研究。
~~~

也可在技能目录用 Python 3.10+ 直接调用：

~~~text
python scripts/policy_mcp.py check
python scripts/policy_mcp.py call policy_search --args-file examples/public-search.json --print-data
~~~

地址取 POLICY_MCP_URL，Key由凭据管理注入 POLICY_MCP_API_KEY；包内不含真实凭据或部署地址。
需要新研究时按模板写明地区、截至时点和唯一幂等键；后续通过 get/list 取回，不能重复 start 查进度。
官方格式校验、18组实时Schema示例、9项客户端测试及13项真实只读检查已通过，无新增模型或写工具调用。

## R13 — 公开版本目录与精确保存快照阅读

已实现并部署只读的受管公开版本目录与保存视图。从当前详情的运营声明区进入
`#/versions/:id`，再按实际保存的政策引用进入 `#/versions/:id/:policyId`。
目录每页 **10** 条，服务端按版本倒序 keyset 分页，不先取 250 份全文再由前端切页。
引用数统计 policy/package 两层保存记录，**两层记录可能重复，不是 unique 引文数**。

- `GET /api/publications/:anchorId/versions`：`limit=1..20`，默认 **10**；可选
  `before_version=1..2147483647`。返回 metadata、政策引用、total 和下一游标；
  `anchor_public_id` 保留请求值，与 `current_public_id` 分开。
- `GET /api/publications/:id/snapshot`：严格原 public snapshot、所选版本运营声明、原审批时间和
  canonical SHA-256。`GET /api/publications/:id/snapshot/policies/:policyId` 返回原 public detail
  DTO 与 archive 身份；同路径追加 `/report` 真正下载所选快照 Markdown，不跳到当前版本。
- 窗口保留保存时的 status/date/note，不按今天日历 derive；省略 maintenance，不套用当前来源巡检。
  原引文、文档元数据及 model note 精确保留。即使 `is_current:true` 也始终是**历史保存视图**，
  不是当前效力或可申请判断。
- 每次请求共享 `repo.readPublicSnapshot` 的 RR 一致性，同系列必须仍有真实 current public copy。
  撤回 current 后，全部 old/current 档案及声明 history 一律 **404**，不代表数据库没有历史。
  被替换的 old live ID 在 current detail 中仍为 404，不 fallback 到私人结果或当前版本。
  参数错误 **400**、非 GET **405**、未知 **404**；嵌套 private key／坏 SHA **409**，不返回 partial，
  不重建原 JSON。旧 raw history 保留原 sanitizer/shape，不能宣称已变为新分页或 strict 接口。
- 全部新路由只读 **GET / no-store**，沿用匿名策略；`anonymousPublicRead=false` 时普通 Key 即可，
  不要求 admin。匿名 public 请求不带 Authorization。

历史页强提示保存视图，quote 的 CRLF/script 通过惰性 textContent 保持精确且不执行；复制带版本、hash
和原审批时间，报告链接绑定所选快照。声明 version/hash/approved time 不一致时，整个历史正文、复制和
报告入口均拒绝 render。分页失败保留已读内容并标未知，可同 cursor 手动 retry；cursor/total/current
pointer 变化则停止并要求重新进入。桌面及 **390 px** 手机无横向溢出。

**本轮已完成验收：279 应用 PASS**；普通 **304** 含 **25 PG skip，不计 pass**。
**107 真实 PG PASS** = **9 public-version archive + 13 discovery + 9 运营 HTTP + 8 public-read +
28 maintenance + 8 declarations + 7 supplement + 5 archives + 5 public-service + 15 core**。
**29 项全模拟 API Playwright PASS**，全部拦截，0 生产写入；模拟下载只验 link，不冒称下载成功。
**52 项生产 GET-only PASS**：真实 **3 个 managed series 均仅 v1**，不假称生产有 v2；原窗口、引文、hash、
声明及 3 份 HTTP 报告一致。实际 Edge 下载 **41,405 bytes**，SHA-256
`461275099d32941f8a643f7eb733e6418ade376454fcca19ec12abd158357c5f` 与 HTTP 完全一致。
原 **5 份公开副本 / 149 条引文**、声明历史、候选和 usage 不变；2 个 unmanaged 副本不编造 version。
**7 MCP、0 生产写入、0 新模型工作、0 新发布**；schema **10**、实际 UTC-day **441 checks / 4 research**，
routine **2 次研究/日 + 600 次巡检/日 + pending 10** 及 Cloudflare/TLS/download 限制不变。

第十四版台账与完整独立恢复已通过：3个公开版本、候选决定与父授权、原私有revision/once、两条声明链、
来源观察及38份原件全部哈希／2,845,171字节与生产一致，计数、清单和441巡检／4研究账目匹配。
CI以实际交付提交的工作流为准；下方R12/R11及更早历史计数保持。
详见 [API](<docs/api.md>)、[运营](<docs/operations.md>)、[测试](<docs/testing.md>)、
[发布验收](<docs/release-verification.md>)。

## 定位与功能

- 检索已有公开政策，或当前 Key 归属用户的私人研究事项，不隐式启动研究。
- 幂等受理研究，持久保存进度、业务事件、原生问题和结构化结果。
- 回答当前原生会话问题，复用原会话，不另开任务替代答复。
- 保存条件、例外、申报窗口、正文/附件关系、原文引用与覆盖缺口。
- 研究默认私有，只有拥有者显式发布才生成公开副本。
- 提供内容总览、公开目录、详情、接入说明，以及空库、筛选、图表与引用下钻。
- 版本化保存广东行政快照、来源 provenance、方法、变更和待核事项。
- 根据地区完整路径附加线索，不把历史观察升级为本次已核事实。
- 对获授权官方来源做有界持续检查、增量研究、人工待审及公开版本留痕。
- 原生 `read_policy_document` 有界读取公网 DOCX、XLSX、ZIP 精确成员，保留定位、字节哈希和覆盖缺口。
- 从已存结构化结果或公开详情下载 Markdown 报告，不重跑模型。

## 架构

~~~mermaid
flowchart LR
  C[MCP客户端] -->|Streamable HTTP /mcp| H[内部HTTP服务]
  W[内容官网] -->|公开读取API| H
  H --> R[研究与内容服务]
  R --> P[(PostgreSQL权威存储)]
  R --> A[薄stdio JSON-RPC适配器]
  A --> D[独立官方Harness SDK profile]
  D --> S[显式配置的模型/搜索/网页工具]
  R --> F[研究材料]
  P --> G[版本化地区与方法]
~~~

PostgreSQL 是任务、幂等、答复、事件、结果、公开副本、目录、维护主题、来源修订、UTC日预算、
复核决定及公开版本历史的唯一**应用权威存储**。
研究文件只保存材料、原件、片段和报告，没有应用 SQLite 分支或文件数据库 fallback。
原生 Harness 会话仍为 JSONL；项目 overlay 阻止可选 SQLite 派生查询索引打开，
不声称第三方整个发行依赖都去除了 SQLite。

启动为迁移 → 获取 PostgreSQL advisory runtime lock → 观察恢复已有研究 → 监听 HTTP。
研究为单活动槽，未知状态占槽防双执行。共享研究根**不是**逐任务强安全沙箱。

[图表索引](<docs/diagrams/README.md>)：可交互架构、可编辑 draw.io 与 skills 图。
这些制品固定于先前源码基线，新增维护worker尚未同步进图；上方Mermaid是手工概要，不保证穷尽。
[路线图](<docs/roadmap.md>)从 **2026-12-03** 起估算，日期不代表交付承诺。

## 快速开始

需要 **Node.js ≥24.15.0**、npm、**PostgreSQL ≥14**，以及独立数据库和角色。
使用原生系统环境，不需要 Docker 或 WSL。以下命令采用 Bash 语法。

~~~bash
git clone https://github.com/copypasteltd/gov-data-collector-MCP.git
cd gov-data-collector-MCP/build
npm ci
npm run build
cp config/example.json config/local.json

# 输入自己的数据库URL和服务Key，不把秘密写入仓库。
# Key长度20–1000字符，不能含空白或控制字符。
read -rsp 'PostgreSQL URL: ' POLICY_DATABASE_URL; echo
export POLICY_DATABASE_URL
read -rsp 'Private service bearer key: ' POLICY_OWNER_API_KEY; echo
export POLICY_OWNER_API_KEY
npm start
~~~

启动前通过 PostgreSQL 管理流程创建独立数据库；角色须具备迁移及应用读写权限。
本地配置默认从进程环境读取 `POLICY_DATABASE_URL` 和 `POLICY_OWNER_API_KEY`。
**不会自动加载 dotenv**；[环境示例](<build/.env.example>)只有注释，复制它不会 export、
创建数据库或配置模型。默认监听 **127.0.0.1:8790**，可检查：

~~~bash
curl --fail http://127.0.0.1:8790/api/health
curl --fail http://127.0.0.1:8790/api/service
~~~

由示例生成的配置刻意保留空 Harness command。数据库和服务 Key 就绪后，
公开/覆盖目录 API 与网站可运行；**真实研究仍不可用**，不会用演示结果冒充。
请按[运行时配置](<docs/runtime-setup.md>)安装独立内核、显式选定 provider/model 并核验真实工具。

## 独立运行时，不复用桌面环境

[独立依赖声明](<build/runtime/harness/package.json>)固定官方 **@deepseek-ai/dsh@0.2.2-rc.5**。
在应用目录执行：

~~~bash
npm install --prefix runtime/harness
node -p 'process.execPath'
node --input-type=module -e 'import {realpathSync} from "node:fs"; console.log(realpathSync("runtime/harness/node_modules/@deepseek-ai/dsh/lib/bin.js"))'
~~~

将输出的 **Node 可执行文件绝对路径**填入 `harness.command`，验证后的 CLI 脚本绝对路径
作为 args 第一项，后接唯一的 `--profile sdk`。其后只允许额外 `--patch <本地文件>` 对；
配置加载器会在最后自动追加项目 policy overlay，不要用额外 app 参数绕过它。
`initialize.provider`、`initialize.model` 必须显式配置；模型凭据只通过 `env_from`
允许清单传入。运行时指南提供完整形状示例，路由与路径均为待替换占位符。

使用项目独立 profile 与 sessions。**不得复用桌面 ASAR、个人 DSH home、会话、cookie
或凭据**。模型、搜索、网页和 PDF 能力需要在独立实例中逐项核验，不自动提供有效凭据。

## MCP 接入

- URL：**http://127.0.0.1:8790/mcp**；**Streamable HTTP**，不是旧 SSE。
- 使用 `Authorization: Bearer <自己的服务Key>`，不是用户名/密码。
- 默认允许匿名公开读取；私人研究始终按 Key 归属鉴权。
- 应用只提供**内部明文 HTTP**，必须限制在可信网络。
- TLS、外部入口、Cloudflare 由运营者另行决定，本次不自动配置。

| 工具 | 参数（粗体必填） | 功能 |
| --- | --- | --- |
| `policy_search` | query、region、topic、window、collection、research_id、limit、offset | 仅查已有事项 |
| `policy_get` | **policy_id**、collection、research_id | 详情与证据 |
| `research_start` | **objective**、**idempotency_key**、region、as_of、seed_urls、limits | 创建私有持久任务 |
| `research_get` | **research_id**、view、after_seq | 状态/结果/事件/报告 |
| `research_list` | status、limit、offset | 当前拥有者任务 |
| `research_reply` | **research_id**、**question_id**、**answer**、**idempotency_key** | 答复当前原生问题 |
| `research_cancel` | **research_id** | 请求取消，不保证硬停止 |

`research_start` 参数示例（后续 ID 均为占位符，不是仓库预置记录）：

~~~json
{
  "objective": "研究当前扶持政策，保留原文依据和未覆盖范围",
  "region": "广东省/广州市/天河区",
  "as_of": "2026-12-02",
  "seed_urls": [],
  "idempotency_key": "client-generated-unique-start-key",
  "limits": {"max_runtime_seconds": 900, "max_turns": 30}
}
~~~

创建后 `research_get {"research_id":"RETURNED_ID","view":"status"}` 查询，
用 `research_list {"limit":20,"offset":0}` 跨 Chat 找回任务，
有结果后 `research_get {"research_id":"RETURNED_ID","view":"result"}`。
查询事件用 `view:"events"` 并推进 `after_seq`，**不要重复 start 轮询**。
出现问题后，用真实 `question_id`、`answer` 及新的唯一 reply 幂等键调用 `research_reply`。
取消用 `research_cancel {"research_id":"RETURNED_ID"}`。
仅对**同一操作、相同参数**的重试复用幂等键。完整边界和示例见 [API](<docs/api.md>)。

## 私有研究与显式公开

执行 completed 不代表政策审定。使用前核对 `partial`、`gaps`、`review_note`、日期、
条件、例外、申报窗口和原文引用。拥有者使用 **POST /api/research/{research_id}/publication**
并传 `{"confirm_public":true,"title":"审核后的公开标题"}` 发布；同一路径 **DELETE** 撤回。
发布不是第八个 MCP 工具。公开副本不含私人目标或会话事件，但结果正文/引用仍需隐私审阅。
普通发布可显式传 `public_scope`、`as_of`，绝不自动复制私人研究 `scope`；旧公开范围为NULL表示
“未单独确认”，不能推定全面覆盖，不自动回填。经隐私检查的受管审核才发布批准结果的范围/基准时点。
详见[运行维护](<docs/operations.md>)。

## R12 — 当前授权范围准入与可见等待原因

候选列表为每条 `new` 候选分别展示**人工登记**与**自动登记**状态、具体中文阻断原因、实际预算/容量
比例及检查时点。修改授权关键词或替换种子来源后，旧候选不会沿用旧授权：准入时重新核对当前父主题、
来源和具体文档规则。失效候选仍保留 `new`，不删除、不自动忽略；已登记/已忽略决定保持原样。

父主题为 review 或 auto 时均可人工登记，但不能越过当前范围、全局开关、研究预算及 pending/子主题容量。
自动登记还要求 auto 模式、原生工作和研究队列门禁允许。创建子主题**不扣研究次数**，原研究预留才扣；
已预留任务仍按原提交门禁处理，不再次套用新准入的每日额度。已 admitted 重试返回原子主题，不因新配置
或额度变成新建；dismissed 不复活。

现有管理员候选 GET 附带只读 `admission` 诊断，仅为瞬时建议，**不预留、不保证运行时已就绪**。
人工登记仅在完整、未失效的 `eligible:true` DTO 下可用；缺失、畸形、过期均禁用，点击处理也重查，
移除 DOM 的 disabled 不能绕过。忽略不依赖 eligibility，但仍须备注。任何共享 mutation 开始即使旧诊断
失效；**409/429 不自动重发，须主动刷新重读**。历史决定无表单。内存 Key、header-only、退出清理和
移动端行为保持。

已确认应用 **278 PASS**；普通 **294** 含 **16 PG skip，不计 pass**。真实独立 PG **98 PASS**：
**13 discovery + 9 运营 HTTP + 8 public-read + 28 maintenance + 8 declarations + 7 supplement
+ 5 archives + 5 public-service + 15 core**。**30 项模拟 API 的 Playwright 检查通过**，写操作全部为
intercept fixture，**0 生产写入、0 模型调用**，不能等同生产验收。已部署 `candidate-admission`
release 且 health 正常；已观察生产两条新候选仅因 `research_budget_exhausted` 同时不能人工/自动登记：
实际 **4 / 配置 2**、pending **0**、未研究子主题 **0**，最早 UTC 预算重置为
**2026-12-03T00:00:00Z**。这是正常等待，不是系统故障，也不承诺届时执行。

**40 项生产 GET-only 验收全部通过**，前后保持 **new 2 / admitted 2 / dismissed 1、active child 2、
主题 106、公开副本 5 / 引文 149**，声明和历史未变。独立恢复已匹配第十三版台账、候选决定、父主题
授权范围、私有原快照、两条声明链及 **38 份原件全部哈希／2,845,171 字节**；CI 以实际交付提交
的工作流结果为准。schema 仍 **10**，**无 DDL、新 endpoint、七 MCP 工具变更、
新增模型工作或额度变化**；配置仍为 **2 次研究/日、600 次巡检/日、pending 10**。
下方 R11/R10/R9 数字原样保留为历史。详见 [API](<docs/api.md>)、[运营](<docs/operations.md>)、
[测试](<docs/testing.md>)、[发布门禁](<docs/release-verification.md>)。

## R11 — Owner 原稿检查、补证预检与摘要绑定审核

本轮补齐此前只有后端补证/history、没有 UI 入口的问题：Owner 控制台新增私有研究 inspector、只读补证
preflight、完整旧快照 reader，以及 pending / approved / rejected 审核状态筛选。UI 只加载当前筛选下
最多 **50** 条，HTTP endpoint 上限仍为 **100**。审核读取在同一 RR 快照中带回 operation 状态。
最终 current-principal owner-filter 补丁已部署并验证 health；生产只读验收包含 approved 筛选回看。

`GET /api/admin/maintenance/research/{research_id}/supplement-status` 仅 owning admin 可读，属于
advisory：不预留、不消费 once、不调用模型，POST 时重新验证。status 与 history 独立加载；失败/未知
不能显示为 0。history 校验研究/审核 ID 与 SHA-256，最多返回 **1 份完整原 snapshot**；旧 reason、范围、
summary、条件、例外、documents/member metadata、全部原引文与 locator、gaps 均按原 textContent 展示，
恶意 HTML/script 只作文字、不执行，不公开或外链私稿。历史损坏 **409 fail closed**，不返回 partial JSON。

**HTTP 兼容性变更：** 补证、approve、reject 必须带实际已查看结果的 `expected_result_sha256`，
格式为 **64 位小写十六进制**；缺失/格式错 **400**，过期 **409**，原事务内零写，旧 tab 不能批准未看过
的新补证。内部 helper 参数保留 optional 仅为既有测试调用兼容，不豁免 HTTP。补证还要求
`confirm_supplement:true` 和 **1–2000 字符** note；模型额外一轮确认及原 privacy/gap/source-change/
public 确认都默认未勾。受理不等于完成，全局 busy 防双击；409/404/network unknown 清 context 后必须
主动重读，不自动重发、不 reset once、不恢复旧 completed、不自动公开。只允许当前 completed 且身份/
摘要/run 均匹配的结果通过；已标 once、研究实际 failed/cancelled 且 run 仍 awaiting_review 时只可驳回。
running/starting/interrupted/cancel-pending 均不能批准或驳回；已公开/已用无补证提交表单。

**最终验收：** 应用 **276 PASS**；普通 **292** 含 **16 PG skip，不计 pass**。
包含最终拥有者过滤补丁的 **92 real-PG 检查通过**：**9 运营 HTTP + 8 public-read + 28 maintenance
+ 8 declarations + 7 supplement + 7 discovery + 5 archives + 5 public-service + 15 core**。新增 9 项为
真实 loopback HTTP + PG，使用 fake Harness，不调用真实模型或新建研究；环境变量未设置时整 suite
skip、**0 tests**，不能冒称 9 pass。**34 项真实 Playwright 使用全模拟 API fixture 通过**，不等于生产验收。
生产最终补丁已部署且 health，另有 **39 项只读生产验收全部 PASS**：审核 operation/status filter 对齐、
旧原文完整、权限、退出清理、header-only Key、桌面/移动端、七 MCP 工具及五副本/149 引文/声明历史
before/after 不变。浏览器全部 GET，**0 生产写入**。独立恢复已匹配第十二版台账、原私有快照和 once
标记、审核记录、声明链、来源观察及 **38 份原件全部哈希／2,845,171 字节**；CI 以实际交付提交的
工作流结果为准。

schema 仍 **10**，无迁移。本轮 **0 真实新增模型研究/补证**，不以真实生产 POST 补证做验收。
实际 UTC 当日研究 **4**；配置 **2 次研究/日、600 次来源检查/日、pending 10** 不变。
保留 **5 个公开副本 / 149 条引文**、声明和原私有 revision，最后 before/after read 比对通过；不改来源、CF、TLS、
Docker 或 WSL。下方 R10 及此前数字保留为历史。详见 [API](<docs/api.md>)、
[运营](<docs/operations.md>)、[测试](<docs/testing.md>)、[发布门禁](<docs/release-verification.md>)。

## R10 — 单次公开读取使用同一快照

检查点：**2026-12-03 Asia/Taipei / 2026-12-02 UTC**。公开 detail/get、catalog、search 的基础政策、
维护／来源事实和声明 target／ledger 进入同一仓储快照。`Repository.readPublicSnapshot` callback
内，同 repo 的 AsyncLocalStorage 复用一个 PoolClient、一次 `BEGIN REPEATABLE READ READ ONLY`；
嵌套读取不另借连接、不另 BEGIN。原 catalog 的 count/page/facets 已有 RR，本轮只是把 metadata 纳入
同 scope，不重造排序或筛选。公开报告取完 DTO、释放连接后再 render，私有分支不变，MCP 仍 **7 个**，
不新增 API，也不增加 HTTP transaction/client 参数。

默认只取一次数据库 transaction timestamp，供 SQL `policy_window_assessment`、JS `deriveWindow`
和来源 freshness 共用；进程内 test clock 可注入单个 Date 的副本，不是 HTTP 字段。并发请求隔离，
不使用全局 cache，不跨模型、浏览器或网络工作持有数据库读取 context。scope 退出（包括 error）后
active 为 false，拒绝迟到 callback／过期 client、嵌套 write／migration，PG READ ONLY 也防写。
`MaintenanceRepository`、`PublicReviewDeclarationStore` 必须通过 `usesRepository` 绑定 constructor
的同一 repo，否则 `invalid_state`，不跨仓储拼接。statement／hash 始终比对原 stored snapshot，
不拿动态 window DTO 充当 digest 主体。

旧生产基线 `1ce416c` 已在独立 TEST DB 先真实复现：基础政策之后才读到来源 HTTP 404 和声明 rev 2
会混合成功，catalog/search 在基础读取后遇撤下会 hydration 404。这是不同时间读拼接，**不是 B 声明
错绑 A，也不是私有泄露**；原 withdrawal fail-closed 不写成漏洞。已经建立旧 snapshot 的请求可完整
返回旧数据；新请求看到已提交变化。撤下不承诺追溯抹掉已经返回的数据，也不承诺跨 HTTP 请求／分页
永远同一 snapshot。

集成实测 **276 项应用 PASS**；普通 suite **292 项**含 **16 项 PG skip，不计 pass**。
**83 项真实 PG 全 PASS**：**8 公开读取 + 28 维护 + 8 声明 + 7 补证 + 7 发现 + 5 归档 +
5 公开可靠性 + 15 核心**。新 8 例覆盖 source／声明旧新快照、撤下、MCP service get、report、同 ID
非受管并发 positive control、真实审批 B 替换 A 和 Asia/Shanghai 日界；schema 仍 **10**，无新迁移。
public-read-snapshot 已健康部署，**57 项真实 HTTP／MCP／页面／报告验收通过**：5 份副本、149 条引文、
原内容／历史／声明／来源事实均保持，目录同一评估时点及手机布局已核。schema 10 独立恢复已匹配
第十一版台账、两条声明链、全部清单和 38 份原件哈希；CI 以实际交付提交的工作流为准。

本轮 **0 新模型研究／补证**，无增预算：实际 UTC 日研究 **4**，配置 **2 次研究/日 + 600 次巡检/日 +
pending 10** 不改。**5 份公开副本**（含同一国家税收优惠 **2 份**）、前轮新增研究 **71 条**／全部
**149 条引文**及原内容、声明历史已通过生产交付前后对照，不等同法律效力或全国覆盖认证。
不改 Docker／WSL／TLS／Cloudflare。下方 R9／R8／R7 保留历史口径；详见[测试](<docs/testing.md>)和
[发布验收](<docs/release-verification.md>)。

## R9 — 区分真实响应、巡检受限与来源异常

检查点：**2026-12-03 Asia/Taipei / 2026-12-02 UTC**。主流程报告已部署 **schema 10**，
**270 项应用检查通过**，**75 项隔离真实 PG 通过**：**28 维护 + 8 声明 + 7 补证 + 7 发现 +
5 归档 + 5 公开服务 + 15 核心**。普通 suite 共 **278 项**，其中 **8 项 PG skip 不计 pass**。
测试总数不是政策数量，也不是法律完整性结论。

南沙 ZIP 原先已由原生研究工具读取，大小 **4,491,713 bytes**；后续巡检得到 **HTTP 200**，但超出
不变的 **3 MiB / 3,145,728 bytes** 本地上限。此前 throw 后记录的 HTTP 0 不能解释为官网不可用。
仅真实响应后可附安全响应元数据，未知 HTTP 公开为 **null**。schema 10 只追加可空、有界的来源／修订
大小元数据；迁移 **1–9** 不改，旧 HTTP 0 和 NULL metadata 不倒填。失败保留旧 hash、ETag、gap 和
observed links，不计本期完整读取。同 HTTP 200 下 error 或 metadata 变化仍留 revision/audit；仅元数据
变化不置 dirty、不新增 generation、不启动研究。SSRF、全部 DNS 公网校验与地址 pin、严格 TLS、
**3 MiB / 20 秒** 不变，不扩大下载或模型额度。

公开 `maintenance.inspection` 分开统计受限与响应异常，最多展示 **30 项来源**并说明范围；
freshness 新增 `inspection_limited`。非 limit 失败仍为 `sources_unavailable`，中文为“巡检响应异常”，
不说官网消失；过期和缺基线需 `review_due`。PDF/ZIP 字节巡检 `text_pending` 只说明本次维护未读正文，
**不能否定前轮原生全文阅读**。validity 仍为 `unassessed` 或 `needs_review`，无有效性认证。
网页、完整复制与 Markdown 均应展示 HTTP、本地上限、服务器声明长度（**不是实际下载量**）、
旧基线能力和正文／OCR／效力边界。原政策、全部引用、公开版本与声明不变。

一次正常、有预算的南沙 source check 检查 **3 个来源**，checks **435 → 438**：ZIP 为
**200 / limited / body_too_large / byte_limit 3145728 / declared_bytes 4491713 / baseline_available false**；
PDF 为 **304**，保留已有字节 hash，仍有 `text_pending`；主 HTML 为 **200**。公开快照为
**3 个响应异常 + 1 个受限 = 4 个 attention sources**；历史 recorded failures **11** 保持，不删 limits。
实际 UTC 日研究用量仍 **4**；配置仍为 **2 次研究/UTC 日 + 600 次巡检/UTC 日 + pending 10**，
没有 reset，**0 新模型工作**。

**37 项真实交付检查通过**：HTTP/MCP、页面、完整复制及报告的来源事实一致，原政策、50 条引用、
历史与声明不变，隐私及手机布局均核验。schema 10 已独立恢复，匹配第十版台账、两条声明链、真实
来源大小元数据及 38 份原件全部哈希。CI 以实际交付提交的工作流为准。详见 [API](<docs/api.md>)、
[运维](<docs/operations.md>) 与 [发布验证](<docs/release-verification.md>)。

## 公开运营复核声明（R8，历史）

R8 深化检查点：**2026-12-03 Asia/Taipei / 2026-12-02 UTC**。仅追加 schema **9**，新增
`maintenance_public_review_declarations` 台账；迁移 **1–8**、现有 publications 和旧版本
`snapshot_json` 不改。原模型 `review_note` 一字不改，以“研究生成时历史记录”显示，不伪装成
后来的人工复核。公开运营者声明另有独立 panel、报告段落和复制内容，不复制私有 admin note。

仅当前拥有者 admin 能查看原始 public-safe 快照全文，并对已审批、当前 live public 的受管版本显式登记。
`human`、`delegated_ai`、`unspecified` 均由声明者自述，**不认证身份或资质，不等于官方或法律审定**。
界面不预选 actor，三个确认框初始均不勾选。声明实际 `declared_at` 与原 `approved_at` 分开，不倒填。

快照 SHA-256 使用实际存储的 public-safe JSON，递归排序对象 key 后 canonical 序列化，不含运行时窗口
assessment；声明主体 hash 包含前序 hash，可自行复算。读取验证整条链，篡改时 fail closed。每版本最多
100 条；CAS 校验预期 revision 和快照 hash，过期返回 409 且不写入、不自动重发。当前 live public 与原快照
漂移时，state、subject、declare 均以 `invalid_state` 拒绝。历史受管版本无 ledger 时仍为 `not_declared`、
无 latest，不自动认定 human；非受管内容 `version:null`。撤回当前副本后不再公开旧历史和声明。

既有南沙 **50 条引文**、深圳 **21 条引文**两份副本已由 owner UI 各明确登记 `delegated_ai` revision 1，
实际声明时间为 **2026-12-02 18:03 UTC**。不是重新读取全部来源；政策、**71 条引文**、历史、scope 和原审批日期
均不改，旧私有研究仍不公开。MCP 仍为七工具；完整约束见 [API](<docs/api.md>) 与 [运维](<docs/operations.md>)。

## 已观察附件链接与一次补证（r7）

静态来源巡检独立提取最多40条同官方主机 `attachment_links`（URL、标题与PDF/ZIP/DOCX/XLSX/
unsupported类型），不占普通HTML链接120条限制。隐藏附件锚点只作链接元数据，不执行脚本、不把隐藏
文字拼入正文。已观察链接保存在PG；200替换、304/失败保留，附件URL变更推动source generation。
研究预留时优先固定seed URL的真实观察，以惰性JSON提供每seed10条、总20条上下文；连guard的完整
objective不超过6000字符。

拥有者管理员可明确对“completed且partial、未公开、pending审核”的受管研究同会话补证一次，
须单队列空闲且有实际观察链接。PG先持久化once标志，保留原research/session及旧结果/审核摘要的
私有revision；中断或未知不自动重试，补证进行中不能批准/驳回。补证不新增研究准入、不清日计数，
但确实增加模型轮次，不能当成费用封顶。schema8追加链接/revision存储与once标志，1–7保持不变。
契约与操作边界见[API](<docs/api.md>)、[运维](<docs/operations.md>)。

## 候选发现与私有巡检原件（r4）

主题可选配置 discovery_mode/discovery_terms/discovery_limit，默认off。review只收候选，须管理员填写非空备注后准入；
auto仅在原有研究预算有空位时准备文档子主题。仅收同主机官方具体HTML/PDF路径，须同时匹配字面
主题词和政策词；排除个人名单、统计与批次补贴公示。new独立容量默认30，可配1–100；准入/忽略释放
new槽并保留历史决策去重。容量由主题discovery_limit控制；旧max_discovered_per_watch只限制来源收录，
来源不占候选槽。调整发现配置清除ETag/Last-Modified，不提前next_due、不重置预算。
**来源/候选不等于政策**，控制台支持new/admitted/dismissed筛选、50条分页和等待状态。

每份文档子主题引用parent、关闭递归发现、拥有独立发布系列；暂停parent立即阻止子主题检查与新启动，
既有submitted可继续结算。发现目录本身不预留整目录研究，新增B不撤下A。单原生任务、未结算阻断、
全局pending10、维护研究默认2次/UTC日保持；当日准入额度空返回429，无子主题、不扣预算，同id可幂等复用。
具体HTTP契约见[API](<docs/api.md>)。

追加schema6候选队列、schema7私有PG bytea原件，1–5不改。正常200巡检可留原始字节：默认总64MiB、
每来源2版本、单件3MiB，硬上限256MiB/10版本/3MiB，按确定顺序淘汰旧版本；归档错误独立记录，
不阻断主巡检。归档不用模型、OCR、解压或执行来源内容；ZIP/DOCX/XLSX维护只验签名和raw hash，
明确attachment_text_unavailable。旧hash无原件时，仅在下次正常巡检不发conditional取200，不额外扣额
或重置预算；304只复用确已保存的SHA，不能造原件。

管理员在**查看私有巡检原件**用header内存Key/Blob下载，重算SHA，安全.bin附件返回octet-stream、
nosniff、CSP sandbox、no-store，不内联原HTML。公开维护页仅有stored_versions/total_bytes/notice，
不含私有URL、原始字节或研究目标；字节数不计政策数。边界与恢复要求见[运维](<docs/operations.md>)。

## 文档读取、来源信息与报告下载（r3）

`read_policy_document` 注册在独立官方 Harness 内，是原生工具；对外仍为**七个 MCP 工具**。
DOCX 的 `paragraph#P` 包含空段和表格内段落，按文档顺序定位。XLSX 返回单元格原始字符串及公式文本，
不计算公式；省略 `sheet` 只读首张表并保留警告，可用确切工作表名称显式选择。通用 ZIP 默认只列中央目录，
不读取成员 payload；`member_path` 必须逐层选已观察到的精确名称，最多两层成员链。非 UTF-8 文件名保留
观察到的 CP437 名称并提示，不能声称中文名称已正确解码。不提供 OCR、旧 DOC/XLS 转换，
不执行宏、公式、嵌入对象或来源脚本。安全上限及独立 Python 配置见[运行时指南](<docs/runtime-setup.md>)。

文档可选字段 `final_url`、`source_sha256`、`member_sha256`、`member_path`、`extractor_version`
贯通严格校验、PostgreSQL、公开白名单、历史及报告；旧记录不猜填、不自动回填。哈希只标识观察到的字节，
不证明政府真伪、法定效力或当前仍有效；原文的信任标记为 `external-untrusted`。

拥有者可用 `research_get` 的 `view:"report"`、HTTP JSON 的 `?view=report`，或携 Bearer Key 下载
**GET /api/research/{research_id}/report**。公开详情提供
**GET /api/catalog/{public_id}/{policy_id}/report**，沿用原匿名公开读取策略。报告从 PostgreSQL
已存结构化结果渲染，不读原生报告文件、不重跑模型；无结果返回409。failed但保存有合法partial结果时
也能导出，保留实际失败状态，不冒充成功。公开报告仅使用已确认 `public_scope`，否则说明未知，
不含私人目标/input、user、workdir、research ID及私有研究摘要。下载响应为Markdown附件，
含 `nosniff`、`no-store`；引文用动态反引号围栏逐字保留、不trim。Markdown不是可直接插入网页的安全HTML。
拥有者下载使用内存Key及Blob、退出清理和Object URL回收，不把Key放URL或浏览器存储。详见[API](<docs/api.md>)。

## 当前申报窗口（r2）

检索与详情只读推算原 `open`/`upcoming` 窗口，不改写已存证据。有效、顺序正确的日/日或
已知时区偏移的时间戳/时间戳：开始前upcoming，含截止时点为open，之后closed；日期采用固定
UTC+08:00（`Asia/Shanghai`）。年/月、混精度、非法日期和未知偏移不编造成某日。缺start只有
完整end已过时可保守关闭，不补start；其余缺失unknown。原 `closed`、`unknown`、`not_applicable` 不重开。
API保留 `recorded_status`、`assessed_at`、`assessment_basis`、`timezone` 和提示；筛选、summary、facets
使用同一快照。复制详情也带记录状态与 **日历推算≠实时受理≠政策效力**说明。见[API](<docs/api.md>)。

## 持续维护：七步闭环

1. **明确授权并配置。** 安全默认是 `enabled:false`、`auto_research:false`、每日最多120次来源检查、2次研究受理；安装或导入不会自动启用。先指定已有admin拥有者、批准范围及预算，再启用同进程应用worker。
2. **登记维护主题。** 打开 `#/admin`，输入该拥有者API Key，填写地区、有界目标、官方 `gov.cn` 种子、检查间隔与复核周期。来源检查、增量研究分别开关，后者仅限明确批准主题。
3. **持续检查来源。** 保存ETag/Last-Modified、原始/正文哈希及来源修订；执行DNS/重定向/公网地址校验和有界读取。失败或暂缺检查保留为缺口，不推断无政策。
4. **受控增量研究。** 获准的变化或刷新复用官方独立Harness及原有单原生执行槽。日受理预算持久化在PostgreSQL，重启不清零；数量预算不是token/费用硬帽。
5. **私有待审。** 维护研究完成且有可用事项后进入拥有者审核待办，不直接公开；逐项核原文、引用、日期、条件、例外、窗口、全部缺口及隐私。
6. **明确确认公开。** 人工确认隐私与对外公开，并按实际缺口/来源变化另作确认后生成受管版本；替换保留仅含公开内容的历史。普通MCP私人任务绝不因完成而自动公开。
7. **观察或暂停。** `#/maintenance` 是公开只读维护页；`#/admin` 可排队有预算的来源检查、编辑/停用主题、批准或驳回，无需每次复核开终端。全局配置变更须正常重启；停检查不等于硬取消已提交研究。

控制台Key仅留本页内存，刷新/退出即清空；不新增用户名/密码、OAuth、Cookie、URL凭据或浏览器存储登录。
私人控制台HTML不是公开副本。公开检索/详情按实际记录附 `current_review`、`review_due`、
`source_changed`、`inspection_limited`、`sources_unavailable` 状态；后者是“巡检响应异常”。**来源新鲜度 ≠ 法律效力**：最近复核仍未作法定有效性认定。
经过显式配置的部署可以在获授权范围内持续提供有界每日服务；这是应用worker，不是Harness持久goal或schedule工具任务。
每个任务配纯格式校验器；格式失败不静默接收。仅拥有者可显式确认重收录，且须已有真实原生completed/wait
证据，不重发研究prompt。配置、停止与复核见[运维](<docs/operations.md>)及[API](<docs/api.md>)。

r2在新提交（包括reserved恢复）前检查全局enabled/auto及主题当前enabled/auto四道门；已受理同key仍可
关联和终态对账。完整输入含limits已pin入PG；429/runtime_unavailable按60秒起、倍增至1小时持久退避，
unknown绝不自动重建，原受理预算不重扣。种子last_checked超过freshness_days不会新reserve。
公开/admin只展示API真实usage/backlog，缺失不是零；等待下一周期、UTC预算耗尽与尚未检查分别显示。
来源HTTPS严格验链、最低TLS1.2；已知特定EC握手兼容重试同IP、同deadline且全重定向最多一次，
不对证书/普通网络错误重试、不降级HTTP，也不代表服务已部署HTTPS。见[运维](<docs/operations.md>)。

## 广东数据覆盖与非覆盖

| 层次 | 公开包的真实口径 |
| --- | --- |
| 2024 年末快照 | 完整历史行政名录：21 市、122 县级、1,613 乡级 |
| 2025 年末参考 | 官方参考乡级 1,609；不能与 2024 分母混算 |
| 2026 观察快照 | 21 市、122 县级、1,608 观察乡级，**partial**，不是法定完整 |
| 其他候选 | 88 非行政/历史/管理服务候选，不计进行政分母 |
| 来源登记 | 2,423 行，110 HTTP-checked，139 unmatched；登记不等于正文已读 |
| 来源映射缺口 | 2 县级、20 乡级行政单位无映射来源 |
| 干净导入公开政策 | **0**；release `policy_links` 为空，不携带生产公开成果 |

先停止应用服务，再只导入公开发行快照：

~~~bash
node deploy/guangdong/import_dataset.mjs \
  data/guangdong/public-release/gd-2024-annual.json \
  data/guangdong/public-release/gd-2026-observed.json
node deploy/guangdong/import_system_content.mjs \
  data/guangdong/system-content/gd-methods-20261202-v1.json
~~~

导入器获取同一个 runtime advisory lock；最后导入的快照成为 active。
系统方法在 PostgreSQL 版本化保存 **9 原则、7 工作步骤、6 工作流、5 条记录变更、35 项待核事项**。
文案中的既有广州语境两份副本是**历史证据，不是预置成果**，干净库实际政策计数为零。
原生研究按地区完整路径自动匹配登记方法作为线索；同名无法唯一对应时报告歧义，
不取第一个候选冒认。目录、变更、来源和政策仍须本次重新核验；历史原始网页并非全部随包。

本包不声称全国覆盖、2026 法定完整、独立镇政策完整覆盖、OCR 或用户名/密码后台账户。
已有小型拥有者Key维护控制台，不是完整组织/RBAC平台。
快照分母、来源状态和导入说明见[数据覆盖](<docs/data-coverage.md>)。

## 运行边界

- 单活动执行槽；interrupted/未知结果继续占槽，防重复执行。
- 不支持原生逐会话硬取消、硬 max_turns 或硬费用封顶。
- 时长到期只能请求取消，已提交任务可能保持 `cancel_pending`。
- shutdown 或未知结果不能当成取消成功，不自动重发研究 prompt。
- 问题请求属于当前原生进程，重启后不重播旧 request ID。
- PostgreSQL 锁丢失会停止受理/调度，不证明已发原生请求没有效果。
- 项目 overlay 禁用该独立实例未来Harness goal/schedule自动唤醒；
  显式配置的应用维护worker与此分开，随服务停止。

## 验证与文档导航

**R8 深化检查点（2026-12-03 Asia/Taipei / 2026-12-02 UTC）**：主流程报告 **254 项应用检查通过**，
以及 **68 项隔离真实 PG 全部通过**，分项为 **8 声明 + 21 维护 + 7 补证 + 7 发现 + 5 归档 + 5 公开服务 +
15 核心**。普通 suite 共 262 项，其中 **8 项 PostgreSQL skip 不计 pass**，不代替独立真 PG 执行。
R8 当时生产为 **schema 9**。该轮 **48 项真实验收全部通过**，覆盖 actor 不预选、确认框未勾、历史 note 与快照
不变、快照/链 hash 独立复算、CAS 409 不写、两份声明历史、全部 **71 条引文**、报告/复制、桌面/移动端和隐私。
这是有界验收，不是新一轮来源全文研究或法律审定。

本轮 **0 新增模型工作**；实际 UTC 当日研究用量仍为 **4**，配置保持 **2 次研究/日、600 次来源检查/日、
pending 10**，没有 reset。另有 **15 项 MCP／复制／输入检查通过**，与 48 项登记验收分层记载。
schema 9 独立恢复已匹配第九版台账、两条声明链、五个公开副本、原私有快照及 38 份原件全部哈希；
CI 以实际交付提交的工作流结果为准。详见 [发布验证](<docs/release-verification.md>) 和
[测试边界](<docs/testing.md>)。

### R7 两份研究历史检查点

主流程报告 **240项应用检查、57项隔离真PG**（7补证+18维护+7发现+5归档+5公开服务+15核心）
通过。此次明确授权恰好新增两份候选研究，单原生顺序南沙后深圳；UTC2026-12-02实耗从2增到4，
原2次记录保留、不是reset。服务启动前已恢复研究2/日，pending10、来源600/日不变。南沙一次补证
确为额外模型轮次，不是第三份新研究，也不是费用硬封顶。

受管南沙读取17页PDF及ZIP内两份精确DOCX成员后共50引文，深圳主通知/2025延长通知/2023规则
三文件共21引文；独立全文/段落逐字匹配分别50/50、21/21。两份均保留partial，规则全文、其余模板
及后续变化仍有未知。南沙11/6–11/27窗口已关闭；深圳保留未知起始、12/31截止与原文“24时前成功提交”
条件，不补造时区或秒。原南沙5引文、深圳27引文私有研究均不改、不公开。

两份新维护成果已通过拥有者界面的逐项显式AI运营复核公开，非人工法律审定。8项审核、10项私有交付
和37项公开交付检查通过：普通MCP检索/取回、71条引用、两份报告下载、独立版本及隐私边界均实际核验。
旧3个副本均保留，目录现5副本，其中2份同一税收优惠；旧私有研究未公开。schema8独立恢复中，公开/审核/
旧partial快照/来源清单及38份原件哈希均匹配。逐项见[发布验证](<docs/release-verification.md>)。
本轮通过的是可用服务链路与两个有限案例，不等于全国数据或法律完整性；CI以实际观察结果为准。

| 指南 | 内容 |
| --- | --- |
| [快速开始](<docs/getting-started.md>) | 可复现配置及首轮检查 |
| [运行时配置](<docs/runtime-setup.md>) | 官方独立 SDK、provider/model、环境允许清单 |
| [API](<docs/api.md>) | 七工具、HTTP 查询与显式发布 |
| [数据覆盖](<docs/data-coverage.md>) | 快照、分母、来源缺口及导入 |
| [运维](<docs/operations.md>) | 归属、关闭、隐私、备份、故障 |
| [测试](<docs/testing.md>) | 本地与历史集成验证边界 |
| [开发入口](<build/README.md>) | 实际源码布局 |
| [图表](<docs/diagrams/README.md>) / [路线图](<docs/roadmap.md>) | 架构制品及非承诺性规划 |

## 权利与关系

**用户尚未选择开源许可，不构成通用复用授权。** 参见[权利说明](<NOTICE.md>)。
政府原始资料、第三方依赖与商标保留各自权利和条款。本项目不是政府官方服务，
与相关机关无隶属或背书关系；使用 DeepSeek Harness 不代表其供应商背书。
