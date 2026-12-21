# AI Workflow

[简体中文](#zh-hans) · [English](#english)

Clash Verge Rev + T3 Code + Tailscale

**[下载 ZIP / Download ZIP](https://github.com/EithanSolace/AI-Workflow/archive/refs/heads/main.zip)**

<a id="zh-hans"></a>

## 问：我有什么需求，要配置你这个AI Workflow？

**答：** 如果你有以下需求之一，那么你可能需要配置这个AI Workflow：

1. 你想要使用Claude且不被封号。
2. 你已经厌烦了在不同设备之间复制粘贴信息，想要Agent能够跨设备协作。
3. 你已经厌烦了每次使用某些Agent时都要手动打开“虚拟网卡模式”，然后在使用某些国内软件时又要手动关闭“虚拟网卡模式”，想要一个智能的路由规则。
4. 你希望在浏览器中打开一个网页，就可以选择任意一个Agent、调用任意一个模型来控制你的任意一个设备。

## 问：讲讲这个AI Workflow是干什么的？

**答：** 利用Agent运行本项目可以让你得到一个AI Workflow，简言之，**这个AI Workflow=带路由规则的Clash Verge Rev+T3 Code+Tailscale**。阶段一和阶段二用于配置单设备工作环境，阶段三用于实现远程访问及多设备协作，阶段四用于进一步优化跨设备通信质量，你也可以根据自己的需求选择需要的功能。

## 问：这个AI Workflow有什么局限性？

**答：** 对国内部分Agent的支持不足，对于国内Agent，目前此AI Workflow只默认支持DeepSeek Harness接入。为什么此AI Workflow不默认支持MiniMax Code/Qwen Code/Kimi Code/ZCode接入？你可以尝试进行接入，在configuration.json中手动添加一行就行，但是如果你添加他们是为了享受便利性和免费的服务，我不建议这么做。

## 需要准备的材料：

- **必备材料**
  - 机场订阅文件链接。
  - 一个已经可用的Agent，例如Codex或DeepSeek Harness。
- **可选材料**
  - 静态美国住宅IP代理服务。（若使用Claude则必选。）（问：什么是静态美国住宅IP代理服务？答：静态美国住宅IP代理服务是指通过固定不变的美国住宅网络IP地址代理上网，使你的网络访问看起来来自美国本地家庭用户。例如你可以在 <https://proxy.amlkai.com/> 上订阅，此处仅为举例说明这是什么东西，绝非广告！）。
  - 国内云服务器。（若有多台设备打算协同工作，且跨网络远程访问出现了设备之间连接不稳定、延迟过高等问题，例如校园网的对称型 NAT（Symmetric NAT）与家里的双重 NAT（Double NAT）叠加会导致 Tailscale 的 UDP 打洞失败，则可以考虑使用国内云服务器搭建自建中继节点，以改善通信质量。）

## 修改 [configuration.json](configuration.json)：

1. 想用的 Agent 设为 `true`，不用的设为 `false` 或直接省略。想接入列表以外的 Agent，可以自己加一行，比如 `"kimi_code": true`。
2. 如果你拥有并打算使用静态美国住宅IP代理服务，将 `use_us_static_residential_isp_proxy` 更改为 `true`。
3. 如果你打算通过其它设备远程访问T3 Code，如果你有多台设备打算协同工作，将 `multiple_devices` 更改为 `true`。进一步地，如果你拥有并打算使用国内云服务器，将 `use_peer_relay` 更改为 `true`。
4. 其它你想要自行进行更改的设置。

<details>
<summary>开关和端口说明</summary>

| 开关 | 怎么选 |
| --- | --- |
| `codex`、`claude_code`、`antigravity`、`muse_code`、`grok_build`、`opencode`、`pi`、`fx`、`kiro`、`deepseek_harness` | 想在 T3 Code 里用哪些 Agent？`false` 只跳过本次配置，已有的软件和账号会保留。 |
| `use_us_static_residential_isp_proxy` | 四类 AI 服务是否经机场再走静态美国住宅代理？尤其注意本工作流使用 Claude 时请选 `true`。 |
| `multiple_devices` | 只在本机用就改为 `false`，下面两个开关 `link_agent_environments` `use_peer_relay` 也会一起跳过。 |
| `link_agent_environments` | 此开关只在 `multiple_devices` 为 `true` 时启用。只用手机、平板或浏览器远程操作，改为 `false`。要让电脑之间互相委派任务，改为 `true`。 |
| `use_peer_relay` | 此开关只在 `multiple_devices` 为 `true` 时启用。已有云服务器且打算搭建或复用 Tailscale 自建中继时改为 `true`。 |
| `t3_background_service` | 登录系统后在后台运行 T3 Code。 |

端口尽量使用下表的首选值。已有可用配置会优先复用。

| 端口 | 用途 |
| --- | --- |
| `clash_mixed_port` | `7897`，Clash 常规分流 |
| `clash_ai_port` | `7898`，住宅代理开启时的本机专用入口 |
| `t3_port` | `7800`，T3 Code 本地网页 |
| `tailscale_https_port` | `443`，Tailscale 内网 HTTPS |
| `peer_relay_port` | `40000`，云服务器上的中继 UDP 端口 |

</details>

打开一个你已有的Agent（例如Codex或DeepSeek Harness，而不是网页版AI对话！），将AI Workflow文件夹作为工作目录打开，输入提示词“`开始配置`”并发送。

**通用原则：** AI自主运行所有阶段，仅在确实缺少必要信息或权限时，再要求用户介入。如果你不放心，可以更改提示词为“`开始配置，在每个阶段完成后停止，让我验收，再进入下一个阶段。`”AI会优先复用已有的软件、配置及登录授权，仅对缺失或需要调整的部分进行配置。修改重要配置前，AI会进行必要的备份。

## Agent将会自动完成以下配置：

### 阶段一：网络环境配置

在这一阶段你会被AI要求：提供机场订阅文件链接。

若 `"use_us_static_residential_isp_proxy": true`，你会额外被AI要求：提供静态美国住宅IP代理服务的节点链接。

AI会自动帮你：
- 下载并安装Clash Verge Rev，配置路由规则。

在这一阶段结束后，你将获得以下路由规则：

```text
访问国内站点：你的电脑->目标网站。
访问海外站点，
    Codex/Claude Code/Grok Build/Antigravity相关的网站，
        若 "use_us_static_residential_isp_proxy": true：你的电脑->机场节点->静态美国住宅IP->目标网站。
        若 "use_us_static_residential_isp_proxy": false：你的电脑->机场节点->目标网站。
    其它网站：你的电脑->机场节点->目标网站。
```

### 阶段二：T3 Code配置

在这一阶段你会被AI要求：登录/注册你打算使用的Agent的账号。

AI会自动帮你：
- 下载并安装T3 Code。
  - 逐个检查你设为 `true` 的 Agent，包括你自己添加的。优先复用已有安装，缺少时按官方说明安装并尝试接入，分别报告登录和实际调用结果。

在这一阶段结束后，你可以在浏览器中打开T3 Code，集中使用各个Agent。

### 阶段三：远程访问及多设备协作配置

若 `configuration.json` 中的 `"multiple_devices": true`，进入这一阶段。

在这一阶段你会被AI要求：登录/注册Tailscale账号，更改Tailnet域名（问：什么是Tailnet？答：就是Tailscale组建的加密虚拟私有网络。），在其它Tailscale网络内的设备上运行“`t3 pair`”命令并获取token。

AI会自动帮你：
- 下载并安装Tailscale。
  - 将该设备加入你自己的Tailnet。
  - 配置MagicDNS。
  - 配置T3 Code环境，添加其它Tailnet内的设备，授权Agent跨设备协作。

在这一阶段结束后，假设你的各个设备都接入了Tailnet，那么你可以实现例如：通过一个T3 Code界面集中使用各台设备上的各个Agent；让不同设备上的Agent相互委派任务从而实现跨设备协作；通过手机浏览器远程访问并操作自己电脑上的T3 Code。

### 阶段四：跨设备网络优化

若 `configuration.json` 中的 `"multiple_devices": true` 且 `"use_peer_relay": true`，在完成阶段三后进入这一阶段。

在这一阶段你会被AI要求：登录云服务器管理控制台，复制必要的信息，并添加防火墙规则。

AI会自动帮你：
- 在云服务器上安装Tailscale并加入你自己的Tailnet，作为自建中继节点。

在这一阶段结束后，两台设备能直连时，Tailscale优先直连，无法直连时，优先使用自建中继，若自建中继不可用，则回退到官方DERP中继。由于是国内云服务器，和DERP中继相比，延迟可以大大降低。

## 配置完成

AI会向你提供本次配置的结果及后续使用说明，包括：

1. 已完成和未完成的配置。
2. 各个Agent的可用情况。
3. T3 Code的本地访问地址。
4. T3 Code的远程访问地址（如有）。
5. 已关联的其它设备（如有）。
6. 日常使用、重新启动及恢复配置的方法。

---

<a id="english"></a>

## Q. Why would I want to set up this AI Workflow?

**A.** It might be worth setting up if any of these sound familiar.

1. You want to use Claude without getting your account banned.
2. You’re tired of copying and pasting things from one device to another. You’d like the agents
   on those devices to work together.
3. You’re tired of turning TUN mode on for certain agents and then turning it off again for
   some Chinese apps. You’d like smarter routing rules to handle that for you.
4. You’d like to open one page in your browser, pick any agent and any model, and
   use them to control any of your devices.

## Q. So what does this AI Workflow actually do?

**A.** Have an agent run this project and it’ll set up your AI workflow for you. Here’s the short version.

**AI Workflow = Clash Verge Rev with routing rules + T3 Code + Tailscale**

Stages 1 and 2 get you up and running on one computer. Stage 3 lets you connect to it remotely
and have agents on different devices work together. Stage 4 improves the connection between
your devices. You can pick and choose the parts you want.

## Q. What are the limitations of this AI Workflow?

**A.** Of the agents developed in China, DeepSeek Harness is currently the only one this
workflow supports by default. Why aren’t MiniMax Code, Qwen Code, Kimi Code or ZCode
included by default? You can try connecting any of them to T3 Code by adding a single line
to `configuration.json`. But if you’re looking for something that’s both free and easy to use,
I wouldn’t recommend going that route.

## What you’ll need

- **Required**
  - The subscription URL from your proxy provider.
  - An agent you can already use, such as Codex or DeepSeek Harness.
- **Optional**
  - A static US residential proxy. (You’ll need this one if you’re using Claude with this setup.)
     (Q. What’s a static US residential proxy, anyway?
      A. It routes your traffic through a US residential IP address that stays the same. To the
         sites you visit, it looks like you’re browsing from someone’s home in the US. For
         example, you can subscribe at <https://proxy.amlkai.com/>. I’m only including the link
         so you can see what I mean. This isn’t an ad!)
  - A cloud server in mainland China. (If you’re trying to get several devices to work together
     across different networks and the connection keeps dropping or there’s too much lag, you
     might want to run your own relay on a cloud server in mainland China. Say you’re on campus
     and trying to reach your computer at home. With symmetric NAT on campus and double NAT at
     home, Tailscale might not be able to open a direct connection using UDP hole punching.)

## Edit [configuration.json](configuration.json)

1. Set the agents you want to use to `true`. Set the others to `false` or leave them out.
   To add an agent that isn’t on the list, add a line like `"kimi_code": true`.
2. If you have a static US residential proxy and plan to use it,
   set `use_us_static_residential_isp_proxy` to `true`.
3. If you want to access T3 Code from another device or get several devices to work together,
   set `multiple_devices` to `true`. If you also have a cloud server in mainland China and plan to
   use it as a relay, set `use_peer_relay` to `true`.
4. Change anything else you feel like changing.

<details>
<summary>What the switches and ports do</summary>

| Switch | How to choose |
| --- | --- |
| `codex`, `claude_code`, `antigravity`, `muse_code`, `grok_build`, `opencode`, `pi`, `fx`, `kiro`, `deepseek_harness` | Which agents do you want in T3 Code? Setting an agent to `false` skips it this time. You keep any software and accounts you already have. |
| `use_us_static_residential_isp_proxy` | Should traffic for the four AI services go through your subscription proxy and then a static US residential proxy? If you’re using Claude with this workflow, set this to `true`. |
| `multiple_devices` | Only using T3 Code on this computer? Set this to `false` and the workflow will skip both `link_agent_environments` and `use_peer_relay`. |
| `link_agent_environments` | Only applies when `multiple_devices` is `true`. Set this to `false` if you only want remote access from a phone, tablet or browser. Set it to `true` if you want agents on different computers to hand tasks off to one another. |
| `use_peer_relay` | Only applies when `multiple_devices` is `true`. Set this to `true` if you already have a cloud server and want to set up or reuse your own Tailscale Peer Relay. |
| `t3_background_service` | Run T3 Code in the background when you sign in. |

The AI reuses your existing port settings if they work. For a new installation, it prefers
the values below for any ports you leave out.

| Port | What it’s for |
| --- | --- |
| `clash_mixed_port` | `7897` for the Clash rule-based proxy |
| `clash_ai_port` | `7898` for the dedicated local port when the residential proxy is on |
| `t3_port` | `7800` for the local T3 Code web interface |
| `tailscale_https_port` | `443` for HTTPS inside the tailnet |
| `peer_relay_port` | `40000` for the relay UDP port on the cloud server |

</details>

Fire up an agent you already have, like Codex or DeepSeek Harness. (A regular AI chat in your
browser won’t do!) Open the AI Workflow folder as the agent’s working directory, type
“`Start setup`” and hit Send.

**As a rule,** the AI goes through all the stages on its own. It only asks you to step in if it’s
missing some information or needs your permission. If you’re a little uneasy about that, try
“`Start setup. Stop after each stage and let me check everything before you move on to the next one.`”
The AI will reuse the software, settings and sign-ins you already have wherever it can. It’ll
install what’s missing and only change what it needs to. It’ll back up important settings first.

## Here’s what the agent does for you

### Stage 1 · Network setup

The AI will ask for your proxy subscription URL.

If `"use_us_static_residential_isp_proxy": true`, it’ll also ask for the connection URL for your
static US residential proxy.

**What the AI does automatically**

- Downloads and installs Clash Verge Rev and sets up the routing rules.

Here’s where your traffic goes once that’s done.

```text
Sites in mainland China
    Your computer -> Destination site
Sites outside mainland China
    Sites for Codex, Claude Code, Grok Build and Antigravity
        If "use_us_static_residential_isp_proxy": true
            Your computer -> Proxy server -> Static US residential proxy -> Destination site
        If "use_us_static_residential_isp_proxy": false
            Your computer -> Proxy server -> Destination site
    All other sites
        Your computer -> Proxy server -> Destination site
```

### Stage 2 · T3 Code setup

The AI will ask you to sign in or create an account for each agent you plan to use.

**What the AI does automatically**

- Downloads and installs T3 Code.
  - Checks each agent you set to `true`, including any you added yourself. It reuses existing
    installations whenever possible, follows the official instructions to install any missing
    agents and tries to connect each one to T3 Code. For each agent, it reports separately
    whether sign-in succeeded and whether an actual model request worked.

Once that’s done, you can open T3 Code in your browser and use all your agents in one place.

### Stage 3 · Remote access and collaboration across devices

This stage runs if `"multiple_devices": true` in `configuration.json`.

The AI will ask you to sign in to Tailscale or create an account, then change your tailnet’s
domain name. (Q. What’s a tailnet? A. It’s the encrypted private network Tailscale sets up for you.)
It’ll also ask you to run “`t3 pair`” on the other devices in your tailnet to get a pairing token.

**What the AI does automatically**

- Downloads and installs Tailscale.
  - Adds this device to your tailnet.
  - Configures MagicDNS.
  - Sets up the T3 Code environment, adds the other devices in your tailnet and gives agents
    permission to work together across devices.

Once all your devices are on your tailnet, you can do things like use the agents on all your
computers from a single T3 Code window, let agents on different devices hand tasks off to one
another, or open your phone’s browser and control T3 Code on your computer from there.

### Stage 4 · Improving the connection between devices

This stage runs right after Stage 3 if you’ve set both `"multiple_devices": true` and
`"use_peer_relay": true` in `configuration.json`.

The AI will ask you to sign in to your cloud provider’s console, copy the details it needs
and add some firewall rules.

**What the AI does automatically**

- Installs Tailscale on the cloud server and adds the server to your tailnet as your own relay.

Once that’s done, Tailscale will connect your two devices directly whenever it can. If it can’t,
it’ll try your own relay first. If that’s unavailable too, it’ll fall back to one of Tailscale’s
DERP relays. With your own server in mainland China, you can get much lower latency than you’d
get with a DERP relay.

## All done

The AI will walk you through what it set up and how to use it.

1. What it finished and what it didn’t.
2. Whether each agent is ready to use.
3. The local URL for T3 Code.
4. The remote URL for T3 Code, if you set one up.
5. Which other devices you’ve linked, if any.
6. How to use everything day to day, start it back up and restore your settings.
