# 排错、状态与跨会话续接

## 先判断在哪一层失败

| 现象 | 判断与行动 |
| --- | --- |
| 连接超时、DNS/证书失败 | 地址或网络问题；不推定工具/政策不存在。只读连接可人工重试，不为此重建研究。 |
| 401 | 没有或错误Key、重复/同时使用两种认证头，或关闭匿名读取。向运营者核对服务Key和其用户归属。 |
| 403/404私有任务 | 当前Key没有对应权限或任务不存在；不要尝试猜别人的ID。 |
| tools/list不是七工具 | 连接到了其他服务或契约升级。核对URL和inputSchema，不继续套旧参数。 |
| policy_search无命中 | 先去掉region/topic，使用单个关键词，确认分页、collection及实际地区值；仍无命中只说明当前库未找到。 |
| not_ready读取result/report | 结构化结果尚未形成；先status，不返回“0条政策”。 |
| invalid_input | 按实际schema修字段和格式；URL/ID/日期不要在客户端偷偷改写为别的值。 |
| idempotency_conflict | 同键已绑定其他完整参数；先取回原任务，只有确实是新逻辑任务才生成新键。 |
| invalid_state | 当前状态不允许、数据完整性校验失败或服务不能安全决定；保留未知，不退到私有稿或旧缓存。 |
| runtime_unavailable/429 | 运行时/受理容量或预算门禁；保留任务/键，解释实际阻断，不抬额度或盲重开。 |

工具的业务错误在 envelope.error，不能只按HTTP状态分类。返回warnings应随结论保留。

## 请求结果不明

新建或回复已经发出后网络断开，可能“服务器完成、客户端没收到”。记录时间、目标和原幂等键，先用research_list及已知research_id核对。不要仅因客户端超时换新键。

拿到research_id后一直使用research_get。重连或换Chat时同Key用research_list找回，再读取status/result/report。服务只按当前用户归属返回，不保证你能按start的幂等键直接搜索；在客户端保存任务ID与键映射最稳妥。

同参数、同幂等键的受理去重与原生效果unknown是不同层次：即使上层可取回已登记请求，也不能为原生执行不明的session发送第二次目标或答复。delivery_state=unknown、interrupted、cancel_pending都应先观察和交由运营核对。

## 正确轮询

1. start返回后读status。
2. 使用next_poll_seconds安排下一次读取；没有该字段时按客户端适度间隔查询，不进行每秒密集轮询。
3. needs_input时读取实际问题。仅当问题和question_id仍匹配才reply。
4. completed后读result及report，核对partial和gaps；completed不是报告已通过官方审定。
5. failed若仍有结构化结果，明确执行失败并给出可读部分，不把其当新成功。没有结果则不生成空政策报告。
6. interrupted或cancel_pending不能自动重发。用户要求停止时调用cancel，但confirmed=false时继续标“未确认停止”。

脚本本身一次只调用一个工具，不内置无限轮询、守护进程或自动新建。若用户要求定期研究，要明确频次、范围、预算与停止条件并使用平台已授权调度；本技能安装不等于建立定时任务。

## 参数容易错的地方

- public的policy_get不需要public_id，也不能传research_id；policy_id取policy_search实际值。
- research集合的search/get必须显式collection=research并给research_id，且为当前Key所属任务。
- query一般是字面串，不按空格自动变成多个OR词；region/topic先看库内真实值。
- research_reply不是任意“追加需求”；它只处理needs_input中实际question_id。
- after_seq只用于取业务事件；下页使用next_seq，不拿数组长度当游标。
- 年、月、日和含时区时间不能混填。未知日期不写今天，未知窗口不按closed筛掉。
- 不必给每个研究都贴URL；来源可自主发现，已给种子也不保证所有附件读取成功。

## 来源和历史状态

HTTP200/304说明 transport观察，不保证全文和附件可读。字节上限、超时、PDF/OCR或ZIP成员不支持应保留gap；不要靠下载别人的脚本、改TLS、提高全局额度来“完成”本次研究。

旧版报告只展示保存时窗口，不按今天重新推导。当前报告可以含当前派生窗口和来源巡检，但仍不是实际申报门户确认。历史入口404可能是系列当前副本已撤下，不等于服务器没有保存历史。

## 向运营者报告问题的最小内容

提供脱敏的research_id/public_id、实际工具名、时间、status/stage、safe错误码和是否重复请求。不要提供API Key、服务密码、身份证或私有原生目录。说明是“读取失败”“效果未知”还是“实际终态”，便于运营按记录核对。
