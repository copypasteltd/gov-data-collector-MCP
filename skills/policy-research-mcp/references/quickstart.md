# 第一次使用

## 先接入服务

需要运营者提供：一个可访问的 MCP URL、你的服务 Key，以及支持 Streamable HTTP 的 MCP 客户端。Key决定私有研究归属；同一用户可以配置多个Key，但不能靠改research_id读取其他人的研究。

在支持标准 mcpServers 配置的客户端中，参考 [接入配置模板](../examples/mcp-config.json)。不同客户端的远程MCP配置字段可能不同，按该客户端文档填写；不要为远程HTTP服务创建虚假的本地启动command。

~~~json
{
  "mcpServers": {
    "policy-research": {
      "url": "https://YOUR_POLICY_SERVICE/mcp",
      "headers": {"Authorization": "Bearer YOUR_SERVICE_KEY"}
    }
  }
}
~~~

这是配置形状示例，不含实际地址或凭据。若客户端支持安全变量或凭据管理，将Key放在那里。服务也接受 X-API-Key，但不能与 Authorization 同时发送。不要把Key写进URL、提示词、工具参数或共享的配置文件。

部署地址由运营者提供，不随技能分发。HTTP应限于可信网络；外部TLS入口由运营者配置，技能不替用户改CF或证书。

完成连接后让客户端初始化并列出工具，应出现：policy_search、policy_get、research_start、research_get、research_list、research_reply、research_cancel。客户端前缀可能不同，以实际列表为准。

## 通过网站链接在Chat中使用

同一Web服务公开提供 /skill.md（307至规范地址）、/skills/policy-research-mcp/SKILL.md、所有必要的相对支持资源，以及 /skills/policy-research-mcp.zip 完整包。使用你的真实域名替换示例：

~~~text
请读取 https://policy.example.com/skill.md 和必要的同站参考文档。
按技能使用已连接的 https://policy.example.com/mcp，先查已有的人才补贴，
列出条件、互斥、原文证据和未读材料，不启动新研究。
~~~

若客户端不跟随跳转，直接给 https://policy.example.com/skills/policy-research-mcp/SKILL.md。相对文档链接以规范地址为基准；ZIP保留同样的文件结构。域名根路径 /mcp 是该实例的连接候选，可用 /api/service 核对；连接和Key仍须由用户正确配置。只读网页不会自动让不支持MCP的Chat获得调用工具的能力。

## 在聊天中调用

装好本技能后：

~~~text
使用 $policy-research-mcp，先在已有公开库找“人才补贴”。
不要启动新研究。告诉我实际覆盖的地区、可读事项、缺口和原文入口。
~~~

若客户端没有自动识别技能，也可先明确要求读取本文件夹的 SKILL.md，再发任务。技能文件负责使用方法，MCP连接负责提供实际工具，二者都需要；只装技能不会自动获得服务Key或模型额度。

## 第一次有效查询：先宽搜，再读全文

第一步用单一关键词，避免把自然语言句子当字面检索串：

~~~json
{"name":"policy_search","arguments":{"collection":"public","query":"人才","limit":20,"offset":0}}
~~~

从实际响应读取 data.items、data.total、data.next_offset，以及每项的 policy_id、region、topics、origin、gap_count。region/topic按库内值精确筛选；不要臆造地区拼接字符串后因无命中便判断不存在政策。空格分词不保证OR匹配。

第二步读真实返回的事项ID：

~~~json
{"name":"policy_get","arguments":{"collection":"public","policy_id":"ACTUAL_RETURNED_POLICY_ID"}}
~~~

核对 data.policy 中 conditions、exceptions、window、documents、evidence、gaps，以及 data.research_gaps。policy_search不执行新研究；一次公开结果也不代表该地区所有政策均已收录。

第三步形成证据表，而不是只摘摘要：

| 需要判断 | 至少核对 |
| --- | --- |
| 人/单位能否申请 | 适用主体、地区与单位范围、例外和互斥条款、原文定位 |
| 时间是否可办 | 原日期精度、保存状态/当前派生状态、核验时点和正式门户 |
| 要准备什么 | 实际读取的材料、表格和承诺书；未读附件继续标缺口 |
| 值不值得进一步研究 | 已库证据能否回答关键问题，缺失是否影响决策 |

## 需要新研究时怎么提问

用户明确需要新增研究且现有库不足时，按 [参数模板](../examples/research-start.json) 修改地区、截至日期、目标与幂等键。示例日期仅示范格式，每次任务应使用用户需要的时点；省略 as_of 时服务不替用户补造时点。

~~~text
使用 $policy-research-mcp。研究广东省广州市南沙区的新引进人才生活补贴，
以我指定的截至日期为准。只做这一地区和主题。
核对适用对象、单位范围、互斥项目、材料、流程和时间窗口；引用实际读取的官方主文及附件。
未读法规、附件或后续变更如实列为缺口。先查询已有库；不足时在这个范围内创建一次新研究。
~~~

同一逻辑start保存固定idempotency_key；拿到research_id后只用get查进度。网络失败不是换新键重建的理由。先问已完成研究时可用research_list找回，无需重跑。

## 没有内置MCP客户端时

附带脚本只用 Python 3.10+ 标准库，不要求 pip install、Node或本地Agent。先打开终端并进入本技能目录，再运行：

~~~text
python scripts/policy_mcp.py --help
python scripts/policy_mcp.py check
python scripts/policy_mcp.py tools
python scripts/policy_mcp.py call policy_search --args-file examples/public-search.json --print-data
~~~

脚本从环境读取 POLICY_MCP_URL 和 POLICY_MCP_API_KEY。请通过本机凭据管理或当前终端安全设置环境，不要在共享历史里粘贴真实Key。

PowerShell地址设置示例：

~~~powershell
$env:POLICY_MCP_URL = 'https://YOUR_POLICY_SERVICE/mcp'
# POLICY_MCP_API_KEY 由你的凭据管理器注入当前进程。
python .\scripts\policy_mcp.py check
python .\scripts\policy_mcp.py call policy_search --args-file .\examples\public-search.json --print-data
~~~

也可显式 --url；服务Key只支持环境变量，不做 --api-key 明文参数。不要将示例地址原样当生产地址。

保存参数为UTF-8 JSON，普通文件只有工具arguments，不含name/arguments外壳：

~~~text
python scripts/policy_mcp.py call research_start --args-file examples/research-start.json --print-data
python scripts/policy_mcp.py call research_get --args-file examples/research-status.json --print-data
python scripts/policy_mcp.py call research_get --args-file examples/research-report.json --report-output research-report.md
~~~

上面start模板必须先编辑；后两份模板必须填入真实research_id。默认只显示调用摘要；--print-data显式输出成功的业务数据和warnings，--output response.json保存完整MCP响应。私有查询输出也可能含私有研究内容，请自行保管。脚本一次命令只发一次工具调用，不会自动轮询、新建或回复任务。保存的报告来自已有结构化结果，不重新执行研究。新文件以独占模式写入；已存在时不会覆盖旧结果。

## 验证你实际拿到了什么

- tools/check通过表示协议连接和七工具发现通过，不等于真实模型已执行或来源全部可读。
- 工具成功先看 ok，再看 data、warnings、研究 status/stage、partial和gaps；MCP传输200也可能包含业务失败。
- 新研究成功受理只说明任务已登记，不代表completed，更不代表政策适用已获认证。
- 每次只读结果都注明查询范围、时点和是否完整分页；无法核对的内容不填零、不写“无政策”。

详细字段见 [工具契约](tool-contract.md)，异常处理见 [排错与续接](troubleshooting.md)。
