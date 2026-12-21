# 阶段一 · Clash Verge Rev 与网络分流

目标是一次配置好系统代理和 TUN。用户开不同的 Agent 时不用反复切换虚拟网卡。先保证当前会话可恢复，再动网络。

## 1. 检查正在用的环境

- 在 Clash Verge Rev 里打开配置目录。Windows 常见于 `%APPDATA%\io.github.clash-verge-rev.clash-verge-rev`，macOS 在 `~/Library/Application Support` 下，Linux 以应用实际目录为准。便携版或自定义目录可运行 `node "For AI To Read/workflow.cjs" inspect --clash-dir "<目录>"`。它只检查部分字段，读不到不等于未安装。
- 看版本、服务、活动订阅、订阅更新时间和可用节点数。对照 `profiles.yaml` 的当前项、全局扩展、该订阅自己的脚本与合并项，检查 `verge.yaml`、`config.yaml`、有效配置和实际连接。`clash-verge.yaml` 是运行产物，直接编辑会被刷新覆盖。不要输出完整文件、订阅 URL 或节点地址。
- 查系统代理、PAC、TUN、DNS、其他 VPN、Tailscale 路由、回环监听和端口占用。记录原来的模式、绕过列表、活动配置、选择的代理组、哪些开关由用户主动开启。先备份准备改的文件和系统设置。已有配置符合下表就原样复用，直接去第 5 节验证。

| 流量 | 应有路径 |
| --- | --- |
| 本机、局域网、Tailnet 地址和 `*.ts.net` | 直连，不进入外部代理 |
| 中国大陆站点 | DIRECT |
| Codex、Claude Code、Grok Build、Antigravity 的服务流量，住宅开关开 | 机场前置节点 → US-HOME → 目标 |
| 同上，住宅开关关 | 机场前置节点 → 目标 |
| 其余海外站点 | 普通海外组 → 机场节点 → 目标 |

## 2. 安装与导入

1. 优先复用已安装且能正常运行的 Clash Verge Rev。缺少客户端时，按操作系统和硬件架构从[官方稳定版发布页](https://github.com/clash-verge-rev/clash-verge-rev/releases/latest)下载。下载失败时先检查网络，重试仍失败就说明原因，请用户提供从官方获取的安装包。安装前核对来源、版本和架构，按官方发布的 SHA-256 摘要校验文件。校验失败或系统阻止安装时不要绕过检查。Windows 缺 WebView2 时按应用官方指引补齐，macOS 将应用放入 Applications。只为安装网络服务等确需权限的动作提权。
2. 若无有效订阅，通过客户端的订阅导入界面或安全输入取得用户的订阅链接，选择兼容 Clash / Mihomo 的格式。不要用在线转换站。确认下载的是配置、有效期正常、包含实际节点或健康的 `proxy-providers`。只有提示“剩余流量、到期”等的条目不算。订阅暂时不可达先查原网络、时间和现有代理，避免覆盖最后一份可用缓存。
3. 在应用中准备一份可切回的配置。优先给当前目标订阅关联**独立扩展脚本**。检查全局脚本和合并顺序，防止同一逻辑跑两遍。已有定制规则时先比对差异，把非冲突的公司内网、专用 DNS、其他组和例外保留下来。模板接管路由表和部分 DNS、嗅探设置，不能把它直接盖到未知脚本上。

## 3. 生成候选脚本

[模板](templates/clash-verge.js)定义 Clash 的 `main(config, profileName)`。下面四种方式按实际情况只用一种。命令只会在[私有目录](operations.md)生成 `profile.js` 并返回路径，不会覆盖活动配置。不要直接安装带空参数的模板。

| 住宅开关及输入来源 | 在工作目录执行 |
| --- | --- |
| 关 | `node "For AI To Read/workflow.cjs" clash` |
| 开，有可信的本地前置合并项，在脚本执行前已经注入唯一的 `US-HOME` | `node "For AI To Read/workflow.cjs" clash --from-profile` |
| 开，有私有节点文件 | `node "For AI To Read/workflow.cjs" clash --node-file "<工作流外的本机绝对路径>"` |
| 开，安全输入工具可提供不回显的管道 | 通过该管道把节点送入 `node "For AI To Read/workflow.cjs" clash --node-stdin` 的标准输入 |

- 已有工作正常的私有脚本就保留，别让用户再次输入。确认节点来自用户的住宅代理服务。不能把远程订阅里的同名节点直接当作用户的住宅节点。订阅链接和住宅节点链接用途不同。
- 支持 `socks://` 或 `socks5://` 后接整段 `用户名:密码@主机:端口` 的 Base64 或 Base64URL 编码，可带 `#备注`。解码后的凭据按原文读取，其中含 `@` 时请改用私有 JSON 或标准 URI 并对保留字符做百分号编码。分享链接和解码结果都含凭据，只能经私有文件或标准输入传递。不要在聊天、命令行、工具输出或在线解码器中展开。
- 需要补充时只取一条用户授权的 SOCKS5、HTTP 或 HTTPS 节点。可输入完整 URI，含保留字符的用户名和密码须百分号编码。也可由安全输入工具在本机写一条 UTF-8 JSON 对象，必填 `type`（`socks5` 或 `http`）、`server`、整数 `port`，按需带 `username`、`password`、`tls`、`sni`。HTTPS 使用 `type=http` 且 `tls=true`。其他订阅分享格式只在本机按供应商文档解析，勿猜测协议或丢掉证书校验。临时文件权限限本人。
- 没有 Node 时可在私有副本中用本机 JSON 序列化器一次替换 `/*AI_WORKFLOW_OPTIONS*/ null`。对象有 `residential`、`useLocalNode`、`tailnet` 三个布尔值，`aiPort` 为专用端口。住宅开启且不用本地合并节点时再加 `node` 对象。不要用字符串拼接、命令参数或在线工具处理明文。复制到目标目录前核实访问权限，生成的脚本可能包含明文凭据。
- 前置组对内联订阅优先美国节点，无匹配时用其他有效节点。动态 provider 由 `use` 引入，单独核查展开后的节点及其健康检查，组内检查不覆盖 provider。禁止把住宅节点、直连、空节点或循环拨号作为前置。住宅节点的 `dialer-proxy` 指向前置组，普通海外组独立选择。[代理组](https://wiki.metacubex.one/config/proxy-groups/)为空时模板指定 `empty-fallback=REJECT`，不要给住宅线路加自动直连或普通出口降级。
- 住宅开启时启用 `127.0.0.1:7898` 这一类专用入口，直接指定住宅线路。普通 `127.0.0.1:7897` 入口才按规则分流。按实际端口替换。专用入口会绕过普通规则，不能当系统或所有 Agent 的默认代理。关闭住宅选项时同步检查旧的专用入口引用，移除本工作流的旧绑定，保留第三方监听。
- 本机和内网豁免后，先匹配四组 GEOSITE、常用 AI 域名和 [Claude 入站地址段](https://platform.claude.com/docs/en/api/ip-addresses)，再让已识别的国内域名和国内 IP 直连，最后才用独立 Agent 进程兜底。不能笼统匹配 `node`、浏览器或整个 T3。住宅节点只走 TCP。模板使用 [HTTP、TLS 和 QUIC 嗅探](https://wiki.metacubex.one/config/sniff/)，住宅开启时只拦截命中 AI 规则的 UDP，避免回落到普通代理。验证实际客户端能否回到 TCP，特别留意未识别域名的连接。

## 4. 合并、核验和启用

1. 在目标订阅的扩展脚本编辑器安装候选内容，或在已确认应用不会回写时替换对应私有脚本文件，保持原文件权限。先在隔离副本验证完整合并结果，再切换。模板遇到同名组、专用端口冲突、DNS 白名单或节点缺失会停止。解决冲突后重试，防止客户端在脚本异常时悄悄用回原规则。
2. 查看最终生成配置。可用应用自带校验，或在独立私有目录预置匹配的 Geo 数据，用相同内核执行 `verge-mihomo -t -d "<隔离目录>" -f "<候选配置>"`。不要直接操作活动数据目录。缺 GEOSITE 先用客户端的 Geo 数据更新功能修复，核对 `anthropic`、`openai`、`xai`、`google-gemini`、`cn`、`steam@cn`、`geolocation-!cn`。更新失败保留上次可用数据。不得把缺关键规则的配置直接上线。
3. 新装优先用规则模式、Mixed 端口 `clash_mixed_port`、系统代理、服务模式、TUN 自动路由、自动识别网卡和登录后静默启动。Windows 样例使用 gVisor、`strict-route=false`、DNS 劫持 `any:53`。已有正常实现按平台保留。先验证系统代理，再开 TUN。无需新增 LAN 代理共享或对外开放控制器。
4. 核对 **最终** TUN 的 `route-exclude-address`，至少保留 `100.64.0.0/10` 和 `fd7a:115c:a1e0::/48`，保留原有私网和 VPN 例外。Verge 可能在脚本之后重新合并 TUN / DNS，要在实际生效的设置层修正。启用 fake-ip 时排除 `+.ts.net`、局域网域名。多设备开启时把 `+.ts.net` 解析交给 `100.100.100.100`，分别检查内核 DNS 和系统解析。保留系统代理默认绕过，合并 localhost、局域网、`*.ts.net` 和需要的 Tailnet 地址。不同系统不一定支持 CIDR，不能假设一串通配符在所有程序中等效。
5. 检查代理组选择、规则顺序、监听范围，确认服务重载成功。若原本已经启用 Tailscale，立即检查旧连接。新装 Tailscale 的 DNS 和实际跨设备验证留到阶段三。

### 宿主机和虚拟机同时使用代理

先核对上游 DNS 返回的合成地址、来宾的 `dns.fake-ip-range` 和实际 TUN 路由。两层使用同一地址池时，来宾可能再次接管发往上游的连接，出现超时或证书名称不符。先排查地址重叠，保留证书校验。

例如，宿主机使用 `198.18.0.0/16` 时，确认 `198.19.0.0/16` 未被占用后，可在来宾的本地合并项中设置 `fake-ip-range: 198.19.0.1/16`。使用显式 `route-address` 时同步调整对应路由，保留其他网段。模板默认使用 `198.18.0.1/16`，仅沿用 `198.18.0.0/15` 内前缀长度 15–30 的 IPv4 地址池。已有其他自定义网段时先保留原配置，在隔离副本中协调地址池和路由，再检查重载后的 DNS、路由和两种入口的实际流量。

## 5. 验收与恢复

- 用无敏感数据的代表性请求分别访问一个国内站、一个普通海外站、四类服务的可达端点和本机服务。看 Clash 连接详情中的匹配规则及实际代理链。HTTP 401/403 只能证明端点响应，不能证明账号可用。专用入口另测。住宅节点开启时可在本机比较用户已认可的出口检测结果，只报告是否匹配，不发真实 IP。
- 确认通过普通入口访问 AI 端点时也命中相同线路。不能只访问普通查 IP 网站就判定 AI 的出口。确认客户端订阅刷新、脚本重载后规则仍在。不要为了模拟故障断开用户正在使用的代理。
- 分开记录**订阅能否刷新、缓存节点能否连接、上游节点证书是否通过校验、目标站点 HTTPS 是否正常**。收到 403 或登录页时保留可用缓存。订阅自带 `skip-cert-verify: true` 时告知用户，目标站点的证书不能证明前置节点的身份。不要为消除连接错误自行关闭证书校验。
- 启用住宅线路时检查每个可被选中的前置节点。若前置节点身份未验证，且住宅代理使用未加密的 SOCKS5 或 HTTP 认证，要说明住宅凭据可能暴露，单独标记安全检查未通过。优先使用证书可验证的前置节点及支持 TLS 的住宅代理。不要把短时间内出口 IP 一致当成静态住宅属性的证明。
- 核对失败时暂停受影响 Agent 的新登录。先切回上一份可用订阅及脚本，再还原原有系统代理、TUN 和 DNS，验证基础网络、当前对话及原远程通道。不要清空用户订阅或永久关闭其他 VPN。

参考 [Clash Verge Rev 扩展脚本](https://www.clashverge.dev/guide/script.html)、[Mihomo 拨号代理](https://wiki.metacubex.one/config/proxies/dialer-proxy/)、[规则](https://wiki.metacubex.one/config/rules/)、[TUN](https://wiki.metacubex.one/config/inbound/tun/)、[DNS](https://wiki.metacubex.one/config/dns/)和[独立监听](https://wiki.metacubex.one/config/inbound/listeners/)。
