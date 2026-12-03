# harmony-push-bridge

面向 **简码（LessAgent）** 的单点零依赖多环境鸿蒙推送桥接器：

- 运行环境：**Node.js 22.18.0+**（无额外参数直接导入 `.ts`；若使用 Node 22.6–22.17 请附加 `--experimental-strip-types`），零第三方 npm 依赖，直接复用 `entry/src/main/ets/protocol/Awareness.ts` 共享感知逻辑
- 拓扑：监控多个原版 T3 Code 环境（支持局域网 `http://` 与公网 `https://*.dasungta.cn`），通过华为 Push Kit REST API v3 向鸿蒙真机下发后台系统通知
- 安全：只读权限（`scope=orchestration:read`）、不开启 HTTP 注册端口、所有密钥/配置文件权限 `0600` 且已加入 `.gitignore`
- 通知样式：支持 `push.contentMode` 三档内容模式（`structured` 默认结构化多行卡片 `style: 3`、`rich` 自动脱敏富摘要、`minimal` 最小隐私占位文案），并支持可选角标增量 `push.badgeAddNum`（默认 `0` 不累加，避免未清角标残留）

---

## 1. 准备工作

1. 确认 AGC 服务账号私钥 JSON 已安全保存在：
   `~/.ohos/release/com.dasungta.lessagent/push-service-account.json`（权限 `600`，包含 `project_id`、`key_id`、`sub_account`、`private_key`、`token_uri`）。
2. 复制示例配置并设为仅本人可读：
   ```bash
   cp tools/harmony-push-bridge/config.example.json tools/harmony-push-bridge/config.json
   chmod 600 tools/harmony-push-bridge/config.json
   ```
3. 在手机端打开简码 **设置 → 任务通知**，同意隐私声明后点击 **一键复制令牌**，将其填入 `config.json` 的 `tokens` 数组。

---

## 2. 配对 4 个原版 T3 环境（只读权限）

每个环境需要单独配对一次（换取 `scope=orchestration:read` 的 30 天 Bearer Token，不可复用手机端 DPoP 会话）：

```bash
node tools/harmony-push-bridge/cli.mjs pair \
  --url "https://your-env.dasungta.cn/#token=<ONE_TIME_CODE>" \
  --label "Mac Studio"
```

也支持分开传入 `--url` 与 `--code`（或直接传入 `lessagent://pair?pairingUrl=...`）：

```bash
node tools/harmony-push-bridge/cli.mjs pair \
  --url "http://192.168.1.10:3773" \
  --code "<ONE_TIME_CODE>" \
  --label "局域网主机"
```

---

## 3. 健康检查（`doctor`）

检查配置文件权限、Service Account PS256 JWT 本地签发、设备 Token 可疑状态（`80300007`）、各环境 `orchestrationProtocol=2` 连通性、HTML 403 / Cloudflare WAF 拦截、以及 30 天 Bearer 凭据到期预警（提前 5 天提醒）：

```bash
node tools/harmony-push-bridge/cli.mjs doctor
```

---

## 4. 真机一键测试推送（`test-push`）

可直接通过命令行参数测试 `actionType: 1`（推荐）与 `actionType: 0`、`category: WORK` / `testMessage: true`，以及三档通知内容样式（`minimal` / `structured` / `rich`）的真机表现：

```bash
# 推荐：structured 结构化多行卡片（style: 3 + inboxContent，不含聊天正文）
node tools/harmony-push-bridge/cli.mjs test-push \
  --token "<HARMONY_PUSH_TOKEN>" \
  --mode structured \
  --action-type 1 \
  --category WORK \
  --test-message true \
  --env "<ENV_ID>" \
  --project "t3code-harmony" \
  --thread "<THREAD_ID>" \
  --thread-title "接通鸿蒙原生推送与多环境桥接" \
  --branch "main" \
  --model "gemini-4-neon" \
  --kind approval \
  --subkind command

# 富摘要模式：rich（带脱敏摘要与多行展开）
node tools/harmony-push-bridge/cli.mjs test-push \
  --token "<HARMONY_PUSH_TOKEN>" \
  --mode rich \
  --category WORK \
  --test-message true \
  --env "<ENV_ID>" \
  --project "t3code-harmony" \
  --thread "<THREAD_ID>" \
  --thread-title "鸿蒙发版与推送样式升级" \
  --kind completed \
  --summary "任务已完成，全部宿主单测通过。"
```

### 通知内容模式（`push.contentMode`）

| 模式 | 说明 | 经由华为推送通道的内容 |
|---|---|---|
| `structured`（默认） | 多行结构化卡片（`style: 3` + 3 行 `inboxContent`），展示状态细分（如命令审批 / 方案待确认）、项目名、环境与分支、会话标题、模型名 | 仅元数据，不含聊天正文或报错堆栈 |
| `rich` | 在 `structured` 基础上额外附带脱敏后的单句摘要（完成回复首句 / 失败原因，待审批与待输入按需通过只读 `orchestration.subscribeThread` 首帧拉取后立即 `Interrupt` 取消流） | 元数据 + 脱敏摘要（自动屏蔽私钥、`Bearer`、常见 API Key 与 URL 敏感参数） |
| `minimal` | 极简隐私单行文案（如「有一个任务等待你审批，点击查看会话。」） | 仅环境名与事件类型 |

---

## 5. 启动多环境守护进程（`run`）

```bash
node tools/harmony-push-bridge/cli.mjs run
```

运行特性：
- **单实例锁**：通过临时文件写满后原子硬链接 + PID 存活检测避免多开与创建期竞态；`test-push` 不写入 daemon 的 `state.json`；
- **WS 协议严格对齐**：`POST /api/auth/websocket-ticket/rpc` 换一次性票据 → `ws(s)://.../ws?orchestrationProtocol=2&wsTicket=...`（不带 `frameParts=1`）→ 握手超时与 HTTP 426/401/HTML 403 诊断 → `server.getConfig` 校验 `environmentId` → `orchestration.subscribeShell`（`omitIdleSubagents: true`、`omitOlderSettled: false`、`afterSequence` 仅同进程重连使用）→ 每 `Chunk` 立即回 `Ack` → 20s 主动 `Ping` / 10s 严格 `Pong` 超时；
- **完整感知与 5 秒完成确认**：含断线暂停确认、回放过渡态追踪、子 Agent / 侧聊等待上溯、`snoozedCompletion`、`latestRunStopRequested`、`pendingBackgroundTasks`、`latestRunBackgroundWake` 与确认期内 settle 仍发完成提醒；
- **重启补发策略**：启动全量快照建基线，仍在等待审批/输入且未推过的补发，完成/失败按 `latestRunCompletedAt` 仅补发启动前 30 分钟内未推过的（刚完成的仍经剩余 5 秒确认窗口），其余仅记基线；
- **80300007 / 80100000 保护**：遇到 `80300007` 仅在 `state.json` 标记该 Token 为可疑并停发，**不会自动删除配置中的唯一 Token**；遇到 `80100000` 同时解析数组与按原因分组对象形式的 `illegalTokens`，且日志与输出永不回显厂商原始报错正文中的设备 Token；
- **HarmonyOS Push Kit v3 `category` 实测约束**：`payload.notification.category` 为必填字段（留空/省略会被华为服务端以 `80100003` 拒绝），默认 `WORK`；在 AGC 申请通过「HarmonyOS 5+ 消息自分类权益（`WORK`）」前，华为服务端会返回 `80000000` 并自动降级为 `MARKETING` 静默展示于「更多通知」，获批后把 `push.testMessage` 设为 `false` 即可直接升级为正式横幅、响铃与振动提醒。

---

## 6. macOS 常驻后台运行（`launchd` 示例）

推荐通过用户级 `LaunchAgent` 常驻运行（登录后自启、异常自动拉起）：

```xml
<!-- 保存至 ~/Library/LaunchAgents/cn.dasungta.lessagent.push-bridge.plist -->
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>cn.dasungta.lessagent.push-bridge</string>
  <key>ProgramArguments</key>
  <array>
    <string>/path/to/node</string>
    <string>/path/to/lessagent/tools/harmony-push-bridge/cli.mjs</string>
    <string>run</string>
    <string>--config</string>
    <string>/path/to/lessagent/tools/harmony-push-bridge/config.json</string>
  </array>
  <key>WorkingDirectory</key><string>/path/to/lessagent/tools/harmony-push-bridge</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>/Users/&lt;USER&gt;/Library/Logs/lessagent-push-bridge.log</string>
  <key>StandardErrorPath</key><string>/Users/&lt;USER&gt;/Library/Logs/lessagent-push-bridge.err.log</string>
</dict>
</plist>
```

常用运维命令：

```bash
# 首次加载启动
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/cn.dasungta.lessagent.push-bridge.plist

# 修改 config.json 或升级代码后平滑重启
launchctl kickstart -k "gui/$(id -u)/cn.dasungta.lessagent.push-bridge"

# 停止并卸载
launchctl bootout "gui/$(id -u)/cn.dasungta.lessagent.push-bridge"
```
