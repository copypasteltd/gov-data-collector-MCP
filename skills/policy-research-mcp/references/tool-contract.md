# 七工具实际契约

依据本服务实际 tools/list 和实现校验；本技能对应七工具版本，不因网页增加历史能力而编造额外工具。连接后以实时 inputSchema 为参数校验依据；若服务升级而不同，停止使用过期示例并核对。

## 调用和响应

每次tools/call使用一个对象：

~~~json
{"name":"policy_search","arguments":{"query":"人才","collection":"public","limit":20,"offset":0}}
~~~

原生MCP客户端自动处理initialize。脚本也先initialize、notifications/initialized，再tools/list或tools/call；不能把初始化跳过的裸POST示例当完整MCP接入。

成功的structuredContent及文本JSON具有：

~~~json
{"ok":true,"data":{},"warnings":[]}
~~~

业务失败为 {ok:false,error:{code,message}}，MCP结果还可能有 isError=true；JSON-RPC error与工具业务错误也不同。先处理失败再使用data，保留warnings。不要只看HTTP200便判断调用成功。

## policy_search

| 字段 | 约束与作用 |
| --- | --- |
| query | 可选，最长500字符；字面匹配标题、摘要等已存公开字段，不是自动调用搜索引擎。 |
| region | 可选，最长200；与已存地区值匹配，先观察真实返回值。 |
| topic | 可选，最长200；与已存主题值匹配。 |
| window | 可选：空字符串/open/closed/upcoming/unknown/not_applicable。 |
| collection | public或research，默认public。 |
| research_id | research集合必填，只允许本Key归属用户；public禁止附带。 |
| limit / offset | limit 1–50，默认20；offset 0–100000，默认0。 |

返回 Page：items、total、limit、offset、next_offset。每项是摘要，不含完整附件证据。public可能返回maintenance和operational_review；未知字段不能推定已核验。unknown窗口不能当closed。空结果是本集合、条件和页的无命中，不是当地无政策。

## policy_get

必填 policy_id；collection可选，默认public；research集合还须research_id，public禁止research_id。ID必须来自实际返回，不能根据数组位置、URL或另一版本推导。

公开结果包含policy、公开范围/as_of、research_gaps、partial、review_note及公开维护/声明信息；私有结果包含所属research上下文。policy内包括条件、例外、窗口、文档关系、引用、缺口。原模型review_note是历史生成说明，不等于当前人工或AI复核登记。

## research_start

| 字段 | 约束 |
| --- | --- |
| objective | 必填，1–6000字符；描述一个有边界的研究目标。 |
| idempotency_key | 必填，1–128字符；同一逻辑请求固定，改参数重用同键会冲突。 |
| region | 可选，最长200；服务不保证自动规范成行政代码。 |
| as_of | 可选，年/年月/日，或明确时区的完整时间；不补精度。 |
| seed_urls | 可选，最多20个，每个最长3000；HTTP(S)，禁止嵌入用户名密码。空数组允许原生自主发现。 |
| limits.max_runtime_seconds | 可选，协议30–86400，实际还受运营者ceilings限制。 |
| limits.max_turns | 可选，协议1–1000，实际还受ceilings限制。 |

常见默认900秒/30轮；当前部署可能不同，读取实时配置/返回warnings。墙钟到期请求取消，原生hard-max-turns和实际费用帽不能从这些参数推定。服务端研究由独立DeepSeek Harness执行，不是本技能本地运行。

返回 {research,reused,warnings}。research包含实际research_id/status/stage等；reused表示复用同逻辑请求。得到ID立刻持久记录，后续通过get/list取回。任务持久化不依赖当前聊天保持打开。

## research_get

必填 research_id；view 可选 status/result/events/report，默认status。after_seq为0到Number.MAX_SAFE_INTEGER，主要用于events。

| view | 成功data | 如何用 |
| --- | --- | --- |
| status | {research,next_poll_seconds} | 按提示轮询status，检查status/stage/question/error。 |
| result | {research,result} | 没有结构化结果时not_ready，不能当空政策数组；已存部分结果可能在失败态仍可读。 |
| events | {research_id,items,next_seq,has_more} | 先after_seq=0，之后用真实next_seq；不是完整私有推理日志。 |
| report | {research,format:markdown,report} | 从PG已有结构化结果生成，无新模型调用；完整Markdown在data.report，不是下载URL。 |

result含summary、scope、as_of、partial、origin、policies、evidence、gaps、review_note。文档含实际读取时间与可用的来源/成员哈希；缺失不能补造。不要用是否有result替代状态判断。

## research_list

可选status枚举 queued/starting/running/needs_input/cancel_pending/interrupted/completed/failed/cancelled；limit1–50默认20、offset0–100000默认0。只列当前Key所属用户任务，适合跨会话恢复。检查next_offset分页，不把第一页当全部。

## research_reply

必填 research_id、question_id（≤500）、answer（1–10000）、idempotency_key（1–128）。question_id必须取当前research.question；问题已过期就先重读，不把reply当任意follow-up/newresearch接口。

同一逻辑答复固定幂等键，与start键分开；改答复内容重用同键会冲突。返回 {research,reused,delivery_state,warnings?}。unknown不代表没发送；不要换键自动重试。原生多问题需要的JSON答案格式以实际question.text为准。

## research_cancel

只有必填research_id。它修改执行状态：queued且未提交时可以立即cancelled；已提交可能返回cancel_pending。confirmed=false不能报告已停止或费用已停止。取消后继续get观察，不靠关闭聊天/删除本地文件推定取消。

## 共用规则

- 实体ID最长160，只允许英文字母、数字、下划线、连字符；必须使用返回ID。
- as_of和窗口保留原日期精度；缺失null/unknown不编当天日期，不把年份补成1月1日。
- 普通私有研究必须带Key；公开读取可匿名与否由服务配置决定。权限不足不是空集合。
- 没有 publish/unpublish/supplement/history 的MCP工具；网页/HTTP能力另见 [历史与运营](public-versions.md)。
