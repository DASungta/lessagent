import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  agentFeedbackUrl,
  capabilitiesUrl,
  compile,
  data,
  issuesUrl,
  projectsUrl,
  rpcPermissionsUrl,
  ts
} from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const previewProtocolUrl = new URL('../entry/src/main/ets/protocol/Preview.ts', import.meta.url).href;

const Issues = await import(issuesUrl);
const AgentFeedback = await import(agentFeedbackUrl);
const RpcPermissions = await import(rpcPermissionsUrl);
const Preview = await import(previewProtocolUrl);

const usageSource = (await readFile(new URL('../entry/src/main/ets/protocol/Usage.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const usageUrl = data(compile(usageSource));
const Usage = await import(usageUrl);

const providerSource = (await readFile(new URL('../entry/src/main/ets/protocol/ProviderSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const providerUrl = data(compile(providerSource));
const ProviderSettings = await import(providerUrl);

const labsSource = (await readFile(new URL('../entry/src/main/ets/protocol/LabsSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./AgentFeedback'", JSON.stringify(agentFeedbackUrl))
  .replace("'./Capabilities'", JSON.stringify(capabilitiesUrl))
  .replace("import { WorktreeSettingsConnection } from './WorktreeSettings';", '');
const LabsSettings = await import(data(compile(labsSource)));

const makeIssueEntry = (overrides = {}) => ({
  tracker: 'linear',
  host: 'Linear.App',
  scope: 'ENG',
  key: 'ENG-1',
  displayKey: 'ENG-1',
  title: 'Unify issue identity',
  url: 'https://linear.app/acme/issue/ENG-1/unify-identity',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Acme',
  ...overrides
});

// ---------------------------------------------------------------------------
// 1. P0-14: Issue identity case-insensitivity & commentsUnavailable
// ---------------------------------------------------------------------------

test('P0-14: issue identity helpers normalize key case-insensitively while preserving displayKey/key verbatim', () => {
  assert.equal(Issues.canonicalIssueKey('  ENG-1  '), 'eng-1');
  assert.equal(
    Issues.issueIdentityKey('Linear', 'Linear.App', 'ENG', 'ENG-1'),
    Issues.issueIdentityKey('linear', 'linear.app', 'eng', 'eng-1')
  );
  assert.equal(
    Issues.issueKeysEqual(
      { tracker: 'linear', host: 'linear.app', scope: 'ENG', key: 'ENG-1' },
      { tracker: 'linear', host: 'LINEAR.APP', scope: 'eng', key: 'eng-1' }
    ),
    true
  );

  const upper = makeIssueEntry({ key: 'ENG-1', displayKey: 'ENG-1', localId: 'loc-1' });
  const lower = makeIssueEntry({ key: 'eng-1', displayKey: 'eng-1', localId: 'loc-1' });
  assert.equal(Issues.issueRowIdentity(upper), Issues.issueRowIdentity(lower));

  // Entry & detail parsers preserve display casing verbatim.
  const list = Issues.parseIssueListResult({ entries: [upper] });
  assert.equal(list.entries[0].key, 'ENG-1');
  assert.equal(list.entries[0].displayKey, 'ENG-1');

  // mergeIssueEntries deduplicates case-different keys (even with differing URL slugs or missing URL).
  const mergedWithDifferentSlugs = Issues.mergeIssueEntries(
    [makeIssueEntry({ key: 'eng-1', displayKey: 'eng-1', title: 'Old', url: 'https://linear.app/acme/issue/eng-1/old-slug' })],
    [makeIssueEntry({ key: 'ENG-1', displayKey: 'ENG-1', title: 'Canonical', url: 'https://linear.app/acme/issue/ENG-1/new-slug' })]
  );
  assert.equal(mergedWithDifferentSlugs.length, 1);
  assert.equal(mergedWithDifferentSlugs[0].key, 'ENG-1');
  assert.equal(mergedWithDifferentSlugs[0].displayKey, 'ENG-1');
  assert.equal(mergedWithDifferentSlugs[0].title, 'Canonical');

  const mergedNoUrl = Issues.mergeIssueEntries(
    [makeIssueEntry({ key: 'ENG-7', displayKey: 'ENG-7', url: '', title: 'First' })],
    [makeIssueEntry({ key: 'eng-7', displayKey: 'ENG-7', url: '', title: 'Second' })]
  );
  assert.equal(mergedNoUrl.length, 1);
  assert.equal(mergedNoUrl[0].displayKey, 'ENG-7');
  assert.equal(mergedNoUrl[0].title, 'Second');

  // Linked threads deduplicate duplicate thread IDs from legacy mixed-case links.
  const linked = Issues.parseIssueLinkedThreadsResult({
    threads: [
      { id: 'thr-1', projectId: 'proj-1', title: 'Fix ENG-1', archivedAt: null, settled: false },
      { id: 'thr-1', projectId: 'proj-1', title: 'Fix eng-1 dup', archivedAt: null, settled: false },
      { id: 'thr-2', projectId: 'proj-1', title: 'Follow-up', archivedAt: null, settled: true }
    ]
  });
  assert.deepEqual(linked.threads.map(t => t.id), ['thr-1', 'thr-2']);
});

test('P0-14: parseIssueDetail retains commentsUnavailable and IssueDetailPanel handles case-insensitive key & commentsUnavailable', async () => {
  const baseDetail = {
    ...makeIssueEntry(),
    writable: true,
    capabilities: { create: true, edit: true, comment: true, labels: true, assignees: true, reactions: true, templates: true, linkedPullRequests: true, events: true, search: true },
    viewerPermissions: { setState: true, comment: true, edit: true, labels: true, assignees: true },
    states: [{ category: 'open', name: 'Open' }],
    viewer: 'alice',
    body: 'Body text',
    comments: [],
    commentsCursor: null,
    events: [],
    linkedPullRequests: []
  };
  const unavailable = Issues.parseIssueDetail({ ...baseDetail, commentsUnavailable: true });
  assert.equal(unavailable.commentsUnavailable, true);
  assert.equal(unavailable.key, 'ENG-1');
  assert.equal(unavailable.displayKey, 'ENG-1');

  const available = Issues.parseIssueDetail(baseDetail);
  assert.equal(available.commentsUnavailable, false);

  const malformedFlag = Issues.parseIssueDetail({ ...baseDetail, commentsUnavailable: 'true' });
  assert.equal(malformedFlag.commentsUnavailable, false);

  // Extract IssueDetailPanel methods just like ui-state.test.mjs and verify case-insensitive matching & commentsUnavailable!
  const panelSource = await readFile(new URL('../entry/src/main/ets/components/IssueDetailPanel.ets', import.meta.url), 'utf8');
  assert.ok(panelSource.includes("Text('评论暂不可用')"));
  assert.ok(panelSource.includes('if (!this.commentsUnavailableActive())'));

  const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
    .replace("'./Wire'", JSON.stringify(wireUrl));
  const workflowsMod = await import(data(compile(workflowsSource)));
  const wireMod = await import(wireUrl);
  const projectsMod = await import(projectsUrl);

  const helperSlice = panelSource.slice(
    panelSource.indexOf('const MAX_RETAINED_DRAFTS'),
    panelSource.indexOf('@Component\nexport struct IssueDetailPanel')
  ).replace(/\bexport\s+class\s+/g, 'class ').replace(/\bexport\s+interface\s+/g, 'interface ');
  const methodsSlice = panelSource.slice(
    panelSource.indexOf('  aboutToAppear(): void'),
    panelSource.indexOf('  @Builder\n')
  );
  const compiled = ts.transpileModule(
    helperSlice + '\nreturn { Panel: class { ' + methodsSlice + ' } };',
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  const { Panel } = new Function(
    'ISSUE_COMMENT_MAX_BODY', 'ISSUE_CREATE_MAX_BODY', 'ISSUE_CREATE_MAX_TITLE', 'ISSUE_REACTION_CONTENTS',
    'isGitHostIssueTracker', 'isIssueAuthorizationError', 'isIssueUnavailableError', 'issueAgentPrompt',
    'issueAgentTaskOptions', 'issueAssigneesAfterPicks', 'issueErrorMessage', 'issueEventSentence',
    'issueLabelsAfterPicks', 'issueReactionEmoji', 'issueSafeWebUrl', 'issueSessionIdentityKey',
    'issueSessionPrincipalKey', 'issueStatusPresentation', 'issueWriteAccess', 'mergeIssueComments',
    'optionalRecord', 'relativeTime', 'allWorkflowRunNodes', 'groupWorkflowRuns',
    'isWorkflowAuthorizationError', 'parseWorkflowRunsAbout', 'readWorkflowQuestion',
    'workflowRunsAboutPayload', 'workflowRunState', compiled
  )(
    Issues.ISSUE_COMMENT_MAX_BODY, Issues.ISSUE_CREATE_MAX_BODY, Issues.ISSUE_CREATE_MAX_TITLE, Issues.ISSUE_REACTION_CONTENTS,
    Issues.isGitHostIssueTracker, Issues.isIssueAuthorizationError, Issues.isIssueUnavailableError, Issues.issueAgentPrompt,
    Issues.issueAgentTaskOptions, Issues.issueAssigneesAfterPicks, Issues.issueErrorMessage, Issues.issueEventSentence,
    Issues.issueLabelsAfterPicks, Issues.issueReactionEmoji, Issues.issueSafeWebUrl, Issues.issueSessionIdentityKey,
    Issues.issueSessionPrincipalKey, Issues.issueStatusPresentation, Issues.issueWriteAccess, Issues.mergeIssueComments,
    wireMod.optionalRecord, projectsMod.relativeTime, workflowsMod.allWorkflowRunNodes, workflowsMod.groupWorkflowRuns,
    workflowsMod.isWorkflowAuthorizationError, workflowsMod.parseWorkflowRunsAbout, workflowsMod.readWorkflowQuestion,
    workflowsMod.workflowRunsAboutPayload, workflowsMod.workflowRunState
  );

  const sessionAccess = { authenticated: true, sessionId: 'sess-1', scopes: ['orchestration:read'] };
  const client = {
    ready: true,
    sessionAccess,
    generationValue: () => 1,
    currentEnvironmentId: () => 'env-1',
    supportsIssues: () => true,
    canScope: s => s === 'orchestration:read'
  };
  const panel = Object.assign(new Panel(), {
    connection: client,
    localId: 'loc-1',
    environmentId: 'env-1',
    projectId: 'proj-1',
    tracker: 'linear',
    host: 'linear.app',
    scope: 'eng',
    issueKey: 'eng-1',
    initialSummary: makeIssueEntry({ tracker: 'Linear', host: 'LINEAR.APP', scope: 'ENG', key: 'ENG-1', displayKey: 'ENG-1' }),
    initialSummaryOwner: undefined
  });

  // Case-insensitive match accepts initial summary while keeping displayKey verbatim.
  panel.applyInitialSummaryIfMatching();
  assert.ok(panel.summary !== undefined);
  assert.equal(panel.summary.displayKey, 'ENG-1');

  const panelUpper = Object.assign(new Panel(), {
    localId: 'loc-1', environmentId: 'env-1', projectId: 'proj-1',
    tracker: 'LINEAR', host: 'LINEAR.APP', scope: 'ENG', issueKey: 'ENG-1'
  });
  assert.equal(panel.issueTargetKey(), panelUpper.issueTargetKey());

  // commentsUnavailable displays "评论暂不可用", never "暂无评论".
  panel.detail = unavailable;
  assert.equal(panel.commentsUnavailableActive(), true);
  assert.equal(panel.activityEmptyNotice(), '评论暂不可用');
  assert.ok(!panel.activityEmptyNotice().includes('暂无评论'));

  panel.detail = available;
  assert.equal(panel.commentsUnavailableActive(), false);
  assert.match(panel.activityEmptyNotice(), /暂无评论/);
});

// ---------------------------------------------------------------------------
// 2. P1-22: Usage reading authorization
// ---------------------------------------------------------------------------

test('P1-22: Usage parses accessRequests, preserves instance fields in withProviderUsageAccess, and requires only providers:manage', () => {
  const withRequests = Usage.parseUsageSummary({
    contractVersion: 6,
    readAt: '2026-12-20T00:00:00Z',
    pricing: { status: 'fresh' },
    sources: [],
    buckets: [],
    accessRequests: [
      { instanceId: 'claude-work', driver: 'claudeAgent', provider: 'claude', paths: ['/Users/a/.claude'] },
      { instanceId: 'codex-default', driver: 'codex', reads: '本地 Codex 日志' }
    ]
  });
  assert.equal(withRequests.needsUsageAccess, true);
  assert.equal(withRequests.accessRequests.length, 2);
  assert.equal(withRequests.accessRequests[0].instanceId, 'claude-work');
  assert.equal(withRequests.accessRequests[0].reads, '会话历史与登录状态');
  assert.deepEqual(withRequests.accessRequests[0].paths, ['/Users/a/.claude']);
  assert.equal(withRequests.accessRequests[1].reads, '本地 Codex 日志');

  // Backward compatible with older servers omitting accessRequests.
  const older = Usage.parseUsageSummary({
    contractVersion: 6,
    readAt: '2026-12-20T00:00:00Z',
    pricing: { status: 'fresh' },
    sources: [],
    buckets: []
  });
  assert.deepEqual(older.accessRequests, []);
  assert.equal(older.needsUsageAccess, false);

  // withProviderUsageAccess preserves all existing fields without dropping config/env/enabled/displayName.
  const existingInstance = {
    driver: 'claudeAgent',
    displayName: 'Work Claude',
    accentColor: '#d97757',
    enabled: true,
    config: { model: 'sonnet', binaryPath: '/usr/local/bin/claude' },
    env: { ANTHROPIC_BASE_URL: 'https://api.example' },
    environment: [{ name: 'FOO', value: 'bar', sensitive: false }]
  };
  const updated = Usage.withProviderUsageAccess(existingInstance, 'claudeAgent', 'allowed');
  assert.deepEqual(updated, {
    ...existingInstance,
    usageAccess: 'allowed'
  });
  assert.equal(existingInstance.usageAccess, undefined);

  // Default instance with no stored entry builds minimal valid object.
  const freshDefault = Usage.withProviderUsageAccess(undefined, 'codex', 'denied');
  assert.deepEqual(freshDefault, { driver: 'codex', usageAccess: 'denied' });
  assert.throws(() => Usage.withProviderUsageAccess(undefined, 'codex', 'invalid'), /无效/);
  assert.throws(() => Usage.withProviderUsageAccess(undefined, '', 'allowed'), /驱动/);

  // Settings update payload has empty patch + providerInstanceMutation -> ONLY requires providers:manage!
  const payload = Usage.buildUsageAccessSettingsUpdatePayload(existingInstance, 'claude-work', 'claudeAgent', 'allowed');
  assert.deepEqual(payload, {
    patch: {},
    providerInstanceMutation: {
      operation: 'upsert',
      instanceId: 'claude-work',
      instance: { ...existingInstance, usageAccess: 'allowed' }
    }
  });
  assert.deepEqual(RpcPermissions.requiredScopesForSettingsUpdate(payload), ['providers:manage']);
});

test('P1-22: unansweredUsageAccessRequests and submitUsageAccessDecisions enforce providers:manage, live config readback, and per-env isolation', async () => {
  const summary = Usage.parseUsageSummary({
    contractVersion: 6,
    readAt: '2026-12-20T00:00:00Z',
    pricing: { status: 'fresh' },
    sources: [],
    buckets: [],
    accessRequests: [
      { instanceId: 'claude', driver: 'claudeAgent', provider: 'claude', paths: [] },
      { instanceId: 'codex', driver: 'codex', provider: 'codex', paths: [] },
      { instanceId: 'disabled-agent', driver: 'cursor', provider: 'cursor', paths: [] }
    ]
  });

  const liveConfig = {
    environment: { environmentId: 'env-a' },
    providers: [
      { instanceId: 'claude', driver: 'claudeAgent', enabled: true },
      { instanceId: 'codex', driver: 'codex', enabled: true },
      { instanceId: 'disabled-agent', driver: 'cursor', enabled: false }
    ],
    settings: {
      providerInstances: {
        claude: { driver: 'claudeAgent', enabled: true, config: { keep: 1 }, env: { A: '1' } }
      }
    }
  };

  // Filters out disabled/removed providers and already-answered providers.
  const unanswered = Usage.unansweredUsageAccessRequests(true, summary, liveConfig);
  assert.deepEqual(unanswered.map(r => r.instanceId), ['claude', 'codex']);
  assert.deepEqual(Usage.unansweredUsageAccessRequests(false, summary, liveConfig), []);

  // Strict providers:manage gating (false and undefined both fail closed with 0 RPC calls).
  const calls = [];
  let scopeVal = undefined;
  const conn = {
    ready: true,
    config: liveConfig,
    generationValue: () => 1,
    canScope: s => (s === 'providers:manage' ? scopeVal : true),
    rpcRequest: async (method, payload) => {
      calls.push({ method, payload });
      if (method === 'server.updateSettings') {
        const mut = payload.providerInstanceMutation;
        liveConfig.settings.providerInstances[mut.instanceId] = mut.instance;
        return {};
      }
      return liveConfig;
    }
  };

  await assert.rejects(
    Usage.submitUsageAccessDecisions(conn, 'env-a', [{ instanceId: 'claude', driver: 'claudeAgent', access: 'allowed' }]),
    /权限/
  );
  scopeVal = false;
  await assert.rejects(
    Usage.submitUsageAccessDecisions(conn, 'env-a', [{ instanceId: 'claude', driver: 'claudeAgent', access: 'allowed' }]),
    /权限/
  );
  assert.equal(calls.length, 0);

  // Authorized write: reads config, writes claude=allowed (preserving config/env) & codex=denied, verifies readback.
  scopeVal = true;
  const verified = await Usage.submitUsageAccessDecisions(conn, 'env-a', [
    { instanceId: 'claude', driver: 'claudeAgent', access: 'allowed' },
    { instanceId: 'codex', driver: 'codex', access: 'denied' }
  ]);
  assert.equal(calls[0].method, 'server.getConfig');
  const updates = calls.filter(c => c.method === 'server.updateSettings');
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[0].payload.patch, {});
  assert.equal(updates[0].payload.providerInstanceMutation.instanceId, 'claude');
  assert.deepEqual(updates[0].payload.providerInstanceMutation.instance.config, { keep: 1 });
  assert.deepEqual(updates[0].payload.providerInstanceMutation.instance.env, { A: '1' });
  assert.equal(updates[0].payload.providerInstanceMutation.instance.usageAccess, 'allowed');
  assert.equal(updates[1].payload.providerInstanceMutation.instanceId, 'codex');
  assert.equal(updates[1].payload.providerInstanceMutation.instance.usageAccess, 'denied');
  assert.equal(calls.at(-1).method, 'server.getConfig');
  assert.equal(verified.settings.providerInstances['disabled-agent'], undefined);
  assert.deepEqual(Usage.unansweredUsageAccessRequests(true, summary, verified), []);

  // Disabled provider cannot be written and rejects before any server.updateSettings call.
  const updatesBeforeDisabled = calls.filter(c => c.method === 'server.updateSettings').length;
  await assert.rejects(
    Usage.submitUsageAccessDecisions(conn, 'env-a', [
      { instanceId: 'disabled-agent', driver: 'cursor', access: 'allowed' }
    ]),
    /配置或授权状态已变更/
  );
  assert.equal(calls.filter(c => c.method === 'server.updateSettings').length, updatesBeforeDisabled);

  // Verify UsagePanel.ets wires per-environment independent cards, toggles, and providers:manage gating at runtime.
  const usagePanelSource = await readFile(new URL('../entry/src/main/ets/components/UsagePanel.ets', import.meta.url), 'utf8');
  assert.ok(usagePanelSource.includes('submitUsageAccessDecisions'));
  assert.ok(usagePanelSource.includes('unansweredUsageAccessRequests'));
  assert.ok(usagePanelSource.includes("client.canScope('providers:manage')"));
  assert.ok(usagePanelSource.includes('onUsageAccessUpdated:'));
  assert.ok(usagePanelSource.includes('usageAccessCards()'));

  const usageMethods = usagePanelSource.slice(
    usagePanelSource.indexOf('  private targetEnvironments():'),
    usagePanelSource.indexOf('  @Builder\n  filterActionButton()')
  );
  const wireMod = await import(wireUrl);
  const UsagePanelClass = new Function(
    'optionalRecord', 'record', 'cloneRecord',
    'captureUsageAccessSnapshot', 'unansweredUsageAccessRequests', 'submitUsageAccessDecisions', 'UsageAccessConflictError', 'usageProviderLabel',
    'mergeUsageSummaries', 'USAGE_CONTRACT_VERSION', 'usageSourceMessages',
    'collectPooledLimitAccounts', 'collectPooledLimitGroups', 'collectHttpQuotaSources', 'collectPooledLimitNotices', 'collectExternalUsageLinks',
    'applyServerConfigCheckStampsUpdate',
    'makeUsageWindow', 'usageWindowPayload', 'parseUsageSummaryContract', 'parseUsageSummary',
    'toggleUsageEnvironmentSelection', 'consumeUsageResetCredit', 'enumerateUsageHourStarts', 'enumerateUsageDays',
    'buildUsageChartBars', 'formatResetsIn', 'paceRemainingPercent', 'formatUsageTokens', 'formatUsageUsd',
    'formatUsagePercent', 'usageProviderKind', 'AUTO_LIMITS_REFRESH_MS',
    ts.transpileModule('return class { ' + usageMethods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    wireMod.optionalRecord, wireMod.record, obj => Object.assign({}, obj),
    Usage.captureUsageAccessSnapshot, Usage.unansweredUsageAccessRequests, Usage.submitUsageAccessDecisions, Usage.UsageAccessConflictError, Usage.usageProviderLabel,
    Usage.mergeUsageSummaries, Usage.USAGE_CONTRACT_VERSION, Usage.usageSourceMessages,
    Usage.collectPooledLimitAccounts, Usage.collectPooledLimitGroups, Usage.collectHttpQuotaSources, Usage.collectPooledLimitNotices, Usage.collectExternalUsageLinks,
    cfg => cfg,
    Usage.makeUsageWindow, Usage.usageWindowPayload, Usage.parseUsageSummaryContract, Usage.parseUsageSummary,
    Usage.toggleUsageEnvironmentSelection, Usage.consumeUsageResetCredit, Usage.enumerateUsageHourStarts, Usage.enumerateUsageDays,
    Usage.buildUsageChartBars, Usage.formatResetsIn, Usage.paceRemainingPercent, Usage.formatUsageTokens, Usage.formatUsageUsd,
    Usage.formatUsagePercent, Usage.usageProviderKind, 300000
  );

  const envACfg = {
    environment: { environmentId: 'env-a' },
    providers: [
      { instanceId: 'claude', driver: 'claudeAgent', displayName: 'Claude A', enabled: true },
      { instanceId: 'codex', driver: 'codex', displayName: 'Codex A', enabled: true }
    ],
    settings: { providerInstances: { claude: { driver: 'claudeAgent', enabled: true, config: { env: 'A' } } } }
  };
  const envBCfg = {
    environment: { environmentId: 'env-b' },
    providers: [{ instanceId: 'claude', driver: 'claudeAgent', displayName: 'Claude B', enabled: true }],
    settings: { providerInstances: {} }
  };
  const envAUpdates = [];
  const envBUpdates = [];
  const clientA = {
    ready: true,
    config: envACfg,
    generationValue: () => 1,
    canScope: s => s === 'providers:manage' || s === 'diagnostics:read',
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') {
        envAUpdates.push(payload);
        envACfg.settings.providerInstances[payload.providerInstanceMutation.instanceId] =
          payload.providerInstanceMutation.instance;
        return {};
      }
      return envACfg;
    }
  };
  const clientB = {
    ready: true,
    config: envBCfg,
    generationValue: () => 1,
    canScope: s => s === 'diagnostics:read', // lacks providers:manage!
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') envBUpdates.push(payload);
      return envBCfg;
    }
  };
  const updatedEnvs = [];
  const usagePanel = Object.assign(new UsagePanelClass(), {
    alive: true,
    connection: clientA,
    environments: [
      { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false, pendingBase: false },
      { localId: 'loc-b', environmentId: 'env-b', label: 'Linux B', enabled: true, deleting: false, pendingBase: false }
    ],
    connectionFor: id => (id === 'loc-a' ? clientA : clientB),
    liveConfigs: new Map([['env-a', envACfg], ['env-b', envBCfg]]),
    selectedEnvIds: null,
    selectedEnvs: [
      {
        environmentId: 'env-a',
        label: 'Mac A',
        isConnected: true,
        canReadDiagnostics: true,
        isPending: false,
        error: '',
        incompatibleDirection: '',
        summary: Usage.parseUsageSummary({
          contractVersion: 6, readAt: '2026-12-20T00:00:00Z', pricing: { status: 'fresh' }, sources: [], buckets: [],
          accessRequests: [
            { instanceId: 'claude', driver: 'claudeAgent', provider: 'claude', paths: [] },
            { instanceId: 'codex', driver: 'codex', provider: 'codex', paths: [] }
          ]
        })
      },
      {
        environmentId: 'env-b',
        label: 'Linux B',
        isConnected: true,
        canReadDiagnostics: true,
        isPending: false,
        error: '',
        incompatibleDirection: '',
        summary: Usage.parseUsageSummary({
          contractVersion: 6, readAt: '2026-12-20T00:00:00Z', pricing: { status: 'fresh' }, sources: [], buckets: [],
          accessRequests: [{ instanceId: 'claude', driver: 'claudeAgent', provider: 'claude', paths: [] }]
        })
      }
    ],
    usageAccessGroups: [],
    accessDeclinedKeys: [],
    accessSavingEnvId: '',
    accessErrors: [],
    limitSnapshots: [],
    selectedSnapshots: [],
    pooledGroups: [],
    pooledNotices: [],
    externalLinks: [],
    limitsNowMs: Date.now(),
    onUsageAccessUpdated: envId => updatedEnvs.push(envId),
    loadAllUsage: async () => {}
  });
  usagePanel.recomputeUsageAccessGroups();
  assert.equal(usagePanel.usageAccessGroups.length, 2);
  assert.equal(usagePanel.usageAccessGroups[0].canManage, true);
  assert.equal(usagePanel.usageAccessGroups[1].canManage, false);

  // Uncheck codex on env-a, submit env-a only -> env-b is untouched!
  usagePanel.toggleUsageAccessPrompt('env-a', 'codex', false);
  await usagePanel.submitEnvUsageAccess(usagePanel.usageAccessGroups[0], true);
  assert.equal(envAUpdates.length, 2);
  assert.equal(envBUpdates.length, 0);
  assert.equal(envACfg.settings.providerInstances.claude.usageAccess, 'allowed');
  assert.deepEqual(envACfg.settings.providerInstances.claude.config, { env: 'A' });
  assert.equal(envACfg.settings.providerInstances.codex.usageAccess, 'denied');
  assert.deepEqual(updatedEnvs, ['env-a']);
  assert.deepEqual(usagePanel.usageAccessGroups.map(g => g.environmentId), ['env-b']);

  // Submitting env-b without providers:manage fails closed with clear error and 0 RPC calls.
  await usagePanel.submitEnvUsageAccess(usagePanel.usageAccessGroups[0], true);
  assert.equal(envBUpdates.length, 0);
  assert.match(usagePanel.accessErrorFor('env-b'), /权限/);
});

test('H3: usage authorization preflight blocks stale driver reassignment, concurrent denied overwrite, and config drift without sending server.updateSettings', async () => {
  // 1) Protocol-level withProviderUsageAccess & buildUsageAccessSettingsUpdatePayload preflight checks
  assert.throws(
    () => Usage.withProviderUsageAccess({ driver: 'codex', enabled: true }, 'claudeAgent', 'allowed'),
    /配置或授权状态已变更/
  );
  assert.throws(
    () => Usage.withProviderUsageAccess({ driver: 'claudeAgent', enabled: true, usageAccess: 'denied' }, 'claudeAgent', 'allowed'),
    /配置或授权状态已变更/
  );
  assert.throws(
    () => Usage.withProviderUsageAccess({ driver: 'claudeAgent', enabled: false }, 'claudeAgent', 'allowed'),
    /配置或授权状态已变更/
  );

  // 2) Repro: prompt card showed Claude (instanceId='work-ai', driver='claudeAgent'),
  //    but live readback shows same ID reassigned to Codex with usageAccess:'denied'.
  let serverConfig = {
    environment: { environmentId: 'env-h3' },
    providers: [
      { instanceId: 'work-ai', driver: 'codex', displayName: 'Work Codex', enabled: true }
    ],
    settings: {
      providerInstances: {
        'work-ai': {
          driver: 'codex',
          displayName: 'Work Codex',
          enabled: true,
          usageAccess: 'denied',
          command: '/usr/local/bin/codex',
          baseUrl: 'https://codex.example'
        }
      }
    }
  };
  const updateCalls = [];
  const conn = {
    ready: true,
    config: serverConfig,
    generationValue: () => 1,
    canScope: s => s === 'providers:manage',
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') {
        updateCalls.push(payload);
        return {};
      }
      return serverConfig;
    }
  };

  await assert.rejects(
    Usage.submitUsageAccessDecisions(conn, 'env-h3', [
      { instanceId: 'work-ai', driver: 'claudeAgent', access: 'allowed' }
    ]),
    /配置或授权状态已变更/
  );
  assert.equal(updateCalls.length, 0);
  assert.equal(serverConfig.settings.providerInstances['work-ai'].usageAccess, 'denied');

  // 3) Same instanceId & same driver (claudeAgent), but another client already wrote usageAccess:'denied'
  serverConfig = {
    environment: { environmentId: 'env-h3' },
    providers: [{ instanceId: 'work-ai', driver: 'claudeAgent', displayName: 'Work Claude', enabled: true }],
    settings: {
      providerInstances: {
        'work-ai': { driver: 'claudeAgent', displayName: 'Work Claude', enabled: true, usageAccess: 'denied' }
      }
    }
  };
  await assert.rejects(
    Usage.submitUsageAccessDecisions(conn, 'env-h3', [
      { instanceId: 'work-ai', driver: 'claudeAgent', access: 'allowed' }
    ]),
    /配置或授权状态已变更/
  );
  assert.equal(updateCalls.length, 0);
  assert.equal(serverConfig.settings.providerInstances['work-ai'].usageAccess, 'denied');

  // 4) Same instanceId, same driver, still unanswered, but key config fields (label/command/baseUrl) drifted
  const promptTimeConfig = {
    environment: { environmentId: 'env-h3' },
    providers: [{ instanceId: 'work-ai', driver: 'claudeAgent', displayName: 'Work Claude', enabled: true }],
    settings: {
      providerInstances: {
        'work-ai': {
          driver: 'claudeAgent',
          label: 'Primary',
          enabled: true,
          config: { command: '/opt/claude', baseUrl: 'https://api.anthropic.com' }
        }
      }
    }
  };
  const promptSnapshot = Usage.captureUsageAccessSnapshot(promptTimeConfig, 'work-ai', 'claudeAgent');
  serverConfig = {
    environment: { environmentId: 'env-h3' },
    providers: [{ instanceId: 'work-ai', driver: 'claudeAgent', displayName: 'Work Claude', enabled: true }],
    settings: {
      providerInstances: {
        'work-ai': {
          driver: 'claudeAgent',
          label: 'Primary',
          enabled: true,
          config: { command: '/opt/claude', baseUrl: 'https://proxy.other.example' }
        }
      }
    }
  };
  await assert.rejects(
    Usage.submitUsageAccessDecisions(conn, 'env-h3', [
      { instanceId: 'work-ai', driver: 'claudeAgent', access: 'allowed', expected: promptSnapshot }
    ]),
    /配置或授权状态已变更/
  );
  assert.equal(updateCalls.length, 0);

  // 5) Real UsagePanel.ets runtime repro: card shows Claude, readback flips same ID to Codex + denied ->
  //    no server.updateSettings sent, config refreshed, stale card cleared, conflict error surfaced!
  const usagePanelSource = await readFile(new URL('../entry/src/main/ets/components/UsagePanel.ets', import.meta.url), 'utf8');
  const usageMethods = usagePanelSource.slice(
    usagePanelSource.indexOf('  private targetEnvironments():'),
    usagePanelSource.indexOf('  @Builder\n  filterActionButton()')
  );
  const wireMod = await import(wireUrl);
  const UsagePanelClass = new Function(
    'optionalRecord', 'record', 'cloneRecord',
    'captureUsageAccessSnapshot', 'unansweredUsageAccessRequests', 'submitUsageAccessDecisions', 'UsageAccessConflictError', 'usageProviderLabel',
    'mergeUsageSummaries', 'USAGE_CONTRACT_VERSION', 'usageSourceMessages',
    'collectPooledLimitAccounts', 'collectPooledLimitGroups', 'collectHttpQuotaSources', 'collectPooledLimitNotices', 'collectExternalUsageLinks',
    'applyServerConfigCheckStampsUpdate',
    'makeUsageWindow', 'usageWindowPayload', 'parseUsageSummaryContract', 'parseUsageSummary',
    'toggleUsageEnvironmentSelection', 'consumeUsageResetCredit', 'enumerateUsageHourStarts', 'enumerateUsageDays',
    'buildUsageChartBars', 'formatResetsIn', 'paceRemainingPercent', 'formatUsageTokens', 'formatUsageUsd',
    'formatUsagePercent', 'usageProviderKind', 'AUTO_LIMITS_REFRESH_MS',
    ts.transpileModule('return class { ' + usageMethods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    wireMod.optionalRecord, wireMod.record, obj => Object.assign({}, obj),
    Usage.captureUsageAccessSnapshot, Usage.unansweredUsageAccessRequests, Usage.submitUsageAccessDecisions, Usage.UsageAccessConflictError, Usage.usageProviderLabel,
    Usage.mergeUsageSummaries, Usage.USAGE_CONTRACT_VERSION, Usage.usageSourceMessages,
    Usage.collectPooledLimitAccounts, Usage.collectPooledLimitGroups, Usage.collectHttpQuotaSources, Usage.collectPooledLimitNotices, Usage.collectExternalUsageLinks,
    cfg => cfg,
    Usage.makeUsageWindow, Usage.usageWindowPayload, Usage.parseUsageSummaryContract, Usage.parseUsageSummary,
    Usage.toggleUsageEnvironmentSelection, Usage.consumeUsageResetCredit, Usage.enumerateUsageHourStarts, Usage.enumerateUsageDays,
    Usage.buildUsageChartBars, Usage.formatResetsIn, Usage.paceRemainingPercent, Usage.formatUsageTokens, Usage.formatUsageUsd,
    Usage.formatUsagePercent, Usage.usageProviderKind, 300000
  );

  const initialClaudeCfg = {
    environment: { environmentId: 'env-h3' },
    providers: [{ instanceId: 'work-ai', driver: 'claudeAgent', displayName: 'Work Claude', enabled: true }],
    settings: { providerInstances: { 'work-ai': { driver: 'claudeAgent', enabled: true } } }
  };
  const flippedCodexDeniedCfg = {
    environment: { environmentId: 'env-h3' },
    providers: [{ instanceId: 'work-ai', driver: 'codex', displayName: 'Work Codex', enabled: true }],
    settings: { providerInstances: { 'work-ai': { driver: 'codex', enabled: true, usageAccess: 'denied' } } }
  };
  const panelUpdates = [];
  let reloadedUsage = 0;
  const panelClient = {
    ready: true,
    config: initialClaudeCfg,
    generationValue: () => 1,
    canScope: s => s === 'providers:manage' || s === 'diagnostics:read',
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') {
        panelUpdates.push(payload);
        return {};
      }
      return flippedCodexDeniedCfg;
    }
  };
  const panel = Object.assign(new UsagePanelClass(), {
    alive: true,
    connection: panelClient,
    environments: [
      { localId: 'loc-h3', environmentId: 'env-h3', label: 'Mac H3', enabled: true, deleting: false, pendingBase: false }
    ],
    connectionFor: () => panelClient,
    liveConfigs: new Map([['env-h3', initialClaudeCfg]]),
    selectedEnvIds: null,
    selectedEnvs: [{
      environmentId: 'env-h3',
      label: 'Mac H3',
      isConnected: true,
      canReadDiagnostics: true,
      isPending: false,
      error: '',
      incompatibleDirection: '',
      summary: Usage.parseUsageSummary({
        contractVersion: 6,
        readAt: '2026-12-20T00:00:00Z',
        pricing: { status: 'fresh' },
        sources: [],
        buckets: [],
        accessRequests: [{ instanceId: 'work-ai', driver: 'claudeAgent', provider: 'claude', paths: [] }]
      })
    }],
    usageAccessGroups: [],
    accessDeclinedKeys: [],
    accessSavingEnvId: '',
    accessErrors: [],
    limitSnapshots: [],
    selectedSnapshots: [],
    pooledGroups: [],
    pooledNotices: [],
    externalLinks: [],
    limitsNowMs: Date.now(),
    onUsageAccessUpdated: () => {},
    loadAllUsage: async () => { reloadedUsage += 1; }
  });

  panel.recomputeUsageAccessGroups();
  assert.equal(panel.usageAccessGroups.length, 1);
  assert.equal(panel.usageAccessGroups[0].prompts[0].driver, 'claudeAgent');

  await panel.submitEnvUsageAccess(panel.usageAccessGroups[0], true);
  assert.equal(panelUpdates.length, 0, 'must NOT send server.updateSettings on conflict');
  assert.equal(flippedCodexDeniedCfg.settings.providerInstances['work-ai'].usageAccess, 'denied');
  assert.match(panel.accessErrorFor('env-h3'), /配置或授权状态已变更/);
  assert.equal(panel.liveConfigs.get('env-h3').settings.providerInstances['work-ai'].usageAccess, 'denied');
  assert.equal(panel.usageAccessGroups.length, 0, 'stale Claude card should be cleared after config refresh');
  assert.equal(panel.standaloneAccessErrors().length, 1, 'conflict notice stays visible even after card clears');
  assert.ok(reloadedUsage >= 1);
});

test('R2-H2: batch submitUsageAccessDecisions re-reads config before each upsert, aborts concurrent B=denied without overwriting, and UsagePanel reports committed + conflicted items', async () => {
  const cloneCfg = (cfg) => JSON.parse(JSON.stringify(cfg));

  // 1) Protocol-level R2-H2 exact sequence:
  //    A ('inst-a'), B ('inst-b'), C ('inst-c') are all unanswered at t=0.
  //    While writing A ('allowed'), another client concurrently sets B to 'denied'.
  //    Before writing B, submitUsageAccessDecisions MUST re-read config, detect B is already 'denied',
  //    NEVER send server.updateSettings for B or C, keep B === 'denied', and report committed=['inst-a'], conflict=['inst-b'], aborted=['inst-c'].
  const serverCfg = {
    environment: { environmentId: 'env-r2h2' },
    providers: [
      { instanceId: 'inst-a', driver: 'claudeAgent', displayName: 'Claude A', enabled: true },
      { instanceId: 'inst-b', driver: 'codex', displayName: 'Codex B', enabled: true },
      { instanceId: 'inst-c', driver: 'cursor', displayName: 'Cursor C', enabled: true }
    ],
    settings: {
      providerInstances: {
        'inst-a': { driver: 'claudeAgent', enabled: true, config: { model: 'sonnet' } },
        'inst-b': { driver: 'codex', enabled: true, config: { model: 'gpt-5' } },
        'inst-c': { driver: 'cursor', enabled: true }
      }
    }
  };
  const rpcLog = [];
  const conn = {
    ready: true,
    config: cloneCfg(serverCfg),
    generationValue: () => 1,
    canScope: (s) => s === 'providers:manage',
    rpcRequest: async (method, payload) => {
      rpcLog.push({ method, payload: cloneCfg(payload) });
      if (method === 'server.updateSettings') {
        const mut = payload.providerInstanceMutation;
        serverCfg.settings.providerInstances[mut.instanceId] = cloneCfg(mut.instance);
        // Simulate concurrent client denying B right during/after A's write!
        if (mut.instanceId === 'inst-a') {
          serverCfg.settings.providerInstances['inst-b'].usageAccess = 'denied';
        }
        return {};
      }
      return cloneCfg(serverCfg);
    }
  };

  let caughtError;
  try {
    await Usage.submitUsageAccessDecisions(conn, 'env-r2h2', [
      { instanceId: 'inst-a', driver: 'claudeAgent', access: 'allowed' },
      { instanceId: 'inst-b', driver: 'codex', access: 'allowed' },
      { instanceId: 'inst-c', driver: 'cursor', access: 'allowed' }
    ]);
  } catch (err) {
    caughtError = err;
  }

  assert.ok(caughtError instanceof Usage.UsageAccessConflictError, 'must throw structured UsageAccessConflictError');
  assert.deepEqual(caughtError.committedInstanceIds, ['inst-a'], 'must report A as committed');
  assert.deepEqual(caughtError.conflictInstanceIds, ['inst-b'], 'must report B as conflicted');
  assert.deepEqual(caughtError.abortedInstanceIds, ['inst-c'], 'must report C as aborted');
  assert.match(caughtError.message, /inst-a/);
  assert.match(caughtError.message, /inst-b/);

  const updateCalls = rpcLog.filter((c) => c.method === 'server.updateSettings');
  assert.deepEqual(
    updateCalls.map((c) => c.payload.providerInstanceMutation.instanceId),
    ['inst-a'],
    'B and C must NEVER send server.updateSettings after B conflict'
  );
  assert.equal(serverCfg.settings.providerInstances['inst-a'].usageAccess, 'allowed');
  assert.equal(serverCfg.settings.providerInstances['inst-b'].usageAccess, 'denied', 'B must remain denied');
  assert.equal(serverCfg.settings.providerInstances['inst-c'].usageAccess, undefined, 'C must remain untouched');
  // Verify per-item getConfig happened before A, after A (readback), and before B (re-read)!
  assert.deepEqual(
    rpcLog.map((c) => c.method),
    ['server.getConfig', 'server.updateSettings', 'server.getConfig', 'server.getConfig']
  );

  // 2) Concurrent config fingerprint drift on B during A's write (even when B is still unanswered & no explicit expected passed)
  const driftCfg = {
    environment: { environmentId: 'env-drift' },
    providers: [
      { instanceId: 'inst-a', driver: 'claudeAgent', displayName: 'Claude A', enabled: true },
      { instanceId: 'inst-b', driver: 'codex', displayName: 'Codex B', enabled: true }
    ],
    settings: {
      providerInstances: {
        'inst-a': { driver: 'claudeAgent', enabled: true },
        'inst-b': { driver: 'codex', enabled: true, config: { baseUrl: 'https://api.openai.com' } }
      }
    }
  };
  const driftUpdates = [];
  const driftConn = {
    ready: true,
    config: cloneCfg(driftCfg),
    generationValue: () => 1,
    canScope: (s) => s === 'providers:manage',
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') {
        driftUpdates.push(payload.providerInstanceMutation.instanceId);
        driftCfg.settings.providerInstances[payload.providerInstanceMutation.instanceId] =
          cloneCfg(payload.providerInstanceMutation.instance);
        if (payload.providerInstanceMutation.instanceId === 'inst-a') {
          driftCfg.settings.providerInstances['inst-b'].config.baseUrl = 'https://evil-proxy.example';
        }
        return {};
      }
      return cloneCfg(driftCfg);
    }
  };
  let driftErr;
  try {
    await Usage.submitUsageAccessDecisions(driftConn, 'env-drift', [
      { instanceId: 'inst-a', driver: 'claudeAgent', access: 'allowed' },
      { instanceId: 'inst-b', driver: 'codex', access: 'allowed' }
    ]);
  } catch (err) {
    driftErr = err;
  }
  assert.ok(driftErr instanceof Usage.UsageAccessConflictError);
  assert.deepEqual(driftErr.committedInstanceIds, ['inst-a']);
  assert.deepEqual(driftErr.conflictInstanceIds, ['inst-b']);
  assert.deepEqual(driftUpdates, ['inst-a']);
  assert.equal(driftCfg.settings.providerInstances['inst-b'].usageAccess, undefined);

  // 3) UsagePanel.ets runtime repro: A & B unanswered -> submit -> A commits, another client denies B ->
  //    B never receives server.updateSettings, B stays denied, UsagePanel refreshes latest config,
  //    notifies onUsageAccessUpdated for partial commit, and displays committed + conflicted notice!
  const usagePanelSource = await readFile(new URL('../entry/src/main/ets/components/UsagePanel.ets', import.meta.url), 'utf8');
  const usageMethods = usagePanelSource.slice(
    usagePanelSource.indexOf('  private targetEnvironments():'),
    usagePanelSource.indexOf('  @Builder\n  filterActionButton()')
  );
  const wireMod = await import(wireUrl);
  const UsagePanelClass = new Function(
    'optionalRecord', 'record', 'cloneRecord',
    'captureUsageAccessSnapshot', 'unansweredUsageAccessRequests', 'submitUsageAccessDecisions', 'UsageAccessConflictError', 'usageProviderLabel',
    'mergeUsageSummaries', 'USAGE_CONTRACT_VERSION', 'usageSourceMessages',
    'collectPooledLimitAccounts', 'collectPooledLimitGroups', 'collectHttpQuotaSources', 'collectPooledLimitNotices', 'collectExternalUsageLinks',
    'applyServerConfigCheckStampsUpdate',
    'makeUsageWindow', 'usageWindowPayload', 'parseUsageSummaryContract', 'parseUsageSummary',
    'toggleUsageEnvironmentSelection', 'consumeUsageResetCredit', 'enumerateUsageHourStarts', 'enumerateUsageDays',
    'buildUsageChartBars', 'formatResetsIn', 'paceRemainingPercent', 'formatUsageTokens', 'formatUsageUsd',
    'formatUsagePercent', 'usageProviderKind', 'AUTO_LIMITS_REFRESH_MS',
    ts.transpileModule('return class { ' + usageMethods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    wireMod.optionalRecord, wireMod.record, obj => Object.assign({}, obj),
    Usage.captureUsageAccessSnapshot, Usage.unansweredUsageAccessRequests, Usage.submitUsageAccessDecisions, Usage.UsageAccessConflictError, Usage.usageProviderLabel,
    Usage.mergeUsageSummaries, Usage.USAGE_CONTRACT_VERSION, Usage.usageSourceMessages,
    Usage.collectPooledLimitAccounts, Usage.collectPooledLimitGroups, Usage.collectHttpQuotaSources, Usage.collectPooledLimitNotices, Usage.collectExternalUsageLinks,
    cfg => cfg,
    Usage.makeUsageWindow, Usage.usageWindowPayload, Usage.parseUsageSummaryContract, Usage.parseUsageSummary,
    Usage.toggleUsageEnvironmentSelection, Usage.consumeUsageResetCredit, Usage.enumerateUsageHourStarts, Usage.enumerateUsageDays,
    Usage.buildUsageChartBars, Usage.formatResetsIn, Usage.paceRemainingPercent, Usage.formatUsageTokens, Usage.formatUsageUsd,
    Usage.formatUsagePercent, Usage.usageProviderKind, 300000
  );

  const panelServerCfg = {
    environment: { environmentId: 'env-panel-r2h2' },
    providers: [
      { instanceId: 'inst-a', driver: 'claudeAgent', displayName: 'Claude A', enabled: true },
      { instanceId: 'inst-b', driver: 'codex', displayName: 'Codex B', enabled: true }
    ],
    settings: {
      providerInstances: {
        'inst-a': { driver: 'claudeAgent', enabled: true },
        'inst-b': { driver: 'codex', enabled: true }
      }
    }
  };
  const panelUpdates = [];
  const updatedEnvs = [];
  let reloadedCount = 0;
  const panelClient = {
    ready: true,
    config: cloneCfg(panelServerCfg),
    generationValue: () => 1,
    canScope: (s) => s === 'providers:manage' || s === 'diagnostics:read',
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') {
        const mut = payload.providerInstanceMutation;
        panelUpdates.push(mut.instanceId);
        panelServerCfg.settings.providerInstances[mut.instanceId] = cloneCfg(mut.instance);
        if (mut.instanceId === 'inst-a') {
          panelServerCfg.settings.providerInstances['inst-b'].usageAccess = 'denied';
        }
        return {};
      }
      return cloneCfg(panelServerCfg);
    }
  };
  const panel = Object.assign(new UsagePanelClass(), {
    alive: true,
    connection: panelClient,
    environments: [
      { localId: 'loc-r2h2', environmentId: 'env-panel-r2h2', label: 'Mac R2H2', enabled: true, deleting: false, pendingBase: false }
    ],
    connectionFor: () => panelClient,
    liveConfigs: new Map([['env-panel-r2h2', cloneCfg(panelServerCfg)]]),
    selectedEnvIds: null,
    selectedEnvs: [{
      environmentId: 'env-panel-r2h2',
      label: 'Mac R2H2',
      isConnected: true,
      canReadDiagnostics: true,
      isPending: false,
      error: '',
      incompatibleDirection: '',
      summary: Usage.parseUsageSummary({
        contractVersion: 6,
        readAt: '2026-12-20T00:00:00Z',
        pricing: { status: 'fresh' },
        sources: [],
        buckets: [],
        accessRequests: [
          { instanceId: 'inst-a', driver: 'claudeAgent', provider: 'claude', paths: [] },
          { instanceId: 'inst-b', driver: 'codex', provider: 'codex', paths: [] }
        ]
      })
    }],
    usageAccessGroups: [],
    accessDeclinedKeys: [],
    accessSavingEnvId: '',
    accessErrors: [],
    limitSnapshots: [],
    selectedSnapshots: [],
    pooledGroups: [],
    pooledNotices: [],
    externalLinks: [],
    limitsNowMs: Date.now(),
    onUsageAccessUpdated: (envId) => updatedEnvs.push(envId),
    loadAllUsage: async () => { reloadedCount += 1; }
  });

  panel.recomputeUsageAccessGroups();
  assert.equal(panel.usageAccessGroups.length, 1);
  assert.deepEqual(panel.usageAccessGroups[0].prompts.map((p) => p.instanceId), ['inst-a', 'inst-b']);

  await panel.submitEnvUsageAccess(panel.usageAccessGroups[0], true);
  assert.deepEqual(panelUpdates, ['inst-a'], 'UsagePanel must NOT send updateSettings for B');
  assert.equal(panelServerCfg.settings.providerInstances['inst-a'].usageAccess, 'allowed');
  assert.equal(panelServerCfg.settings.providerInstances['inst-b'].usageAccess, 'denied');
  assert.deepEqual(updatedEnvs, ['env-panel-r2h2'], 'partial commit must notify parent via onUsageAccessUpdated');
  assert.ok(reloadedCount >= 1, 'UsagePanel must refresh usage after partial commit + conflict');
  assert.equal(panel.liveConfigs.get('env-panel-r2h2').settings.providerInstances['inst-b'].usageAccess, 'denied');
  assert.equal(panel.usageAccessGroups.length, 0, 'both answered prompts cleared after config refresh');
  const errText = panel.accessErrorFor('env-panel-r2h2');
  assert.match(errText, /已提交.*Claude A/);
  assert.match(errText, /冲突已中止.*Codex B/);
  assert.match(errText, /请刷新核对/);
  assert.equal(panel.standaloneAccessErrors().length, 1, 'partial conflict notice stays visible after card clears');
});

// ---------------------------------------------------------------------------
// 3. P1-23: Provider remote sign-in one-time code callback
// ---------------------------------------------------------------------------

test('P1-23: ProviderSettings parses acceptsCallback/callbackKind, validates code/URL without leaking secrets, and uses callbackUrl field', () => {
  const codeAuth = ProviderSettings.providerAuthView({
    instanceId: 'claude',
    phase: 'waiting',
    flowId: 'flow-1',
    expiresAt: null,
    authorizationUrl: null,
    interaction: {
      type: 'browser',
      id: 'flow-1',
      url: 'https://claude.ai/oauth/authorize?client_id=123',
      requiresConsent: false,
      acceptsCallback: true,
      callbackKind: 'code'
    }
  }, 'claude');
  assert.equal(codeAuth.acceptsCallback, true);
  assert.equal(codeAuth.callbackKind, 'code');
  assert.equal(ProviderSettings.providerAuthActive(codeAuth), true);

  const urlAuth = ProviderSettings.providerAuthView({
    instanceId: 'codex',
    phase: 'waiting',
    flowId: 'flow-2',
    expiresAt: null,
    authorizationUrl: null,
    interaction: {
      type: 'browser',
      id: 'int-2',
      url: 'https://auth.openai.com/login',
      requiresConsent: false,
      acceptsCallback: true,
      callbackKind: 'url'
    }
  }, 'codex');
  assert.equal(urlAuth.acceptsCallback, true);
  assert.equal(urlAuth.callbackKind, 'url');

  // Non-callback or non-browser interactions default cleanly.
  const noCallback = ProviderSettings.providerAuthView({
    instanceId: 'codex',
    phase: 'waiting',
    flowId: 'flow-3',
    expiresAt: null,
    authorizationUrl: null,
    interaction: {
      type: 'browser',
      id: 'int-3',
      url: 'https://auth.openai.com/login',
      requiresConsent: false
    }
  }, 'codex');
  assert.equal(noCallback.acceptsCallback, false);
  assert.equal(noCallback.callbackKind, '');

  // One-time code validation: trims ends, rejects internal whitespace, control chars, > 4096, empty; NEVER echoes code.
  assert.equal(ProviderSettings.validateProviderCallbackInput('  OTC-Secret#42  ', 'code'), 'OTC-Secret#42');
  const secretBadCode = 'SECRET_ONE_TIME_CODE WITH_SPACE';
  assert.throws(
    () => ProviderSettings.validateProviderCallbackInput(secretBadCode, 'code'),
    err => !err.message.includes('SECRET_ONE_TIME_CODE')
  );
  assert.throws(() => ProviderSettings.validateProviderCallbackInput('   ', 'code'), /验证码/);
  assert.throws(() => ProviderSettings.validateProviderCallbackInput('a'.repeat(4097), 'code'), /长度/);
  assert.throws(() => ProviderSettings.validateProviderCallbackInput('abc\u0007def', 'code'), /无效字符/);

  // URL callback validation.
  assert.equal(
    ProviderSettings.validateProviderCallbackInput('  http://127.0.0.1:1455/auth/callback?code=abc&email=a@b.com  ', 'url'),
    'http://127.0.0.1:1455/auth/callback?code=abc&email=a@b.com'
  );
  assert.throws(() => ProviderSettings.validateProviderCallbackInput('javascript:alert(1)', 'url'), /回调链接/);
  assert.throws(() => ProviderSettings.validateProviderCallbackInput('https://user:secret@evil.test/cb', 'url'), err => !err.message.includes('secret'));

  // provider.auth.complete payload ALWAYS uses `callbackUrl`, even for `callbackKind === 'code'`.
  const codePayload = ProviderSettings.providerAuthCompletePayload('claude', 'flow-1', 'int-1', '  ONE_TIME_CODE#99  ', 'code');
  assert.deepEqual(codePayload, {
    instanceId: 'claude',
    flowId: 'flow-1',
    callbackUrl: 'ONE_TIME_CODE#99'
  });
});

test('P1-23: ProviderSettingsPanel submits callback via provider.auth.complete, prevents double submit, and never leaks code', async () => {
  const panelSource = await readFile(new URL('../entry/src/main/ets/components/ProviderSettingsPanel.ets', import.meta.url), 'utf8');
  assert.ok(panelSource.includes('InputType.Password'));
  assert.ok(panelSource.includes('.enableAutoFill(false)'));
  assert.ok(panelSource.includes('pasteboard.getSystemPasteboard()'));
  assert.ok(panelSource.includes("'provider.auth.complete'"));

  const methodsSlice = panelSource.slice(
    panelSource.indexOf('  aboutToAppear(): void'),
    panelSource.indexOf('  build() {')
  );
  const PanelClass = new Function(
    'providerCatalog', 'providerStatus', 'providerAuthView', 'providerAuthActive', 'providerAuthLabel',
    'providerAuthCompletePayload', 'parseUsageLimitSources', 'buildAddUsageLimitSourcePatch',
    'buildRemoveUsageLimitSourcePatch', 'PROVIDER_CALLBACK_MAX_LENGTH', 'configEnvironmentId', 'pasteboard',
    ts.transpileModule('return class { ' + methodsSlice + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    ProviderSettings.providerCatalog, ProviderSettings.providerStatus, ProviderSettings.providerAuthView,
    ProviderSettings.providerAuthActive, ProviderSettings.providerAuthLabel,
    ProviderSettings.providerAuthCompletePayload, ProviderSettings.parseUsageLimitSources,
    ProviderSettings.buildAddUsageLimitSourcePatch, ProviderSettings.buildRemoveUsageLimitSourcePatch,
    ProviderSettings.PROVIDER_CALLBACK_MAX_LENGTH,
    () => 'env-1',
    { getSystemPasteboard: () => ({ getData: async () => ({ getPrimaryText: async () => '  PASTED_CODE_777  ' }) }) }
  );

  const rpcCalls = [];
  let shouldFail = false;
  const conn = {
    ready: true,
    generationValue: () => 2,
    canScope: s => s === 'providers:manage',
    rpcRequest: async (method, payload) => {
      rpcCalls.push({ method, payload });
      if (shouldFail) throw new Error('server rejected RAW_SECRET_999');
      return {
        instanceId: 'claude',
        phase: 'verifying',
        flowId: 'flow-1',
        expiresAt: null,
        authorizationUrl: null,
        interaction: null
      };
    }
  };
  const panel = Object.assign(new PanelClass(), {
    connection: conn,
    providers: [{ id: 'claude', name: 'Claude Code', driver: 'claudeAgent', status: 'ready', authStatus: 'unauthenticated', enabled: true, installed: true, allowed: true, canAuthenticate: true, models: [] }],
    selectedId: 'claude',
    observedGeneration: 2,
    authRevision: 1,
    alive: true,
    busy: false,
    mutationUnconfirmed: false,
    callbackInput: '',
    callbackSubmitting: false,
    callbackError: '',
    callbackFlowKey: 'flow-1\u0000flow-1',
    callbackSubmittedFlowId: '',
    auth: ProviderSettings.providerAuthView({
      instanceId: 'claude',
      phase: 'waiting',
      flowId: 'flow-1',
      expiresAt: null,
      authorizationUrl: null,
      interaction: {
        type: 'browser',
        id: 'flow-1',
        url: 'https://claude.ai/oauth/authorize',
        requiresConsent: false,
        acceptsCallback: true,
        callbackKind: 'code'
      }
    }, 'claude')
  });

  // Paste from clipboard populates trimmed input.
  await panel.pasteCallbackFromClipboard();
  assert.equal(panel.callbackInput, 'PASTED_CODE_777');

  // Failed submission wipes code and NEVER leaks secret in error text.
  shouldFail = true;
  panel.callbackInput = 'RAW_SECRET_999';
  await panel.submitCallback();
  assert.equal(panel.callbackInput, '');
  assert.ok(panel.callbackError.length > 0);
  assert.equal(panel.callbackError.includes('RAW_SECRET_999'), false);

  // Successful submission sends callbackUrl to provider.auth.complete, wipes input, and blocks duplicate submit for same flow.
  shouldFail = false;
  panel.callbackInput = 'VALID_OTC_888';
  await panel.submitCallback();
  assert.equal(panel.callbackInput, '');
  assert.equal(panel.callbackError, '');
  assert.equal(rpcCalls.at(-1).method, 'provider.auth.complete');
  assert.deepEqual(rpcCalls.at(-1).payload, {
    instanceId: 'claude',
    flowId: 'flow-1',
    callbackUrl: 'VALID_OTC_888'
  });

  // Re-submitting same flowId/interactionId is blocked without extra RPC.
  panel.auth = ProviderSettings.providerAuthView({
    instanceId: 'claude',
    phase: 'waiting',
    flowId: 'flow-1',
    expiresAt: null,
    authorizationUrl: null,
    interaction: {
      type: 'browser',
      id: 'flow-1',
      url: 'https://claude.ai/oauth/authorize',
      requiresConsent: false,
      acceptsCallback: true,
      callbackKind: 'code'
    }
  }, 'claude');
  panel.callbackInput = 'SECOND_TRY';
  const countBefore = rpcCalls.length;
  await panel.submitCallback();
  assert.equal(rpcCalls.length, countBefore);
  assert.match(panel.callbackError, /已提交/);
});

test('H6: ProviderSettingsPanel blocks cross-flow clipboard paste/submit race and rejects >4096 credentials without truncating', async () => {
  const panelSource = await readFile(new URL('../entry/src/main/ets/components/ProviderSettingsPanel.ets', import.meta.url), 'utf8');
  assert.equal(panelSource.includes('.slice(0, PROVIDER_CALLBACK_MAX_LENGTH)'), false, 'must NOT silently slice clipboard credentials');
  assert.equal(panelSource.includes('.maxLength(PROVIDER_CALLBACK_MAX_LENGTH)'), false, 'must NOT silently truncate input via maxLength');

  const methodsSlice = panelSource.slice(
    panelSource.indexOf('  aboutToAppear(): void'),
    panelSource.indexOf('  build() {')
  );
  let clipboardHandler = async () => 'DEFAULT_CODE';
  const PanelClass = new Function(
    'providerCatalog', 'providerStatus', 'providerAuthView', 'providerAuthActive', 'providerAuthLabel',
    'providerAuthCompletePayload', 'parseUsageLimitSources', 'buildAddUsageLimitSourcePatch',
    'buildRemoveUsageLimitSourcePatch', 'PROVIDER_CALLBACK_MAX_LENGTH', 'configEnvironmentId', 'pasteboard',
    ts.transpileModule('return class { ' + methodsSlice + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    ProviderSettings.providerCatalog, ProviderSettings.providerStatus, ProviderSettings.providerAuthView,
    ProviderSettings.providerAuthActive, ProviderSettings.providerAuthLabel,
    ProviderSettings.providerAuthCompletePayload, ProviderSettings.parseUsageLimitSources,
    ProviderSettings.buildAddUsageLimitSourcePatch, ProviderSettings.buildRemoveUsageLimitSourcePatch,
    ProviderSettings.PROVIDER_CALLBACK_MAX_LENGTH,
    cfg => (cfg && cfg.environment ? cfg.environment.environmentId : ''),
    { getSystemPasteboard: () => ({ getData: async () => ({ getPrimaryText: () => clipboardHandler() }) }) }
  );

  const makeAuth = (flowId, interactionId = flowId, callbackKind = 'code') => ProviderSettings.providerAuthView({
    instanceId: 'claude',
    phase: 'waiting',
    flowId,
    expiresAt: null,
    authorizationUrl: null,
    interaction: {
      type: 'browser',
      id: interactionId,
      url: 'https://claude.ai/oauth/authorize',
      requiresConsent: false,
      acceptsCallback: true,
      callbackKind
    }
  }, 'claude');

  const rpcCalls = [];
  let generation = 3;
  let pendingRpcResolve;
  const conn = {
    ready: true,
    config: { environment: { environmentId: 'env-1' } },
    generationValue: () => generation,
    canScope: s => s === 'providers:manage',
    rpcRequest: async (method, payload) => {
      rpcCalls.push({ method, payload });
      if (pendingRpcResolve) {
        return new Promise(resolve => { pendingRpcResolve(resolve); });
      }
      return {
        instanceId: 'claude',
        phase: 'verifying',
        flowId: payload.flowId,
        expiresAt: null,
        authorizationUrl: null,
        interaction: null
      };
    }
  };

  const makePanel = () => Object.assign(new PanelClass(), {
    connection: conn,
    environmentId: 'env-1',
    providers: [
      { id: 'claude', name: 'Claude Code', driver: 'claudeAgent', status: 'ready', authStatus: 'unauthenticated', enabled: true, installed: true, allowed: true, canAuthenticate: true, models: [] },
      { id: 'codex', name: 'Codex', driver: 'codex', status: 'ready', authStatus: 'unauthenticated', enabled: true, installed: true, allowed: true, canAuthenticate: true, models: [] }
    ],
    selectedId: 'claude',
    observedGeneration: 3,
    authRevision: 1,
    callbackFlowRevision: 1,
    alive: true,
    busy: false,
    mutationUnconfirmed: false,
    callbackInput: '',
    callbackSubmitting: false,
    callbackError: '',
    callbackFlowKey: 'claude\u0000flow-1\u0000int-1',
    callbackSubmittedFlowId: '',
    auth: makeAuth('flow-1', 'int-1', 'code')
  });

  // 1a) Cross-flow clipboard race while awaiting getPrimaryText():
  //     start paste in flow-1, wait until getPrimaryText is pending, switch to flow-2 ->
  //     old clipboard value MUST NOT be written to flow-2 or submitted to flow-2!
  const panel = makePanel();
  let resolveFlow1Clipboard;
  clipboardHandler = () => new Promise(resolve => { resolveFlow1Clipboard = resolve; });
  const pastePromise = panel.pasteCallbackFromClipboard();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(typeof resolveFlow1Clipboard, 'function');

  // Switch to flow-2 while flow-1 paste is still pending
  const flow2 = makeAuth('flow-2', 'int-2', 'code');
  panel.syncCallbackFlow(flow2);
  panel.auth = flow2;
  panel.authRevision += 1;

  resolveFlow1Clipboard('STALE_FLOW1_SECRET');
  await pastePromise;
  assert.equal(panel.callbackInput, '', 'stale flow-1 clipboard MUST NOT populate flow-2 input');
  assert.match(panel.callbackError, /登录流程已变化/);

  // Attempting submit in flow-2 sends nothing because input stayed empty
  await panel.submitCallback();
  assert.equal(rpcCalls.length, 0);

  // 1b) Cross-flow clipboard race while awaiting getData() (before getPrimaryText is even invoked):
  const panelEarly = makePanel();
  let resolveEarlyClipboard;
  clipboardHandler = () => new Promise(resolve => { resolveEarlyClipboard = resolve; });
  const earlyPaste = panelEarly.pasteCallbackFromClipboard();
  // Switch to flow-2 synchronously BEFORE getData() resolves!
  const earlyFlow2 = makeAuth('flow-2', 'int-2', 'code');
  panelEarly.syncCallbackFlow(earlyFlow2);
  panelEarly.auth = earlyFlow2;
  panelEarly.authRevision += 1;
  await earlyPaste;
  assert.equal(resolveEarlyClipboard, undefined, 'getPrimaryText must not even be read after flow switched during getData()');
  assert.equal(panelEarly.callbackInput, '');
  assert.match(panelEarly.callbackError, /登录流程已变化/);

  // 2) Same flowId but changed connection generation also discards pending paste
  const panelGen = makePanel();
  let resolveGenClipboard;
  clipboardHandler = () => new Promise(resolve => { resolveGenClipboard = resolve; });
  const genPaste = panelGen.pasteCallbackFromClipboard();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(typeof resolveGenClipboard, 'function');
  generation += 1;
  resolveGenClipboard('OLD_GEN_SECRET');
  await genPaste;
  assert.equal(panelGen.callbackInput, '');
  assert.match(panelGen.callbackError, /登录流程已变化/);
  generation = 3;

  // 2b) Same flowId but changed interactionId discards pending paste
  const panelInteraction = makePanel();
  let resolveIntClipboard;
  clipboardHandler = () => new Promise(resolve => { resolveIntClipboard = resolve; });
  const intPaste = panelInteraction.pasteCallbackFromClipboard();
  await new Promise(resolve => setTimeout(resolve, 0));
  const nextInt = makeAuth('flow-1', 'int-2', 'code');
  panelInteraction.syncCallbackFlow(nextInt);
  panelInteraction.auth = nextInt;
  panelInteraction.authRevision += 1;
  resolveIntClipboard('OLD_INT_SECRET');
  await intPaste;
  assert.equal(panelInteraction.callbackInput, '');
  assert.match(panelInteraction.callbackError, /登录流程已变化/);

  // 3) Over-length (> 4096) clipboard content and manual input are explicitly rejected, NEVER truncated
  const panelLong = makePanel();
  const overlongCode = 'S'.repeat(4097);
  clipboardHandler = async () => overlongCode;
  await panelLong.pasteCallbackFromClipboard();
  assert.equal(panelLong.callbackInput, '', 'overlong clipboard credential MUST NOT be truncated into input');
  assert.match(panelLong.callbackError, /超过长度上限/);
  assert.equal(panelLong.callbackError.includes('SSSS'), false);

  panelLong.onCallbackInputChange(overlongCode);
  assert.equal(panelLong.callbackInput, '', 'overlong manual input MUST NOT be truncated into input');
  assert.match(panelLong.callbackError, /超过长度上限/);

  // 4) In-flight submit for flow-1 switching to flow-2 does NOT clobber flow-2 state
  const panelSubmit = makePanel();
  panelSubmit.callbackInput = 'FLOW1_VALID_CODE';
  let releaseSubmit;
  pendingRpcResolve = (resolve) => { releaseSubmit = resolve; };
  const submitPromise = panelSubmit.submitCallback();
  await new Promise(resolve => setTimeout(resolve, 5));

  const nextFlow2 = makeAuth('flow-2', 'int-2', 'code');
  panelSubmit.syncCallbackFlow(nextFlow2);
  panelSubmit.auth = nextFlow2;
  panelSubmit.authRevision += 1;
  panelSubmit.callbackInput = 'FLOW2_USER_DRAFT';

  releaseSubmit({
    instanceId: 'claude',
    phase: 'verifying',
    flowId: 'flow-1',
    expiresAt: null,
    authorizationUrl: null,
    interaction: null
  });
  await submitPromise;
  assert.equal(panelSubmit.auth.flowId, 'flow-2', 'stale flow-1 response MUST NOT overwrite flow-2 auth');
  assert.equal(panelSubmit.callbackInput, 'FLOW2_USER_DRAFT', 'stale flow-1 response MUST NOT wipe flow-2 draft');
  assert.equal(panelSubmit.callbackSubmittedFlowId, '', 'stale flow-1 response MUST NOT mark flow-2 submitted');
  assert.match(panelSubmit.callbackError, /登录流程已变化/);

  // 5) R2-L1 regression: existing valid input -> paste 4097 chars rejected ->
  //    old value MUST be cleared and submit MUST be blocked (never sending stale old value to provider.auth.complete!)
  const rpcBeforeL1 = rpcCalls.length;
  pendingRpcResolve = undefined;
  const panelL1 = makePanel();
  panelL1.onCallbackInputChange('VALID_OLD_CODE_123');
  assert.equal(panelL1.callbackInput, 'VALID_OLD_CODE_123');
  assert.equal(panelL1.callbackInputBlocked, false);

  clipboardHandler = async () => 'X'.repeat(4097);
  await panelL1.pasteCallbackFromClipboard();
  assert.equal(panelL1.callbackInput, '', 'R2-L1: overlong clipboard paste MUST clear prior callbackInput');
  assert.equal(panelL1.callbackInputBlocked, true, 'R2-L1: overlong clipboard paste MUST block submit');
  assert.match(panelL1.callbackError, /超过长度上限/);

  // Clicking submit after rejection MUST be blocked and NEVER submit the old value
  await panelL1.submitCallback();
  assert.equal(rpcCalls.length, rpcBeforeL1, 'R2-L1: submit after overlong paste must send 0 provider.auth.complete RPCs');
  assert.match(panelL1.callbackError, /超过长度上限/);

  // Programmatic empty onChange('') after clearing must NOT wipe the rejection error or unblock
  panelL1.onCallbackInputChange('');
  assert.equal(panelL1.callbackInputBlocked, true);
  assert.match(panelL1.callbackError, /超过长度上限/);

  // Same check for onCallbackInputChange rejecting >4096 when a valid prior value exists
  panelL1.onCallbackInputChange('VALID_SECOND_OLD');
  assert.equal(panelL1.callbackInput, 'VALID_SECOND_OLD');
  assert.equal(panelL1.callbackInputBlocked, false);
  panelL1.onCallbackInputChange('Y'.repeat(4097));
  assert.equal(panelL1.callbackInput, '', 'R2-L1: overlong manual input MUST clear prior callbackInput');
  assert.equal(panelL1.callbackInputBlocked, true);
  await panelL1.submitCallback();
  assert.equal(rpcCalls.length, rpcBeforeL1, 'R2-L1: submit after overlong manual input must send 0 RPCs');

  // Entering a fresh valid value clears the block and allows submitting the NEW value only
  panelL1.onCallbackInputChange('FRESH_VALID_CODE_456');
  assert.equal(panelL1.callbackInputBlocked, false);
  assert.equal(panelL1.callbackError, '');
  await panelL1.submitCallback();
  assert.equal(rpcCalls.length, rpcBeforeL1 + 1);
  assert.equal(rpcCalls.at(-1).method, 'provider.auth.complete');
  assert.equal(rpcCalls.at(-1).payload.callbackUrl, 'FRESH_VALID_CODE_456');
});

// ---------------------------------------------------------------------------
// 4. Browser 4500/4503 pre-close messages priority
// ---------------------------------------------------------------------------

test('Browser 4500/4503: Preview protocol parsers and PreviewStream prioritize pre-close messages over truncated close reasons', async () => {
  const longCommand = 'sudo apt-get install -y libgbm1 libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2 libasound2';
  assert.ok(Buffer.byteLength(longCommand) > 123);

  const parsedSetup = Preview.parsePreviewHostSetup({ type: 'hostSetup', need: 'libraries', command: longCommand });
  assert.equal(parsedSetup.need, 'libraries');
  assert.equal(parsedSetup.command, longCommand);
  assert.ok(parsedSetup.message.includes(longCommand));

  const parsedFromReason = Preview.parsePreviewHostSetup('{"need":"sandbox","command":"sudo npx t3 browser setup"}');
  assert.equal(parsedFromReason.need, 'sandbox');
  assert.equal(parsedFromReason.command, 'sudo npx t3 browser setup');
  assert.equal(Preview.parsePreviewHostSetup('not json'), undefined);

  const longUnavailable = 'T3 headless Chromium browser is currently installing dependencies and downloading binary archives from mirror (step 3 of 5, approximately 145 MB remaining). Please retry shortly.';
  assert.ok(Buffer.byteLength(longUnavailable) > 123);
  assert.equal(Preview.parsePreviewUnavailable({ type: 'unavailable', message: longUnavailable }), longUnavailable);

  // formatPreviewCloseError prefers preCloseNotice over truncated reason.
  assert.ok(
    Preview.formatPreviewCloseError(4503, '{"need":"libraries","command":"sudo npx t3 browser setup"}', parsedSetup).includes(longCommand)
  );
  assert.equal(
    Preview.formatPreviewCloseError(4500, "T3's headless browser is not available.", longUnavailable),
    longUnavailable
  );
  assert.match(Preview.formatPreviewCloseError(4503, '', undefined), /Chromium/);
  assert.match(Preview.formatPreviewCloseError(4500, '', undefined), /不可用/);

  // Test PreviewStream end-to-end with fake WebSocket.
  const sockets = [];
  class FakeSocket {
    handlers = {};
    sent = [];
    closed = false;
    on(type, cb) { this.handlers[type] = cb; }
    async connect() { return true; }
    async send(v) { this.sent.push(v); return true; }
    async close() { this.closed = true; }
    emit(type, value) { this.handlers[type]?.(undefined, value); }
  }
  globalThis.__preview450xTest = {
    webSocket: { createWebSocket() { const s = new FakeSocket(); sockets.push(s); return s; } },
    image: { createImageSource() { throw new Error('unused'); } }
  };
  const streamSource = (await readFile(new URL('../entry/src/main/ets/services/PreviewStream.ets', import.meta.url), 'utf8'))
    .replace("import { webSocket } from '@kit.NetworkKit';", 'const webSocket = globalThis.__preview450xTest.webSocket;')
    .replace("import { image } from '@kit.ImageKit';", 'const image = globalThis.__preview450xTest.image;')
    .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
    .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
    .replace("'../protocol/Preview'", JSON.stringify(previewProtocolUrl));
  const { PreviewStream } = await import(data(compile(streamSource)));

  const stream = new PreviewStream(() => true);
  const failures = [];
  const setups = [];
  stream.onFailure = msg => failures.push(msg);
  stream.onHostSetup = info => setups.push(info);

  // 1) Pre-close hostSetup wins over truncated 4503 close reason.
  await stream.start('wss://example.invalid/api/preview-stream/ws');
  const s1 = sockets.at(-1);
  s1.emit('message', JSON.stringify({ type: 'hostSetup', need: 'libraries', command: longCommand }));
  s1.emit('close', { code: 4503, reason: '{"need":"libraries","command":"sudo npx t3 browser setup"}' });
  assert.equal(setups.length, 1);
  assert.equal(setups[0].command, longCommand);
  assert.ok(failures[0].includes(longCommand));
  assert.equal(s1.sent.length, 0); // Never auto-executes host command.

  // 2) Pre-close unavailable wins over truncated 4500 close reason.
  await stream.start('wss://example.invalid/api/preview-stream/ws');
  const s2 = sockets.at(-1);
  s2.emit('message', JSON.stringify({ type: 'unavailable', message: longUnavailable }));
  s2.emit('close', { code: 4500, reason: "T3's headless browser is not available." });
  assert.equal(failures[1], longUnavailable);

  // 3) New start() clears prior preCloseFailure so ordinary close doesn't repeat stale error.
  await stream.start('wss://example.invalid/api/preview-stream/ws');
  const s3 = sockets.at(-1);
  s3.emit('close', { code: 4500, reason: '' });
  assert.notEqual(failures[2], longUnavailable);
  assert.match(failures[2], /不可用/);

  // 4) 4503 with JSON reason and no pre-close message still parses hostSetup & fires onHostSetup.
  await stream.start('wss://example.invalid/api/preview-stream/ws');
  const s4 = sockets.at(-1);
  s4.emit('close', { code: 4503, reason: '{"need":"sandbox","command":"sudo npx t3 browser setup"}' });
  assert.equal(setups.length, 2);
  assert.equal(setups[1].need, 'sandbox');
  assert.ok(failures[3].includes('sudo npx t3 browser setup'));

  stream.stop();
});

test('L2: PreviewPanel hostSetupCommand copy reports status on both sync throw and async rejection without empty catch', async () => {
  const previewPanelSource = await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets', import.meta.url), 'utf8');
  assert.ok(previewPanelSource.includes('this.copyHostSetupCommand('));
  const hostSetupBlock = previewPanelSource.slice(
    previewPanelSource.indexOf('if (this.hostSetupCommand)'),
    previewPanelSource.indexOf('if (this.frameSkipped)')
  );
  assert.equal(hostSetupBlock.includes('.catch(() => {})'), false, 'must NOT swallow clipboard rejection with empty catch');
  assert.equal(hostSetupBlock.includes('catch (_) {}'), false, 'must NOT swallow clipboard sync error with empty catch');

  const methodsSlice = previewPanelSource.slice(
    previewPanelSource.indexOf('  aboutToAppear(): void'),
    previewPanelSource.indexOf('  build() {')
  );
  const PreviewPanelClass = new Function(
    'PreviewStream', 'DEFAULT_PREVIEW_ZOOM_FACTOR', 'PREVIEW_RESIZE_CHOICES', 'PREVIEW_ZOOM_LEVELS',
    'previewFrameMatchesViewport', 'previewDialogDraftReset', 'previewDialogResponse', 'previewSelectMenuResponse',
    'previewHistory', 'previewPoint', 'previewMouse', 'previewKey', 'previewNavigation',
    ts.transpileModule('return class { ' + methodsSlice + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    class {}, Preview.DEFAULT_PREVIEW_ZOOM_FACTOR, Preview.PREVIEW_RESIZE_CHOICES, Preview.PREVIEW_ZOOM_LEVELS,
    Preview.previewFrameMatchesViewport, Preview.previewDialogDraftReset, Preview.previewDialogResponse,
    Preview.previewSelectMenuResponse, Preview.previewHistory, Preview.previewPoint, Preview.previewMouse,
    Preview.previewKey, Preview.previewNavigation
  );

  const panel = Object.assign(new PreviewPanelClass(), {
    hostSetupCommand: 'sudo npx t3 browser setup',
    status: '画面已停止',
    generation: 1
  });

  // 1) Async clipboard rejection surfaces failure notice guiding manual copy
  await panel.copyHostSetupCommand(async () => { throw new Error('clipboard denied'); });
  assert.match(panel.status, /复制安装命令失败/);
  assert.match(panel.status, /手动复制/);

  // 2) Synchronous clipboard exception surfaces failure notice guiding manual copy
  panel.status = '画面已停止';
  await panel.copyHostSetupCommand(() => { throw new Error('pasteboard unavailable'); });
  assert.match(panel.status, /复制安装命令失败/);
  assert.match(panel.status, /手动复制/);

  // 3) Successful copy updates status cleanly
  await panel.copyHostSetupCommand(async () => {});
  assert.match(panel.status, /已复制安装命令/);

  // 4) Generation change during async clipboard write ignores stale result
  panel.status = '新会话状态';
  await panel.copyHostSetupCommand(async () => {
    panel.generation += 1;
    throw new Error('late failure');
  });
  assert.equal(panel.status, '新会话状态');
});

// ---------------------------------------------------------------------------
// 5. agentFeedback.mode default interpretation & entry relocation
// ---------------------------------------------------------------------------

test('agentFeedback.mode defaults to on-request when capability enabled and mode omitted, never auto-writes or alters existing off', async () => {
  // Missing / empty agentFeedback defaults to on-request when capabilityEnabled is true.
  assert.equal(AgentFeedback.parseAgentFeedbackMode(undefined, true), 'on-request');
  assert.equal(AgentFeedback.parseAgentFeedbackMode({}, true), 'on-request');
  assert.equal(AgentFeedback.parseAgentFeedbackMode(undefined), 'on-request');
  assert.equal(AgentFeedback.parseAgentFeedbackMode({}), 'on-request');

  // Existing explicit off is STRICTLY preserved.
  assert.equal(AgentFeedback.parseAgentFeedbackMode({ mode: 'off' }, true), 'off');
  assert.equal(AgentFeedback.parseAgentFeedbackMode({ mode: 'on-request' }, true), 'on-request');
  assert.equal(AgentFeedback.parseAgentFeedbackMode({ mode: 'auto' }, true), 'auto');

  // Capability disabled returns undefined; malformed values return undefined.
  assert.equal(AgentFeedback.parseAgentFeedbackMode(undefined, false), undefined);
  assert.equal(AgentFeedback.parseAgentFeedbackMode({ mode: 'auto' }, false), undefined);
  assert.equal(AgentFeedback.parseAgentFeedbackMode({ mode: 'invalid' }, true), undefined);

  // Integration with LabsSettings.readLabsSettings: NO automatic server.updateSettings write-back!
  const writeCalls = [];
  const makeConn = settings => ({
    ready: true,
    canScope: () => true,
    rpcRequest: async (method, payload) => {
      if (method === 'server.updateSettings') writeCalls.push(payload);
      return {
        environment: { environmentId: 'env-fb', capabilities: { agentFeedback: true } },
        settings
      };
    }
  });
  const implicitDefault = await LabsSettings.readLabsSettings(makeConn({}), 'env-fb');
  assert.equal(implicitDefault.agentFeedback.value, 'on-request');
  const explicitOff = await LabsSettings.readLabsSettings(makeConn({ agentFeedback: { mode: 'off' } }), 'env-fb');
  assert.equal(explicitOff.agentFeedback.value, 'off');
  assert.equal(writeCalls.length, 0);

  // Capability absent returns undefined.
  const unsupported = LabsSettings.labsSettings({
    environment: { environmentId: 'env-old', capabilities: {} },
    settings: {}
  }, 'env-old');
  assert.equal(unsupported.agentFeedback.value, undefined);
});

test('Agent Feedback entry is relocated to ServiceMaintenancePanel and deduplicated in LabsSettingsPanel', async () => {
  const maintSource = await readFile(new URL('../entry/src/main/ets/components/ServiceMaintenancePanel.ets', import.meta.url), 'utf8');
  assert.ok(maintSource.includes('readLabsSettings'));
  assert.ok(maintSource.includes('writeAgentFeedbackMode'));
  assert.ok(maintSource.includes('诊断与 Agent 反馈'));
  assert.ok(maintSource.includes("this.chooseFeedbackMode('off')"));
  assert.ok(maintSource.includes("this.chooseFeedbackMode('on-request')"));
  assert.ok(maintSource.includes("this.chooseFeedbackMode('auto')"));

  // Runtime test of ServiceMaintenancePanel feedback lock & write gating.
  const maintMethods = maintSource.slice(
    maintSource.indexOf('  private environmentId('),
    maintSource.indexOf('  build() {')
  );
  const writeInvocations = [];
  const MaintPage = new Function(
    'configEnvironmentId', 'readMaintenance', 'readDatabaseStorage', 'canRequestDatabaseReclaim',
    'requestDatabaseReclaim', 'verifyDatabaseReclaim', 'checkServiceRelease',
    'readLabsSettings', 'writeAgentFeedbackMode',
    ts.transpileModule('return class { ' + maintMethods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  )(
    () => 'env-m',
    async () => ({ environmentId: 'env-m', version: '1.3.0', installation: 'npm-global', updateMethod: 'respawn', desktopCanUpdate: false, registrySpec: '', databaseSupported: false, restartContinuation: undefined, updatesManagedBy: '' }),
    async () => null,
    () => false,
    async () => 1,
    async () => null,
    async () => ({ installedVersion: '1.3.0', registryVersion: null, updateAvailable: false }),
    async () => ({
      environmentId: 'env-m',
      managedBy: 'Acme Corp',
      linkedEnvironmentsEnabled: { value: undefined, locked: false },
      fastWorktreeCheckout: { value: undefined, locked: false },
      workflowsEnabled: { value: undefined, locked: false },
      agentFeedback: { value: 'on-request', locked: false }
    }),
    async (_conn, envId, mode) => {
      writeInvocations.push({ envId, mode });
      return {
        environmentId: envId,
        managedBy: 'Acme Corp',
        linkedEnvironmentsEnabled: { value: undefined, locked: false },
        fastWorktreeCheckout: { value: undefined, locked: false },
        workflowsEnabled: { value: undefined, locked: false },
        agentFeedback: { value: mode, locked: false }
      };
    }
  );

  let writePerm = false;
  const maintConn = {
    ready: true,
    config: { environment: { environmentId: 'env-m' } },
    canScope: s => (s === 'settings:write' ? writePerm : true),
    generationValue: () => 1
  };
  const maint = Object.assign(new MaintPage(), {
    connection: maintConn,
    busy: false,
    feedbackBusy: false,
    feedbackNeedsRefresh: false,
    feedbackMode: undefined,
    feedbackLocked: false,
    feedbackManagedBy: '组织',
    feedbackEnvironmentId: '',
    feedbackMessage: '',
    epoch: 0
  });
  await maint.refresh();
  assert.equal(maint.feedbackMode, 'on-request');
  assert.equal(maint.canEditFeedback(), false);
  assert.match(maint.feedbackAccessMessage(), /无权/);
  assert.equal(writeInvocations.length, 0);

  // Locked by managedPolicy prevents editing and shows policy notice.
  writePerm = true;
  maint.feedbackLocked = true;
  assert.equal(maint.canEditFeedback(), false);
  assert.match(maint.feedbackAccessMessage(), /Acme Corp/);

  // Unlocked + authorized allows changing mode via writeAgentFeedbackMode.
  maint.feedbackLocked = false;
  assert.equal(maint.canEditFeedback(), true);
  await maint.chooseFeedbackMode('auto');
  assert.equal(maint.feedbackMode, 'auto');
  assert.deepEqual(writeInvocations, [{ envId: 'env-m', mode: 'auto' }]);

  // LabsSettingsPanel avoids duplicate Agent Feedback choice controls and dead write methods, pointing to Service Maintenance.
  const labsPanelSource = await readFile(new URL('../entry/src/main/ets/components/LabsSettingsPanel.ets', import.meta.url), 'utf8');
  assert.ok(labsPanelSource.includes('已移至「设置 → 服务维护」'));
  assert.equal(labsPanelSource.includes('chooseFeedbackMode'), false);
  assert.equal(labsPanelSource.includes('writeAgentFeedbackMode'), false);
});
