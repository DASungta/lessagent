import {
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl, shellWireUrl, serverConfigWireUrl,
  hostPressureUrl, threadDeltaUrl, threadHandoffUrl, pastedSecretsUrl,
  agentToolsUrl, mcpGatewayUrl
} from './load-core.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const deveco = process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents';
const ts = require(deveco + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');

const original = await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8');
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
const workflowsProtocol = await import(
  'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
    (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
      .replace("'./Wire'", JSON.stringify(wire)),
    { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
  ).outputText).toString('base64')
);

let moduleId = 0;

async function setup(options = {}) {
  const frames = [];
  const sockets = [];
  let configRequestId = '';
  const kit = {
    util: {
      generateRandomUUID: () => 'wf-' + Math.random().toString(36).slice(2),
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
          let value = { ticket: 'SYNTHETIC_TICKET' };
          if (url.endsWith('/.well-known/t3/environment')) {
            value = {
              environmentId: options.environmentId ?? 'env-wf',
              label: 'Workflow Test',
              serverVersion: 'test',
              orchestrationProtocolVersion: 2
            };
          } else if (url.endsWith('/oauth/token')) {
            value = { access_token: 'SYNTHETIC_TOKEN', token_type: 'Bearer', expires_in: 3600 };
          } else if (url.endsWith('/api/auth/session')) {
            if (options.sessionPromise) {
              return await options.sessionPromise;
            }
            if (options.failSession) {
              return { responseCode: 404, result: '{}' };
            }
            value = options.sessionState ?? {
              authenticated: true,
              permissions: ['orchestration:read', 'orchestration:operate']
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
        const currentSocket = {
          on: (type, cb) => { listeners[type] = cb; },
          close: async () => true,
          connect: async () => {
            queueMicrotask(() => listeners.open?.({ code: 0 }, {}));
            return true;
          },
          emitClose: (value = { code: 1006, reason: 'abnormal' }) => listeners.close?.({ code: 0 }, value),
          emitError: (err = { code: 2300056 }) => listeners.error?.(err),
          emit: (value) => listeners.message?.({ code: 0 }, JSON.stringify(value)),
          send: async (frame) => {
            const parsed = JSON.parse(frame);
            frames.push(parsed);
            if (parsed._tag !== 'Request') return true;
            queueMicrotask(() => {
              const configPayload = {
                environment: {
                  environmentId: options.environmentId ?? 'env-wf',
                  capabilities: {}
                },
                providers: [],
                ...(options.omitSettings ? {} : { settings: options.settings ?? {} })
              };
              if (options.onRequest) {
                const handled = options.onRequest(parsed, currentSocket);
                if (handled === 'handled') return;
              }
              if (parsed.tag === 'subscribeServerConfig') {
                if (options.rejectSubscribeConfig) {
                  currentSocket.emit({
                    _tag: 'Exit',
                    requestId: parsed.id,
                    exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { message: 'unknown method' } } }
                  });
                } else {
                  configRequestId = parsed.id;
                  currentSocket.emit({
                    _tag: 'Chunk',
                    requestId: parsed.id,
                    values: [{ version: 1, type: 'snapshot', config: configPayload }]
                  });
                }
              } else if (parsed.tag === 'server.getConfig') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: { _tag: 'Success', value: configPayload }
                });
              } else if (parsed.tag === 'orchestration.subscribeShell') {
                currentSocket.emit({
                  _tag: 'Chunk',
                  requestId: parsed.id,
                  values: [{ kind: 'snapshot', snapshot: { snapshotSequence: 1, projects: [], threads: [] } }]
                });
              } else if (parsed.tag === 'workflows.counts') {
                const counts = options.countsValue ?? { needsYou: 2, active: 3, total: 8 };
                if (options.unaryCounts) {
                  currentSocket.emit({
                    _tag: 'Exit',
                    requestId: parsed.id,
                    exit: { _tag: 'Success', value: counts }
                  });
                } else {
                  currentSocket.emit({
                    _tag: 'Chunk',
                    requestId: parsed.id,
                    values: [counts]
                  });
                }
              } else if (parsed.tag === 'workflows.get') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      run: { runId: parsed.payload.runId, workflow: 'pr-review', status: 'running' },
                      steps: [],
                      references: []
                    }
                  }
                });
              } else if (parsed.tag === 'workflows.about') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: { runs: [{ runId: 'run-about-1', status: 'waiting' }], questions: [] }
                  }
                });
              } else if (parsed.tag === 'workflows.subscribe') {
                // Controlled by test or emits an initial snapshot if configured.
                if (options.initialWorkflowFrame) {
                  currentSocket.emit({
                    _tag: 'Chunk',
                    requestId: parsed.id,
                    values: [options.initialWorkflowFrame]
                  });
                }
              } else if (
                parsed.tag === 'workflows.answer' ||
                parsed.tag === 'workflows.resume' ||
                parsed.tag === 'workflows.cancel'
              ) {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: { _tag: 'Success', value: null }
                });
              } else {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: { _tag: 'Success', value: {} }
                });
              }
            });
            return true;
          }
        };
        sockets.push(currentSocket);
        return currentSocket;
      }
    },
    dpopSigner: undefined
  };

  globalThis.__nativeKit = kit;
  const source = original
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
    'data:text/javascript;base64,' + Buffer.from(compiled + '\n// wf-instance ' + ++moduleId).toString('base64')
  );
  const client = new T3Client();
  return {
    client,
    frames,
    sockets,
    socket: () => sockets[sockets.length - 1],
    configRequestId: () => configRequestId
  };
}

async function flushMicrotasks() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

test('config.workflowsEnabled stays pure while derived client.workflowsEnabled tracks true, false, missing field, live updates and disconnect reset', async () => {
  // 1. Default before connect is false, config remains empty object until snapshot loads
  const enabledEnv = await setup({ settings: { workflowsEnabled: true } });
  try {
    assert.equal(enabledEnv.client.workflowsEnabled, false);
    assert.deepEqual(enabledEnv.client.config, {});

    await enabledEnv.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(enabledEnv.client.workflowsEnabled, true);
    assert.equal(Object.prototype.hasOwnProperty.call(enabledEnv.client.config, 'workflowsEnabled'), false);
    assert.equal(enabledEnv.client.config.settings.workflowsEnabled, true);

    // Live settingsUpdated delta turns workflowsEnabled off and back on
    enabledEnv.socket().emit({
      _tag: 'Chunk',
      requestId: enabledEnv.configRequestId(),
      values: [{ type: 'settingsUpdated', payload: { settings: { workflowsEnabled: false } } }]
    });
    assert.equal(enabledEnv.client.workflowsEnabled, false);
    assert.equal(Object.prototype.hasOwnProperty.call(enabledEnv.client.config, 'workflowsEnabled'), false);
    assert.equal(enabledEnv.client.config.settings.workflowsEnabled, false);

    enabledEnv.socket().emit({
      _tag: 'Chunk',
      requestId: enabledEnv.configRequestId(),
      values: [{ type: 'settingsUpdated', payload: { settings: { workflowsEnabled: true } } }]
    });
    assert.equal(enabledEnv.client.workflowsEnabled, true);
    assert.equal(Object.prototype.hasOwnProperty.call(enabledEnv.client.config, 'workflowsEnabled'), false);
    assert.equal(enabledEnv.client.config.settings.workflowsEnabled, true);

    enabledEnv.client.disconnect();
    assert.equal(enabledEnv.client.workflowsEnabled, false);
    assert.deepEqual(enabledEnv.client.config, {});
  } finally {
    enabledEnv.client.disconnect();
  }

  // 2. Explicit false
  const disabledEnv = await setup({ settings: { workflowsEnabled: false } });
  try {
    await disabledEnv.client.connect('https://wf.test', 'synthetic');
    assert.equal(disabledEnv.client.workflowsEnabled, false);
    assert.equal(Object.prototype.hasOwnProperty.call(disabledEnv.client.config, 'workflowsEnabled'), false);
    assert.equal(disabledEnv.client.config.settings.workflowsEnabled, false);
  } finally {
    disabledEnv.client.disconnect();
  }

  // 3. Older server missing workflowsEnabled field & fallback server.getConfig path
  const legacyEnv = await setup({ omitSettings: true, rejectSubscribeConfig: true });
  try {
    await legacyEnv.client.connect('https://wf.test', 'synthetic');
    assert.equal(legacyEnv.client.workflowsEnabled, false);
    assert.equal(Object.prototype.hasOwnProperty.call(legacyEnv.client.config, 'workflowsEnabled'), false);
  } finally {
    legacyEnv.client.disconnect();
  }
});

test('read-only workflow RPCs use exact method names, payloads, and support both streaming and unary workflows.counts', async () => {
  // Streaming workflows.counts (matches upstream WsWorkflowsCountsRpc stream: true)
  const streaming = await setup({ countsValue: { needsYou: 3, active: 4, total: 12 } });
  try {
    await streaming.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();

    const counts = await streaming.client.workflowCounts();
    assert.deepEqual(counts, { needsYou: 3, active: 4, total: 12 });
    const countReq = streaming.frames.find((f) => f._tag === 'Request' && f.tag === 'workflows.counts');
    assert.ok(countReq);
    assert.deepEqual(countReq.payload, {});
    // Stream is cancelled right after receiving the first counts chunk (no leak).
    assert.ok(streaming.frames.some((f) => f._tag === 'Interrupt' && f.requestId === countReq.id));

    const detail = await streaming.client.workflowRunDetail('  run-42  ');
    assert.equal(detail.run.runId, '  run-42  ');
    const detailReq = streaming.frames.find((f) => f._tag === 'Request' && f.tag === 'workflows.get');
    assert.deepEqual(detailReq.payload, { runId: '  run-42  ' });

    const longRunId = 'r'.repeat(400);
    await streaming.client.workflowRunDetail(longRunId);
    const longDetailReq = streaming.frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.get').at(-1);
    assert.deepEqual(longDetailReq.payload, { runId: longRunId });

    const aboutPayload = workflowsProtocol.workflowRunsAboutPayload(
      'https://github.com/pingdotgg/t3code/pull/99',
      {
        projectId: 'proj-t3code',
        repository: 'pingdotgg/t3code',
        number: 99,
        host: 'github.com'
      }
    );
    const about = await streaming.client.workflowRunsAbout(aboutPayload);
    assert.equal(about.runs.length, 1);
    const aboutReq = streaming.frames.find((f) => f._tag === 'Request' && f.tag === 'workflows.about');
    assert.deepEqual(aboutReq.payload, {
      subject: 'https://github.com/pingdotgg/t3code/pull/99',
      pullRequest: {
        projectId: 'proj-t3code',
        repository: 'pingdotgg/t3code',
        number: 99,
        host: 'github.com'
      }
    });

    // Parameter validation rejects empty runId and malformed about payloads without sending RPCs
    const beforeCount = streaming.frames.length;
    await assert.rejects(streaming.client.workflowRunDetail(''), /无效/);
    await assert.rejects(streaming.client.workflowRunsAbout(null), /对象/);
    await assert.rejects(streaming.client.workflowRunsAbout([]), /对象/);
    await assert.rejects(streaming.client.workflowRunsAbout({ subject: '   ' }), /主题/);
    await assert.rejects(
      streaming.client.workflowRunsAbout({
        subject: 'https://github.com/pingdotgg/t3code/pull/99',
        pullRequest: { provider: 'github', owner: 'pingdotgg', repo: 't3code', number: 99 }
      }),
      /projectId/
    );
    await assert.rejects(
      streaming.client.workflowRunsAbout({
        subject: 'https://github.com/pingdotgg/t3code/pull/99',
        pullRequest: { projectId: 'proj-t3code', number: 99 }
      }),
      /repository/
    );
    await assert.rejects(
      streaming.client.workflowRunsAbout({
        subject: 'https://github.com/pingdotgg/t3code/pull/99',
        pullRequest: { projectId: 'proj-t3code', repository: 'pingdotgg/t3code', number: 0 }
      }),
      /编号/
    );
    await assert.rejects(
      streaming.client.workflowRunsAbout({
        subject: 'https://github.com/pingdotgg/t3code/pull/99',
        pullRequest: { projectId: 'proj-t3code', repository: 'pingdotgg/t3code', number: 99, host: '  ' }
      }),
      /host/
    );
    assert.equal(streaming.frames.length, beforeCount);
  } finally {
    streaming.client.disconnect();
  }

  // Unary workflows.counts fallback (direct Exit Success)
  const unary = await setup({ unaryCounts: true, countsValue: { needsYou: 1, active: 1, total: 2 } });
  try {
    await unary.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();
    const counts = await unary.client.workflowCounts();
    assert.deepEqual(counts, { needsYou: 1, active: 1, total: 2 });
  } finally {
    unary.client.disconnect();
  }
});

test('write workflow RPCs preserve verbatim choice/name/runId without trimming or artificial length caps', async () => {
  const { client, frames } = await setup();
  try {
    await client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();

    // Regression #1: workflow declares both "Approve" and " Approve ", plus whitespace-padded name/runId
    const question = workflowsProtocol.parseWorkflowRunsSnapshot({
      workflows: [],
      runs: [],
      questions: [
        {
          runId: ' run-1 ',
          name: ' deploy_confirm ',
          request: { title: 'Confirm?', choices: ['Approve', ' Approve '] },
          askedAt: '2026-11-01T00:01:00.000Z',
          thread: null
        }
      ]
    }).questions[0];
    const view = workflowsProtocol.readWorkflowQuestion(question);
    assert.deepEqual(view.choices.map((c) => c.value), ['Approve', ' Approve ']);

    await client.answerWorkflowQuestion(question.runId, question.name, view.choices[1].value, '  LGTM  ');
    await client.answerWorkflowQuestion('run-2', 'retry_check', 'skip', '   ');
    const longChoice = 'c'.repeat(1500);
    const longName = 'n'.repeat(400);
    const longRunId = 'r'.repeat(400);
    await client.answerWorkflowQuestion(longRunId, longName, longChoice);
    await client.resumeWorkflowRun('  run-3  ');
    await client.cancelWorkflowRun('  run-4  ', '  no longer needed  ');
    await client.cancelWorkflowRun('run-5');

    const answerFrames = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.answer');
    assert.equal(answerFrames.length, 3);
    assert.deepEqual(answerFrames[0].payload, {
      runId: ' run-1 ',
      name: ' deploy_confirm ',
      choice: ' Approve ',
      reason: 'LGTM'
    });
    assert.deepEqual(answerFrames[1].payload, {
      runId: 'run-2',
      name: 'retry_check',
      choice: 'skip'
    });
    assert.equal('reason' in answerFrames[1].payload, false);
    assert.deepEqual(answerFrames[2].payload, {
      runId: longRunId,
      name: longName,
      choice: longChoice
    });

    const resumeReq = frames.find((f) => f._tag === 'Request' && f.tag === 'workflows.resume');
    assert.deepEqual(resumeReq.payload, { runId: '  run-3  ' });

    const cancelFrames = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.cancel');
    assert.equal(cancelFrames.length, 2);
    assert.deepEqual(cancelFrames[0].payload, { runId: '  run-4  ', reason: 'no longer needed' });
    assert.deepEqual(cancelFrames[1].payload, { runId: 'run-5' });
    assert.equal('reason' in cancelFrames[1].payload, false);

    // Fail-closed validation on empty / non-string arguments
    const before = frames.length;
    await assert.rejects(client.answerWorkflowQuestion('', 'q', 'yes'), /无效/);
    await assert.rejects(client.answerWorkflowQuestion('run-1', '', 'yes'), /无效/);
    await assert.rejects(client.answerWorkflowQuestion('run-1', 'q', ''), /选项/);
    await assert.rejects(client.answerWorkflowQuestion('run-1', 'q', 'yes', 123), /原因/);
    await assert.rejects(client.resumeWorkflowRun(''), /无效/);
    await assert.rejects(client.cancelWorkflowRun(''), /无效/);
    await assert.rejects(client.cancelWorkflowRun('run-1', 123), /原因/);
    assert.equal(frames.length, before);
  } finally {
    client.disconnect();
  }
});

test('permission gating blocks reads without orchestration:read, writes without orchestration:operate, and fails closed when session is pending or failed', async () => {
  // 1. Neither orchestration:read nor orchestration:operate
  const noRead = await setup({ sessionState: { authenticated: true, permissions: ['access:read'] } });
  try {
    await noRead.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();
    const before = noRead.frames.length;
    await assert.rejects(noRead.client.workflowCounts(), /权限/);
    await assert.rejects(noRead.client.workflowRunDetail('run-1'), /权限/);
    await assert.rejects(noRead.client.workflowRunsAbout({ subject: 'https://example.test' }), /权限/);
    assert.throws(() => noRead.client.subscribeWorkflows(() => {}), /权限/);
    await assert.rejects(noRead.client.answerWorkflowQuestion('run-1', 'q', 'yes'), /权限/);
    await assert.rejects(noRead.client.resumeWorkflowRun('run-1'), /权限/);
    await assert.rejects(noRead.client.cancelWorkflowRun('run-1'), /权限/);
    assert.equal(noRead.frames.length, before);
  } finally {
    noRead.client.disconnect();
  }

  // 2. orchestration:read only (writes must fail closed without sending frames)
  const readOnly = await setup({ sessionState: { authenticated: true, permissions: ['orchestration:read'] } });
  try {
    await readOnly.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();

    const counts = await readOnly.client.workflowCounts();
    assert.equal(counts.total, 8);
    const detail = await readOnly.client.workflowRunDetail('run-1');
    assert.equal(detail.run.runId, 'run-1');
    const unsub = readOnly.client.subscribeWorkflows(() => {});
    unsub();

    const beforeWrites = readOnly.frames.length;
    await assert.rejects(readOnly.client.answerWorkflowQuestion('run-1', 'q', 'yes'), /权限/);
    await assert.rejects(readOnly.client.resumeWorkflowRun('run-1'), /权限/);
    await assert.rejects(readOnly.client.cancelWorkflowRun('run-1'), /权限/);
    assert.equal(readOnly.frames.length, beforeWrites);
  } finally {
    readOnly.client.disconnect();
  }

  // 3. Delayed /api/auth/session response (canScope() === undefined): all 7 methods fail closed with zero RPCs
  let resolveSession;
  const sessionPromise = new Promise((resolve) => {
    resolveSession = resolve;
  });
  const delayed = await setup({ sessionPromise });
  try {
    await delayed.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(delayed.client.canScope('orchestration:read'), undefined);
    assert.equal(delayed.client.canScope('orchestration:operate'), undefined);
    const beforeDelayed = delayed.frames.length;
    await assert.rejects(delayed.client.workflowCounts(), /权限/);
    await assert.rejects(delayed.client.workflowRunDetail('run-1'), /权限/);
    await assert.rejects(delayed.client.workflowRunsAbout({ subject: 'https://example.test' }), /权限/);
    assert.throws(() => delayed.client.subscribeWorkflows(() => {}), /权限/);
    await assert.rejects(delayed.client.answerWorkflowQuestion('run-1', 'q', 'yes'), /权限/);
    await assert.rejects(delayed.client.resumeWorkflowRun('run-1'), /权限/);
    await assert.rejects(delayed.client.cancelWorkflowRun('run-1'), /权限/);
    assert.equal(delayed.frames.length, beforeDelayed);

    // Once /api/auth/session resolves, authorized operations succeed
    resolveSession({
      responseCode: 200,
      result: JSON.stringify({
        authenticated: true,
        permissions: ['orchestration:read', 'orchestration:operate']
      })
    });
    await flushMicrotasks();
    assert.equal(delayed.client.canScope('orchestration:read'), true);
    const counts = await delayed.client.workflowCounts();
    assert.equal(counts.total, 8);
    await delayed.client.resumeWorkflowRun('run-1');
  } finally {
    resolveSession?.({ responseCode: 404, result: '{}' });
    delayed.client.disconnect();
  }

  // 4. Failed /api/auth/session fetch (HTTP 404 -> canScope() === undefined): all 7 methods fail closed with zero RPCs
  const failedSession = await setup({ failSession: true });
  try {
    await failedSession.client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(failedSession.client.canScope('orchestration:read'), undefined);
    assert.equal(failedSession.client.canScope('orchestration:operate'), undefined);
    const beforeFailed = failedSession.frames.length;
    await assert.rejects(failedSession.client.workflowCounts(), /权限/);
    await assert.rejects(failedSession.client.workflowRunDetail('run-1'), /权限/);
    await assert.rejects(failedSession.client.workflowRunsAbout({ subject: 'https://example.test' }), /权限/);
    assert.throws(() => failedSession.client.subscribeWorkflows(() => {}), /权限/);
    await assert.rejects(failedSession.client.answerWorkflowQuestion('run-1', 'q', 'yes'), /权限/);
    await assert.rejects(failedSession.client.resumeWorkflowRun('run-1'), /权限/);
    await assert.rejects(failedSession.client.cancelWorkflowRun('run-1'), /权限/);
    assert.equal(failedSession.frames.length, beforeFailed);
  } finally {
    failedSession.client.disconnect();
  }

  // 5. Disconnected client rejects all 7 methods
  const offline = await setup();
  await assert.rejects(offline.client.workflowCounts(), /先连接/);
  await assert.rejects(offline.client.workflowRunDetail('run-1'), /先连接/);
  await assert.rejects(offline.client.workflowRunsAbout({ subject: 'x' }), /先连接/);
  assert.throws(() => offline.client.subscribeWorkflows(() => {}), /先连接/);
  await assert.rejects(offline.client.answerWorkflowQuestion('run-1', 'q', 'yes'), /先连接/);
  await assert.rejects(offline.client.resumeWorkflowRun('run-1'), /先连接/);
  await assert.rejects(offline.client.cancelWorkflowRun('run-1'), /先连接/);
});

test('subscribeWorkflows delivers snapshot + changed frames, supports changes=false, and unsubscribe is idempotent', async () => {
  const { client, frames, socket } = await setup();
  try {
    await client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();

    const received = [];
    const errors = [];
    const unsub = client.subscribeWorkflows(
      (frame) => received.push(frame),
      (err) => errors.push(err)
    );
    await flushMicrotasks();

    const subReq = frames.find((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe');
    assert.ok(subReq);
    assert.deepEqual(subReq.payload, { changes: true });

    socket().emit({
      _tag: 'Chunk',
      requestId: subReq.id,
      values: [
        { workflows: [{ name: 'triage', version: 1 }], runs: [{ runId: 'r1', status: 'running' }], questions: [] },
        { _tag: 'changed', runs: [{ runId: 'r1', status: 'waiting' }], removed: [], questions: [{ runId: 'r1', name: 'confirm' }], closed: [] }
      ]
    });
    assert.equal(received.length, 2);
    assert.equal(received[0].workflows[0].name, 'triage');
    assert.equal(received[1]._tag, 'changed');
    assert.equal(received[1].questions[0].name, 'confirm');

    // Idempotent unsubscribe sends exactly one Interrupt and ignores later frames
    unsub();
    unsub();
    const interrupts = frames.filter((f) => f._tag === 'Interrupt' && f.requestId === subReq.id);
    assert.equal(interrupts.length, 1);

    socket().emit({
      _tag: 'Chunk',
      requestId: subReq.id,
      values: [{ _tag: 'changed', runs: [{ runId: 'r2' }], removed: [], questions: [], closed: [] }]
    });
    assert.equal(received.length, 2);
    assert.equal(errors.length, 0);

    // changes = false sends empty object payload {}
    const unsubFull = client.subscribeWorkflows(() => {}, undefined, false);
    const fullSubReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe');
    assert.equal(fullSubReqs.length, 2);
    assert.deepEqual(fullSubReqs[1].payload, {});
    unsubFull();
  } finally {
    client.disconnect();
  }
});

test('subscribeWorkflows cleans up on disconnect, reconnect, enterBackground, and reports server/socket errors without retry storms', async () => {
  const { client, frames, socket } = await setup();
  try {
    await client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();

    // 1. enterBackground cancels active stream with Interrupt and blocks late frames
    const bgFrames = [];
    const bgErrors = [];
    const bgUnsub = client.subscribeWorkflows((f) => bgFrames.push(f), (e) => bgErrors.push(e));
    const bgReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').at(-1);
    client.enterBackground();
    assert.equal(frames.filter((f) => f._tag === 'Interrupt' && f.requestId === bgReq.id).length, 1);
    socket().emit({
      _tag: 'Chunk',
      requestId: bgReq.id,
      values: [{ workflows: [], runs: [{ runId: 'stale-bg' }], questions: [] }]
    });
    assert.equal(bgFrames.length, 0);
    assert.equal(bgErrors.length, 0);
    // Calling unsubscribe after enterBackground is idempotent (no duplicate Interrupt)
    bgUnsub();
    assert.equal(frames.filter((f) => f._tag === 'Interrupt' && f.requestId === bgReq.id).length, 1);

    // 2. Server Exit(Failure) notifies onError once without internal resubscribe
    const failErrors = [];
    client.subscribeWorkflows(() => {}, (e) => failErrors.push(e));
    const failReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').at(-1);
    const countBeforeFail = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').length;
    socket().emit({
      _tag: 'Exit',
      requestId: failReq.id,
      exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { _tag: 'EnvironmentAuthorizationError', message: 'denied' } } }
    });
    await flushMicrotasks();
    assert.equal(failErrors.length, 1);
    assert.equal(frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').length, countBeforeFail);

    // 3. Reconnect invalidates old socket frames (generation / rpc isolation)
    const oldFrames = [];
    const oldErrors = [];
    client.subscribeWorkflows((f) => oldFrames.push(f), (e) => oldErrors.push(e));
    const oldReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').at(-1);
    const oldSocket = socket();

    await client.connect('https://wf.test', 'synthetic-2');
    await flushMicrotasks();
    oldSocket.emit({
      _tag: 'Chunk',
      requestId: oldReq.id,
      values: [{ workflows: [], runs: [{ runId: 'stale-old-gen' }], questions: [] }]
    });
    assert.equal(oldFrames.length, 0);
    assert.equal(oldErrors.length, 0);

    // 4. Unexpected socket drop notifies onError once without internal workflow resubscribe storm
    const dropErrors = [];
    const countBeforeDrop = frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').length;
    client.subscribeWorkflows(() => {}, (e) => dropErrors.push(e));
    assert.equal(frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').length, countBeforeDrop + 1);
    socket().emitClose({ code: 1006, reason: 'lost' });
    await flushMicrotasks();
    assert.equal(dropErrors.length, 1);
    assert.equal(frames.filter((f) => f._tag === 'Request' && f.tag === 'workflows.subscribe').length, countBeforeDrop + 1);
  } finally {
    client.disconnect();
  }
});

test('in-flight workflow RPCs reject on disconnect or connection switch (stale generation guard)', async () => {
  const held = [];
  const { client } = await setup({
    onRequest: (req, sock) => {
      if (req.tag.startsWith('workflows.')) {
        held.push({ req, sock });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://wf.test', 'synthetic');
    await flushMicrotasks();

    const pCounts = client.workflowCounts();
    const pDetail = client.workflowRunDetail('run-1');
    const pAbout = client.workflowRunsAbout({ subject: 'https://example.test/pr/1' });
    const pAnswer = client.answerWorkflowQuestion('run-1', 'q', 'yes');
    const pResume = client.resumeWorkflowRun('run-1');
    const pCancel = client.cancelWorkflowRun('run-1', 'stop');
    await flushMicrotasks();
    assert.equal(held.length, 6);

    client.disconnect();

    for (const pending of [pCounts, pDetail, pAbout, pAnswer, pResume, pCancel]) {
      await assert.rejects(pending, /连接已变更|断开/);
    }
  } finally {
    client.disconnect();
  }
});

test('HomeBottomBar exposes 5 tabs with workflows badge dot and matching light/dark workflow SVG assets', async () => {
  const baseSvg = await readFile(new URL('../entry/src/main/resources/base/media/ui_tab_workflows.svg', import.meta.url), 'utf8');
  const darkSvg = await readFile(new URL('../entry/src/main/resources/dark/media/ui_tab_workflows.svg', import.meta.url), 'utf8');
  const barSource = await readFile(new URL('../entry/src/main/ets/components/ui/HomeBottomBar.ets', import.meta.url), 'utf8');

  assert.match(baseSvg, /viewBox="0 0 24 24"/);
  assert.match(baseSvg, /stroke="#27272a"/);
  assert.match(baseSvg, /stroke-width="1\.8"/);
  assert.match(darkSvg, /viewBox="0 0 24 24"/);
  assert.match(darkSvg, /stroke="#f4f4f5"/);
  assert.match(darkSvg, /stroke-width="1\.8"/);

  assert.match(barSource, /export type HomeTab = 'sessions' \| 'home-pulls' \| 'workflows' \| 'usage' \| 'settings';/);
  assert.match(barSource, /@Prop workflowsBadgeCount: number = 0;/);
  assert.match(barSource, /\$r\('app\.media\.ui_tab_workflows'\)/);
  assert.match(barSource, /\$r\('app\.color\.warning'\)/);
  assert.match(barSource, /项待处理/);

  // Verify exact 5-tab ordering inside HomeBottomBar
  const idxChats = barSource.indexOf("label: '会话'");
  const idxPulls = barSource.indexOf("label: '拉取请求'");
  const idxWorkflows = barSource.indexOf("label: '工作流'");
  const idxUsage = barSource.indexOf("label: '用量'");
  const idxSettings = barSource.indexOf("label: '设置'");
  assert.ok(idxChats > 0 && idxChats < idxPulls && idxPulls < idxWorkflows && idxWorkflows < idxUsage && idxUsage < idxSettings);
});
