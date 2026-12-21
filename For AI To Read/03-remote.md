# 阶段三 · 浏览器远程访问与 Agent 跨设备协作

仅 `"multiple_devices": true` 时执行。先确认能使用阶段二的本地 T3 入口。`"link_agent_environments": false` 时做到客户端访问验证就够了。云中继、路由器端口转发和第二台运行 Agent 的电脑都不是手机访问的前提。

## 1. 确定主机、客户端与网络

- **工作主机**运行 T3 Code 和所需 Agent。**访问端**可以是只有 Tailscale 和浏览器的手机、平板或另一台电脑。**协作主机**有自己的 T3 和 Agent。只配置已授权且用户确实要用的设备，不自动关联全部在线设备。
- 先查 `tailscale version`、`tailscale status --json` 和 `tailscale serve status --json`，在本机核对所属网络、设备 DNS 名、原服务的路径和端口。仅当 `"link_agent_environments": true` 时用 `t3 environment list --json` 检查关联方向和可达性。不能把不同用户或不同 Tailnet 的同名设备当作同一台。
- 缺少时从 [Tailscale 官方下载](https://tailscale.com/download)安装对应系统版本。每台需要访问的设备登录同一授权 Tailnet，完成必要的设备批准。已有连接不要 `logout`、`up --reset` 或重置网络偏好。手机端由用户在自己的设备上完成系统 VPN 许可。不要在手机上运行 `t3 pair`。
- 与 Clash 共存时，分别确认系统可解析对应的完整 `*.ts.net` 名、目标地址属于预期设备、路由经过 Tailscale、普通 HTTPS 请求不被外部代理接管。Windows 可用 `Resolve-DnsName`，macOS 可用 `dscacheutil -q host -a name`，Linux 可用 `getent hosts`。查不到时先检查阶段一的 fake-ip、DNS 策略、系统绕过、TUN 排除和 Tailscale 的 DNS 接管，别先重置网络。

## 2. 先决定名称，再配置 HTTPS

1. 在 Tailscale 管理后台 DNS 页检查 [MagicDNS](https://tailscale.com/docs/features/magicdns)。需要时按现有授权启用。
2. 检查 [Tailnet DNS 名](https://tailscale.com/docs/concepts/tailnet-name)。已经选好易记名称就复用。初次仍为默认名时，按 README 引导用户在 Rename tailnet 的候选中选择。改名会影响整个网络及既有链接，未获授权保持原名。不要为了好记擅自更名。已用于 HTTPS 的随机名称会受重新生成限制。
3. 检查 [HTTPS Certificates](https://tailscale.com/docs/how-to/set-up-https-certificates)。首次启用前告知证书的完整域名会出现在公开的证书透明度日志中，先处理含私密信息的机器名。由具备权限的人在官方页面完成必要确认。限制网络访问的策略照常生效。
4. 核对客户端能否按现有策略访问主机对应的 Tailnet TCP 端口。若需授权，只在现有策略中增量允许指定访问端到该主机所需端口，不要改成全网互通。

## 3. 建立到本机 T3 的私有 HTTPS 入口

参考布局是 Tailnet HTTPS `443` → `http://127.0.0.1:7800`。以 `tailscale_https_port` 和实际 T3 本地端口为准。保留用户原有的 T3 Connect 和 LAN 选项，不靠它们代替本次 Tailnet 验证。

- 检查 Serve 顶层和 `Foreground` 会话中的映射与 `AllowFunnel`。`inspect` 的 `httpsToT3` 只列出匹配本机 T3 回环端口的持久私有 HTTPS 根映射，确认有效后复用。`foregroundHttpsToT3` 会随前台进程退出而失效。`funnelToT3` 表示匹配入口允许公网访问，须立即告知用户，不能作为私有入口交付。`anyFunnel` 还包括其他服务，状态未知时先核实。不要覆盖现有服务或擅自关闭它们。端口冲突时另选空闲的私有端口并记入实际 URL。
- 只选一种管理方式。桌面版可在 Settings → Sharing & access → Tailscale HTTPS 操作。后台服务可在本机用下面的 [Serve 命令](https://tailscale.com/docs/reference/tailscale-cli/serve)添加持久转发，也可由 T3 管理转发并按第 4 节直接配对。Linux 上让 T3 管理前先核对当前用户的 Tailscale operator 权限。缺少权限时由已获授权的管理员管理 Serve，不要自行提权或启动第二个 T3 服务。

```text
tailscale serve --bg --https=443 http://127.0.0.1:7800
tailscale serve status --json
```

- 核验 Web 处理器的域名、HTTPS 端口、根路径、回环目标和 Funnel 状态。日常地址取 Serve 返回的 `https://<主机名>.<Tailnet DNS 名>/`，非 443 时带实际端口。不要猜域名、跳过证书校验、开放路由器公网端口或启用 Funnel。
- WSL 模式要在真正持有 Tailscale 的系统验证回环转发。T3 在 WSL、Serve 在 Windows 时，先从 Windows 访问对应本地入口。

## 4. 分开处理两种授权

**浏览器或客户端控制主机。** 在工作主机的 T3 生成一次性配对入口，优先使用 Sharing & access。由 T3 CLI 管理 Tailnet HTTPS 时，在该主机的私有终端用 `t3 pair --tailscale`，非默认端口加 `--tailscale-serve-port <实际端口>`。普通 `t3 pair` 给出的地址可能只适用于局域网。命令会显示凭据，绝不在会把输出写进对话的工具内执行。让用户直接在目标设备打开或扫描，核对指向正确主机和私有 HTTPS 地址。码过期只为本次设备重新生成。配对 URL、二维码和日常根地址分开。需要从一个界面使用多台电脑时，在同一客户端分别添加目标环境。

**主机 A 的 Agent 向主机 B 委派。** 仅当 `"link_agent_environments": true` 且存在另一台授权工作主机时执行。

1. 在 A 检查 T3 的 Linked environments。T3 工具可用时先用 `t3_environment_links`，未关联时用 `t3_environment_link` 传用户给出的设备提示，在安全卡片中操作。不要在聊天中收取 B 的配对码。
2. 其他环境可用 A 的 Settings → Environments → Linked environments → Link。必要时在 **B** 的本机界面签发短期配对授权，在 **A** 的安全配对界面输入。使用已确认的 B 的实际 URL。只读可用于检查，但需要实际委派时选择用户授权的最小可操作权限。现有 Full Access 不传播到新设备。
3. 关联有方向，A → B 不自动包含 B → A，也不能经 B 自动访问第三台电脑。用户需要双向协作时，分别建立并验证两个方向。已有正确关联离线时先查电源、网络和服务，别删除重建。只有手机时跳过关联，标为“无第二台工作主机”，手机远程访问照常验收。

## 5. 实测、诊断和撤销

- 在另一台获准接入 Tailnet 的设备上打开实际 HTTPS 根地址，确认主机、页面、会话和实时更新。优先在另一张网络上测一次。核实用的是 Tailnet 地址，排除 T3 Connect 或 LAN 自动切换带来的误判。只从本机打开 URL 还不算远端已验证。
- 客户端分别核对已添加的环境。对于需要协作的主机，在每个方向检查 `t3 environment list --json` 的状态和访问级别，再做获准的只读能力检查。只有用户明确授权派发测试时才实际派任务，使用无敏感数据的最小验证。报告中区分“关联可达”和“委派实测成功”。
- `tailscale ping <对端>` 可达而网页失败时，按本地 T3、Serve 目标、DNS / 证书、ACL、浏览器配对和实时连接逐项定位。网页可用但 Agent 看不到另一环境时单查 Linked environments 和权限。别把应用授权问题归因于 NAT。
- 撤销时只移除本次新增的客户端会话和关联，必要时在另一端的 Sharing & access 撤销授权。对本次单独创建的根映射才执行 `tailscale serve --https=443 --set-path=/ off`，替换实际端口。由桌面版创建的映射从原入口撤销。禁止全局 `serve reset`。复测之前的服务与链接。

参考 [T3 远程访问、设备配对与环境关联](https://t3.codes/docs/remote-access)和 [T3 CLI](https://t3.codes/docs/cli)。
