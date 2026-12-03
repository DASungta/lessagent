import crypto from 'node:crypto';
import { computeNotifyId } from '../../entry/src/main/ets/protocol/Awareness.ts';
import { DEFAULT_ACTION, DEFAULT_CATEGORY, DEFAULT_PUSH_BASE_URL, DEFAULT_TOKEN_URI } from './config.mjs';

const JWT_TTL_SECONDS = 3600;
const JWT_CACHE_MS = 50 * 60 * 1000;
const DEFAULT_PUSH_TIMEOUT_MS = 15_000;

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export class HuaweiJwtSigner {
  constructor(serviceAccount, now = () => Date.now()) {
    if (!serviceAccount || !serviceAccount.privateKey || !serviceAccount.keyId || !serviceAccount.subAccount) {
      throw new Error('Incomplete Huawei Service Account credentials');
    }
    this.keyId = serviceAccount.keyId;
    this.subAccount = serviceAccount.subAccount;
    this.tokenUri = serviceAccount.tokenUri || DEFAULT_TOKEN_URI;
    this.privateKey = crypto.createPrivateKey(serviceAccount.privateKey);
    this.now = now;
    this.cachedToken = '';
    this.cachedAtMs = 0;
  }

  getToken(forceRefresh = false) {
    const nowMs = this.now();
    if (!forceRefresh && this.cachedToken && nowMs - this.cachedAtMs < JWT_CACHE_MS) {
      return this.cachedToken;
    }
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + JWT_TTL_SECONDS;
    const header = {
      alg: 'PS256',
      typ: 'JWT',
      kid: this.keyId
    };
    const claims = {
      iss: this.subAccount,
      aud: this.tokenUri,
      iat,
      exp
    };
    const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}`;
    const signature = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
      key: this.privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });
    this.cachedToken = `${signingInput}.${base64UrlEncode(signature)}`;
    this.cachedAtMs = nowMs;
    return this.cachedToken;
  }
}

export function buildPushKitPayload(input) {
  const tokens = Array.isArray(input.tokens) ? input.tokens.map((t) => String(t).trim()).filter(Boolean) : [];
  if (tokens.length === 0) throw new Error('At least one target push token is required');
  const environmentId = String(input.environmentId || '').trim();
  const threadId = String(input.threadId || '').trim();
  const kind = String(input.kind || 'completed').trim();
  if (!environmentId || !threadId) throw new Error('environmentId and threadId are required');

  const notifyId = Number.isSafeInteger(input.notifyId) && input.notifyId > 0
    ? input.notifyId
    : computeNotifyId(environmentId, threadId);

  const actionType = input.actionType === 0 ? 0 : 1;
  const clickData = {
    t3v: '1',
    environmentId: String(environmentId),
    threadId: String(threadId),
    kind: String(kind)
  };
  if (typeof input.eventId === 'string' && input.eventId.trim()) {
    clickData.eventId = input.eventId.trim().slice(0, 256);
  }
  const clickAction = actionType === 0
    ? { actionType: 0, data: clickData }
    : {
        actionType: 1,
        action: String(input.action || DEFAULT_ACTION),
        data: clickData
      };

  const notification = {
    title: String(input.title || '简码'),
    body: String(input.body || '有一个任务状态更新，点击查看会话。'),
    clickAction,
    notifyId,
    foregroundShow: false
  };
  if (input.style === 3 && Array.isArray(input.inboxContent)) {
    const lines = input.inboxContent
      .map((line) => (typeof line === 'string' ? line.trim().slice(0, 1024) : ''))
      .filter(Boolean)
      .slice(0, 3);
    if (lines.length > 0) {
      notification.style = 3;
      notification.inboxContent = lines;
    }
  }
  const badgeAddNum = Number(input.badgeAddNum);
  if (Number.isInteger(badgeAddNum) && badgeAddNum >= 1 && badgeAddNum <= 99) {
    notification.badge = { addNum: badgeAddNum };
  }
  const resolvedCategory = input.category === undefined
    ? DEFAULT_CATEGORY
    : (typeof input.category === 'string' ? input.category.trim() : '');
  if (resolvedCategory) {
    notification.category = resolvedCategory;
  }

  const ttl = Number.isFinite(input.ttlSeconds) && input.ttlSeconds > 0
    ? Math.floor(input.ttlSeconds)
    : (kind === 'approval' || kind === 'input' ? 600 : 3600);

  return {
    payload: { notification },
    target: { token: tokens },
    pushOptions: {
      testMessage: input.testMessage === true,
      ttl
    }
  };
}

// P1 #5: Handle both array illegal_tokens/illegalTokens and Huawei v3 reason-keyed object { "<code/reason>": ["tok1"] }.
function extractPartialFailures(parsedBody, sentTokens) {
  const sentSet = new Set(sentTokens);
  const tokenReasons = new Map();
  let successCount = null;
  let failureCount = null;

  const recordToken = (tok, reason) => {
    if (typeof tok !== 'string') return;
    const clean = tok.trim();
    if (!clean || !sentSet.has(clean)) return;
    if (!tokenReasons.has(clean)) tokenReasons.set(clean, reason || '80300007');
  };

  const inspectIllegalField = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) recordToken(item, '80300007');
      return;
    }
    if (value && typeof value === 'object') {
      for (const [reasonKey, list] of Object.entries(value)) {
        if (Array.isArray(list)) {
          for (const item of list) recordToken(item, String(reasonKey || '80300007'));
        } else if (typeof list === 'string') {
          recordToken(list, String(reasonKey || '80300007'));
        }
      }
    }
  };

  const inspectObject = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    if (typeof obj.success === 'number' && Number.isFinite(obj.success)) successCount = obj.success;
    if (typeof obj.failure === 'number' && Number.isFinite(obj.failure)) failureCount = obj.failure;
    if (obj.illegal_tokens !== undefined) inspectIllegalField(obj.illegal_tokens);
    if (obj.illegalTokens !== undefined) inspectIllegalField(obj.illegalTokens);
  };

  if (parsedBody && typeof parsedBody === 'object') {
    inspectObject(parsedBody);
    if (typeof parsedBody.msg === 'string' && parsedBody.msg.trim().startsWith('{')) {
      try {
        inspectObject(JSON.parse(parsedBody.msg));
      } catch (_) {}
    } else if (parsedBody.msg && typeof parsedBody.msg === 'object') {
      inspectObject(parsedBody.msg);
    }
  }

  return { tokenReasons, successCount, failureCount };
}

// P1 #6: Never echo raw vendor error bodies (which can embed device push tokens) into logs, stdout, or state.
function safeReasonCategory(httpStatus, code) {
  if (code === '80000000') return 'accepted';
  if (code === '80300007') return 'all_tokens_invalid';
  if (code === '80100000') return 'partial_delivery';
  if (code === '80100003') return 'invalid_payload_parameter';
  if (code === '80200001' || code === '80200003' || httpStatus === 401) return 'auth_token_error';
  if (httpStatus === 429) return 'rate_limited';
  if (httpStatus >= 500) return 'upstream_server_error';
  if (httpStatus === 408) return 'request_timeout';
  return code ? `vendor_code_${code}` : `http_${httpStatus}`;
}

export function classifyPushKitResponse(httpStatus, rawBody, sentTokens) {
  let parsed = null;
  if (typeof rawBody === 'string' && rawBody.trim()) {
    try { parsed = JSON.parse(rawBody); } catch (_) {}
  } else if (rawBody && typeof rawBody === 'object') {
    parsed = rawBody;
  }

  const code = parsed && parsed.code !== undefined ? String(parsed.code) : '';
  const requestId = parsed && typeof parsed.requestId === 'string' ? parsed.requestId : '';
  const reasonCategory = safeReasonCategory(httpStatus, code);

  if (httpStatus >= 200 && httpStatus < 300 && code === '80000000') {
    return {
      ok: true,
      partial: false,
      unconfirmed: false,
      httpStatus,
      code,
      reasonCategory,
      requestId,
      succeededTokens: sentTokens.slice(),
      suspectTokens: [],
      suspectDetails: [],
      failedTokens: [],
      retryable: false
    };
  }

  if (code === '80300007') {
    return {
      ok: false,
      partial: false,
      unconfirmed: false,
      httpStatus,
      code,
      reasonCategory,
      requestId,
      succeededTokens: [],
      suspectTokens: sentTokens.slice(),
      suspectDetails: sentTokens.map((token) => ({ token, code: '80300007', reason: 'all_tokens_invalid' })),
      failedTokens: sentTokens.slice(),
      retryable: false
    };
  }

  if (code === '80100000') {
    const { tokenReasons, successCount, failureCount } = extractPartialFailures(parsed, sentTokens);
    const failedMatched = sentTokens.filter((t) => tokenReasons.has(t));
    const suspectDetails = failedMatched.map((token) => ({
      token,
      code: String(tokenReasons.get(token) || '80300007'),
      reason: 'partial_token_rejected'
    }));

    // P1 #5: If Huawei reported partial failure (80100000) but we could not parse which tokens failed or counts disagree,
    // treat result as unconfirmed rather than falsely assuming all tokens succeeded!
    const countMismatch =
      (failureCount !== null && failureCount > failedMatched.length) ||
      (successCount !== null && successCount === 0);
    const unparseable = failedMatched.length === 0 && (failureCount === null || failureCount > 0);

    if (unparseable || countMismatch) {
      return {
        ok: false,
        partial: true,
        unconfirmed: true,
        httpStatus,
        code,
        reasonCategory: 'partial_delivery_unconfirmed',
        requestId,
        succeededTokens: [],
        suspectTokens: failedMatched,
        suspectDetails,
        failedTokens: sentTokens.slice(),
        retryable: false
      };
    }

    const succeededTokens = sentTokens.filter((t) => !tokenReasons.has(t));
    return {
      ok: succeededTokens.length > 0,
      partial: true,
      unconfirmed: false,
      httpStatus,
      code,
      reasonCategory,
      requestId,
      succeededTokens,
      suspectTokens: failedMatched,
      suspectDetails,
      failedTokens: failedMatched.slice(),
      retryable: false
    };
  }

  const retryable = httpStatus === 429 || httpStatus >= 500 || httpStatus === 408 || code === '80200001' || code === '80200003';
  return {
    ok: false,
    partial: false,
    unconfirmed: false,
    httpStatus,
    code: code || `HTTP_${httpStatus}`,
    reasonCategory,
    requestId,
    succeededTokens: [],
    suspectTokens: [],
    suspectDetails: [],
    failedTokens: sentTokens.slice(),
    retryable
  };
}

export class HuaweiPushSender {
  constructor(options) {
    this.projectId = String(options.projectId || options.serviceAccount.projectId).trim();
    if (!this.projectId) throw new Error('Huawei projectId is required');
    this.pushBaseUrl = String(options.pushBaseUrl || DEFAULT_PUSH_BASE_URL).replace(/\/+$/, '');
    this.signer = options.signer || new HuaweiJwtSigner(options.serviceAccount, options.now);
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.stateStore = options.stateStore || null;
    this.timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : DEFAULT_PUSH_TIMEOUT_MS;
  }

  endpoint() {
    return `${this.pushBaseUrl}/${encodeURIComponent(this.projectId)}/messages:send`;
  }

  async send(input) {
    const allTokens = Array.isArray(input.tokens) ? input.tokens.map((t) => String(t).trim()).filter(Boolean) : [];
    const activeTokens = input.ignoreSuspect === true || !this.stateStore
      ? allTokens
      : allTokens.filter((t) => !this.stateStore.isTokenSuspect(t));

    if (activeTokens.length === 0) {
      return {
        ok: false,
        partial: false,
        unconfirmed: false,
        skippedAllSuspect: allTokens.length > 0,
        httpStatus: 0,
        code: allTokens.length > 0 ? 'SUSPECT_TOKENS_SKIPPED' : 'NO_TOKENS',
        reasonCategory: allTokens.length > 0 ? 'suspect_tokens_skipped' : 'no_tokens_configured',
        requestId: '',
        succeededTokens: [],
        suspectTokens: [],
        suspectDetails: [],
        failedTokens: allTokens,
        retryable: false
      };
    }

    const body = buildPushKitPayload({ ...input, tokens: activeTokens });
    let jwt = this.signer.getToken(false);

    const doPost = async (bearer) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error('Push Kit request timed out')), this.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        const response = await this.fetchImpl(this.endpoint(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${bearer}`,
            'push-type': '0'
          },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        const text = await response.text();
        return { status: response.status, text };
      } finally {
        clearTimeout(timer);
      }
    };

    let attempt = await doPost(jwt);
    let result = classifyPushKitResponse(attempt.status, attempt.text, activeTokens);

    if (attempt.status === 401 || result.code === '80200001' || result.code === '80200003') {
      jwt = this.signer.getToken(true);
      attempt = await doPost(jwt);
      result = classifyPushKitResponse(attempt.status, attempt.text, activeTokens);
    }

    if (this.stateStore) {
      let dirty = false;
      for (const detail of result.suspectDetails || []) {
        this.stateStore.markTokenSuspect(detail.token, detail.code, detail.reason);
        dirty = true;
      }
      for (const good of result.succeededTokens) {
        if (this.stateStore.isTokenSuspect(good)) {
          this.stateStore.clearTokenSuspect(good);
          dirty = true;
        }
      }
      if (dirty) this.stateStore.save();
    }

    return { ...result, notifyId: body.payload.notification.notifyId };
  }
}
