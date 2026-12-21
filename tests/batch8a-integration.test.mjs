import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl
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
      createHttp: () => ({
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
      })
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
    .replace("'../protocol/RpcPermissions'", JSON.stringify(rpcPermissionsUrl));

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
  const makeClient = (shouldFail) => ({
    ready: true,
    async projectMutate(cmd) {
      calls.push(cmd);
      if (shouldFail) throw new Error('The project has new threads since removal was confirmed.');
      return {};
    },
    async publishHost(cwd, provider) { return { supported: true, host: 'gitlab.internal' }; },
    async publishRepository(payload) { calls.push({ tag: 'publish', ...payload }); return {}; }
  });
  const registry = {
    directory: { entries: [] },
    clients: new Map([['a', makeClient(false)], ['b', makeClient(true)]]),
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
  assert.equal(pA.workspaceRoot, '/work/a ');

  const outcomes = await actions.deleteProjectsBatch([
    { project: pA, expectedThreadIds: ['t1', 't2'], snapshotSequence: 12, activeCount: 2, archivedCount: 1, machineLabel: 'Mac A' },
    { project: pB, expectedThreadIds: ['t3'], snapshotSequence: 7, activeCount: 1, archivedCount: 0, machineLabel: 'Mac B' }
  ]);
  assert.equal(outcomes.length, 2);
  assert.equal(outcomes[0].ok, true);
  assert.equal(outcomes[1].ok, false);
  assert.match(outcomes[1].error, /new threads/);
  assert.deepEqual(calls[0].expectedThreadIds, ['t1', 't2']);
  assert.equal(calls[0].snapshotSequence, 12);
  assert.deepEqual(calls[1].expectedThreadIds, ['t3']);
  assert.equal(calls[1].snapshotSequence, 7);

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
