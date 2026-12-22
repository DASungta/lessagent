import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl, shellWireUrl, serverConfigWireUrl,
  hostPressureUrl, threadDeltaUrl, threadHandoffUrl, pastedSecretsUrl,
  agentToolsUrl, mcpGatewayUrl
} from './load-core.mjs';

const require = createRequire(import.meta.url);
const deveco = process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents';
const ts = require(deveco + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');

const clientOriginal = await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8');
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const cloudUrl = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  (await readFile(new URL('../entry/src/main/ets/protocol/Cloud.ts', import.meta.url), 'utf8'))
    .replace("import { url } from '@kit.ArkTS';",
      'const url = { URL: class extends URL { get params() { return this.searchParams; } }, URLParams: URLSearchParams };')
    .replace("'./Wire'", JSON.stringify(wireUrl)),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText).toString('base64');
const devicePreviewUrl = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  await readFile(new URL('../entry/src/main/ets/protocol/DevicePreview.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText).toString('base64');
const markdownMediaCacheUrl = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  (await readFile(new URL('../entry/src/main/ets/services/MarkdownMediaCache.ets', import.meta.url), 'utf8'))
    .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl)),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText).toString('base64');
const worktreeSettingsUrl = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
    .replace("'./Wire'", JSON.stringify(wireUrl)),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText).toString('base64');

const serverConfigWire = await import(serverConfigWireUrl);
let seq = 0;

async function setupClient(options = {}) {
  const frames = [];
  const socketUrls = [];
  const sockets = [];
  let configReqId = '';
  let shellReqId = '';
  let threadReqId = '';

  const kit = {
    util: {
      generateRandomUUID: () => 'p2-' + String(++seq),
      TextDecoder: {
        create: (enc, opts) => {
          const dec = new TextDecoder(enc || 'utf-8', opts);
          return { decodeToString: (bytes, decodeOpts) => dec.decode(bytes, decodeOpts) };
        }
      }
    },
    http: {
      RequestMethod: { GET: 'GET', POST: 'POST' },
      HttpDataType: { STRING: 'string', ARRAY_BUFFER: 'arraybuffer' },
      createHttp: () => ({
        request: async (url) => {
          let value = { ticket: 'TICKET_P2' };
          if (url.endsWith('/.well-known/t3/environment')) {
            value = {
              environmentId: options.environmentId || 'env-p2',
              label: 'Phase 2 Env',
              serverVersion: '0.2.0',
              orchestrationProtocolVersion: 2,
              capabilities: options.descriptorCapabilities || {}
            };
          } else if (url.endsWith('/oauth/token')) {
            value = { access_token: 'TOK_P2', token_type: 'Bearer', expires_in: 3600 };
          } else if (url.endsWith('/api/auth/session')) {
            value = {
              authenticated: true,
              permissions: options.permissions || [
                'orchestration:read',
                'orchestration:operate',
                'terminal:read',
                'terminal:operate'
              ]
            };
          }
          return { responseCode: 200, result: JSON.stringify(value) };
        },
        destroy: () => {}
      })
    },
    webSocket: {
      createWebSocket: () => {
        const listeners = {};
        const sock = {
          on: (type, cb) => { listeners[type] = cb; },
          close: async () => true,
          connect: async (url) => {
            socketUrls.push(url);
            queueMicrotask(() => listeners.open?.({ code: 0 }, {}));
            return true;
          },
          emit: (value) => listeners.message?.({ code: 0 }, JSON.stringify(value)),
          send: async (raw) => {
            const frame = JSON.parse(raw);
            frames.push(frame);
            if (frame._tag !== 'Request') return true;
            queueMicrotask(() => {
              if (options.onRequest && options.onRequest(frame, sock) === 'handled') return;
              if (frame.tag === 'subscribeServerConfig') {
                configReqId = frame.id;
                const initialEvent = options.initialConfigEvent
                  ? (typeof options.initialConfigEvent === 'function'
                    ? options.initialConfigEvent(frame)
                    : options.initialConfigEvent)
                  : {
                    version: 1,
                    type: 'snapshot',
                    config: {
                      environment: {
                        environmentId: options.environmentId || 'env-p2',
                        capabilities: options.capabilities || { threadForceStop: true }
                      },
                      providers: [],
                      settings: options.settings || {}
                    }
                  };
                sock.emit({ _tag: 'Chunk', requestId: frame.id, values: [initialEvent] });
              } else if (frame.tag === 'orchestration.subscribeShell') {
                shellReqId = frame.id;
                if (options.initialShellFrames) {
                  sock.emit({ _tag: 'Chunk', requestId: frame.id, values: options.initialShellFrames });
                } else {
                  sock.emit({
                    _tag: 'Chunk',
                    requestId: frame.id,
                    values: [{ kind: 'snapshot', snapshotSequence: 1, projects: [], threads: [] }]
                  });
                }
              } else if (frame.tag === 'orchestration.subscribeThread') {
                threadReqId = frame.id;
              }
            });
            return true;
          }
        };
        sockets.push(sock);
        return sock;
      }
    },
    dpopSigner: undefined
  };

  globalThis.__nativeKit = kit;
  const source = clientOriginal
    .replace("import { http, webSocket } from '@kit.NetworkKit';", 'const { http, webSocket } = globalThis.__nativeKit;')
    .replace("import { util } from '@kit.ArkTS';", 'const { util } = globalThis.__nativeKit;')
    .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
    .replace("import { dpopSigner } from './Dpop';", 'const { dpopSigner } = globalThis.__nativeKit;')
    .replace("import { withDirectProxyPolicy } from './DirectHttpPolicy';", 'const withDirectProxyPolicy = (target, options) => { if (shouldBypassSystemProxy(target)) options.usingProxy = false; return options; };')
    .replace("'../protocol/DevicePreview'", JSON.stringify(devicePreviewUrl))
    .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
    .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
    .replace("'../protocol/Core'", JSON.stringify(coreUrl))
    .replace("'../protocol/Cloud'", JSON.stringify(cloudUrl))
    .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
    .replace("'../protocol/ThreadRepositories'", JSON.stringify(threadRepositoriesUrl))
    .replace("'../protocol/LinkedThread'", JSON.stringify(linkedThreadUrl))
    .replace("'../protocol/LinkBatch'", JSON.stringify(linkBatchUrl))
    .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
    .replace("'../protocol/FloatingStatus'", JSON.stringify(floatingStatusUrl))
    .replace("'../protocol/Files'", JSON.stringify(filesUrl))
    .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
    .replace("'./MarkdownMediaCache'", JSON.stringify(markdownMediaCacheUrl))
    .replace("'../protocol/WorktreeSettings'", JSON.stringify(worktreeSettingsUrl))
    .replace("'../protocol/HtmlRender'", JSON.stringify(htmlRenderUrl))
    .replace("'../protocol/ServerClock'", JSON.stringify(serverClockUrl))
    .replace("'../protocol/AgentFeedback'", JSON.stringify(agentFeedbackUrl))
    .replace("'../protocol/FilePreview'", JSON.stringify(filePreviewUrl))
    .replace("'../protocol/McpApp'", JSON.stringify(mcpAppUrl))
    .replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
    .replace("'../protocol/R5'", JSON.stringify(r5Url))
    .replace("'../protocol/R4'", JSON.stringify(r4Url))
    .replace("'../protocol/Mentions'", JSON.stringify(mentionsUrl))
    .replace("'../protocol/Issues'", JSON.stringify(issuesUrl))
    .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl))
    .replace("'../protocol/Capabilities'", JSON.stringify(capabilitiesUrl))
    .replace("'../protocol/RpcPermissions'", JSON.stringify(rpcPermissionsUrl))
    .replace("'../protocol/ShellWire'", JSON.stringify(shellWireUrl))
    .replace("'../protocol/ServerConfigWire'", JSON.stringify(serverConfigWireUrl))
    .replace("'../protocol/HostPressure'", JSON.stringify(hostPressureUrl))
    .replace("'../protocol/ThreadDelta'", JSON.stringify(threadDeltaUrl))
    .replace("'../protocol/ThreadHandoff'", JSON.stringify(threadHandoffUrl))
    .replace("'../protocol/PastedSecrets'", JSON.stringify(pastedSecretsUrl))
    .replace("'../protocol/AgentTools'", JSON.stringify(agentToolsUrl))
    .replace("'../protocol/McpGateway'", JSON.stringify(mcpGatewayUrl));

  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const { T3Client } = await import(
    'data:text/javascript;base64,' + Buffer.from(compiled + '\n// p2-' + (++seq)).toString('base64')
  );
  return {
    client: new T3Client(),
    frames,
    socketUrls,
    socket: () => sockets[sockets.length - 1],
    configReqId: () => configReqId,
    shellReqId: () => shellReqId,
    threadReqId: () => threadReqId
  };
}

async function flush() {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

test('Phase 2 WS ackWindow negotiates clamped URL param, batches normal stream Acks, and forces 1-for-1 Ack on terminal.attach/observe', async () => {
  const ctx = await setupClient({ descriptorCapabilities: { wsAckWindow: 99 } });
  try {
    await ctx.client.connect('https://env.p2.test', 'code');
    await flush();
    assert.equal(ctx.socketUrls.length, 1);
    const parsedUrl = new URL(ctx.socketUrls[0]);
    assert.equal(parsedUrl.searchParams.get('ackWindow'), '4');

    // Watch a thread -> 3 chunks should NOT ack yet; 4th chunk sends 1 Ack
    await ctx.client.watch('th-ack');
    await flush();
    const tid = ctx.threadReqId();
    const acksFor = (id) => ctx.frames.filter((f) => f._tag === 'Ack' && f.requestId === id).length;

    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: tid,
      values: [{
        kind: 'snapshot',
        snapshotSequence: 1,
        projection: {
          thread: { id: 'th-ack', title: 'Ack Test' },
          messages: [{ id: 'm1', role: 'assistant', text: 'A', streaming: true, runId: 'r1' }],
          visibleTurnItems: [{ item: { id: 'ti1', type: 'assistant_message', messageId: 'm1', text: 'A', streaming: true, status: 'running', runId: 'r1' }, visibility: 'visible' }]
        }
      }]
    });
    ctx.socket().emit({ _tag: 'Chunk', requestId: tid, values: [{ kind: 'synchronized', sequence: 1 }] });
    ctx.socket().emit({ _tag: 'Chunk', requestId: tid, values: [{ kind: 'text-delta', sequence: 2, target: 'message', id: 'm1', mirrorItemId: 'ti1', offset: 1, chunk: 'B', occurredAt: '2026-10-01T00:00:01.000Z' }] });
    assert.equal(acksFor(tid), 0, 'first 3 chunks must wait for ackWindow=4');

    ctx.socket().emit({ _tag: 'Chunk', requestId: tid, values: [{ kind: 'text-delta', sequence: 3, target: 'message', id: 'm1', mirrorItemId: 'ti1', offset: 2, chunk: 'C', occurredAt: '2026-10-01T00:00:02.000Z' }] });
    assert.equal(acksFor(tid), 1, '4th chunk must flush 1 batched Ack');

    // terminal.attach & terminal.observe MUST force ackWindow=1 (immediate 1-for-1 Ack)
    const stopAttach = ctx.client.attachTerminal({ sessionId: 'term-1' }, () => {}, () => {}, false);
    const stopObserve = ctx.client.attachTerminal({ sessionId: 'term-2' }, () => {}, () => {}, true);
    await flush();
    const attachReq = ctx.frames.find((f) => f.tag === 'terminal.attach');
    const observeReq = ctx.frames.find((f) => f.tag === 'terminal.observe');
    assert.ok(attachReq && observeReq);

    ctx.socket().emit({ _tag: 'Chunk', requestId: attachReq.id, values: [{ type: 'output', data: 'hi' }] });
    ctx.socket().emit({ _tag: 'Chunk', requestId: observeReq.id, values: [{ type: 'output', data: 'obs' }] });
    assert.equal(acksFor(attachReq.id), 1, 'terminal.attach must Ack 1-for-1');
    assert.equal(acksFor(observeReq.id), 1, 'terminal.observe must Ack 1-for-1');
    stopAttach();
    stopObserve();
  } finally {
    ctx.client.disconnect();
  }
});

test('Phase 2 ServerConfig compactSnapshot, settingsPatched, discoveryUpdated, checkStampsUpdated, hostPressureUpdated, and snapshotUnchanged reconnect', async () => {
  const baseConfig = {
    environment: { environmentId: 'env-p2', capabilities: { threadForceStop: true } },
    providers: [{
      instanceId: 'codex',
      driver: 'codex',
      enabled: true,
      installed: true,
      status: 'ready',
      checkedAt: '2026-10-01T00:00:00.000Z',
      models: [{ slug: 'gpt-5', name: 'GPT-5', optionProfileId: 'prof-1' }]
    }],
    modelCapabilityProfiles: {
      'prof-1': { reasoningEffortLevels: [{ value: 'high', label: 'High' }] }
    },
    settings: { addProjectBaseDirectory: '/base', ghqCloneLayout: false }
  };
  let connectCount = 0;
  const ctx = await setupClient({
    initialConfigEvent: (frame) => {
      connectCount++;
      if (connectCount === 1) {
        return { version: 1, type: 'compactSnapshot', config: baseConfig };
      }
      assert.ok(frame.payload.knownConfigDigest, 'reconnect must send knownConfigDigest');
      return {
        version: 1,
        type: 'snapshotUnchanged',
        serverTime: '2026-10-02T00:00:00.000Z',
        providerCheckStamps: [{ instanceId: 'codex', checkedAt: '2026-10-02T00:00:00.000Z' }]
      };
    }
  });
  try {
    await ctx.client.connect('https://env.p2.test', 'code');
    await flush();
    assert.equal(ctx.client.ready, true);
    assert.equal(ctx.client.models.length, 1);
    assert.equal(ctx.client.models[0].model, 'gpt-5');

    // settingsPatched updates nested/top-level settings (upstream wire format: payload.set / payload.unset)
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: ctx.configReqId(),
      values: [{
        version: 1,
        type: 'settingsPatched',
        payload: { set: { addProjectBaseDirectory: '/patched', ghqCloneLayout: true } }
      }]
    });
    assert.equal(ctx.client.addProjectBaseDirectory, '/patched');
    assert.equal(ctx.client.ghqCloneLayout, true);

    // discoveryUpdated + checkStampsUpdated + hostPressureUpdated
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: ctx.configReqId(),
      values: [
        { version: 1, type: 'discoveryUpdated', payload: { availableEditors: ['vscode'] } },
        { version: 1, type: 'checkStampsUpdated', payload: { providers: [{ instanceId: 'codex', checkedAt: '2026-10-01T01:00:00.000Z' }] } },
        {
          version: 1,
          type: 'hostPressureUpdated',
          payload: {
            memory: 'severe',
            cpu: 'none',
            io: 'none',
            disk: 'none',
            diskFreeBytes: 1024,
            heaviestAgents: [{ threadId: 'th-1', agent: 'codex', memoryBytes: 512, cpuCores: 1.5 }],
            severeSince: { memory: 1700000000000 }
          }
        }
      ]
    });
    assert.deepEqual(ctx.client.config.availableEditors, ['vscode']);
    assert.equal(ctx.client.hostPressure?.memory, 'severe');

    // Disconnect clears transient hostPressure, reconnect accepts snapshotUnchanged without resurrecting stale hostPressure
    ctx.client.disconnect();
    assert.equal(ctx.client.hostPressure, undefined);

    await ctx.client.connect('https://env.p2.test', 'code');
    await flush();
    assert.equal(ctx.client.ready, true);
    assert.equal(ctx.client.hostPressure, undefined, 'snapshotUnchanged must not restore stale hostPressure');
    assert.equal(ctx.client.config.providers[0].checkedAt, '2026-10-02T00:00:00.000Z');
  } finally {
    ctx.client.disconnect();
  }
});

test('Phase 2 ShellWire compact snapshot + cursor + thread.patched + missing-base resync + 2-error degradation', async () => {
  const compactSnapshot = {
    kind: 'snapshot',
    compactShell: true,
    ids: ['proj-a', 'codex-1', 'gpt-5'],
    snapshot: {
      snapshotSequence: 5,
      projects: [{ id: 0, title: 'Alpha', workspaceRoot: '/srv/alpha' }],
      threads: [{
        id: 'th-1',
        projectId: 0,
        title: 'Initial',
        providerInstanceId: 1,
        modelSelection: { instanceId: 1, model: 2 },
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z'
      }]
    }
  };
  let shellSubCount = 0;
  const ctx = await setupClient({
    onRequest(frame, sock) {
      if (frame.tag !== 'orchestration.subscribeShell') return;
      shellSubCount++;
      sock.emit({ _tag: 'Chunk', requestId: frame.id, values: [compactSnapshot] });
      return 'handled';
    }
  });
  try {
    await ctx.client.connect('https://env.p2.test', 'code');
    await flush();
    assert.equal(ctx.client.shell.projects.length, 1);
    assert.equal(ctx.client.shell.projects[0].id, 'proj-a');
    assert.equal(ctx.client.shell.threads.length, 1);
    assert.equal(ctx.client.shell.threads[0].label, 'Initial');

    const firstShellSub = ctx.frames.find((f) => f.tag === 'orchestration.subscribeShell');
    assert.equal(firstShellSub.payload.compactShell, true);
    assert.equal(firstShellSub.payload.compactIds, true);
    assert.equal(firstShellSub.payload.acceptShellDeltas, true);

    // cursor + thread.patched
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: firstShellSub.id,
      values: [
        { kind: 'cursor', sequence: 6 },
        { kind: 'thread.patched', sequence: 7, location: 'active', threadId: 'th-1', patch: { title: 'Patched Title' } }
      ]
    });
    assert.equal(ctx.client.shell.cursor, 7);
    assert.equal(ctx.client.shell.threads[0].label, 'Patched Title');

    // thread.patched for missing base triggers resync (scheduled after retry delay, still compact)
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: firstShellSub.id,
      values: [{ kind: 'thread.patched', sequence: 8, location: 'active', threadId: 'th-missing', patch: { title: 'Ghost' } }]
    });
    await new Promise((r) => setTimeout(r, 320));
    await flush();
    assert.equal(shellSubCount, 2);

    // Two ShellWireDecodeError frames degrade compactShell/compactIds/acceptShellDeltas
    const sub2 = ctx.frames.filter((f) => f.tag === 'orchestration.subscribeShell').at(-1);
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: sub2.id,
      values: [{ kind: 'snapshot', ids: ['only-0'], snapshot: { snapshotSequence: 9, projects: [{ id: 99, title: 'Bad' }], threads: [] } }]
    });
    await new Promise((r) => setTimeout(r, 320));
    await flush();
    const sub3 = ctx.frames.filter((f) => f.tag === 'orchestration.subscribeShell').at(-1);
    assert.equal(sub3.payload.compactShell, true, 'first decode error keeps compact enabled');

    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: sub3.id,
      values: [{ kind: 'snapshot', ids: ['only-0'], snapshot: { snapshotSequence: 10, projects: [{ id: 99, title: 'Bad2' }], threads: [] } }]
    });
    await new Promise((r) => setTimeout(r, 600));
    await flush();
    const sub4 = ctx.frames.filter((f) => f.tag === 'orchestration.subscribeShell').at(-1);
    assert.equal(sub4.payload.compactShell, undefined, '2nd decode error degrades compactShell');
    assert.equal(sub4.payload.compactIds, undefined, '2nd decode error degrades compactIds');
    assert.equal(sub4.payload.acceptShellDeltas, undefined, '2nd decode error degrades acceptShellDeltas');
  } finally {
    ctx.client.disconnect();
  }
});

test('Phase 2 ThreadDelta streams message/item/plan deltas, preserves hidden messages, and degrades after 2 mismatches', async () => {
  const ctx = await setupClient();
  try {
    await ctx.client.connect('https://env.p2.test', 'code');
    await flush();
    await ctx.client.watch('th-delta');
    await flush();

    const sub1 = ctx.frames.filter((f) => f.tag === 'orchestration.subscribeThread').at(-1);
    assert.equal(sub1.payload.acceptTextDeltas, true);

    const emitSnapshot = (reqId) => {
      ctx.socket().emit({
        _tag: 'Chunk',
        requestId: reqId,
        values: [{
          kind: 'snapshot',
          snapshotSequence: 10,
          projection: {
            thread: { id: 'th-delta', title: 'Delta' },
            runs: [
              { id: 'r1', status: 'running' },
              { id: 'r-hidden', status: 'queued' }
            ],
            messages: [
              { id: 'm-vis', threadId: 'th-delta', role: 'assistant', text: 'Hel', streaming: true, runId: 'r1' },
              { id: 'm-hid', threadId: 'th-delta', role: 'assistant', text: 'Sec', streaming: true, runId: 'r-hidden' }
            ],
            visibleTurnItems: [
              { item: { id: 'ti-vis', type: 'assistant_message', messageId: 'm-vis', text: 'Hel', streaming: true, status: 'running', runId: 'r1' }, visibility: 'visible' },
              { item: { id: 'ti-reason', type: 'reasoning', text: 'Think', streaming: true, status: 'running', runId: 'r1' }, visibility: 'visible' }
            ],
            plans: [{ id: 'p1', kind: 'proposed_plan', status: 'draft', markdown: '# Plan\n', runId: 'r1' }]
          }
        }]
      });
    };
    emitSnapshot(sub1.id);

    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: sub1.id,
      values: [
        { kind: 'text-delta', sequence: 11, target: 'message', id: 'm-vis', mirrorItemId: 'ti-vis', offset: 3, chunk: 'lo', done: true, occurredAt: '2026-10-01T00:00:01.000Z' },
        { kind: 'text-delta', sequence: 12, target: 'message', id: 'm-hid', offset: 3, chunk: 'ret', occurredAt: '2026-10-01T00:00:02.000Z' },
        { kind: 'text-delta', sequence: 13, target: 'turn-item', id: 'ti-reason', offset: 5, chunk: 'ing...', occurredAt: '2026-10-01T00:00:03.000Z' },
        { kind: 'text-delta', sequence: 14, target: 'plan', id: 'p1', offset: 7, chunk: '- step 1', occurredAt: '2026-10-01T00:00:04.000Z' }
      ]
    });

    assert.equal(ctx.client.thread.messages.find((m) => m.id === 'm-vis')?.text, 'Hello');
    assert.equal(ctx.client.thread.messages.find((m) => m.id === 'm-vis')?.streaming, false);
    assert.equal(ctx.client.thread.messages.some((m) => m.id === 'm-hid'), false, 'hidden message must not leak into visible messages');
    assert.equal(ctx.client.thread.items.find((i) => i.id === 'ti-reason')?.text, 'Thinking...');
    assert.equal(ctx.client.thread.plans.find((p) => p.id === 'p1')?.markdown, '# Plan\n- step 1');

    // Trigger 2 mismatches -> 3rd subscribeThread drops acceptTextDeltas
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: sub1.id,
      values: [{ kind: 'text-delta', sequence: 15, target: 'message', id: 'm-vis', offset: 999, chunk: '!', occurredAt: '2026-10-01T00:00:05.000Z' }]
    });
    await flush();
    const sub2 = ctx.frames.filter((f) => f.tag === 'orchestration.subscribeThread').at(-1);
    assert.equal(sub2.payload.acceptTextDeltas, true, '1st mismatch retries with acceptTextDeltas');
    emitSnapshot(sub2.id);

    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: sub2.id,
      values: [{ kind: 'text-delta', sequence: 16, target: 'message', id: 'm-vis', offset: 999, chunk: '!', occurredAt: '2026-10-01T00:00:06.000Z' }]
    });
    await flush();
    const sub3 = ctx.frames.filter((f) => f.tag === 'orchestration.subscribeThread').at(-1);
    assert.equal(sub3.payload.acceptTextDeltas, undefined, '2nd mismatch must degrade acceptTextDeltas');
  } finally {
    ctx.client.disconnect();
  }
});

test('Phase 2 watchVcsSummary sends omitWorkingTreeFiles and watchPullRequestRefreshes sends scoped:true and cancels cleanly', async () => {
  const ctx = await setupClient();
  try {
    await ctx.client.connect('https://env.p2.test', 'code');
    await flush();

    const vcsUpdates = [];
    const prEvents = [];
    const stopVcs = ctx.client.watchVcsSummary('/srv/repo', (v) => vcsUpdates.push(v));
    const stopPr = ctx.client.watchPullRequestRefreshes((e) => prEvents.push(e), true);
    await flush();

    const vcsReq = ctx.frames.find((f) => f.tag === 'subscribeVcsStatus');
    const prReq = ctx.frames.find((f) => f.tag === 'pullRequests.subscribeRefreshes');
    assert.ok(vcsReq && prReq);
    assert.equal(vcsReq.payload.omitWorkingTreeFiles, true);
    assert.equal(prReq.payload.scoped, true);

    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: vcsReq.id,
      values: [{
        branch: 'main',
        headSha: 'abc123',
        workingTree: { filesOmitted: true, fileCount: 3, filesDigest: 'dig-1', insertions: 5, deletions: 2 }
      }]
    });
    ctx.socket().emit({
      _tag: 'Chunk',
      requestId: prReq.id,
      values: [{ type: 'refreshed', scopes: [{ host: 'github.com', repository: 'org/repo' }] }]
    });
    assert.equal(vcsUpdates.length, 1);
    assert.equal(vcsUpdates[0].headSha, 'abc123');
    assert.equal(vcsUpdates[0].filesOmitted, true);
    assert.equal(prEvents.length, 1);

    stopVcs();
    stopPr();
    assert.ok(ctx.frames.some((f) => f._tag === 'Interrupt' && f.requestId === vcsReq.id));
    assert.ok(ctx.frames.some((f) => f._tag === 'Interrupt' && f.requestId === prReq.id));
  } finally {
    ctx.client.disconnect();
  }
});
