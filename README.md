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
  <a href="https://github.com/DASungta/lessagent/releases/tag/v0.1.23"><img src="https://img.shields.io/badge/Release-v0.1.23-22C9A8?style=flat-square" alt="Release v0.1.23" /></a>
  <img src="https://img.shields.io/badge/Tests-1584_passing-16A34A?style=flat-square" alt="1584 Tests Passing" />
  <img src="https://img.shields.io/badge/License-MIT-52525B?style=flat-square" alt="MIT License" />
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
  <a href="#工程文档">工程文档</a>
</p>

</div>

---

> ### 独立与非官方声明
> **码度（LessAgent）** 是由独立开发者维护的**非官方第三方开源客户端**（包名 `com.dasungta.lessagent`），与 **T3 Tools Inc.（Ping Labs）** 及 **华为技术有限公司** 无任何隶属、授权、合作或背书关系。
> - 本客户端兼容 [T3 Code](https://github.com/pingdotgg/t3code) 服务端协议（`orchestrationProtocol=2`），内置的 [MIT 许可证副本](entry/src/main/resources/rawfile/t3code-license.txt) 仅用于说明协议与代码参考来源。
> - 应用支持兼容接入上游托管中继服务 **T3 Connect**，但上游不承诺第三方客户端的长期接口稳定性；您可随时切换**自建中继**或使用**局域网 / Tailnet / 公网直连**模式。

**码度（LessAgent）** 是一款独立维护的非官方第三方 [T3 Code](https://github.com/pingdotgg/t3code) 鸿蒙原生客户端，用于远程操控研发工作区与 Coding Agent。架构上作为瘦客户端运行，所有 Coding Agent 执行与仓库操作均在您的电脑或远端服务端完成；全套页面、会话流、Markdown、代码高亮、Mermaid 图表、HTML / 富文件预览与 Diff 审阅均以原生 ArkUI 实现，并在真机上完成端到端联调与视觉打磨。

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
  - 内置 112 组深浅色对称语义颜色令牌（`base/element/color.json` 与 `dark/element/color.json`），WCAG AA（≥ 4.5:1）对比度由自动化测试守门。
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

### `v0.1.23`（`versionCode: 24` · 2026-12-23 · GitHub Release / AGC 邀请测试）— 平板宽屏输入框与挖孔安全区修复、环境加载切会话竞态治理
- **平板宽屏输入框裁剪与阅读列对齐修复（`Index.ets`）**：为底部输入框补齐外层全宽居中包装与显式 `.width('100%')`，彻底解决平板横屏收起侧栏后内容区宽度超过 `840vp` 时内部 `Stack`/`Row` 按父容器撑开并被 `.clip(true)` 裁掉左侧 `+` 按钮、输入占位符与右侧语音/发送按钮的排版缺陷；同步将 `@` 提及弹层、新建草稿顶栏及状态提示条对齐至 `840vp` 阅读列，并在宽屏切换侧栏时重置旧槽位宽度缓存。
- **平板状态栏内角落挖孔去冗余留白（`Layout.ts` / `WindowLayout.ets`）**：结合非全屏下的 `TYPE_SYSTEM`、`drawableRect` 与 `TYPE_NAVIGATION_INDICATOR` 避让边界校验水平挖孔纵向重叠，自动过滤完全落入系统状态栏区域的平板左上角挖孔，消除左侧 `WorkspaceNavRail` 外的多余空白灰边，同时完整保留手机横屏居中挖孔与反向横屏底部角落挖孔的安全避让。
- **环境加载 / 重连期间切会话竞态与状态隔离修复（`T3Client.ets` / `CloudManager.ets` / `ThreadListPerf.ts` / `Index.ets`）**：新增 `selectPendingThread` 记忆加载中点击的目标会话并在无未核对提交时优先恢复；为 `watch()` 引入 `watchSeq` / `watchingThreadId` 防乱序回包覆盖，按当前 `threadId` 严格隔离线程级 UI 状态并引入 `threadOpenEpoch` / `watchEpoch` 导航代际保护，避免跨环境切换闪现目标环境旧会话；`CloudManager.activate()` 与 `restoreAddress()` 跳过已就绪或连接中的环境避免重复打断重连；扩展 `stableThreadRowKey` 确保缓存行元数据同步刷新。
- **验证与打包**：全量 `1584/1584` 宿主单元测试通过，并在华为 MatePad Pro 真机完成横竖屏双栏、收起侧栏宽屏单行/多行输入、`@` 提及与草稿对齐、重连中切会话、倒序延迟快切与双环境直达全链路验收；构建 `API 20+` 正式签名 `.app` 提交 AGC 邀请测试。

### `v0.1.22`（`versionCode: 23` · 2026-12-22 · GitHub Release / AGC 邀请测试）— 全面对齐上游 `73cfeaa`（5 阶段能力同步）、朗读回复与跨应用剪贴板修复
- **同步引擎与连接基线（Phase 1–2）**：完整对齐上游 `73cfeaa` 协议契约（紧凑 Shell 编码、流式 `text-delta` 增量渲染、`hostPressure` 状态与多路由健康探测），加固大附件安全落盘恢复、Diff 缓存与行评论防错配及 PR 自动刷新草稿保护。
- **跨机协作、T3 Connect 与安全治理（Phase 3）**：接入跨机器会话交接（Thread Handoff）、直连配对与多账号凭据隔离、中继主机请求、粘贴密钥拦截及「工具与 MCP」会话级工具开关与权威状态同步。
- **语音升级、朗读回复与富媒体（Phase 4）**：新增消息长按「朗读消息（Read Aloud）」与底部朗读控制条（支持系统 CoreSpeech 与本地/OpenAI/OpenRouter/xAI 合成、倍速、跳过代码块与后台播放控制），支持 PCM16 语音与原生 CSV/RTF/EPUB 富媒体预览及预览截图引用计数保护。
- **移动端日常研发工作台（Phase 5）**：新增会话分组（Thread Groups）、长按批量处理（Batch Triage 实时资格复核）、输入框 `@skill:` / `@pr:` 与当前项目优先提及、历史消息搜索分页定位与高亮、子智能体层级树、PR 合并队列与评审建议、多仓库/空仓库 Git 守卫、议题批量摘要及定时任务三态 `Gate Script` / `sendMode`。
- **真机实测与体验修复**：修复 0 消息空会话同步完成后 ArkUI 仍停留在「正在同步会话…」的响应式缺陷；将对话回复、用户气泡、工具输出、侧聊与文件预览等 12 个组件统一升级为 `CopyOptions.LocalDevice`，彻底解决对话页划词复制无法在其他应用粘贴的问题（同时保留受保护议题页 `CopyOptions.None` 限制）。
- **验证与打包**：全量 `1580/1580` 宿主单元测试与 `416` 条跨仓严格 Golden 向量全部通过，5 阶段均获独立只读终审放行，并在华为 Mate 60 Pro 真机完成 LAN DPoP 配对、流式对话、ArkWeb 交互、CoreSpeech 朗读、Push Kit、历史搜索与跨应用剪贴板实测；构建 `API 20+` 未签名侧载 HAP 与正式签名 `.app`。

### `v0.1.21`（`versionCode: 22` · 2026-12-18 · GitHub Release / AGC 邀请测试）— T3 Connect 多云环境中继令牌分片缺失修复与自愈
- **安全存储分片串行化（`CloudStores.ets`）**：为 `ChunkedAssetStore` 新增按 `manifestAlias` 维度的模块级串行队列，串行化跨实例的 `load / save / clear` 操作，根治同时开启多个 T3 Connect 云环境并发刷新/重连时同一 `generation` 分片互相覆盖、回读校验失败并触发回滚删除导致「T3 Connect 中继令牌存储分片缺失」的竞态缺陷。
- **可重建令牌缓存自动自愈**：区分存储数据损坏（`CloudAssetCorruptError`：分片缺失、清单无效、长度不一致）与设备锁屏访问受限，对 `RelayTokenStore`、`CloudEnvironmentTokenStore` 与 `PendingSsoStore` 在读取到已损坏分片/清单时自动清理并回退重新换取令牌（旧版本已损坏的本机缓存升级后可免退出自动恢复），同时保持锁屏与瞬态错误不误删凭据。
- **中继令牌交换并发去重（`CloudRelay.ets` / `CloudConnection.ets`）**：增加内存缓存与 `inFlight` 并发去重（支持同范围与超集范围复用、合并并发 `401 invalid_bearer` 刷新，并防止窄权限写回覆盖已有宽权限缓存），大幅降低多云环境同时唤醒时的重复交换与存储竞争。
- **验证与打包**：全量已跟踪 `1230/1230` 宿主单元测试通过（新增并发读写删、损坏缓存自愈、并发令牌去重与 `401` 刷新合并测试），在华为 Mate 70 Pro 真机双云环境下完成高频并发刷新、同时重连、前后台恢复与多次冷重启回归验证，构建 `API 20+` 未签名侧载 HAP 与正式签名 `.app`。

### `v0.1.20`（`versionCode: 21` · 2026-12-16 · GitHub Release / AGC 邀请测试）— 横屏沉浸底部栏、对话框消息滚动快捷键与竖屏列表高亮收敛
- **横屏自动隐藏底部系统导航条**：新增 `shouldHideNavigationIndicator`，横屏时自动调用 `setSpecificSystemBarEnabled('navigationIndicator', false, true)` 隐藏底部白条与手势小白条、释放紧凑横屏垂直阅读空间，切回竖屏与回到前台时自动恢复并同步避让区。
- **对话框焦点内消息滚动快捷键**：支持焦点停留在闪烁输入框时通过 `Ctrl / Option + ↑ / ↓` 平滑滚动消息（支持长按连发并适配 HarmonyOS 拦截 `Cmd + ↑` 的系统特性）、`PageUp / PageDown`（紧凑蓝牙键盘 `Fn + ↑ / ↓`）翻页，以及 `Cmd / Ctrl / Option + Shift + ↑ / ↓`、`Cmd / Ctrl + Home / End` 一键置顶或回到最新消息；同时避让输入法组合、`@` 提及弹窗、模态面板与普通文本光标移动，并同步更新「设置 → 外接键盘」说明。
- **会话列表高亮框仅对横屏模式生效**：新增 `shouldShowListSelectionHighlight` 并在旋转回竖屏、竖屏返回列表或打开搜索时自动清空高亮态，避免竖屏返回列表出现残留选择框，同时保持横屏分栏侧栏焦点导航体验。
- **验证与打包**：全量已跟踪 `1224/1224` 宿主单元测试通过，在华为 Mate 70 Pro 与 Mate 60 Pro 真机完成横竖屏导航条切换、蓝牙/外接键盘消息滚动与竖屏无高亮回归验证，构建 `API 20+` 未签名侧载 HAP 与正式签名 `.app`。

### `v0.1.19`（`versionCode: 20` · 2026-12-14 · GitHub Release / AGC 邀请测试）— 横屏双栏自适应视图与蓝牙 / 外接键盘快捷键导航
- **横屏双栏自适应视图与旋转控制**：新增纯 TS 布局派生模块（`Layout.ts`）、窗口布局服务（`WindowLayout.ets`）与左侧精简导航栏（`WorkspaceNavRail`），手机横屏与平板宽屏下自动进入「左侧导航栏 + 可折叠会话侧栏 + 右侧主内容」双栏工作台，支持挖孔安全区避让、一键折叠侧栏与「跟随系统旋转 / 锁定横屏 / 锁定竖屏」切换，并全面适配文件、Diff、Git、PR、工作流、终端、预览与设置等全站面板。
- **蓝牙 / USB 外接键盘上下文快捷键与焦点导航**：
  - 支持上下文感知 `Cmd/Ctrl + F`（列表态搜索会话；会话态打开会话内消息搜索栏，实时统计匹配数、高亮匹配消息并自动滚动定位，支持 `Cmd/Ctrl + G` / `Shift+G` 与 `↑/↓` / `Enter` 切换）。
  - 支持 `Cmd/Ctrl + 1~9` 按可见列表顺序直达前 9 个会话并自动聚焦输入框；支持 `Cmd/Ctrl + K`（全局搜索会话）、`Cmd/Ctrl + B`（折叠/展开横屏侧栏）、`Cmd/Ctrl + N`（新建任务）与 `Cmd/Ctrl + Enter`（发送消息）。
  - 支持 `Esc`（以及兼容部分蓝牙键盘将物理 `Esc` 映射为系统 Home 键时的 `Cmd/Ctrl + [` 与 `Cmd/Ctrl + 0` 备选组合键）分层关闭搜索栏/提及/弹窗并从光标闪烁输入框回到会话列表；横屏分栏下自动展开已折叠侧栏并以主色焦点环高亮当前会话，支持 `↑/↓` 切换会话与 `Enter` 进入并聚焦输入框。
  - 兼容真机蓝牙键盘 `KeySource.Unknown` 事件上报与中文拼音输入法 Pre-IME 拦截，同步更新「设置 → 键盘快捷键」说明面板。
- **验证与打包**：全量已跟踪 `1222/1222` 宿主单元测试通过，在华为 Mate 60 Pro 真机完成竖屏/横屏双栏、深浅色、侧栏折叠与实体蓝牙键盘全链路验收，构建 `API 20+` 未签名侧载 HAP 与正式签名 `.app`。

### `v0.1.18`（`versionCode: 19` · 2026-12-14 · GitHub Release / AGC 邀请测试）— 品牌更名「码度」、生图/视频富媒体展示与 MCP 登录态收敛
- **中文品牌正式更名为「码度」（LessAgent）**：全量更新应用名称资源、桌面快捷入口、隐私政策与推送桥接器中的中文品牌名（英文保持 `LessAgent`）。
- **生图、看图与工具输出图内联展示**：支持在时间线内联直接渲染 `image_gen.imagegen` 生成图片（`savedPath`，含工作区外路径）、展开步骤后的 `view_image` 双列缩略图，以及通过 `t3-tool-image://` + `assets.createUrl` 加载 `tool-output-image` 工具输出图并格式化结构化工具输出（自动剥离冗长 base64）；放宽长路径资源与签名 URL 校验上限并支持相邻消息去重。
- **过期 MCP 登录提示自动收敛**：扫描时间线中后续已成功的同服务 MCP 工具调用、按需查询 `mcpGateway.servers` 登录状态并结合本机登录时间戳，自动隐藏已过期残留的「MCP 服务需要登录」卡片，同时保留真正未登录时的引导卡片。
- **Markdown 嵌套视频链接与 `<video>` 渲染修复**：支持在 `**` / `*` / `_` / `~~` 与 `[...](...)` 内递归解析嵌套链接、图片/视频与组合样式（修复 `**[▶ 播放最新版](...mp4)**` 被当成原始文本展示的问题），支持行内及多行 `<video><source ...></video>` 原生视频播放卡片，并补充中英文文件名下划线边界保护。
- **验证与打包**：全量 `1208/1208` 宿主单元测试通过，在华为 Mate 60 Pro 真机完成端到端联调（生图/双列看图/工具输出图、加粗视频链接点击硬解播放、过期与未登录 MCP 对照），构建 `API 20+` 未签名侧载 HAP 与正式签名 `.app`。

### `v0.1.17`（`versionCode: 18` · 2026-12-05 · GitHub Release / AGC 邀请测试）— 浏览器实时预览兼容性修复
- **兼容服务端 0 字节二进制延迟探针**：适配新版 T3 Code 服务端（上游 `#47794`）在空闲链路帧前发送的 0 字节二进制 Latency Probe，客户端收到后立即回复 `ack` 而不再误送入 JPEG 解码校验，彻底修复打开浏览器预览时误报「预览 JPEG 帧无效或超过 2 MiB」并提示「画面已停止」的问题。
- **适配鸿蒙 NetworkKit 原生回调特性**：兼容 HarmonyOS `@kit.NetworkKit` WebSocket 在接收 0 字节二进制消息时向 JS 回调 `undefined` 的底层行为，避免合法探针被误判为损坏帧。
- **验证与打包**：新增协议层与预览面板回归测试（`1205/1205` 宿主单测通过），在华为 Mate 60 Pro 真机直连新版 T3 Code 服务端完成端到端画面渲染与交互验证，并构建 `API 20+` 正式签名包提交 AGC 邀请测试审核。

### `v0.1.16`（`versionCode: 17` · 2026-12-05 · AGC 邀请测试）— 会话列表与搜索完整性修复
- **放宽超长复合标识长度校验**：将协议与本地缓存、条目详情拉取、环境链接卡片、恢复记录、草稿引用及通知跳转目标中的实体 ID 校验上限由 256 字符放宽至 2048 字符，修复包含超长复合标识（如待回答提问、审批请求、委派子任务）的会话在手机端列表不可见且搜索不到的问题。
- **搜索结果解析容错加固**：为服务端搜索结果逐条解析增加独立异常隔离，单条异常记录不再中断同批其余搜索结果的展示。

### `v0.1.15`（`versionCode: 16` · 2026-12-03 · AGC 邀请测试）— 鸿蒙原生 Push Kit 与多环境推送桥接器
- **客户端原生后台推送闭环**：接入华为 Push Kit（隐私同意二次门控、独立系统通知授权、一键复制 Push Token、前台去重降级与杀进程冷启动跨环境点击直达目标会话），并修复冷启动通知跳转期重连竞争风暴。
- **多环境推送桥接器**：新增零依赖 Node 22+ 桥接工具 [`tools/harmony-push-bridge`](tools/harmony-push-bridge/README.md)（只读 `orchestration:read`、支持 `structured` / `rich` / `minimal` 三档模式），可同时监听多个原版 T3 Code 环境并向多台鸿蒙真机下发待审批、待回复、任务完成与失败提醒。

### `v0.1.14-preview`（`versionCode: 15` · 2026-12-02 · GitHub Release 预览版）— 语音输入全链路改造
- **原地内联录音与跨页悬浮胶囊**：下线旧版全屏语音页，直接在会话输入区一键启动内联录音条（独立订阅波形、计时与实时字幕，不遮挡上下文、不锁输入框、精准落位光标），切页自动切换为底部悬浮胶囊，全入口拦截录音期间误发，并自动管理录音与长转写期屏幕常亮。
- **宿主机批量与 `/ws/voice` 实时流式转写**：完整接入上游 T3 Code 宿主机本地语音模型协议（单次分配 `DataView` 二进制帧、分端点超时、可中止取消、5 条件多环境授权隔离与离线不静默降级）；支持 `/ws/voice` 2-in-flight 实时流式字幕，录中或收尾断连自动以 S16 影子缓冲回退批量上传，切后台或失败保留 10 分钟 TTL 内存缓冲支持免重录重试。
- **云端转写、文本润色与语音设置中心**：在「设置 → 语音输入」新增本机/宿主机/云端（OpenAI、xAI、OpenRouter）切换、宿主机模型下载与切换（`settings:write` 门控）、逐服务商隐私披露与 API Key/模型配置，以及仅发往草稿所属环境的定向文本润色（支持随时跳过或失败自动回退原文）。
- **隐私合规升级（v2）与真机闭环验证**：隐私声明升级至 v2 并同步中英文麦克风用途说明，完成两轮跨模型代码严审、宿主单测以及华为 Mate 60 Pro 全链路真机实测。

## 本地开发与构建

### 下载侧载安装包

- **GitHub 正式版侧载包（推荐自签名安装）**：前往 [GitHub Releases (`v0.1.23`)](https://github.com/DASungta/lessagent/releases/tag/v0.1.23) 下载预编译的 **未签名调试模式 HAP**（`lessagent-v0.1.23-unsigned.hap`，附 `.sha256` 校验文件，包名 `com.dasungta.lessagent`，兼容 `HarmonyOS API 20+`）。
- **华为 AGC 邀请测试版本**：同步已构建 `v0.1.23`（`versionCode: 24`）`API 20+` 正式签名 `.app` 用于华为 AppGallery Connect 邀请测试分发。

> **侧载说明**：出于系统安全机制，真机拒绝直接安装未签名包，而调试签名强绑定单台设备 UDID 与个人证书。下载未签名包后，请使用您自己的开发者账号注入调试签名后安装，或直接克隆源码在 DevEco Studio 中为 `com.dasungta.lessagent` 开启自动签名编译安装。

### 环境要求

- **DevEco Studio 6.1.1+（Release 版）** 与 SDK `6.1.1(24)`（`release` 产物兼容 `API 20+` / `6.0.0(20)`–`6.1.1(24)`，`default` 调试产物目标 `6.1.1(24)`）
- **Node.js 22+**（用于运行 `--experimental-strip-types` 宿主单元测试）
- 电脑或服务器上运行中的兼容服务端（例如 [T3 Code](https://github.com/pingdotgg/t3code) 服务端）

### 运行测试与构建 HAP

```bash
git clone https://github.com/DASungta/lessagent.git
cd lessagent

# 运行全部宿主单元测试与主题对比度校验（1584/1584）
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

## 兼容协议来源与开源协议

- 兼容协议参考：[pingdotgg/t3code](https://github.com/pingdotgg/t3code) · [DASungta/t3code](https://github.com/DASungta/t3code)（本项目为独立非官方第三方客户端）
- 开源协议：遵循 [MIT License](entry/src/main/resources/rawfile/t3code-license.txt)（应用内置许可证副本）。
