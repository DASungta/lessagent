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
  <a href="https://github.com/DASungta/lessagent/releases/tag/v0.1.23"><img src="https://img.shields.io/badge/Release-v0.1.23-22C9A8?style=flat-square" alt="Release v0.1.23" /></a>
  <img src="https://img.shields.io/badge/Tests-1584_passing-16A34A?style=flat-square" alt="1584 Tests Passing" />
  <img src="https://img.shields.io/badge/License-MIT-52525B?style=flat-square" alt="MIT License" />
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
  <a href="#documentation">Documentation</a>
</p>

</div>

---

> ### Independent & Unofficial Notice
> **LessAgent (码度)** is an **independent, unofficial third-party open-source client** (`com.dasungta.lessagent`). It is **not affiliated with, endorsed by, or sponsored by T3 Tools Inc. (Ping Labs) or Huawei Technologies Co., Ltd.**
> - LessAgent implements compatibility with the [T3 Code](https://github.com/pingdotgg/t3code) server protocol (`orchestrationProtocol=2`). The bundled [MIT license copy](entry/src/main/resources/rawfile/t3code-license.txt) is included for upstream protocol/code attribution.
> - Optional compatibility with the upstream hosted **T3 Connect** relay is supported on a best-effort basis with **no upstream long-term stability guarantees**. You can switch to a **self-hosted relay** or use **direct LAN / Tailnet / HTTPS pairing** at any time.

**LessAgent (码度)** is an independent, unofficial third-party native HarmonyOS client for [T3 Code](https://github.com/pingdotgg/t3code) designed for controlling remote development workspaces and coding agents. Running as a thin client, all coding agent execution and repository operations stay on your desktop or remote server while the phone delivers a responsive native ArkUI experience—covering chat timelines, Markdown, syntax highlighting, Mermaid diagrams, HTML / rich file previews, and Diff review—verified on real hardware.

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
  - 112 symmetric Light/Dark semantic color tokens (`base/element/color.json` & `dark/element/color.json`) guarded by automated WCAG AA (`>= 4.5:1`) contrast tests.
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

### `v0.1.23` (`versionCode: 24` · 2026-12-23 · GitHub Release / AGC Invite Testing) — Tablet Wide-Screen Composer & Cutout Inset Fixes, Loading/Reconnect Thread-Switch Race Hardening
- **Tablet Wide-Screen Composer & Reading-Column Alignment (`Index.ets`)**: Wrapped the chat composer in a full-width centering container with explicit `.width('100%')` before `.constraintSize({ maxWidth: 840 })`, fixing ArkUI sizing inner `Stack`/`Row` controls to the full >840vp detail pane and clipping the left `+` button, placeholder text, and right voice/send actions when the tablet sidebar is collapsed; also aligned `@` mention popovers, draft workspace headers, and status banners to the `840vp` reading column and cleared stale slot measurements on width changes.
- **Tablet Status-Bar Corner Cutout Filtering (`Layout.ts` / `WindowLayout.ets`)**: Checked horizontal `TYPE_CUTOUT` rects for vertical overlap against non-fullscreen `TYPE_SYSTEM`, `drawableRect`, and `TYPE_NAVIGATION_INDICATOR` bounds so corner punch-holes enclosed within the visible tablet status bar no longer add an awkward ~45vp dead strip beside `WorkspaceNavRail`, while preserving full cutout avoidance on landscape phones and reverse-landscape bottom corners.
- **Loading/Reconnect Thread-Switching Race & State Isolation (`T3Client.ets` / `CloudManager.ets` / `ThreadListPerf.ts` / `Index.ets`)**: Added `selectPendingThread` so taps during reconnect/loading win over stale `recovery.threadId` (unless an unacknowledged `pendingId` exists); guarded `watch()` with monotonic `watchSeq` / `watchingThreadId` against out-of-order responses; strictly scoped thread-level UI state in `Index.update()` to `this.threadId` with `threadOpenEpoch` / `watchEpoch` guards so cross-environment switches never flash prior threads; skipped redundant reconnects in `CloudManager.activate()` and `restoreAddress()`; and included project/environment/provider/model fields in `stableThreadRowKey`.
- **Verification & Release**: All `1584/1584` host unit tests passing; verified end-to-end on a physical Huawei MatePad Pro across portrait/landscape split-pane, wide-screen single-line/multiline composer, `@` mention & draft alignment, reconnect-window thread taps, out-of-order rapid switching, and dual-environment jumps; built signed `API 20+` release `.app` for AGC Invite Testing.

### `v0.1.22` (`versionCode: 23` · 2026-12-22 · GitHub Release / AGC Invite Testing) — Full Upstream `73cfeaa` Sync (Phases 1–5), Read Aloud & Cross-App Clipboard Fix
- **Sync Engine & Protocol Baseline (Phases 1–2)**: Full alignment with upstream `73cfeaa` wire contracts (compact shell encoding, `text-delta` streaming updates, `hostPressure` telemetry, and multi-route health probing), hardened atomic attachment downloads, Diff cache & line-comment safety, and PR auto-refresh draft preservation.
- **Cross-Machine Collaboration, T3 Connect & Security (Phase 3)**: Added cross-machine thread handoff, direct pairing & multi-account credential isolation, relay host requests, pasted-secret guardrails, and authoritative **Tools & MCP** per-thread overrides.
- **Voice Upgrades, Read Aloud & Rich Media (Phase 4)**: Added message **Read Aloud** playback bar (system CoreSpeech plus local / OpenAI / OpenRouter / xAI synthesis, playback speed, code-block skipping, and background playback controls), PCM16 speech support, native CSV/RTF/EPUB previews, and reference-counted preview capture.
- **Mobile Engineering Workbench (Phase 5)**: Added Thread Groups, Batch Triage multi-select with live eligibility re-checks, `@skill:` / `@pr:` & current-project-prioritized composer mentions, historical search pagination jump & highlighting, subagent hierarchy trees, PR merge queue / approval advisories, multi-repo & empty-repo Git guards, Issues batch summaries, and Scheduled Tasks 3-state `gateScript` & `sendMode`.
- **Real-Device Fixes**: Fixed the ArkUI reactivity gap where 0-message threads stayed stuck on `"正在同步会话…"` after snapshot arrival; upgraded 24 selectable `copyOption` bindings across 12 chat and workspace components from `CopyOptions.InApp` to `CopyOptions.LocalDevice` so copied chat text pastes directly into other apps (while preserving `CopyOptions.None` on protected issue views).
- **Verification & Release**: All `1580/1580` host unit tests and `416` strict cross-repo Golden vectors passing across 5 approved review phases; verified end-to-end on a physical Huawei Mate 60 Pro (LAN DPoP pairing, live streaming chat, ArkWeb LAN HTTP interaction, CoreSpeech Read Aloud, Push Kit, historical search jump, and cross-app Pasteboard verification); built `API 20+` unsigned debug HAP and signed release `.app`.

### `v0.1.21` (`versionCode: 22` · 2026-12-18 · GitHub Release / AGC Invite Testing) — Multi-Cloud Relay Token Chunk Serialization, Deduplication & Self-Healing
- **Serialized Chunked Asset Storage (`CloudStores.ets`)**: Added a per-`manifestAlias` module-level serialization queue around `ChunkedAssetStore` `load / save / clear` operations across instances, eliminating the race condition where multiple concurrent T3 Connect environments wrote the same generation chunks simultaneously, failed readback verification, and rolled back each other's active chunks (`"T3 Connect 中继令牌存储分片缺失"`).
- **Automatic Self-Healing for Disposable Token Caches**: Separated structural corruption (`CloudAssetCorruptError`: missing chunk, invalid manifest, length mismatch) from locked-screen/system-store errors so `RelayTokenStore`, `CloudEnvironmentTokenStore`, and `PendingSsoStore` automatically clear corrupted manifests and fall back to fresh token exchange (allowing devices already stuck on a broken cache to self-recover after upgrading without signing out), while never wiping valid credentials on lock or transient read failures.
- **Relay Token Exchange Deduplication (`CloudRelay.ets` / `CloudConnection.ets`)**: Added in-memory caching and `inFlight` coalescing across matching/superset scopes and concurrent `401 invalid_bearer` refreshes—and prevented narrower-scope tokens from overwriting broader cached scopes—cutting redundant `/v1/client/dpop-token` exchanges and AssetStore contention during multi-environment wakeups.
- **Verification & Release**: All `1230/1230` tracked host unit tests passing (including new concurrency, corruption self-healing, exchange deduplication, and coalesced-401 tests); verified end-to-end on a physical Huawei Mate 70 Pro with dual T3 Connect cloud environments across rapid refreshes, simultaneous reconnects, background/foreground resume, and repeated cold restarts; built `API 20+` unsigned debug HAP and signed release `.app`.

### `v0.1.20` (`versionCode: 21` · 2026-12-16 · GitHub Release / AGC Invite Testing) — Immersive Landscape Bottom Bar, In-Composer Chat Scroll Shortcuts & Landscape-Only List Highlight
- **Auto-Hide Bottom Navigation Indicator in Landscape**: Added `shouldHideNavigationIndicator` and wired `setSpecificSystemBarEnabled('navigationIndicator', !hide, true)` in `WindowLayout.ets` / `EntryAbility.ets` so landscape mode reclaims the full bottom height cleanly while portrait mode and foreground transitions automatically restore the system navigation bar.
- **Keyboard Chat-Message Scrolling from Composer Focus**: Added `Ctrl / Option + ↑ / ↓` (smooth adaptive scrolling with hold-to-repeat, working cleanly around HarmonyOS's OS-level `Cmd + ↑` shortcut), `PageUp / PageDown` (`Fn + ↑ / ↓`), and `Cmd / Ctrl / Option + Shift + ↑ / ↓` plus `Cmd / Ctrl + Home / End` (jump to top / latest message) while keeping cursor focus inside the composer, guarded against IME composition, `@` mention popovers, modal sheets, and plain text-caret navigation, with updated **Settings → Keyboard Shortcuts** help copy.
- **Landscape-Only Thread List Focus Ring**: Added `shouldShowListSelectionHighlight` and automatic highlight clearing on portrait return / search / orientation rotation back to portrait so portrait navigation stays clean while landscape split-pane keyboard focus remains crisp.
- **Verification & Release**: All `1224/1224` tracked host unit tests passing; verified end-to-end on physical Huawei Mate 70 Pro and Mate 60 Pro devices; built `API 20+` unsigned debug HAP and signed release `.app`.

### `v0.1.19` (`versionCode: 20` · 2026-12-14 · GitHub Release / AGC Invite Testing) — Adaptive Landscape Dual-Pane View & Bluetooth / External Keyboard Navigation
- **Adaptive Landscape Dual-Pane Workbench & Orientation Control**: Added pure TypeScript layout derivation (`Layout.ts`), window layout service (`WindowLayout.ets`), and compact left navigation rail (`WorkspaceNavRail`) for landscape phones and tablets (`phone / tablet`) with collapsible thread sidebar, automatic display-cutout safe-area avoidance, quick rotate & sidebar toggle controls, Follow System / Lock Landscape / Lock Portrait modes, and wide-layout adaptations across Files, Diff, Git, PRs, Workflows, Terminal, Preview, and Settings.
- **Bluetooth / USB Hardware Keyboard Shortcuts & Focus Navigation**:
  - Context-aware `Cmd/Ctrl + F`: searches threads in list focus, or opens the in-chat message search bar (with live match count, amber match highlighting, scroll-to-match, `Cmd/Ctrl + G` / `Shift+G`, and `↑/↓` / `Enter` cycling) inside chats.
  - `Cmd/Ctrl + 1~9` jumps directly to the first 9 visible threads and focuses the composer; `Cmd/Ctrl + K` opens global thread search; `Cmd/Ctrl + B` toggles the landscape sidebar; `Cmd/Ctrl + N` starts a new task; `Cmd/Ctrl + Enter` sends messages.
  - Layered `Esc` return (plus `Cmd/Ctrl + [` and `Cmd/Ctrl + 0` aliases for Bluetooth keyboards that map physical `Esc` to system Home) dismisses search bars/mentions/sheets and exits a blinking composer back to the thread list—auto-expanding a collapsed landscape sidebar and highlighting the active thread with a 2vp primary focus ring for `↑/↓` navigation and `Enter` open.
  - Compatible with physical Bluetooth keyboards reporting `KeySource.Unknown` and hardened against Chinese Pinyin IME Pre-IME leakage, with an updated **Settings → Keyboard Shortcuts** reference panel.
- **Verification & Release**: All `1222/1222` tracked host unit tests passing; verified end-to-end on a physical Huawei Mate 60 Pro across portrait/landscape split-pane, Light/Dark themes, sidebar collapsing, and physical Bluetooth keyboard flows; built `API 20+` unsigned debug HAP and signed release `.app`.

### `v0.1.18` (`versionCode: 19` · 2026-12-14 · GitHub Release / AGC Invite Testing) — Brand Rename, Generated/Tool Image Previews, Stale MCP Sign-In Suppression & Nested Video Links
- **Chinese Brand Update (`码度` · LessAgent)**: Updated localized app names, launcher shortcuts, privacy notice, and push bridge copy to `码度` (English remains `LessAgent`).
- **Inline Generated, Viewed & Tool-Output Images**: Renders `image_gen.imagegen` generated images (`savedPath`, including outside-workspace host paths) directly inline in work groups, displays `view_image` thumbnails in a 2-column grid, resolves `tool-output-image` (`t3-tool-image://`) via `assets.createUrl` with structured JSON formatting (stripping raw base64), raises signed asset path/URL validation bounds, and deduplicates against adjacent message embeds.
- **Stale MCP Sign-In Notice Suppression**: Automatically hides superseded MCP sign-in prompts once subsequent MCP tool calls succeed for the same server, when `mcpGateway.servers` reports the server as signed in, or after a newer local sign-in timestamp—while preserving genuine sign-in prompts.
- **Nested Markdown Video Links & `<video>` Tag Support**: Recursively parses links, media, and nested emphasis inside `**` / `*` / `_` / `~~` and `[...](...)` (fixing bold-wrapped `.mp4` links rendering as literal Markdown text), adds inline and multi-line `<video><source ...></video>` native player support, and enforces CJK/ASCII intraword underscore boundaries.
- **Verification & Release**: All `1208/1208` host unit tests passing; verified end-to-end on a physical Huawei Mate 60 Pro across generated/viewed/tool-output images, bold `.mp4` link playback, `<video>` blocks, and suppressed vs. active MCP sign-in cards; built `API 20+` unsigned debug HAP and signed release `.app`.

### `v0.1.17` (`versionCode: 18` · 2026-12-05 · GitHub Release / AGC Invite Testing) — Live Browser Preview Fix
- **Zero-Byte Binary Latency Probe Support**: Added compatibility for 0-byte binary latency probes sent ahead of idle-link frames by newer T3 Code servers (upstream `#47794`), immediately replying with `ack` instead of routing them into JPEG frame validation—fixing false `"Invalid JPEG frame or exceeds 2 MiB"` / stream-stopped failures in Browser Preview.
- **HarmonyOS NetworkKit NAPI Handling**: Handled the `@kit.NetworkKit` WebSocket behavior where 0-byte binary messages deliver `undefined` to JS message listeners so valid latency probes are never misclassified as corrupt frames.
- **Verification & Release**: Added protocol and panel regression tests (`1205/1205` host unit tests passing), verified live rendering and interaction directly against a newer T3 Code server on a physical Huawei Mate 60 Pro, and submitted the signed `API 20+` release package to Huawei AppGallery Connect (AGC) Invite Testing.

### `v0.1.16` (`versionCode: 17` · 2026-12-05 · AGC Invite Testing) — Thread List & Search Completeness Fixes
- **Lifted Composite ID Length Limits**: Raised entity ID validation limits from 256 to 2048 characters across protocol parsing, local shell caches, turn-item detail fetches, peer-link cards, recovery records, draft references, and notification targets—fixing threads with long composite orchestration v2 identifiers (such as pending questions, approvals, or delegated subagents) being silently omitted from lists and search.
- **Hardened Search Batch Parsing**: Isolated per-thread parsing failures in server search responses so one malformed entry no longer aborts remaining search results in the batch.

### `v0.1.15` (`versionCode: 16` · 2026-12-03 · AGC Invite Testing) — Native Push Kit & Multi-Environment Push Bridge
- **Native Background Push Closed Loop**: Integrated Huawei Push Kit (privacy-gated token registration, standalone system notification toggle, one-tap Push Token copy, foreground deduplication/fallback, and killed-process cold-start deep navigation across environments), and eliminated the cold-start reconnect storm during notification launches.
- **Multi-Environment Push Bridge**: Added the zero-dependency Node 22+ bridge [`tools/harmony-push-bridge`](tools/harmony-push-bridge/README.md) (`orchestration:read` read-only scope, `structured` / `rich` / `minimal` notification modes) to watch multiple T3 Code servers and push approval, prompt, completion, and failure notifications to HarmonyOS devices.

### `v0.1.14-preview` (`versionCode: 15` · 2026-12-02 · GitHub Release Preview) — End-to-End Voice Input Redesign
- **Inline Recording Bar & Cross-Page Floating Pill**: Retires the fullscreen voice modal in favor of one-tap inline composer dictation with isolated waveform/timer/live-caption subscriptions, smart cursor/selection insertion, submission blocking across touch and hardware keyboards, a cross-page floating control pill, and token-based keep-awake across recording, remote transcription, and post-processing.
- **Host Batch & `/ws/voice` Live Streaming Transcription**: Full T3 Code server speech protocol integration (single-allocation `DataView` binary PCM framing, per-endpoint timeouts, race-safe cancellation, 5-point multi-environment grant verification, no silent fallback to on-device when offline); supports 2-in-flight `/ws/voice` streaming captions with automatic S16 shadow-buffer fallback to batch upload on drop and 10-minute TTL no-re-record retry.
- **Cloud Transcription, Text Cleanup & Voice Settings**: New **Settings → Voice Input** panel covering on-device / host / cloud (OpenAI, xAI, OpenRouter) selection, host model download & switching (`settings:write` fail-closed gated), per-provider privacy disclosures & API key/model setup, and draft-environment-scoped optional text cleanup (skip anytime or auto-fallback to raw transcript on error).
- **Privacy Consent v2 & Real-Device Verification**: Upgraded privacy disclosure to v2 with updated 3-locale `microphone_reason` copy, verified through two rounds of cross-model review, host unit tests, and full end-to-end Huawei Mate 60 Pro testing.

## Development & Build

### Download Sideload Package

- **GitHub Release Sideload HAP (recommended for self-signed install)**: Download the prebuilt **unsigned debug-mode HAP** (`lessagent-v0.1.23-unsigned.hap`, with `.sha256` checksum, bundle `com.dasungta.lessagent`, compatible with `HarmonyOS API 20+`) from [GitHub Releases (`v0.1.23`)](https://github.com/DASungta/lessagent/releases/tag/v0.1.23).
- **Huawei AGC Invite Testing**: The corresponding signed `API 20+` release `.app` for `v0.1.23` (`versionCode: 24`) is also built for Huawei AppGallery Connect Invite Testing distribution.

> **Sideloading Note**: Devices reject unsigned HAPs as well as debug packages signed for another device's UDID. Sign unsigned packages with your own developer certificate/profile, or clone the repo and build with automatic signing for `com.dasungta.lessagent` in DevEco Studio.

### Prerequisites

- **DevEco Studio 6.1.1+ (Release)** with SDK `6.1.1(24)` (`release` product targets `API 20+` / `6.0.0(20)`–`6.1.1(24)`; `default` debug product targets `6.1.1(24)`)
- **Node.js 22+** (required for `--experimental-strip-types` host unit tests)
- A running compatible server (such as a [T3 Code](https://github.com/pingdotgg/t3code) server) on your desktop or remote machine

### Testing & Building

```bash
git clone https://github.com/DASungta/lessagent.git
cd lessagent

# Run all host unit tests and theme contrast checks (1584/1584)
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

## Protocol Compatibility & License

- Compatible upstream protocol reference: [pingdotgg/t3code](https://github.com/pingdotgg/t3code) · [DASungta/t3code](https://github.com/DASungta/t3code) (independent, unofficial third-party client)
- License: [MIT License](entry/src/main/resources/rawfile/t3code-license.txt) (bundled license copy).
