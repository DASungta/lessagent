import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl, shellWireUrl, serverConfigWireUrl,
  hostPressureUrl, threadDeltaUrl, threadHandoffUrl, pastedSecretsUrl,
  agentToolsUrl, mcpGatewayUrl, threadGroupsUrl, threadItemsUrl,
  threadListPerfUrl, compile, data
} from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const threadRowUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/ThreadRow.ts', import.meta.url), 'utf8'))
    .replace("'./Projects'", JSON.stringify(projectsUrl))
    .replace("'./ThreadGroups'", JSON.stringify(threadGroupsUrl))
));
const keyboardUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/Keyboard.ts', import.meta.url), 'utf8'))
    .replace("'./Projects'", JSON.stringify(projectsUrl))
    .replace("'./Wire'", JSON.stringify(wireUrl))
));

const Wire = await import(wireUrl);
const Projects = await import(projectsUrl);
const R4 = await import(r4Url);
const Mentions = await import(mentionsUrl);
const ThreadGroups = await import(threadGroupsUrl);
const ThreadItems = await import(threadItemsUrl);
const Issues = await import(issuesUrl);
const Keyboard = await import(keyboardUrl);

const cloudUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/Cloud.ts', import.meta.url), 'utf8'))
    .replace("import { url } from '@kit.ArkTS';",
      'const url = { URL: class extends URL { get params() { return this.searchParams; } }, URLParams: URLSearchParams };')
    .replace("'./Wire'", JSON.stringify(wireUrl))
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
    .replace("'./Wire'", JSON.stringify(wireUrl))
));
const directPolicyUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/services/DirectHttpPolicy.ets', import.meta.url), 'utf8'))
    .replace("import { http } from '@kit.NetworkKit';\n", '')
    .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
));
const dpopMockUrl = data('export const dpopSigner = { async proof() { return ""; }, async clear() {} };');
const kitNetUrl = data(`
  export const http = { RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 0 }, createHttp() { return { request() {}, destroy() {} }; } };
  export const webSocket = { createWebSocket() { return { on() {}, off() {}, connect() {}, send() {}, close() {} }; } };
`);
const kitArkUrl = data(`
  let uuidCounter = 0;
  export const util = { generateRandomUUID() { return 'uuid-p5r2-' + (++uuidCounter); } };
`);
const kitBasicUrl = data('export class BusinessError extends Error {}');

const clientSrc = (await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8'))
  .replace("'@kit.NetworkKit'", JSON.stringify(kitNetUrl))
  .replace("'@kit.ArkTS'", JSON.stringify(kitArkUrl))
  .replace("'@kit.BasicServicesKit'", JSON.stringify(kitBasicUrl))
  .replace("'./Dpop'", JSON.stringify(dpopMockUrl))
  .replace("'./DirectHttpPolicy'", JSON.stringify(directPolicyUrl))
  .replace("'./MarkdownMediaCache'", JSON.stringify(markdownMediaCacheUrl))
  .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
  .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
  .replace("'../protocol/Cloud'", JSON.stringify(cloudUrl))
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

const clientUrl = data(compile(clientSrc));
const { T3Client } = await import(clientUrl);

const envUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/Environment.ts', import.meta.url), 'utf8'))
    .replace("'./Hosts'", JSON.stringify(hostsUrl))
    .replace("'./Wire'", JSON.stringify(wireUrl))
));
const fakeRegistryUrl = data('export class EnvironmentRegistry {}');
const workspaceSrc = (await readFile(new URL('../entry/src/main/ets/services/Workspace.ets', import.meta.url), 'utf8'))
  .replace("'@kit.ArkTS'", JSON.stringify(kitArkUrl))
  .replace("'../protocol/Environment'", JSON.stringify(envUrl))
  .replace("'./EnvironmentRegistry'", JSON.stringify(fakeRegistryUrl))
  .replace("'./T3Client'", JSON.stringify(clientUrl))
  .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
  .replace("'../protocol/R5'", JSON.stringify(r5Url));
const { WorkspaceActions } = await import(data(compile(workspaceSrc)));

function extractMethodSource(src, signaturePrefix) {
  const idx = src.indexOf(signaturePrefix);
  assert.ok(idx >= 0, `Could not locate method: ${signaturePrefix}`);
  let braceStart = src.indexOf('{', idx + signaturePrefix.length);
  // Skip return type annotation object braces if any; find body '{' right after ') ... {'
  const sigClose = src.indexOf(')', idx);
  if (sigClose > idx) {
    let scan = sigClose + 1;
    let angleDepth = 0;
    let braceDepth = 0;
    while (scan < src.length) {
      const ch = src[scan];
      if (ch === '<') angleDepth += 1;
      else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
      else if (ch === '{' && angleDepth === 0) {
        // Distinguish inline type literal after ':' vs function body '{'
        const between = src.slice(sigClose + 1, scan).trim();
        if (between === '' || (!between.endsWith(':') && braceDepth === 0)) {
          braceStart = scan;
          break;
        }
        braceDepth += 1;
      } else if (ch === '}' && braceDepth > 0) {
        braceDepth -= 1;
      }
      scan += 1;
    }
  }
  assert.ok(braceStart >= 0, `Could not find body brace for ${signaturePrefix}`);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = braceStart; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (inLineComment) { if (ch === '\n') inLineComment = false; continue; }
    if (inBlockComment) { if (ch === '*' && next === '/') { inBlockComment = false; i += 1; } continue; }
    if (inSingle) { if (ch === '\\') { i += 1; continue; } if (ch === "'") inSingle = false; continue; }
    if (inDouble) { if (ch === '\\') { i += 1; continue; } if (ch === '"') inDouble = false; continue; }
    if (inTemplate) { if (ch === '\\') { i += 1; continue; } if (ch === '`') inTemplate = false; continue; }
    if (ch === '/' && next === '/') { inLineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i += 1; continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '`') { inTemplate = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return src.slice(idx, i + 1);
      }
    }
  }
  throw new Error(`Unbalanced braces for ${signaturePrefix}`);
}

const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');

async function loadIndexMethodHarness(methodSignatures, bindings) {
  const methods = methodSignatures.map((sig) => extractMethodSource(indexSrc, sig)).join('\n');
  const wrappedTs = `
    export function createHarness(deps) {
      const { ${Object.keys(bindings).join(', ')} } = deps;
      class IndexHarness {
        ${methods}
      }
      return IndexHarness;
    }
  `;
  const mod = await import(data(compile(wrappedTs)));
  return mod.createHarness(bindings);
}

async function loadThreadListClass() {
  const raw = await readFile(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
  const buildIdx = raw.indexOf('  @Builder');
  const structIdx = raw.indexOf('export struct ThreadList {');
  assert.ok(structIdx >= 0 && buildIdx > structIdx);
  const body = raw.slice(structIdx + 'export struct ThreadList {'.length, buildIdx)
    .replace(/@Prop\s+@Watch\([^)]*\)\s+/g, '')
    .replace(/@Prop\s+/g, '')
    .replace(/@State\s+/g, '')
    .replace(/listScroller:\s*Scroller\s*=\s*new Scroller\(\);/g, 'listScroller: any = {};')
    .replace(/searchController:\s*TextInputController\s*=\s*new TextInputController\(\);/g, 'searchController: any = {};');
  const wrapped = `
    import {
      scopedThreadView, threadCanArchive, threadCanSnooze, threadIsSettled, threadStatus,
      canMoveBeforeActiveNeighbor, effectiveSnoozed
    } from ${JSON.stringify(projectsUrl)};
    import {
      compactTime, resolveThreadRowRenderOptions, threadRowLayoutSignature, threadSubline, threadTone
    } from ${JSON.stringify(threadRowUrl)};
    import {
      flattenThreadGroupPartition, groupThreadsByThreadGroup, resolveThreadGroupForKey,
      threadGroupIconKey, toggleCollapsedGroupId
    } from ${JSON.stringify(threadGroupsUrl)};
    import { stableThreadRowKey } from ${JSON.stringify(threadListPerfUrl)};
    const EMPTY_THREAD_CAPABILITIES = {
      settlement: false, snooze: false, pinning: false, pinReorder: false,
      activeReorder: false, autoSettleOptOut: false, titleRegeneration: false
    };
    const EMPTY_SCOPED_THREADS = [];
    export class ThreadListHarness {
      ${body}
    }
  `;
  const mod = await import(data(compile(wrapped)));
  return mod.ThreadListHarness;
}

async function loadThreadAgentsPanelClass() {
  const raw = await readFile(new URL('../entry/src/main/ets/components/ThreadAgentsPanel.ets', import.meta.url), 'utf8');
  const builderIdx = raw.indexOf('  @Builder');
  const structIdx = raw.indexOf('export struct ThreadAgentsPanel {');
  assert.ok(structIdx >= 0 && builderIdx > structIdx);
  const body = raw.slice(structIdx + 'export struct ThreadAgentsPanel {'.length, builderIdx)
    .replace(/@Prop\s+@Watch\([^)]*\)\s+/g, '')
    .replace(/@Prop\s+/g, '')
    .replace(/@State\s+/g, '');
  const wrapped = `
    import { formatWorkingDuration } from ${JSON.stringify(floatingStatusUrl)};
    import { buildSubagentTree, MAX_SUBAGENT_TREE_DEPTH, parseSubagentRecord } from ${JSON.stringify(threadItemsUrl)};
    const AlertDialog = { show() {} };
    export class ThreadAgentsPanelHarness {
      ${body}
    }
  `;
  const mod = await import(data(compile(wrapped)));
  return mod.ThreadAgentsPanelHarness;
}

async function loadIssuesPanelClass() {
  const raw = await readFile(new URL('../entry/src/main/ets/components/IssuesPanel.ets', import.meta.url), 'utf8');
  const helpersStart = raw.indexOf('function canonicalCachedIssueKey(');
  const helpersEnd = raw.indexOf('@Component');
  const helpersSrc = raw.slice(helpersStart, helpersEnd);
  const methods = [
    '  private async loadList(',
    '  private async readListPage(',
    '  private onRefreshTick(',
    '  private openReferencedIssue(',
    '  private resolveSummaryOwnerTargetKey(',
    '  private hasSummaryAuthRuntime(',
    '  private resolveLiveSummaryClient(',
    '  private captureSummaryAuthSnapshot(',
    '  private isSummaryAuthSnapshotValid(',
    '  private cachedIssueSummary(',
    '  private async refreshIssueSummaries('
  ].map((sig) => extractMethodSource(raw, sig)).join('\n');
  const wrapped = `
    import {
      chunkIssueSummaryRefs, hasIssueCursors, ISSUE_SUMMARY_BATCH_LIMIT,
      issueErrorMessage, issueIdentityKey, issueRowIdentity, issueSafeWebUrl,
      issueSessionIdentityKey, issueSessionPrincipalKey,
      issueTrackerLabel, mergeIssueEntries, tagIssueEntries
    } from ${JSON.stringify(issuesUrl)};
    ${helpersSrc}
    export class IssuesPanelHarness {
      ${methods}
    }
  `;
  const mod = await import(data(compile(wrapped)));
  return mod.IssuesPanelHarness;
}

function makeThreadView(id, extra = {}) {
  return {
    id,
    projectId: extra.projectId ?? 'proj-1',
    label: extra.label ?? ('Thread ' + id),
    providerInstanceId: 'claudeAgent',
    model: 'claude-opus-4-8',
    interactionMode: 'default',
    creationSource: 'mobile',
    branch: extra.branch ?? '',
    worktreePath: '',
    status: extra.status ?? 'idle',
    activityRunStatus: extra.activityRunStatus ?? '',
    activityRunStartedAt: '',
    blockedOnThreadWait: false,
    activeRunId: extra.activeRunId ?? '',
    latestRunId: '',
    latestRunRequestedAt: '',
    latestRunStartedAt: '',
    latestRunCompletedAt: '',
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    lastError: '',
    lastErrorClass: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: extra.updatedAt ?? '2026-01-01T00:00:00.000Z',
    archivedAt: extra.archivedAt ?? '',
    settledOverride: '',
    settledAt: extra.settledAt ?? '',
    unsettledAt: '',
    snoozedUntil: '',
    snoozedAt: '',
    pinnedAt: '',
    pinOrderKey: '',
    activeOrderKey: '',
    autoSettleDisabledAt: '',
    latestUserMessageAt: '2026-01-01T00:00:00.000Z',
    latestUserAuthoredMessageAt: '',
    lastVisitedAt: '',
    pendingRequestId: '',
    pendingKind: '',
    pendingAt: '',
    pendingApprovalCount: 0,
    pendingGuestMessageCount: 0,
    pendingSubagentRequest: '',
    titleRegenerationRequestId: '',
    hasCustomTitle: false,
    hasPendingActions: false,
    unread: false,
    lineageParentThreadId: '',
    lineageSideChat: false
  };
}

function makeScopedThread(localId, id, extra = {}) {
  return Projects.scopedThreadView(
    makeThreadView(id, extra),
    localId,
    extra.environmentId ?? ('env-' + localId),
    extra.environmentLabel ?? ('Host ' + localId),
    extra.projectLabel ?? 'Harmony',
    undefined
  );
}

// ============================================================================
// H-01 + D08: Batch Archive / Batch Triage Eligibility, Mid-Batch State Change & Partial Failure
// ============================================================================

test('H-01: mixed idle + preparing threads dispatches ZERO archive RPC for preparing thread across ThreadList, Index, and WorkspaceActions', async () => {
  const ThreadList = await loadThreadListClass();
  const IndexHarness = await loadIndexMethodHarness(
    [
      '  private activeThreadGroupsMap(',
      '  private resolveLatestScopedThread(',
      '  private async batchTriageThreads('
    ],
    {
      parseThreadGroup: ThreadGroups.parseThreadGroup,
      sameThreadGroup: ThreadGroups.sameThreadGroup,
      buildThreadGroupSetCommand: ThreadGroups.buildThreadGroupSetCommand,
      scopedThreadView: Projects.scopedThreadView,
      attachPendingSubagentRequests: Projects.attachPendingSubagentRequests,
      threadCanArchive: Projects.threadCanArchive,
      threadCanSnooze: Projects.threadCanSnooze,
      threadIsSettled: Projects.threadIsSettled
    }
  );

  const dispatches = [];
  const makeFakeClient = (localId, envId, threads, onDispatch, shellOpts = {}) => ({
    ready: true,
    activeEnvironmentId: () => envId,
    supports: () => true,
    shell: {
      liveSynced: shellOpts.liveSynced ?? true,
      cursor: shellOpts.cursor ?? 1,
      threads,
      rawThread: () => undefined
    },
    async dispatchCommand(cmd) {
      dispatches.push({ localId, type: cmd.type, threadId: cmd.threadId });
      if (onDispatch) await onDispatch(cmd);
    }
  });

  const macLive = makeThreadView('1', { status: 'idle' });
  const linuxLive = makeThreadView('2', { status: 'preparing', activeRunId: 'run-prep' });
  const registry = {
    clients: new Map([
      ['mac', makeFakeClient('mac', 'env-mac', [macLive])],
      ['linux', makeFakeClient('linux', 'env-linux', [linuxLive])]
    ])
  };
  const workspace = new WorkspaceActions(registry);

  const idx = new IndexHarness();
  idx.busy = false;
  idx.status = '';
  idx.threadCapabilities = {};
  idx.shelves = { pinned: [], active: [], working: [], snoozed: [], settled: [], matches: [] };
  idx.optionalRegistry = () => registry;
  idx.workspace = () => workspace;
  idx.rebuildWorkspace = () => {};

  const tIdle = makeScopedThread('mac', '1', { status: 'idle' });
  const tPrep = makeScopedThread('linux', '2', { status: 'preparing', activeRunId: 'run-prep' });

  // 1) Through ThreadList -> Index -> WorkspaceActions
  const list = new ThreadList();
  list.capabilities = {
    mac: { settlement: true, snooze: true, pinning: true, pinReorder: true, activeReorder: true, autoSettleOptOut: true, titleRegeneration: true },
    linux: { settlement: true, snooze: true, pinning: true, pinReorder: true, activeReorder: true, autoSettleOptOut: true, titleRegeneration: true }
  };
  list.shelves = { pinned: [], active: [tIdle, tPrep], working: [], snoozed: [], settled: [], matches: [], workingShelfEnabled: true, workingCount: 0, snoozedCount: 0, settledCount: 0 };
  list.onBatchArchive = (threads) => idx.batchTriageThreads(threads, 'archive');
  list.enterSelectionMode(tIdle);
  list.toggleThreadSelection(tPrep);

  assert.equal(list.batchCanArchive(list.selectedThreads()), true);
  assert.equal(await list.executeBatchAction('archive'), true);
  assert.deepEqual(dispatches, [{ localId: 'mac', type: 'thread.archive', threadId: '1' }]);
  // Only succeeded key ('mac:1') is removed; ineligible/unarchived 'linux:2' remains selected
  assert.equal(list.selectionMode, true);
  assert.deepEqual(list.selectedKeys, ['linux:2']);

  // 2) Even if batchTriageThreads is called directly with mixed idle + preparing -> ZERO RPC for preparing
  dispatches.length = 0;
  const directOutcome = await idx.batchTriageThreads([tIdle, tPrep], 'archive');
  assert.deepEqual(dispatches, [{ localId: 'mac', type: 'thread.archive', threadId: '1' }]);
  assert.deepEqual(directOutcome.succeededKeys, ['mac:1']);
  assert.deepEqual(directOutcome.skippedKeys, ['linux:2']);
  assert.deepEqual(directOutcome.failedKeys, []);

  // 2B) Unsynced pre-reconnect cache (ready=true, liveSynced=false, cursor=-1) -> ZERO archive RPC
  dispatches.length = 0;
  registry.clients.set('mac', makeFakeClient('mac', 'env-mac', [macLive], undefined, { liveSynced: false, cursor: -1 }));
  const unsyncedOutcome = await idx.batchTriageThreads([tIdle], 'archive');
  assert.equal(dispatches.length, 0);
  assert.deepEqual(unsyncedOutcome.succeededKeys, []);
  assert.deepEqual(unsyncedOutcome.skippedKeys, ['mac:1']);
  registry.clients.set('mac', makeFakeClient('mac', 'env-mac', [macLive]));

  // 3) Mid-batch state change: linux:2 transitions idle -> preparing while mac:1 is in flight -> ZERO archive RPC for linux:2
  //    AND ThreadList keeps skipped 'linux:2' selected while removing succeeded 'mac:1'
  dispatches.length = 0;
  linuxLive.status = 'idle';
  linuxLive.activeRunId = '';
  const t2IdleSnap = makeScopedThread('linux', '2', { status: 'idle' });
  registry.clients.set('mac', makeFakeClient('mac', 'env-mac', [macLive], async () => {
    linuxLive.status = 'preparing';
    linuxLive.activeRunId = 'run-late-prep';
  }));
  list.shelves = { pinned: [], active: [tIdle, t2IdleSnap], working: [], snoozed: [], settled: [], matches: [], workingShelfEnabled: true, workingCount: 0, snoozedCount: 0, settledCount: 0 };
  list.exitSelectionMode();
  list.enterSelectionMode(tIdle);
  list.toggleThreadSelection(t2IdleSnap);
  assert.equal(await list.executeBatchAction('archive'), true);
  assert.deepEqual(dispatches, [{ localId: 'mac', type: 'thread.archive', threadId: '1' }]);
  assert.equal(list.selectionMode, true);
  assert.deepEqual(list.selectedKeys, ['linux:2']);

  // 3B) Mid-batch subagent approval request blocks snooze on parent thread via attachPendingSubagentRequests
  dispatches.length = 0;
  linuxLive.status = 'idle';
  linuxLive.activeRunId = '';
  const childApproval = makeThreadView('child-2', { status: 'waiting' });
  childApproval.lineageParentThreadId = '2';
  childApproval.lineageRelationship = 'subagent';
  childApproval.pendingKind = 'approval';
  childApproval.pendingApprovalCount = 1;
  registry.clients.set('mac', makeFakeClient('mac', 'env-mac', [macLive], async () => {
    registry.clients.get('linux').shell.threads.push(childApproval);
  }));
  const snoozeOutcome = await idx.batchTriageThreads([tIdle, t2IdleSnap], 'snooze');
  assert.deepEqual(dispatches, [{ localId: 'mac', type: 'thread.snooze', threadId: '1' }]);
  assert.deepEqual(snoozeOutcome.succeededKeys, ['mac:1']);
  assert.deepEqual(snoozeOutcome.skippedKeys, ['linux:2']);
  registry.clients.get('linux').shell.threads.length = 1;

  // 4) Partial failure preserves failed keys in ThreadList selection; busy preserves all selection
  dispatches.length = 0;
  linuxLive.status = 'idle';
  linuxLive.activeRunId = '';
  registry.clients.set('mac', makeFakeClient('mac', 'env-mac', [macLive]));
  registry.clients.set('linux', makeFakeClient('linux', 'env-linux', [linuxLive], async () => {
    throw new Error('HTTP 500');
  }));
  list.shelves = { pinned: [], active: [tIdle, t2IdleSnap], working: [], snoozed: [], settled: [], matches: [], workingShelfEnabled: true, workingCount: 0, snoozedCount: 0, settledCount: 0 };
  list.exitSelectionMode();
  list.enterSelectionMode(tIdle);
  list.toggleThreadSelection(t2IdleSnap);

  idx.busy = true;
  assert.equal(await list.executeBatchAction('archive'), false);
  assert.equal(list.selectionMode, true);
  assert.deepEqual(list.selectedKeys, ['mac:1', 'linux:2']);
  assert.equal(dispatches.length, 0);

  idx.busy = false;
  assert.equal(await list.executeBatchAction('archive'), false);
  assert.equal(list.selectionMode, true);
  assert.deepEqual(list.selectedKeys, ['linux:2']);
});

// ============================================================================
// B-01 #1 + D01: Issue Batch Summaries Production Callers + Multi-Env Cache Isolation
// ============================================================================

test('B-01 #1 & D01: IssuesPanel triggers batch summaries on loadList & openReferencedIssue and isolates cache across envs/projects', async () => {
  const IssuesPanel = await loadIssuesPanelClass();
  const makeEntry = (key, title, projectId, extra = {}) => ({
    tracker: 'gitlab',
    host: 'gitlab.example.com',
    scope: 'team/app',
    key,
    displayKey: '#' + key,
    title,
    url: 'https://gitlab.example.com/team/app/-/issues/' + key,
    author: null,
    state: { category: 'open', name: 'Open' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    closedAt: null,
    assignees: [],
    labels: [],
    commentCount: extra.commentCount ?? 0,
    projectId,
    projectTitle: extra.projectTitle ?? 'App',
    localId: extra.localId,
    environmentId: extra.environmentId,
    environmentLabel: extra.environmentLabel
  });

  const sessionA = { accountId: 'acct-a', scopes: ['orchestration:read'] };
  const sessionB = { accountId: 'acct-b', scopes: ['orchestration:read'] };
  const sigA = Issues.issueSessionIdentityKey(sessionA);
  const sigB = Issues.issueSessionIdentityKey(sessionB);
  const clientA = {
    ready: true,
    sessionAccess: sessionA,
    generationValue: () => 1,
    supportsIssues: () => true,
    canScope: () => true,
    supports: (cap) => cap === 'gitLabIssueSummaries',
    listIssues: async () => ({
      entries: [makeEntry('42', 'EnvA Initial', 'proj-shared')],
      trackers: [],
      scopes: [],
      errors: [],
      nextCursors: {}
    })
  };
  const clientB = {
    ready: true,
    sessionAccess: sessionB,
    generationValue: () => 2,
    supportsIssues: () => true,
    canScope: () => true,
    supports: (cap) => cap === 'gitLabIssueSummaries',
    listIssues: async () => ({
      entries: [makeEntry('42', 'EnvB Untouched', 'proj-shared')],
      trackers: [],
      scopes: [],
      errors: [],
      nextCursors: {}
    })
  };

  const fetchedBatches = [];
  const panel = new IssuesPanel();
  Object.assign(panel, {
    alive: true,
    projectId: '',
    stateFilter: 'open',
    involvementFilter: 'all',
    sortOrder: 'updated',
    query: '',
    requestedQuery: '',
    labelFilters: [],
    assigneeFilter: null,
    filterSheetOpen: false,
    filterBackup: undefined,
    submittedQueryOwnerTargets: [],
    labelOwnersByName: new Map(),
    assigneeFilterOwnerTargets: [],
    entriesByTarget: new Map(),
    cursorsByTarget: new Map(),
    trackersByTarget: new Map(),
    errorsByTarget: new Map(),
    scopesByTarget: new Map(),
    targetLocalByKey: new Map(),
    targetMetaByKey: new Map(),
    inFlightListTargetSessionRefs: new Map(),
    lastLoadedTargetSessionRefs: new Map(),
    panelSessionTargets: [],
    summaryCache: new Map(),
    summariesSeq: 0,
    summariesLoading: false,
    listSeq: 0,
    loading: false,
    loadingMore: false,
    error: '',
    hasMorePages: false,
    discardedListDuringFilterSheet: false,
    detailStack: [],
    detailNavNonce: 0,
    selected: undefined,
    selectedInitialSummary: undefined,
    selectedInitialSummaryOwner: undefined,
    onStatus: () => {},
    onDetailNavigate: () => {},
    notifyDetailVisibility: () => {},
    targetsSignature: (ts) => ts.map((t) => t.key).join(','),
    doesTargetCacheSessionMatch: () => true,
    hasRecordedFilterOwners: () => false,
    pruneInvalidOwnedFilterState: () => false,
    pruneUnauthorizedCaches: () => false,
    enabledEnvironments: () => [
      { localId: 'loc-a', environmentId: 'env-a', label: 'Host A' },
      { localId: 'loc-b', environmentId: 'env-b', label: 'Host B' }
    ],
    listTargets: () => [
      { key: 'loc-a', localId: 'loc-a', environmentId: 'env-a', clientEnvironmentId: 'env-a', label: 'Host A', client: clientA, generation: 1, sessionSig: sigA, sessionPrincipal: 'p-a', sessionRef: sessionA, projectId: '' },
      { key: 'loc-b', localId: 'loc-b', environmentId: 'env-b', clientEnvironmentId: 'env-b', label: 'Host B', client: clientB, generation: 2, sessionSig: sigB, sessionPrincipal: 'p-b', sessionRef: sessionB, projectId: '' }
    ],
    resolveClient: (localId) => (localId === 'loc-a' ? clientA : localId === 'loc-b' ? clientB : undefined),
    resolveStrictTargetClient: (localId) => (localId === 'loc-a' ? clientA : localId === 'loc-b' ? clientB : undefined),
    environmentLabelFor: (localId) => (localId === 'loc-a' ? 'Host A' : 'Host B'),
    clientEnvironmentId: (c) => (c === clientA ? 'env-a' : 'env-b'),
    sameSessionAccess: (a, sig, ref) => a === ref,
    isTargetMetaAuthorized: () => true,
    doesTargetCacheMatch: () => true,
    appliedListFilterSignature: () => 'open|all|updated',
    syncViewState: () => {},
    rebuildEntriesFromCache: () => {},
    handleTargetRpcAccessError: () => false,
    targetMatchesOwnerList: () => true,
    allowedLabelsForTarget: () => [],
    buildListRequest: () => ({}),
    loadFilterCandidates: async () => {},
    activeFilterScopesSignature: () => '',
    lastFilterScopesSig: '',
    findCachedEntryWithProvenance: () => undefined,
    minimalShellEntry: (loc, title, url) => makeEntry(loc.key, title, loc.projectId, { localId: loc.localId, environmentId: loc.environmentId }),
    locatorFromEntry: (e) => ({
      localId: e.localId || '', environmentId: e.environmentId || '', environmentLabel: e.environmentLabel || '',
      projectId: e.projectId, tracker: e.tracker, host: e.host, scope: e.scope, key: e.key, displayKey: e.displayKey
    }),
    fetchIssueSummaries: async (refs) => {
      fetchedBatches.push(refs.map((r) => ({ localId: r.localId, projectId: r.projectId, key: r.key })));
      return refs.map((r) => ({
        ...makeEntry(r.key, r.localId === 'loc-a' ? 'EnvA Hydrated' : 'EnvB Hydrated', r.projectId),
        commentCount: r.localId === 'loc-a' ? 7 : 3
      }));
    }
  });

  // 1) loadList automatically triggers refreshIssueSummaries for gitLabIssueSummaries targets
  await panel.loadList(false);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchedBatches.length, 2);
  assert.equal(panel.entriesByTarget.get('loc-a')[0].title, 'EnvA Hydrated');
  assert.equal(panel.entriesByTarget.get('loc-b')[0].title, 'EnvB Hydrated');

  // 2) D01 isolation: refreshing ONLY loc-a with a new title MUST NOT overwrite loc-b's identical #42
  panel.fetchIssueSummaries = async (refs) => refs.map((r) => ({
    ...makeEntry(r.key, 'EnvA Only Update', r.projectId),
    commentCount: 99
  }));
  await panel.refreshIssueSummaries([{
    projectId: 'proj-shared',
    tracker: 'gitlab',
    host: 'gitlab.example.com',
    scope: 'team/app',
    key: '42',
    localId: 'loc-a',
    environmentId: 'env-a'
  }]);
  assert.equal(panel.entriesByTarget.get('loc-a')[0].title, 'EnvA Only Update');
  assert.equal(panel.entriesByTarget.get('loc-a')[0].commentCount, 99);
  assert.equal(panel.entriesByTarget.get('loc-b')[0].title, 'EnvB Hydrated');
  assert.equal(panel.entriesByTarget.get('loc-b')[0].commentCount, 3);
  assert.equal(panel.cachedIssueSummary('gitlab', 'gitlab.example.com', 'team/app', '42', 'loc-a', 'proj-shared', sigA)?.title, 'EnvA Only Update');
  assert.equal(panel.cachedIssueSummary('gitlab', 'gitlab.example.com', 'team/app', '42', 'loc-b', 'proj-shared', sigB)?.title, 'EnvB Hydrated');
  // Unscoped 4-arg lookup refuses to leak in multi-target mode
  assert.equal(panel.cachedIssueSummary('gitlab', 'gitlab.example.com', 'team/app', '42'), undefined);

  // 3) openReferencedIssue triggers batch summary hydration for uncached GitLab ref AND binds selectedInitialSummaryOwner
  panel.fetchIssueSummaries = async (refs) => refs.map((r) => ({
    ...makeEntry(r.key, 'Ref Issue 99 Hydrated', r.projectId),
    commentCount: 4
  }));
  panel.openReferencedIssue('loc-a', 'env-a', 'proj-shared', 'gitlab', 'team/app', '99', 'gitlab.example.com', 'https://gitlab.example.com/team/app/-/issues/99');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(panel.selected?.title, 'Ref Issue 99 Hydrated');
  assert.equal(panel.selected?.commentCount, 4);
  assert.equal(panel.selectedInitialSummary?.title, 'Ref Issue 99 Hydrated');
  assert.equal(panel.selectedInitialSummaryOwner?.client, clientA);
  assert.equal(panel.selectedInitialSummaryOwner?.sessionRef, sessionA);
  assert.equal(panel.selectedInitialSummaryOwner?.sessionSig, sigA);

  // 3B) Direct detail entry with EMPTY targetMetaByKey: Session A opens uncached ref -> switches to Session B -> A's late summary is DISCARDED
  panel.targetMetaByKey.clear();
  panel.entriesByTarget.clear();
  panel.summaryCache.clear();
  panel.summaryCacheSessionRefs = new Map();
  panel.selected = undefined;
  panel.selectedInitialSummary = undefined;
  panel.selectedInitialSummaryOwner = undefined;
  panel.hasPrincipalLessSessionRefChanged = () => false;
  panel.lastTargetsSignature = 'loc-a,loc-b';
  panel.isEnvCacheAuthorized = (_l, c, _e, _ce, gen, sSig, sRef) =>
    c === clientA && c.generationValue() === gen && c.sessionAccess === sRef && Issues.issueSessionIdentityKey(c.sessionAccess) === sSig;
  let releaseSessionA;
  panel.fetchIssueSummaries = () => new Promise((resolve) => { releaseSessionA = resolve; });
  panel.openReferencedIssue('loc-a', 'env-a', 'proj-shared', 'gitlab', 'team/app', '101', 'gitlab.example.com', 'https://gitlab.example.com/team/app/-/issues/101');
  assert.ok(typeof releaseSessionA === 'function');
  // Switch same client to Session B before Session A response arrives
  clientA.sessionAccess = sessionB;
  panel.onRefreshTick();
  releaseSessionA([{ ...makeEntry('101', 'Leaked Session A Summary', 'proj-shared'), commentCount: 77 }]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(panel.selected?.title, '');
  assert.equal(panel.selectedInitialSummary, undefined);
  assert.equal(panel.selectedInitialSummaryOwner, undefined);
  assert.equal(panel.summaryCache.size, 0);

  // 3C) Even WITHOUT onRefreshTick(), switching Session A -> Session B discards in-flight summary on return
  clientA.sessionAccess = sessionA;
  panel.selected = undefined;
  let releaseSessionANoTick;
  panel.fetchIssueSummaries = () => new Promise((resolve) => { releaseSessionANoTick = resolve; });
  panel.openReferencedIssue('loc-a', 'env-a', 'proj-shared', 'gitlab', 'team/app', '102', 'gitlab.example.com', 'https://gitlab.example.com/team/app/-/issues/102');
  clientA.sessionAccess = sessionB;
  releaseSessionANoTick([{ ...makeEntry('102', 'Leaked Without Tick', 'proj-shared'), commentCount: 88 }]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(panel.selected?.title, '');
  assert.equal(panel.selectedInitialSummary, undefined);
  assert.equal(panel.selectedInitialSummaryOwner, undefined);
  assert.equal(panel.summaryCache.size, 0);
  clientA.sessionAccess = sessionA;

  // 4) Index.fetchIssuesPanelSummaries refuses ambiguous projectId routing without localId
  const IndexHarness = await loadIndexMethodHarness(
    ['  private async fetchIssuesPanelSummaries('],
    {}
  );
  const rpcLog = [];
  const idx = new IndexHarness();
  idx.selectedLocalId = 'loc-a';
  idx.scopedProjects = [
    { localId: 'loc-a', environmentId: 'env-a', id: 'proj-shared' },
    { localId: 'loc-b', environmentId: 'env-b', id: 'proj-shared' }
  ];
  idx.optionalRegistry = () => ({
    clients: new Map([
      ['loc-a', { ready: true, activeEnvironmentId: () => 'env-a', fetchIssueSummaries: async (refs) => { rpcLog.push(['loc-a', refs]); return []; } }],
      ['loc-b', { ready: true, activeEnvironmentId: () => 'env-b', fetchIssueSummaries: async (refs) => { rpcLog.push(['loc-b', refs]); return []; } }]
    ])
  });
  await idx.fetchIssuesPanelSummaries('', [{ projectId: 'proj-shared', tracker: 'gitlab', scope: 'team/app', key: '42' }]);
  assert.equal(rpcLog.length, 0, 'Ambiguous projectId without localId must not guess selectedLocalId');
  await idx.fetchIssuesPanelSummaries('', [{ projectId: 'proj-shared', tracker: 'gitlab', scope: 'team/app', key: '42', localId: 'loc-b', environmentId: 'env-b' }]);
  assert.equal(rpcLog.length, 1);
  assert.equal(rpcLog[0][0], 'loc-b');
});

// ============================================================================
// B-01 #2: Worktree Setup attemptId & Same-Attempt Monotonic Sequence in T3Client
// ============================================================================

test('B-01 #2: T3Client.watchWorktreeSetup enforces attemptId matching and same-attempt monotonic sequence', async () => {
  const client = new T3Client();
  let streamChunk = null;
  let updates = 0;
  client.ready = true;
  client.thread = new Wire.ThreadState('thr-wt');
  client.onUpdate = () => { updates += 1; };
  client.rpc = {
    request(method, payload, onChunk) {
      if (method === 'subscribeWorktreeSetup') {
        streamChunk = onChunk;
        return new Promise(() => {});
      }
      return Promise.resolve({});
    },
    cancelStream() {},
    fail() {}
  };

  try {
    client.watchWorktreeSetup('thr-wt');
    assert.ok(typeof streamChunk === 'function');

    // Attempt 1 sequence 2 accepted
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-1', sequence: 2, phase: 'running', branch: 'feat/a' });
    assert.equal(client.worktreeSetup?.attemptId, 'att-1');
    assert.equal(client.worktreeSetup?.sequence, 2);
    const updatesAfterSeq2 = updates;

    // Out-of-order lower sequence 1 for same attempt att-1 -> REJECTED
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-1', sequence: 1, phase: 'running', branch: 'feat/stale' });
    assert.equal(client.worktreeSetup?.sequence, 2);
    assert.equal(client.worktreeSetup?.branch, 'feat/a');
    assert.equal(updates, updatesAfterSeq2);

    // Wrong threadId -> REJECTED
    streamChunk({ threadId: 'thr-other', attemptId: 'att-9', sequence: 10, phase: 'failed', error: 'wrong thread' });
    assert.equal(client.worktreeSetup?.attemptId, 'att-1');

    // Terminal failure on att-1 seq 3 -> accepted, then null drop releases without erasing terminal banner
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-1', sequence: 3, phase: 'failed', error: 'git hook failed' });
    assert.equal(client.worktreeSetup?.phase, 'failed');
    streamChunk(null);
    assert.equal(client.worktreeSetup?.phase, 'failed');

    // New attempt att-2 restarts sequence at 0 -> ACCEPTED and retires att-1
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-2', sequence: 0, phase: 'running', branch: 'feat/retry' });
    assert.equal(client.worktreeSetup?.attemptId, 'att-2');
    assert.equal(client.worktreeSetup?.sequence, 0);

    // Late chunk from retired att-1 with higher sequence 99 -> REJECTED
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-1', sequence: 99, phase: 'failed', error: 'late att-1' });
    assert.equal(client.worktreeSetup?.attemptId, 'att-2');
    assert.equal(client.worktreeSetup?.branch, 'feat/retry');

    // Pinned expectedAttemptId rejects any non-matching attempt
    client.watchWorktreeSetup('thr-wt', 'att-pinned');
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-other', sequence: 1, phase: 'running', branch: 'wrong' });
    assert.equal(client.worktreeSetup, undefined);
    streamChunk({ threadId: 'thr-wt', attemptId: 'att-pinned', sequence: 1, phase: 'done', branch: 'right' });
    assert.equal(client.worktreeSetup?.attemptId, 'att-pinned');
    assert.equal(client.worktreeSetup?.branch, 'right');
  } finally {
    client.disconnect('test-done', false, true);
  }
});

// ============================================================================
// B-01 #3: Composer Mentions (Current-Project Priority, @skill:, @pr: & Context Wiring)
// ============================================================================

test('B-01 #3: Index mention groups wire currentProjectId priority, @skill:, @pr:, and applyMentionItem context insertion', async () => {
  const fakeClient = {
    ready: true,
    generationValue: () => 5,
    config: { providers: [] },
    linkedEnvironmentsEnabled: () => false,
    providerSkills: () => ['code-review', 'release-check'],
    thread: { threadId: 'thr-curr' },
    linkedPullRequests: () => [
      { number: 42, title: 'Fix mention priority', repository: 'org/main', url: 'https://github.com/org/main/pull/42', state: 'open' }
    ],
    supports: (cap) => cap === 'pullRequests'
  };

  const IndexHarness = await loadIndexMethodHarness(
    [
      '  private currentMentionProjectId(',
      '  private mentionPullRequestCacheKeyFor(',
      '  private mentionPullRequestCandidates(',
      '  private computeMentionGroups(',
      '  private sheetMentionGroups(',
      '  private refreshInlineMentionItems(',
      '  private applyMentionItem('
    ],
    {
      client: fakeClient,
      parseMentionQuery: Mentions.parseMentionQuery,
      matchMentionThreads: Mentions.matchMentionThreads,
      matchMentionEnvironments: Mentions.matchMentionEnvironments,
      matchMentionModels: Mentions.matchMentionModels,
      extractMentionModelCandidates: Mentions.extractMentionModelCandidates,
      mentionFileItems: Mentions.mentionFileItems,
      matchMentionSkillNames: Mentions.matchMentionSkillNames,
      matchMentionPullRequests: Mentions.matchMentionPullRequests,
      formatComposerModelMention: Mentions.formatComposerModelMention,
      deterministicThreadContext: Mentions.deterministicThreadContext,
      deterministicEnvironmentContext: Mentions.deterministicEnvironmentContext,
      deterministicFileContext: Mentions.deterministicFileContext,
      deterministicSkillContext: Mentions.deterministicSkillContext,
      deterministicPullRequestContext: Mentions.deterministicPullRequestContext,
      replaceTextRange: Mentions.replaceTextRange
    }
  );

  const idx = new IndexHarness();
  idx.draftMode = false;
  idx.projectId = 'proj-active';
  idx.selectedLocalId = 'loc-1';
  idx.threadId = 'thr-curr';
  idx.models = [];
  idx.scopedThreads = [
    makeScopedThread('loc-1', 'thr-other', { environmentId: 'env-1', projectId: 'proj-other', label: 'auth refactor', updatedAt: '2026-06-01T00:00:00.000Z' }),
    makeScopedThread('loc-1', 'thr-same', { environmentId: 'env-1', projectId: 'proj-active', label: 'auth refactor', updatedAt: '2026-01-01T00:00:00.000Z' })
  ];
  idx.mentionFileEntries = [
    { path: 'other/auth.ts', kind: 'file', projectId: 'proj-other' },
    { path: 'active/auth.ts', kind: 'file', projectId: 'proj-active' }
  ];
  idx.mentionExtraThreads = [];
  idx.mentionPullRequestsCache = [
    { number: 99, title: 'Other repo PR', repository: 'org/other', url: 'https://github.com/org/other/pull/99', state: 'open', headBranch: 'feat/o', projectId: 'proj-other' },
    { number: 43, title: 'Active repo PR', repository: 'org/main', url: 'https://github.com/org/main/pull/43', state: 'open', headBranch: 'feat/a', projectId: 'proj-active' }
  ];
  idx.mentionPullRequestsCacheKey = 'loc-1:5:proj-active';
  idx.currentMentionEnvironmentId = () => 'env-1';
  idx.currentMentionLinkedLabels = () => ({});
  idx.currentWorkspace = () => '/ws/active';
  idx.mentionEnvironmentCandidates = () => [];
  idx.draftProject = () => undefined;
  idx.inlineMentionFileEntries = idx.mentionFileEntries;
  idx.inlineMentionExtraThreads = [];
  idx.inlineMentionItems = [];
  idx.prompt = '';
  idx.composerCursor = 0;
  idx.composerSelectionEnd = 0;
  idx.status = '';
  idx.panelOpen = true;
  idx.addedContexts = [];
  idx.upsertDraftContext = (ctx, msg) => { idx.addedContexts.push({ ctx, msg }); return true; };
  idx.clearInlineMention = () => { idx.inlineMentionTrigger = undefined; idx.inlineMentionItems = []; };
  idx.syncComposerExpanded = () => {};
  idx.scheduleDraftSave = () => {};
  idx.composerController = { caretPosition() {} };

  // 1) Current-project priority ranks proj-active threads & files ahead of newer proj-other items
  idx.commandQuery = 'auth';
  const sheet = idx.sheetMentionGroups();
  assert.equal(sheet.threads[0].threadId, 'thr-same');
  assert.equal(sheet.threads[0].inCurrentProject, true);
  assert.equal(sheet.files[0].path, 'active/auth.ts');
  assert.equal(sheet.files[0].inCurrentProject, true);

  // 2) Inline @skill: produces skill items and selecting attaches deterministicSkillContext
  idx.prompt = '请使用 @skill:rev';
  idx.inlineMentionTrigger = { query: 'skill:rev', rangeStart: 4, rangeEnd: 14 };
  idx.refreshInlineMentionItems();
  assert.equal(idx.inlineMentionItems.length, 1);
  assert.equal(idx.inlineMentionItems[0].kind, 'skill');
  assert.equal(idx.inlineMentionItems[0].skillName, 'code-review');
  idx.applyMentionItem(idx.inlineMentionItems[0], idx.inlineMentionTrigger);
  assert.equal(idx.addedContexts[0].ctx.kind, 'skill');
  assert.equal(idx.addedContexts[0].ctx.payload.name, 'code-review');
  assert.equal(idx.prompt, '请使用 ');

  // 3) Inline @pr: produces PR items (current project ranked first) and selecting attaches valid UnknownContextRecord
  idx.prompt = '核对 @pr:';
  idx.inlineMentionTrigger = { query: 'pr:', rangeStart: 3, rangeEnd: 7 };
  idx.refreshInlineMentionItems();
  assert.deepEqual(idx.inlineMentionItems.map((i) => i.prNumber), [43, 42, 99]);
  idx.applyMentionItem(idx.inlineMentionItems[1], idx.inlineMentionTrigger);
  const prRecord = idx.addedContexts[1].ctx;
  assert.equal(prRecord.kind, 'pull-request');
  assert.equal(prRecord.label, 'org/main#42 Fix mention priority');
  assert.equal(prRecord.payload.number, 42);
  const wireContext = R4.contextPayload([idx.addedContexts[0].ctx, prRecord]);
  assert.equal(wireContext.records[0].name, 'code-review');
  assert.equal(wireContext.records[1].payload.number, 42);
  assert.equal(wireContext.records[1].payload.repository, 'org/main');
});

// ============================================================================
// B-01 #4: Subagent Tree Reads Real ThreadState.subagents + Upstream parentNodeId
// ============================================================================

test('B-01 #4: Wire.ThreadState.subagents + parentNodeId + executionNodes build real hierarchy through Index and ThreadAgentsPanel', async () => {
  const threadState = new Wire.ThreadState('thr-sub');
  threadState.apply({
    kind: 'snapshot',
    snapshotSequence: 12,
    projection: {
      thread: { id: 'thr-sub', projectId: 'proj-1', title: 'Main' },
      runs: [],
      messages: [],
      nodes: [
        { id: 'root-node', threadId: 'thr-sub', runId: 'run-1', parentNodeId: null, kind: 'root_turn' },
        { id: 'tool-call-1', threadId: 'thr-sub', runId: 'run-1', parentNodeId: 'sub-parent', kind: 'tool_call' }
      ],
      subagents: [
        {
          id: 'sub-parent',
          threadId: 'thr-sub',
          runId: 'run-1',
          parentNodeId: 'root-node',
          origin: 'app_owned',
          createdBy: 'agent',
          driver: 'codex',
          status: 'idle',
          parked: true,
          title: 'Coordinator Subagent'
        },
        {
          id: 'sub-direct-child',
          threadId: 'thr-sub',
          runId: 'run-1',
          parentNodeId: 'sub-parent',
          origin: 'app_owned',
          createdBy: 'agent',
          driver: 'codex',
          status: 'running',
          title: 'Direct Child via parentNodeId'
        },
        {
          id: 'sub-via-exec-node',
          threadId: 'thr-sub',
          runId: 'run-1',
          parentNodeId: 'tool-call-1',
          origin: 'provider_native',
          createdBy: 'workflow',
          driver: 'claudeAgent',
          status: 'completed',
          title: 'Child via ExecutionNode parentNodeId'
        }
      ],
      turnItems: []
    }
  });

  // Note: threadState.details has NO subagents field; real projection lives on threadState.subagents
  assert.equal(threadState.details.subagents, undefined);
  assert.equal(threadState.subagents.length, 3);

  const IndexHarness = await loadIndexMethodHarness(
    ['  private currentRawSubagents('],
    {
      client: { thread: threadState },
      optionalRecord: Wire.optionalRecord,
      objects: Wire.objects
    }
  );
  const idx = new IndexHarness();
  const rawSubagents = idx.currentRawSubagents();
  assert.equal(rawSubagents.length, 3);

  const ThreadAgentsPanel = await loadThreadAgentsPanelClass();
  const panel = new ThreadAgentsPanel();
  panel.subagents = R4.subagents(threadState.subagents);
  panel.rawSubagents = rawSubagents;
  panel.executionNodes = threadState.nodes;
  const tree = panel.resolvedTree();

  assert.equal(tree.roots.length, 1);
  assert.equal(tree.roots[0].id, 'sub-parent');
  assert.equal(tree.roots[0].displayStatus, 'waiting');
  assert.equal(tree.roots[0].directChildCount, 2);
  assert.equal(tree.roots[0].totalDescendantCount, 2);
  assert.deepEqual(tree.roots[0].children.map((c) => c.id), ['sub-direct-child', 'sub-via-exec-node']);
  assert.equal(tree.roots[0].children[0].depth, 1);
  assert.equal(tree.roots[0].children[1].depth, 1);
  assert.equal(tree.roots[0].children[1].creationSource, 'workflow');
});

// ============================================================================
// B-01 #5: Historical Search Jump (Workspace.searchDetailed -> T3Client.searchThreadMessages -> Scroll & Highlight)
// ============================================================================

test('B-01 #5: Workspace.searchDetailed preserves jump targets and Index.locateHistoricalSearchMatch calls searchThreadMessages, pages history, and scrolls', async () => {
  const rpcCalls = [];
  const olderMessage = { id: 'msg-old-7', role: 'assistant', text: 'Found the needle in archive history', time: '' };
  const recentMessage = { id: 'msg-new-1', role: 'user', text: 'Latest turn', time: '' };

  const liveClient = new T3Client();
  liveClient.ready = true;
  liveClient.thread = new Wire.ThreadState('thr-hist');
  liveClient.thread.messages = [recentMessage];
  liveClient.thread.hasMoreHistory = true;
  liveClient.rpc = {
    request(method, payload) {
      rpcCalls.push({ method, payload });
      if (method === 'orchestration.searchThreads') {
        return Promise.resolve({
          matches: [{
            threadId: 'thr-hist',
            projectId: 'proj-1',
            source: 'assistant',
            snippet: '…before context needle after context…',
            messageId: 'msg-old-7',
            messageCreatedAt: '2026-01-01T00:00:00.000Z'
          }]
        });
      }
      if (method === 'orchestration.searchThread') {
        return Promise.resolve({
          snapshotSequence: 5,
          totalMatches: 1,
          activeIndex: 0,
          match: { entryId: 'msg-old-7', runId: null, occurrence: 0 }
        });
      }
      return Promise.resolve({});
    },
    cancelStream() {},
    fail() {}
  };
  let loadOlderCalls = 0;
  liveClient.loadOlderHistory = async () => {
    loadOlderCalls += 1;
    liveClient.thread.messages = [olderMessage, recentMessage];
    liveClient.thread.hasMoreHistory = false;
    return true;
  };

  try {
    const registry = { clients: new Map([['loc-1', liveClient]]) };
    const workspace = new WorkspaceActions(registry);
    const searchRes = await workspace.searchDetailed(
      [{ localId: 'loc-1', environmentId: 'env-1', label: 'Mac' }],
      'needle',
      []
    );
    assert.equal(searchRes.hits['loc-1:thr-hist'], '…before context needle after context…');
    const target = searchRes.targets['loc-1:thr-hist'];
    assert.ok(target);
    assert.equal(target.entryId, 'msg-old-7');
    assert.equal(target.near.before, '…before context ');
    assert.equal(target.near.after, ' after context…');

    const IndexHarness = await loadIndexMethodHarness(
      [
        '  private resetChatSearch(',
        '  private updateChatSearch(',
        '  private recomputeChatSearchMatches(',
        '  private applyChatSearchMatch(',
        '  private scrollToResolvedSearchEntry(',
        '  private async pageOlderHistoryForSearchEntry(',
        '  private applyPendingSearchJumpIfReady(',
        '  private async locateHistoricalSearchMatch('
      ],
      {
        client: liveClient,
        optionalRecord: Wire.optionalRecord,
        findChatSearchMatches: Keyboard.findChatSearchMatches,
        chatMessageListIndex: Keyboard.chatMessageListIndex,
        ScrollAlign: { START: 0, CENTER: 1, END: 2, AUTO: 3 }
      }
    );

    const scrolledTo = [];
    const idx = new IndexHarness();
    idx.alive = true;
    idx.draftMode = false;
    idx.selectedLocalId = 'loc-1';
    idx.threadId = 'thr-hist';
    idx.messages = [recentMessage];
    idx.hasMoreHistory = true;
    idx.chatSearchOpen = false;
    idx.chatSearchQuery = '';
    idx.chatSearchMatches = [];
    idx.chatSearchMatchCount = 0;
    idx.chatSearchIndex = -1;
    idx.chatSearchActiveMessageId = '';
    idx.chatSearchMatchMap = {};
    idx.pendingScrollBottomKey = 'loc-1:thr-hist';
    idx.searchJumpSeq = 0;
    idx.pendingSearchJumpEntry = undefined;
    idx.optionalRegistry = () => registry;
    idx.scroller = { scrollToIndex: (index) => scrolledTo.push(index) };

    const jumped = await idx.locateHistoricalSearchMatch('loc-1', 'thr-hist', 'needle', target);
    assert.equal(jumped, true);
    assert.equal(idx.pendingScrollBottomKey, '');
    assert.equal(idx.chatSearchOpen, true);
    assert.equal(idx.chatSearchQuery, 'needle');
    assert.equal(idx.chatSearchActiveMessageId, 'msg-old-7');
    assert.equal(loadOlderCalls, 1);
    assert.deepEqual(scrolledTo, [0]);

    const searchThreadCall = rpcCalls.find((c) => c.method === 'orchestration.searchThread');
    assert.ok(searchThreadCall);
    assert.equal(searchThreadCall.payload.threadId, 'thr-hist');
    assert.equal(searchThreadCall.payload.query, 'needle');
    assert.equal(searchThreadCall.payload.start.entryId, 'msg-old-7');
    assert.equal(searchThreadCall.payload.start.near.before, '…before context ');

    // Also verify snapshot-arrives-after-search race: messages initially empty -> arms pendingSearchJumpEntry -> snapshot triggers scroll
    scrolledTo.length = 0;
    idx.messages = [];
    liveClient.thread.messages = [];
    const armedResult = await idx.locateHistoricalSearchMatch('loc-1', 'thr-hist', 'needle', target);
    assert.equal(armedResult, false);
    assert.equal(idx.pendingSearchJumpEntry?.entryId, 'msg-old-7');
    idx.messages = [olderMessage, recentMessage];
    idx.hasMoreHistory = false;
    idx.applyPendingSearchJumpIfReady('loc-1:thr-hist');
    assert.equal(idx.pendingSearchJumpEntry, undefined);
    assert.equal(idx.chatSearchActiveMessageId, 'msg-old-7');
    assert.deepEqual(scrolledTo, [0]);

    // R3-1: Query switch invalidates in-flight search so stale 'needle' never overwrites local 'latest'
    let releaseStaleSearch;
    let searchCount = 0;
    liveClient.rpc.request = (method) => {
      if (method === 'orchestration.searchThread') {
        searchCount += 1;
        return new Promise((resolve) => { releaseStaleSearch = resolve; });
      }
      return Promise.resolve({});
    };
    idx.messages = [recentMessage];
    liveClient.thread.messages = [recentMessage];
    idx.hasMoreHistory = true;
    liveClient.thread.hasMoreHistory = true;
    scrolledTo.length = 0;
    idx.updateChatSearch('needle');
    assert.equal(searchCount, 1);
    // Simulate 12 sync updates while search is in flight -> ZERO duplicate RPCs!
    for (let s = 0; s < 12; s += 1) {
      idx.applyPendingSearchJumpIfReady('loc-1:thr-hist');
    }
    assert.equal(searchCount, 1, 'Sync storm during in-flight search must NOT spawn duplicate searchThread RPCs');
    // User edits query to 'Latest' which matches locally -> invalidates stale 'needle'
    idx.updateChatSearch('Latest');
    assert.equal(idx.chatSearchActiveMessageId, 'msg-new-1');
    const scrollsAfterLatest = scrolledTo.slice();
    releaseStaleSearch({
      snapshotSequence: 9,
      totalMatches: 1,
      activeIndex: 0,
      match: { entryId: 'msg-old-7', runId: null, occurrence: 0 }
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(idx.chatSearchQuery, 'Latest');
    assert.equal(idx.chatSearchActiveMessageId, 'msg-new-1');
    assert.deepEqual(scrolledTo, scrollsAfterLatest);

    // R3-2: Deep history (page 6) passes throughEntryId AND pages beyond 5 when server returns 1 page per call
    const deepMessage = { id: 'msg-page-6', role: 'assistant', text: 'Deep needle on page 6', time: '' };
    let pageCalls = 0;
    const throughArgs = [];
    liveClient.rpc.request = (method) => {
      if (method === 'orchestration.searchThread') {
        return Promise.resolve({
          snapshotSequence: 10,
          totalMatches: 1,
          activeIndex: 0,
          match: { entryId: 'msg-page-6', runId: null, occurrence: 0 }
        });
      }
      return Promise.resolve({});
    };
    liveClient.loadOlderHistory = async (throughEntryId = '') => {
      pageCalls += 1;
      throughArgs.push(throughEntryId);
      const synthetic = pageCalls === 6
        ? deepMessage
        : { id: 'msg-page-' + String(pageCalls), role: 'user', text: 'page ' + String(pageCalls), time: '' };
      liveClient.thread.messages = [synthetic].concat(liveClient.thread.messages);
      liveClient.thread.historyCursor = 'cur-' + String(pageCalls);
      liveClient.thread.hasMoreHistory = pageCalls < 6;
      return true;
    };
    idx.messages = [recentMessage];
    liveClient.thread.messages = [recentMessage];
    liveClient.thread.historyCursor = 'cur-0';
    liveClient.thread.hasMoreHistory = true;
    idx.hasMoreHistory = true;
    scrolledTo.length = 0;
    const deepFound = await idx.locateHistoricalSearchMatch('loc-1', 'thr-hist', 'Deep needle', undefined);
    assert.equal(deepFound, true);
    assert.equal(pageCalls, 6);
    assert.equal(throughArgs[0], 'msg-page-6');
    assert.equal(idx.chatSearchActiveMessageId, 'msg-page-6');
    assert.equal(scrolledTo.length, 1);

    // R3-3: Verify real T3Client.loadOlderHistory appends throughEntryId query parameter
    const httpPaths = [];
    const realHistoryClient = new T3Client();
    realHistoryClient.ready = true;
    realHistoryClient.thread = new Wire.ThreadState('thr-deep');
    realHistoryClient.thread.historyCursor = 'cur-abc';
    realHistoryClient.thread.hasMoreHistory = true;
    realHistoryClient.activeBase = () => 'https://host.test';
    realHistoryClient.httpJson = async (_base, reqPath) => {
      httpPaths.push(reqPath);
      return { items: [], nextCursor: '', hasMoreHistory: false };
    };
    try {
      const ok = await realHistoryClient.loadOlderHistory('entry-page-6');
      assert.equal(ok, true);
      assert.equal(httpPaths.length, 1);
      assert.ok(httpPaths[0].includes('cursor=cur-abc'));
      assert.ok(httpPaths[0].includes('throughEntryId=entry-page-6'));
    } finally {
      realHistoryClient.disconnect('test-done', false, true);
    }

    // R4-1: Out-of-order concurrent history loads from same cursor C-0 — late Query A MUST NOT overwrite Query B cursor/hasMoreHistory/messages or fire onUpdate
    const raceClient = new T3Client();
    raceClient.ready = true;
    raceClient.thread = new Wire.ThreadState('thr-race');
    raceClient.thread.apply({
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: {
        thread: { id: 'thr-race', projectId: 'proj-1', title: 'Race' },
        runs: [],
        messages: [],
        turnItems: [{ id: 'item-tail', messageId: 'm-tail', type: 'user_message', text: 'Latest tail', createdAt: '2026-01-01T00:05:00.000Z' }]
      }
    });
    raceClient.thread.historyCursor = 'C-0';
    raceClient.thread.hasMoreHistory = true;
    raceClient.activeBase = () => 'https://host.test';
    let raceUpdates = 0;
    raceClient.onUpdate = () => { raceUpdates += 1; };
    const pendingHttp = new Map();
    raceClient.httpJson = (_base, reqPath) => new Promise((resolve) => {
      pendingHttp.set(reqPath, resolve);
    });
    try {
      let queryAValid = true;
      const loadA = raceClient.loadOlderHistory('entry-near', () => queryAValid);
      // User switches to Query B (invalidating A) and loads far history from same cursor C-0
      queryAValid = false;
      const loadB = raceClient.loadOlderHistory('entry-far', () => true);
      const pathA = Array.from(pendingHttp.keys()).find((p) => p.includes('throughEntryId=entry-near'));
      const pathB = Array.from(pendingHttp.keys()).find((p) => p.includes('throughEntryId=entry-far'));
      assert.ok(pathA && pathB);
      pendingHttp.get(pathB)({
        items: [{ item: { id: 'item-far', messageId: 'entry-far', type: 'assistant_message', text: 'Far target', createdAt: '2026-01-01T00:01:00.000Z' } }],
        nextCursor: '',
        hasMoreHistory: false
      });
      assert.equal(await loadB, true);
      assert.equal(raceClient.thread.historyCursor, '');
      assert.equal(raceClient.thread.hasMoreHistory, false);
      assert.deepEqual(raceClient.thread.messages.map((m) => m.id), ['entry-far', 'm-tail']);
      const updatesAfterB = raceUpdates;

      // Late response A arrives after B committed -> MUST be ignored completely!
      pendingHttp.get(pathA)({
        items: [{ item: { id: 'item-near', messageId: 'entry-near', type: 'assistant_message', text: 'Near stale', createdAt: '2026-01-01T00:03:00.000Z' } }],
        nextCursor: 'C-near',
        hasMoreHistory: true
      });
      assert.equal(await loadA, false);
      assert.equal(raceUpdates, updatesAfterB);
      assert.equal(raceClient.thread.historyCursor, '');
      assert.equal(raceClient.thread.hasMoreHistory, false);
      assert.deepEqual(raceClient.thread.messages.map((m) => m.id), ['entry-far', 'm-tail']);
    } finally {
      raceClient.disconnect('test-done', false, true);
    }

    // R4-2: Query A history HTTP in flight -> switch to local hit Query B -> late HTTP A MUST NOT commit or trigger prepend scrollToIndex
    const scrollClient = new T3Client();
    scrollClient.ready = true;
    scrollClient.thread = new Wire.ThreadState('thr-scroll');
    scrollClient.thread.apply({
      kind: 'snapshot',
      snapshotSequence: 2,
      projection: {
        thread: { id: 'thr-scroll', projectId: 'proj-1', title: 'Scroll' },
        runs: [],
        messages: [],
        turnItems: [
          { id: 'item-0', messageId: 'm0', type: 'user_message', text: 'alpha', createdAt: '2026-01-01T00:01:00.000Z' },
          { id: 'item-1', messageId: 'm1', type: 'assistant_message', text: 'beta', createdAt: '2026-01-01T00:02:00.000Z' },
          { id: 'item-2', messageId: 'm2', type: 'user_message', text: 'gamma', createdAt: '2026-01-01T00:03:00.000Z' },
          { id: 'item-3', messageId: 'm3', type: 'assistant_message', text: 'local hit B', createdAt: '2026-01-01T00:04:00.000Z' },
          { id: 'item-4', messageId: 'm4', type: 'user_message', text: 'omega', createdAt: '2026-01-01T00:05:00.000Z' }
        ]
      }
    });
    scrollClient.thread.historyCursor = 'C-scroll';
    scrollClient.thread.hasMoreHistory = true;
    scrollClient.activeBase = () => 'https://host.test';
    scrollClient.rpc = {
      request(method) {
        if (method === 'orchestration.searchThread') {
          return Promise.resolve({
            snapshotSequence: 2,
            totalMatches: 1,
            activeIndex: 0,
            match: { entryId: 'm-older-0', runId: null, occurrence: 0 }
          });
        }
        return Promise.resolve({});
      },
      cancelStream() {},
      fail() {}
    };
    let resolveHistoryA;
    scrollClient.httpJson = () => new Promise((resolve) => { resolveHistoryA = resolve; });

    const scrollEvents = [];
    const ScrollHarness = await loadIndexMethodHarness(
      [
        '  private resetChatSearch(',
        '  private updateChatSearch(',
        '  private recomputeChatSearchMatches(',
        '  private applyChatSearchMatch(',
        '  private scrollToResolvedSearchEntry(',
        '  private async pageOlderHistoryForSearchEntry(',
        '  private applyPendingSearchJumpIfReady(',
        '  private async locateHistoricalSearchMatch('
      ],
      {
        client: scrollClient,
        optionalRecord: Wire.optionalRecord,
        findChatSearchMatches: Keyboard.findChatSearchMatches,
        chatMessageListIndex: Keyboard.chatMessageListIndex,
        ScrollAlign: { START: 0, CENTER: 1, END: 2, AUTO: 3 }
      }
    );
    const sIdx = new ScrollHarness();
    sIdx.alive = true;
    sIdx.draftMode = false;
    sIdx.selectedLocalId = 'loc-1';
    sIdx.threadId = 'thr-scroll';
    sIdx.messages = scrollClient.thread.messages.slice();
    sIdx.hasMoreHistory = true;
    sIdx.chatSearchOpen = true;
    sIdx.chatSearchQuery = '';
    sIdx.chatSearchMatches = [];
    sIdx.chatSearchMatchCount = 0;
    sIdx.chatSearchIndex = -1;
    sIdx.chatSearchActiveMessageId = '';
    sIdx.chatSearchMatchMap = {};
    sIdx.pendingScrollBottomKey = '';
    sIdx.searchJumpSeq = 0;
    sIdx.pendingSearchJumpEntry = undefined;
    sIdx.optionalRegistry = () => ({ clients: new Map([['loc-1', scrollClient]]) });
    sIdx.scroller = {
      scrollToIndex: (index, smooth, align) => scrollEvents.push({ index, smooth, align })
    };
    let scrollOnUpdateCalls = 0;
    scrollClient.onUpdate = () => {
      scrollOnUpdateCalls += 1;
      const prevLen = sIdx.messages.length;
      sIdx.messages = scrollClient.thread.messages.slice();
      sIdx.hasMoreHistory = scrollClient.thread.hasMoreHistory;
      const prepended = sIdx.messages.length - prevLen;
      if (prepended > 0) {
        sIdx.scroller.scrollToIndex(4 + prepended, false, 0);
      }
    };
    try {
      // Start Query A (searchThread resolves immediately, then real loadOlderHistory HTTP pauses)
      sIdx.updateChatSearch('deep-query-A');
      await new Promise((r) => setTimeout(r, 10));
      assert.ok(typeof resolveHistoryA === 'function');

      // Switch to local hit Query B -> scrolls to m3 (index 4 because hasMoreHistory header shifts by +1)
      sIdx.updateChatSearch('local hit B');
      assert.equal(sIdx.chatSearchActiveMessageId, 'm3');
      assert.deepEqual(scrollEvents, [{ index: 4, smooth: true, align: 1 }]);

      // Stale HTTP response A arrives with 22 older items -> MUST NOT prepend, fire onUpdate, or scroll!
      const olderItems = Array.from({ length: 22 }, (_, i) => ({
        item: {
          id: 'item-older-' + String(i),
          messageId: 'm-older-' + String(i),
          type: 'assistant_message',
          text: i === 0 ? 'deep-query-A hit' : 'filler ' + String(i),
          createdAt: '2026-01-01T00:00:' + String(i).padStart(2, '0') + '.000Z'
        }
      }));
      resolveHistoryA({ items: olderItems, nextCursor: 'C-older', hasMoreHistory: true });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(scrollOnUpdateCalls, 0);
      assert.equal(scrollClient.thread.messages.length, 5);
      assert.equal(scrollClient.thread.historyCursor, 'C-scroll');
      assert.equal(sIdx.chatSearchActiveMessageId, 'm3');
      assert.deepEqual(scrollEvents, [{ index: 4, smooth: true, align: 1 }]);

      // R4-3: Normal manual loadOlderHistory() (without shouldCommit) still commits cleanly
      scrollClient.httpJson = async () => ({
        items: [{ item: { id: 'item-manual', messageId: 'm-manual', type: 'user_message', text: 'Manual older', createdAt: '2026-01-01T00:00:01.000Z' } }],
        nextCursor: 'C-manual-next',
        hasMoreHistory: false
      });
      const manualOk = await scrollClient.loadOlderHistory();
      assert.equal(manualOk, true);
      assert.equal(scrollOnUpdateCalls, 1);
      assert.equal(scrollClient.thread.messages[0].id, 'm-manual');
      assert.equal(scrollClient.thread.historyCursor, 'C-manual-next');
      assert.equal(scrollClient.thread.hasMoreHistory, false);
    } finally {
      scrollClient.disconnect('test-done', false, true);
    }

    // R5-1: Same-cursor replacement snapshot during in-flight history HTTP MUST discard stale page (historyEpoch bump),
    // while normal incremental event (unchanged historyEpoch) MUST still allow valid history page commit.
    const epochClient = new T3Client();
    epochClient.ready = true;
    epochClient.saved = { base: 'https://host.test', token: 'tok', environmentId: 'env-1' };
    epochClient.saveRecovery = async () => {};
    epochClient.activeBase = () => 'https://host.test';
    let epochStreamChunk;
    epochClient.rpc = {
      request(method, _payload, onChunk) {
        if (method === 'orchestration.subscribeThread') {
          epochStreamChunk = onChunk;
          return new Promise(() => {});
        }
        return Promise.resolve({});
      },
      cancelStream() {},
      fail() {}
    };
    const makeWindowItems = (start, end) =>
      Array.from({ length: end - start }, (_, idx) => {
        const n = start + idx;
        const pad = String(n).padStart(3, '0');
        return {
          id: 'item-' + pad,
          messageId: 'id-' + pad,
          type: n % 2 === 0 ? 'user_message' : 'assistant_message',
          text: 'msg ' + pad,
          createdAt: '2026-01-01T00:' + String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0') + '.000Z'
        };
      });
    try {
      await epochClient.watch('thr-epoch');
      assert.ok(typeof epochStreamChunk === 'function');
      // Initial snapshot: 10 messages (id-090..id-099), cursor='cursor-90', epoch=1
      epochStreamChunk({
        kind: 'snapshot',
        snapshotSequence: 10,
        historyCursor: 'cursor-90',
        hasMoreHistory: true,
        projection: {
          thread: { id: 'thr-epoch', projectId: 'proj-1', title: 'Epoch v1' },
          runs: [],
          messages: [],
          turnItems: makeWindowItems(90, 100)
        }
      });
      assert.equal(epochClient.thread.historyEpoch, 1);
      assert.equal(epochClient.thread.historyCursor, 'cursor-90');
      assert.equal(epochClient.thread.messages.length, 10);

      let resolveEpochHttp;
      epochClient.httpJson = () => new Promise((resolve) => { resolveEpochHttp = resolve; });
      let epochUpdates = 0;
      epochClient.onUpdate = () => { epochUpdates += 1; };

      // Start history load from epoch=1, cursor='cursor-90'
      const staleFetch = epochClient.loadOlderHistory('id-021');
      assert.ok(typeof resolveEpochHttp === 'function');

      // Replacement snapshot arrives on the SAME ThreadState with the EXACT SAME cursor='cursor-90' -> historyEpoch becomes 2
      epochStreamChunk({
        kind: 'snapshot',
        snapshotSequence: 20,
        historyCursor: 'cursor-90',
        hasMoreHistory: true,
        projection: {
          thread: { id: 'thr-epoch', projectId: 'proj-1', title: 'Epoch v2' },
          runs: [],
          messages: [],
          turnItems: makeWindowItems(90, 100)
        }
      });
      assert.equal(epochClient.thread.historyEpoch, 2);
      assert.equal(epochClient.thread.historyCursor, 'cursor-90');
      const updatesAfterReplacement = epochUpdates;

      // Stale HTTP response from epoch=1 arrives with 69 items -> MUST be discarded!
      resolveEpochHttp({
        items: makeWindowItems(21, 90).map((item) => ({ item })),
        nextCursor: 'cursor-21',
        hasMoreHistory: true
      });
      assert.equal(await staleFetch, false);
      assert.equal(epochUpdates, updatesAfterReplacement);
      assert.equal(epochClient.thread.messages.length, 10);
      assert.equal(epochClient.thread.historyCursor, 'cursor-90');
      assert.equal(epochClient.thread.hasMoreHistory, true);

      // Control: normal incremental event during in-flight history HTTP (epoch stays 2) MUST still commit!
      let resolveControlHttp;
      epochClient.httpJson = () => new Promise((resolve) => { resolveControlHttp = resolve; });
      const validFetch = epochClient.loadOlderHistory('id-070');
      assert.ok(typeof resolveControlHttp === 'function');
      epochStreamChunk({
        kind: 'event',
        sequence: 21,
        event: {
          threadId: 'thr-epoch',
          type: 'turn-item.updated',
          payload: {
            id: 'item-100',
            messageId: 'id-100',
            type: 'assistant_message',
            text: 'live incremental event',
            createdAt: '2026-01-01T00:02:00.000Z'
          }
        }
      });
      assert.equal(epochClient.thread.historyEpoch, 2);
      assert.equal(epochClient.thread.messages.length, 11);
      resolveControlHttp({
        items: makeWindowItems(70, 90).map((item) => ({ item })),
        nextCursor: 'cursor-70',
        hasMoreHistory: true
      });
      assert.equal(await validFetch, true);
      assert.equal(epochClient.thread.messages.length, 31);
      assert.equal(epochClient.thread.historyCursor, 'cursor-70');
      assert.equal(epochClient.thread.messages[0].id, 'id-070');
      assert.equal(epochClient.thread.messages[30].id, 'id-100');
    } finally {
      epochClient.disconnect('test-done', false, true);
    }

    // R5-2: Concurrent manual loadOlderHistory committing first MUST NOT fail active search (both manual-first & search-first orderings).
    // Uses 100-message history (initial 10 id-090..id-099, manual page returns 40 -> cursor 50, search target id-021 -> 79 total, cursor 21).
    for (const ordering of ['manual-first', 'search-first']) {
      const concClient = new T3Client();
      concClient.ready = true;
      concClient.activeBase = () => 'https://host.test';
      concClient.thread = new Wire.ThreadState('thr-conc-' + ordering);
      concClient.thread.apply({
        kind: 'snapshot',
        snapshotSequence: 10,
        historyCursor: 'cursor-90',
        hasMoreHistory: true,
        projection: {
          thread: { id: 'thr-conc-' + ordering, projectId: 'proj-1', title: 'Concurrent ' + ordering },
          runs: [],
          messages: [],
          turnItems: makeWindowItems(90, 100)
        }
      });
      concClient.rpc = {
        request(method) {
          if (method === 'orchestration.searchThread') {
            return Promise.resolve({
              snapshotSequence: 10,
              totalMatches: 1,
              activeIndex: 0,
              match: { entryId: 'id-021', runId: null, occurrence: 0 }
            });
          }
          return Promise.resolve({});
        },
        cancelStream() {},
        fail() {}
      };

      const historyRequests = [];
      concClient.httpJson = (_base, reqPath) => {
        const url = new URL('https://host.test' + reqPath);
        const cursor = url.searchParams.get('cursor') || '';
        const through = url.searchParams.get('throughEntryId') || '';
        const cursorNum = Number(cursor.replace('cursor-', ''));
        const startIdx = through ? Number(through.replace('id-', '')) : Math.max(0, cursorNum - 40);
        const response = {
          items: makeWindowItems(startIdx, cursorNum).map((item) => ({ item })),
          nextCursor: startIdx > 0 ? 'cursor-' + String(startIdx) : '',
          hasMoreHistory: startIdx > 0
        };
        if (cursor === 'cursor-90') {
          let resolveReq;
          const promise = new Promise((resolve) => { resolveReq = resolve; });
          historyRequests.push({ cursor, through, resolve: () => resolveReq(response) });
          return promise;
        }
        historyRequests.push({ cursor, through, resolvedImmediately: true });
        return Promise.resolve(response);
      };

      const ConcHarness = await loadIndexMethodHarness(
        [
          '  private resetChatSearch(',
          '  private updateChatSearch(',
          '  private recomputeChatSearchMatches(',
          '  private applyChatSearchMatch(',
          '  private scrollToResolvedSearchEntry(',
          '  private async pageOlderHistoryForSearchEntry(',
          '  private applyPendingSearchJumpIfReady(',
          '  private async locateHistoricalSearchMatch('
        ],
        {
          client: concClient,
          optionalRecord: Wire.optionalRecord,
          findChatSearchMatches: Keyboard.findChatSearchMatches,
          chatMessageListIndex: Keyboard.chatMessageListIndex,
          ScrollAlign: { START: 0, CENTER: 1, END: 2, AUTO: 3 }
        }
      );
      const cIdx = new ConcHarness();
      cIdx.alive = true;
      cIdx.draftMode = false;
      cIdx.selectedLocalId = 'loc-1';
      cIdx.threadId = 'thr-conc-' + ordering;
      cIdx.messages = concClient.thread.messages.slice();
      cIdx.hasMoreHistory = true;
      cIdx.chatSearchOpen = true;
      cIdx.chatSearchQuery = '';
      cIdx.chatSearchMatches = [];
      cIdx.chatSearchMatchCount = 0;
      cIdx.chatSearchIndex = -1;
      cIdx.chatSearchActiveMessageId = '';
      cIdx.chatSearchMatchMap = {};
      cIdx.pendingScrollBottomKey = '';
      cIdx.searchJumpSeq = 0;
      cIdx.pendingSearchJumpEntry = undefined;
      cIdx.status = '';
      cIdx.optionalRegistry = () => ({ clients: new Map([['loc-1', concClient]]) });
      const concScrolls = [];
      cIdx.scroller = { scrollToIndex: (index, smooth, align) => concScrolls.push({ index, smooth, align }) };
      concClient.onUpdate = () => {
        cIdx.messages = concClient.thread.messages.slice();
        cIdx.hasMoreHistory = concClient.thread.hasMoreHistory;
      };

      try {
        let manualPromise;
        let searchPromise;
        if (ordering === 'manual-first') {
          manualPromise = concClient.loadOlderHistory();
          searchPromise = cIdx.locateHistoricalSearchMatch('loc-1', 'thr-conc-' + ordering, 'msg 021', undefined);
        } else {
          searchPromise = cIdx.locateHistoricalSearchMatch('loc-1', 'thr-conc-' + ordering, 'msg 021', undefined);
          await new Promise((r) => setTimeout(r, 10));
          manualPromise = concClient.loadOlderHistory();
        }
        await new Promise((r) => setTimeout(r, 10));
        const manualReq = historyRequests.find((r) => r.cursor === 'cursor-90' && r.through === '');
        const searchReq1 = historyRequests.find((r) => r.cursor === 'cursor-90' && r.through === 'id-021');
        assert.ok(manualReq && searchReq1, ordering + ': both manual and initial search requests must be in flight');

        // Manual finishes FIRST -> commits 40 items (total 50, cursor-50)
        manualReq.resolve();
        assert.equal(await manualPromise, true);
        assert.equal(concClient.thread.messages.length, 50);
        assert.equal(concClient.thread.historyCursor, 'cursor-50');

        // Stale searchReq1 finishes SECOND -> rejected (returns false), loop retries from cursor-50 and loads remaining 29 items!
        searchReq1.resolve();
        const located = await searchPromise;
        assert.equal(located, true, ordering + ': search must recover from concurrent manual commit and locate id-021');
        assert.equal(concClient.thread.messages.length, 79);
        assert.equal(concClient.thread.historyCursor, 'cursor-21');
        assert.equal(cIdx.chatSearchActiveMessageId, 'id-021');
        assert.equal(cIdx.status, '');
        assert.equal(concScrolls.length, 1);
        assert.ok(historyRequests.some((r) => r.cursor === 'cursor-50' && r.through === 'id-021'));
      } finally {
        concClient.disconnect('test-done', false, true);
      }
    }

    // R5-3: Zero-progress safety guard still exits immediately when loadOlderHistory returns false without cursor/epoch progress
    const stallClient = new T3Client();
    stallClient.ready = true;
    stallClient.thread = new Wire.ThreadState('thr-stall');
    stallClient.thread.messages = [recentMessage];
    stallClient.thread.historyCursor = '';
    stallClient.thread.hasMoreHistory = true;
    let stallAttempts = 0;
    const origLoadOlder = stallClient.loadOlderHistory.bind(stallClient);
    stallClient.loadOlderHistory = async (through, shouldCommit) => {
      stallAttempts += 1;
      return origLoadOlder(through, shouldCommit);
    };
    const StallHarness = await loadIndexMethodHarness(
      ['  private async pageOlderHistoryForSearchEntry('],
      { client: stallClient }
    );
    const stIdx = new StallHarness();
    stIdx.messages = [recentMessage];
    stIdx.hasMoreHistory = true;
    try {
      const found = await stIdx.pageOlderHistoryForSearchEntry(stallClient, 'thr-stall', 'id-missing', () => true);
      assert.equal(found, false);
      assert.equal(stallAttempts, 1, 'Zero-progress loadOlderHistory returning false must exit after 1 attempt');
    } finally {
      stallClient.disconnect('test-done', false, true);
    }
  } finally {
    liveClient.disconnect('test-done', false, true);
  }
});

// ============================================================================
// B-01 #6: Sidebar Row Layout Reads Upstream defaultSidebarRowLayout & defaultSidebarRowLayoutSetAt
// ============================================================================

test('B-01 #6: Index.currentSidebarRowLayout resolves newest upstream defaultSidebarRowLayout across connected servers', async () => {
  const connOld = {
    ready: true,
    config: {
      settings: {
        defaultSidebarRowLayout: {
          top: ['title:wrap', 'spacer', 'time'],
          middle: ['projectIcon', 'projectName'],
          bottom: ['environment:compact', 'agents'],
          hidden: ['branch'],
          keep: ['middle', 'bottom']
        },
        defaultSidebarRowLayoutSetAt: '2026-03-01T10:00:00.000Z'
      }
    }
  };
  const connNew = {
    ready: true,
    config: {
      settings: {
        defaultSidebarRowLayout: {
          top: ['projectIcon', 'projectName', 'spacer', 'time'],
          middle: ['title', 'branch:compact'],
          bottom: ['agents', 'spacer', 'environment:wide'],
          hidden: []
        },
        defaultSidebarRowLayoutSetAt: '2026-04-01T10:00:00.000Z'
      }
    }
  };

  const IndexHarness = await loadIndexMethodHarness(
    ['  private currentSidebarRowLayout('],
    {
      client: connOld,
      optionalRecord: Wire.optionalRecord,
      newestAgentSidebarRowLayout: ThreadGroups.newestAgentSidebarRowLayout
    }
  );

  const idx = new IndexHarness();
  idx.optionalRegistry = () => ({
    clients: new Map([
      ['loc-old', connOld],
      ['loc-new', connNew]
    ])
  });

  // Newest timestamp (connNew) wins over connOld
  const resolved = idx.currentSidebarRowLayout();
  assert.ok(resolved);
  assert.deepEqual(resolved.middle, ['title', 'branch:compact']);
  assert.equal(resolved.branch, 'compact');
  assert.deepEqual(resolved.keep, []);

  // Even newer `{}` reset restores stock layout
  connOld.config.settings = {
    defaultSidebarRowLayout: {},
    defaultSidebarRowLayoutSetAt: '2026-05-01T10:00:00.000Z'
  };
  const reset = idx.currentSidebarRowLayout();
  assert.ok(reset);
  assert.deepEqual(reset.top, ThreadGroups.DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.top);
  assert.deepEqual(reset.middle, ThreadGroups.DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.middle);
});
