import {
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl, shellWireUrl, serverConfigWireUrl,
  hostPressureUrl, threadDeltaUrl, threadHandoffUrl, pastedSecretsUrl,
  agentToolsUrl, mcpGatewayUrl, threadGroupsUrl, compile, data
} from './load-core.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const wire = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hosts = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const cloud = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/Cloud.ts', import.meta.url), 'utf8'))
    .replace("import { url } from '@kit.ArkTS';",
      'const url = { URL: class extends URL { get params() { return this.searchParams; } }, URLParams: URLSearchParams };')
    .replace("'./Wire'", JSON.stringify(wire))
));
const devicePreviewUrl = data(compile(
  await readFile(new URL('../entry/src/main/ets/protocol/DevicePreview.ts', import.meta.url), 'utf8')
));
const markdownMediaCacheUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/services/MarkdownMediaCache.ets', import.meta.url), 'utf8'))
    .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
));
const worktreeSettingsUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
    .replace("'./Wire'", JSON.stringify(wire))
));
const directPolicyUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/services/DirectHttpPolicy.ets', import.meta.url), 'utf8'))
    .replace("import { http } from '@kit.NetworkKit';\n", '')
    .replace("'../protocol/Hosts'", JSON.stringify(hosts))
));
const dpopMockUrl = data('export const dpopSigner = { async proof() { return ""; }, async clear() {} };');
const kitNetUrl = data(`
  export const http = { RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 0 }, createHttp() { return { request() {}, destroy() {} }; } };
  export const webSocket = { createWebSocket() { return { on() {}, off() {}, connect() {}, send() {}, close() {} }; } };
`);
const kitArkUrl = data(`
  let uuidCounter = 0;
  export const util = { generateRandomUUID() { return 'uuid-p5-' + (++uuidCounter); } };
`);
const kitBasicUrl = data('export class BusinessError extends Error {}');

const clientSrc = (await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8'))
  .replace("'@kit.NetworkKit'", JSON.stringify(kitNetUrl))
  .replace("'@kit.ArkTS'", JSON.stringify(kitArkUrl))
  .replace("'@kit.BasicServicesKit'", JSON.stringify(kitBasicUrl))
  .replace("'./Dpop'", JSON.stringify(dpopMockUrl))
  .replace("'./DirectHttpPolicy'", JSON.stringify(directPolicyUrl))
  .replace("'./MarkdownMediaCache'", JSON.stringify(markdownMediaCacheUrl))
  .replace("'../protocol/Wire'", JSON.stringify(wire))
  .replace("'../protocol/Hosts'", JSON.stringify(hosts))
  .replace("'../protocol/Cloud'", JSON.stringify(cloud))
  .replace("'../protocol/Core'", JSON.stringify(coreUrl))
  .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
  .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
  .replace("'../protocol/R4'", JSON.stringify(r4Url))
  .replace("'../protocol/Mentions'", JSON.stringify(mentionsUrl))
  .replace("'../protocol/Files'", JSON.stringify(filesUrl))
  .replace("'../protocol/R5'", JSON.stringify(r5Url))
  .replace("'../protocol/FloatingStatus'", JSON.stringify(floatingStatusUrl))
  .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
  .replace("'../protocol/HtmlRender'", JSON.stringify(htmlRenderUrl))
  .replace("'../protocol/ThreadRepositories'", JSON.stringify(threadRepositoriesUrl))
  .replace("'../protocol/LinkedThread'", JSON.stringify(linkedThreadUrl))
  .replace("'../protocol/LinkBatch'", JSON.stringify(linkBatchUrl))
  .replace("'../protocol/ServerClock'", JSON.stringify(serverClockUrl))
  .replace("'../protocol/AgentFeedback'", JSON.stringify(agentFeedbackUrl))
  .replace("'../protocol/FilePreview'", JSON.stringify(filePreviewUrl))
  .replace("'../protocol/McpApp'", JSON.stringify(mcpAppUrl))
  .replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
  .replace("'../protocol/Issues'", JSON.stringify(issuesUrl))
  .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl))
  .replace("'../protocol/DevicePreview'", JSON.stringify(devicePreviewUrl))
  .replace("'../protocol/WorktreeSettings'", JSON.stringify(worktreeSettingsUrl))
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

const { T3Client } = await import(data(compile(clientSrc)));
const ThreadGroups = await import(threadGroupsUrl);

function makeConnectedClient({ capabilities = {}, scopes = ['orchestration:read', 'orchestration:operate'], rpcHandler }) {
  const client = new T3Client();
  const requests = [];
  const cancelledStreams = [];
  const streamHandlers = new Map();
  const fakeRpc = {
    async request(method, payload, onChunk) {
      requests.push({ method, payload });
      if (onChunk) {
        streamHandlers.set(method, onChunk);
      }
      if (rpcHandler) {
        return await rpcHandler(method, payload, onChunk);
      }
      return {};
    },
    cancelStream(handler) {
      cancelledStreams.push(handler);
    },
    fail() {},
    close() {}
  };
  client.ready = true;
  client.rpc = fakeRpc;
  client.generation = 7;
  client.capabilities = { ...capabilities };
  client.config = { environment: { capabilities: { ...capabilities } }, settings: {} };
  client.canScope = (scope) => scopes.includes(scope);
  return { client, requests, cancelledStreams, streamHandlers };
}

test('T3Client.fetchIssueSummaries chunks 130 refs into 64+64+2 RPC calls and enforces read scope & generation guard', async () => {
  const { client, requests } = makeConnectedClient({
    rpcHandler: async (method, payload) => {
      assert.equal(method, 'issues.summaries');
      assert.ok(payload.keys.length <= 64);
      return payload.keys.map((key) => ({
        tracker: payload.tracker,
        host: payload.host,
        scope: payload.scope,
        key,
        displayKey: '#' + key,
        title: 'Issue ' + key,
        state: 'open',
        url: 'https://gitcafe.example.com/org/repo/issues/' + key,
        updatedAt: '2026-12-22T00:00:00.000Z'
      }));
    }
  });
  try {
    const refs = [];
    for (let i = 1; i <= 130; i++) {
      refs.push({
        projectId: 'proj-1',
        tracker: 'gitcafe',
        host: 'gitcafe.example.com',
        scope: 'org/repo',
        key: String(i)
      });
    }
    const entries = await client.fetchIssueSummaries(refs);
    assert.equal(requests.length, 3);
    assert.deepEqual(requests.map((r) => r.payload.keys.length), [64, 64, 2]);
    assert.equal(entries.length, 130);
    assert.equal(entries[0].tracker, 'gitcafe');
    assert.equal(entries[129].key, '130');

    // Empty refs -> 0 RPCs
    const empty = await client.fetchIssueSummaries([]);
    assert.deepEqual(empty, []);
    assert.equal(requests.length, 3);

    // Mid-batch generation change rejects without continuing
    let batchCount = 0;
    const { client: raceClient, requests: raceReqs } = makeConnectedClient({
      rpcHandler: async (_method, payload) => {
        batchCount += 1;
        if (batchCount === 1) {
          raceClient.generation += 1;
        }
        return payload.keys.map((key) => ({
          tracker: 'github', scope: 'a/b', key, displayKey: '#' + key, title: 'T', state: 'open'
        }));
      }
    });
    try {
      await assert.rejects(() => raceClient.fetchIssueSummaries(refs), /连接已变更/);
      assert.equal(raceReqs.length, 1, 'must stop immediately after generation mismatch');
    } finally {
      raceClient.disconnect('test-done', false, true);
    }

    // Missing orchestration:read scope fails closed
    const { client: deniedClient, requests: deniedReqs } = makeConnectedClient({ scopes: [] });
    try {
      await assert.rejects(() => deniedClient.fetchIssueSummaries(refs.slice(0, 1)), /权限/);
      assert.equal(deniedReqs.length, 0);
    } finally {
      deniedClient.disconnect('test-done', false, true);
    }
  } finally {
    client.disconnect('test-done', false, true);
  }
});

test('T3Client.subscribePromptSuggestion streams updates, cancels cleanly, and drops stale events', async () => {
  const { client, requests, cancelledStreams, streamHandlers } = makeConnectedClient({});
  try {
    const received = [];
    const unsubscribe = client.subscribePromptSuggestion('thr-10', (val) => received.push(val));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'orchestration.subscribePromptSuggestion');
    assert.deepEqual(requests[0].payload, { threadId: 'thr-10' });

    const handler = streamHandlers.get('orchestration.subscribePromptSuggestion');
    assert.ok(handler);
    handler({ runId: 'run-1', text: 'Run tests' });
    assert.equal(received.length, 1);
    assert.deepEqual(received[0], { runId: 'run-1', text: 'Run tests' });

    // Stale generation drops events
    client.generation += 1;
    handler({ runId: 'run-2', text: 'Stale' });
    assert.equal(received.length, 1);

    // Unsubscribe cancels stream cleanly
    unsubscribe();
    assert.equal(cancelledStreams.length, 1);

    // Disconnected / unauthorized returns safe no-op with 0 RPC calls
    const { client: offlineClient, requests: offlineReqs } = makeConnectedClient({});
    offlineClient.ready = false;
    try {
      const noop = offlineClient.subscribePromptSuggestion('thr-10', () => {});
      noop();
      assert.equal(offlineReqs.length, 0);
    } finally {
      offlineClient.disconnect('test-done', false, true);
    }
  } finally {
    client.disconnect('test-done', false, true);
  }
});

test('T3Client.setThreadGroup gates on threadGroups capability & orchestration:operate and dispatches thread.group.set', async () => {
  const cmd = ThreadGroups.buildThreadGroupSetCommand(
    'thr-5',
    { id: 'grp-1', name: 'Release', icon: { kind: 'emoji', emoji: '🚀' } },
    null,
    'cmd-1'
  );

  // Older server lacking threadGroups capability rejects with 0 RPCs
  const { client: oldClient, requests: oldReqs } = makeConnectedClient({
    capabilities: { threadGroups: false },
    scopes: ['orchestration:read', 'orchestration:operate']
  });
  try {
    await assert.rejects(() => oldClient.setThreadGroup(cmd), /不支持会话分组/);
    assert.equal(oldReqs.length, 0);
  } finally {
    oldClient.disconnect('test-done', false, true);
  }

  // Missing orchestration:operate fails closed with 0 RPCs
  const { client: roClient, requests: roReqs } = makeConnectedClient({
    capabilities: { threadGroups: true },
    scopes: ['orchestration:read']
  });
  try {
    await assert.rejects(() => roClient.setThreadGroup(cmd), /权限/);
    assert.equal(roReqs.length, 0);
  } finally {
    roClient.disconnect('test-done', false, true);
  }

  // Supported + authorized dispatches cleanly
  const { client: okClient, requests: okReqs } = makeConnectedClient({
    capabilities: { threadGroups: true },
    scopes: ['orchestration:read', 'orchestration:operate']
  });
  try {
    await okClient.setThreadGroup(cmd);
    assert.equal(okReqs.length, 1);
    assert.equal(okReqs[0].method, 'orchestration.dispatchCommand');
    assert.equal(okReqs[0].payload.type, 'thread.group.set');
    assert.equal(okReqs[0].payload.threadId, 'thr-5');
    assert.deepEqual(okReqs[0].payload.group, { id: 'grp-1', name: 'Release', icon: { kind: 'emoji', emoji: '🚀' } });
  } finally {
    okClient.disconnect('test-done', false, true);
  }
});

test('T3Client.searchThreadMessages clamps start.near to 256 chars and sends orchestration.searchThread', async () => {
  const { client, requests } = makeConnectedClient({});
  try {
    const longBefore = 'b'.repeat(400);
    const longAfter = 'a'.repeat(400);
    await client.searchThreadMessages('thr-8', 'needle', {
      entryId: 'msg-1',
      occurrence: 0,
      near: { before: longBefore, after: longAfter }
    });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'orchestration.searchThread');
    assert.equal(requests[0].payload.threadId, 'thr-8');
    assert.equal(requests[0].payload.query, 'needle');
    assert.equal(requests[0].payload.start.near.before.length, 256);
    assert.equal(requests[0].payload.start.near.after.length, 256);
  } finally {
    client.disconnect('test-done', false, true);
  }
});

test('Index.ets Phase 5 wiring adds ZERO new root @State declarations and connects all Phase 5 surfaces', async () => {
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  const stateMatches = indexSrc.match(/^\s*@State\s+/gm) || [];
  assert.equal(stateMatches.length, 263, `Index.ets root @State count must stay pinned at 263 (found ${stateMatches.length})`);
  assert.ok(indexSrc.includes('PromptSuggestionBar({'));
  assert.ok(indexSrc.includes('rowLayout: this.currentSidebarRowLayout()'));
  assert.ok(indexSrc.includes('threadGroups: this.activeThreadGroupsMap()'));
  assert.ok(indexSrc.includes('onBatchSettle:'));
  assert.ok(indexSrc.includes('onBatchArchive:'));
  assert.ok(indexSrc.includes('onBatchSnooze:'));
  assert.ok(indexSrc.includes('onBatchGroup:'));
  assert.ok(indexSrc.includes('onOpenForkSource:'));
  assert.ok(indexSrc.includes('rawSubagents: this.currentRawSubagents()'));
  assert.ok(indexSrc.includes('fetchIssueSummaries:'));
});

test('Thread group enablement stays on its connection and is cleared on disconnect or config downgrade', () => {
  const { client: a } = makeConnectedClient({});
  const { client: b } = makeConnectedClient({});
  const config = (environmentId, value) => ({
    environment: { environmentId, capabilities: { threadGroups: true } },
    settings: { threadGroupsEnabled: value }
  });
  try {
    a.applyConfig(config('a', true));
    b.applyConfig(config('b', false));
    assert.equal(a.threadGroupsEnabled, true);
    assert.equal(b.threadGroupsEnabled, false);
    b.applyConfig(config('b', 'true'));
    assert.equal(b.threadGroupsEnabled, false);
    b.applyConfig(config('b', true));
    a.applyConfig({ environment: { environmentId: 'a' }, settings: {} });
    assert.equal(a.threadGroupsEnabled, false);
    assert.equal(b.threadGroupsEnabled, true);
  } finally {
    a.disconnect('test-done', false, true);
    b.disconnect('test-done', false, true);
  }
  assert.equal(b.threadGroupsEnabled, false);
});

test('Labs readback does not leave the reconnect snapshot inconsistent with its advertised digest', async () => {
  const { serverConfigSnapshotDigest } = await import(serverConfigWireUrl);
  const panel = await readFile(new URL('../entry/src/main/ets/components/LabsSettingsPanel.ets', import.meta.url), 'utf8');
  const methods = panel.slice(panel.indexOf('  private machines()'), panel.indexOf('  @Builder'));
  const { client } = makeConnectedClient({});
  try {
    client.applyConfig({ environment: { environmentId: 'env', capabilities: { threadGroups: true } },
      settings: { threadGroupsEnabled: false } });
    assert.equal(client.lastConfigDigest, serverConfigSnapshotDigest(client.lastConfigSnapshot));
    const fresh = { environmentId: 'env', threadGroupsEnabled: { value: true }, workflowsEnabled: { value: false } };
    const Page = new Function('readLabsSettings', compile('return class { ' + methods + ' }'))(async () => fresh);
    const labs = Object.assign(new Page(), {
      selectedLocalId: 'a', epoch: 0, environments: [{ localId: 'a', environmentId: 'env', enabled: true }],
      connectionFor: () => client
    });
    await labs.refresh();
    assert.equal(client.threadGroupsEnabled, true);
    if (client.lastConfigDigest) {
      assert.equal(client.lastConfigDigest, serverConfigSnapshotDigest(client.lastConfigSnapshot),
        'snapshotUnchanged must reuse the same content that produced the known digest');
    }
  } finally {
    client.disconnect('test-done', false, true);
  }
});
