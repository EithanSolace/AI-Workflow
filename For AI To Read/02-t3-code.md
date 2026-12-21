# 阶段二 · T3 Code 和所选 Agent

完成标准是用户能从浏览器进入正确的本机环境，并且知道每个选中 Agent 到底能不能用。只看到进程、二进制或模型列表还不够。

## 1. 找到实际运行的 T3

1. 在执行任务的用户身份下查 `t3 --version`、`t3 status --json`、`t3 service status` 和监听端口。核对桌面版、后台服务和前台进程分别使用的目录。优先看 `--base-dir`、`T3CODE_HOME`，否则通常在 `~/.t3`。`userdata/server-runtime.json` 的端口可能已过期，要核对进程和 HTTP 响应。不要打印完整运行文件或访问凭据。
2. 已有可用环境就连接它。不要为了获得一个固定端口而新建另一份 userdata，否则可能看不到历史项目。备份准备改动的 `service.env` 和必要的用户配置，保留现有实例 ID、账号目录、模型偏好、MCP、插件和项目。不要复制别人的 `settings.json`、密钥库、数据库或整个 Agent 主目录。
3. 缺少 T3 时用[官方安装指引](https://t3.codes/docs/install)的稳定版 CLI。Windows 对应 [install.ps1](https://t3.codes/install.ps1)，macOS / Linux 对应 [install.sh](https://t3.codes/install.sh)。下载到私有临时目录，核对 HTTPS 来源和脚本用途后按官方流程执行。也可复用桌面版附带的 `t3`。重开命令环境后确认版本。只为缺的 Agent 准备 Git、兼容的 Node.js 或系统依赖，不替换现有开发环境。
4. `"t3_background_service": true` 时，先核对是否已有登录后自启的健康服务，有则复用。只有前台实例时，保留原目录和可用端口，在没有活动任务且能恢复连接时再切换。切换前不能中断当前会话，暂时无法切换就标明“前台可用，后台自启待配置”。新装先查 `t3_port` 是否空闲，在实际 T3 主目录的 `service.env` 逐项设置 `T3CODE_PORT=7800` 和 `T3CODE_HOST=127.0.0.1`，替换为真实端口。运行 `t3 service install`，再查 `t3 service status`。已有服务确需重启时，确认空闲且有恢复路径后运行 `t3 service restart`。
5. `"t3_background_service": false` 时新装用前台 `t3 serve --host 127.0.0.1 --port 7800`，替换为实际可用端口。启动时可能显示一次性配对凭据，在主机私有终端运行，避免把输出回传到对话。保留进程并说明关闭终端的影响。现有后台服务不因开关为关而被卸载。无论哪种方式，复用已授权的 LAN 或 Connect 设置，新建时默认仅回环。Tailnet HTTPS 可直接转发到回环，无需开放新的 LAN 或公网监听。不要盲跑 `t3 up --yes`。
6. 确认本机 `http://127.0.0.1:<实际端口>/` 能返回 T3 页面并与正确的后端建立会话。官方本机首次授权流程需要配对时在本机完成。不要把一次性引导链接当作日常入口。Windows 用户服务在用户登录期间运行，macOS 查用户 LaunchAgent，Linux 查 systemd 用户服务与退出会话后的实际状态。参见[后台服务](https://t3.codes/docs/background-service)。

### 后台服务的安装与验收

- **离线安装。** 若 `t3 service install` 需要下载运行时，先核对所需版本、系统和架构。以 Windows 上实测的 T3 0.1.16 为例，可在 T3 主目录的 `runtime/versions/0.1.16/` 预置同版运行时，再重试安装。按[操作与交付](operations.md)核对来源和摘要，只补缺失的程序文件，不复制用户数据。其他版本先确认实际目录。没有可信安装包就等联网后重试。
- **Windows 任务排队。** 若 T3 和多个系统任务一起排队，先查是否仍在审核模式、首次设置是否完成、目标用户是否已登录桌面。手动运行后台动作只能验证程序可用。不要反复注册任务或自行接受系统许可。
- **登录自启。** 核对目标用户最近正常登录时的触发记录、服务进程、监听端口和页面响应。证据不足时，在获准且不会中断工作的情况下对比登录前后的状态，期间不手动启动 T3。仅注册任务时标明“自启待验证”。页面返回 HTTP 200 后，还要单独确认浏览器会话已授权。

## 2. 安装和接入

在目标环境的 Welcome 或 Settings → Providers 操作，逐个处理 `plan.selected`。下表是常用 Agent 的接入示例，表外的 Agent 也按[通用接入步骤](#discover)处理。先识别驱动、真实命令和账号，再决定是否添加。应用自带安装和登录流程优先。缺 CLI 时按相应官方指引安装。命令行能运行但后台找不到时，先核实用户身份、版本管理器和服务 PATH，再在实例中填实际 Binary path。Windows 用 `Get-Command` 查路径，本地 ACP 需要确认实际的可执行文件。macOS / Linux 用 `command -v`。CLI 登录在执行任务的主机上进行，客户端浏览器只负责交互。

准备好程序后运行 `node "For AI To Read/workflow.cjs" t3-draft`。它按当前用户的 `T3CODE_HOME` 或默认目录只读比对配置。遇到自定义 `--base-dir` 要先让本次检查进程使用同一目录。`review` 标出可复用、已停用、缺程序或同名冲突的项目。`addUnderProviderInstances` 按 T3 0.1.16 的格式为缺少的 Codex、Claude Code、Antigravity、Grok Build、OpenCode 和 DeepSeek Harness 实例生成草稿。空对象表示本次没有要直接新增的草稿。草稿可能包含本机程序路径，勿分享。

遇到 `check-existing-driver-or-id` 时，核对同名、同 ID 或使用其他启动方式的已有实例。确认是同一 Agent 就复用或修正原条目。若实际是不同产品，使用可区分的名称和独立 ID 接入。不要仅凭名称复用、覆盖或重复新增。

优先通过当前版本的 Providers 界面应用差异。无图形界面时，仅当目标版本确实支持相同的配置结构、服务已安全停止且完成备份，才可以向原 `userdata/settings.json` 的 `providerInstances` 逐项合并缺少的键。先核对 CLI 路径、实际代理端口和登录主目录。不要用整个草稿覆盖文件或替换现有数组。若当前 T3 正在承载本次会话，不能为此直接停服。保存后检查 JSON、恢复服务、重新验证。版本不符时按当前版设置界面和文档操作。

| 配置项 | 目标和操作 |
| --- | --- |
| `codex` | [Codex](https://t3.codes/docs/providers-codex)，驱动 `codex`。复用当前用户 Codex CLI 和既有 `CODEX_HOME`，通常是 `~/.codex`。缺失用 Set up 安装。`codex login status` 查登录，未登录才执行 `codex login`。优先 Use existing CLI。自定义 `CODEX_SQLITE_HOME` 仅在已有布局确实需要时保留，不搬数据库或改成空的 shadow home。 |
| `claude_code` | [Claude Code](https://t3.codes/docs/providers-claude)，驱动 `claudeAgent`。先核对阶段一的出口和 `holdNewClaudeLogin`。通过 Set up 或官方安装器准备 `claude`，用 `claude auth status` 查状态，必要时 `claude auth login`。复用实际 `CLAUDE_CONFIG_DIR`，通常为 `~/.claude`。不要改全局 HOME 或覆盖插件。 |
| `antigravity` | [Antigravity](https://t3.codes/docs/providers-antigravity)，驱动 `antigravity`。先检查 T3 管理的登录和运行时。缺失时用 Set up 和 Google 登录，可复用兼容 `agy` 或由 T3 安装托管运行时。Windows 也查 `~/.gemini/bin/agy.exe`。IDE、终端与 T3 登录可能独立。 |
| `muse_code` | [Muse Code](https://t3.codes/docs/providers-muse)。安装官方 CLI，运行 `muse login`，启用 Muse Code。单独核对授权，状态卡可能只证明 CLI 可用。 |
| `grok_build` | 本工作流使用本机 Grok CLI 加 [Local ACP command](https://t3.codes/docs/providers-acp)，见下一节。按驱动和参数辨认，不能凭显示名判断。 |
| `opencode` | [OpenCode](https://t3.codes/docs/providers-opencode)，驱动 `opencode`。检查 `opencode --version`。新装 2.x 可用 `npm install -g @opencode/cli`。已有 1.x 不自动跨大版本迁移。按实际模型提供商执行 `opencode auth login`，保留项目和用户的 `opencode.json(c)`、连接和工具。 |
| `pi` | [Pi](https://t3.codes/docs/providers-pi)。先检查版本和 Node 依赖。按当前官方安装指引安装 Pi，在 `pi` 中用 `/login` 登录需要的提供商，再启用 Pi。 |
| `fx` | [fx](https://t3.codes/docs/providers-fx)。检查平台和版本，安装官方 CLI，执行 `fx login`，核对后端并启用 fx。 |
| `kiro` | [Kiro](https://t3.codes/docs/providers-kiro)。按平台要求安装 `kiro-cli`，执行 `kiro-cli login`，启用 Kiro。当前平台不支持时标注限制。 |
| `deepseek_harness` | [DeepSeek Harness](https://www.deepseek.com/harness)，使用 [Local ACP command](https://t3.codes/docs/providers-acp) 启动 `dsh --profile acp`。与 Grok Build 共用 `acpRegistry` 驱动，按命令和参数分别识别。 |

<a id="discover"></a>
### 通用接入步骤

由执行配置的 AI 完成以下工作。遇到 `setup: "discover"` 时，即使 `addUnderProviderInstances` 为空，也要继续。

1. **确认产品。** 把键名当作查找线索。核对当前 T3 的 Providers、厂商官方文档和本机版本。不要把键名当作要运行的命令、包名或下载地址。若多个键指向同一产品，合并处理一次，沿用该产品的网络和登录要求。若疑似拼错开关或有几个同名产品，先结合上下文核实，仍有歧义时只询问该项。
2. **查找已有实例。** `inspect` 的 `candidate` 和 `t3-draft` 的 `verify-candidate` 只说明名称、ID 或驱动相似。`cliFound: null` 表示还没确认 CLI。核实实际驱动、来源、命令及参数、账号和模型，匹配时复用或启用原实例。即使显示 `unknown` 或 `discover-and-connect`，也检查是否已有改名的实例。
3. **补齐接入。** 缺少实例时先查 T3 原生入口，再查 [ACP 注册表或本地 ACP 命令](https://t3.codes/docs/providers-acp)。按官方说明安装缺失的程序，核对当前版本的启动方式，添加并启用实例。以 `"kimi_code": true` 为例，若采用 Kimi Code 的[官方本地 ACP](https://www.kimi.com/code/docs/kimi-code-cli/reference/kimi-acp)，确认本机版本支持后，在 T3 填写 `kimi` 的实际可执行文件路径和单独的参数 `acp`。
4. **按第 3、4 节验收。** 检查连接、登录、模型和实际请求。无法确认官方接入方式、平台不兼容或账号缺少权益时，记录尝试过的路径和具体阻碍，继续其余项目。不能用另一个 Agent 调用同名模型来代替接入。

### Grok Build 的两种入口

- 参考环境使用 `driver=acpRegistry`、`source=local`。先查 `grok --version` 和 `grok agent stdio --help`。缺少时按 [Grok Build TUI 安装指引](https://docs.grok.com/build/agents-window/help/getting-started/install)安装支持该命令的官方版本。必要时用 `grok login`。Windows 也查 `~/.grok/bin/grok.exe`。
- 在 Providers → Add provider → Show more → Local ACP command 中，显示名为 `Grok Build`，命令填 Grok 可执行文件的实际绝对路径，参数分两行，第一行 `agent`，第二行 `stdio`。检查连接完成和模型返回。保留已有实例 ID。不要在会话里裸跑长期等待输入的 stdio 进程。
- T3 的[内置同名入口](https://t3.codes/docs/providers-grok)可能使用 `cursor` 驱动与独立登录。若用户早已在用可用的内置实例，先复用。没有兼容 ACP 命令且需新授权时，说明差异，仅在用户选择该方案后改用内置实例。避免并排创建两个同名条目，不迁移旧线程或把一个入口的凭据交给另一个入口。

### DeepSeek Harness 的本地 ACP 接入

1. **先找已有实例。** 检查 `driver=acpRegistry`、`source=local`、命令和参数。`dsh --profile acp` 与 `dsh acp` 都能启动 [ACP 服务](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/acp-app/README.md)。Windows 上也可能是桌面版以 `ELECTRON_RUN_AS_NODE=1` 运行内置的 `dsh-desktop-host/lib/cli.js`。保留原实例 ID、账号目录、`--patch` 参数和模型偏好。遇到自定义启动脚本或同名冲突先核对，避免重复添加。
2. **检查命令。** 在 T3 服务所在主机用同一用户运行 `dsh --version` 和 `dsh --profile acp --help`。已有[桌面版](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)可用菜单里的 Manage dsh Command 安装命令，也可直接用内置启动器。Windows 常见位置为 `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd`。缺少可用程序时，从官网安装桌面版，或确认 Node.js 版本符合[官方 CLI](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md)要求后运行 `npm install -g @deepseek-ai/dsh`。无需同时安装两份。
3. **只补缺项。** 在 Providers → Add provider → Show more → Local ACP command 中填显示名 `DeepSeek Harness`，按草稿填命令绝对路径，参数按顺序每行一个。已有实例停用时在原条目上启用。让 T3 管理标准输入输出，不单独启动等待连接的进程。不要复制 Grok 的代理或遥测变量。

   - 原生 `dsh` 或 `dsh.exe` 直接填写程序路径和两行参数 `--profile`、`acp`。
   - [Windows 上的 T3 0.1.16](https://github.com/pingdotgg/t3code/issues/49364) 不直接运行批处理文件。桌面版草稿使用 `DeepSeek Harness.exe`，在上述参数前依次加 `--expose-internals` 和内置 `dsh-desktop-host/lib/cli.js` 的完整路径，仅在该实例设置 `ELECTRON_RUN_AS_NODE=1`。npm 版草稿使用兼容的 `node.exe`，首个参数为 `@deepseek-ai/dsh/lib/bin.js` 的完整路径。
   - 若 `review` 显示 `check-acp-launcher`，或原实例用 `.cmd` 启动失败，核对当前版本官方启动器的程序、脚本和参数，再在 Providers 中修正。不要把整个命令拼成一行或交给 shell 执行。

4. **核对模型和授权。** 复用同一用户的 `DSH_HOME`，确认 ACP 实际选中的提供商和模型。用 DeepSeek 账号时在桌面版完成登录。使用 API 时按[模型设置指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/providers.zh.md)在 Harness 的模型设置中配置密钥。桌面版已登录时也要确认 ACP 没有误选需要 API Key 的 `deepseek-official`。
5. **必要时指定账号模型。** 若要沿用已授权的 `deepseek-account`，优先在 T3 的模型选择器中选择该账号可用的模型。若需覆盖 ACP 的默认模型，在[私有目录](operations.md)新建以下 YAML 文件，将占位符换成该账号实际可用的模型 ID，再在原参数后逐行追加 `--patch` 和文件绝对路径。文件不含凭据。已有补丁先核对，避免重复叠加。

   ```yaml
   - id: acp
     config:
       provider: deepseek-account
       model: <账号可用的模型 ID>
   ```

6. **复查。** 刷新 Providers，确认 ACP 握手和模型列表，再按第 4 节验证实际回复。运行 `inspect` 和 `t3-draft` 复查，标准接入应显示 `deepseek_harness` 已启用、可复用，且不再生成它的新增草稿。授权、额度或版本有问题时单独记录。

## 3. 对齐实际环境

- 参考机使用各 Agent 直接登录。Codex 和本地 Grok ACP 实例单独设置 `HTTP_PROXY`、`HTTPS_PROXY` 指向 Clash **普通** Mixed 端口，值类似 `http://127.0.0.1:7897`。用 `plan.network.codexAndGrokEnvironment` 作参考，换成运行中的端口。不要把住宅节点凭据、专用监听或已停用的远端 API 转发服务设为全局代理。Grok 参考实例还设了 `GROK_TELEMETRY_ENABLED=false`。
- 合并 `NO_PROXY`，至少保留回环、`.ts.net`、`.local`、实际局域网和 Tailnet 地址。对不支持 CIDR 的工具补充确切主机名，实测本地回调和远端环境。其他 Agent 先走系统代理和 TUN，只有实测缺口才新增实例级环境变量。OpenCode 等多模型客户端按实际服务域名分流。不得把某个代理变量强加给所有子进程。
- 优先保留原有模型偏好。全新环境且有相应 Claude 权限时，可沿用参考机的分工，主对话与备用选择 Opus，轻量文本生成用 Haiku，源码管理和审阅用 Sonnet。只从当前实例实际可用的模型中选，不写死旧版本号。未选择 Claude、未登录或不可用时保留现有可用选择，按用户已启用且可用的实例设置新环境默认值，不私自切换账号、付费渠道或放宽权限。

## 4. 验收与恢复

刷新 Providers。逐个检查程序或托管运行时、正确的实例、授权状态、可选模型和网络。若已有合规的成功会话，用其作为验证依据。没有时，在允许的费用和权限范围内用无私密数据、无文件修改的最小测试。未经授权不创建付费任务或新线程。不能实际请求就标明“已配置，实际请求未测”。不可用时先分清 PATH、登录、模型权限、配额、网络和协议版本，单项失败继续其他项。

再次核对浏览器、真实监听和服务自启方式。若改动失败，只撤销本次新增的实例或还原所改环境变量，恢复原 `service.env`、入口和模型偏好。不得用卸载整个 T3、删除用户目录或登出全部账号来排障。阶段三未开启时直接交付。
