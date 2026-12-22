import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  compile, data,
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl, shellWireUrl, serverConfigWireUrl,
  hostPressureUrl, threadDeltaUrl, threadHandoffUrl, pastedSecretsUrl,
  agentToolsUrl, mcpGatewayUrl
} from './load-core.mjs';
import { workspaceUrl } from './load-workspace.mjs';

const require = createRequire(import.meta.url);
const deveco = process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents';
const ts = require(deveco + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');

const clientOriginal = await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8');
const wire = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hosts = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const cloud = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  (await readFile(new URL('../entry/src/main/ets/protocol/Cloud.ts', import.meta.url), 'utf8'))
    .replace("import { url } from '@kit.ArkTS';",
      'const url = { URL: class extends URL { get params() { return this.searchParams; } }, URLParams: URLSearchParams };')
    .replace("'./Wire'", JSON.stringify(wire)),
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
    .replace("'./Wire'", JSON.stringify(wire)),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText).toString('base64');

const P = await import(projectsUrl);
let seq = 0;
globalThis.__workspaceKit = { util: { generateRandomUUID: () => 'ws-' + (++seq) } };
const { WorkspaceActions } = await import(workspaceUrl);

let clientInstanceSeq = 0;

async function setupClient(options = {}) {
  const frames = [];
  const kit = {
    util: {
      generateRandomUUID: () => '11111111-2222-4333-8444-' + String(++clientInstanceSeq).padStart(12, '0'),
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
      createHttp: () => {
        const listeners = new Map();
        return {
          on: (event, fn) => { listeners.set(event, fn); },
          off: (event) => { listeners.delete(event); },
          requestInStream: async (url, reqOptions) => {
            if (typeof options.onRequestInStream === 'function') {
              return options.onRequestInStream(url, reqOptions, listeners);
            }
            return 200;
          },
          request: async (url) => {
          if (url.endsWith('/.well-known/t3/environment')) {
            return {
              responseCode: 200,
              result: JSON.stringify({
                environmentId: 'env-1',
                label: 'Test',
                serverVersion: '1.0.0',
                orchestrationProtocolVersion: 2,
                capabilities: options.capabilities ?? { peerLinks: true, peerLinkPairingCodes: true }
              })
            };
          }
          if (url.endsWith('/oauth/token')) {
            return { responseCode: 200, result: JSON.stringify({ access_token: 'SYNTHETIC_TOKEN', token_type: 'Bearer', expires_in: 3600 }) };
          }
          if (url.endsWith('/api/auth/bootstrap')) {
            return { responseCode: 200, result: JSON.stringify({ token: 'TOK', expiresAt: new Date(Date.now() + 600000).toISOString() }) };
          }
          if (url.endsWith('/api/auth/ws-ticket')) {
            return { responseCode: 200, result: JSON.stringify({ ticket: 'TICKET' }) };
          }
          if (url.endsWith('/api/auth/session')) {
            return {
              responseCode: 200,
              result: JSON.stringify(options.sessionState ?? {
                authenticated: true,
                permissions: ['orchestration:read', 'orchestration:operate', 'filesystem:read', 'filesystem:write']
              })
            };
          }
          return { responseCode: 200, result: JSON.stringify({ ticket: 'SYNTHETIC_TICKET' }) };
        },
        destroy: () => {}
        };
      }
    },
    webSocket: {
      createWebSocket: () => {
        const listeners = {};
        const sock = {
          on: (type, cb) => { listeners[type] = cb; },
          close: async () => true,
          connect: async () => { queueMicrotask(() => listeners.open?.({ code: 0 }, {})); return true; },
          emit: (msg) => listeners.message?.({ code: 0 }, JSON.stringify(msg)),
          send: async (raw) => {
            const frame = JSON.parse(raw);
            frames.push(frame);
            if (frame._tag !== 'Request') return true;
            queueMicrotask(() => {
              const configPayload = {
                environment: {
                  environmentId: 'env-1',
                  capabilities: options.capabilities ?? { peerLinks: true, peerLinkPairingCodes: true },
                  platform: { os: options.os ?? 'darwin' }
                },
                providers: [],
                settings: options.settings ?? {},
                ...(options.managedPolicy ? { managedPolicy: options.managedPolicy } : {})
              };
              if (options.onRequest && options.onRequest(frame, sock) === 'handled') return;
              if (frame.tag === 'subscribeServerConfig') {
                sock.emit({ _tag: 'Chunk', requestId: frame.id, values: [{ version: 1, type: 'snapshot', config: configPayload }] });
              } else if (frame.tag === 'server.getConfig') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: configPayload } });
              } else if (frame.tag === 'orchestration.subscribeShell') {
                sock.emit({
                  _tag: 'Chunk',
                  requestId: frame.id,
                  values: [{
                    kind: 'snapshot',
                    snapshot: {
                      snapshotSequence: 42,
                      projects: options.shellProjects ?? [],
                      threads: options.shellThreads ?? []
                    }
                  }]
                });
              } else if (frame.tag === 'orchestration.subscribeThread') {
                sock.emit({
                  _tag: 'Chunk',
                  requestId: frame.id,
                  values: [{
                    kind: 'snapshot',
                    snapshotSequence: 10,
                    projection: {
                      thread: {
                        id: frame.payload.threadId,
                        projectId: 'p1',
                        title: 'T',
                        status: 'idle',
                        worktreePath: options.worktreePath ?? '/repo/dir ',
                        createdAt: '2026-01-01T00:00:00.000Z',
                        updatedAt: '2026-01-01T00:00:00.000Z'
                      },
                      messages: [],
                      turnItems: [],
                      runs: [],
                      runtimeRequests: []
                    }
                  }]
                });
              } else {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: {} } });
              }
            });
            return true;
          }
        };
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
    .replace("'../protocol/Wire'", JSON.stringify(wire))
    .replace("'../protocol/Hosts'", JSON.stringify(hosts))
    .replace("'../protocol/Core'", JSON.stringify(coreUrl))
    .replace("'../protocol/Cloud'", JSON.stringify(cloud))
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
    'data:text/javascript;base64,' + Buffer.from(compiled + '\n// 8a-' + (++clientInstanceSeq)).toString('base64')
  );
  return { client: new T3Client(), frames };
}

test('P0-01: new server omitting linkedEnvironmentsEnabled enables peer links unless policy disables it', async () => {
  const allowed = await setupClient({ capabilities: { peerLinks: true }, settings: {} });
  try {
    await allowed.client.connect('https://env.test', 'code');
    await new Promise(setImmediate);
    assert.equal(allowed.client.linkedEnvironmentsEnabled(), true);
  } finally {
    allowed.client.disconnect();
  }

  const policyBlocked = await setupClient({
    capabilities: { peerLinks: true },
    settings: {},
    managedPolicy: { limits: { linkedEnvironments: false } }
  });
  try {
    await policyBlocked.client.connect('https://env.test', 'code');
    await new Promise(setImmediate);
    assert.equal(policyBlocked.client.linkedEnvironmentsEnabled(), false);
  } finally {
    policyBlocked.client.disconnect();
  }
});

test('P0-03: mcpAppAssetDocument sends mcpAppDocumentId and returns documentProof', async () => {
  const { client, frames } = await setupClient({
    onRequest(frame, sock) {
      if (frame.tag === 'assets.createUrl') {
        sock.emit({
          _tag: 'Exit',
          requestId: frame.id,
          exit: {
            _tag: 'Success',
            value: {
              relativeUrl: '/api/assets/tok/app.html',
              expiresAt: Date.now() + 60000,
              mcpAppDocumentProof: 'proof-abc-123'
            }
          }
        });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    const docId = '11111111-2222-4333-8444-555555555555';
    const res = await client.mcpAppAssetDocument({
      attachmentId: 'att-1',
      server: 'srv',
      tool: 'view',
      resourceUri: 'ui://srv/view',
      title: 'View'
    }, docId);
    assert.equal(res.url, 'https://env.test/api/assets/tok/app.html');
    assert.equal(res.documentProof, 'proof-abc-123');
    const req = frames.find((f) => f.tag === 'assets.createUrl');
    assert.equal(req.payload.resource.mcpAppDocumentId, docId);
  } finally {
    client.disconnect();
  }
});

test('P0-05: gitAction forwards expectedBranch and publishHost handles host, null, and legacy unsupported', async () => {
  let hostMode = 'host';
  const { client, frames } = await setupClient({
    sessionState: { authenticated: true, permissions: ['source-control:write', 'orchestration:read'] },
    onRequest(frame, sock) {
      if (frame.tag === 'git.runStackedAction') {
        sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { push: { status: 'pushed' } } } });
        return 'handled';
      }
      if (frame.tag === 'sourceControl.publishHost') {
        if (hostMode === 'host') {
          sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { host: 'gitlab.corp.test' } } });
        } else if (hostMode === 'null') {
          sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { host: null } } });
        } else {
          sock.emit({
            _tag: 'Exit',
            requestId: frame.id,
            exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { message: 'unknown method: sourceControl.publishHost' } } }
          });
        }
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise(setImmediate);
    await client.gitAction('/repo/dir ', 'push', '', false, [], () => {}, 'main');
    const gitReq = frames.find((f) => f.tag === 'git.runStackedAction');
    assert.equal(gitReq.payload.cwd, '/repo/dir ');
    assert.equal(gitReq.payload.expectedBranch, 'main');

    assert.deepEqual(await client.publishHost('/repo/dir ', 'gitlab'), { supported: true, host: 'gitlab.corp.test' });
    hostMode = 'null';
    assert.deepEqual(await client.publishHost('/repo/dir ', 'github'), { supported: true, host: null });
    hostMode = 'unsupported';
    assert.deepEqual(await client.publishHost('/repo/dir ', 'gitlab'), { supported: false, host: null });
  } finally {
    client.disconnect();
  }
});

test('P0-06 & P0-12: writeWorkspaceFile uses filesystem:write, supports >512 paths, threadCwd preserves trailing spaces, guestShare enforces compound scopes', async () => {
  const deepRelPath = 'a/'.repeat(300) + 'plan.md';
  const { client, frames } = await setupClient({
    worktreePath: '/repo/dir ',
    sessionState: {
      authenticated: true,
      permissions: ['orchestration:read', 'filesystem:read', 'filesystem:write']
    },
    onRequest(frame, sock) {
      if (frame.tag === 'projects.writeFile') {
        sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { relativePath: frame.payload.relativePath } } });
        return 'handled';
      }
      if (frame.tag === 'filesystem.getMetadata') {
        sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { entries: [{ kind: 'file', byteLength: 10 }] } } });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await client.watch('t1');
    await new Promise(setImmediate);
    assert.equal(client.threadCwd(), '/repo/dir ');
    assert.equal(client.canWriteSourceControl(), false);
    assert.equal(client.canWriteFiles(), true);

    const written = await client.writeWorkspaceFile('/repo/dir ', deepRelPath, '# Plan\n');
    assert.equal(written, deepRelPath);
    const writeReq = frames.find((f) => f.tag === 'projects.writeFile');
    assert.equal(writeReq.payload.cwd, '/repo/dir ');
    assert.equal(writeReq.payload.relativePath, deepRelPath);

    const deepMeta = await client.fileMetadata('/repo/' + 'd/'.repeat(300) + 'file.txt');
    assert.equal(deepMeta?.kind, 'file');

    // guestShare.create requires access:write + orchestration:read
    await assert.rejects(client.createGuestShare(), /权限/);
  } finally {
    client.disconnect();
  }

  // Denied when source-control:write is present but filesystem:write is absent
  const noFsWrite = await setupClient({
    sessionState: {
      authenticated: true,
      permissions: ['source-control:write', 'orchestration:read']
    }
  });
  try {
    await noFsWrite.client.connect('https://env.test', 'code');
    await new Promise(setImmediate);
    assert.equal(noFsWrite.client.canWriteSourceControl(), true);
    assert.equal(noFsWrite.client.canWriteFiles(), false);
    await assert.rejects(noFsWrite.client.writeWorkspaceFile('/repo', 'plan.md', 'x'), /权限/);
  } finally {
    noFsWrite.client.disconnect();
  }
});

test('P0-04: WorkspaceActions deleteProjectsBatch freezes expectedThreadIds/snapshotSequence and reports per-checkout partial results', async () => {
  const calls = [];
  const makeClient = (shouldFail, overrides = {}) => ({
    ready: true,
    shell: { cursor: 12, liveSynced: true },
    currentEnvironmentId: () => overrides.environmentId || 'env-a',
    generationValue: () => overrides.generation ?? 1,
    async projectMutate(cmd) {
      calls.push(cmd);
      if (shouldFail) throw new Error('The project has new threads since removal was confirmed.');
      return {};
    },
    async publishHost(cwd, provider) { return { supported: true, host: 'gitlab.internal' }; },
    async publishRepository(payload) { calls.push({ tag: 'publish', ...payload }); return {}; },
    ...overrides
  });
  const clientA = makeClient(false, { environmentId: 'env-a', generation: 1 });
  const clientB = makeClient(true, { environmentId: 'env-b', generation: 2 });
  const clientHydrated = makeClient(false, { environmentId: 'env-c', generation: 1, shell: { cursor: -1, liveSynced: false } });
  const registry = {
    directory: { entries: [] },
    clients: new Map([['a', clientA], ['b', clientB], ['c', clientHydrated]]),
    entryVisible: () => true
  };
  const actions = new WorkspaceActions(registry);
  const pA = {
    ...P.projectView({ id: 'pa', title: 'Repo', workspaceRoot: '/work/a ', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
    localId: 'a', environmentId: 'env-a', environmentLabel: 'Mac A', isScratch: false
  };
  const pB = {
    ...P.projectView({ id: 'pb', title: 'Repo', workspaceRoot: '/work/b', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
    localId: 'b', environmentId: 'env-b', environmentLabel: 'Mac B', isScratch: false
  };
  const pC = {
    ...P.projectView({ id: 'pc', title: 'Repo', workspaceRoot: '/work/c', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
    localId: 'c', environmentId: 'env-c', environmentLabel: 'Mac C', isScratch: false
  };
  assert.equal(pA.workspaceRoot, '/work/a ');

  const outcomes = await actions.deleteProjectsBatch([
    { project: pA, expectedThreadIds: ['t1', 't2'], snapshotSequence: 12, activeCount: 2, archivedCount: 1, machineLabel: 'Mac A', liveSynced: true, ownerClient: clientA, environmentId: 'env-a', generation: 1 },
    { project: pB, expectedThreadIds: ['t3'], snapshotSequence: 7, activeCount: 1, archivedCount: 0, machineLabel: 'Mac B', liveSynced: true, ownerClient: clientB, environmentId: 'env-b', generation: 2 }
  ]);
  assert.equal(outcomes.length, 2);
  assert.equal(outcomes[0].ok, true);
  assert.equal(outcomes[1].ok, false);
  assert.match(outcomes[1].error, /new threads/);
  assert.deepEqual(calls[0].expectedThreadIds, ['t1', 't2']);
  assert.equal(calls[0].snapshotSequence, 12);
  assert.deepEqual(calls[1].expectedThreadIds, ['t3']);
  assert.equal(calls[1].snapshotSequence, 7);

  // B2 regressions: unsynced cache cursor=-1, liveSynced=false, and drifted client/env/generation MUST NOT send project.delete
  const beforeCalls = calls.length;
  const blockedOutcomes = await actions.deleteProjectsBatch([
    { project: pC, expectedThreadIds: [], snapshotSequence: -1, activeCount: 0, archivedCount: 0, machineLabel: 'Mac C', liveSynced: false, ownerClient: clientHydrated, environmentId: 'env-c', generation: 1 },
    { project: pA, expectedThreadIds: ['t1'], snapshotSequence: 12, activeCount: 1, archivedCount: 0, machineLabel: 'Mac A', liveSynced: true, ownerClient: clientA, environmentId: 'env-other', generation: 1 },
    { project: pA, expectedThreadIds: ['t1'], snapshotSequence: 12, activeCount: 1, archivedCount: 0, machineLabel: 'Mac A', liveSynced: true, ownerClient: clientA, environmentId: 'env-a', generation: 99 },
    { project: pA, expectedThreadIds: ['t1'], snapshotSequence: 12, activeCount: 1, archivedCount: 0, machineLabel: 'Mac A', liveSynced: true, ownerClient: makeClient(false), environmentId: 'env-a', generation: 1 }
  ]);
  assert.equal(blockedOutcomes.every((o) => o.ok === false), true);
  assert.equal(calls.length, beforeCalls, 'B2: zero project.delete commands may be emitted without valid live-synced concurrency protection');

  const envA = { localId: 'a', environmentId: 'env-a', label: 'Mac A', platform: 'darwin', baseDirectory: '/work', newProjectsRoot: '/work', scratchWorkspaceRoot: '', ghqCloneLayout: false, ready: true, client: registry.clients.get('a') };
  const hostInfo = await actions.publishHost(envA, '/work/a ', 'gitlab');
  assert.deepEqual(hostInfo, { supported: true, host: 'gitlab.internal' });
  await actions.publish(envA, '/work/a ', 'gitlab', 'repo', 'gitlab.internal');
  const pub = calls.find((c) => c.tag === 'publish');
  assert.equal(pub.expectedHost, 'gitlab.internal');
  assert.equal(pub.cwd, '/work/a ');
});

test('D12: downloadAttachment enforces 50 MiB memory cap and rejects oversized attachments before buffering', async () => {
  const { client } = await setupClient({});
  try {
    await client.connect('https://env.test', 'code');
    await assert.rejects(
      client.downloadAttachment('att-big', 'archive.bin', 'application/octet-stream', 60 * 1024 * 1024),
      /50 MiB/
    );
  } finally {
    client.disconnect();
  }
});

test('P0-13: LocalNotifications accepts background:<taskId>@<iso> eventId', async () => {
  const { localNotificationsUrl } = await import('./load-core.mjs');
  const LN = await import(localNotificationsUrl);
  const parsed = LN.notificationTarget({
    environmentId: 'env-1',
    threadId: 'thread-1',
    kind: 'input',
    eventId: 'background:task-9@2026-12-20T01:02:03.000Z'
  });
  assert.equal(parsed.eventId, 'background:task-9@2026-12-20T01:02:03.000Z');
});

test('H2: T3Client blocks send, sendMcpAppMessage, sendToSideThread, queue, and promoteQueued when Shell OR thread details is read-only', async () => {
  let dispatched = 0;
  const { client } = await setupClient({
    onRequest: (frame, sock) => {
      if (frame.tag === 'orchestration.dispatchCommand') {
        dispatched += 1;
        sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { sequence: 2 } } });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise(setImmediate);
    // Simulate stale shell (no handoff yet) vs authoritative thread.details with handoff=departed
    client.shell.threads = [
      P.threadView({ id: 't-departed', projectId: 'p1', title: 'Normal In Shell' })
    ];
    client.thread = {
      threadId: 't-departed',
      cursor: 5,
      details: {
        id: 't-departed',
        projectId: 'p1',
        title: 'Departed In Detail',
        handoff: { state: 'departed', handoffId: 'h-1', environmentId: 'env-2', label: 'Mac 2', threadId: 't-remote' }
      },
      runs: [
        { id: 'r-run', status: 'running' },
        { id: 'r-q1', status: 'queued' }
      ],
      items: []
    };

    await assert.rejects(client.send('hello'), /已迁移/);
    await assert.rejects(client.sendMcpAppMessage('t-departed', 'from mcp'), /已迁移/);
    await assert.rejects(client.sendToSideThread('t-departed', 'from side'), /已迁移/);
    await assert.rejects(client.queue('edit', 'r-q1', null, 'edited'), (err) => err?.outcome === 'not_sent' && /已迁移/.test(err?.message || ''));
    await assert.rejects(client.promoteQueued('r-q1'), /已迁移/);
    assert.equal(dispatched, 0, 'H2: zero orchestration.dispatchCommand calls allowed on departed thread');

    // Now test reverse: Shell says provider-native subagent while thread.details is empty/lagging
    client.shell.threads = [
      P.threadView({
        id: 't-native-sub',
        projectId: 'p1',
        title: 'Native Sub',
        creationSource: 'provider',
        lineage: { relationshipToParent: 'subagent', parentThreadId: 't-parent' }
      })
    ];
    client.thread = { threadId: 't-native-sub', cursor: 3, details: {}, runs: [], items: [] };
    await assert.rejects(client.send('hi'), /Provider 原生管理/);
    await assert.rejects(client.sendMcpAppMessage('t-native-sub', 'hi'), /Provider 原生管理/);
    await assert.rejects(client.sendToSideThread('t-native-sub', 'hi'), /Provider 原生管理/);
    assert.equal(dispatched, 0, 'H2: zero commands allowed on provider-native subagent');
  } finally {
    client.disconnect();
  }
});

test('M4: T3Client.publishHost blocks on repository not found and malformed responses, degrading ONLY on explicit unsupported RPC method', async () => {
  let mode = 'repo-not-found';
  const { client } = await setupClient({
    onRequest: (frame, sock) => {
      if (frame.tag !== 'sourceControl.publishHost') return undefined;
      if (mode === 'repo-not-found') {
        sock.emit({
          _tag: 'Exit',
          requestId: frame.id,
          exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { _tag: 'NotFoundError', message: 'repository not found' } } }
        });
        return 'handled';
      }
      if (mode === 'malformed') {
        sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { host: 'bad host with space' } } });
        return 'handled';
      }
      if (mode === 'unsupported') {
        sock.emit({
          _tag: 'Exit',
          requestId: frame.id,
          exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { _tag: 'MethodNotFound', message: 'Unknown method sourceControl.publishHost' } } }
        });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise(setImmediate);

    mode = 'repo-not-found';
    await assert.rejects(client.publishHost('/repo', 'gitlab'), /拒绝|失败|not found/i);

    mode = 'malformed';
    await assert.rejects(client.publishHost('/repo', 'gitlab'), /发布主机格式无效/);

    mode = 'unsupported';
    assert.deepEqual(await client.publishHost('/repo', 'gitlab'), { supported: false, host: null });
  } finally {
    client.disconnect();
  }
});

test('H4 + M3: downloadAttachmentToStream rejects 403/truncated transfers and saveStreamToDocumentPicker never truncates destination on failure', async () => {
  // 1) Test MediaActions.saveStreamToDocumentPicker atomic temp-file staging using real fs in os.tmpdir
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 't3-h4-stream-'));
  const targetFile = path.join(tmpRoot, 'existing-user-file.bin');
  fs.writeFileSync(targetFile, 'ORIGINAL_SAFE_CONTENT');

  const mediaKey = '__h4MediaActions_' + Math.random().toString(36).slice(2);
  let seq = 0;
  const openFds = new Map();
  globalThis[mediaKey] = {
    util: { generateRandomUUID: () => 'u-' + (++seq), Base64Helper: class {} },
    uniformTypeDescriptor: { getUniformDataTypeByFilenameExtension: () => '', getUniformDataTypeByMIMEType: () => '' },
    photoAccessHelper: {},
    systemShare: {},
    registerSharedFile: () => {},
    picker: {
      DocumentSaveOptions: class {},
      DocumentViewPicker: class { async save() { return [targetFile]; } }
    },
    fileUri: { FileUri: class { constructor(p) { this.path = p; } } },
    fileIo: {
      OpenMode: { READ_ONLY: 0o0, READ_WRITE: 0o2, CREATE: 0o100, TRUNC: 0o1000 },
      openSync: (p, mode) => {
        const flags = mode === 0 ? 'r' : 'w+';
        const fd = fs.openSync(p, flags);
        openFds.set(fd, p);
        return { fd };
      },
      writeSync: (fd, buf) => fs.writeSync(fd, Buffer.from(buf)),
      readSync: (fd, buf) => fs.readSync(fd, Buffer.from(buf), 0, buf.byteLength, null),
      fsyncSync: (fd) => fs.fsyncSync(fd),
      closeSync: (handle) => {
        const fd = typeof handle === 'number' ? handle : handle.fd;
        openFds.delete(fd);
        fs.closeSync(fd);
      },
      unlinkSync: (p) => fs.unlinkSync(p),
      statSync: (p) => fs.statSync(p)
    }
  };
  const mediaTransferUrl = new URL('../entry/src/main/ets/protocol/MediaTransfer.ts', import.meta.url).href;
  const mediaSource = (await readFile(new URL('../entry/src/main/ets/services/MediaActions.ets', import.meta.url), 'utf8'))
    .replace(/^import \{ common \} from '@kit\.AbilityKit';\n/m, '')
    .replace(/^import \{ uniformTypeDescriptor \} from '@kit\.ArkData';\n/m, `const { uniformTypeDescriptor } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ util \} from '@kit\.ArkTS';\n/m, `const { util } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ BusinessError \} from '@kit\.BasicServicesKit';\n/m, '')
    .replace(/^import \{ fileIo, fileUri, picker \} from '@kit\.CoreFileKit';\n/m, `const { fileIo, fileUri, picker } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ photoAccessHelper \} from '@kit\.MediaLibraryKit';\n/m, `const { photoAccessHelper } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ systemShare \} from '@kit\.ShareKit';\n/m, `const { systemShare } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/from '\.\.\/protocol\/MediaTransfer';/, 'from ' + JSON.stringify(mediaTransferUrl) + ';')
    .replace(/^import \{ registerSharedFile \} from '\.\/ShareCache';\n/m, `const { registerSharedFile } = globalThis[${JSON.stringify(mediaKey)}];\n`);
  const MediaActions = await import(data(compile(mediaSource) + '\n//' + Math.random()));
  const cacheDir = path.join(tmpRoot, 'cache');
  fs.mkdirSync(cacheDir);
  const ctx = { cacheDir };

  try {
    // Failure mid-stream MUST leave targetFile untouched AND remove temp file
    await assert.rejects(
      MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
        writeChunk(new TextEncoder().encode('403!').buffer);
        throw new Error('附件流式下载失败（403）');
      }),
      /403/
    );
    assert.equal(fs.readFileSync(targetFile, 'utf8'), 'ORIGINAL_SAFE_CONTENT', 'H4: failed stream must NEVER truncate existing destination file');
    assert.deepEqual(fs.readdirSync(cacheDir), [], 'H4: temp file must be cleaned up on failure');

    // Successful complete stream replaces targetFile cleanly AND cleans temp file
    const outcome = await MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
      writeChunk(new TextEncoder().encode('VERIFIED_').buffer);
      writeChunk(new TextEncoder().encode('PAYLOAD_200').buffer);
    });
    assert.equal(outcome, 'saved');
    assert.equal(fs.readFileSync(targetFile, 'utf8'), 'VERIFIED_PAYLOAD_200');
    assert.deepEqual(fs.readdirSync(cacheDir), [], 'H4: temp file must be cleaned up after success');

    // 2) Verify Index.ets M3 wiring: loadMediaBytesFor passes expectedBytes, Markdown file save streams >50MiB, gallery/share refuse >50MiB
    const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
    assert.match(indexSrc, /owner\.downloadAttachment\(att\.id, att\.name, att\.mimeType \|\| 'application\/octet-stream', expectedBytes\)/);
    assert.match(indexSrc, /resolveLargeAttachmentForSource\(this\.markdownImageSource\)/);
    assert.match(indexSrc, /resolveLargeAttachmentForSource\(source\)/);
    assert.match(indexSrc, /sendMcpAppMessage[\s\S]{0,600}currentThreadReadOnlyReason/);
  } finally {
    delete globalThis[mediaKey];
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  // 3) Real T3Client.downloadAttachmentToStream: rejects 403, truncated Content-Length, expectedSize mismatch; accepts exact 200
  let streamScenario = 'http-403';
  const { client } = await setupClient({
    onRequest: (frame, sock) => {
      if (frame.tag === 'assets.createUrl') {
        sock.emit({
          _tag: 'Exit',
          requestId: frame.id,
          exit: { _tag: 'Success', value: { relativeUrl: '/api/assets/tok/f.bin', expiresAt: Date.now() + 60000 } }
        });
        return 'handled';
      }
      return undefined;
    },
    onRequestInStream: async (_url, _opts, listeners) => {
      const onHeaders = listeners.get('headersReceive');
      const onData = listeners.get('dataReceive');
      if (streamScenario === 'http-403') {
        if (onHeaders) onHeaders({ 'content-length': '4' });
        if (onData) onData(new TextEncoder().encode('403!').buffer);
        return 403;
      }
      if (streamScenario === 'truncated-cl') {
        if (onHeaders) onHeaders({ 'content-length': '20' });
        if (onData) onData(new TextEncoder().encode('PART').buffer);
        return 200;
      }
      if (streamScenario === 'truncated-expected') {
        if (onHeaders) onHeaders({});
        if (onData) onData(new TextEncoder().encode('PART').buffer);
        return 200;
      }
      if (onHeaders) onHeaders({ 'content-length': '10' });
      if (onData) onData(new TextEncoder().encode('0123456789').buffer);
      return 200;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise(setImmediate);

    streamScenario = 'http-403';
    await assert.rejects(
      client.downloadAttachmentToStream('a1', 'f.bin', 'application/octet-stream', () => {}, 1024, 4),
      /403/
    );

    streamScenario = 'truncated-cl';
    await assert.rejects(
      client.downloadAttachmentToStream('a1', 'f.bin', 'application/octet-stream', () => {}, 1024, 20),
      /不完整/
    );

    streamScenario = 'truncated-expected';
    await assert.rejects(
      client.downloadAttachmentToStream('a1', 'f.bin', 'application/octet-stream', () => {}, 1024, 20),
      /不一致/
    );

    streamScenario = 'ok';
    let received = '';
    const total = await client.downloadAttachmentToStream(
      'a1',
      'f.bin',
      'application/octet-stream',
      (chunk) => { received += new TextDecoder().decode(chunk); },
      1024,
      10
    );
    assert.equal(total, 10);
    assert.equal(received, '0123456789');
  } finally {
    client.disconnect();
  }
});

test('R2-H1 + R2-M8: resumeLatestRun, mid-saveRecovery departing transition, and /logout lacking providers:manage emit ZERO frames', async () => {
  let dispatched = 0;
  const { client } = await setupClient({
    sessionState: {
      authenticated: true,
      permissions: ['orchestration:read', 'orchestration:operate', 'filesystem:read', 'filesystem:write']
    },
    onRequest: (frame, sock) => {
      if (frame.tag === 'orchestration.dispatchCommand') {
        dispatched += 1;
        sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { sequence: 2 } } });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise(setImmediate);

    // 1) R2-H1: resumeLatestRun on departed thread emits ZERO frames
    client.shell.threads = [
      P.threadView({
        id: 't-resume-ro',
        projectId: 'p1',
        title: 'Departed Resume',
        handoff: { state: 'departed', handoffId: 'h-9', environmentId: 'env-2', label: 'Mac 2', threadId: 't-remote' }
      })
    ];
    client.thread = {
      threadId: 't-resume-ro',
      cursor: 5,
      details: { id: 't-resume-ro', projectId: 'p1', title: 'Departed Resume' },
      runs: [
        { id: 'r-1', status: 'interrupted' },
        { id: 'r-q1', status: 'queued', queueHeld: true }
      ],
      attempts: [{ id: 'a-1', runId: 'r-1', status: 'interrupted' }],
      providerTurns: [],
      providerThreads: [{ id: 'pt-1', driver: 'codex', nativeThreadId: 'nt-1' }],
      providerSessions: [],
      items: []
    };
    client.recovery = { base: 'https://env.test', environmentId: 'env-1', threadId: 't-resume-ro', pendingId: '', pendingKind: '' };
    await assert.rejects(client.resumeLatestRun(), /已迁移/);
    assert.equal(dispatched, 0, 'R2-H1: resumeLatestRun must emit 0 frames on departed thread');

    // 2) R2-H1: transition to departing DURING await saveRecovery() aborts before wire send and restores recovery
    client.shell.threads = [P.threadView({ id: 't-mid-handoff', projectId: 'p1', title: 'Live' })];
    client.thread = {
      threadId: 't-mid-handoff',
      cursor: 6,
      details: { id: 't-mid-handoff', projectId: 'p1', title: 'Live' },
      runs: [],
      items: []
    };
    client.recovery = { base: 'https://env.test', environmentId: 'env-1', threadId: 't-mid-handoff', pendingId: '', pendingKind: '' };
    let savedStates = [];
    client.recoveryStore = {
      async load() { return undefined; },
      async save(state) {
        savedStates.push({ ...state });
        if (savedStates.length === 1) {
          // Concurrent event transitions thread to departing while saveRecovery() is awaiting
          client.thread.details = {
            id: 't-mid-handoff',
            projectId: 'p1',
            title: 'Live',
            handoff: { state: 'departing', handoffId: 'h-10', environmentId: 'env-2', label: 'Mac 2' }
          };
        }
      },
      async clear() {}
    };
    await assert.rejects(client.send('hello mid-flight'), /正在迁移/);
    assert.equal(dispatched, 0, 'R2-H1: send transitioning to departing during saveRecovery must emit 0 frames');
    assert.equal(client.recovery.pendingId, '', 'R2-H1: pre-send abort must restore previous recovery without leaving pendingId stuck');

    // 3) R2-M8: /logout requires providers:manage — connection with only orchestration:operate must block BEFORE wire send
    client.shell.threads = [P.threadView({ id: 't-logout', projectId: 'p1', title: 'Logout Test' })];
    client.thread = {
      threadId: 't-logout',
      cursor: 7,
      details: { id: 't-logout', projectId: 'p1', title: 'Logout Test' },
      runs: [],
      items: []
    };
    client.recovery = { base: 'https://env.test', environmentId: 'env-1', threadId: 't-logout', pendingId: '', pendingKind: '' };
    client.recoveryStore = undefined;
    await assert.rejects(client.send('/logout'), /providers:manage|权限/);
    await assert.rejects(client.sendToSideThread('t-logout', '/logout'), /providers:manage|权限/);
    assert.equal(dispatched, 0, 'R2-M8: /logout without providers:manage must emit 0 frames');
  } finally {
    client.disconnect();
  }
});

test('R2-H3 + R2-L3: saveStreamToDocumentPicker restores original file on ENOSPC chunk-2 failure, fsyncs once per file, and rejects gzip stream bypass', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 't3-r2h3-'));
  const targetFile = path.join(tmpRoot, 'existing.bin');
  fs.writeFileSync(targetFile, 'ORIGINAL_SAFE_CONTENT');
  const cacheDir = path.join(tmpRoot, 'cache');
  fs.mkdirSync(cacheDir);

  const mediaKey = '__r2h3Media_' + Math.random().toString(36).slice(2);
  let seq = 0;
  let targetWriteCount = 0;
  let failSecondTargetWrite = true;
  let persistentTargetEio = false;
  let failStatOnTarget = false;
  let failReadOpenOnTarget = false;
  let failBackupWrite = false;
  let fsyncCount = 0;
  const fdPaths = new Map();
  globalThis[mediaKey] = {
    util: { generateRandomUUID: () => 'u-' + (++seq), Base64Helper: class {} },
    uniformTypeDescriptor: { getUniformDataTypeByFilenameExtension: () => '', getUniformDataTypeByMIMEType: () => '' },
    photoAccessHelper: {},
    systemShare: {},
    registerSharedFile: () => {},
    picker: {
      DocumentSaveOptions: class {},
      DocumentViewPicker: class { async save() { return [targetFile]; } }
    },
    fileUri: { FileUri: class { constructor(p) { this.path = p; } } },
    fileIo: {
      OpenMode: { READ_ONLY: 0o0, READ_WRITE: 0o2, CREATE: 0o100, TRUNC: 0o1000 },
      openSync: (p, mode) => {
        if (p === targetFile && mode === 0 && failReadOpenOnTarget) {
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        const flags = mode === 0 ? 'r' : 'w+';
        const fd = fs.openSync(p, flags);
        fdPaths.set(fd, p);
        return { fd };
      },
      writeSync: (fd, buf) => {
        const p = fdPaths.get(fd);
        if (failBackupWrite && typeof p === 'string' && p.includes('t3-backup-')) {
          fs.writeSync(fd, Buffer.from(buf).subarray(0, 8));
          throw Object.assign(new Error('ENOSPC: no space for backup'), { code: 'ENOSPC' });
        }
        if (p === targetFile) {
          targetWriteCount += 1;
          if (persistentTargetEio && targetWriteCount >= 2) {
            throw Object.assign(new Error('EIO: persistent I/O failure'), { code: 'EIO' });
          }
          if (failSecondTargetWrite && targetWriteCount === 2) {
            throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
          }
        }
        return fs.writeSync(fd, Buffer.from(buf));
      },
      readSync: (fd, buf) => fs.readSync(fd, Buffer.from(buf), 0, buf.byteLength, null),
      fsyncSync: (fd) => {
        fsyncCount += 1;
        fs.fsyncSync(fd);
      },
      closeSync: (handle) => {
        const fd = typeof handle === 'number' ? handle : handle.fd;
        fdPaths.delete(fd);
        fs.closeSync(fd);
      },
      unlinkSync: (p) => fs.unlinkSync(p),
      statSync: (p) => {
        if (p === targetFile && failStatOnTarget) {
          throw Object.assign(new Error('EIO: stat unavailable'), { code: 'EIO' });
        }
        return fs.statSync(p);
      }
    }
  };
  const mediaTransferUrl = new URL('../entry/src/main/ets/protocol/MediaTransfer.ts', import.meta.url).href;
  const mediaSource = (await readFile(new URL('../entry/src/main/ets/services/MediaActions.ets', import.meta.url), 'utf8'))
    .replace(/^import \{ common \} from '@kit\.AbilityKit';\n/m, '')
    .replace(/^import \{ uniformTypeDescriptor \} from '@kit\.ArkData';\n/m, `const { uniformTypeDescriptor } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ util \} from '@kit\.ArkTS';\n/m, `const { util } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ BusinessError \} from '@kit\.BasicServicesKit';\n/m, '')
    .replace(/^import \{ fileIo, fileUri, picker \} from '@kit\.CoreFileKit';\n/m, `const { fileIo, fileUri, picker } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ photoAccessHelper \} from '@kit\.MediaLibraryKit';\n/m, `const { photoAccessHelper } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/^import \{ systemShare \} from '@kit\.ShareKit';\n/m, `const { systemShare } = globalThis[${JSON.stringify(mediaKey)}];\n`)
    .replace(/from '\.\.\/protocol\/MediaTransfer';/, 'from ' + JSON.stringify(mediaTransferUrl) + ';')
    .replace(/^import \{ registerSharedFile \} from '\.\/ShareCache';\n/m, `const { registerSharedFile } = globalThis[${JSON.stringify(mediaKey)}];\n`);
  const MediaActions = await import(data(compile(mediaSource) + '\n//' + Math.random()));
  const ctx = { cacheDir };

  try {
    const chunkA = new Uint8Array(256 * 1024).fill(65);
    const chunkB = new Uint8Array(256 * 1024).fill(66);

    // 1) ENOSPC on chunk 2 of final copy restores ORIGINAL_SAFE_CONTENT intact and cleans temp+backup!
    await assert.rejects(
      MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
        writeChunk(chunkA.buffer);
        writeChunk(chunkB.buffer);
      }),
      /ENOSPC/
    );
    assert.equal(fs.readFileSync(targetFile, 'utf8'), 'ORIGINAL_SAFE_CONTENT', 'R2-H3: ENOSPC during final copy must restore original destination file intact');
    assert.deepEqual(fs.readdirSync(cacheDir), [], 'R2-H3: both temp and backup files must be cleaned up');

    // 1b) R2-H3 (Round 3): statSync unavailable still backs up via READ_ONLY stream and restores cleanly on ENOSPC!
    failStatOnTarget = true;
    targetWriteCount = 0;
    await assert.rejects(
      MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
        writeChunk(chunkA.buffer);
        writeChunk(chunkB.buffer);
      }),
      /ENOSPC/
    );
    assert.equal(fs.readFileSync(targetFile, 'utf8'), 'ORIGINAL_SAFE_CONTENT', 'R2-H3: statSync failure must not skip backup');
    assert.deepEqual(fs.readdirSync(cacheDir), []);

    // 1c) R2-H3 (Round 3): both statSync and READ_ONLY open fail -> refuses to truncate target!
    failReadOpenOnTarget = true;
    await assert.rejects(
      MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
        writeChunk(chunkA.buffer);
      }),
      /无法确认目标文件状态/
    );
    assert.equal(fs.readFileSync(targetFile, 'utf8'), 'ORIGINAL_SAFE_CONTENT', 'R2-H3: unreadable target must never be truncated');
    assert.deepEqual(fs.readdirSync(cacheDir), []);
    failStatOnTarget = false;
    failReadOpenOnTarget = false;

    // 1d) R2-H3 / R3-D4: ENOSPC during backup cleans up incomplete backup and never truncates target!
    failBackupWrite = true;
    await assert.rejects(
      MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
        writeChunk(chunkA.buffer);
      }),
      /ENOSPC/
    );
    assert.equal(fs.readFileSync(targetFile, 'utf8'), 'ORIGINAL_SAFE_CONTENT', 'R2-H3: backup ENOSPC must leave target untouched');
    assert.deepEqual(fs.readdirSync(cacheDir), [], 'R3-D4: incomplete backup file must be cleaned up');
    failBackupWrite = false;

    // 1e) R2-H3 (Round 3): persistent EIO causes restore failure -> preserves complete backup file on disk & reports explicit error!
    failSecondTargetWrite = false;
    persistentTargetEio = true;
    targetWriteCount = 0;
    await assert.rejects(
      MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
        writeChunk(chunkA.buffer);
        writeChunk(chunkB.buffer);
      }),
      /自动恢复原文件失败.*完整原文件备份已保留/
    );
    const preserved = fs.readdirSync(cacheDir);
    assert.equal(preserved.length, 1, 'R2-H3: intact backup MUST be preserved when restore fails');
    assert.match(preserved[0], /^t3-backup-/);
    assert.equal(fs.readFileSync(path.join(cacheDir, preserved[0]), 'utf8'), 'ORIGINAL_SAFE_CONTENT');
    fs.unlinkSync(path.join(cacheDir, preserved[0]));
    fs.writeFileSync(targetFile, 'ORIGINAL_SAFE_CONTENT');
    persistentTargetEio = false;

    // 2) R2-L3: 4 x 256 KiB copy calls fsyncSync at most once per file (temp + backup + dst = 3 total, NOT 12+)
    fsyncCount = 0;
    const outcome = await MediaActions.saveStreamToDocumentPicker(ctx, 'big.bin', async (writeChunk) => {
      for (let i = 0; i < 4; i += 1) writeChunk(new Uint8Array(256 * 1024).fill(67 + i).buffer);
    });
    assert.equal(outcome, 'saved');
    assert.equal(fs.statSync(targetFile).size, 4 * 256 * 1024);
    assert.ok(fsyncCount <= 3, `R2-L3: expected <= 3 fsyncSync calls (temp+backup+dst), got ${fsyncCount}`);
    assert.deepEqual(fs.readdirSync(cacheDir), []);
  } finally {
    delete globalThis[mediaKey];
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  // 3) R2-H3: non-identity Content-Encoding (gzip) MUST be rejected instead of skipping expectedSizeBytes check
  const { client } = await setupClient({
    onRequest: (frame, sock) => {
      if (frame.tag === 'assets.createUrl') {
        sock.emit({
          _tag: 'Exit',
          requestId: frame.id,
          exit: { _tag: 'Success', value: { relativeUrl: '/api/assets/tok/big.bin', expiresAt: Date.now() + 60000 } }
        });
        return 'handled';
      }
      return undefined;
    },
    onRequestInStream: async (_url, _opts, listeners) => {
      const onHeaders = listeners.get('headersReceive');
      const onData = listeners.get('dataReceive');
      if (onHeaders) onHeaders({ 'content-encoding': 'gzip' });
      if (onData) onData(new TextEncoder().encode('abc').buffer);
      return 200;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise(setImmediate);
    await assert.rejects(
      client.downloadAttachmentToStream('a1', 'big.bin', 'application/octet-stream', () => {}, 100 * 1024 * 1024, 60 * 1024 * 1024),
      /非 identity|压缩编码/
    );
  } finally {
    client.disconnect();
  }
});

test('R2-M1 + R2-M4: shell stream end marks liveSynced=false immediately (blocking delete) and ProviderError not implemented does not degrade publishHost', async () => {
  let shellSubCount = 0;
  let endShellStream;
  const { client } = await setupClient({
    onRequest: (frame, sock) => {
      if (frame.tag === 'orchestration.subscribeShell') {
        shellSubCount += 1;
        if (shellSubCount === 1) {
          sock.emit({
            _tag: 'Chunk',
            requestId: frame.id,
            values: [{
              kind: 'snapshot',
              snapshot: { snapshotSequence: 9, projects: [], threads: [], archivedThreads: [] }
            }]
          });
          endShellStream = () => {
            sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: null } });
          };
        } else {
          sock.emit({
            _tag: 'Chunk',
            requestId: frame.id,
            values: [{ kind: 'synchronized', throughSequence: 45 }]
          });
        }
        return 'handled';
      }
      if (frame.tag === 'sourceControl.publishHost') {
        sock.emit({
          _tag: 'Exit',
          requestId: frame.id,
          exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { _tag: 'ProviderError', message: 'provider not implemented for this repository' } } }
        });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://env.test', 'code');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(client.shell.liveSynced, true);
    assert.equal(client.shell.cursor, 9);

    // R2-M1: ending the shell stream MUST immediately clear liveSynced and arm waitingForResume
    endShellStream();
    await new Promise(setImmediate);
    assert.equal(client.shell.liveSynced, false, 'R2-M1: shell stream termination must immediately clear liveSynced');
    assert.equal(client.shell.waitingForResume, true, 'R2-M1: shell stream termination must arm waitingForResume for synchronized.throughSequence');

    // WorkspaceActions must now refuse project delete!
    const actions = new WorkspaceActions({
      directory: { entries: [] },
      clients: new Map([['a', client]]),
      entryVisible: () => true
    });
    const proj = {
      ...P.projectView({ id: 'p1', title: 'P', workspaceRoot: '/work/p', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
      localId: 'a', environmentId: 'env-1', environmentLabel: 'A', isScratch: false
    };
    const outcomes = await actions.deleteProjectsBatch([
      { project: proj, expectedThreadIds: [], snapshotSequence: 9, activeCount: 0, archivedCount: 0, machineLabel: 'A', liveSynced: true, ownerClient: client, environmentId: 'env-1', generation: client.generationValue() }
    ]);
    assert.equal(outcomes[0].ok, false);
    assert.match(outcomes[0].error, /尚未完成实时同步/);

    // After resubscribe delivers synchronized.throughSequence=45, cursor advances properly to 45!
    await new Promise((r) => setTimeout(r, 320));
    assert.equal(client.shell.liveSynced, true);
    assert.equal(client.shell.cursor, 45, 'R2-M1: synchronized.throughSequence must advance cursor to 45 after stream end');

    // R2-M4: ProviderError containing "not implemented" MUST throw, NEVER downgrade to {supported:false,host:null}
    await assert.rejects(client.publishHost('/work/p', 'gitlab'), /拒绝|失败|implemented/i);
  } finally {
    client.disconnect();
  }
});

test('R2-M3 + R2-M6 + R2-L2: Index.ets wires 50 MiB local cache cap, decodedThreadId fallback, and authoritative WorkflowCounts', async () => {
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.match(indexSrc, /downloadUrlBytes\(url,\s*ATTACHMENT_MEMORY_CAP_BYTES\)/);
  assert.match(indexSrc, /resolveLargeAttachmentForSource\(source\)/);
  assert.equal(
    (indexSrc.match(/decodedThreadId:\s*decodedTid\s*\|\|\s*tid/g) || []).length,
    2,
    'R2-M6: both McpAppView onOpenThread callbacks must forward decodedTid instead of overwriting with raw tid'
  );
  assert.match(indexSrc, /workflowNeedsYouCount\(snap,\s*serverCounts\)/);
  assert.match(indexSrc, /this\.canResumeLatestRun && this\.currentThreadReadOnlyReason\(\) === ''/);
});
