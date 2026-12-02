# HTTPS 反向代理与公开 Skill 接入

## 范围与端口

- 同站Skill已部署到现有应用端口并通过内部HTTP读取与实际下载验收；本文给出HTTPS模板，未配置或验证你的公网域名、DNS、Cloudflare或证书。
- 当前部署的应用 HTTP 端口是 **38970**，上游写作 `http://YOUR_APP_HOST:38970`。
- **38971 是 PostgreSQL 端口，不是网页、MCP 或 Skill 的反代目标，禁止公开代理它。**
- 源码的未配置默认端口为 **8790**；默认值不代表当前部署，应以实际配置和监听为准。
- 若 Nginx 与应用同机，只有确认应用实际监听且允许本机访问时，才可用 `127.0.0.1:38970`。
- 若不满足同机条件，使用 Nginx 能访问的应用地址；本文不披露或猜测内部 IP。
- 网页根路径、`/mcp`、`/skill.md`、`/skills/...` 全部代理到同一应用端口。
- 按根域部署，不添加未经验证的子路径前缀，不单独开放第二个 MCP 端口。

## Nginx：复用已准备好的 TLS

`policy.example.com`、`UPSTREAM_APP` 与证书路径均为占位；用户尚未提供真实域名和证书。
本例假定已有有效 TLS 文件，路径不代表真实主机目录；不要原样上线或申请证书。
`UPSTREAM_APP` 对应前述 `YOUR_APP_HOST`，需由运营者替换为可达的应用主机。

~~~nginx
server {
    listen 443 ssl;
    server_name policy.example.com;
    ssl_certificate     /EXISTING_TLS/fullchain.pem;
    ssl_certificate_key /EXISTING_TLS/privkey.pem;

    location / {
        proxy_pass http://UPSTREAM_APP:38970;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Authorization $http_authorization;
        proxy_buffering off;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
~~~

- 保留整个请求路径；`proxy_pass` 后不添加会替换路径的 URI。
- 不改写 POST 为 GET，不丢请求体，也不要对 `/mcp` 添加仅允许 GET 的规则。
- 原样传递 `Accept`、`Content-Type`、`Mcp-Session-Id`、`MCP-Protocol-Version`。
- 上述普通请求头由 Nginx 默认透传；不要另设空值、过滤或重写这些头。
- 显式透传 Authorization；若客户端用 X-API-Key，也须保留，但不得同时发送两种认证。
- 这里是 Streamable HTTP，不是旧式独立 SSE 端点；不要另建旧 `/sse` 接线。
- 不添加 WebSocket Upgrade/Connection 配置；关闭缓冲与较长超时不等于 WebSocket。

## 显式设置公开基址

在应用现有配置的 `server` 对象内设置以下值，保留其他配置；这里只展示形状：

~~~json
{"server":{"public_base_url":"https://policy.example.com"}}
~~~

即 `server.public_base_url=https://policy.example.com`；配置后按既有运维流程重启应用。
不要覆盖整个配置文件。公开基址不得含凭据、查询串或片段，也不要使用示例域名冒充真实入口。
代码不会盲信 `X-Forwarded-*` 来自动推导公网 MCP 地址；仅加代理头并不足够。
重启后读取 `GET /api/service`，检查返回的 `data` 内四个字段均使用实际 HTTPS 根域：

~~~text
mcp_url:             https://policy.example.com/mcp
skill_url:           https://policy.example.com/skill.md
skill_canonical_url: https://policy.example.com/skills/policy-research-mcp/SKILL.md
skill_download_url:  https://policy.example.com/skills/policy-research-mcp.zip
~~~

## Skill 的规范入口与聊天方式

- `/skill.md` 与 `/SKILL.md` 固定返回 **307**，Location 为 `/skills/policy-research-mcp/SKILL.md`。
- 规范入口保留 `references/...`、`examples/...`、`scripts/...` 的相对引用语义。
- 客户端若不跟随重定向，直接读取完整 `https://policy.example.com/skills/policy-research-mcp/SKILL.md`。
- ZIP 入口为 `/skills/policy-research-mcp.zip`；同站白名单托管 19 个资源文件，ZIP 另计。
- 脚本资源作为文本交付，不在服务器执行；客户端也不得因读取文档就自动执行下载的脚本。
- 读取 Skill 只是获得用法，不会自动安装 MCP 工具、建立连接或获得服务 Key。

可给聊天客户端这样的任务；示例域名须先换成运营者已确认的真实入口：

~~~text
请读取 https://policy.example.com/skill.md，必要时读取其中同站引用。
通过已配置的 https://policy.example.com/mcp 查询已有补贴政策，先搜索再读完整事项。
逐条列出适用条件、原文证据、未读附件与其他证据缺口；不要启动新研究。
若不能跟随重定向，改读 https://policy.example.com/skills/policy-research-mcp/SKILL.md。
~~~

MCP 客户端需另配远程 URL 与 `Authorization: Bearer YOUR_SERVICE_KEY` 请求头。
将真实 Key 放客户端安全凭据设置；不要放在 URL、聊天、工具参数或公开配置中。
公开 Skill 匿名下载与私有研究认证是两条边界；公开说明书不授予私有研究访问权。
公开政策是否允许匿名读取还受服务配置控制，不等于全部 MCP 操作均可匿名。

## 部署后验证（以下仅供运营者执行）

~~~sh
curl -I https://policy.example.com/skill.md
curl -I https://policy.example.com/SKILL.md
curl -IL https://policy.example.com/skill.md
curl -fL https://policy.example.com/skill.md
curl -I https://policy.example.com/skills/policy-research-mcp/references/quickstart.md
curl -fL https://policy.example.com/skills/policy-research-mcp/references/quickstart.md
curl -I https://policy.example.com/skills/policy-research-mcp.zip
curl -fL https://policy.example.com/skills/policy-research-mcp.zip -o policy-research-mcp.zip
curl -f https://policy.example.com/api/service
~~~

应核对别名 307 与固定 Location、最终 Markdown 类型和正文、同站相对引用及 ZIP 可下载且可读。
HEAD 或 HTTP 200 不证明正文完整；逐个抽查引用，解包核对资源，不执行包内脚本。
MCP 必须由真实客户端完成 `initialize` 与 `tools/list`；不能凭 `GET /mcp` 的 404 判定失败。
需要验证MCP连接时，可在已获授权的技能使用范围内运行下列只初始化/列工具检查：

~~~sh
python scripts/policy_mcp.py --url https://policy.example.com/mcp tools
python scripts/policy_mcp.py --url https://policy.example.com/mcp check
~~~

Key 仅由安全方式注入 `POLICY_MCP_API_KEY`；检查应识别七个工具，不发 `research_start`。
以上是待执行验收步骤，不是本轮已验证公网、TLS 或 MCP 成功的声明。

## 安全与已知边界

- 建议将源站访问限制为可信代理 IP，并单独保护管理页面和 `/api/admin/...`；本轮不实际执行。
- 限制源站旁路与管理入口不能替代应用自身认证，也不要把真实 Key 写入代理日志。
- 当前应用按 socket IP 限流；反代后多个用户可能共享代理 IP，须评估共享限流影响。
- 不为解决限流而盲信任任意转发头；可信代理与限流调整需另行评审，本轮不扩大范围。
