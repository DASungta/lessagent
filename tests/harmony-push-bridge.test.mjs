import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { computeNotifyId } from '../entry/src/main/ets/protocol/Awareness.ts';
import { loadServiceAccount, normalizeConfig, parsePairingInput } from '../tools/harmony-push-bridge/config.mjs';
import { BridgeStateStore, acquireSingleInstanceLock } from '../tools/harmony-push-bridge/state.mjs';
import {
  HuaweiJwtSigner,
  HuaweiPushSender,
  buildPushKitPayload,
  classifyPushKitResponse
} from '../tools/harmony-push-bridge/push-kit.mjs';
import { BridgeShellState } from '../tools/harmony-push-bridge/shell-state.mjs';
import { EnvironmentAwarenessEngine } from '../tools/harmony-push-bridge/awareness-engine.mjs';
import {
  BridgeHttpError,
  T3EnvironmentWatcher,
  buildWsUrl,
  classifyHttpFailure,
  computeBackoffDelayMs,
  fetchWsTicket
} from '../tools/harmony-push-bridge/t3-ws-client.mjs';
import {
  createDeliveryDispatcher,
  runDoctorCommand,
  runPairCommand,
  runTestPushCommand
} from '../tools/harmony-push-bridge/cli.mjs';
import {
  extractRichSummaryFromThreadSnapshot,
  formatNotificationPayload,
  sanitizeNotificationSnippet
} from '../tools/harmony-push-bridge/notification-format.mjs';

const { privateKey: TEST_PRIV_PEM, publicKey: TEST_PUB_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

function makeTestServiceAccount() {
  return {
    projectId: '101653523865844375',
    keyId: 'test-kid-1',
    subAccount: '120096565',
    privateKey: TEST_PRIV_PEM,
    tokenUri: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token'
  };
}

function makeRawThread(overrides = {}) {
  return {
    id: 't-1',
    projectId: 'p-1',
    title: 'Build feature',
    status: 'running',
    activityRunStatus: 'running',
    latestRunId: 'run-1',
    latestRunCompletedAt: null,
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    settledOverride: null,
    archivedAt: null,
    deletedAt: null,
    updatedAt: '2026-12-03T02:00:00.000Z',
    snoozedAt: null,
    snoozedUntil: null,
    pendingGuestMessageCount: 0,
    creationSource: 'user',
    lineage: { relationshipToParent: 'root', parentThreadId: null, sideChat: false, workflowStep: false },
    pendingRuntimeRequest: null,
    pendingBackgroundTasks: [],
    modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    ...overrides
  };
}

test('HuaweiJwtSigner produces cryptographically valid PS256 JWT and caches for 50 minutes', () => {
  let clock = 1_700_000_000_000;
  const signer = new HuaweiJwtSigner(makeTestServiceAccount(), () => clock);
  const jwt1 = signer.getToken();
  const [h64, p64, s64] = jwt1.split('.');
  const header = JSON.parse(Buffer.from(h64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(p64, 'base64url').toString('utf8'));

  assert.equal(header.alg, 'PS256');
  assert.equal(header.kid, 'test-kid-1');
  assert.equal(payload.iss, '120096565');
  assert.equal(payload.aud, 'https://oauth-login.cloud.huawei.com/oauth2/v3/token');
  assert.equal(payload.exp - payload.iat, 3600);

  const verified = crypto.verify(
    'sha256',
    Buffer.from(`${h64}.${p64}`, 'utf8'),
    {
      key: TEST_PUB_PEM,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    },
    Buffer.from(s64, 'base64url')
  );
  assert.equal(verified, true);

  // Cached within 50 minutes
  clock += 49 * 60 * 1000;
  assert.equal(signer.getToken(), jwt1);

  // Refreshed after 50 minutes
  clock += 2 * 60 * 1000;
  const jwt2 = signer.getToken();
  assert.notEqual(jwt2, jwt1);
});

test('Push Kit payload builder & 80300007 / 80100000 handling never delete sole token and parse partial failures', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-push-kit-'));
  try {
    const stateStore = new BridgeStateStore(path.join(dir, 'state.json'));

    const payload1 = buildPushKitPayload({
      tokens: ['tok-a'],
      environmentId: 'env-1',
      threadId: 'thread-1',
      kind: 'approval',
      actionType: 1,
      category: 'WORK',
      testMessage: true
    });
    assert.equal(payload1.payload.notification.foregroundShow, false);
    assert.equal(payload1.payload.notification.badge, undefined);
    assert.equal(payload1.payload.notification.notifyId, computeNotifyId('env-1', 'thread-1'));
    assert.equal(payload1.payload.notification.category, 'WORK');
    assert.equal(payload1.payload.notification.clickAction.actionType, 1);
    assert.equal(payload1.payload.notification.clickAction.action, 'com.dasungta.lessagent.OPEN_THREAD_NOTIFICATION');
    for (const v of Object.values(payload1.payload.notification.clickAction.data)) {
      assert.equal(typeof v, 'string');
    }
    assert.equal(payload1.pushOptions.testMessage, true);
    assert.equal(payload1.pushOptions.ttl, 600);

    // actionType: 0 omits action field
    const payload0 = buildPushKitPayload({
      tokens: ['tok-a'],
      environmentId: 'env-1',
      threadId: 'thread-1',
      kind: 'completed',
      actionType: 0
    });
    assert.equal(payload0.payload.notification.clickAction.actionType, 0);
    assert.equal('action' in payload0.payload.notification.clickAction, false);

    // 80300007 marks suspect and stops sending without deleting token from config
    let callCount = 0;
    const sender803 = new HuaweiPushSender({
      serviceAccount: makeTestServiceAccount(),
      stateStore,
      fetchImpl: async (_url, init) => {
        callCount += 1;
        assert.equal(init.headers['push-type'], '0');
        assert.ok(init.headers.Authorization.startsWith('Bearer '));
        return {
          status: 200,
          text: async () => JSON.stringify({ code: '80300007', msg: 'All the tokens are invalid', requestId: 'r-1' })
        };
      }
    });
    const res1 = await sender803.send({ tokens: ['sole-token'], environmentId: 'env-1', threadId: 't-1', kind: 'approval' });
    assert.equal(res1.ok, false);
    assert.equal(res1.code, '80300007');
    assert.equal(stateStore.isTokenSuspect('sole-token'), true);
    assert.equal(callCount, 1);

    // Subsequent send skips suspect token without calling Push Kit API
    const res2 = await sender803.send({ tokens: ['sole-token'], environmentId: 'env-1', threadId: 't-1', kind: 'approval' });
    assert.equal(res2.skippedAllSuspect, true);
    assert.equal(callCount, 1);

    // 80100000 partial success parses JSON-in-msg illegal_tokens
    const parsed801 = classifyPushKitResponse(
      200,
      JSON.stringify({ code: '80100000', msg: JSON.stringify({ success: 1, failure: 1, illegal_tokens: ['bad-tok'] }), requestId: 'r-2' }),
      ['good-tok', 'bad-tok']
    );
    assert.equal(parsed801.ok, true);
    assert.equal(parsed801.partial, true);
    assert.deepEqual(parsed801.succeededTokens, ['good-tok']);
    assert.deepEqual(parsed801.suspectTokens, ['bad-tok']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BridgeShellState preserves threads on repository-identity enrichment snapshot (P0-2) and routes active/archived', () => {
  const shell = new BridgeShellState();
  shell.apply({
    kind: 'snapshot',
    snapshot: {
      snapshotSequence: 10,
      projects: [{ id: 'p-1', title: 'Repo', workspaceRoot: '/ws/repo' }],
      threads: [makeRawThread({ id: 't-1', status: 'running', activityRunStatus: 'running' })],
      archivedThreads: [makeRawThread({ id: 't-arch', archivedAt: '2026-12-01T00:00:00.000Z' })]
    }
  });
  assert.equal(shell.threads.size, 1);
  assert.equal(shell.archived.size, 1);
  assert.equal(shell.liveSynced, true);

  // Enrichment snapshot with resolvedRepositoryIdentityRoots and threads:[] MUST NOT clear threads!
  const applied = shell.apply({
    kind: 'snapshot',
    resolvedRepositoryIdentityRoots: ['/ws/repo'],
    snapshot: {
      snapshotSequence: 10,
      projects: [{ id: 'p-1', title: 'Repo', workspaceRoot: '/ws/repo', repositoryIdentity: { canonicalKey: 'gh:a/b' } }],
      threads: []
    }
  });
  assert.equal(applied.kind, 'enrichment');
  assert.equal(shell.threads.size, 1);
  assert.equal(shell.projects.get('p-1').repositoryIdentity.canonicalKey, 'gh:a/b');

  // thread.updated moves thread to archived when location === 'archived'
  shell.apply({
    kind: 'thread.updated',
    sequence: 11,
    location: 'archived',
    thread: makeRawThread({ id: 't-1', archivedAt: '2026-12-03T03:00:00.000Z' })
  });
  assert.equal(shell.threads.size, 0);
  assert.equal(shell.archived.has('t-1'), true);
});

test('EnvironmentAwarenessEngine implements 5s completion hold (including settle during hold) and restart 30m catch-up rules', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-awareness-engine-'));
  try {
    const stateStore = new BridgeStateStore(path.join(dir, 'state.json'));
    const startedAtMs = Date.parse('2026-12-03T03:00:00.000Z');
    let nowMs = startedAtMs;

    // Pre-mark one waiting thread as already sent before restart
    stateStore.markSent('env-1|t-wait-sent|waiting_for_approval|req-sent');

    const shell = new BridgeShellState();
    const alerts = [];
    const engine = new EnvironmentAwarenessEngine({
      environmentId: 'env-1',
      environmentLabel: 'Studio',
      shell,
      stateStore,
      startedAtMs,
      now: () => nowMs,
      confirmDelayMs: 40,
      onAlert: (alert) => {
        alerts.push(alert);
        stateStore.markSent(alert.dedupeKey, nowMs);
      }
    });

    // Startup snapshot with 5 cases:
    // 1. t-wait-new: waiting approval, unsent -> catch up!
    // 2. t-wait-sent: waiting approval, already sent -> skip!
    // 3. t-done-recent: completed 10m before start, unsent -> catch up!
    // 4. t-done-old: completed 45m before start -> baseline only (skip)!
    // 5. t-live: running -> will transition to completed later
    const appliedSnap = shell.apply({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 100,
        projects: [{ id: 'p-1', title: 'App', workspaceRoot: '/app' }],
        threads: [
          makeRawThread({
            id: 't-wait-new', status: 'waiting', activityRunStatus: 'waiting',
            pendingRuntimeRequest: { id: 'req-new', kind: 'command', createdAt: '2026-12-03T02:55:00.000Z' }
          }),
          makeRawThread({
            id: 't-wait-sent', status: 'waiting', activityRunStatus: 'waiting',
            pendingRuntimeRequest: { id: 'req-sent', kind: 'command', createdAt: '2026-12-03T02:55:00.000Z' }
          }),
          makeRawThread({
            id: 't-done-recent', status: 'completed', activityRunStatus: null, latestRunId: 'run-recent',
            latestRunCompletedAt: '2026-12-03T02:50:00.000Z', updatedAt: '2026-12-03T02:50:00.000Z'
          }),
          makeRawThread({
            id: 't-done-old', status: 'completed', activityRunStatus: null, latestRunId: 'run-old',
            latestRunCompletedAt: '2026-12-03T02:15:00.000Z', updatedAt: '2026-12-03T02:15:00.000Z'
          }),
          makeRawThread({
            id: 't-live', status: 'running', activityRunStatus: 'running', latestRunId: 'run-live'
          }),
          makeRawThread({
            id: 't-settle-hold', status: 'running', activityRunStatus: 'running', latestRunId: 'run-hold'
          })
        ]
      }
    });
    engine.onShellApplied(appliedSnap);

    assert.deepEqual(
      alerts.map((a) => `${a.threadId}:${a.kind}`).sort(),
      ['t-done-recent:completed', 't-wait-new:approval']
    );

    // 5s hold: t-live completes, then resumes before hold expires -> NO completion push
    nowMs += 1000;
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 101, location: 'active',
      thread: makeRawThread({
        id: 't-live', status: 'completed', activityRunStatus: null, latestRunId: 'run-live',
        latestRunCompletedAt: new Date(nowMs).toISOString()
      })
    }));
    assert.equal(alerts.length, 2); // deferred!
    await new Promise((r) => setTimeout(r, 15));
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 102, location: 'active',
      thread: makeRawThread({ id: 't-live', status: 'running', activityRunStatus: 'running', latestRunId: 'run-live-2' })
    }));
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(alerts.length, 2); // resumed -> cancelled!

    // 5s hold + settled during window -> STILL emits completion alert!
    nowMs += 2000;
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 103, location: 'active',
      thread: makeRawThread({
        id: 't-settle-hold', status: 'completed', activityRunStatus: null, latestRunId: 'run-hold',
        latestRunCompletedAt: new Date(nowMs).toISOString()
      })
    }));
    await new Promise((r) => setTimeout(r, 10));
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 104, location: 'active',
      thread: makeRawThread({
        id: 't-settle-hold', status: 'completed', activityRunStatus: null, latestRunId: 'run-hold',
        settledOverride: 'settled',
        latestRunCompletedAt: new Date(nowMs).toISOString()
      })
    }));
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(alerts.length, 3);
    assert.equal(alerts[2].threadId, 't-settle-hold');
    assert.equal(alerts[2].kind, 'completed');

    engine.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('single-instance lock rejects live PID, recovers stale PID, and BridgeStateStore saves atomically with 0600', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-bridge-lock-'));
  try {
    const lockPath = path.join(dir, 'bridge.lock');
    const lock1 = acquireSingleInstanceLock(lockPath, 10001, () => true);
    assert.throws(() => acquireSingleInstanceLock(lockPath, 10002, () => true), /already running/);

    // Stale PID recovers automatically
    const lock2 = acquireSingleInstanceLock(lockPath, 10002, () => false);
    lock1.release(); // Must NOT unlink lock owned by 10002
    assert.equal(fs.existsSync(lockPath), true);
    lock2.release();
    assert.equal(fs.existsSync(lockPath), false);

    // Atomic state persistence
    const statePath = path.join(dir, 'state.json');
    const store = new BridgeStateStore(statePath);
    store.markSent('env-1|t-1|completed|run-1', 12345);
    store.markTokenSuspect('tok-x', '80300007', 'bad token');
    store.save();

    const mode = fs.statSync(statePath).mode & 0o777;
    assert.equal(mode, 0o600);

    const reloaded = new BridgeStateStore(statePath);
    assert.equal(reloaded.hasSent('env-1|t-1|completed|run-1'), true);
    assert.equal(reloaded.isTokenSuspect('tok-x'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T3 WS client: ticket auth, URL format, getConfig identity check, subscribeShell Ack, Ping/Pong, afterSequence resume, 401/426/403', async () => {
  // URL checks: orchestrationProtocol=2, wsTicket, NO frameParts=1
  const wsLan = buildWsUrl('http://192.168.1.10:3773', 'tkt-1');
  assert.ok(wsLan.startsWith('ws://192.168.1.10:3773/ws?orchestrationProtocol=2&wsTicket=tkt-1'));
  assert.ok(!wsLan.includes('frameParts'));
  const wsTls = buildWsUrl('https://mac.dasungta.cn', 'tkt-2');
  assert.ok(wsTls.startsWith('wss://mac.dasungta.cn/ws?orchestrationProtocol=2&wsTicket=tkt-2'));

  // HTTP error classifications: 401, 426, HTML 403 WAF
  assert.equal(classifyHttpFailure(401, 'application/json', '{}').stopRetrying, true);
  assert.equal(classifyHttpFailure(426, 'application/json', '{}').kind, 'protocol_mismatch');
  assert.equal(classifyHttpFailure(426, 'application/json', '{}').stopRetrying, true);
  assert.equal(classifyHttpFailure(403, 'text/html; charset=utf-8', '<!DOCTYPE html><title>Cloudflare</title>').kind, 'waf_blocked');

  // Backoff bounds: 1s -> 60s with jitter
  assert.ok(computeBackoffDelayMs(0, () => 0.5) === 1000);
  assert.ok(computeBackoffDelayMs(10, () => 1) <= 60_000);

  // fetchWsTicket 401 throws stopRetrying BridgeHttpError
  await assert.rejects(
    () => fetchWsTicket('https://env.example', 'bad-tok', async () => ({ status: 401, headers: new Headers(), text: async () => '{}' })),
    (err) => err instanceof BridgeHttpError && err.kind === 'auth_invalid' && err.stopRetrying === true
  );

  // Full mock WS lifecycle
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-ws-watcher-'));
  try {
    const stateStore = new BridgeStateStore(path.join(dir, 'state.json'));
    const sockets = [];
    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        this.sent = [];
        this.listeners = new Map();
        sockets.push(this);
        queueMicrotask(() => {
          this.readyState = 1;
          this.emit('open', {});
        });
      }
      addEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      emit(type, ev) {
        for (const fn of this.listeners.get(type) || []) fn(ev);
      }
      send(data) { this.sent.push(JSON.parse(data)); }
      close(code = 1000, reason = '') {
        if (this.readyState === 3) return;
        this.readyState = 3;
        this.emit('close', { code, reason });
      }
    }

    const alerts = [];
    const watcher = new T3EnvironmentWatcher({
      env: { label: 'Mac', environmentId: 'env-1', baseUrl: 'https://mac.dasungta.cn', token: 'bearer-tok' },
      stateStore,
      pingIntervalMs: 35,
      pongTimeoutMs: 25,
      confirmDelayMs: 20,
      fetchImpl: async (url, init) => {
        assert.equal(url, 'https://mac.dasungta.cn/api/auth/websocket-ticket/rpc');
        assert.equal(init.headers.Authorization, 'Bearer bearer-tok');
        return { status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ ticket: 'ws-tkt-1' }) };
      },
      WebSocketImpl: FakeWebSocket,
      onAlert: (a) => alerts.push(a)
    });

    watcher.start();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(sockets.length, 1);
    const ws1 = sockets[0];
    assert.equal(ws1.sent[0].tag, 'server.getConfig');

    // Respond to getConfig with matching environmentId
    ws1.emit('message', {
      data: JSON.stringify({
        _tag: 'Exit',
        requestId: ws1.sent[0].id,
        exit: { _tag: 'Success', value: { environment: { environmentId: 'env-1' } } }
      })
    });
    const subReq = ws1.sent[1];
    assert.equal(subReq.tag, 'orchestration.subscribeShell');
    assert.equal(subReq.payload.requestCompletionMarker, true);
    assert.equal(subReq.payload.omitIdleSubagents, true);
    assert.equal(subReq.payload.omitOlderSettled, false);
    assert.equal(subReq.payload.afterSequence, undefined);

    // Server sends Ping -> Bridge replies Pong
    ws1.emit('message', { data: JSON.stringify({ _tag: 'Ping' }) });
    assert.equal(ws1.sent[ws1.sent.length - 1]._tag, 'Pong');

    // Server sends Chunk with snapshot -> Bridge processes & sends Ack immediately
    ws1.emit('message', {
      data: JSON.stringify({
        _tag: 'Chunk',
        requestId: subReq.id,
        values: [{
          kind: 'snapshot',
          snapshot: {
            snapshotSequence: 50,
            projects: [{ id: 'p-1', title: 'Demo', workspaceRoot: '/demo' }],
            threads: [makeRawThread({ id: 't-1', status: 'running', activityRunStatus: 'running' })]
          }
        }]
      })
    });
    assert.deepEqual(ws1.sent[ws1.sent.length - 1], { _tag: 'Ack', requestId: subReq.id });

    // Server sends thread.updated waiting_for_approval -> emits alert & Ack
    ws1.emit('message', {
      data: JSON.stringify({
        _tag: 'Chunk',
        requestId: subReq.id,
        values: [{
          kind: 'thread.updated',
          sequence: 51,
          location: 'active',
          thread: makeRawThread({
            id: 't-1', status: 'waiting', activityRunStatus: 'waiting',
            pendingRuntimeRequest: { id: 'req-99', kind: 'command', createdAt: '2026-12-03T03:00:00.000Z' }
          })
        }]
      })
    });
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].kind, 'approval');
    assert.deepEqual(ws1.sent[ws1.sent.length - 1], { _tag: 'Ack', requestId: subReq.id });

    // Wait for active Ping and missing Pong timeout to force reconnect!
    await new Promise((r) => setTimeout(r, 90));
    assert.ok(ws1.sent.some((m) => m._tag === 'Ping'));
    assert.equal(ws1.readyState, 3);
    assert.equal(watcher.shell.resumeCursor, 51);

    watcher.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI pair, doctor, and test-push enforce orchestration:read, 0600 permissions, expiry warning & HTML 403 detection', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-bridge-cli-'));
  try {
    const saPath = path.join(dir, 'sa.json');
    fs.writeFileSync(saPath, JSON.stringify({
      project_id: '101653523865844375',
      key_id: 'kid-cli',
      sub_account: '120096565',
      private_key: TEST_PRIV_PEM,
      token_uri: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token'
    }), { mode: 0o600 });
    const configPath = path.join(dir, 'config.json');

    // Parse pairing input formats
    assert.deepEqual(
      parsePairingInput('https://mac.dasungta.cn/#token=abc123'),
      { baseUrl: 'https://mac.dasungta.cn', code: 'abc123' }
    );
    assert.deepEqual(
      parsePairingInput('lessagent://pair?pairingUrl=' + encodeURIComponent('http://192.168.1.5:3773/#token=lan99')),
      { baseUrl: 'http://192.168.1.5:3773', code: 'lan99' }
    );

    // pair exchanges for scope=orchestration:read with client_device_type=bot
    let seenScope = '';
    let seenDeviceType = '';
    const pairResult = await runPairCommand({
      config: configPath,
      url: 'https://mac.dasungta.cn/#token=one-time-code',
      label: 'Mac Studio'
    }, async (url, init) => {
      if (url.endsWith('/.well-known/t3/environment')) {
        return {
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ environmentId: 'env-mac', label: 'Mac Studio', orchestrationProtocolVersion: 2 })
        };
      }
      assert.ok(url.endsWith('/oauth/token'));
      const body = new URLSearchParams(init.body);
      seenScope = body.get('scope');
      seenDeviceType = body.get('client_device_type');
      return {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({
          access_token: 'bearer-readonly-xyz',
          token_type: 'Bearer',
          expires_in: 3 * 24 * 3600, // 3 days -> triggers <5 day warning in doctor!
          scope: 'orchestration:read'
        })
      };
    });
    assert.equal(seenScope, 'orchestration:read');
    assert.equal(seenDeviceType, 'bot');
    assert.equal(pairResult.environmentId, 'env-mac');
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);

    // Patch config with test SA path & token
    const rawCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    rawCfg.serviceAccountPath = saPath;
    rawCfg.tokens = ['device-token-1'];
    fs.writeFileSync(configPath, JSON.stringify(rawCfg, null, 2), { mode: 0o600 });

    // doctor detects <5-day expiry warning + HTML 403 WAF block
    const docReport = await runDoctorCommand({ config: configPath }, async (url) => {
      if (url.endsWith('/.well-known/t3/environment')) {
        return {
          status: 403,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><body>Cloudflare Access</body></html>'
        };
      }
      return { status: 200, headers: new Headers(), text: async () => '{}' };
    });
    assert.equal(docReport.ok, false);
    assert.ok(docReport.warnings.some((w) => w.includes('天内到期')));
    assert.ok(docReport.errors.some((e) => e.includes('Cloudflare WAF')));

    // test-push sends with chosen actionType & category
    let sentPushBody = null;
    const pushRes = await runTestPushCommand({
      config: configPath,
      'action-type': '0',
      category: 'WORK',
      'test-message': 'true',
      env: 'env-mac',
      thread: 't-1',
      kind: 'approval'
    }, async (_url, init) => {
      sentPushBody = JSON.parse(init.body);
      return {
        status: 200,
        text: async () => JSON.stringify({ code: '80000000', msg: 'Success', requestId: 'req-ok' })
      };
    });
    assert.equal(pushRes.ok, true);
    assert.equal(sentPushBody.payload.notification.clickAction.actionType, 0);
    assert.equal(sentPushBody.payload.notification.category, 'WORK');
    assert.equal(sentPushBody.pushOptions.testMessage, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real local push-service-account.json (if present) validates structure and signs PS256 JWT without printing secrets', () => {
  const realPath = path.join(os.homedir(), '.ohos/release/com.dasungta.lessagent/push-service-account.json');
  if (!fs.existsSync(realPath)) return;
  const sa = loadServiceAccount(realPath);
  assert.equal(sa.projectId, '101653523865844375');
  assert.ok(sa.keyId.length > 0);
  assert.ok(sa.subAccount.length > 0);
  const signer = new HuaweiJwtSigner(sa);
  const jwt = signer.getToken(true);
  assert.equal(jwt.split('.').length, 3);
});

test('P0 #1: .gitignore tracks bridge JS source files while ignoring runtime JSON, lock, and key files', () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const isIgnored = (relPath) => {
    try {
      execFileSync('git', ['check-ignore', '-q', relPath], { cwd: repoRoot });
      return true;
    } catch (err) {
      if (err && err.status === 1) return false;
      throw err;
    }
  };
  assert.equal(isIgnored('tools/harmony-push-bridge/config.mjs'), false);
  assert.equal(isIgnored('tools/harmony-push-bridge/state.mjs'), false);
  assert.equal(isIgnored('tools/harmony-push-bridge/config.example.json'), false);
  assert.equal(isIgnored('tools/harmony-push-bridge/config.json'), true);
  assert.equal(isIgnored('tools/harmony-push-bridge/state.json'), true);
  assert.equal(isIgnored('tools/harmony-push-bridge/state.json.tmp.123'), true);
  assert.equal(isIgnored('tools/harmony-push-bridge/bridge.lock'), true);
  assert.equal(isIgnored('tools/harmony-push-bridge/push-service-account.json'), true);
});

test('P0 #2: cli.mjs run daemon stays alive across full ticket-fetch outage and retries with same PID', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-bridge-outage-'));
  let ticketAttempts = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/api/auth/websocket-ticket/rpc') {
      ticketAttempts += 1;
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'temporarily unavailable' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const saPath = path.join(dir, 'sa.json');
  fs.writeFileSync(saPath, JSON.stringify({
    project_id: '101653523865844375',
    key_id: 'kid-outage',
    sub_account: '120096565',
    private_key: TEST_PRIV_PEM,
    token_uri: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token'
  }), { mode: 0o600 });
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({
    projectId: '101653523865844375',
    serviceAccountPath: saPath,
    statePath: path.join(dir, 'state.json'),
    lockPath: path.join(dir, 'bridge.lock'),
    tokens: ['tok-outage-1'],
    environments: [{
      label: 'OutageEnv',
      environmentId: 'env-outage',
      baseUrl: `http://127.0.0.1:${port}`,
      token: 'bearer-tok-outage',
      enabled: true
    }]
  }), { mode: 0o600 });

  const cliPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../tools/harmony-push-bridge/cli.mjs');
  const child = spawn(process.execPath, [cliPath, 'run', '--config', configPath], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let exitedEarly = false;
  child.on('exit', () => { exitedEarly = true; });
  try {
    // Wait up to 3.5s for at least 2 retry attempts (initial + >=1s backoff)
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline && ticketAttempts < 2) {
      assert.equal(exitedEarly, false, 'Daemon must NOT exit when all environments are offline');
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(exitedEarly, false);
    assert.ok(ticketAttempts >= 2, `Expected >= 2 ticket attempts, got ${ticketAttempts}`);
  } finally {
    const exitPromise = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await exitPromise;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0 #3: real Node WebSocket upgrade rejection (426 / HTML 403 / timeout) triggers HTTP probe & single-fire teardown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-bridge-ws-upgrade-'));
  try {
    const runUpgradeScenario = async (statusCode, headers, body) => {
      const server = http.createServer((req, res) => {
        if (req.url === '/api/auth/websocket-ticket/rpc') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ticket: 'tkt-real-1' }));
          return;
        }
        res.writeHead(statusCode, headers);
        res.end(body);
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      const stateStore = new BridgeStateStore(path.join(dir, `state-${statusCode}.json`));
      const statuses = [];
      const watcher = new T3EnvironmentWatcher({
        env: { label: `S${statusCode}`, environmentId: `env-${statusCode}`, baseUrl: `http://127.0.0.1:${port}`, token: 'bearer-tok' },
        stateStore,
        handshakeTimeoutMs: 1000,
        onStatus: (s) => statuses.push(s)
      });
      watcher.start();
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && statuses.length === 0) {
        await new Promise((r) => setTimeout(r, 30));
      }
      watcher.stop();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      return { watcher, statuses };
    };

    // 1) HTTP 426 on /ws upgrade -> stops retrying with protocol_mismatch
    const res426 = await runUpgradeScenario(426, { 'content-type': 'application/json' }, JSON.stringify({ error: 'upgrade required' }));
    assert.equal(res426.statuses[0].status, 'protocol_mismatch');
    assert.ok(res426.watcher.fatalStopReason.includes('426'));

    // 2) HTML 403 on /ws upgrade -> classified as waf_blocked and schedules retry (not stuck)
    const res403 = await runUpgradeScenario(403, { 'content-type': 'text/html' }, '<html><body>Cloudflare Access</body></html>');
    assert.equal(res403.statuses[0].status, 'waf_blocked');
    assert.equal(res403.watcher.fatalStopReason, '');

    // 3) Silent TCP server that never responds to upgrade -> handshakeTimeoutMs fires cleanly
    const openSocks = new Set();
    const blackhole = net.createServer((sock) => {
      openSocks.add(sock);
      sock.on('close', () => openSocks.delete(sock));
      sock.on('error', () => {});
    });
    await new Promise((resolve) => blackhole.listen(0, '127.0.0.1', resolve));
    const { port: bhPort } = blackhole.address();
    const statuses = [];
    const watcher = new T3EnvironmentWatcher({
      env: { label: 'Stall', environmentId: 'env-stall', baseUrl: `http://127.0.0.1:${bhPort}`, token: 'bearer-tok' },
      stateStore: new BridgeStateStore(path.join(dir, 'state-stall.json')),
      handshakeTimeoutMs: 80,
      fetchImpl: async (url) => {
        if (url.includes('websocket-ticket')) {
          return { status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ ticket: 'tkt-stall' }) };
        }
        throw new Error('probe timed out');
      },
      onStatus: (s) => statuses.push(s)
    });
    watcher.start();
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline && statuses.length === 0) {
      await new Promise((r) => setTimeout(r, 20));
    }
    watcher.stop();
    for (const sock of openSocks) sock.destroy();
    await new Promise((resolve) => blackhole.close(resolve));
    assert.ok(statuses.length >= 1);
    assert.match(statuses[0].detail, /握手超时/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1 #5 & #6: Huawei 80100000 object illegalTokens + unconfirmed fallback + zero raw token leakage in logs/output/state', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-push-p1-5-6-'));
  try {
    // Reason-keyed object illegalTokens
    const obj801 = classifyPushKitResponse(
      200,
      JSON.stringify({
        code: '80100000',
        msg: JSON.stringify({ success: 1, failure: 1, illegalTokens: { '80300007': ['bad-tok-secret-999'] } }),
        requestId: 'r-obj'
      }),
      ['good-tok-1', 'bad-tok-secret-999']
    );
    assert.equal(obj801.ok, true);
    assert.equal(obj801.unconfirmed, false);
    assert.deepEqual(obj801.succeededTokens, ['good-tok-1']);
    assert.deepEqual(obj801.suspectTokens, ['bad-tok-secret-999']);
    assert.equal('msg' in obj801, false);

    // Unparseable 80100000 must fail closed as unconfirmed (never falsely ok)
    const bad801 = classifyPushKitResponse(
      200,
      JSON.stringify({ code: '80100000', msg: 'opaque vendor text containing secret-device-tok-XYZ', requestId: 'r-opaque' }),
      ['secret-device-tok-XYZ']
    );
    assert.equal(bad801.ok, false);
    assert.equal(bad801.unconfirmed, true);
    assert.equal(bad801.reasonCategory, 'partial_delivery_unconfirmed');

    // Secret embedded inside vendor msg never leaks into state.json, test-push output, or doctor output
    const secretTok = 'SUPER_SECRET_DEVICE_TOKEN_ABCDEF123456';
    const saPath = path.join(dir, 'sa.json');
    fs.writeFileSync(saPath, JSON.stringify({
      project_id: '101653523865844375',
      key_id: 'kid-leak',
      sub_account: '120096565',
      private_key: TEST_PRIV_PEM,
      token_uri: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token'
    }), { mode: 0o600 });
    const statePath = path.join(dir, 'state.json');
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify({
      projectId: '101653523865844375',
      serviceAccountPath: saPath,
      statePath,
      tokens: [secretTok],
      environments: []
    }), { mode: 0o600 });

    const testPushRes = await runTestPushCommand({ config: configPath }, async () => ({
      status: 200,
      text: async () => JSON.stringify({ code: '80300007', msg: `Invalid token ${secretTok}`, requestId: 'r-leak' })
    }));
    assert.equal(JSON.stringify(testPushRes).includes(secretTok), false);
    // P1 #14: test-push MUST NOT create/mutate daemon state.json!
    assert.equal(fs.existsSync(statePath), false);

    // Daemon sender writes suspect token state without raw vendor msg; doctor never leaks raw token
    const stateStore = new BridgeStateStore(statePath);
    const sender = new HuaweiPushSender({
      serviceAccount: makeTestServiceAccount(),
      stateStore,
      fetchImpl: async () => ({
        status: 200,
        text: async () => JSON.stringify({ code: '80300007', msg: `Invalid token ${secretTok}`, requestId: 'r-leak-2' })
      })
    });
    await sender.send({ tokens: [secretTok], environmentId: 'env-1', threadId: 't-1', kind: 'approval' });
    const rawState = fs.readFileSync(statePath, 'utf8');
    assert.equal(rawState.includes('Invalid token'), false);

    const docReport = await runDoctorCommand({ config: configPath });
    assert.equal(JSON.stringify(docReport).includes(secretTok), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1 #7 & P2 #18: disconnect pauses completion confirm, reconnect replay preserves settle-during-hold, startup recent completion holds, updatedAt-only bump ignored', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-awareness-p1-7-'));
  try {
    const stateStore = new BridgeStateStore(path.join(dir, 'state.json'));
    const startedAtMs = Date.parse('2026-12-03T04:00:00.000Z');
    let nowMs = startedAtMs;
    const shell = new BridgeShellState();
    const alerts = [];
    const engine = new EnvironmentAwarenessEngine({
      environmentId: 'env-1',
      environmentLabel: 'Studio',
      shell,
      stateStore,
      startedAtMs,
      now: () => nowMs,
      confirmDelayMs: 60,
      onAlert: (a) => {
        alerts.push(a);
        stateStore.markSent(a.dedupeKey, nowMs);
      }
    });

    // Startup snapshot with:
    // 1. t-just-done: completed 10ms ago (< 60ms confirmDelayMs) -> MUST HOLD, and cancels if resumed!
    // 2. t-renamed-old: completed 2 hours ago, updatedAt bumped 1 minute ago (rename/pin) -> MUST IGNORE (P2 #18)!
    // 3. t-disconnect: running -> will complete, then disconnect before hold expires!
    // 4. t-replay-settle: running -> during reconnect replay transitions completed -> settled -> MUST emit on synchronized!
    engine.onShellApplied(shell.apply({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 10,
        projects: [{ id: 'p-1', title: 'App', workspaceRoot: '/app' }],
        threads: [
          makeRawThread({
            id: 't-just-done', status: 'completed', activityRunStatus: null, latestRunId: 'run-fresh',
            latestRunCompletedAt: new Date(startedAtMs - 10).toISOString(),
            updatedAt: new Date(startedAtMs - 10).toISOString()
          }),
          makeRawThread({
            id: 't-renamed-old', status: 'completed', activityRunStatus: null, latestRunId: 'run-very-old',
            latestRunCompletedAt: '2026-12-03T02:00:00.000Z',
            updatedAt: '2026-12-03T03:59:00.000Z'
          }),
          makeRawThread({ id: 't-disconnect', status: 'running', activityRunStatus: 'running', latestRunId: 'run-dc' }),
          makeRawThread({ id: 't-replay-settle', status: 'running', activityRunStatus: 'running', latestRunId: 'run-rs' })
        ]
      }
    }));
    // Neither t-just-done (held!) nor t-renamed-old (outside 30m latestRunCompletedAt!) emitted immediately
    assert.equal(alerts.length, 0);

    // t-just-done resumes running before its remaining 50ms confirmation expires -> cancelled!
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 11, location: 'active',
      thread: makeRawThread({ id: 't-just-done', status: 'running', activityRunStatus: 'running', latestRunId: 'run-fresh-2' })
    }));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(alerts.length, 0);

    // t-disconnect completes -> starts 60ms hold -> immediately disconnects before timer fires!
    nowMs += 100;
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 12, location: 'active',
      thread: makeRawThread({
        id: 't-disconnect', status: 'completed', activityRunStatus: null, latestRunId: 'run-dc',
        latestRunCompletedAt: new Date(nowMs).toISOString()
      })
    }));
    shell.resetForReconnect();
    engine.onDisconnect();
    await new Promise((r) => setTimeout(r, 90));
    // Must NOT emit while disconnected / unsynced!
    assert.equal(alerts.length, 0);

    // Reconnect replay BEFORE synchronized:
    // - t-disconnect actually resumed running while we were offline -> MUST cancel on synchronized!
    // - t-replay-settle completed AND settled during offline replay -> MUST emit on synchronized!
    nowMs += 100;
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 13, location: 'active',
      thread: makeRawThread({ id: 't-disconnect', status: 'running', activityRunStatus: 'running', latestRunId: 'run-dc-2' })
    }));
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 14, location: 'active',
      thread: makeRawThread({
        id: 't-replay-settle', status: 'completed', activityRunStatus: null, latestRunId: 'run-rs',
        latestRunCompletedAt: new Date(nowMs).toISOString()
      })
    }));
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated', sequence: 15, location: 'active',
      thread: makeRawThread({
        id: 't-replay-settle', status: 'completed', activityRunStatus: null, latestRunId: 'run-rs',
        settledOverride: 'settled', latestRunCompletedAt: new Date(nowMs).toISOString()
      })
    }));
    assert.equal(alerts.length, 0); // Still waiting for synchronized!

    // Now synchronized arrives!
    nowMs += 100;
    engine.onShellApplied(shell.apply({ kind: 'synchronized', latestSequence: 15 }));
    assert.deepEqual(alerts.map((a) => `${a.threadId}:${a.kind}`), ['t-replay-settle:completed']);
    engine.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1 #14: fresh unreadable lock file within grace window is not stolen by racing process', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-bridge-lock-race-'));
  try {
    const lockPath = path.join(dir, 'bridge.lock');
    // Simulate a freshly created empty lock file (<5s old) from a peer in flight
    fs.writeFileSync(lockPath, '');
    assert.throws(() => acquireSingleInstanceLock(lockPath, 20001, () => false), /initializing the lock file/);
    assert.equal(fs.existsSync(lockPath), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1 #15: per-env delivery dispatcher isolates slow Env A from Env B, cancels stale retries, and drains on shutdown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-dispatcher-p1-15-'));
  try {
    const stateStore = new BridgeStateStore(path.join(dir, 'state.json'));
    const delivered = [];
    let envARetries = 0;
    let releaseEnvA;
    let envAStillRelevant = true;
    const sender = {
      send: async (input) => {
        if (input.environmentId === 'env-a') {
          envARetries += 1;
          if (envARetries === 1) {
            await new Promise((r) => { releaseEnvA = r; });
            return { ok: false, retryable: true, unconfirmed: false, code: 'HTTP_503', reasonCategory: 'upstream_server_error', requestId: 'r-a1', succeededTokens: [], suspectTokens: [] };
          }
        }
        delivered.push(`${input.environmentId}:${input.threadId}`);
        return { ok: true, retryable: false, unconfirmed: false, code: '80000000', reasonCategory: 'accepted', requestId: 'r-ok', notifyId: 1, succeededTokens: ['tok-1'], suspectTokens: [] };
      }
    };
    const dispatcher = createDeliveryDispatcher({
      config: {
        tokens: ['tok-1'],
        push: { actionType: 1, action: 'act', category: 'WORK', testMessage: false, ttlSeconds: { approval: 600, completed: 3600 } }
      },
      stateStore,
      sender,
      log: () => {},
      sleep: async () => { envAStillRelevant = false; }, // Approval resolved before retry!
      getWatcher: (envId) => ({ isAlertStillRelevant: () => envId === 'env-a' ? envAStillRelevant : true })
    });

    dispatcher.enqueue({
      environmentId: 'env-a', environmentLabel: 'A', threadId: 't-a', kind: 'approval', eventId: 'req-a',
      dedupeKey: 'env-a|t-a|waiting_for_approval|req-a', notifyId: 1, title: 'A', body: 'A'
    });
    // Env B approval enqueued while Env A is stalled in flight -> MUST deliver immediately without waiting for Env A!
    dispatcher.enqueue({
      environmentId: 'env-b', environmentLabel: 'B', threadId: 't-b', kind: 'approval', eventId: 'req-b',
      dedupeKey: 'env-b|t-b|waiting_for_approval|req-b', notifyId: 2, title: 'B', body: 'B'
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(delivered, ['env-b:t-b']);

    // Release Env A attempt 1 -> backoff runs -> approval is resolved -> retry is skipped cleanly!
    releaseEnvA();
    await dispatcher.drain(1000);
    assert.equal(envARetries, 1);
    assert.deepEqual(delivered, ['env-b:t-b']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real-device Push Kit v3 category contract: omitted category defaults to WORK and 80100003 maps to invalid_payload_parameter', () => {
  const cfg = normalizeConfig({ serviceAccountPath: './sa.json', tokens: ['tok-1'], push: {} }, '/tmp/config.json');
  assert.equal(cfg.push.category, 'WORK');
  const payloadDefault = buildPushKitPayload({ tokens: ['tok-1'], environmentId: 'env-1', threadId: 't-1', kind: 'approval' });
  assert.equal(payloadDefault.payload.notification.category, 'WORK');
  const payloadOmitted = buildPushKitPayload({ tokens: ['tok-1'], environmentId: 'env-1', threadId: 't-1', kind: 'approval', category: '' });
  assert.equal(payloadOmitted.payload.notification.category, undefined);
  const res80100003 = classifyPushKitResponse(200, JSON.stringify({ code: '80100003', msg: 'Illegal payload', requestId: 'r-cat' }), ['tok-1']);
  assert.equal(res80100003.ok, false);
  assert.equal(res80100003.code, '80100003');
  assert.equal(res80100003.reasonCategory, 'invalid_payload_parameter');
});

test('P2 #17 & #19: non-Pong Chunk does not suppress Pong timeout, subscribeReadyTimeout reconnects, and pair rejects privileged scopes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-bridge-p2-'));
  try {
    // 1) P2 #19: pair rejects over-privileged orchestration:operate scope
    await assert.rejects(
      () => runPairCommand({ config: path.join(dir, 'cfg.json'), url: 'https://mac.example/#token=code1' }, async (url) => {
        if (url.endsWith('/.well-known/t3/environment')) {
          return { status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ environmentId: 'env-x', label: 'X', orchestrationProtocolVersion: 2 }) };
        }
        return {
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ access_token: 'tok-priv', scope: 'orchestration:read orchestration:operate', expires_in: 3600 })
        };
      }),
      /高权限 scope/
    );

    // 2) P2 #17: Chunk frames do NOT clear awaitingPong -> missing Pong still forces reconnect!
    const sockets = [];
    class FakeWs {
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        this.sent = [];
        this.listeners = new Map();
        sockets.push(this);
        queueMicrotask(() => this.emit('open', {}));
      }
      addEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      emit(type, ev) { for (const fn of this.listeners.get(type) || []) fn(ev); }
      send(data) { this.sent.push(JSON.parse(data)); }
      close(code = 1000, reason = '') {
        if (this.readyState === 3) return;
        this.readyState = 3;
        this.emit('close', { code, reason });
      }
    }
    const watcher = new T3EnvironmentWatcher({
      env: { label: 'PongCheck', environmentId: 'env-p', baseUrl: 'https://pong.example', token: 'tok-p' },
      stateStore: new BridgeStateStore(path.join(dir, 'state-pong.json')),
      pingIntervalMs: 30,
      pongTimeoutMs: 25,
      subscribeReadyTimeoutMs: 5000,
      fetchImpl: async () => ({ status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ ticket: 'tkt-p' }) }),
      WebSocketImpl: FakeWs
    });
    try {
      watcher.start();
      await new Promise((r) => setTimeout(r, 10));
      const ws = sockets[0];
      ws.emit('message', { data: JSON.stringify({ _tag: 'Exit', requestId: ws.sent[0].id, exit: { _tag: 'Success', value: { environment: { environmentId: 'env-p' } } } }) });
      const subId = ws.sent[1].id;
      // Wait until Ping is sent, then send a Chunk (NOT a Pong!) -> socket MUST STILL time out and close!
      await new Promise((r) => setTimeout(r, 35));
      assert.ok(ws.sent.some((m) => m._tag === 'Ping'));
      ws.emit('message', { data: JSON.stringify({ _tag: 'Chunk', requestId: subId, values: [{ kind: 'snapshot', snapshot: { snapshotSequence: 1, projects: [], threads: [] } }] }) });
      await new Promise((r) => setTimeout(r, 45));
      assert.equal(ws.readyState, 3);
    } finally {
      watcher.stop();
    }

    // 3) P2 #17: subscribeReadyTimeoutMs forces reconnect when initial snapshot never arrives
    const readyStatuses = [];
    const readyWatcher = new T3EnvironmentWatcher({
      env: { label: 'SubTimeout', environmentId: 'env-st', baseUrl: 'https://st.example', token: 'tok-st' },
      stateStore: new BridgeStateStore(path.join(dir, 'state-st.json')),
      pingIntervalMs: 5000,
      pongTimeoutMs: 5000,
      subscribeReadyTimeoutMs: 50,
      fetchImpl: async () => ({ status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ ticket: 'tkt-st' }) }),
      WebSocketImpl: FakeWs,
      onStatus: (s) => readyStatuses.push(s)
    });
    try {
      readyWatcher.start();
      await new Promise((r) => setTimeout(r, 90));
      assert.ok(readyStatuses.some((s) => s.detail.includes('订阅初始化超时')));
    } finally {
      readyWatcher.stop();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('notification-format supports minimal, structured (style 3 inbox), and rich (redacted summary) modes', () => {
  const minimal = formatNotificationPayload({
    mode: 'minimal',
    kind: 'approval',
    environmentLabel: '奋斗的iMac Pro',
    projectTitle: 't3code-harmony',
    threadTitle: '实现鸿蒙原生推送'
  });
  assert.equal(minimal.title, '简码 · 等待审批');
  assert.equal(minimal.style, undefined);
  assert.equal(minimal.inboxContent, undefined);

  const structured = formatNotificationPayload({
    mode: 'structured',
    kind: 'approval',
    environmentLabel: '奋斗的iMac Pro',
    projectTitle: 't3code-harmony',
    threadTitle: '实现鸿蒙原生推送',
    branch: 'main',
    modelTitle: 'gemini-4-neon',
    pendingRequestKind: 'command'
  });
  assert.equal(structured.title, '命令审批 · t3code-harmony');
  assert.match(structured.body, /奋斗的iMac Pro/);
  assert.match(structured.body, /实现鸿蒙原生推送/);
  assert.equal(structured.style, 3);
  assert.equal(structured.inboxContent.length, 3);
  assert.match(structured.inboxContent[0], /^会话：/);
  assert.match(structured.inboxContent[1], /奋斗的iMac Pro \(main\)/);
  assert.match(structured.inboxContent[2], /gemini-4-neon/);

  const rich = formatNotificationPayload({
    mode: 'rich',
    kind: 'approval',
    environmentLabel: '奋斗的iMac Pro',
    projectTitle: 't3code-harmony',
    threadTitle: '实现鸿蒙原生推送',
    branch: 'main',
    modelTitle: 'gemini-4-neon',
    pendingRequestKind: 'command',
    richSummary: '执行 `git push` 时携带 Bearer eyJhbGciOiJSUzI1NiJ9.secret 和 https://x.test/cb?token=abc123'
  });
  assert.equal(rich.style, 3);
  assert.equal(rich.inboxContent.length, 3);
  assert.match(rich.inboxContent[1], /^请求：/);
  assert.ok(!rich.inboxContent[1].includes('eyJhbGciOiJSUzI1NiJ9'));
  assert.ok(!rich.inboxContent[1].includes('abc123'));
  assert.ok(rich.inboxContent[1].includes('[已脱敏]'));

  const redactedPem = sanitizeNotificationSnippet('-----BEGIN PRIVATE KEY-----\nMIIEv...\n-----END PRIVATE KEY----- sk-1234567890abcdef');
  assert.ok(!redactedPem.includes('MIIEv'));
  assert.ok(!redactedPem.includes('sk-1234567890abcdef'));

  const payload = buildPushKitPayload({
    tokens: ['tok-1'],
    environmentId: 'env-1',
    threadId: 'thread-1',
    kind: 'approval',
    title: rich.title,
    body: rich.body,
    style: rich.style,
    inboxContent: rich.inboxContent,
    badgeAddNum: 1
  });
  assert.equal(payload.payload.notification.style, 3);
  assert.deepEqual(payload.payload.notification.inboxContent, rich.inboxContent);
  assert.deepEqual(payload.payload.notification.badge, { addNum: 1 });

  // Invalid style/badge inputs are safely ignored so Push Kit never gets 80100003
  const safePayload = buildPushKitPayload({
    tokens: ['tok-1'],
    environmentId: 'env-1',
    threadId: 'thread-1',
    kind: 'completed',
    style: 3,
    inboxContent: [],
    badgeAddNum: 0
  });
  assert.equal(safePayload.payload.notification.style, undefined);
  assert.equal(safePayload.payload.notification.inboxContent, undefined);
  assert.equal(safePayload.payload.notification.badge, undefined);
});

test('extractRichSummaryFromThreadSnapshot & T3EnvironmentWatcher.fetchRichSummary read pending requests and interrupt stream', async () => {
  const approvalSnap = {
    kind: 'snapshot',
    snapshot: {
      runtimeRequests: [{ id: 'req-1', status: 'pending', kind: 'command' }],
      items: [
        { id: 'i-1', type: 'approval_request', requestId: 'req-1', prompt: 'npm run build && git push origin main' }
      ]
    }
  };
  assert.equal(
    extractRichSummaryFromThreadSnapshot(approvalSnap, 'approval', 'req-1'),
    'npm run build && git push origin main'
  );

  const inputSnap = {
    kind: 'snapshot',
    snapshot: {
      runtimeRequests: [{ id: 'req-2', status: 'pending', kind: 'user_input' }],
      items: [
        { id: 'i-2', type: 'user_input_request', requestId: 'req-2', questions: [{ header: '发布方式', question: '选择邀测还是正式版？' }] }
      ]
    }
  };
  assert.equal(
    extractRichSummaryFromThreadSnapshot(inputSnap, 'input', 'req-2'),
    '发布方式：选择邀测还是正式版？'
  );

  const secretSnap = {
    kind: 'snapshot',
    snapshot: {
      runtimeRequests: [{ id: 'req-3', status: 'pending', kind: 'secret' }],
      items: [
        { id: 'i-3', type: 'secret_request', requestId: 'req-3', label: 'DESKTOP-TC403OS 配对码' }
      ]
    }
  };
  assert.equal(
    extractRichSummaryFromThreadSnapshot(secretSnap, 'approval', 'req-3'),
    '需要输入凭据：DESKTOP-TC403OS 配对码'
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-rich-fetch-'));
  try {
    const sockets = [];
    class FakeWs {
      constructor() {
        this.readyState = 1;
        this.sent = [];
        this.listeners = new Map();
        sockets.push(this);
        queueMicrotask(() => this.emit('open', {}));
      }
      addEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      emit(type, ev) { for (const fn of this.listeners.get(type) || []) fn(ev); }
      send(data) { this.sent.push(JSON.parse(data)); }
      close() { this.readyState = 3; }
    }
    const watcher = new T3EnvironmentWatcher({
      env: { label: 'iMac', environmentId: 'env-r', baseUrl: 'https://r.example', token: 'tok-r' },
      stateStore: new BridgeStateStore(path.join(dir, 'state.json')),
      contentMode: 'rich',
      fetchImpl: async () => ({ status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ ticket: 'tkt-r' }) }),
      WebSocketImpl: FakeWs
    });
    try {
      watcher.start();
      await new Promise((r) => setTimeout(r, 15));
      const ws = sockets[0];
      ws.emit('message', { data: JSON.stringify({ _tag: 'Exit', requestId: ws.sent[0].id, exit: { _tag: 'Success', value: { environment: { environmentId: 'env-r' } } } }) });
      const shellSubId = ws.sent[1].id;
      ws.emit('message', { data: JSON.stringify({ _tag: 'Chunk', requestId: shellSubId, values: [{ kind: 'snapshot', snapshot: { snapshotSequence: 1, projects: [{ id: 'p-1', title: 't3code-harmony' }], threads: [] } }] }) });

      const summaryPromise = watcher.fetchRichSummary({ threadId: 't-99', kind: 'approval', eventId: 'req-1' }, 1000);
      await new Promise((r) => setTimeout(r, 10));
      const detailReq = ws.sent.find((m) => m.tag === 'orchestration.subscribeThread');
      assert.ok(detailReq);
      assert.equal(detailReq.payload.threadId, 't-99');
      ws.emit('message', { data: JSON.stringify({ _tag: 'Chunk', requestId: detailReq.id, values: [approvalSnap] }) });

      const summary = await summaryPromise;
      assert.equal(summary, 'npm run build && git push origin main');
      assert.ok(ws.sent.some((m) => m._tag === 'Interrupt' && m.requestId === detailReq.id));
    } finally {
      watcher.stop();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
