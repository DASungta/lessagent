<div align="center">

<p>
  <img src="docs/assets/logo.png" width="112" alt="LessAgent (码度) Logo" />
</p>

<h1>LessAgent (码度)</h1>

<p>
  An independent, unofficial third-party native HarmonyOS client for <strong>T3 Code</strong> built with <strong>ArkTS + ArkUI</strong> —<br />
  connect to your desktop or remote T3 Code server to drive coding agents, inspect diffs, and operate dev tools from your phone.
</p>

<p>
  <img src="https://img.shields.io/badge/HarmonyOS_API-20%2B-0C4146?style=flat-square" alt="HarmonyOS API 20+" />
  <img src="https://img.shields.io/badge/ArkTS_%2B_ArkUI-Native-166B64?style=flat-square" alt="ArkTS + ArkUI Native" />
  <a href="https://github.com/DASungta/lessagent/releases/tag/v0.1.24"><img src="https://img.shields.io/badge/Release-v0.1.24-22C9A8?style=flat-square" alt="Release v0.1.24" /></a>
  <img src="https://img.shields.io/badge/Tests-1585_passing-16A34A?style=flat-square" alt="1585 Tests Passing" />
  <img src="https://img.shields.io/badge/License-MIT-52525B?style=flat-square" alt="MIT License" />
  <a href="https://github.com/DASungta/lessagent/issues/1"><img src="https://img.shields.io/badge/WeChat_Group-Join-07C160?style=flat-square&logo=wechat&logoColor=white" alt="Join WeChat Group" /></a>
</p>

<p>
  <a href="README.md">简体中文</a> · <strong>English</strong>
</p>

<p>
  <a href="#independent--unofficial-notice">Disclaimer</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#quick-guide">Quick Guide</a> ·
  <a href="#release-notes">Release Notes</a> ·
  <a href="#development--build">Development &amp; Build</a> ·
  <a href="#project-structure">Project Structure</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#community">Community</a>
</p>

</div>

---

> ### Independent & Unofficial Notice
> **LessAgent (码度)** is an **independent, unofficial third-party open-source client** (`com.dasungta.lessagent`). It is **not affiliated with, endorsed by, or sponsored by T3 Tools Inc. (Ping Labs) or Huawei Technologies Co., Ltd.**
> - LessAgent implements compatibility with the [T3 Code](https://github.com/pingdotgg/t3code) server protocol (`orchestrationProtocol=2`). The bundled [MIT license copy](entry/src/main/resources/rawfile/t3code-license.txt) is included for upstream protocol/code attribution.
> - Optional compatibility with the upstream hosted **T3 Connect** relay is supported on a best-effort basis with **no upstream long-term stability guarantees**. You can switch to a **self-hosted relay** or use **direct LAN / Tailnet / HTTPS pairing** at any time.

**LessAgent (码度)** is an independent, unofficial third-party native HarmonyOS client for [T3 Code](https://github.com/pingdotgg/t3code) designed for controlling remote development workspaces and coding agents. Running as a thin client, all coding agent execution and repository operations stay on your desktop or remote server while the phone delivers a responsive native ArkUI experience—covering chat timelines, Markdown, syntax highlighting, Mermaid diagrams, HTML / rich file previews, and Diff review—verified on real hardware.

> [!TIP]
> **How to Install**:
> - **Huawei AppGallery (Overseas)**: Now available on Huawei AppGallery outside Mainland China — search for **LessAgent** to install directly.
> - **Huawei AGC Invite Testing**: Join the [WeChat Group](https://github.com/DASungta/lessagent/issues/1) to request Huawei AppGallery Connect Invite Testing access and install the officially signed build.
> - **Sideload / Build from Source**: You can also download the unsigned HAP from [GitHub Releases](https://github.com/DASungta/lessagent/releases/tag/v0.1.24) or follow [Development & Build](#development--build).

## Screenshots

| Home Workbench | Chat & Code Highlighting | File Browser & Native Mermaid | Git Status & Commit |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.10/01-home-light.jpeg" width="200" alt="Home Workbench (Light)" /> | <img src="docs/screenshots/promo-v0.1.10/02-chat-light.jpeg" width="200" alt="Chat and Code Highlighting (Light)" /> | <img src="docs/screenshots/promo-v0.1.10/03-files-mermaid-light.jpeg" width="200" alt="File Browser and Native Mermaid (Light)" /> | <img src="docs/screenshots/promo-v0.1.10/04-git-light.jpeg" width="200" alt="Git Status and Commit (Light)" /> |

| Grouped Settings | About & Notice | Home Workbench (Dark) | Chat Detail (Dark) |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.10/05-settings-light.jpeg" width="200" alt="Grouped Settings (Light)" /> | <img src="docs/screenshots/promo-v0.1.10/06-about-version-light.jpeg" width="200" alt="About and Independent Notice" /> | <img src="docs/screenshots/promo-v0.1.10/07-home-dark.jpeg" width="200" alt="Home Workbench (Dark)" /> | <img src="docs/screenshots/promo-v0.1.10/08-chat-dark.jpeg" width="200" alt="Chat Detail (Dark)" /> |

> Portrait real-device screenshots above were captured from **LessAgent (码度) `v0.1.10`** against an isolated test server and demo repository fixture across Light and Dark themes.

### Landscape Dual-Pane & Hardware Keyboard Preview

| Landscape Dual-Pane Workbench (Light · Focus Ring) | Landscape Dual-Pane Workbench (Dark) |
| :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.19/01-landscape-chat-light.jpeg" width="420" alt="Landscape Dual-Pane Workbench (Light)" /> | <img src="docs/screenshots/promo-v0.1.19/02-landscape-chat-dark.jpeg" width="420" alt="Landscape Dual-Pane Workbench (Dark)" /> |

| Collapsed Sidebar & In-Chat Search (`Cmd/Ctrl + F`) | Bluetooth / USB Keyboard Shortcuts Guide |
| :---: | :---: |
| <img src="docs/screenshots/promo-v0.1.19/03-landscape-chat-search-light.jpeg" width="420" alt="Collapsed Sidebar and In-Chat Search" /> | <img src="docs/screenshots/promo-v0.1.19/04-landscape-keyboard-help-dark.jpeg" width="420" alt="Bluetooth and USB Keyboard Shortcuts Guide" /> |

> Landscape and external-keyboard screenshots above were captured on a physical Huawei Mate 60 Pro running **LessAgent (码度)** against an isolated demo environment, showcasing Light/Dark split-pane views, collapsible sidebar, context-aware in-chat search, and the built-in shortcut guide.

## Features

- **Multi-Environment Workbench & Thread Management**
  - Direct pairing over LAN, SSH, Tailnet, or loopback (manual entry, QR code scan, `lessagent://` and compatible `t3code://` deep links), peer-linked multi-environment management, plus optional T3 Connect (email / OTP / 2FA / SSO login, `OAuth + PKCE + DPoP`) or custom self-hosted Cloud Relay compatibility.
  - Floating 5-tab bottom bar (`Chats / Pull Requests / Workflows / Usage / Settings`) with deduplicated needs-you workflow badge and quick **New Task** action; repository/path/flat thread grouping, search, environment & project filters, pin, snooze, settle, archive, multi-draft restoration, and model search / favorites / provider & legacy filters.
- **Adaptive Landscape Dual-Pane View & Orientation Control**
  - Native landscape phone and tablet (`phone / tablet`) split-pane workbench: compact left navigation rail (`WorkspaceNavRail`), collapsible thread sidebar, and wide main chat/tool canvas with automatic display-cutout safe-area avoidance and automatic bottom navigation indicator hiding in landscape (restored automatically in portrait).
  - Supports **Follow System**, **Lock Landscape**, and **Lock Portrait** modes with quick rotate and sidebar-collapse controls in the top bar and rail; Files, Diff, Git, PRs, Workflows, Terminal, Preview, and Settings are all adapted for wide landscape layouts.
- **Bluetooth / USB Hardware Keyboard Shortcuts & Focus Navigation**
  - Context-aware **`Cmd/Ctrl + F`**: searches threads when focused in the thread list, and opens the in-chat message search bar (with live match counts, amber match highlighting, scroll-to-match, `Cmd/Ctrl + G` / `Shift+G`, and `↑/↓` / `Enter` cycling) when inside a conversation.
  - **`Cmd/Ctrl + 1~9`** jumps directly to the first 9 visible threads and focuses the composer; **`Cmd/Ctrl + K`** opens global thread search; **`Cmd/Ctrl + B`** toggles the landscape sidebar; **`Cmd/Ctrl + N`** starts a new task; **`Cmd/Ctrl + Enter`** sends a message.
  - In-chat message scrolling without leaving the blinking composer: **`Ctrl / Option + ↑ / ↓`** scrolls smoothly with hold-to-repeat (avoiding HarmonyOS's OS-level interception of `Cmd + ↑`), **`PageUp / PageDown`** (`Fn + ↑ / ↓` on compact keyboards) turns pages, and **`Cmd / Ctrl / Option + Shift + ↑ / ↓`** (plus `Cmd/Ctrl + Home / End`) jumps straight to the top or latest message.
  - Layered **`Esc`** return (plus **`Cmd/Ctrl + [`** and **`Cmd/Ctrl + 0`** aliases for Bluetooth keyboards that map physical `Esc` to system Home) dismisses search bars/mentions/sheets first and then exits an active blinking composer back to the thread list—auto-expanding a collapsed landscape sidebar and highlighting the active thread with a crisp primary focus ring in landscape mode (portrait mode keeps the list free of focus borders) for `↑/↓` selection and `Enter` open—complete with `KeySource.Unknown` and Chinese Pinyin Pre-IME protection.
- **Durable Workflows & Issue Tracking**
  - Native **Workflows** tab with live multi-environment subscriptions (`workflows.subscribe`), `Needs You / Running / All` views, question-kind filtering, full step timeline (`quick` collapsible steps, `agent` summaries & fact pills, parallel groups, queue steps, nested child runs, draft-preserving interactive prompts, pause recovery, and cancellation), plus bidirectional Pull Request links.
  - Native **Issues** workspace with cross-environment/project filtering (state, labels, assignees, search, and persisted Saved Views), issue creation/editing/comment threads, agent task launching, linked thread/PR/workflow navigation, and **Issue Trackers** account/binding settings.
- **Native Chat, Composer & Rich Media Rendering**
  - Pure ArkUI message timeline with turn-grouped collapsible work logs & checkpoints, subagent thread inspection, and tool approval (with invisible/bidi anti-spoofing highlights & structured push hooks) / Agent feedback / secret request cards; bottom **floating status capsule** surfaces live run progress, subagents, queued prompts, and **browser-preview control status** with one-tap jump to the remote preview controller.
  - **1–6 line auto-growing scrollable composer** with unified **`@` context mentions** (recent & global threads, workspace files, connected environments, models, with clickable `t3-context://` references in messages), attachment thumbnail & file card preview strip, and **inline voice dictation** (live waveform, timer & captions, cross-page floating pill, smart caret insertion, on-device offline default plus optional authorized host batch/streaming models, cloud speech, and draft text cleanup).
  - Native Markdown rendering (including nested/mixed ordered list numbering and chunked long-document rendering), syntax-highlighted code blocks (`8–18` font size and word wrap), LaTeX math, native ArkUI Mermaid diagrams (flowchart, sequence, class, and state diagrams), inline & fullscreen **HTML (`html_render`)** and **document-bound sandboxed MCP App** views, plus media save & share.
- **Mobile Developer Toolbox**
  - Workspace file browser and full-text search with multi-format preview (**Markdown, live/source HTML toggle, encrypted PDF native password unlock, ZIP archive browsing, CSV/TSV tables, RTF, UTF-8 / GB18030 encoding switch, images/video/audio**) and streaming large-file loading; isolated preview scrolling prevents background scroll bleed and preserves chat scroll position upon return.
  - Line-selectable Diff viewer with word-level highlights and inline review comments, plus full Git workflows (status, stage, commit, branches, push/pull).
  - GitHub Pull Requests reader / review / guide tour (`Viewed` tracking, Saved Views, `headSha`-pinned guards, auto-merge & stack auto-merge, linked workflow runs & PR Agent actions), one-tap remote ANSI terminal in the chat top bar (with scrollback & copy), MCP OAuth sign-in, remote browser preview (with HTTP Auth & native `<select>` picker), and iOS Simulator / Android Emulator device preview.
- **Design System & Native System Integration**
  - 114 symmetric Light/Dark semantic color tokens (`base/element/color.json` & `dark/element/color.json`) aligned with HarmonyOS native layered surfaces and immersive safe-area status/navigation bars, guarded by automated WCAG AA (`>= 4.5:1`) contrast tests.
  - Localized app identity (`码度` in Simplified Chinese, `LessAgent` in English), system share sheet integration to import images and files into task drafts, plus a `2×2` home-screen shortcut widget and launcher quick actions.
  - **Native HarmonyOS Push Kit & Multi-Environment Push Bridge**: Privacy-gated Push Token registration with one-tap copy, standalone system notification permission toggle, foreground deduplication/fallback, and killed-process cold-start deep navigation across environments. Includes the zero-dependency Node 22+ bridge [`tools/harmony-push-bridge`](tools/harmony-push-bridge/README.md) (`orchestration:read` read-only scope, `structured` multi-line inbox cards / `rich` redacted snippets / `minimal` modes) to watch multiple T3 Code servers and deliver approval, input, completion, and failure notifications to your HarmonyOS devices.

## Quick Guide

| Action | Where to Start |
|---|---|
| **Start a task or resume a chat** | Tap the **New Task** button at the bottom-right of the floating bar, or select an existing thread. The composer auto-grows across 1–6 scrollable lines; switch environment, project, model (with search & favorites), and mode beneath it. |
| **`@` context mentions & attachments** | Type `@` or open the mention picker to reference threads, workspace files, environments, or models; attached images and files appear as tappable thumbnails/cards above the composer. |
| **Manage connected environments** | Tap the `LessAgent` wordmark in the top-left of the home screen to pair manually, scan a QR code, import a deep link, or manage multiple routes and peer-linked environments. |
| **Search & filter threads** | Use the search or filter icon in the home top-right bar to search across threads or scope by environment and project. |
| **Landscape dual-pane & rotation** | Rotate your phone or tap the rotate button in the top bar / left nav rail to enter split-pane mode; collapse or expand the thread sidebar anytime via the top-left button or `Cmd/Ctrl + B`, or lock orientation in **Settings → Screen Orientation & Landscape View**. |
| **Bluetooth / USB keyboard navigation** | With an external keyboard attached, press `Cmd/Ctrl + F` for context-aware search (threads in list, messages in chat), `Cmd/Ctrl + 1~9` to jump to the first 9 threads, and `Esc` (or `Cmd/Ctrl + [` / `Cmd/Ctrl + 0`) to return to the list and move with `↑/↓` and `Enter`; open **Settings → Keyboard Shortcuts** anytime for the full reference. |
| **Files, Diff, Git, PRs, Terminal & Preview** | Inside a chat, tap the terminal icon in the top bar for direct shell access, or open **More** (`···`) for Files (Markdown / HTML / PDF / ZIP / CSV / media), Diff, Git, Pull Requests, Browser Preview, and Device Preview. When an agent is driving a web page, tap the bottom **floating status capsule** to jump straight to the preview controller. |
| **Import via system share sheet** | Pick an image or file in Gallery / Files → Share → **LessAgent** (`码度` in Chinese), verify the preview and target project, and save it as a draft. |
| **Inline voice dictation** | Tap the mic button directly in the chat composer to dictate without leaving context (auto-collapses into a floating pill when switching pages); configure host models, cloud providers, and text cleanup in **Settings → Voice Input** — results always stay editable drafts and never auto-send. |
| **Workflows & Issues** | Switch to the **Workflows** tab to track live runs and answer prompts; browse and manage **Issues** from project overview, PR/workflow links, or **Settings → Issue Trackers**. |
| **Task notifications & background push** | Open **Settings → Task Notifications** to accept the push privacy notice, enable system notifications, and copy your device Push Token; pair your servers with [`tools/harmony-push-bridge`](tools/harmony-push-bridge/README.md) to receive lock-screen/background approval, input, completion, and failure alerts that open the target thread directly. |
| **Code typography, projects, worktrees & schedules** | Switch to the **Settings** tab at the bottom to configure code font size (`8–18`) / word wrap, Voice Input, Labs flags, Issue Trackers, add projects, manage source control, override per-project worktree settings, create scheduled tasks, and switch themes. |

## Release Notes

For full changelogs and release artifacts across versions, see [GitHub Releases](https://github.com/DASungta/lessagent/releases).

## Development & Build

### Download & Install

- **Huawei AppGallery (Overseas)**: Now available on Huawei AppGallery outside Mainland China — search for **LessAgent** directly in AppGallery to install.
- **Huawei AGC Invite Testing**: The corresponding signed `API 20+` release `.app` for `v0.1.24` (`versionCode: 25`) is built for Huawei AppGallery Connect Invite Testing distribution; join the [WeChat Group](https://github.com/DASungta/lessagent/issues/1) to request access with your Huawei ID.
- **GitHub Release Sideload HAP (self-signed install)**: Download the prebuilt **unsigned debug-mode HAP** (`lessagent-v0.1.24-unsigned.hap`, with `.sha256` checksum, bundle `com.dasungta.lessagent`, compatible with `HarmonyOS API 20+`) from [GitHub Releases (`v0.1.24`)](https://github.com/DASungta/lessagent/releases/tag/v0.1.24).

> **Sideloading Note**: Devices reject unsigned HAPs as well as debug packages signed for another device's UDID. Sign unsigned packages with your own developer certificate/profile, or clone the repo and build with automatic signing for `com.dasungta.lessagent` in DevEco Studio.

### Prerequisites

- **DevEco Studio 6.1.1+ (Release)** with SDK `6.1.1(24)` (`release` product targets `API 20+` / `6.0.0(20)`–`6.1.1(24)`; `default` debug product targets `6.1.1(24)`)
- **Node.js 22+** (required for `--experimental-strip-types` host unit tests)
- A running compatible server (such as a [T3 Code](https://github.com/pingdotgg/t3code) server) on your desktop or remote machine

### Testing & Building

```bash
git clone https://github.com/DASungta/lessagent.git
cd lessagent

# Run all host unit tests and theme contrast checks (1585/1585)
node --experimental-strip-types --test tests/*.test.mjs

# Build the Debug HAP (override DevEco Studio path via DEVECO_HOME if needed)
./scripts/build.sh

# Build API 20+ signed Release .app (requires release signing env)
./scripts/build-release.sh
```

> **Signing Note**: The bundle name is now `com.dasungta.lessagent`. Before installing onto a physical device or building a release package, generate and configure your own debug/release signing certificate and profile for `com.dasungta.lessagent` in DevEco Studio / AGC. Never commit personal certificates or keys to public repositories.

## Project Structure

```text
lessagent/
├── AppScope/                         # App metadata (com.dasungta.lessagent), layered icon & localized names
│   └── resources/{base,zh_CN,en_US}/ # Localized app_name ("码度" / "LessAgent")
├── entry/src/main/
│   ├── ets/
│   │   ├── common/                   # Theme.ets (typography, spacing, radius & size tokens)
│   │   ├── components/               # Feature panels, HTML/MCP views, status capsule & ui/ primitives
│   │   ├── pages/                    # Main entry page Index.ets
│   │   ├── protocol/                 # Server protocol, reducers, Markdown/Diff/Mermaid/HTML/Mention parsers
│   │   ├── services/                 # Networking, pairing/auth, remote terminal & OS bridges
│   │   ├── storage/                  # Local preferences, profiles & draft persistence
│   │   ├── entryability/             # Main Ability, share sheet & deep-link handlers (lessagent:// & t3code://)
│   │   └── formextension/            # 2×2 home-screen widget extension
│   └── resources/
│       ├── base/element/color.json   # Light theme: 112 semantic color tokens
│       ├── dark/element/color.json   # Dark theme: 112 semantic color tokens
│       ├── {base,zh_CN,en_US}/       # Localized permission reasons & shortcut labels
│       └── rawfile/                  # Bundled attribution license & relay compatibility defaults
├── scripts/                          # Build/release scripts, replay helpers & device keep-awake tool
├── tools/harmony-push-bridge/        # Zero-dependency multi-environment Huawei Push Kit v3 bridge CLI/daemon
├── tests/                            # Host unit tests & Light/Dark WCAG AA contrast checks
└── docs/                             # Brand logo (assets/), design system, plans, shots & evidence
```

## Documentation

- **Design & Visual System**: [Design System & Tokens](docs/design/README.md) · [Interactive Style Guide](docs/design/style-guide.html) · [Visual Refresh Device Evidence (Steps 2–6b)](docs/evidence/visual-refresh)
- **Progress & Roadmap**: [Development Status](docs/development-status.md) · [Full Mobile Migration Plan (R0–R8)](docs/full-mobile-migration-plan.md)
- **Reference Ledgers**: [Mobile Capability Matrix](docs/r0-mobile-capability-matrix.md) · [Route Ledger](docs/r0-route-ledger.md) · [R6–R8 Acceptance](docs/r6-r8-acceptance.md)
- **Device Tooling & Handoff**: [HarmonyOS Multi-Environment Push Bridge Guide (ZH)](tools/harmony-push-bridge/README.md) · [Device Keep-Awake Guide](docs/device-keep-awake.md) · [Developer Handoff Notes (ZH)](docs/开发交接.md)

## Scope & Status

Core end-to-end mobile workflows, the visual refresh, adaptive landscape dual-pane layouts, and Bluetooth/USB hardware keyboard navigation have been verified on real hardware. External-dependency edge cases (such as an external iOS Simulator host, self-hosted production cloud-relay deployment, and specialized foldable posture matrices) remain tracked in the documentation; host unit tests do not replace real-device verification.

## Community

<a href="https://github.com/DASungta/lessagent/issues/1"><img src="https://img.shields.io/badge/WeChat_Group-Join-07C160?style=flat-square&logo=wechat&logoColor=white" alt="Join WeChat Group" /></a>
<a href="https://github.com/DASungta/lessagent/issues"><img src="https://img.shields.io/badge/GitHub-Issues-181717?style=flat-square&logo=github&logoColor=white" alt="GitHub Issues" /></a>

Click the **WeChat Group** badge above to open [Issue #1](https://github.com/DASungta/lessagent/issues/1) for the latest group QR code — join to discuss usage, share feedback, or apply for **Huawei AGC Invite Testing**.

## Protocol Compatibility & License

- Compatible upstream protocol reference: [pingdotgg/t3code](https://github.com/pingdotgg/t3code) · [DASungta/t3code](https://github.com/DASungta/t3code) (independent, unofficial third-party client)
- License: [MIT License](entry/src/main/resources/rawfile/t3code-license.txt) (bundled license copy).
