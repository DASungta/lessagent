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
const wireMod = await import(wire);
const issuesMod = await import(issuesUrl);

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

let moduleId = 0;

const FULL_PERMISSIONS = [
  'orchestration:read',
  'orchestration:operate',
  'source-control:write',
  'settings:write'
];

const SAMPLE_ISSUE_REF = {
  projectId: '  proj-opaque-1  ',
  tracker: 'github',
  host: '  ghe.internal.test  ',
  scope: '  org/repo-alpha  ',
  key: '  42  '
};

const SAMPLE_SCOPE_REF = {
  projectId: '  proj-opaque-1  ',
  tracker: 'linear',
  host: 'linear.app',
  scope: '  ENG  '
};

const SAMPLE_THREAD_KEY = {
  tracker: 'linear',
  host: 'linear.app',
  scope: '  ENG  ',
  key: '  ENG-123  '
};

const SAMPLE_THREAD_LINK = {
  tracker: 'linear',
  host: 'linear.app',
  scope: '  ENG  ',
  key: '  ENG-123  ',
  projectId: '  proj-opaque-1  ',
  url: 'https://linear.app/acme/issue/ENG-123',
  displayKey: 'ENG-123',
  title: '  Fix refresh race  ',
  source: 'manual'
};

const SAMPLE_ISSUE_LIST_RESULT = {
  viewers: { 'github:ghe.internal.test': 'alice' },
  trackers: [
    {
      tracker: 'github',
      host: 'ghe.internal.test',
      projectCount: 1,
      capabilities: {
        create: true,
        edit: true,
        comment: true,
        labels: true,
        assignees: true,
        reactions: true,
        templates: true,
        linkedPullRequests: true,
        events: true,
        search: true,
        internalComments: false
      },
      configured: true,
      detail: null
    }
  ],
  entries: [
    {
      tracker: 'github',
      host: 'ghe.internal.test',
      scope: '  org/repo-alpha  ',
      key: '  42  ',
      displayKey: '#42',
      title: 'Fix sync bug',
      url: 'https://ghe.internal.test/org/repo-alpha/issues/42',
      author: { login: 'alice', name: 'Alice', avatarUrl: null },
      state: { category: 'open', name: 'Open' },
      createdAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-21T10:00:00.000Z',
      closedAt: null,
      assignees: [],
      labels: [{ name: 'bug', color: 'ff0000' }],
      commentCount: 3,
      projectId: '  proj-opaque-1  ',
      projectTitle: 'Alpha'
    }
  ],
  errors: [],
  nextCursors: { '  proj-opaque-1  ': 'cursor-next-1' },
  scopes: [{ projectId: '  proj-opaque-1  ', tracker: 'github', host: 'ghe.internal.test', scope: '  org/repo-alpha  ' }]
};

const SAMPLE_ISSUE_DETAIL = {
  ...SAMPLE_ISSUE_LIST_RESULT.entries[0],
  writable: true,
  capabilities: SAMPLE_ISSUE_LIST_RESULT.trackers[0].capabilities,
  viewerPermissions: { setState: true, comment: true, edit: true, labels: true, assignees: true },
  states: [
    { category: 'open', name: 'Open' },
    { category: 'closed', name: 'Closed', closeReason: 'completed' }
  ],
  viewer: 'alice',
  body: '    preserved indented body\n',
  reactions: [{ content: 'thumbs-up', count: 1, actors: ['alice'], viewerHasReacted: true }],
  comments: [
    {
      id: 'c-1',
      author: { login: 'bob', name: 'Bob', avatarUrl: null },
      body: '  looks good  ',
      createdAt: '2026-11-21T11:00:00.000Z',
      url: 'https://ghe.internal.test/org/repo-alpha/issues/42#issuecomment-1',
      internal: false
    }
  ],
  commentAudiences: true,
  commentsCursor: 'comment-cur-2',
  events: [{ id: 'ev-1', kind: 'labeled', actor: { login: 'alice', name: null, avatarUrl: null }, createdAt: '2026-11-20T12:00:00.000Z', detail: 'bug' }],
  linkedPullRequests: [{ repository: 'org/repo-alpha', number: 7, title: 'Fix', url: 'https://ghe.internal.test/org/repo-alpha/pull/7', state: 'open', isDraft: false, closesIssue: true }]
};

const SAMPLE_TRACKER_CONNECTION = {
  tracker: 'linear',
  displayName: 'Linear',
  host: 'linear.app',
  scopeNoun: 'team',
  credential: { label: 'API Key', helpUrl: 'https://linear.app/settings/api', fields: [] },
  accountId: 'work-linear',
  connected: true,
  account: 'alice@acme.test',
  detail: null,
  workspace: 'Acme',
  scopes: [{ key: 'ENG', name: 'Engineering' }],
  fields: { region: 'us' }
};

async function setup(options = {}) {
  const frames = [];
  const sockets = [];
  let uuidSeq = 0;
  let configRequestId = '';
  const kit = {
    util: {
      generateRandomUUID: () => 'iss-cmd-' + (++uuidSeq),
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
              environmentId: options.environmentId ?? 'env-issues',
              label: 'Issues Test',
              serverVersion: 'test',
              orchestrationProtocolVersion: 2
            };
          } else if (url.endsWith('/oauth/token')) {
            value = { access_token: options.accessToken ?? 'SYNTHETIC_TOKEN', token_type: 'Bearer', expires_in: 3600 };
          } else if (url.endsWith('/api/auth/session')) {
            if (options.sessionPromise) {
              return await options.sessionPromise;
            }
            if (options.failSession) {
              return { responseCode: 404, result: '{}' };
            }
            value = options.sessionState ?? {
              authenticated: true,
              permissions: FULL_PERMISSIONS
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
                  environmentId: options.environmentId ?? 'env-issues',
                  capabilities: options.capabilities ?? {
                    issues: true,
                    issueLinkedThreads: true,
                    issueTrackerAccounts: true,
                    linkedThreadRefreshes: true
                  }
                },
                providers: [],
                settings: options.settings ?? {}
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
              } else if (parsed.tag === 'issues.list') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: { _tag: 'Success', value: SAMPLE_ISSUE_LIST_RESULT }
                });
              } else if (parsed.tag === 'issues.detail') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: { _tag: 'Success', value: SAMPLE_ISSUE_DETAIL }
                });
              } else if (parsed.tag === 'issues.comments') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      comments: [
                        {
                          id: 'c-0',
                          author: { login: 'carol', name: 'Carol', avatarUrl: null },
                          body: 'Older comment',
                          createdAt: '2026-11-20T09:00:00.000Z',
                          url: null
                        }
                      ],
                      nextCursor: null
                    }
                  }
                });
              } else if (parsed.tag === 'issues.templates') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      templates: [
                        { key: 'bug', name: 'Bug report', about: 'Report a bug', title: '[Bug] ', body: 'Steps:', labels: ['bug'], assignees: ['alice'] }
                      ],
                      externalTemplates: [
                        { name: 'Security', about: 'Report privately', url: 'https://example.test/security' }
                      ],
                      blankIssuesEnabled: false
                    }
                  }
                });
              } else if (parsed.tag === 'issues.candidates') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      labels: [{ name: 'bug', color: 'ff0000', description: 'Bug' }],
                      assignees: [{ login: 'alice', name: 'Alice', avatarUrl: null, id: 'usr-1' }],
                      assigneeSearch: true,
                      truncated: false
                    }
                  }
                });
              } else if (parsed.tag === 'issues.linkedThreads') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      threads: [
                        { id: 'th-1', projectId: '  proj-opaque-1  ', title: 'Fix ENG-123', archivedAt: null, settled: false }
                      ]
                    }
                  }
                });
              } else if (parsed.tag === 'issues.create') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: { key: '99', displayKey: '#99', url: 'https://ghe.internal.test/org/repo-alpha/issues/99' }
                  }
                });
              } else if (parsed.tag === 'issueTrackers.list') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      trackers: [SAMPLE_TRACKER_CONNECTION],
                      accounts: [{ ...SAMPLE_TRACKER_CONNECTION, accountId: 'alt-linear', account: 'bob@acme.test' }],
                      bindings: { 'proj-1': { tracker: 'linear', scope: 'ENG', additionalScopes: ['OPS'] } },
                      accountBindings: { 'proj-2': { tracker: 'linear', accountId: 'alt-linear', scope: 'CORE', additionalScopes: [] } }
                    }
                  }
                });
              } else if (parsed.tag === 'issueTrackers.connect') {
                currentSocket.emit({
                  _tag: 'Exit',
                  requestId: parsed.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      ...SAMPLE_TRACKER_CONNECTION,
                      connected: parsed.payload.token !== null,
                      account: parsed.payload.token !== null ? 'alice@acme.test' : null
                    }
                  }
                });
              } else if (parsed.tag === 'pullRequests.subscribeLinkedThreadRefreshes') {
                // Controlled by test emissions
              } else if (
                parsed.tag === 'issues.comment' ||
                parsed.tag === 'issues.update' ||
                parsed.tag === 'issues.setState' ||
                parsed.tag === 'issues.react' ||
                parsed.tag === 'issueTrackers.bindProject' ||
                parsed.tag === 'orchestration.dispatchCommand'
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
    'data:text/javascript;base64,' + Buffer.from(compiled + '\n// issues-instance ' + ++moduleId).toString('base64')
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

test('issue capability helpers hydrate from server.getConfig / subscribeServerConfig and reset on disconnect', async () => {
  // 1. Direct server.getConfig fallback path (subscribeServerConfig rejected)
  const fallback = await setup({
    rejectSubscribeConfig: true,
    capabilities: {
      issues: true,
      issueLinkedThreads: true,
      issueTrackerAccounts: true,
      linkedThreadRefreshes: true
    }
  });
  try {
    assert.equal(fallback.client.supportsIssues(), false);
    assert.equal(fallback.client.supportsIssueLinkedThreads(), false);
    assert.equal(fallback.client.supportsIssueTrackerAccounts(), false);
    assert.equal(fallback.client.supportsLinkedThreadRefreshes(), false);

    await fallback.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();

    assert.ok(fallback.frames.some((f) => f._tag === 'Request' && f.tag === 'server.getConfig'));
    assert.equal(fallback.client.supportsIssues(), true);
    assert.equal(fallback.client.supportsIssueLinkedThreads(), true);
    assert.equal(fallback.client.supportsIssueTrackerAccounts(), true);
    assert.equal(fallback.client.supportsLinkedThreadRefreshes(), true);

    fallback.client.disconnect();
    assert.equal(fallback.client.supportsIssues(), false);
    assert.equal(fallback.client.supportsIssueLinkedThreads(), false);
    assert.equal(fallback.client.supportsIssueTrackerAccounts(), false);
    assert.equal(fallback.client.supportsLinkedThreadRefreshes(), false);
  } finally {
    fallback.client.disconnect();
  }

  // 2. Partial capabilities stay false for omitted flags
  const partial = await setup({
    capabilities: {
      issues: true,
      issueLinkedThreads: false
    }
  });
  try {
    await partial.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(partial.client.supportsIssues(), true);
    assert.equal(partial.client.supportsIssueLinkedThreads(), false);
    assert.equal(partial.client.supportsIssueTrackerAccounts(), false);
    assert.equal(partial.client.supportsLinkedThreadRefreshes(), false);
  } finally {
    partial.client.disconnect();
  }
});

test('all 14 Issue/Tracker RPCs and 2 thread-issue commands send exact wire methods, verbatim opaque IDs, untrimmed bodies, and parse responses', async () => {
  const { client, frames } = await setup();
  try {
    await client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();

    // 1. issues.list
    const listed = await client.listIssues({
      state: 'open',
      involvement: 'assigned',
      projectId: '  proj-opaque-1  ',
      excludeProjectIds: ['  proj-excluded  '],
      host: '  ghe.internal.test  ',
      limit: 25,
      cursors: { '  proj-opaque-1  ': '  cur-prev  ' },
      refresh: true,
      query: '  sync bug  ',
      labels: ['  bug  '],
      assignee: '  alice  ',
      sort: 'created'
    });
    assert.equal(listed.entries.length, 1);
    assert.equal(listed.entries[0].key, '  42  ');
    assert.equal(listed.nextCursors['  proj-opaque-1  '], 'cursor-next-1');
    const listReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.list');
    assert.deepEqual(listReq.payload, {
      state: 'open',
      involvement: 'assigned',
      projectId: '  proj-opaque-1  ',
      excludeProjectIds: ['  proj-excluded  '],
      host: '  ghe.internal.test  ',
      limit: 25,
      cursors: { '  proj-opaque-1  ': '  cur-prev  ' },
      refresh: true,
      query: 'sync bug',
      labels: ['  bug  '],
      assignee: '  alice  ',
      sort: 'created'
    });

    // 2. issues.detail (default refresh=false + explicit refresh=true)
    const detail = await client.issueDetail(SAMPLE_ISSUE_REF);
    assert.equal(detail.body, '    preserved indented body\n');
    assert.equal(detail.comments.length, 1);
    assert.equal(detail.linkedPullRequests[0].number, 7);
    await client.issueDetail(SAMPLE_ISSUE_REF, true);
    const detailReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'issues.detail');
    assert.equal(detailReqs.length, 2);
    assert.deepEqual(detailReqs[0].payload, { ...SAMPLE_ISSUE_REF, refresh: false });
    assert.deepEqual(detailReqs[1].payload, { ...SAMPLE_ISSUE_REF, refresh: true });

    // 3. issues.comments
    const commentsPage = await client.issueComments(SAMPLE_ISSUE_REF, '  comment-cur-2  ');
    assert.equal(commentsPage.comments.length, 1);
    assert.equal(commentsPage.comments[0].id, 'c-0');
    assert.equal(commentsPage.nextCursor, null);
    const commentsReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.comments');
    assert.deepEqual(commentsReq.payload, { ...SAMPLE_ISSUE_REF, cursor: '  comment-cur-2  ' });

    // 4. issues.templates
    const templates = await client.issueTemplates(SAMPLE_SCOPE_REF);
    assert.equal(templates.templates.length, 1);
    assert.equal(templates.blankIssuesEnabled, false);
    const templatesReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.templates');
    assert.deepEqual(templatesReq.payload, SAMPLE_SCOPE_REF);

    // 5. issues.candidates (without and with query)
    const candidates = await client.issueCandidates(SAMPLE_SCOPE_REF);
    assert.equal(candidates.labels[0].name, 'bug');
    assert.equal(candidates.assignees[0].id, 'usr-1');
    await client.issueCandidates(SAMPLE_SCOPE_REF, '  ali  ');
    const candReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'issues.candidates');
    assert.equal(candReqs.length, 2);
    assert.deepEqual(candReqs[0].payload, SAMPLE_SCOPE_REF);
    assert.deepEqual(candReqs[1].payload, { ...SAMPLE_SCOPE_REF, query: 'ali' });

    // 6. issues.linkedThreads
    const linked = await client.issueLinkedThreads(SAMPLE_THREAD_KEY);
    assert.equal(linked.threads.length, 1);
    assert.equal(linked.threads[0].id, 'th-1');
    const linkedReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.linkedThreads');
    assert.deepEqual(linkedReq.payload, SAMPLE_THREAD_KEY);

    // 7. issues.create (untrimmed body preserved)
    const created = await client.createIssue({
      ...SAMPLE_SCOPE_REF,
      title: '  New Bug Title  ',
      body: '    code block\n  indented line  \n',
      labels: ['  bug  '],
      assignees: ['  usr-1  ']
    });
    assert.deepEqual(created, {
      key: '99',
      displayKey: '#99',
      url: 'https://ghe.internal.test/org/repo-alpha/issues/99'
    });
    const createReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.create');
    assert.deepEqual(createReq.payload, {
      ...SAMPLE_SCOPE_REF,
      title: 'New Bug Title',
      body: '    code block\n  indented line  \n',
      labels: ['  bug  '],
      assignees: ['  usr-1  ']
    });

    // 8. issues.comment (untrimmed body + optional audience)
    await client.commentOnIssue(SAMPLE_ISSUE_REF, '    indented comment\n  keep spaces  ', 'internal');
    await client.commentOnIssue(SAMPLE_ISSUE_REF, '  public note  ');
    const commentReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'issues.comment');
    assert.equal(commentReqs.length, 2);
    assert.deepEqual(commentReqs[0].payload, {
      ...SAMPLE_ISSUE_REF,
      body: '    indented comment\n  keep spaces  ',
      audience: 'internal'
    });
    assert.deepEqual(commentReqs[1].payload, {
      ...SAMPLE_ISSUE_REF,
      body: '  public note  '
    });
    assert.equal('audience' in commentReqs[1].payload, false);

    // 9. issues.update (untrimmed body preserved)
    await client.updateIssue(SAMPLE_ISSUE_REF, {
      title: '  Updated Title  ',
      body: '    leading spaces preserved  ',
      labels: ['  bug  ', '  p0  '],
      assignees: ['  alice  ']
    });
    const updateReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.update');
    assert.deepEqual(updateReq.payload, {
      ...SAMPLE_ISSUE_REF,
      title: 'Updated Title',
      body: '    leading spaces preserved  ',
      labels: ['  bug  ', '  p0  '],
      assignees: ['  alice  ']
    });

    // 10. issues.setState
    await client.setIssueState(SAMPLE_ISSUE_REF, '  In Progress  ');
    const setStateReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issues.setState');
    assert.deepEqual(setStateReq.payload, { ...SAMPLE_ISSUE_REF, state: '  In Progress  ' });

    // 11. issues.react (with and without subjectId)
    await client.reactToIssue(SAMPLE_ISSUE_REF, 'rocket', true, '  comment-node-1  ');
    await client.reactToIssue(SAMPLE_ISSUE_REF, 'thumbs-up', false);
    const reactReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'issues.react');
    assert.equal(reactReqs.length, 2);
    assert.deepEqual(reactReqs[0].payload, {
      ...SAMPLE_ISSUE_REF,
      subjectId: '  comment-node-1  ',
      content: 'rocket',
      reacted: true
    });
    assert.deepEqual(reactReqs[1].payload, {
      ...SAMPLE_ISSUE_REF,
      content: 'thumbs-up',
      reacted: false
    });
    assert.equal('subjectId' in reactReqs[1].payload, false);

    // 12. issueTrackers.list
    const trackers = await client.listIssueTrackers();
    assert.equal(trackers.trackers.length, 1);
    assert.equal(trackers.accounts.length, 1);
    assert.equal(trackers.bindings['proj-1'].scope, 'ENG');
    assert.equal(trackers.accountBindings['proj-2'].accountId, 'alt-linear');
    const listTrackersReq = frames.find((f) => f._tag === 'Request' && f.tag === 'issueTrackers.list');
    assert.deepEqual(listTrackersReq.payload, {});

    // 13. issueTrackers.connect (token + fields + addAccount, and token: null disconnect with accountId)
    const connected = await client.connectIssueTracker({
      tracker: 'linear',
      addAccount: true,
      token: '  lin_api_secret  ',
      fields: { siteUrl: '  https://acme.atlassian.net  ' }
    });
    assert.equal(connected.connected, true);
    const disconnected = await client.connectIssueTracker({
      tracker: 'linear',
      accountId: 'work-linear',
      token: null
    });
    assert.equal(disconnected.connected, false);
    const connectReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'issueTrackers.connect');
    assert.equal(connectReqs.length, 2);
    assert.deepEqual(connectReqs[0].payload, {
      tracker: 'linear',
      addAccount: true,
      token: 'lin_api_secret',
      fields: { siteUrl: 'https://acme.atlassian.net' }
    });
    assert.deepEqual(connectReqs[1].payload, {
      tracker: 'linear',
      accountId: 'work-linear',
      token: null
    });

    // 14. issueTrackers.bindProject (binding object and binding: null + accountId)
    await client.bindIssueTrackerProject({
      projectId: '  proj-opaque-1  ',
      binding: {
        tracker: 'linear',
        accountId: 'work-linear',
        scope: '  ENG  ',
        additionalScopes: ['  OPS  ']
      }
    });
    await client.bindIssueTrackerProject({
      projectId: '  proj-opaque-1  ',
      binding: null,
      accountId: 'work-linear'
    });
    const bindReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'issueTrackers.bindProject');
    assert.equal(bindReqs.length, 2);
    assert.deepEqual(bindReqs[0].payload, {
      projectId: '  proj-opaque-1  ',
      binding: {
        tracker: 'linear',
        accountId: 'work-linear',
        scope: '  ENG  ',
        additionalScopes: ['  OPS  ']
      }
    });
    assert.deepEqual(bindReqs[1].payload, {
      projectId: '  proj-opaque-1  ',
      binding: null,
      accountId: 'work-linear'
    });

    // 15 & 16. linkThreadIssue / unlinkThreadIssue via orchestration.dispatchCommand
    await client.linkThreadIssue('  thread-opaque-1  ', SAMPLE_THREAD_LINK);
    await client.unlinkThreadIssue('  thread-opaque-1  ', SAMPLE_THREAD_KEY);
    const dispatchReqs = frames.filter((f) => f._tag === 'Request' && f.tag === 'orchestration.dispatchCommand');
    assert.equal(dispatchReqs.length, 2);
    assert.deepEqual(dispatchReqs[0].payload, {
      type: 'thread.issue.link',
      commandId: 'iss-cmd-1',
      threadId: '  thread-opaque-1  ',
      ...SAMPLE_THREAD_LINK
    });
    assert.deepEqual(dispatchReqs[1].payload, {
      type: 'thread.issue.unlink',
      commandId: 'iss-cmd-2',
      threadId: '  thread-opaque-1  ',
      ...SAMPLE_THREAD_KEY
    });

    // Validation fails before sending any WS frames
    const beforeValidation = frames.length;
    await assert.rejects(client.listIssues({ state: 'invalid' }), /状态/);
    await assert.rejects(client.issueComments(SAMPLE_ISSUE_REF, '   '), /游标/);
    await assert.rejects(client.commentOnIssue(SAMPLE_ISSUE_REF, '   '), /评论/);
    await assert.rejects(client.updateIssue(SAMPLE_ISSUE_REF, {}), /至少需要/);
    await assert.rejects(client.reactToIssue(SAMPLE_ISSUE_REF, 'not-an-emoji', true), /表情/);
    await assert.rejects(
      client.connectIssueTracker({ tracker: 'linear', addAccount: true, token: null }),
      /凭据/
    );
    await assert.rejects(
      client.linkThreadIssue('thread-1', { ...SAMPLE_THREAD_LINK, url: 'javascript:alert(1)' }),
      /链接/
    );
    assert.equal(frames.length, beforeValidation);
  } finally {
    client.disconnect();
  }
});

test('fail-closed permission gating blocks unconfirmed sessions, enforces granular scopes, and honors legacy orchestration:operate fallback with zero leaked WS frames', async () => {
  const assertAllBlocked = async (client, frames, pattern = /权限/) => {
    const before = frames.length;
    await assert.rejects(client.listIssues({ state: 'open' }), pattern);
    await assert.rejects(client.issueDetail(SAMPLE_ISSUE_REF), pattern);
    await assert.rejects(client.issueComments(SAMPLE_ISSUE_REF, 'cur-1'), pattern);
    await assert.rejects(client.issueTemplates(SAMPLE_SCOPE_REF), pattern);
    await assert.rejects(client.issueCandidates(SAMPLE_SCOPE_REF), pattern);
    await assert.rejects(client.issueLinkedThreads(SAMPLE_THREAD_KEY), pattern);
    await assert.rejects(client.listIssueTrackers(), pattern);
    assert.throws(() => client.subscribeLinkedThreadRefreshes(() => {}), pattern);
    await assert.rejects(
      client.createIssue({ ...SAMPLE_SCOPE_REF, title: 'T', body: '', labels: [], assignees: [] }),
      pattern
    );
    await assert.rejects(client.commentOnIssue(SAMPLE_ISSUE_REF, 'hello'), pattern);
    await assert.rejects(client.updateIssue(SAMPLE_ISSUE_REF, { title: 'T2' }), pattern);
    await assert.rejects(client.setIssueState(SAMPLE_ISSUE_REF, 'Closed'), pattern);
    await assert.rejects(client.reactToIssue(SAMPLE_ISSUE_REF, 'thumbs-up', true), pattern);
    await assert.rejects(client.connectIssueTracker({ tracker: 'linear', token: 'tok' }), pattern);
    await assert.rejects(client.bindIssueTrackerProject({ projectId: 'p1', binding: null }), pattern);
    await assert.rejects(client.linkThreadIssue('th-1', SAMPLE_THREAD_LINK), pattern);
    await assert.rejects(client.unlinkThreadIssue('th-1', SAMPLE_THREAD_KEY), pattern);
    assert.equal(frames.length, before);
  };

  // 1. Delayed /api/auth/session (sessionAccess === undefined) fails closed for ALL methods
  let resolveSession;
  const sessionPromise = new Promise((resolve) => {
    resolveSession = resolve;
  });
  const delayed = await setup({ sessionPromise });
  try {
    await delayed.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(delayed.client.sessionAccess, undefined);
    assert.equal(delayed.client.canReadIssues(), false);
    assert.equal(delayed.client.canWriteIssues(), false);
    assert.equal(delayed.client.canManageIssueTrackers(), false);

    await assertAllBlocked(delayed.client, delayed.frames, /尚未确认/);

    // Once session confirms, capabilities unlock
    resolveSession({
      responseCode: 200,
      result: JSON.stringify({ authenticated: true, permissions: FULL_PERMISSIONS })
    });
    await flushMicrotasks();
    assert.equal(delayed.client.canReadIssues(), true);
    assert.equal(delayed.client.canWriteIssues(), true);
    assert.equal(delayed.client.canManageIssueTrackers(), true);
    const listed = await delayed.client.listIssues({ state: 'open' });
    assert.equal(listed.entries.length, 1);
  } finally {
    resolveSession?.({ responseCode: 404, result: '{}' });
    delayed.client.disconnect();
  }

  // 2. Failed /api/auth/session (HTTP 404 -> sessionAccess === undefined) fails closed for ALL methods
  const failedSession = await setup({ failSession: true });
  try {
    await failedSession.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(failedSession.client.sessionAccess, undefined);
    assert.equal(failedSession.client.canReadIssues(), false);
    assert.equal(failedSession.client.canWriteIssues(), false);
    assert.equal(failedSession.client.canManageIssueTrackers(), false);
    await assertAllBlocked(failedSession.client, failedSession.frames, /尚未确认/);
  } finally {
    failedSession.client.disconnect();
  }

  // 3. orchestration:read only: reads + refresh stream work; write/settings/operate fail closed with ZERO WS frames
  const readOnly = await setup({ sessionState: { authenticated: true, permissions: ['orchestration:read'] } });
  try {
    await readOnly.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(readOnly.client.canReadIssues(), true);
    assert.equal(readOnly.client.canWriteIssues(), false);
    assert.equal(readOnly.client.canManageIssueTrackers(), false);

    assert.equal((await readOnly.client.listIssues({ state: 'open' })).entries.length, 1);
    assert.equal((await readOnly.client.issueDetail(SAMPLE_ISSUE_REF)).key, '  42  ');
    assert.equal((await readOnly.client.listIssueTrackers()).trackers.length, 1);
    const unsub = readOnly.client.subscribeLinkedThreadRefreshes(() => {});
    unsub();

    const beforeDenied = readOnly.frames.length;
    await assert.rejects(
      readOnly.client.createIssue({ ...SAMPLE_SCOPE_REF, title: 'T', body: '', labels: [], assignees: [] }),
      /没有修改议题的权限/
    );
    await assert.rejects(readOnly.client.commentOnIssue(SAMPLE_ISSUE_REF, 'hello'), /没有修改议题的权限/);
    await assert.rejects(readOnly.client.updateIssue(SAMPLE_ISSUE_REF, { title: 'T2' }), /没有修改议题的权限/);
    await assert.rejects(readOnly.client.setIssueState(SAMPLE_ISSUE_REF, 'Closed'), /没有修改议题的权限/);
    await assert.rejects(readOnly.client.reactToIssue(SAMPLE_ISSUE_REF, 'thumbs-up', true), /没有修改议题的权限/);
    await assert.rejects(readOnly.client.connectIssueTracker({ tracker: 'linear', token: 'tok' }), /没有管理议题源的权限/);
    await assert.rejects(readOnly.client.bindIssueTrackerProject({ projectId: 'p1', binding: null }), /没有管理议题源的权限/);
    await assert.rejects(readOnly.client.linkThreadIssue('th-1', SAMPLE_THREAD_LINK), /没有关联会话议题的权限/);
    await assert.rejects(readOnly.client.unlinkThreadIssue('th-1', SAMPLE_THREAD_KEY), /没有关联会话议题的权限/);
    assert.equal(readOnly.frames.length, beforeDenied);
  } finally {
    readOnly.client.disconnect();
  }

  // 4. Granular permissions: ['orchestration:read', 'orchestration:operate'] MUST NOT satisfy source-control:write or settings:write
  const granularOperate = await setup({
    sessionState: { authenticated: true, permissions: ['orchestration:read', 'orchestration:operate'] }
  });
  try {
    await granularOperate.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(granularOperate.client.canReadIssues(), true);
    assert.equal(granularOperate.client.canWriteIssues(), false);
    assert.equal(granularOperate.client.canManageIssueTrackers(), false);

    // orchestration:read and orchestration:operate succeed
    await granularOperate.client.listIssues({ state: 'open' });
    await granularOperate.client.linkThreadIssue('th-1', SAMPLE_THREAD_LINK);
    await granularOperate.client.unlinkThreadIssue('th-1', SAMPLE_THREAD_KEY);

    // source-control:write and settings:write fail closed with ZERO WS frames
    const beforeGranular = granularOperate.frames.length;
    await assert.rejects(
      granularOperate.client.createIssue({ ...SAMPLE_SCOPE_REF, title: 'T', body: '', labels: [], assignees: [] }),
      /权限/
    );
    await assert.rejects(granularOperate.client.commentOnIssue(SAMPLE_ISSUE_REF, 'hi'), /权限/);
    await assert.rejects(granularOperate.client.updateIssue(SAMPLE_ISSUE_REF, { title: 'T' }), /权限/);
    await assert.rejects(granularOperate.client.setIssueState(SAMPLE_ISSUE_REF, 'Closed'), /权限/);
    await assert.rejects(granularOperate.client.reactToIssue(SAMPLE_ISSUE_REF, 'heart', true), /权限/);
    await assert.rejects(granularOperate.client.connectIssueTracker({ tracker: 'linear', token: 'tok' }), /权限/);
    await assert.rejects(granularOperate.client.bindIssueTrackerProject({ projectId: 'p1', binding: null }), /权限/);
    assert.equal(granularOperate.frames.length, beforeGranular);
  } finally {
    granularOperate.client.disconnect();
  }

  // 5. Legacy scopes: ['orchestration:read', 'orchestration:operate'] (no permissions field) satisfies source-control:write & settings:write
  const legacyOperate = await setup({
    sessionState: { authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }
  });
  try {
    await legacyOperate.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();
    assert.equal(legacyOperate.client.canReadIssues(), true);
    assert.equal(legacyOperate.client.canWriteIssues(), true);
    assert.equal(legacyOperate.client.canManageIssueTrackers(), true);

    assert.equal((await legacyOperate.client.listIssues({ state: 'open' })).entries.length, 1);
    await legacyOperate.client.commentOnIssue(SAMPLE_ISSUE_REF, 'legacy write works');
    await legacyOperate.client.connectIssueTracker({ tracker: 'linear', token: 'legacy-tok' });
    await legacyOperate.client.bindIssueTrackerProject({ projectId: 'p1', binding: null });
    await legacyOperate.client.linkThreadIssue('th-1', SAMPLE_THREAD_LINK);
  } finally {
    legacyOperate.client.disconnect();
  }

  // 6. Disconnected client rejects all methods before touching network
  const offline = await setup();
  await assertAllBlocked(offline.client, offline.frames, /先连接/);
});

test('in-flight issue/tracker RPCs reject on disconnect or reconnect generation change', async () => {
  // 1. Mid-flight disconnect
  const held = [];
  const envDisconnect = await setup({
    onRequest: (req, sock) => {
      if (
        req.tag.startsWith('issues.') ||
        req.tag.startsWith('issueTrackers.') ||
        req.tag === 'orchestration.dispatchCommand'
      ) {
        held.push({ req, sock });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await envDisconnect.client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();

    const pending = [
      assert.rejects(envDisconnect.client.listIssues({ state: 'open' }), /连接已变更|断开/),
      assert.rejects(envDisconnect.client.issueDetail(SAMPLE_ISSUE_REF), /连接已变更|断开/),
      assert.rejects(envDisconnect.client.commentOnIssue(SAMPLE_ISSUE_REF, 'in flight'), /连接已变更|断开/),
      assert.rejects(envDisconnect.client.connectIssueTracker({ tracker: 'linear', token: 'tok' }), /连接已变更|断开/),
      assert.rejects(envDisconnect.client.bindIssueTrackerProject({ projectId: 'p1', binding: null }), /连接已变更|断开/),
      assert.rejects(envDisconnect.client.linkThreadIssue('th-1', SAMPLE_THREAD_LINK), /连接已变更|断开/)
    ];
    await flushMicrotasks();
    assert.equal(held.length, 6);

    envDisconnect.client.disconnect();

    await Promise.all(pending);
  } finally {
    envDisconnect.client.disconnect();
  }

  // 2. Mid-flight reconnect invalidates in-flight calls and stale-generation responses
  const heldReconnect = [];
  const envReconnect = await setup({
    onRequest: (req, sock) => {
      if (req.tag === 'issues.list' || req.tag === 'issues.detail') {
        heldReconnect.push({ req, sock });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await envReconnect.client.connect('https://issues.test', 'synthetic-1');
    await flushMicrotasks();

    const pList = assert.rejects(envReconnect.client.listIssues({ state: 'open' }), /正在鉴权|连接已变更|断开/);
    const pDetail = assert.rejects(envReconnect.client.issueDetail(SAMPLE_ISSUE_REF), /正在鉴权|连接已变更|断开/);
    await flushMicrotasks();
    assert.equal(heldReconnect.length, 2);

    await envReconnect.client.connect('https://issues.test', 'synthetic-2');
    await flushMicrotasks();

    // Late response on the stale socket cannot resolve the stale calls
    heldReconnect[0].sock.emit({
      _tag: 'Exit',
      requestId: heldReconnect[0].req.id,
      exit: { _tag: 'Success', value: SAMPLE_ISSUE_LIST_RESULT }
    });
    await Promise.all([pList, pDetail]);

    // 3. Same-tick race: Exit(Success) resolves rpc.request right before disconnect increments generation
    const raceHeld = [];
    const envRace = await setup({
      onRequest: (req, sock) => {
        if (req.tag === 'issues.list' || req.tag === 'issues.comment' || req.tag === 'issueTrackers.connect') {
          raceHeld.push({ req, sock });
          return 'handled';
        }
        return undefined;
      }
    });
    try {
      await envRace.client.connect('https://issues.test', 'synthetic-race');
      await flushMicrotasks();
      const pRaceList = assert.rejects(envRace.client.listIssues({ state: 'open' }), /连接已变更/);
      const pRaceComment = assert.rejects(envRace.client.commentOnIssue(SAMPLE_ISSUE_REF, 'race'), /连接已变更/);
      const pRaceConnect = assert.rejects(
        envRace.client.connectIssueTracker({ tracker: 'linear', token: 'race-tok' }),
        /连接已变更/
      );
      await flushMicrotasks();
      assert.equal(raceHeld.length, 3);
      // Emit Success for all 3, then synchronously disconnect before microtask continuation runs
      raceHeld[0].sock.emit({ _tag: 'Exit', requestId: raceHeld[0].req.id, exit: { _tag: 'Success', value: SAMPLE_ISSUE_LIST_RESULT } });
      raceHeld[1].sock.emit({ _tag: 'Exit', requestId: raceHeld[1].req.id, exit: { _tag: 'Success', value: null } });
      raceHeld[2].sock.emit({ _tag: 'Exit', requestId: raceHeld[2].req.id, exit: { _tag: 'Success', value: SAMPLE_TRACKER_CONNECTION } });
      envRace.client.disconnect();
      await Promise.all([pRaceList, pRaceComment, pRaceConnect]);
    } finally {
      envRace.client.disconnect();
    }
  } finally {
    envReconnect.client.disconnect();
  }
});

test('subscribeLinkedThreadRefreshes delivers revisions, cancels idempotently, and cleans up on disconnect, reconnect, enterBackground, and socket failure', async () => {
  const { client, frames, socket } = await setup();
  try {
    await client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();

    // 1. Delivers numeric revisions + idempotent unsubscribe sends exactly one Interrupt
    const revisions = [];
    const errors = [];
    const unsub = client.subscribeLinkedThreadRefreshes(
      (rev) => revisions.push(rev),
      (err) => errors.push(err)
    );
    await flushMicrotasks();

    const subReq = frames.find((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes');
    assert.ok(subReq);
    assert.deepEqual(subReq.payload, {});

    socket().emit({
      _tag: 'Chunk',
      requestId: subReq.id,
      values: [0, 3, '7', { unexpected: true }]
    });
    assert.deepEqual(revisions, [0, 3, 7, 0]);
    assert.equal(errors.length, 0);

    unsub();
    unsub();
    assert.equal(frames.filter((f) => f._tag === 'Interrupt' && f.requestId === subReq.id).length, 1);

    // Late chunks after unsubscribe are ignored
    socket().emit({ _tag: 'Chunk', requestId: subReq.id, values: [99] });
    assert.deepEqual(revisions, [0, 3, 7, 0]);
    assert.equal(errors.length, 0);

    // 2. enterBackground cancels stream with Interrupt and blocks late chunks
    const bgRevs = [];
    const bgErrors = [];
    const bgUnsub = client.subscribeLinkedThreadRefreshes((r) => bgRevs.push(r), (e) => bgErrors.push(e));
    const bgReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    client.enterBackground();
    assert.equal(frames.filter((f) => f._tag === 'Interrupt' && f.requestId === bgReq.id).length, 1);
    socket().emit({ _tag: 'Chunk', requestId: bgReq.id, values: [12] });
    assert.deepEqual(bgRevs, []);
    assert.equal(bgErrors.length, 0);
    bgUnsub();
    assert.equal(frames.filter((f) => f._tag === 'Interrupt' && f.requestId === bgReq.id).length, 1);

    // 3. Server Exit(Failure) notifies onError once with RpcFailure
    const authErrors = [];
    client.subscribeLinkedThreadRefreshes(() => {}, (e) => authErrors.push(e));
    const authReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    socket().emit({
      _tag: 'Exit',
      requestId: authReq.id,
      exit: {
        _tag: 'Failure',
        cause: { _id: 'Cause', reasons: [{ _tag: 'Fail', error: { _tag: 'EnvironmentAuthorizationError', message: 'missing scope' } }] }
      }
    });
    await flushMicrotasks();
    assert.equal(authErrors.length, 1);
    assert.ok(authErrors[0] instanceof wireMod.RpcFailure);
    assert.equal(authErrors[0].errorTag, 'EnvironmentAuthorizationError');

    // 4. Reconnect isolates old socket chunks
    const staleRevs = [];
    const staleErrors = [];
    client.subscribeLinkedThreadRefreshes((r) => staleRevs.push(r), (e) => staleErrors.push(e));
    const staleReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    const oldSocket = socket();
    await client.connect('https://issues.test', 'synthetic-2');
    await flushMicrotasks();
    oldSocket.emit({ _tag: 'Chunk', requestId: staleReq.id, values: [42] });
    assert.deepEqual(staleRevs, []);
    assert.equal(staleErrors.length, 0);

    // 5. Deliberate disconnect tears down cleanly without firing onError
    const discRevs = [];
    const discErrors = [];
    client.subscribeLinkedThreadRefreshes((r) => discRevs.push(r), (e) => discErrors.push(e));
    const discReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    const discSocket = socket();
    client.disconnect();
    await flushMicrotasks();
    discSocket.emit({ _tag: 'Chunk', requestId: discReq.id, values: [77] });
    assert.deepEqual(discRevs, []);
    assert.equal(discErrors.length, 0);

    // 6. Unexpected socket drop notifies onError once without retry storm
    await client.connect('https://issues.test', 'synthetic-3');
    await flushMicrotasks();
    const dropErrors = [];
    const reqsBeforeDrop = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').length;
    client.subscribeLinkedThreadRefreshes(() => {}, (e) => dropErrors.push(e));
    assert.equal(
      frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').length,
      reqsBeforeDrop + 1
    );
    socket().emitClose({ code: 1006, reason: 'network lost' });
    await flushMicrotasks();
    assert.equal(dropErrors.length, 1);
    assert.equal(
      frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').length,
      reqsBeforeDrop + 1
    );
  } finally {
    client.disconnect();
  }
});

test('subscribeLinkedThreadRefreshes invokes onEnded at most once on enterBackground, stream exit, disconnect, and generation change, but not on explicit unsubscribe', async () => {
  const { client, frames, socket } = await setup();
  try {
    await client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();

    // 1. Explicit caller unsubscribe does NOT invoke onEnded (even after later enterBackground/disconnect)
    let explicitEnded = 0;
    const explicitErrors = [];
    const explicitUnsub = client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => explicitErrors.push(e),
      () => { explicitEnded += 1; }
    );
    explicitUnsub();
    explicitUnsub();
    client.enterBackground();
    assert.equal(explicitEnded, 0);
    assert.equal(explicitErrors.length, 0);

    // 2. enterBackground invokes onEnded once WITHOUT invoking onError; subsequent unsub/disconnect does not fire again
    let bgEnded = 0;
    const bgErrors = [];
    const bgUnsub = client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => bgErrors.push(e),
      () => { bgEnded += 1; }
    );
    const bgReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    client.enterBackground();
    assert.equal(bgEnded, 1);
    assert.equal(bgErrors.length, 0);
    bgUnsub();
    socket().emit({ _tag: 'Exit', requestId: bgReq.id, exit: { _tag: 'Success', value: null } });
    await flushMicrotasks();
    assert.equal(bgEnded, 1);
    assert.equal(bgErrors.length, 0);

    // 3. Stream completion (Exit Success) invokes onEnded once and onError once
    let completeEnded = 0;
    const completeErrors = [];
    const completeUnsub = client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => completeErrors.push(e),
      () => { completeEnded += 1; }
    );
    const completeReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    socket().emit({ _tag: 'Exit', requestId: completeReq.id, exit: { _tag: 'Success', value: null } });
    await flushMicrotasks();
    assert.equal(completeEnded, 1);
    assert.equal(completeErrors.length, 1);
    completeUnsub();
    client.enterBackground();
    assert.equal(completeEnded, 1);

    // 4. Stream rejection (Exit Failure) invokes onEnded once and onError once
    let failEnded = 0;
    const failErrors = [];
    client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => failErrors.push(e),
      () => { failEnded += 1; }
    );
    const failReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    socket().emit({
      _tag: 'Exit',
      requestId: failReq.id,
      exit: {
        _tag: 'Failure',
        cause: { _id: 'Cause', reasons: [{ _tag: 'Fail', error: { _tag: 'EnvironmentAuthorizationError', message: 'revoked' } }] }
      }
    });
    await flushMicrotasks();
    assert.equal(failEnded, 1);
    assert.equal(failErrors.length, 1);
    assert.ok(failErrors[0] instanceof wireMod.RpcFailure);

    // 5. Deliberate disconnect invokes onEnded once WITHOUT onError and does not double-fire on late Exit
    let discEnded = 0;
    const discErrors = [];
    client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => discErrors.push(e),
      () => { discEnded += 1; }
    );
    const discReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    const discSock = socket();
    client.disconnect();
    await flushMicrotasks();
    discSock.emit({ _tag: 'Exit', requestId: discReq.id, exit: { _tag: 'Success', value: null } });
    await flushMicrotasks();
    assert.equal(discEnded, 1);
    assert.equal(discErrors.length, 0);

    // 6. Unexpected socket close invokes onEnded once and onError once
    await client.connect('https://issues.test', 'synthetic-2');
    await flushMicrotasks();
    let dropEnded = 0;
    const dropErrors = [];
    client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => dropErrors.push(e),
      () => { dropEnded += 1; }
    );
    socket().emitClose({ code: 1006, reason: 'dropped' });
    await flushMicrotasks();
    assert.equal(dropEnded, 1);
    assert.equal(dropErrors.length, 1);

    // 7. Reconnect (generation change) invokes onEnded once without onError
    await client.connect('https://issues.test', 'synthetic-3');
    await flushMicrotasks();
    let reconnEnded = 0;
    const reconnErrors = [];
    client.subscribeLinkedThreadRefreshes(
      () => {},
      (e) => reconnErrors.push(e),
      () => { reconnEnded += 1; }
    );
    await client.connect('https://issues.test', 'synthetic-4');
    await flushMicrotasks();
    assert.equal(reconnEnded, 1);
    assert.equal(reconnErrors.length, 0);

    // 8. Mid-stream generation/rpc change before chunk invokes onEnded once without onError or onRefresh
    let genEnded = 0;
    const genErrors = [];
    const genRevs = [];
    client.subscribeLinkedThreadRefreshes(
      (r) => genRevs.push(r),
      (e) => genErrors.push(e),
      () => { genEnded += 1; }
    );
    const genReq = frames.filter((f) => f._tag === 'Request' && f.tag === 'pullRequests.subscribeLinkedThreadRefreshes').at(-1);
    const prevRpc = client.rpc;
    client.generation += 1;
    prevRpc.receive(JSON.stringify({ _tag: 'Chunk', requestId: genReq.id, values: [5] }));
    prevRpc.receive(JSON.stringify({ _tag: 'Chunk', requestId: genReq.id, values: [6] }));
    prevRpc.receive(JSON.stringify({ _tag: 'Exit', requestId: genReq.id, exit: { _tag: 'Success', value: null } }));
    await flushMicrotasks();
    assert.equal(genEnded, 1);
    assert.equal(genErrors.length, 0);
    assert.deepEqual(genRevs, []);
  } finally {
    client.disconnect();
  }
});

test('Exit(Failure) decodes IssueUnavailableError, IssueOperationError, EnvironmentAuthorizationError, and IssueTrackerConnectionError with intact hyphenated errorReason', async () => {
  const cases = [
    {
      tag: 'issues.list',
      cause: {
        _id: 'Cause',
        reasons: [{ _tag: 'Fail', error: { _tag: 'IssueUnavailableError', reason: 'tool-missing', message: 'gh CLI is not installed' } }]
      },
      call: (c) => c.listIssues({ state: 'open' }),
      expectTag: 'IssueUnavailableError',
      expectReason: 'tool-missing',
      expectMessage: 'gh CLI is not installed',
      isUnavailable: true,
      isReadOnly: false,
      isAuth: false
    },
    {
      tag: 'issues.comment',
      cause: {
        _tag: 'Fail',
        error: { _tag: 'IssueOperationError', reason: 'read-only', message: 'Issue belongs to an unbound project' }
      },
      call: (c) => c.commentOnIssue(SAMPLE_ISSUE_REF, 'attempt write'),
      expectTag: 'IssueOperationError',
      expectReason: 'read-only',
      expectMessage: 'Issue belongs to an unbound project',
      isUnavailable: false,
      isReadOnly: true,
      isAuth: false
    },
    {
      tag: 'issues.detail',
      cause: {
        _id: 'Cause',
        reasons: [{ _tag: 'Fail', error: { _tag: 'EnvironmentAuthorizationError', message: 'Missing required scope orchestration:read' } }]
      },
      call: (c) => c.issueDetail(SAMPLE_ISSUE_REF),
      expectTag: 'EnvironmentAuthorizationError',
      expectReason: '',
      expectMessage: 'Missing required scope orchestration:read',
      isUnavailable: false,
      isReadOnly: false,
      isAuth: true
    },
    {
      tag: 'issueTrackers.connect',
      cause: {
        _id: 'Cause',
        reasons: [{ _tag: 'Fail', error: { _tag: 'IssueTrackerConnectionError', reason: 'rejected', message: 'Linear rejected the API key' } }]
      },
      call: (c) => c.connectIssueTracker({ tracker: 'linear', token: 'bad-token' }),
      expectTag: 'IssueTrackerConnectionError',
      expectReason: 'rejected',
      expectMessage: 'Linear rejected the API key',
      isUnavailable: false,
      isReadOnly: false,
      isAuth: false
    }
  ];

  let activeCase = null;
  const { client } = await setup({
    onRequest: (req, sock) => {
      if (activeCase && req.tag === activeCase.tag) {
        sock.emit({
          _tag: 'Exit',
          requestId: req.id,
          exit: { _tag: 'Failure', cause: activeCase.cause }
        });
        return 'handled';
      }
      return undefined;
    }
  });
  try {
    await client.connect('https://issues.test', 'synthetic');
    await flushMicrotasks();

    for (const tc of cases) {
      activeCase = tc;
      let caught = null;
      try {
        await tc.call(client);
      } catch (err) {
        caught = err;
      }
      assert.ok(caught instanceof wireMod.RpcFailure, `${tc.expectTag} should decode to RpcFailure`);
      assert.equal(caught.known, true);
      assert.equal(caught.errorTag, tc.expectTag);
      assert.equal(caught.errorReason, tc.expectReason);
      assert.equal(caught.errorMessage, tc.expectMessage);
      assert.equal(issuesMod.isIssueUnavailableError(caught), tc.isUnavailable);
      assert.equal(issuesMod.isIssueReadOnlyError(caught), tc.isReadOnly);
      assert.equal(issuesMod.isIssueAuthorizationError(caught), tc.isAuth);
    }
  } finally {
    client.disconnect();
  }
});

test('Batch 7B Round 16 P1 #1: T3Client.refreshSessionAccess enriches real workspace /api/auth/session response with verified token/cloud principal', async () => {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const realTokenA = `${b64u({ v: 1, kind: 'session', sid: 'sess-workspace-A', sub: 'pairing-link', iat: 1, exp: 9999999999 })}.hmacA`;
  const realTokenB = `${b64u({ v: 1, kind: 'session', sid: 'sess-workspace-B', sub: 'pairing-link', iat: 1, exp: 9999999999 })}.hmacB`;

  // Exact upstream EnvironmentAuth.getSessionState response shape (no sessionId/subject/userId/deviceId).
  const realServerSessionPayload = JSON.stringify({
    authenticated: true,
    auth: { policy: 'loopback-and-pairing' },
    scopes: ['orchestration:read'],
    permissions: ['orchestration:read', 'source-control:write'],
    sessionMethod: 'bearer-access-token'
  });

  const harnessA = await setup({
    accessToken: realTokenA,
    sessionPromise: Promise.resolve({ responseCode: 200, result: realServerSessionPayload })
  });
  const harnessB = await setup({
    accessToken: realTokenB,
    sessionPromise: Promise.resolve({ responseCode: 200, result: realServerSessionPayload })
  });
  try {
    await harnessA.client.connect('https://issues.test', 'pair-A');
    await harnessB.client.connect('https://issues.test', 'pair-B');
    await flushMicrotasks();

    assert.equal(harnessA.client.canReadIssues(), true);
    assert.equal(harnessA.client.canWriteIssues(), true);
    assert.equal(issuesMod.issueHasVerifiedSessionPrincipal(harnessA.client.sessionAccess), true);
    assert.equal(issuesMod.issueHasVerifiedSessionPrincipal(harnessB.client.sessionAccess), true);
    assert.equal(harnessA.client.sessionAccess.sessionId, 'sess-workspace-A');
    assert.equal(harnessB.client.sessionAccess.sessionId, 'sess-workspace-B');
    assert.notEqual(
      issuesMod.issueSessionPrincipalKey(harnessA.client.sessionAccess),
      issuesMod.issueSessionPrincipalKey(harnessB.client.sessionAccess)
    );
  } finally {
    harnessA.client.disconnect();
    harnessB.client.disconnect();
  }
});
