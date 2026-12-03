#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_ACTION,
  EXPIRY_WARN_DAYS,
  checkFilePermissions,
  loadConfig,
  loadRawConfigOrDefault,
  loadServiceAccount,
  maskSecret,
  parsePairingInput,
  saveRawConfig
} from './config.mjs';
import {
  formatNotificationPayload,
  normalizeContentMode
} from './notification-format.mjs';
import { BridgeStateStore, acquireSingleInstanceLock } from './state.mjs';
import { HuaweiJwtSigner, HuaweiPushSender } from './push-kit.mjs';
import { BridgeHttpError, T3EnvironmentWatcher, classifyHttpFailure, fetchWsTicket } from './t3-ws-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG_PATH = path.join(__dirname, 'config.json');
const SHUTDOWN_DRAIN_TIMEOUT_MS = 5000;

export function parseCliArgs(argv) {
  const args = argv.slice();
  const command = args.shift() || 'help';
  const flags = {};
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq >= 0) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = 'true';
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { command, flags, positionals };
}

function printUsage() {
  console.log(`harmony-push-bridge — 简码（LessAgent）零依赖多环境华为 Push Kit v3 桥接器

要求: Node.js 22.18.0+（或 Node 22.6+ 传入 --experimental-strip-types）

用法:
  node tools/harmony-push-bridge/cli.mjs <subcommand> [options]

子命令:
  pair       使用配对码/配对链接换取只读 (orchestration:read) Bearer Token 并写入配置 (0600)
             --url <baseUrl|pairingLink> [--code <code>] [--label <name>] [--config <path>]

  doctor     校验配置、服务账号 PS256 JWT 签发、各环境连通性/WAF 403/凭据到期与可疑 Token
             [--config <path>]

  test-push  直发一条华为 Push Kit v3 测试推送（不写入 daemon 的 state.json）
             [--config <path>] [--service-account <path>] [--project-id <id>] [--token <pushToken>]
             [--action-type 0|1] [--category WORK|MARKETING|IM] [--test-message true|false]
             [--mode minimal|structured|rich] [--badge <0..99>]
             [--env <environmentId>] [--label <envName>] [--project <name>] [--thread <threadId>]
             [--thread-title <title>] [--branch <branch>] [--model <model>]
             [--kind approval|input|completed|failed] [--subkind command|file-change|...]
             [--summary <text>]

  run        启动多环境常驻监控守护进程（单实例锁 + 原子状态落盘 + 5 秒完成确认）
             [--config <path>]
`);
}

export async function runPairCommand(flags, fetchImpl = globalThis.fetch) {
  const configPath = flags.config || DEFAULT_CONFIG_PATH;
  const rawUrl = flags.url || '';
  const explicitCode = flags.code || '';
  const { baseUrl, code } = parsePairingInput(rawUrl, explicitCode);

  const descRes = await fetchImpl(`${baseUrl}/.well-known/t3/environment`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' }
  });
  const descCt = descRes.headers?.get?.('content-type') || '';
  const descBody = await descRes.text();
  if (descRes.status < 200 || descRes.status >= 300) {
    const failure = classifyHttpFailure(descRes.status, descCt, descBody);
    throw new BridgeHttpError(failure);
  }
  const descriptor = JSON.parse(descBody);
  if (descriptor.orchestrationProtocolVersion !== 2) {
    throw new Error(`服务端协议版本不兼容：期望 2，实际 ${String(descriptor.orchestrationProtocolVersion)}`);
  }
  const environmentId = String(descriptor.environmentId || '').trim();
  if (!environmentId) throw new Error('服务端 descriptor 缺少 environmentId');
  const label = String(flags.label || descriptor.label || environmentId).trim();

  const form = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
    subject_token: code,
    subject_token_type: 'urn:t3:params:oauth:token-type:environment-bootstrap',
    requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    scope: 'orchestration:read',
    client_label: 'LessAgentPushBridge',
    client_device_type: 'bot',
    client_os: process.platform
  });

  const tokenRes = await fetchImpl(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json'
    },
    body: form.toString()
  });
  const tokenCt = tokenRes.headers?.get?.('content-type') || '';
  const tokenBody = await tokenRes.text();
  if (tokenRes.status < 200 || tokenRes.status >= 300) {
    const failure = classifyHttpFailure(tokenRes.status, tokenCt, tokenBody);
    throw new BridgeHttpError(failure);
  }
  const auth = JSON.parse(tokenBody);
  if (typeof auth.access_token !== 'string' || !auth.access_token.trim()) {
    throw new Error('/oauth/token 响应缺少 access_token');
  }
  const scopes = String(auth.scope || '').split(/\s+/).filter(Boolean);
  if (!scopes.includes('orchestration:read')) {
    throw new Error(`返回 scope 不包含 orchestration:read（实际：${auth.scope || '空'}）`);
  }
  // P2 #19: Reject unexpectedly over-privileged write/operate scopes for the read-only push bridge.
  const privileged = scopes.filter((s) => /:operate$|:write$|:manage$|:maintain$|^admin$/.test(s));
  if (privileged.length > 0) {
    throw new Error(`服务端返回了超出只读范围的高权限 scope（${privileged.join(', ')}），已拒绝落盘`);
  }
  const expiresIn = typeof auth.expires_in === 'number' && Number.isFinite(auth.expires_in) && auth.expires_in > 0
    ? auth.expires_in
    : 30 * 24 * 3600;
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  const rawConfig = loadRawConfigOrDefault(configPath);
  if (!Array.isArray(rawConfig.environments)) rawConfig.environments = [];
  const nextEntry = {
    label,
    environmentId,
    baseUrl,
    token: auth.access_token.trim(),
    expiresAt,
    enabled: true
  };
  const existingIdx = rawConfig.environments.findIndex((e) => e && e.environmentId === environmentId);
  if (existingIdx >= 0) rawConfig.environments[existingIdx] = nextEntry;
  else rawConfig.environments.push(nextEntry);

  saveRawConfig(configPath, rawConfig);
  return {
    configPath: path.resolve(configPath),
    environmentId,
    label,
    baseUrl,
    scope: scopes.join(' '),
    expiresAt,
    tokenMasked: maskSecret(nextEntry.token)
  };
}

export async function runDoctorCommand(flags, fetchImpl = globalThis.fetch, now = () => Date.now()) {
  const configPath = flags.config || DEFAULT_CONFIG_PATH;
  const report = { ok: true, warnings: [], errors: [], checks: [] };
  const addOk = (name, detail) => report.checks.push({ level: 'ok', name, detail });
  const addWarn = (name, detail) => { report.warnings.push(`${name}: ${detail}`); report.checks.push({ level: 'warn', name, detail }); };
  const addErr = (name, detail) => { report.ok = false; report.errors.push(`${name}: ${detail}`); report.checks.push({ level: 'error', name, detail }); };

  let config;
  try {
    const perms = checkFilePermissions(configPath);
    if (!perms.exists) {
      addErr('config', `配置文件不存在：${path.resolve(configPath)}`);
      return report;
    }
    if (perms.tooOpen) {
      addWarn('config-perms', `配置文件权限为 ${perms.modeOctal}，建议执行 chmod 600`);
    }
    config = loadConfig(configPath);
    addOk('config', `已加载 ${config.configPath}（${config.environments.length} 个环境，${config.tokens.length} 个设备令牌）`);
  } catch (err) {
    addErr('config', err instanceof Error ? err.message : '配置解析失败');
    return report;
  }

  let sa = null;
  try {
    const saPerms = checkFilePermissions(config.serviceAccountPath);
    if (!saPerms.exists) {
      addErr('service-account', `Service Account 文件不存在：${config.serviceAccountPath}`);
    } else {
      if (saPerms.tooOpen) {
        addWarn('service-account-perms', `Service Account 文件权限为 ${saPerms.modeOctal}，请执行 chmod 600`);
      }
      sa = loadServiceAccount(config.serviceAccountPath);
      const effectiveProjectId = config.projectId || sa.projectId;
      if (config.projectId && config.projectId !== sa.projectId) {
        addErr('project-id', `config.projectId (${config.projectId}) 与 Service Account project_id (${sa.projectId}) 不一致`);
      } else {
        addOk('service-account', `project_id=${effectiveProjectId}, key_id=${sa.keyId}, sub_account=${sa.subAccount}`);
      }
      const signer = new HuaweiJwtSigner(sa, now);
      const jwt = signer.getToken(true);
      const segments = jwt.split('.');
      if (segments.length === 3) {
        addOk('jwt-ps256', `PS256 JWT 本地签发验证通过（kid=${sa.keyId}）`);
      } else {
        addErr('jwt-ps256', 'PS256 JWT 格式异常');
      }
    }
  } catch (err) {
    addErr('service-account', err instanceof Error ? err.message : 'Service Account 加载或 JWT 签发失败');
  }

  const stateStore = new BridgeStateStore(config.statePath);
  if (config.tokens.length === 0) {
    addWarn('tokens', '尚未配置任何鸿蒙设备 Push Token（请从简码「设置 → 任务通知」复制）');
  }
  const suspectList = stateStore.getSuspectTokens();
  for (const item of suspectList) {
    // P1 #6: Only print masked token, numeric code, and safe reason category (never raw vendor body).
    addErr('suspect-token', `Token ${maskSecret(item.token)} 已被标记可疑（code=${item.code}, category=${item.reason}, markedAt=${item.markedAt}），已暂停向其发送；请核对 projectId/签名或从手机重新复制 Token`);
  }
  if (config.tokens.length > 0 && suspectList.length === 0) {
    addOk('tokens', `已配置 ${config.tokens.length} 个有效 Push Token（无 80300007 异常）`);
  }

  const nowMs = now();
  const warnWindowMs = EXPIRY_WARN_DAYS * 24 * 60 * 60 * 1000;
  for (const env of config.environments) {
    if (!env.enabled) {
      addOk(`env:${env.label}`, '已禁用（跳过检查）');
      continue;
    }
    const envStatus = stateStore.getEnvironmentStatus(env.environmentId);
    if (envStatus && envStatus.authStatus === 'reauth_required') {
      addErr(`env:${env.label}:state`, `上次运行因 401 停止重连：${envStatus.lastError || '需重新配对'}`);
    }
    if (!env.expiresAt) {
      addWarn(`env:${env.label}:expiry`, '缺少 expiresAt 字段，无法预警 30 天 Bearer 凭据到期');
    } else {
      const expMs = Date.parse(env.expiresAt);
      if (!Number.isFinite(expMs)) {
        addWarn(`env:${env.label}:expiry`, `expiresAt 格式无效：${env.expiresAt}`);
      } else if (expMs <= nowMs) {
        addErr(`env:${env.label}:expiry`, `Bearer 凭据已于 ${env.expiresAt} 过期，请重新运行 pair`);
      } else if (expMs - nowMs <= warnWindowMs) {
        const remainDays = Math.max(0, Math.ceil((expMs - nowMs) / (24 * 60 * 60 * 1000)));
        addWarn(`env:${env.label}:expiry`, `Bearer 凭据将于 ${remainDays} 天内到期（${env.expiresAt}），请提前重新配对`);
      } else {
        addOk(`env:${env.label}:expiry`, `凭据有效至 ${env.expiresAt}`);
      }
    }

    try {
      const res = await fetchImpl(`${env.baseUrl}/.well-known/t3/environment`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      const ct = res.headers?.get?.('content-type') || '';
      const text = await res.text();
      if (res.status < 200 || res.status >= 300) {
        const failure = classifyHttpFailure(res.status, ct, text);
        addErr(`env:${env.label}:well-known`, failure.message);
        continue;
      }
      const desc = JSON.parse(text);
      if (desc.orchestrationProtocolVersion !== 2) {
        addErr(`env:${env.label}:protocol`, `协议版本不匹配（实际 ${String(desc.orchestrationProtocolVersion)}，需要 2）`);
        continue;
      }
      if (desc.environmentId !== env.environmentId) {
        addErr(`env:${env.label}:identity`, `environmentId 不一致（配置 ${env.environmentId}，远端 ${String(desc.environmentId)}）`);
        continue;
      }
    } catch (err) {
      addErr(`env:${env.label}:well-known`, `连通性失败：${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    try {
      await fetchWsTicket(env.baseUrl, env.token, fetchImpl);
      addOk(`env:${env.label}`, `连通正常，orchestrationProtocol=2，WS 票据签发成功`);
    } catch (err) {
      addErr(`env:${env.label}:auth`, err instanceof Error ? err.message : String(err));
    }
  }

  return report;
}

export async function runTestPushCommand(flags, fetchImpl = globalThis.fetch) {
  let config = null;
  const configPath = flags.config || DEFAULT_CONFIG_PATH;
  try {
    if (flags.config || checkFilePermissions(configPath).exists) {
      config = loadConfig(configPath);
    }
  } catch (err) {
    if (flags.config) throw err;
  }

  const saPath = flags['service-account'] || config?.serviceAccountPath || '~/.ohos/release/com.dasungta.lessagent/push-service-account.json';
  const sa = loadServiceAccount(saPath);
  const projectId = flags['project-id'] || config?.projectId || sa.projectId;
  const tokens = flags.token
    ? String(flags.token).split(',').map((t) => t.trim()).filter(Boolean)
    : (config?.tokens || []);
  if (tokens.length === 0) {
    throw new Error('缺少目标 Push Token：请传入 --token <pushToken> 或先配置 config.json');
  }

  const actionType = flags['action-type'] !== undefined
    ? (Number(flags['action-type']) === 0 ? 0 : 1)
    : (config?.push.actionType ?? 1);
  const rawCategory = flags.category !== undefined ? String(flags.category).trim() : (config?.push.category ?? 'WORK');
  const category = rawCategory.toLowerCase() === 'none' ? '' : rawCategory;
  const testMessage = flags['test-message'] !== undefined
    ? flags['test-message'] === 'true' || flags['test-message'] === '1'
    : (config?.push.testMessage ?? true);
  const kind = ['approval', 'input', 'completed', 'failed'].includes(flags.kind) ? flags.kind : 'completed';
  const contentMode = flags.mode !== undefined
    ? normalizeContentMode(flags.mode)
    : (config?.push.contentMode ?? 'structured');
  const rawBadge = flags.badge !== undefined ? Number(flags.badge) : (config?.push.badgeAddNum ?? 0);
  const badgeAddNum = Number.isInteger(rawBadge) && rawBadge >= 1 && rawBadge <= 99 ? rawBadge : 0;
  const environmentId = String(flags.env || config?.environments?.[0]?.environmentId || 'test-env').trim();
  const matchedEnv = (config?.environments || []).find((e) => e.environmentId === environmentId);
  const envLabel = String(flags.label || matchedEnv?.label || '测试环境').trim();
  const threadId = String(flags.thread || 'test-thread').trim();
  const eventId = String(flags['event-id'] || `test-${Date.now()}`).trim();
  const formatted = formatNotificationPayload({
    mode: contentMode,
    kind,
    environmentLabel: envLabel,
    projectTitle: flags.project || 't3code-harmony',
    threadTitle: flags['thread-title'] || '测试推送验证',
    branch: flags.branch || '',
    modelTitle: flags.model || '',
    pendingRequestKind: flags.subkind || '',
    hasActionableProposedPlan: flags.plan === 'true',
    richSummary: flags.summary || ''
  });

  // P1 #14: test-push never mutates the daemon's runtime state.json (single-writer invariant).
  const sender = new HuaweiPushSender({
    projectId,
    serviceAccount: sa,
    pushBaseUrl: config?.push.pushBaseUrl,
    fetchImpl,
    stateStore: null
  });

  const title = flags.title || formatted.title;
  const body = flags.body || formatted.body;
  const result = await sender.send({
    tokens,
    environmentId,
    threadId,
    kind,
    eventId,
    title,
    body,
    style: formatted.style,
    inboxContent: formatted.inboxContent,
    badgeAddNum,
    actionType,
    action: config?.push.action || DEFAULT_ACTION,
    category,
    testMessage,
    ttlSeconds: kind === 'approval' || kind === 'input' ? 600 : 3600,
    ignoreSuspect: true
  });

  // P1 #6: Structured safe output only — never print raw vendor `msg` (which may contain device tokens).
  return {
    endpoint: sender.endpoint(),
    projectId,
    actionType,
    category: category || '(none)',
    contentMode,
    style: formatted.style || 0,
    badgeAddNum,
    title,
    body,
    inboxContent: formatted.inboxContent || [],
    testMessage,
    environmentId,
    threadId,
    kind,
    eventId,
    notifyId: result.notifyId,
    httpStatus: result.httpStatus,
    code: result.code,
    reasonCategory: result.reasonCategory,
    requestId: result.requestId,
    ok: result.ok,
    partial: result.partial,
    unconfirmed: result.unconfirmed === true,
    succeededCount: result.succeededTokens.length,
    suspectCount: result.suspectTokens.length
  };
}

export function createDeliveryDispatcher(options) {
  const { config, stateStore, sender, log, getWatcher, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  const chainsByEnv = new Map();
  const inFlightKeys = new Set();
  let shuttingDown = false;

  const enqueue = (alert) => {
    if (shuttingDown) return;
    if (stateStore.hasSent(alert.dedupeKey) || inFlightKeys.has(alert.dedupeKey)) return;
    inFlightKeys.add(alert.dedupeKey);

    // P1 #15: Per-environment delivery queue so a slow retry on Env A never blocks Env B.
    const envId = alert.environmentId;
    const prev = chainsByEnv.get(envId) || Promise.resolve();
    const task = prev.then(async () => {
      try {
        if (stateStore.hasSent(alert.dedupeKey)) return;
        const ttlSeconds = config.push.ttlSeconds[alert.kind] || 3600;
        const maxAttempts = 3;
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          const watcher = getWatcher ? getWatcher(envId) : null;
          if (watcher && !watcher.isAlertStillRelevant(alert)) {
            log('info', `Push 已取消（状态已解除）[${alert.environmentLabel}] ${alert.kind} thread=${alert.threadId}`);
            return;
          }
          try {
            let title = alert.title;
            let body = alert.body;
            let style = alert.style;
            let inboxContent = alert.inboxContent;
            if (
              attempt === 0 &&
              config.push.contentMode === 'rich' &&
              watcher &&
              typeof watcher.fetchRichSummary === 'function' &&
              (alert.kind === 'approval' || alert.kind === 'input' || !alert.richSummary)
            ) {
              try {
                const detailSummary = await watcher.fetchRichSummary(alert);
                if (detailSummary) {
                  const reFormatted = formatNotificationPayload({
                    ...(alert.formatContext || {
                      kind: alert.kind,
                      environmentLabel: alert.environmentLabel
                    }),
                    mode: 'rich',
                    richSummary: detailSummary
                  });
                  title = reFormatted.title;
                  body = reFormatted.body;
                  style = reFormatted.style;
                  inboxContent = reFormatted.inboxContent;
                }
              } catch (_) {}
            }
            const result = await sender.send({
              tokens: config.tokens,
              environmentId: alert.environmentId,
              threadId: alert.threadId,
              kind: alert.kind,
              eventId: alert.eventId,
              notifyId: alert.notifyId,
              title,
              body,
              style,
              inboxContent,
              badgeAddNum: config.push.badgeAddNum || 0,
              actionType: config.push.actionType,
              action: config.push.action,
              category: config.push.category,
              testMessage: config.push.testMessage,
              ttlSeconds
            });
            if (result.ok && !result.unconfirmed) {
              stateStore.markSent(alert.dedupeKey);
              stateStore.save();
              log('info', `Push 已投递 [${alert.environmentLabel}] ${alert.kind} thread=${alert.threadId} notifyId=${alert.notifyId} code=${result.code} ok=${result.succeededTokens.length} suspect=${result.suspectTokens.length} req=${result.requestId}`);
              return;
            }
            if (!result.retryable || attempt === maxAttempts - 1 || shuttingDown) {
              // P1 #6: Log only code/category/counts/requestId, never raw vendor msg!
              log('error', `Push 投递失败 [${alert.environmentLabel}] ${alert.kind} code=${result.code} category=${result.reasonCategory} suspect=${result.suspectTokens.length} req=${result.requestId}`);
              return;
            }
            await sleep(2000 * (2 ** attempt));
          } catch (err) {
            const name = err instanceof Error ? err.name : 'Error';
            if (attempt === maxAttempts - 1 || shuttingDown) {
              log('error', `Push 投递异常 [${alert.environmentLabel}] ${alert.kind} (${name})`);
              return;
            }
            await sleep(2000 * (2 ** attempt));
          }
        }
      } finally {
        inFlightKeys.delete(alert.dedupeKey);
      }
    }).catch(() => {
      inFlightKeys.delete(alert.dedupeKey);
    });
    chainsByEnv.set(envId, task);
  };

  const drain = async (timeoutMs = SHUTDOWN_DRAIN_TIMEOUT_MS) => {
    shuttingDown = true;
    const pending = [...chainsByEnv.values()];
    if (pending.length === 0) return;
    let timer;
    await Promise.race([
      Promise.allSettled(pending),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      })
    ]);
    if (timer) clearTimeout(timer);
  };

  return { enqueue, drain };
}

export async function runDaemonCommand(flags) {
  const configPath = flags.config || DEFAULT_CONFIG_PATH;
  const config = loadConfig(configPath);
  const sa = loadServiceAccount(config.serviceAccountPath);
  const projectId = config.projectId || sa.projectId;
  const lock = acquireSingleInstanceLock(config.lockPath);
  const stateStore = new BridgeStateStore(config.statePath);
  const sender = new HuaweiPushSender({
    projectId,
    serviceAccount: sa,
    pushBaseUrl: config.push.pushBaseUrl,
    stateStore
  });

  const log = (level, msg) => {
    const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${msg}`;
    if (level === 'error') console.error(line);
    else console.log(line);
  };

  // P2 #19: Warn loudly at daemon startup if config or Service Account permissions are looser than 0600.
  const cfgPerms = checkFilePermissions(config.configPath);
  if (cfgPerms.tooOpen) log('warn', `安全提醒：配置文件权限为 ${cfgPerms.modeOctal}，建议执行 chmod 600 ${config.configPath}`);
  const saPerms = checkFilePermissions(config.serviceAccountPath);
  if (saPerms.tooOpen) log('warn', `安全提醒：Service Account 私钥权限为 ${saPerms.modeOctal}，请执行 chmod 600 ${config.serviceAccountPath}`);

  const watchersByEnv = new Map();
  const dispatcher = createDeliveryDispatcher({
    config,
    stateStore,
    sender,
    log,
    getWatcher: (envId) => watchersByEnv.get(envId) || null
  });

  const startedAtMs = Date.now();
  const watchers = [];
  const enabledEnvs = config.environments.filter((e) => e.enabled);
  if (enabledEnvs.length === 0) {
    log('warn', '配置中没有启用的环境，请先运行 pair 子命令');
  }

  for (const env of enabledEnvs) {
    const watcher = new T3EnvironmentWatcher({
      env,
      stateStore,
      events: config.events,
      contentMode: config.push.contentMode,
      startedAtMs,
      logger: log,
      onAlert: dispatcher.enqueue
    });
    watchers.push(watcher);
    watchersByEnv.set(env.environmentId, watcher);
    watcher.start();
  }

  log('info', `harmony-push-bridge 已启动（PID=${process.pid}，监控 ${watchers.length} 个环境，锁文件=${lock.lockPath}）`);

  let exiting = false;
  const shutdown = (signal) => {
    if (exiting) return;
    exiting = true;
    log('info', `收到 ${signal}，正在停止监听并排空在途投递…`);
    for (const watcher of watchers) watcher.stop();
    void dispatcher.drain(SHUTDOWN_DRAIN_TIMEOUT_MS).finally(() => {
      try { stateStore.save(); } catch (_) {}
      lock.release();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

async function main() {
  const { command, flags } = parseCliArgs(process.argv.slice(2));
  if (command === 'help' || command === '--help' || command === '-h') {
    printUsage();
    return;
  }
  if (command === 'pair') {
    const result = await runPairCommand(flags);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === 'doctor') {
    const report = await runDoctorCommand(flags);
    for (const item of report.checks) {
      const prefix = item.level === 'ok' ? 'OK   ' : item.level === 'warn' ? 'WARN ' : 'ERROR';
      console.log(`[${prefix}] ${item.name}: ${item.detail}`);
    }
    if (!report.ok) process.exitCode = 1;
    return;
  }
  if (command === 'test-push') {
    const result = await runTestPushCommand(flags);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (command === 'run') {
    await runDaemonCommand(flags);
    return;
  }
  console.error(`未知子命令：${command}`);
  printUsage();
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
