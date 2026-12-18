import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cloudUrl } from './load-cloud.mjs';
import { compile, data, voiceProtocolUrl } from './load-core.mjs';
const powerPolicyUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/PowerPolicy.ts', import.meta.url), 'utf8')));

const endpoint = { httpBaseUrl: 'https://env.example.test', wsBaseUrl: 'wss://env.example.test/',
  providerKind: 'cloudflare_tunnel' };

async function load(handler) {
  const calls = [];
  class Failure extends Error {
    constructor(status, value, headers = {}, rawBody = '') {
      super('http ' + status);
      this.status = status;
      this.value = value;
      this.headers = headers;
      this.rawBody = rawBody;
    }
  }
  globalThis.__cloudConnection = {
    http: { RequestMethod: { GET: 'GET', POST: 'POST' } },
    url: { URL },
    cloudHttpFailure: Failure,
    cloudHttp: async (url, method, headers, body, contentType, readTimeoutMs) => {
      calls.push({ url, method, headers: { ...headers }, body, contentType, readTimeoutMs });
      const response = await handler(url, method, headers, body, calls);
      if (response.error) throw new Failure(response.error.status, response.error.value, {}, response.error.rawBody || '');
      return { status: response.status || 200, value: response.value, headers: {} };
    },
    cloudHttpRaw: async (url, method, headers, body, contentType, readTimeoutMs, signal) => {
      calls.push({ url, method, headers: { ...headers }, body, contentType, readTimeoutMs, signal, raw: true });
      const response = await handler(url, method, headers, body, calls);
      if (response.error) {
        const rawBody = response.error.rawBody !== undefined
          ? response.error.rawBody
          : JSON.stringify(response.error.value || {});
        throw new Failure(response.error.status, response.error.value || {}, {}, rawBody);
      }
      return {
        status: response.status || 200,
        value: response.value ?? {},
        headers: {},
        rawBody: response.rawBody ?? JSON.stringify(response.value ?? {})
      };
    }
  };
  const source = (await readFile(new URL('../entry/src/main/ets/services/CloudConnection.ets', import.meta.url), 'utf8'))
    .replace("import { http } from '@kit.NetworkKit';", 'const { http } = globalThis.__cloudConnection;')
    .replace("import { url } from '@kit.ArkTS';", 'const { url } = globalThis.__cloudConnection;')
    .replace("from '../protocol/Wire';", 'from ' + JSON.stringify(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href) + ';')
    .replace("from '../protocol/Cloud';", 'from ' + JSON.stringify(cloudUrl) + ';')
    .replace("import { CloudHttpFailure, CloudHttpResult, cloudHttp, cloudHttpRaw } from './CloudHttp';",
      'const { CloudHttpFailure, cloudHttp, cloudHttpRaw } = { CloudHttpFailure: globalThis.__cloudConnection.cloudHttpFailure, cloudHttp: globalThis.__cloudConnection.cloudHttp, cloudHttpRaw: globalThis.__cloudConnection.cloudHttpRaw };')
    .replace("from '../protocol/VoiceProtocol';", 'from ' + JSON.stringify(voiceProtocolUrl) + ';')
    .replace("import { CloudRelay } from './CloudRelay';", 'const CloudRelay = Object;')
    .replace("import { CloudEnvironmentTokenStore } from '../storage/CloudStores';", 'const CloudEnvironmentTokenStore = Object;')
    .replace("import { DpopSigner } from './Dpop';", 'const DpopSigner = Object;')
    .replace("from '../protocol/PowerPolicy';", 'from ' + JSON.stringify(powerPolicyUrl) + ';');
  const module = await import(data(compile(source) + '\n//' + Math.random()));
  const proofs = [];
  const signer = { thumbprint: async () => 'thumb-a', prove: async (method, url, token) => {
    proofs.push({ method, url, token: token || '' });
    return `proof:${method}:${url}:${token || ''}`;
  } };
  let bootstrapCount = 0;
  const relay = { connect: async () => {
    bootstrapCount++;
    return { environmentId: 'env-1', endpoint, credential: 'BOOTSTRAP_' + bootstrapCount,
      expiresAt: Date.now() + 600000 };
  } };
  let stored;
  const store = { async load() { return stored; }, async save(value) { stored = structuredClone(value); },
    async clear() { stored = undefined; } };
  const transport = new module.CloudEnvironmentTransport('env-1', 'Studio', 'user-a', 'device-1',
    relay, signer, store, () => true);
  return { transport, calls, proofs, store: () => stored, bootstrap: () => bootstrapCount };
}

test('cloud transport exchanges the relay credential, caches the environment DPoP token and reuses it', async () => {
  let exchanges = 0;
  const ctx = await load(async (url, method, headers) => {
    if (url.endsWith('/oauth/token')) {
      exchanges++;
      assert.match(headers.dpop, /^proof:POST:https:\/\/env\.example\.test\/oauth\/token:/);
      return { value: { access_token: 'ENV_DPOP', token_type: 'DPoP', expires_in: 300 } };
    }
    assert.equal(headers.Authorization, 'DPoP ENV_DPOP');
    assert.match(headers.dpop, /:ENV_DPOP$/);
    return { value: { authenticated: true, permissions: ['access:read'] } };
  });
  assert.equal((await ctx.transport.endpoint()).httpBaseUrl, 'https://env.example.test');
  assert.deepEqual(await ctx.transport.requestJson('/api/auth/session', 'GET'), {
    authenticated: true, permissions: ['access:read'] });
  assert.deepEqual(await ctx.transport.requestJson('/api/auth/session', 'GET'), {
    authenticated: true, permissions: ['access:read'] });
  assert.equal(exchanges, 1);
  assert.equal(ctx.store().accessToken, 'ENV_DPOP');
  assert.equal(ctx.store().accountId, 'user-a');
});

test('cloud socket URL uses DPoP RPC ticket, upgrade proof and relay connection method', async () => {
  const ctx = await load(async (url, method, headers) => {
    if (url.endsWith('/oauth/token')) return { value: { access_token: 'ENV_DPOP', token_type: 'DPoP', expires_in: 300 } };
    if (url.endsWith('/api/auth/websocket-ticket/rpc')) {
      assert.equal(headers.Authorization, 'DPoP ENV_DPOP');
      return { value: { ticket: 'WS_TICKET' } };
    }
    throw Error('unexpected ' + url);
  });
  const url = new URL(await ctx.transport.socketUrl());
  assert.equal(url.protocol, 'wss:');
  assert.equal(url.pathname, '/ws');
  assert.equal(url.searchParams.get('wsTicket'), 'WS_TICKET');
  assert.equal(url.searchParams.get('connectionMethod'), 'relay');
  assert.equal(url.searchParams.get('orchestrationProtocol'), '2');
  assert.equal(url.searchParams.get('frameParts'), '1');
  assert.match(url.searchParams.get('dpop'), /^proof:GET:https:\/\/env\.example\.test\/ws:WS_TICKET$/);
  assert.ok(ctx.proofs.some(proof => proof.url.endsWith('/api/auth/websocket-ticket/rpc') &&
    proof.token === 'ENV_DPOP'));
});

test('ticket 404 falls back to the bare endpoint with a fresh proof for that path', async () => {
  const ctx = await load(async (url) => {
    if (url.endsWith('/oauth/token')) return { value: { access_token: 'ENV_DPOP', token_type: 'DPoP', expires_in: 300 } };
    if (url.endsWith('/api/auth/websocket-ticket/rpc')) {
      return { error: { status: 404, value: {} } };
    }
    if (url.endsWith('/api/auth/websocket-ticket')) return { value: { ticket: 'FALLBACK_TICKET' } };
    throw Error('unexpected ' + url);
  });
  const socket = new URL(await ctx.transport.socketUrl());
  assert.equal(socket.searchParams.get('wsTicket'), 'FALLBACK_TICKET');
  assert.ok(ctx.proofs.some(proof => proof.url.endsWith('/api/auth/websocket-ticket') &&
    proof.method === 'POST'));
});

test('environment 401 invalidates the cached token and obtains a new relay bootstrap', async () => {
  let exchanges = 0, attempts = 0;
  const ctx = await load(async (url, method, headers) => {
    if (url.endsWith('/oauth/token')) {
      exchanges++;
      return { value: { access_token: 'ENV_' + exchanges, token_type: 'DPoP', expires_in: 300 } };
    }
    attempts++;
    if (attempts === 1) return { error: { status: 401, value: { code: 'auth_invalid' } } };
    assert.equal(headers.Authorization, 'DPoP ENV_2');
    return { value: { ok: true } };
  });
  // endpoint() uses one bootstrap; the forced refresh must replace it rather than reusing the one-use credential.
  await ctx.transport.endpoint();
  assert.deepEqual(await ctx.transport.requestJson('/api/auth/session', 'GET'), { ok: true });
  assert.equal(exchanges, 2);
  assert.equal(attempts, 2);
  assert.equal(ctx.bootstrap(), 2);
});

test('cachedEndpoint and tokenExpiresAt reuse valid cached token across reconnects and fall back on ticket failure', async () => {
  let ticketCalls = 0;
  const ctx = await load(async (url) => {
    if (url.endsWith('/oauth/token')) return { value: { access_token: 'ENV_CACHED', token_type: 'DPoP', expires_in: 600 } };
    if (url.endsWith('/api/auth/websocket-ticket/rpc')) {
      ticketCalls++;
      if (ticketCalls === 2) return { error: { status: 401, value: {} } };
      return { value: { ticket: 'TICKET_' + ticketCalls } };
    }
    throw Error('unexpected ' + url);
  });
  // First socketUrl performs bootstrap + token exchange
  await ctx.transport.socketUrl();
  assert.equal(ctx.bootstrap(), 1);
  assert.ok(ctx.transport.tokenExpiresAt() > Date.now() + 500000);
  const cachedEp = await ctx.transport.cachedEndpoint();
  assert.equal(cachedEp?.httpBaseUrl, 'https://env.example.test');

  // Clear in-memory bootstrap to simulate reconnect after expiry while DPoP token is still cached;
  // ticket failure (401) transparently falls back to a fresh relay bootstrap + token exchange.
  ctx.transport.bootstrap = undefined;
  const recoveredUrl = new URL(await ctx.transport.socketUrl());
  assert.equal(recoveredUrl.searchParams.get('wsTicket'), 'TICKET_3');
  assert.equal(recoveredUrl.searchParams.get('frameParts'), '1');
  assert.equal(ctx.bootstrap(), 2);
});

test('host 403 connect_approval_pending throws ConnectApprovalPendingError with device verification code and refreshes bootstrap on retry', async () => {
  const cloud = await import(cloudUrl);
  let exchanges = 0;
  const ctx = await load(async (url) => {
    if (url.endsWith('/oauth/token')) {
      exchanges++;
      if (exchanges === 1) {
        return { error: { status: 403, value: { code: 'connect_approval_pending', traceId: 'trace-approve-1' } } };
      }
      return { value: { access_token: 'ENV_APPROVED', token_type: 'DPoP', expires_in: 300 } };
    }
    if (url.endsWith('/api/auth/websocket-ticket/rpc')) return { value: { ticket: 'APPROVED_TICKET' } };
    throw Error('unexpected ' + url);
  });
  const expectedCode = cloud.connectDeviceVerificationCode('thumb-a');
  await assert.rejects(ctx.transport.socketUrl(), (err) => {
    assert.ok(err instanceof cloud.ConnectApprovalPendingError);
    assert.equal(err.verificationCode, expectedCode);
    assert.equal(err.traceId, 'trace-approve-1');
    assert.ok(err.message.includes(expectedCode));
    return true;
  });
  // After approval on the host, the next retry fetches a fresh bootstrap and connects cleanly.
  const socket = new URL(await ctx.transport.socketUrl());
  assert.equal(socket.searchParams.get('wsTicket'), 'APPROVED_TICKET');
  assert.equal(ctx.bootstrap(), 2);
});

test('host 403 without connect_approval_pending reports device denial instead of pending approval', async () => {
  const cloud = await import(cloudUrl);
  const ctx = await load(async (url) => {
    if (url.endsWith('/oauth/token')) {
      return { error: { status: 403, value: { code: 'operation_forbidden', traceId: 'trace-deny' } } };
    }
    throw Error('unexpected ' + url);
  });
  await assert.rejects(ctx.transport.socketUrl(), (err) => {
    assert.ok(!(err instanceof cloud.ConnectApprovalPendingError));
    assert.match(err.message, /拒绝/);
    assert.match(err.message, /trace-deny/);
    return true;
  });
});

test('CloudEnvironmentTransport.renew skips redundant exchange while cached token is fresh and renews inside lead window', async () => {
  const realNow = Date.now;
  let fakeNow = 2000000;
  Date.now = () => fakeNow;
  try {
    let exchanges = 0;
    const ctx = await load(async (url) => {
      if (url.endsWith('/oauth/token')) {
        exchanges++;
        return { value: { access_token: 'ENV_TOK_' + exchanges, token_type: 'DPoP', expires_in: 300 } };
      }
      throw Error('unexpected ' + url);
    });

    // Initial token acquisition (expires at fakeNow + 300_000)
    const initial = await ctx.transport.accessToken();
    assert.equal(exchanges, 1);
    assert.equal(ctx.bootstrap(), 1);
    assert.equal(initial.expiresAt, fakeNow + 300000);

    // 60s later (240s remaining > 35s lead) -> renew() returns cached expiry with zero HTTP/relay calls
    fakeNow += 60000;
    const skippedExpiresAt = await ctx.transport.renew();
    assert.equal(skippedExpiresAt, initial.expiresAt);
    assert.equal(exchanges, 1);
    assert.equal(ctx.bootstrap(), 1);

    // 270s after initial (30s remaining <= 35s lead) -> renew() performs fresh bootstrap + /oauth/token exchange
    fakeNow += 210000;
    const renewedExpiresAt = await ctx.transport.renew();
    assert.equal(exchanges, 2);
    assert.equal(ctx.bootstrap(), 2);
    assert.equal(renewedExpiresAt, fakeNow + 300000);
    assert.equal(ctx.store().accessToken, 'ENV_TOK_2');
  } finally {
    Date.now = realNow;
  }
});

test('CloudEnvironmentTransport requestVoiceJson & requestBinary preserve structured EnvironmentHttpError, propagate readTimeoutMs, retry 401 once, and honor abort', async () => {
  const VP = await import(voiceProtocolUrl);
  let attempts = 0;
  const ctx = await load(async (url, method, headers, body) => {
    if (url.endsWith('/oauth/token')) {
      return { value: { access_token: 'ENV_DPOP_' + (++attempts), token_type: 'DPoP', expires_in: 300 } };
    }
    if (url.endsWith('/api/voice/transcribe')) {
      if (headers.Authorization === 'DPoP ENV_DPOP_1') {
        return { error: { status: 401, value: { _tag: 'EnvironmentAuthInvalidError', code: 'auth_invalid', reason: 'invalid_credential' } } };
      }
      assert.ok(body instanceof ArrayBuffer);
      return { value: { text: '云中继批量成功' } };
    }
    if (url.endsWith('/api/voice/cloud/openai/transcribe')) {
      return {
        error: {
          status: 422,
          value: { _tag: 'CloudSpeechError', provider: 'openai', reason: 'rejected-key' }
        }
      };
    }
    if (url.endsWith('/api/voice/cloud/openai/key')) {
      return { status: 204, value: {}, rawBody: '' };
    }
    throw Error('unexpected ' + url);
  });

  // Binary upload retries 401 once and forwards 1,800,000ms readTimeoutMs
  const pcm = new Uint8Array([1, 2, 3, 4]).buffer;
  const res = await ctx.transport.requestBinary('/api/voice/transcribe', 'POST', pcm, 'application/octet-stream', VP.VOICE_ENV_INFERENCE_TIMEOUT_MS);
  assert.deepEqual(res, { text: '云中继批量成功' });
  const binaryCalls = ctx.calls.filter((c) => c.url.endsWith('/api/voice/transcribe'));
  assert.equal(binaryCalls.length, 2);
  assert.equal(binaryCalls[0].readTimeoutMs, 1800000);
  assert.equal(binaryCalls[0].contentType, 'application/octet-stream');

  // 422 CloudSpeechError preserved structurally
  await assert.rejects(
    ctx.transport.requestBinary('/api/voice/cloud/openai/transcribe', 'POST', pcm, 'application/octet-stream', VP.VOICE_CLOUD_TRANSCRIBE_TIMEOUT_MS),
    (err) => {
      assert.ok(err instanceof VP.EnvironmentHttpError);
      assert.equal(err.status, 422);
      assert.equal(err.tag, 'CloudSpeechError');
      assert.equal(err.provider, 'openai');
      assert.equal(err.reason, 'rejected-key');
      return true;
    }
  );

  // 204 No Content succeeds cleanly
  const noContent = await ctx.transport.requestVoiceJson('/api/voice/cloud/openai/key', 'POST', JSON.stringify({ key: 'sk-123' }), VP.VOICE_CONTROL_TIMEOUT_MS);
  assert.deepEqual(noContent, {});

  // Already-aborted signal fails immediately with VoiceCancelledError
  const abort = new VP.VoiceAbortController();
  abort.abort();
  await assert.rejects(
    ctx.transport.requestVoiceJson('/api/voice/status', 'GET', '', VP.VOICE_CONTROL_TIMEOUT_MS, abort.signal),
    (err) => err instanceof VP.VoiceCancelledError
  );
});

test('P2-2: T3Client.httpJson preserves cloud relay 15000ms default timeout unless custom timeoutMs is explicitly passed', async () => {
  const clientSource = await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8');
  const startIdx = clientSource.indexOf('  private async httpJson(');
  const endIdx = clientSource.indexOf('  private async rawVoiceHttp(', startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx);
  const httpJsonMethod = clientSource.slice(startIdx, endIdx);

  const cloudCalls = [];
  const rawCalls = [];
  const TestClient = new Function(compile('return class { ' + httpJsonMethod + ' }'))();
  const instance = Object.assign(new TestClient(), {
    cloud: {
      async requestJson(path, method, body, json, extraHeaders, retry, readTimeoutMs = 15000) {
        cloudCalls.push({ path, method, readTimeoutMs });
        return { ok: true };
      }
    },
    saved: undefined,
    async rawHttpJson(base, path, method, body, auth, json, timeoutMs) {
      rawCalls.push({ base, path, timeoutMs });
      return { ok: true };
    }
  });

  // Cloud call without explicit timeoutMs keeps CloudEnvironmentTransport's 15000ms default
  await instance.httpJson('https://env.example.test', '/api/auth/session', 'GET', '', '', false, true);
  assert.equal(cloudCalls[0].readTimeoutMs, 15000);

  // Cloud call with explicit custom timeoutMs (e.g. 60000 for PR diff) forwards 60000ms
  await instance.httpJson('https://env.example.test', '/api/pull-requests/diff', 'POST', '{}', '', true, true, 60000);
  assert.equal(cloudCalls[1].readTimeoutMs, 60000);

  // Direct call without explicit timeoutMs keeps direct 10000ms default
  await instance.httpJson('http://127.0.0.1:3773', '/api/auth/session', 'GET', '', '', false, false);
  assert.equal(rawCalls[0].timeoutMs, 10000);
});

test('CloudEnvironmentTransport recovers from corrupted environment token cache while preserving lock errors', async () => {
  let cleared = 0;
  let mode = 'corrupt';
  const ctx = await load(async (url) => {
    if (url.endsWith('/oauth/token')) return { value: { access_token: 'ENV_RECOVERED', token_type: 'DPoP', expires_in: 300 } };
    if (url.endsWith('/api/auth/websocket-ticket/rpc')) return { value: { ticket: 'TICKET_OK' } };
    throw Error('unexpected ' + url);
  });
  ctx.transport.store = {
    async load() {
      if (mode === 'corrupt') throw new Error('T3 Connect 环境令牌存储分片缺失');
      if (mode === 'locked') throw new Error('请解锁设备后访问 T3 Connect 安全存储');
      return undefined;
    },
    async save() {},
    async clear() { cleared++; if (mode === 'corrupt') mode = 'empty'; }
  };

  const recovered = new URL(await ctx.transport.socketUrl());
  assert.equal(recovered.searchParams.get('wsTicket'), 'TICKET_OK');
  assert.equal(cleared, 1);

  ctx.transport.token = undefined;
  ctx.transport.bootstrap = undefined;
  mode = 'locked';
  await assert.rejects(ctx.transport.socketUrl(), /解锁/);
  assert.equal(cleared, 1);
});
