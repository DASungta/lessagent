<div align="center">

<p>
  <img src="docs/assets/logo.png" width="112" alt="码度 · LessAgent Logo" />
</p>

<h1>码度 · LessAgent</h1>

<p>
  基于 <strong>ArkTS + ArkUI</strong> 打造的独立第三方 <strong>T3 Code</strong> 鸿蒙原生客户端 ——<br />
  直连电脑或服务器端的 T3 Code 服务端，随时随地驱动 Coding Agent、审阅变更与操作研发工具。
</p>

<p>
  <img src="https://img.shields.io/badge/HarmonyOS_API-20%2B-0C4146?style=flat-square" alt="HarmonyOS API 20+" />
  <img src="https://img.shields.io/badge/ArkTS_%2B_ArkUI-Native-166B64?style=flat-square" alt="ArkTS + ArkUI Native" />
  <a href="https://github.com/DASungta/lessagent/releases/tag/v0.1.24"><img src="https://img.shields.io/badge/Release-v0.1.24-22C9A8?style=flat-square" alt="Release v0.1.24" /></a>
  <img src="https://img.shields.io/badge/Tests-1585_passing-16A34A?style=flat-square" alt="1585 Tests Passing" />
  <img src="https://img.shields.io/badge/License-MIT-52525B?style=flat-square" alt="MIT License" />
  <a href="https://github.com/DASungta/lessagent/issues/1"><img src="https://img.shields.io/badge/微信交流群-点击加入-07C160?style=flat-square&logo=wechat&logoColor=white" alt="加入微信交流群" /></a>
</p>

<p>
  <strong>简体中文</strong> · <a href="README.en.md">English</a>
</p>

<p>
  <a href="#独立与非官方声明">独立声明</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#核心特性">核心特性</a> ·
  <a href="#日常使用">日常使用</a> ·
  <a href="#版本更新说明">版本说明</a> ·
  <a href="#本地开发与构建">本地开发与构建</a> ·
  <a href="#项目结构">项目结构</a> ·
  <a href="#工程文档">工程文档</a> ·
  <a href="#社区交流">社区交流</a>
</p>

</div>

---

> ### 独立与非官方声明
> **码度（LessAgent）** 是由独立开发者维护的**非官方第三方开源客户端**（包名 `com.dasungta.lessagent`），与 **T3 Tools Inc.（Ping Labs）** 及 **华为技术有限公司** 无任何隶属、授权、合作或背书关系。
> - 本客户端兼容 [T3 Code](https://github.com/pingdotgg/t3code) 服务端协议（`orchestrationProtocol=2`），内置的 [MIT 许可证副本](entry/src/main/resources/rawfile/t3code-license.txt) 仅用于说明协议与代码参考来源。
> - 应用支持兼容接入上游托管中继服务 **T3 Connect**，但上游不承诺第三方客户端的长期接口稳定性；您可随时切换**自建中继**或使用**局域网 / Tailnet / 公网直连**模式。

**码度（LessAgent）** 是一款独立维护的非官方第三方 [T3 Code](https://github.com/pingdotgg/t3code) 鸿蒙原生客户端，用于远程操控研发工作区与 Coding Agent。架构上作为瘦客户端运行，所有 Coding Agent 执行与仓库操作均在您的电脑或远端服务端完成；全套页面、会话流、Markdown、代码高亮、Mermaid 图表、HTML / 富文件预览与 Diff 审阅均以原生 ArkUI 实现，并在真机上完成端到端联调与视觉打磨。

> [!TIP]
> **获取与体验方式**：
> - **华为应用市场海外版**：现已上架海外版本，海外地区用户可在华为应用市场（AppGallery）直接搜索 **LessAgent** 下载安装。
> - **华为 AGC 邀请测试**：欢迎进入[微信交流群](https://github.com/DASungta/lessagent/issues/1)申请加入华为 AppGallery Connect 邀请测试，直接安装正式签名版本。
> - **自签名侧载 / 源码构建**：亦可前往 [GitHub Releases](https://github.com/DASungta/lessagent/releases/tag/v0.1.24) 下载未签名 HAP，或按[本地开发与构建](#本地开发与构建)自行编译安装。

## 界面预览

| 首页工作台 | 会话与代码高亮 | 文件浏览与原生 Mermaid | Git 变更与提交 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.10/01-home-light.jpeg" width="200" alt="首页工作台（浅色）" /> | <img src="docs/screenshots/promo-v0.1.10/02-chat-light.jpeg" width="200" alt="会话与代码高亮（浅色）" /> | <img src="docs/screenshots/promo-v0.1.10/03-files-mermaid-light.jpeg" width="200" alt="文件浏览与原生 Mermaid（浅色）" /> | <img src="docs/screenshots/promo-v0.1.10/04-git-light.jpeg" width="200" alt="Git 变更与提交（浅色）" /> |

| 分组设置中心 | 关于与独立声明 | 深色首页工作台 | 深色会话详情 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.10/05-settings-light.jpeg" width="200" alt="分组设置中心（浅色）" /> | <img src="docs/screenshots/promo-v0.1.10/06-about-version-light.jpeg" width="200" alt="关于与独立声明" /> | <img src="docs/screenshots/promo-v0.1.10/07-home-dark.jpeg" width="200" alt="深色首页工作台" /> | <img src="docs/screenshots/promo-v0.1.10/08-chat-dark.jpeg" width="200" alt="深色会话详情" /> |

> 以上竖屏真机预览截图采集自 **码度 · LessAgent `v0.1.10`**（连接隔离测试环境与演示仓库数据，涵盖浅色与深色模式）。

### 横屏双栏视图与外接键盘体验

| 横屏双栏工作台（浅色 · 键盘焦点环） | 横屏双栏工作台（深色） |
| :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.19/01-landscape-chat-light.jpeg" width="420" alt="横屏双栏工作台（浅色）" /> | <img src="docs/screenshots/promo-v0.1.19/02-landscape-chat-dark.jpeg" width="420" alt="横屏双栏工作台（深色）" /> |

| 折叠侧栏与会话内搜索（`Cmd/Ctrl + F`） | 蓝牙 / USB 外接键盘快捷键指南 |
| :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.19/03-landscape-chat-search-light.jpeg" width="420" alt="折叠侧栏与会话内搜索" /> | <img src="docs/screenshots/promo-v0.1.19/04-landscape-keyboard-help-dark.jpeg" width="420" alt="蓝牙与 USB 外接键盘快捷键指南" /> |

> 以上横屏与外接键盘真机截图采集自 **码度 · LessAgent**（华为 Mate 60 Pro 连接隔离演示环境，覆盖浅色/深色双栏、侧栏折叠、上下文消息搜索与快捷键面板）。

## 核心特性

- **多环境工作台与会话管理**
  - 支持局域网 / SSH / Tailnet / 回环地址直连配对（手动输入、扫码、`lessagent://` 及兼容 `t3code://` 深链），支持多环境互链管理，并兼容接入上游 T3 Connect（邮箱 / OTP / 2FA / SSO 登录、`OAuth + PKCE + DPoP`）或自建云中继。
  - 底部悬浮五栏（`会话 / 拉取请求 / 工作流 / 用量 / 设置`）与新建任务快捷入口，内置待处理工作流角标汇总；支持仓库、路径与平铺分组、全文搜索、环境与项目筛选、置顶、稍后提醒（Snooze）、Settle、归档、多草稿恢复，以及模型搜索、收藏与按 Provider / 旧模型筛选。
- **横屏双栏自适应视图与旋转控制**
  - 原生支持手机横屏与平板（`phone / tablet`）宽屏双栏工作台：左侧精简导航栏（`WorkspaceNavRail`）+ 可一键收起/展开的会话侧栏 + 右侧主会话与工具视图，自动避让横屏屏幕挖孔与安全区，横屏下自动隐藏底部系统导航条并在切回竖屏时自动恢复。
  - 支持「跟随系统旋转 / 锁定横屏 / 锁定竖屏」三种方向模式，顶栏与侧栏提供快捷旋转与侧栏折叠入口，文件、Diff、Git、PR、工作流、终端、预览与设置中心全面适配宽屏展示。
- **蓝牙 / USB 外接键盘快捷键与焦点导航**
  - 支持上下文感知 **`Cmd/Ctrl + F`**（焦点在列表时搜索会话，焦点在会话时打开会话内消息搜索、实时统计匹配数并高亮滚动定位，配合 `Cmd/Ctrl + G` / `Shift+G` 与 `↑/↓` / `Enter` 切换匹配项）。
  - 支持 **`Cmd/Ctrl + 1~9`** 按当前可见列表顺序直达前 9 个会话并自动聚焦输入框；支持 **`Cmd/Ctrl + K`**（全局搜索会话）、**`Cmd/Ctrl + B`**（收起/展开横屏侧栏）、**`Cmd/Ctrl + N`**（新建任务）、**`Cmd/Ctrl + Enter`**（发送消息）。
  - 支持对话框/输入框焦点内滚动消息：**`Ctrl / Option + ↑ / ↓`** 平滑滚动并支持长按连发（规避 HarmonyOS 系统层对 `Cmd + ↑` 的拦截）、**`PageUp / PageDown`**（紧凑键盘 `Fn + ↑ / ↓`）翻页、**`Cmd / Ctrl / Option + Shift + ↑ / ↓`**（及 `Cmd/Ctrl + Home / End`）一键置顶或回到最新消息，焦点始终保持在输入框中。
  - 支持 **`Esc`**（以及兼容将物理 `Esc` 映射为系统 Home 键的蓝牙键盘备选键 **`Cmd/Ctrl + [`** / **`Cmd/Ctrl + 0`**）分层退出搜索栏、提及面板与弹窗，从光标闪烁输入框回到会话列表；横屏分栏下自动展开已收起侧栏并以主色焦点环高亮当前会话（竖屏返回列表不显示高亮框），通过 `↑/↓` 切换会话、`Enter` 直接打开并聚焦输入框，完整兼容蓝牙键盘 `KeySource.Unknown` 与中文输入法 Pre-IME 保护。
- **持久化工作流（Durable Workflows）与议题系统（Issues）**
  - 原生 **工作流** 标签页支持多环境实时订阅（`workflows.subscribe`）、`待你处理 / 运行中 / 全部` 三段视图、问题类型筛选、完整运行时间线（快速步折叠、`agent` 摘要与事实胶囊、并行组、排队、子运行下钻、开放提问交互与草稿保护、暂停恢复、取消运行），以及与 PR 详情双向关联跳转。
  - 原生 **议题（Issues）** 系统支持跨环境/项目浏览与筛选（状态、标签、经办人、搜索与持久化已保存视图）、议题新建/编辑/评论流、发起智能体任务与关联会话/PR/工作流跳转，以及设置页中的 **议题追踪器（Issue Trackers）** 账号与项目绑定管理。
- **原生会话、输入体验与富媒体渲染**
  - 纯 ArkUI 对话消息流、按轮次分组的可折叠工作日志与检查点、子 Agent 线程查看、工具审批（含不可见/控制字符反欺骗高亮与推送钩子展示）/ Agent 反馈 / 密钥请求卡片；底部**悬浮状态胶囊**实时展示运行进度、子智能体、消息队列与**网页操控状态**，支持一键跳转远端浏览器控制页。
  - 支持 **1–6 行自适应滚动输入框**、统一 **`@` 上下文提及**（近期与全局会话、工作区文件、已连环境、模型，支持气泡内点击跳转 `t3-context://`）、图片缩略图与文件卡片附件预览条，以及**原地内联语音输入**（实时波形、计时与字幕、跨页悬浮胶囊、光标精准插入，默认本机离线识别，可选授权宿主机本地模型批量/流式转写、云端转写与文本润色）。
  - 原生支持 Markdown（含嵌套/混排列表标号与长文档分块渲染）、代码语法高亮（8–18 号字号与长行自动换行）、LaTeX 数学公式、原生 ArkUI Mermaid 图表（流程图、时序图、类图、状态图）、内联与全屏 **HTML（`html_render`）** 与 **文档绑定隔离沙箱 MCP App** 预览，以及富媒体保存与分享。
- **移动端研发工具箱**
  - 随时浏览工作区文件与全文检索，支持 **Markdown、HTML 实时/源码切换预览、加密 PDF 原生密码解锁、ZIP 目录浏览、CSV/TSV 表格、RTF、GB18030 / UTF-8 中文编码切换、图片 / 视频 / 音频** 等多格式预览与大文件流式加载；文件与 HTML 预览支持独立原生滚动隔离，返回会话时保持原有阅读位置不跳顶。
  - 查看支持选行、行内词级高亮与行级评论的 Diff；执行 Git 状态检查 / 暂存 / 提交 / 分支切换 / 推送拉取。
  - 支持 GitHub Pull Requests 阅读 / 评审 / Guide 导览（`Viewed` 已阅标记、Saved Views、`headSha` 钉扎防漂移、自动合并与 Stack 整栈自动合并、PR 关联工作流与 Agent 快捷任务）、会话顶栏直达的远端 ANSI 终端（含回滚与复制）、MCP OAuth 登录、远端浏览器预览（支持 HTTP 认证与原生下拉选择）与 iOS Simulator / Android Emulator 设备预览。
- **设计系统与原生系统集成**
  - 内置 114 组深浅色对称语义颜色令牌（`base/element/color.json` 与 `dark/element/color.json`），对齐 HarmonyOS 原生分层色盘与沉浸式状态栏/导航条扩展，WCAG AA（≥ 4.5:1）对比度由自动化测试守门。
  - 支持中英文多语言应用名（简体中文「码度」/ 英文 `LessAgent`）、系统分享面板直接导入图片与文本为任务草稿，并提供 `2×2` 桌面快捷卡片与图标长按快捷入口。
  - **鸿蒙原生 Push Kit 推送与多环境桥接器**：内置隐私同意门控、独立系统通知授权、设备 Push Token 一键复制、前台去重降级与杀进程冷启动跨环境点击直达目标会话；仓库附带零依赖 Node 22+ 桥接工具 [`tools/harmony-push-bridge`](tools/harmony-push-bridge/README.md)（只读 `orchestration:read`、支持 `structured` 多行卡片 / `rich` 脱敏摘要 / `minimal` 三档模式），可同时监听多个原版 T3 Code 环境并向多台鸿蒙真机下发待审批、待回复、任务完成与失败提醒。

## 日常使用

| 要做的事 | 从哪里进入 |
|---|---|
| **新建任务或继续会话** | 点击底部悬浮栏右下角「新建任务」按钮，或点选已有会话；输入区支持 1–6 行自动增高滚动，下方可切换环境、项目、模型（支持搜索/收藏）与模式。 |
| **`@` 上下文提及与附件预览** | 在输入框键入 `@` 或打开底部面板即可引用会话、工作区文件、环境或模型；添加的图片与文件会以缩略图/卡片展示在输入区上方并支持点开预览。 |
| **管理连接环境** | 点击首页左上角 `LessAgent` 字标，支持手动配对、扫码、深链导入、多连接路径与跨环境互链管理。 |
| **搜索与筛选会话** | 点击首页右上角搜索图标检索会话，或点击筛选图标按环境与项目过滤。 |
| **横屏双栏与方向切换** | 横置手机或在顶栏 / 左侧导航栏点击旋转按钮即可切换横屏双栏视图；点击左上角侧栏按钮或按 `Cmd/Ctrl + B` 随时折叠/展开左侧会话栏，也可在「设置 → 屏幕方向与横屏视图」配置跟随系统或锁定横/竖屏。 |
| **蓝牙 / USB 外接键盘操作** | 连接外接键盘后，可用 `Cmd/Ctrl + F` 上下文搜索（列表搜会话、会话内搜消息）、`Cmd/Ctrl + 1~9` 直达前 9 个会话、`Esc`（或 `Cmd/Ctrl + [` / `Cmd/Ctrl + 0`）回到会话列表并配合 `↑/↓` 与 `Enter` 切换；在「设置 → 键盘快捷键」可随时查看完整清单。 |
| **文件、Diff、Git、PR、终端与预览** | 进入会话后，顶栏可直接打开「终端」，右上角「更多」可进入文件（含 HTML / PDF / ZIP / CSV / 音视频预览）、Diff、Git、拉取请求、浏览器预览与设备预览；Agent 操控网页时，点击底部**悬浮状态胶囊**即可一键跳转控制页。 |
| **从系统分享导入附件** | 在相册或文件管理中选择文件 → 分享 →「码度」（英文环境为 **LessAgent**），核对预览并选择目标项目后存为草稿。 |
| **原地语音口述草稿** | 在会话输入框右侧直接点击麦克风图标即可原地录音（不遮挡对话，切页自动收起为悬浮胶囊）；可在「设置 → 语音输入」按需切换宿主机模型、云端转写与文本润色，结果仅写入可编辑草稿。 |
| **工作流与议题协作** | 切换到底部「工作流」标签页查看实时进度与回复待确认提问；在项目概览、PR / 工作流关联卡片或设置页「议题追踪器」中管理与跟进议题（Issues）。 |
| **任务通知与后台推送** | 切换到「设置 → 任务通知」同意推送隐私声明、开启系统通知权限并一键复制设备 Push Token；搭配宿主机运行 [`tools/harmony-push-bridge`](tools/harmony-push-bridge/README.md) 即可在锁屏/后台接收多环境任务审批、提问、完成与失败提醒，点击直达目标会话。 |
| **代码阅读、项目、工作树与定时任务** | 切换到底部「设置」标签页，按分组配置代码字号（8–18）/ 自动换行、语音输入、实验功能（Labs）、议题追踪器、添加项目、源码管理、工作树项目级覆盖、定时任务与深浅色主题。 |

## 版本更新说明

各版本完整更新日志与构建产物请查看 [GitHub Releases](https://github.com/DASungta/lessagent/releases)。

## 本地开发与构建

### 获取与安装

- **华为应用市场海外版（AppGallery）**：现已上架海外版本，海外地区用户可直接在华为应用市场搜索 **LessAgent** 下载安装。
- **华为 AGC 邀请测试版本**：同步已构建 `v0.1.24`（`versionCode: 25`）`API 20+` 正式签名 `.app` 用于华为 AppGallery Connect 邀请测试分发；如需加入，请进入[微信交流群](https://github.com/DASungta/lessagent/issues/1)申请添加华为账号。
- **GitHub 正式版侧载包（自签名安装）**：前往 [GitHub Releases (`v0.1.24`)](https://github.com/DASungta/lessagent/releases/tag/v0.1.24) 下载预编译的 **未签名调试模式 HAP**（`lessagent-v0.1.24-unsigned.hap`，附 `.sha256` 校验文件，包名 `com.dasungta.lessagent`，兼容 `HarmonyOS API 20+`）。

> **侧载说明**：出于系统安全机制，真机拒绝直接安装未签名包，而调试签名强绑定单台设备 UDID 与个人证书。下载未签名包后，请使用您自己的开发者账号注入调试签名后安装，或直接克隆源码在 DevEco Studio 中为 `com.dasungta.lessagent` 开启自动签名编译安装。

### 环境要求

- **DevEco Studio 6.1.1+（Release 版）** 与 SDK `6.1.1(24)`（`release` 产物兼容 `API 20+` / `6.0.0(20)`–`6.1.1(24)`，`default` 调试产物目标 `6.1.1(24)`）
- **Node.js 22+**（用于运行 `--experimental-strip-types` 宿主单元测试）
- 电脑或服务器上运行中的兼容服务端（例如 [T3 Code](https://github.com/pingdotgg/t3code) 服务端）

### 运行测试与构建 HAP

```bash
git clone https://github.com/DASungta/lessagent.git
cd lessagent

# 运行全部宿主单元测试与主题对比度校验（1585/1585）
node --experimental-strip-types --test tests/*.test.mjs

# 构建 Debug HAP（可通过 DEVECO_HOME 指定 DevEco Studio 安装路径）
./scripts/build.sh

# 构建兼容 API 20+ 的签名 Release .app（需配置发布签名环境）
./scripts/build-release.sh
```

> **签名提示**：包名已切换为 `com.dasungta.lessagent`。如需打包安装到真机或构建发布包，请在 DevEco Studio / AGC 中为 `com.dasungta.lessagent` 配置您自己的调试与发布签名证书及 Profile，切勿向公开仓库提交个人签名文件与密钥。

## 项目结构

```text
lessagent/
├── AppScope/                         # 应用元信息 (com.dasungta.lessagent)、分层图标与中英文名称
│   └── resources/{base,zh_CN,en_US}/ # 简体中文「码度」与英文「LessAgent」多语言资源
├── entry/src/main/
│   ├── ets/
│   │   ├── common/                   # Theme.ets（字号、行高、间距、圆角与尺寸令牌）
│   │   ├── components/               # 业务面板、HTML/MCP 视图、悬浮状态胶囊与 ui/ 基础组件
│   │   ├── pages/                    # 主入口页面 Index.ets
│   │   ├── protocol/                 # 服务端协议、状态派生、Markdown/Diff/Mermaid/HTML/提及解析
│   │   ├── services/                 # 网络通信、配对认证、远端终端与系统能力桥接
│   │   ├── storage/                  # 本地偏好设置、连接档案与草稿持久化
│   │   ├── entryability/             # 主 Ability 与系统分享 / 深链接入 (lessagent:// & t3code://)
│   │   └── formextension/            # 2×2 桌面快捷卡片扩展
│   └── resources/
│       ├── base/element/color.json   # 浅色主题 112 组语义颜色令牌
│       ├── dark/element/color.json   # 深色主题 112 组语义颜色令牌
│       ├── {base,zh_CN,en_US}/       # 中英文权限说明与快捷入口文案
│       └── rawfile/                  # 内置参考开源许可证与中继兼容预设
├── scripts/                          # 构建脚本、发布脚本与联调工具
├── tools/harmony-push-bridge/        # 零依赖多环境华为 Push Kit v3 推送桥接器（CLI / 守护进程）
├── tests/                            # 宿主单元测试与深浅色对比度校验
└── docs/                             # Brand Logo (assets/)、设计规范、迁移计划与验证证据
```

## 工程文档

- **设计与视觉**：[设计规范与令牌文档](docs/design/README.md) · [可视化风格指南](docs/design/style-guide.html) · [视觉重构真机证据（Step 2–6b）](docs/evidence/visual-refresh)
- **项目进度与计划**：[整体开发状态与真机记录](docs/development-status.md) · [完整移动端迁移计划（R0–R8）](docs/full-mobile-migration-plan.md)
- **对照台账与验收**：[移动端能力矩阵](docs/r0-mobile-capability-matrix.md) · [路由台账](docs/r0-route-ledger.md) · [R6–R8 验收记录](docs/r6-r8-acceptance.md)
- **调试与交接**：[鸿蒙多环境推送桥接器指南](tools/harmony-push-bridge/README.md) · [真机调试常亮指南](docs/device-keep-awake.md) · [开发交接说明](docs/开发交接.md)

## 当前边界

当前主链路能力、全站视觉重构、横屏双栏自适应视图与蓝牙 / USB 外接键盘导航均已完成真机联调，但部分依赖外部运行环境的边缘场景（例如外接 iOS Simulator 宿主机、独立生产级云中继服务部署以及折叠屏悬停态等细分形态矩阵）仍在文档中持续跟踪；宿主单元测试通过亦不能替代完整真机与端到端联调验收。

## 社区交流

<a href="https://github.com/DASungta/lessagent/issues/1"><img src="https://img.shields.io/badge/微信交流群-点击加入-07C160?style=flat-square&logo=wechat&logoColor=white" alt="加入微信交流群" /></a>
<a href="https://github.com/DASungta/lessagent/issues"><img src="https://img.shields.io/badge/GitHub-Issues-181717?style=flat-square&logo=github&logoColor=white" alt="GitHub Issues" /></a>

点击上方 **微信交流群** 徽章前往 [Issue #1](https://github.com/DASungta/lessagent/issues/1) 查看最新群二维码，欢迎进群交流使用体验、反馈问题或申请 **华为 AGC 邀请测试**。

## 兼容协议来源与开源协议

- 兼容协议参考：[pingdotgg/t3code](https://github.com/pingdotgg/t3code) · [DASungta/t3code](https://github.com/DASungta/t3code)（本项目为独立非官方第三方客户端）
- 开源协议：遵循 [MIT License](entry/src/main/resources/rawfile/t3code-license.txt)（应用内置许可证副本）。
