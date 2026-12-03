import { BridgeShellState } from './shell-state.mjs';
import { EnvironmentAwarenessEngine } from './awareness-engine.mjs';
import {
  DEFAULT_CONTENT_MODE,
  extractRichSummaryFromThreadSnapshot,
  normalizeContentMode
} from './notification-format.mjs';

export const DEFAULT_PING_INTERVAL_MS = 20_000;
export const DEFAULT_PONG_TIMEOUT_MS = 10_000;
export const DEFAULT_HANDSHAKE_TIMEOUT_MS = 15_000;
export const DEFAULT_SUBSCRIBE_READY_TIMEOUT_MS = 15_000;
export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_MAX_MS = 60_000;

export class BridgeHttpError extends Error {
  constructor(info) {
    super(info.message);
    this.name = 'BridgeHttpError';
    this.httpStatus = info.httpStatus;
    this.kind = info.kind;
    this.stopRetrying = info.stopRetrying === true;
  }
}

export function looksLikeHtmlWafResponse(status, contentType, bodyText) {
  if (status !== 403) return false;
  const ct = String(contentType || '').toLowerCase();
  const body = String(bodyText || '').slice(0, 4096);
  if (ct.includes('text/html')) return true;
  return /<!doctype\s+html|<html[\s>]|cloudflare|cf-ray|cloudflareaccess|attention required/i.test(body);
}

export function classifyHttpFailure(status, contentType, bodyText) {
  if (status === 401) {
    return {
      httpStatus: status,
      kind: 'auth_invalid',
      stopRetrying: true,
      message: 'HTTP 401 凭据失效或已过期，需重新配对（请运行 pair 子命令）'
    };
  }
  if (status === 426) {
    return {
      httpStatus: status,
      kind: 'protocol_mismatch',
      stopRetrying: true,
      message: 'HTTP 426 协议版本不匹配（服务端不接受 orchestrationProtocol=2）'
    };
  }
  if (looksLikeHtmlWafResponse(status, contentType, bodyText)) {
    return {
      httpStatus: status,
      kind: 'waf_blocked',
      stopRetrying: false,
      message: 'HTTP 403 返回 HTML（疑似 Cloudflare WAF / Zero Trust Access 拦截）'
    };
  }
  return {
    httpStatus: status,
    kind: 'http_error',
    stopRetrying: false,
    message: `HTTP ${status} 请求失败`
  };
}

export function computeBackoffDelayMs(attempt, random = Math.random) {
  const safeAttempt = Math.max(0, Math.min(Math.floor(attempt), 10));
  const raw = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * (2 ** safeAttempt));
  const jitter = 0.8 + random() * 0.4;
  return Math.max(250, Math.min(BACKOFF_MAX_MS, Math.round(raw * jitter)));
}

export function buildWsUrl(baseUrl, wsTicket) {
  const wsBase = String(baseUrl).replace(/^http/i, 'ws').replace(/\/+$/, '');
  // Must carry orchestrationProtocol=2 and wsTicket; never set frameParts=1.
  return `${wsBase}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(wsTicket)}&clientSurface=cli&connectionMethod=direct`;
}

export async function fetchWsTicket(baseUrl, bearerToken, fetchImpl = globalThis.fetch, timeoutMs = 15_000) {
  if (!bearerToken) {
    throw new BridgeHttpError({
      httpStatus: 401,
      kind: 'auth_invalid',
      stopRetrying: true,
      message: '缺少 Bearer Token，需先运行 pair 子命令配对'
    });
  }
  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const requestTicket = async (endpointPath) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('WS ticket request timed out')), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    try {
      const res = await fetchImpl(`${cleanBase}${endpointPath}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${bearerToken}`,
          'Accept': 'application/json'
        },
        signal: controller.signal
      });
      const contentType = res.headers && typeof res.headers.get === 'function'
        ? (res.headers.get('content-type') || '')
        : '';
      const text = await res.text();
      return { status: res.status, contentType, text };
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await requestTicket('/api/auth/websocket-ticket/rpc');
  if (res.status === 404) {
    res = await requestTicket('/api/auth/websocket-ticket');
  }
  if (res.status < 200 || res.status >= 300) {
    throw new BridgeHttpError(classifyHttpFailure(res.status, res.contentType, res.text));
  }
  let parsed;
  try {
    parsed = JSON.parse(res.text);
  } catch (_) {
    throw new BridgeHttpError({
      httpStatus: res.status,
      kind: 'invalid_json',
      stopRetrying: false,
      message: 'websocket-ticket 返回非 JSON 响应'
    });
  }
  if (!parsed || typeof parsed.ticket !== 'string' || !parsed.ticket.trim()) {
    throw new BridgeHttpError({
      httpStatus: res.status,
      kind: 'invalid_ticket',
      stopRetrying: false,
      message: 'websocket-ticket 响应缺少 ticket 字段'
    });
  }
  return parsed.ticket.trim();
}

// P0 #3: When native WebSocket hides HTTP status on pre-open handshake error, probe /ws?orchestrationProtocol=2 via HTTP.
export async function diagnoseWsHandshakeFailure(baseUrl, bearerToken, fetchImpl = globalThis.fetch, timeoutMs = 8_000) {
  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('diagnostic timeout')), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    const res = await fetchImpl(`${cleanBase}/ws?orchestrationProtocol=2`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${bearerToken}`,
        'Accept': 'application/json'
      },
      signal: controller.signal
    });
    const contentType = res.headers && typeof res.headers.get === 'function'
      ? (res.headers.get('content-type') || '')
      : '';
    const text = await res.text();
    if (res.status === 426 || res.status === 401 || looksLikeHtmlWafResponse(res.status, contentType, text)) {
      return classifyHttpFailure(res.status, contentType, text);
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class T3EnvironmentWatcher {
  constructor(options) {
    this.env = options.env;
    this.stateStore = options.stateStore;
    this.events = options.events || { approval: true, input: true, completed: true, failed: true };
    this.contentMode = normalizeContentMode(options.contentMode || DEFAULT_CONTENT_MODE);
    this.onAlert = options.onAlert || (() => {});
    this.onStatus = options.onStatus || (() => {});
    this.logger = options.logger || (() => {});
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.WebSocketImpl = options.WebSocketImpl || globalThis.WebSocket;
    this.now = options.now || (() => Date.now());
    this.random = options.random || Math.random;
    this.pingIntervalMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.pongTimeoutMs = options.pongTimeoutMs ?? DEFAULT_PONG_TIMEOUT_MS;
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
    this.subscribeReadyTimeoutMs = options.subscribeReadyTimeoutMs ?? DEFAULT_SUBSCRIBE_READY_TIMEOUT_MS;
    this.confirmDelayMs = options.confirmDelayMs;
    this.startedAtMs = options.startedAtMs ?? this.now();

    this.shell = new BridgeShellState();
    this.engine = new EnvironmentAwarenessEngine({
      environmentId: this.env.environmentId,
      environmentLabel: this.env.label,
      shell: this.shell,
      stateStore: this.stateStore,
      events: this.events,
      contentMode: this.contentMode,
      startedAtMs: this.startedAtMs,
      now: this.now,
      confirmDelayMs: this.confirmDelayMs,
      onAlert: (alert) => this.onAlert(alert)
    });

    this.stopped = false;
    this.fatalStopReason = '';
    this.ws = null;
    this.attempt = 0;
    this.reconnectTimer = null;
    this.handshakeTimer = null;
    this.subscribeReadyTimer = null;
    this.pingTimer = null;
    this.pongTimer = null;
    this.awaitingPong = false;
    this.configRequestId = '';
    this.shellRequestId = '';
    this.nextRequestSeq = 0;
    this.connectionEpoch = 0;
    this.pendingDetailQueries = new Map();
  }

  start() {
    this.stopped = false;
    this.fatalStopReason = '';
    void this.connectOnce();
  }

  stop() {
    this.stopped = true;
    this.connectionEpoch += 1;
    this.clearTimers();
    this.clearPendingDetailQueries();
    this.engine.dispose();
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try { socket.close(1000, 'shutdown'); } catch (_) {}
    }
  }

  clearPendingDetailQueries() {
    for (const entry of this.pendingDetailQueries.values()) {
      clearTimeout(entry.timer);
      entry.resolve(null);
    }
    this.pendingDetailQueries.clear();
  }

  fetchThreadDetailSnapshot(threadId, timeoutMs = 1500) {
    const tid = typeof threadId === 'string' ? threadId.trim() : '';
    const socket = this.ws;
    if (!tid || !socket || socket.readyState !== 1 || !this.shell.liveSynced || this.stopped) {
      return Promise.resolve(null);
    }
    const reqId = String(++this.nextRequestSeq);
    return new Promise((resolve) => {
      const finish = (value) => {
        const entry = this.pendingDetailQueries.get(reqId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pendingDetailQueries.delete(reqId);
        resolve(value);
      };
      const timer = setTimeout(() => {
        if (this.ws === socket && socket.readyState === 1) {
          try { this.privateSendJson(socket, { _tag: 'Interrupt', requestId: reqId }); } catch (_) {}
        }
        finish(null);
      }, Math.max(200, timeoutMs));
      if (typeof timer.unref === 'function') timer.unref();
      this.pendingDetailQueries.set(reqId, { resolve: finish, timer, socket });
      try {
        this.privateSendJson(socket, {
          _tag: 'Request',
          id: reqId,
          tag: 'orchestration.subscribeThread',
          payload: { threadId: tid, initialTurnItemLimit: 20 },
          headers: []
        });
      } catch (_) {
        finish(null);
      }
    });
  }

  async fetchRichSummary(alert, timeoutMs = 1500) {
    if (!alert || !alert.threadId) return '';
    const snapshot = await this.fetchThreadDetailSnapshot(alert.threadId, timeoutMs);
    if (!snapshot) return '';
    return extractRichSummaryFromThreadSnapshot(snapshot, alert.kind, alert.eventId || '');
  }

  isAlertStillRelevant(alert) {
    return this.engine.isAlertStillRelevant(alert);
  }

  clearTimers() {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.handshakeTimer) { clearTimeout(this.handshakeTimer); this.handshakeTimer = null; }
    if (this.subscribeReadyTimer) { clearTimeout(this.subscribeReadyTimer); this.subscribeReadyTimer = null; }
    this.clearHeartbeat();
  }

  clearHeartbeat() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.pongTimer) { clearTimeout(this.pongTimer); this.pongTimer = null; }
    this.awaitingPong = false;
  }

  privateLog(level, message) {
    this.logger(level, `[${this.env.label}] ${message}`);
  }

  privateUpdateStatus(status, detail = '') {
    this.stateStore.setEnvironmentStatus(this.env.environmentId, {
      label: this.env.label,
      authStatus: status,
      lastError: detail,
      updatedAt: new Date(this.now()).toISOString()
    });
    this.onStatus({ environmentId: this.env.environmentId, status, detail });
  }

  privateSendJson(socket, obj) {
    if (!socket || socket !== this.ws) return;
    if (socket.readyState !== 1) return;
    socket.send(JSON.stringify(obj));
  }

  privateStartHeartbeat(socket, epoch) {
    this.clearHeartbeat();
    this.pingTimer = setInterval(() => {
      if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
      if (socket.readyState !== 1) return;
      if (this.awaitingPong) {
        this.privateLog('warn', '上一轮心跳未收到 Pong，断开重连');
        this.closeAndReconnect(socket, epoch, '心跳 Pong 超时');
        return;
      }
      this.awaitingPong = true;
      try {
        this.privateSendJson(socket, { _tag: 'Ping' });
      } catch (_) {
        this.closeAndReconnect(socket, epoch, '心跳发送失败');
        return;
      }
      if (this.pongTimer) clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => {
        if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
        if (this.awaitingPong) {
          this.privateLog('warn', `Pong 超时（>${this.pongTimeoutMs}ms），断开重连`);
          this.closeAndReconnect(socket, epoch, '心跳 Pong 超时');
        }
      }, this.pongTimeoutMs);
    }, this.pingIntervalMs);
  }

  privateArmSubscribeReadyTimer(socket, epoch) {
    if (this.subscribeReadyTimer) clearTimeout(this.subscribeReadyTimer);
    this.subscribeReadyTimer = setTimeout(() => {
      if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
      if (!this.shell.liveSynced) {
        this.closeAndReconnect(socket, epoch, `订阅初始化超时（>${this.subscribeReadyTimeoutMs}ms 未就绪）`);
      }
    }, this.subscribeReadyTimeoutMs);
  }

  privateClearSubscribeReadyTimer() {
    if (this.subscribeReadyTimer) {
      clearTimeout(this.subscribeReadyTimer);
      this.subscribeReadyTimer = null;
    }
  }

  closeAndReconnect(socket, epoch, reason, stopRetrying = false, statusTag = 'reconnecting') {
    if (epoch !== this.connectionEpoch) return;
    this.connectionEpoch += 1;
    if (this.handshakeTimer) { clearTimeout(this.handshakeTimer); this.handshakeTimer = null; }
    this.privateClearSubscribeReadyTimer();
    this.clearHeartbeat();
    this.clearPendingDetailQueries();
    if (this.ws === socket) this.ws = null;
    if (socket) {
      try { socket.close(1000, reason.slice(0, 64)); } catch (_) {}
    }
    this.shell.resetForReconnect();
    this.engine.onDisconnect();

    if (stopRetrying) {
      this.fatalStopReason = reason;
      this.privateUpdateStatus(statusTag, reason);
      try { this.stateStore.save(); } catch (_) {}
      this.privateLog('error', `停止重连：${reason}`);
      return;
    }

    if (this.stopped) return;
    const delayMs = computeBackoffDelayMs(this.attempt, this.random);
    this.attempt += 1;
    this.privateUpdateStatus(statusTag, reason);
    this.privateLog('warn', `${reason}；${Math.round(delayMs / 100) / 10}s 后重连（第 ${this.attempt} 次）`);
    // P0 #2: Keep reconnectTimer ref'd so the daemon stays alive across full outages until explicitly stopped!
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectOnce();
    }, delayMs);
  }

  async handlePreOpenFailure(socket, epoch, fallbackReason) {
    if (epoch !== this.connectionEpoch) return;
    // Claim this epoch immediately so duplicate error/close/timeout callbacks cannot double-fire.
    if (this.handshakeTimer) { clearTimeout(this.handshakeTimer); this.handshakeTimer = null; }
    if (this.ws === socket) this.ws = null;
    if (socket) {
      try { socket.close(1000, 'handshake-failed'); } catch (_) {}
    }
    const diag = await diagnoseWsHandshakeFailure(this.env.baseUrl, this.env.token, this.fetchImpl);
    if (this.stopped || epoch !== this.connectionEpoch) return;
    if (diag) {
      const tag = diag.kind === 'auth_invalid' ? 'reauth_required' : diag.kind;
      this.closeAndReconnect(null, epoch, diag.message, diag.stopRetrying, tag);
    } else {
      this.closeAndReconnect(null, epoch, fallbackReason, false, 'reconnecting');
    }
  }

  async connectOnce() {
    if (this.stopped || this.fatalStopReason) return;
    const epoch = ++this.connectionEpoch;
    let ticket;
    try {
      ticket = await fetchWsTicket(this.env.baseUrl, this.env.token, this.fetchImpl);
    } catch (err) {
      if (this.stopped || epoch !== this.connectionEpoch) return;
      if (err instanceof BridgeHttpError && err.stopRetrying) {
        const tag = err.kind === 'auth_invalid' ? 'reauth_required' : err.kind;
        this.closeAndReconnect(null, epoch, err.message, true, tag);
        return;
      }
      const message = err instanceof Error ? err.message : '获取 WS 票据失败';
      this.closeAndReconnect(null, epoch, message, false, err instanceof BridgeHttpError ? err.kind : 'reconnecting');
      return;
    }

    if (this.stopped || epoch !== this.connectionEpoch) return;
    const wsUrl = buildWsUrl(this.env.baseUrl, ticket);
    let socket;
    try {
      socket = new this.WebSocketImpl(wsUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '创建 WebSocket 失败';
      this.closeAndReconnect(null, epoch, msg);
      return;
    }
    this.ws = socket;
    let opened = false;
    let preOpenHandled = false;

    // P0 #3: Arm handshake deadline so stuck CONNECTING sockets never freeze an environment forever.
    this.handshakeTimer = setTimeout(() => {
      if (this.stopped || epoch !== this.connectionEpoch || opened || preOpenHandled) return;
      preOpenHandled = true;
      void this.handlePreOpenFailure(socket, epoch, `WS 握手超时（>${this.handshakeTimeoutMs}ms）`);
    }, this.handshakeTimeoutMs);

    socket.addEventListener('open', () => {
      if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
      opened = true;
      if (this.handshakeTimer) { clearTimeout(this.handshakeTimer); this.handshakeTimer = null; }
      this.privateLog('info', 'WS 已连接，开始校验 server.getConfig');
      this.privateStartHeartbeat(socket, epoch);
      this.privateArmSubscribeReadyTimer(socket, epoch);
      this.configRequestId = String(++this.nextRequestSeq);
      this.privateSendJson(socket, {
        _tag: 'Request',
        id: this.configRequestId,
        tag: 'server.getConfig',
        payload: {},
        headers: []
      });
    });

    socket.addEventListener('message', (event) => {
      if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
      this.handleRawFrame(socket, epoch, event.data);
    });

    socket.addEventListener('error', (event) => {
      if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
      const errMsg = event?.message || event?.error?.message || 'WS 握手或连接错误';
      // P0 #3: Node native WebSocket emits `error` without `close` on HTTP 426/401/403 upgrades!
      if (!opened) {
        if (preOpenHandled) return;
        preOpenHandled = true;
        void this.handlePreOpenFailure(socket, epoch, `WS 握手失败：${errMsg}`);
        return;
      }
      this.privateLog('warn', `WS 连接错误：${errMsg}`);
    });

    socket.addEventListener('close', (event) => {
      if (this.stopped || epoch !== this.connectionEpoch || socket !== this.ws) return;
      const code = typeof event?.code === 'number' ? event.code : 0;
      const reason = typeof event?.reason === 'string' && event.reason ? event.reason : `close(${code})`;
      if (!opened) {
        if (preOpenHandled) return;
        preOpenHandled = true;
        void this.handlePreOpenFailure(socket, epoch, `WS 握手关闭：${reason}`);
        return;
      }
      if (code === 4401 || code === 4001) {
        this.closeAndReconnect(socket, epoch, `WS 认证拒绝（${code}），需重新配对`, true, 'reauth_required');
        return;
      }
      if (code === 4426 || /426|protocol/i.test(reason)) {
        this.closeAndReconnect(socket, epoch, `协议版本不匹配（${reason}）`, true, 'protocol_mismatch');
        return;
      }
      this.closeAndReconnect(socket, epoch, `WS 已断开：${reason}`);
    });
  }

  handleRawFrame(socket, epoch, rawData) {
    const text = typeof rawData === 'string'
      ? rawData
      : (rawData instanceof ArrayBuffer ? Buffer.from(rawData).toString('utf8') : String(rawData));

    let decoded;
    try {
      decoded = JSON.parse(text);
    } catch (_) {
      this.closeAndReconnect(socket, epoch, '收到无法解析的 JSON 帧');
      return;
    }

    const batch = Array.isArray(decoded) ? decoded : [decoded];
    for (const msg of batch) {
      if (!msg || typeof msg !== 'object') continue;
      this.handleRpcMessage(socket, epoch, msg);
      if (epoch !== this.connectionEpoch || socket !== this.ws) return;
    }
  }

  handleRpcMessage(socket, epoch, msg) {
    const tag = msg._tag;
    // P2 #17: Only explicit Pong clears awaitingPong so stale/half-open servers cannot suppress Pong timeout.
    if (tag === 'Pong') {
      this.awaitingPong = false;
      if (this.pongTimer) { clearTimeout(this.pongTimer); this.pongTimer = null; }
      return;
    }
    if (tag === 'Ping') {
      this.privateSendJson(socket, { _tag: 'Pong' });
      return;
    }
    if (tag === 'Defect' || tag === 'ClientProtocolError') {
      this.closeAndReconnect(socket, epoch, `服务端报告 RPC 协议错误（${tag}）`);
      return;
    }

    const reqId = msg.requestId !== undefined ? String(msg.requestId) : '';
    if (tag === 'Exit') {
      if (reqId === this.configRequestId) {
        this.handleConfigExit(socket, epoch, msg.exit);
        return;
      }
      if (reqId === this.shellRequestId) {
        this.closeAndReconnect(socket, epoch, 'subscribeShell 流已结束');
        return;
      }
      const detailQuery = this.pendingDetailQueries.get(reqId);
      if (detailQuery) {
        detailQuery.resolve(null);
        return;
      }
      return;
    }

    if (tag === 'Chunk') {
      const detailQuery = this.pendingDetailQueries.get(reqId);
      if (detailQuery) {
        const values = Array.isArray(msg.values) ? msg.values : [];
        const snap = values.find((v) => v && typeof v === 'object' && (v.kind === 'snapshot' || v.snapshot || Array.isArray(v.items)));
        if (snap) {
          try { this.privateSendJson(socket, { _tag: 'Interrupt', requestId: msg.requestId }); } catch (_) {}
          detailQuery.resolve(snap);
        } else {
          this.privateSendJson(socket, { _tag: 'Ack', requestId: msg.requestId });
        }
        return;
      }
      if (reqId !== this.shellRequestId) return;
      const values = Array.isArray(msg.values) ? msg.values : [];
      try {
        for (const value of values) {
          const applied = this.shell.apply(value);
          if (this.shell.liveSynced) {
            this.privateClearSubscribeReadyTimer();
            if (this.attempt > 0) this.attempt = 0;
          }
          if (this.shell.liveSynced && (applied.kind === 'snapshot' || applied.kind === 'synchronized')) {
            this.privateUpdateStatus('connected', '');
            this.stateStore.setEnvironmentStatus(this.env.environmentId, {
              lastConnectedAt: new Date(this.now()).toISOString()
            });
          }
          this.engine.onShellApplied(applied);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Shell 帧处理失败';
        this.closeAndReconnect(socket, epoch, message);
        return;
      }
      // P0-1 critical: Ack immediately after processing every Chunk.
      this.privateSendJson(socket, { _tag: 'Ack', requestId: msg.requestId });
    }
  }

  handleConfigExit(socket, epoch, exit) {
    if (!exit || exit._tag !== 'Success') {
      const causeText = JSON.stringify(exit?.cause || '');
      if (/unauthorized|invalid_credential|expired|401/i.test(causeText)) {
        this.closeAndReconnect(socket, epoch, 'server.getConfig 认证失败，需重新配对', true, 'reauth_required');
        return;
      }
      this.closeAndReconnect(socket, epoch, 'server.getConfig 失败');
      return;
    }

    const actualEnvId = exit.value?.environment?.environmentId;
    if (typeof actualEnvId !== 'string' || actualEnvId !== this.env.environmentId) {
      this.closeAndReconnect(
        socket,
        epoch,
        `环境身份不一致：期望 ${this.env.environmentId}，实际 ${String(actualEnvId || '(empty)')}`,
        true,
        'identity_mismatch'
      );
      return;
    }

    this.shellRequestId = String(++this.nextRequestSeq);
    const payload = {
      requestCompletionMarker: true,
      omitIdleSubagents: true,
      omitOlderSettled: false
    };
    if (this.shell.hasSnapshot && this.shell.resumeCursor >= 0) {
      payload.afterSequence = this.shell.resumeCursor;
    }
    this.privateLog('info', `环境身份校验通过，订阅 subscribeShell${payload.afterSequence !== undefined ? ` (afterSequence=${payload.afterSequence})` : ''}`);
    this.privateSendJson(socket, {
      _tag: 'Request',
      id: this.shellRequestId,
      tag: 'orchestration.subscribeShell',
      payload,
      headers: []
    });
  }
}
