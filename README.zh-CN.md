# Gov Data Collector MCP｜政府政策研究与覆盖登记

**保留原文证据、区分覆盖层次、研究默认私有、公开必须显式确认。**

[English (default)](<README.md>) · 简体中文

这是 Node.js/TypeScript 服务，提供七个 MCP 工具及内部 HTTP 内容网站。
实际模型与工具执行委托给**另行安装的官方独立 DeepSeek Harness**，不自建 Agent 推理循环。
本仓库不是全国政策数据库，也不把政府网站名录当作已完成的政策研究。

> 干净安装的公开政策数为 **0**。行政名录、来源观察、研究方法与已核政策结论分层保存。
> 安装依赖、编译成功或单元测试通过，不等于当前机器已经接通模型、搜索和真实研究。

## 定位与功能

- 检索已有公开政策，或当前 Key 归属用户的私人研究事项，不隐式启动研究。
- 幂等受理研究，持久保存进度、业务事件、原生问题和结构化结果。
- 回答当前原生会话问题，复用原会话，不另开任务替代答复。
- 保存条件、例外、申报窗口、正文/附件关系、原文引用与覆盖缺口。
- 研究默认私有，只有拥有者显式发布才生成公开副本。
- 提供内容总览、公开目录、详情、接入说明，以及空库、筛选、图表与引用下钻。
- 版本化保存广东行政快照、来源 provenance、方法、变更和待核事项。
- 根据地区完整路径附加线索，不把历史观察升级为本次已核事实。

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

PostgreSQL 是任务、幂等、答复、事件、结果、公开副本及目录的唯一**应用权威存储**。
研究文件只保存材料、原件、片段和报告，没有应用 SQLite 分支或文件数据库 fallback。
原生 Harness 会话仍为 JSONL；项目 overlay 阻止可选 SQLite 派生查询索引打开，
不声称第三方整个发行依赖都去除了 SQLite。

启动为迁移 → 获取 PostgreSQL advisory runtime lock → 观察恢复已有研究 → 监听 HTTP。
研究为单活动槽，未知状态占槽防双执行。共享研究根**不是**逐任务强安全沙箱。

[图表索引](<docs/diagrams/README.md>)：可交互架构、可编辑 draw.io 与 skills 图。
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
| `research_get` | **research_id**、view、after_seq | 状态/结果/事件 |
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
详见[运行维护](<docs/operations.md>)。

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

本包不声称全国覆盖、2026 法定完整、独立镇政策完整覆盖、OCR 或管理后台登录。
快照分母、来源状态和导入说明见[数据覆盖](<docs/data-coverage.md>)。

## 运行边界

- 单活动执行槽；interrupted/未知结果继续占槽，防重复执行。
- 不支持原生逐会话硬取消、硬 max_turns 或硬费用封顶。
- 时长到期只能请求取消，已提交任务可能保持 `cancel_pending`。
- shutdown 或未知结果不能当成取消成功，不自动重发研究 prompt。
- 问题请求属于当前原生进程，重启后不重播旧 request ID。
- PostgreSQL 锁丢失会停止受理/调度，不证明已发原生请求没有效果。
- 项目 overlay 禁用该独立实例未来 goal/schedule 自动唤醒。

## 验证与文档导航

本次干净暂存副本 **71 项检查通过：70 项单元测试＋1 项纯 PG-fixture 校验**，未连接真实数据库。先前部署已真实验证 15 项 PostgreSQL、
12 项 geography（11 DB + 1 pure）及 7 项 content integration；这是历史部署证据，
不代表任一新机器自动接通。PDF 工具此前 11 项通过。本次发布重跑本地检查，
**CI 实际执行前不宣称已绿**。命令、隔离要求与证据层次见[测试](<docs/testing.md>)。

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
