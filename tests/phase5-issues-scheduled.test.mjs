import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  compile,
  composerUrl,
  data,
  projectsUrl,
  r4Url,
  r5Url
} from './load-core.mjs';

const wireUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url), 'utf8')));
const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const issuesUrl = data(compile(issuesSource));
const issuesApi = await import(issuesUrl);

const worktreeSettingsUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
    .replace("'./Wire'", JSON.stringify(wireUrl))
));
const sourceControlSource = (await readFile(new URL('../entry/src/main/ets/protocol/SourceControlSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./WorktreeSettings'", JSON.stringify(worktreeSettingsUrl));
const sourceControlApi = await import(data(compile(sourceControlSource)));

const scheduledSource = (await readFile(new URL('../entry/src/main/ets/protocol/ScheduledTasks.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Composer'", JSON.stringify(composerUrl))
  .replace("'./R4'", JSON.stringify(r4Url))
  .replace("'./Projects'", JSON.stringify(projectsUrl));
const scheduledUrl = data(compile(scheduledSource));
const scheduledApi = await import(scheduledUrl);

const providerSource = (await readFile(new URL('../entry/src/main/ets/protocol/ProviderSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const providerUrl = data(compile(providerSource));

async function loadScheduledTasksPanel() {
  const component = await readFile(
    new URL('../entry/src/main/ets/components/ScheduledTasksPanel.ets', import.meta.url),
    'utf8'
  );
  const code = component.slice(component.indexOf('@Component'), component.indexOf('  build() {')) + '}';
  return (await import(data(compile(`
    import { configEnvironmentId, record } from ${JSON.stringify(wireUrl)};
    import { validateTaskSettings } from ${JSON.stringify(composerUrl)};
    import { isListedThread } from ${JSON.stringify(projectsUrl)};
    import { providerCatalog } from ${JSON.stringify(providerUrl)};
    import {
      readScheduledTasks,
      mutateScheduledTask,
      scheduledTaskInput,
      scheduledTaskModelReplacementNeedsConfirmation,
      readScheduledWorkspaceOptions,
      scheduledTaskWorktreeBaseRef,
      scheduledTaskThreadMode,
      scheduledTaskEffectiveSendMode
    } from ${JSON.stringify(scheduledUrl)};
    ${code.replace('@Component\nexport struct', 'export class').replace(/@(?:State|Prop)\s+|@Watch\([^)]*\)\s*/g, '')}
  `)))).ScheduledTasksPanel;
}

async function loadIssuesPanel() {
  const panelSource = await readFile(
    new URL('../entry/src/main/ets/components/IssuesPanel.ets', import.meta.url),
    'utf8'
  );
  const wireMod = await import(wireUrl);
  const r5Mod = await import(r5Url);
  const projectsMod = await import(projectsUrl);

  const controllerSlice = panelSource.slice(
    panelSource.indexOf('export class IssuesPanelController'),
    panelSource.indexOf('export interface IssueOpenTarget')
  ).replace(/\bexport\s+class\s+/g, 'class ');
  const helperSlice = panelSource.slice(
    panelSource.indexOf('const STATE_OPTIONS'),
    panelSource.indexOf('@Component\nexport struct IssuesPanel')
  );
  const methodsSlice = panelSource.slice(
    panelSource.indexOf('  aboutToAppear(): void'),
    panelSource.indexOf('  @Builder\n')
  );
  const compiled = compile(
    controllerSlice + '\n' + helperSlice + '\nreturn { Panel: class { ' + methodsSlice + ' }, IssuesPanelController };'
  );

  const { Panel } = new Function(
    'chunkIssueSummaryRefs',
    'filterIssueEntriesFallback',
    'findIssueSavedViewLabelOwners',
    'hasIssueCursors',
    'isIssueAuthorizationError',
    'isIssueUnavailableError',
    'isSystemGeneratedSavedViewName',
    'ISSUE_CREATE_MAX_BODY',
    'ISSUE_CREATE_MAX_TITLE',
    'ISSUE_LIST_DEFAULT_LIMIT',
    'ISSUE_LIST_MAX_LABELS',
    'ISSUE_SAVED_VIEW_MAX_NAME',
    'ISSUE_SUMMARY_BATCH_LIMIT',
    'issueAssigneesAfterPicks',
    'issueDisplayScopeKey',
    'issueErrorMessage',
    'issueIdentityKey',
    'issueRowIdentity',
    'issueSafeWebUrl',
    'issueSavedViewMatches',
    'issueSessionIdentityKey',
    'issueSessionPrincipalKey',
    'issueStatusPresentation',
    'issueTrackerLabel',
    'mergeIssueCandidates',
    'mergeIssueEntries',
    'tagIssueEntries',
    'relativeTime',
    'pullRequestProjectChoices',
    'configEnvironmentId',
    'deleteIssueSavedView',
    'localIssueSavedViews',
    'pruneIssueSavedViews',
    'saveIssueSavedView',
    'subscribeWorkspacePrefs',
    compiled
  )(
    issuesApi.chunkIssueSummaryRefs,
    issuesApi.filterIssueEntriesFallback,
    issuesApi.findIssueSavedViewLabelOwners,
    issuesApi.hasIssueCursors,
    issuesApi.isIssueAuthorizationError,
    issuesApi.isIssueUnavailableError,
    issuesApi.isSystemGeneratedSavedViewName,
    issuesApi.ISSUE_CREATE_MAX_BODY,
    issuesApi.ISSUE_CREATE_MAX_TITLE,
    issuesApi.ISSUE_LIST_DEFAULT_LIMIT,
    issuesApi.ISSUE_LIST_MAX_LABELS,
    issuesApi.ISSUE_SAVED_VIEW_MAX_NAME,
    issuesApi.ISSUE_SUMMARY_BATCH_LIMIT,
    issuesApi.issueAssigneesAfterPicks,
    issuesApi.issueDisplayScopeKey,
    issuesApi.issueErrorMessage,
    issuesApi.issueIdentityKey,
    issuesApi.issueRowIdentity,
    issuesApi.issueSafeWebUrl,
    issuesApi.issueSavedViewMatches,
    issuesApi.issueSessionIdentityKey,
    issuesApi.issueSessionPrincipalKey,
    issuesApi.issueStatusPresentation,
    issuesApi.issueTrackerLabel,
    issuesApi.mergeIssueCandidates,
    issuesApi.mergeIssueEntries,
    issuesApi.tagIssueEntries,
    projectsMod.relativeTime,
    r5Mod.pullRequestProjectChoices,
    wireMod.configEnvironmentId,
    async () => [],
    () => [],
    async () => [],
    async () => [],
    () => () => {}
  );
  return Panel;
}

function makeRef(index, overrides = {}) {
  return {
    projectId: 'proj-1',
    tracker: 'github',
    host: 'github.com',
    scope: 'acme/repo',
    key: String(index),
    ...overrides
  };
}

function makeSummary(key, overrides = {}) {
  return {
    tracker: 'gitcafe',
    host: 'gitcafe.com',
    scope: 'team/app',
    key: String(key),
    displayKey: '#' + String(key),
    title: 'Issue ' + String(key),
    url: 'https://gitcafe.com/team/app/issues/' + String(key),
    author: { login: 'alice', name: 'Alice', avatarUrl: null },
    state: { category: 'open', name: 'Open' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    closedAt: null,
    assignees: [],
    labels: [{ name: 'bug', color: 'ff0000' }],
    commentCount: 1,
    ...overrides
  };
}

// ============================================================================
// 1. Issue Batch Summaries (64/batch) & Input/Result Contract
// ============================================================================

test('ISSUE_SUMMARY_BATCH_LIMIT is 64 and chunkIssueSummaryRefs splits 0, 1, 64, 65, and 130 items cleanly', () => {
  assert.equal(issuesApi.ISSUE_SUMMARY_BATCH_LIMIT, 64);
  assert.equal(issuesApi.ISSUE_SUMMARY_KEY_MAX, 128);

  assert.deepEqual(issuesApi.chunkIssueSummaryRefs([]), []);

  const one = issuesApi.chunkIssueSummaryRefs([makeRef(1)]);
  assert.equal(one.length, 1);
  assert.deepEqual(one[0].map((r) => r.key), ['1']);

  const refs64 = Array.from({ length: 64 }, (_, i) => makeRef(i + 1));
  const chunks64 = issuesApi.chunkIssueSummaryRefs(refs64);
  assert.equal(chunks64.length, 1);
  assert.equal(chunks64[0].length, 64);

  const refs65 = Array.from({ length: 65 }, (_, i) => makeRef(i + 1));
  const chunks65 = issuesApi.chunkIssueSummaryRefs(refs65);
  assert.deepEqual(chunks65.map((b) => b.length), [64, 1]);
  assert.equal(chunks65[1][0].key, '65');

  const refs130 = Array.from({ length: 130 }, (_, i) => makeRef(i + 1));
  const chunks130 = issuesApi.chunkIssueSummaryRefs(refs130);
  assert.deepEqual(chunks130.map((b) => b.length), [64, 64, 2]);
  assert.equal(chunks130[0][0].key, '1');
  assert.equal(chunks130[1][0].key, '65');
  assert.equal(chunks130[2][0].key, '129');
  assert.equal(chunks130[2][1].key, '130');

  // Cap custom limit above 64 at ISSUE_SUMMARY_BATCH_LIMIT, allow smaller custom limits, reject invalid limits.
  assert.deepEqual(issuesApi.chunkIssueSummaryRefs(refs130, 100).map((b) => b.length), [64, 64, 2]);
  assert.deepEqual(issuesApi.chunkIssueSummaryRefs(refs65, 20).map((b) => b.length), [20, 20, 20, 5]);
  assert.throws(() => issuesApi.chunkIssueSummaryRefs(refs64, 0));
  assert.throws(() => issuesApi.chunkIssueSummaryRefs(refs64, -5));
  assert.throws(() => issuesApi.chunkIssueSummaryRefs(refs64, Number.NaN));
});

test('chunkIssueSummaryRefs deduplicates case/whitespace-insensitively, preserves order, and groups by scope', () => {
  const mixed = [
    makeRef('ENG-2', { tracker: 'linear', host: 'linear.app', scope: 'ENG' }),
    makeRef('10', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' }),
    makeRef('eng-2', { tracker: 'linear', host: 'LINEAR.APP', scope: 'eng' }),
    makeRef('ENG-1', { tracker: 'linear', host: 'linear.app', scope: 'ENG' }),
    makeRef(' 10 ', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' }),
    makeRef('11', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' }),
    makeRef('ENG-3', { tracker: 'linear', host: 'linear.app', scope: 'ENG' })
  ];
  const batches = issuesApi.chunkIssueSummaryRefs(mixed);
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[0].map((r) => r.key), ['ENG-2', 'ENG-1', 'ENG-3']);
  assert.equal(batches[0][0].tracker, 'linear');
  assert.deepEqual(batches[1].map((r) => r.key), ['10', '11']);
  assert.equal(batches[1][0].tracker, 'gitcafe');
});

test('issueSummariesInput builds exact upstream IssueSummariesInput payload and enforces limits', () => {
  const payload = issuesApi.issueSummariesInput([
    makeRef(' 17 ', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' }),
    makeRef('18', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' }),
    makeRef('17', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' })
  ]);
  assert.deepEqual(payload, {
    projectId: 'proj-1',
    tracker: 'gitcafe',
    host: 'gitcafe.com',
    scope: 'team/app',
    keys: ['17', '18']
  });

  // Omitted host stays omitted per IssueScopeRef.
  const withoutHost = issuesApi.issueSummariesInput([
    { projectId: 'proj-1', tracker: 'gitlab', scope: 'group/sub/proj', key: '9' }
  ]);
  assert.deepEqual(withoutHost, {
    projectId: 'proj-1',
    tracker: 'gitlab',
    scope: 'group/sub/proj',
    keys: ['9']
  });
  assert.equal('host' in withoutHost, false);

  // Reject empty, >64 keys, key > 128 chars, control chars, invalid tracker, mixed scopes.
  assert.throws(() => issuesApi.issueSummariesInput([]));
  const tooMany = Array.from({ length: 65 }, (_, i) => makeRef(i + 1));
  assert.throws(() => issuesApi.issueSummariesInput(tooMany));
  assert.throws(() => issuesApi.issueSummariesInput([makeRef('x'.repeat(129))]));
  assert.throws(() => issuesApi.issueSummariesInput([makeRef('bad\nkey')]));
  assert.throws(() => issuesApi.issueSummariesInput([makeRef('1', { tracker: 'GitCafe' })]));
  assert.throws(() => issuesApi.issueSummariesInput([
    makeRef('1', { scope: 'org/a' }),
    makeRef('2', { scope: 'org/b' })
  ]));
});

test('parseIssueSummariesResult handles upstream arrays, envelope structs, key maps, missing, and errors', () => {
  assert.deepEqual(issuesApi.parseIssueSummariesResult(undefined), {
    summaries: [],
    byKey: {},
    missing: [],
    errors: []
  });

  // 1. Raw upstream Schema.Array(IssueSummary) + requestedKeys missing calculation
  const fromArray = issuesApi.parseIssueSummariesResult(
    [makeSummary('17'), { tracker: '', key: 'bad' }, null, makeSummary('18', { state: { category: 'closed', name: 'Closed', closeReason: 'completed' } })],
    ['17', '18', '19']
  );
  assert.equal(fromArray.summaries.length, 2);
  assert.equal(fromArray.summaries[0].tracker, 'gitcafe');
  assert.equal(fromArray.byKey['17'].title, 'Issue 17');
  assert.equal(fromArray.byKey['18'].state.category, 'closed');
  assert.deepEqual(fromArray.missing, ['19']);
  assert.deepEqual(fromArray.errors, []);

  // 2. Envelope struct with summaries + explicit missing + errors
  const fromEnvelope = issuesApi.parseIssueSummariesResult({
    summaries: [makeSummary('ENG-1', { tracker: 'linear', host: 'linear.app', scope: 'ENG', displayKey: 'ENG-1' })],
    missing: ['ENG-2'],
    errors: [{ key: 'ENG-3', message: 'Rate limited', reason: 'rate-limited' }]
  }, ['ENG-1', 'ENG-2', 'ENG-3', 'ENG-4']);
  assert.equal(fromEnvelope.summaries.length, 1);
  assert.equal(fromEnvelope.byKey['ENG-1'].displayKey, 'ENG-1');
  assert.deepEqual(fromEnvelope.missing, ['ENG-2', 'ENG-4']);
  assert.deepEqual(fromEnvelope.errors, [{ key: 'ENG-3', message: 'Rate limited', reason: 'rate-limited' }]);

  // 3. Key-to-summary map with null missing entry and per-key error object
  const fromMap = issuesApi.parseIssueSummariesResult({
    '10': makeSummary('10', { tracker: 'gitea', host: 'git.example.org' }),
    '11': null,
    '12': { error: 'Not found', reason: 'not-found' }
  });
  assert.equal(fromMap.summaries.length, 1);
  assert.equal(fromMap.summaries[0].tracker, 'gitea');
  assert.deepEqual(fromMap.missing, ['11']);
  assert.deepEqual(fromMap.errors, [{ key: '12', message: 'Not found', reason: 'not-found' }]);
});

// ============================================================================
// 2. GitCafe & Open Slug Recognition (Issues.ts + SourceControlSettings.ts)
// ============================================================================

test('GitCafe and open lowercase slugs are recognized cleanly in Issues.ts and SourceControlSettings.ts', () => {
  const validSlugs = ['gitcafe', 'gitea', 'forgejo', 'github', 'gitlab', 'linear', 'jira', 'azure-devops', 'custom-host-2'];
  for (const slug of validSlugs) {
    assert.equal(issuesApi.isValidIssueTrackerKind(slug), true, `Issues.isValidIssueTrackerKind(${slug})`);
    assert.equal(issuesApi.requireTrackerKind(slug), slug);
    assert.equal(sourceControlApi.isValidSourceControlProviderKind(slug), true, `SourceControl.isValid(${slug})`);
    assert.equal(sourceControlApi.parseSourceControlProviderKind(slug), slug);
  }

  for (const invalid of ['', ' ', 'GitCafe', '1gitcafe', '-gitcafe', 'git_cafe', 'gitcafe\n', 'a'.repeat(65)]) {
    assert.equal(issuesApi.isValidIssueTrackerKind(invalid), false, `expected invalid tracker: ${JSON.stringify(invalid)}`);
    assert.equal(sourceControlApi.isValidSourceControlProviderKind(invalid), false, `expected invalid provider: ${JSON.stringify(invalid)}`);
    assert.equal(sourceControlApi.parseSourceControlProviderKind(invalid), null);
  }

  // Git hosts include gitcafe and gitea; standalone trackers remain false.
  assert.equal(issuesApi.isGitHostIssueTracker('gitcafe'), true);
  assert.equal(issuesApi.isGitHostIssueTracker('GitCafe'), true);
  assert.equal(issuesApi.isGitHostIssueTracker('gitea'), true);
  assert.equal(issuesApi.isGitHostIssueTracker('forgejo'), true);
  assert.equal(issuesApi.isGitHostIssueTracker('github'), true);
  assert.equal(issuesApi.isGitHostIssueTracker('gitlab'), true);
  assert.equal(issuesApi.isGitHostIssueTracker('linear'), false);
  assert.equal(issuesApi.isGitHostIssueTracker('jira'), false);

  // Display labels
  assert.equal(issuesApi.issueTrackerLabel('gitcafe'), 'GitCafe');
  assert.equal(issuesApi.issueTrackerLabel('GitCafe'), 'GitCafe');
  assert.equal(issuesApi.issueTrackerLabel('gitea'), 'Gitea');
  assert.equal(issuesApi.issueTrackerLabel('forgejo'), 'Forgejo');
  assert.equal(issuesApi.issueTrackerLabel('github'), 'GitHub');
  assert.equal(issuesApi.issueTrackerLabel('gitlab'), 'GitLab');
  assert.equal(issuesApi.issueTrackerLabel('linear'), 'Linear');
  assert.equal(issuesApi.issueTrackerLabel('jira'), 'Jira');
  assert.equal(issuesApi.issueTrackerLabel('azure-devops'), 'Azure DevOps');
  assert.equal(issuesApi.issueTrackerLabel('custom-tracker'), 'Custom Tracker');
  assert.equal(issuesApi.issueTrackerLabel(''), '');

  assert.equal(sourceControlApi.sourceControlProviderLabel('gitcafe'), 'GitCafe');
  assert.equal(sourceControlApi.sourceControlProviderLabel('gitea'), 'Gitea');
  assert.equal(sourceControlApi.sourceControlProviderLabel('forgejo'), 'Forgejo');
  assert.equal(sourceControlApi.sourceControlProviderLabel('self-hosted-git'), 'Self Hosted Git');
  assert.deepEqual(
    sourceControlApi.parseSourceControlProviderInfo({ kind: 'gitcafe', name: '', baseUrl: 'https://gitcafe.com' }),
    { kind: 'gitcafe', name: 'GitCafe', baseUrl: 'https://gitcafe.com' }
  );
  assert.equal(sourceControlApi.parseSourceControlProviderInfo({ kind: 'INVALID', name: 'Bad', baseUrl: '' }), null);
});

test('IssuesPanel refreshes summaries in 64-item batches, merges into rows, and displays GitCafe label', async () => {
  const Panel = await loadIssuesPanel();
  const batchSizes = [];
  const authorizedSession = { accountId: 'acct-gitcafe', scopes: ['orchestration:read'] };
  const authorizedClient = {
    ready: true,
    sessionAccess: authorizedSession,
    config: { environment: { environmentId: 'env-1' } },
    generationValue: () => 1,
    supportsIssues: () => true,
    canScope: () => true,
    activeEnvironmentId: () => 'env-1'
  };
  const panel = Object.assign(new Panel(), {
    alive: true,
    projectId: '',
    activeLocalId: 'loc-1',
    environments: [{ localId: 'loc-1', environmentId: 'env-1', label: 'Mac', enabled: true }],
    connectionFor: (localId) => (localId === 'loc-1' ? authorizedClient : undefined),
    connection: authorizedClient,
    projects: [],
    multiEnvironmentMode: false,
    sortOrder: 'updated',
    query: '',
    requestedQuery: '',
    labelFilters: [],
    assigneeFilter: null,
    stateFilter: 'open',
    involvementFilter: 'all',
    filterSheetOpen: false,
    filterBackup: undefined,
    entriesByTarget: new Map(),
    cursorsByTarget: new Map(),
    trackersByTarget: new Map(),
    errorsByTarget: new Map(),
    scopesByTarget: new Map(),
    targetLocalByKey: new Map(),
    targetMetaByKey: new Map(),
    summaryCache: new Map(),
    summariesSeq: 0,
    summariesLoading: false,
    filteredEntries: [],
    trackerNotices: [],
    partialErrors: [],
    hasMorePages: false,
    fetchIssueSummaries: async (refs) => {
      batchSizes.push(refs.length);
      return refs.map((ref) => makeSummary(ref.key, {
        tracker: ref.tracker,
        host: ref.host || 'gitcafe.com',
        scope: ref.scope,
        title: 'Fresh ' + ref.key,
        commentCount: 9
      }));
    }
  });

  // Seed one GitCafe entry in entriesByTarget and one unconfigured GitCafe tracker notice.
  const initialEntry = {
    ...makeSummary('1', { title: 'Stale 1', commentCount: 0 }),
    projectId: 'proj-1',
    projectTitle: 'GitCafe App',
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac'
  };
  panel.entriesByTarget.set('loc-1', [initialEntry]);
  panel.trackersByTarget.set('loc-1', [{
    tracker: 'gitcafe',
    host: 'gitcafe.com',
    projectCount: 1,
    capabilities: null,
    configured: false,
    detail: '需要令牌'
  }]);
  panel.targetLocalByKey.set('loc-1', 'loc-1');
  panel.rebuildEntriesFromCache();

  assert.equal(panel.trackerDisplayLabel('gitcafe'), 'GitCafe');
  assert.ok(panel.entryMetaText(initialEntry).includes('GitCafe'));
  assert.equal(panel.trackerNotices.length, 1);
  assert.ok(panel.trackerNotices[0].text.includes('GitCafe · gitcafe.com'));

  // Refresh 130 GitCafe refs -> batched as [64, 64, 2]
  const refs130 = Array.from({ length: 130 }, (_, i) =>
    makeRef(i + 1, { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' })
  );
  const resolved = await panel.refreshIssueSummaries(refs130);
  assert.deepEqual(batchSizes, [64, 64, 2]);
  assert.equal(resolved.length, 130);
  assert.equal(panel.summariesLoading, false);
  assert.equal(panel.cachedIssueSummary('gitcafe', 'gitcafe.com', 'team/app', '1')?.title, 'Fresh 1');
  assert.equal(panel.filteredEntries[0].title, 'Fresh 1');
  assert.equal(panel.filteredEntries[0].commentCount, 9);

  // Stale response after unmount is discarded
  let finishLate;
  panel.fetchIssueSummaries = () => new Promise((resolve) => { finishLate = resolve; });
  const pending = panel.refreshIssueSummaries([makeRef('200', { tracker: 'gitcafe', host: 'gitcafe.com', scope: 'team/app' })]);
  panel.alive = false;
  panel.summariesSeq += 1;
  finishLate([makeSummary('200', { title: 'Late 200' })]);
  const late = await pending;
  assert.deepEqual(late, []);
  assert.equal(panel.cachedIssueSummary('gitcafe', 'gitcafe.com', 'team/app', '200'), undefined);
});

// ============================================================================
// 3. Scheduled Tasks Upstream Contracts (threadMode, sendMode, dedupe, gateScript)
// ============================================================================

test('scheduledTaskThreadMode and scheduledTaskEffectiveSendMode match upstream contracts exactly', () => {
  // scheduledTaskThreadMode
  assert.equal(scheduledApi.scheduledTaskThreadMode({ threadId: null, threadMode: undefined }), 'new_thread');
  assert.equal(scheduledApi.scheduledTaskThreadMode({ threadId: 'thr-1', threadMode: undefined }), 'continue');
  assert.equal(scheduledApi.scheduledTaskThreadMode({ threadId: null, threadMode: 'continue' }), 'continue');
  assert.equal(scheduledApi.scheduledTaskThreadMode({ threadId: null, threadMode: 'fresh_session' }), 'fresh_session');
  assert.equal(scheduledApi.scheduledTaskThreadMode({ threadId: 'thr-1', threadMode: 'fresh_session' }), 'fresh_session');
  assert.equal(scheduledApi.scheduledTaskThreadMode({ threadId: 'thr-1', threadMode: 'new_thread' }), 'new_thread');

  // scheduledTaskEffectiveSendMode
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: 'thr-1', threadMode: 'continue', sendMode: 'auto' }), 'auto');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: 'thr-1', threadMode: 'continue', sendMode: 'queue' }), 'queue');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: 'thr-1', threadMode: 'continue', sendMode: undefined }), 'queue');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: null, threadMode: 'continue', sendMode: 'auto' }), 'auto');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: null, threadMode: 'new_thread', sendMode: 'auto' }), 'queue');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: 'thr-1', threadMode: 'fresh_session', sendMode: 'auto' }), 'queue');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: 'thr-1', threadMode: undefined, sendMode: 'auto' }), 'auto');
  assert.equal(scheduledApi.scheduledTaskEffectiveSendMode({ threadId: null, threadMode: undefined, sendMode: 'auto' }), 'queue');
});

test('isWebhookDedupeTemplate matches upstream placeholder validation exactly', () => {
  const valid = [
    '{{body.id}}',
    '{{ body.user.id }}-{{ headers.x-event }}',
    '{{request}}',
    '{{body}}',
    '{{headers.x-hub-delivery}}',
    '{{query.token}}',
    'prefix:{{body. a.b}}:suffix',
    '{{{body.id}}}'
  ];
  for (const tpl of valid) {
    assert.equal(scheduledApi.isWebhookDedupeTemplate(tpl), true, `expected valid template: ${tpl}`);
  }

  const invalid = [
    '',
    'plain-text',
    '{{}}',
    '{{   }}',
    '{{body.}}',
    '{{body..id}}',
    '{{unknown.id}}',
    '{{request.id}}',
    '{{body.id}} {{',
    '{{body.id}} }}',
    '{{{{body.id}}}}',
    '{{body.id'
  ];
  for (const tpl of invalid) {
    assert.equal(scheduledApi.isWebhookDedupeTemplate(tpl), false, `expected invalid template: ${tpl}`);
  }
});

test('3-state gateScript & sendMode in scheduledTaskInput, scheduleSnapshot, and mutateScheduledTask', async () => {
  const baseTask = {
    id: 'task-1',
    title: 'Nightly',
    prompt: 'Check health',
    enabled: false,
    schedule: { type: 'interval', everyMs: 60000 },
    projectId: 'p',
    threadId: 'thr-1',
    threadMode: 'continue',
    sendMode: 'queue',
    gateScript: 'test -f .ready',
    workspaceStrategy: { type: 'root' },
    modelSelection: { instanceId: 'codex', model: 'm' },
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    updatedAt: '2026-12-01T00:00:00Z',
    nextRunAt: null,
    lastRunStatus: 'never'
  };
  const baseDraft = {
    title: 'Nightly',
    prompt: 'Check health',
    projectId: 'p',
    instanceId: 'codex',
    model: 'm',
    type: 'interval',
    time: '09:00',
    weekdays: '1,2,3',
    minutes: '1'
  };

  // scheduleSnapshot parses sendMode default & gateScript
  const snap = scheduledApi.scheduleSnapshot({
    timeZone: 'UTC',
    tasks: [
      { ...baseTask, id: 't-with-gate', sendMode: 'auto', gateScript: '  test -f ok  ' },
      { ...baseTask, id: 't-legacy', sendMode: undefined, gateScript: undefined }
    ]
  });
  assert.equal(snap.tasks[0].sendMode, 'auto');
  assert.equal(snap.tasks[0].gateScript, 'test -f ok');
  assert.equal(snap.tasks[1].sendMode, 'queue');
  assert.equal('gateScript' in snap.tasks[1], false);

  // resolveGateScriptInput
  assert.equal(scheduledApi.resolveGateScriptInput('unchanged', 'anything'), undefined);
  assert.equal(scheduledApi.resolveGateScriptInput('set', '  git diff --quiet  '), 'git diff --quiet');
  assert.equal(scheduledApi.resolveGateScriptInput('clear', 'ignored'), null);
  assert.throws(() => scheduledApi.resolveGateScriptInput('set', '   '));
  assert.throws(() => scheduledApi.resolveGateScriptInput('set', ''));

  // 1) unchanged -> OMITS gateScript key completely (never sends null or "")
  const unchangedPayload = scheduledApi.scheduledTaskInput(
    { ...baseDraft, gateScriptState: 'unchanged', gateScript: '' },
    'UTC',
    baseTask
  );
  assert.equal(Object.prototype.hasOwnProperty.call(unchangedPayload, 'gateScript'), false);

  // 2) set -> sends trimmed non-empty string
  const setPayload = scheduledApi.scheduledTaskInput(
    { ...baseDraft, gateScriptState: 'set', gateScript: '  git status --porcelain | grep -q .  ', sendMode: 'auto' },
    'UTC',
    baseTask
  );
  assert.equal(setPayload.gateScript, 'git status --porcelain | grep -q .');
  assert.equal(setPayload.sendMode, 'auto');

  // 3) clear -> sends explicit null
  const clearPayload = scheduledApi.scheduledTaskInput(
    { ...baseDraft, gateScriptState: 'clear' },
    'UTC',
    baseTask
  );
  assert.equal(Object.prototype.hasOwnProperty.call(clearPayload, 'gateScript'), true);
  assert.equal(clearPayload.gateScript, null);

  // 4) sendMode coerces to 'queue' when threadMode !== 'continue'
  const newThreadPayload = scheduledApi.scheduledTaskInput(
    { ...baseDraft, threadMode: 'new_thread', supportsThreadModes: true, sendMode: 'auto' },
    'UTC'
  );
  assert.equal(newThreadPayload.sendMode, 'queue');
  const freshSessionPayload = scheduledApi.scheduledTaskInput(
    { ...baseDraft, threadMode: 'fresh_session', supportsThreadModes: true, sendMode: 'auto' },
    'UTC'
  );
  assert.equal(freshSessionPayload.sendMode, 'queue');

  // End-to-end mutateScheduledTask readback verification for all 3 gateScript states
  function makeConn(initialTask) {
    let tasks = [structuredClone(initialTask)];
    const sentPayloads = [];
    return {
      ready: true,
      generationValue: () => 1,
      config: { environment: { environmentId: 'env-1' } },
      canScope: () => true,
      sentPayloads,
      watchRpcStream(_method, _payload, cb) {
        queueMicrotask(() => cb({ tasks: structuredClone(tasks), timeZone: 'UTC' }));
        return cb;
      },
      stopRpcStream() {},
      async rpcRequest(method, payload) {
        sentPayloads.push({ method, payload: structuredClone(payload) });
        const next = { ...tasks[0], ...payload };
        if (Object.prototype.hasOwnProperty.call(payload, 'gateScript')) {
          if (payload.gateScript === null) delete next.gateScript;
          else next.gateScript = payload.gateScript;
        }
        tasks = [next];
        return { task: structuredClone(next) };
      }
    };
  }

  // unchanged preserves stored gateScript
  const cUnchanged = makeConn(baseTask);
  const afterUnchanged = await scheduledApi.mutateScheduledTask(cUnchanged, 'env-1', 'upsert', unchangedPayload, baseTask);
  assert.equal(Object.prototype.hasOwnProperty.call(cUnchanged.sentPayloads[0].payload, 'gateScript'), false);
  assert.equal(afterUnchanged.tasks[0].gateScript, 'test -f .ready');

  // set updates gateScript and sendMode
  const cSet = makeConn(baseTask);
  const afterSet = await scheduledApi.mutateScheduledTask(cSet, 'env-1', 'upsert', setPayload, baseTask);
  assert.equal(cSet.sentPayloads[0].payload.gateScript, 'git status --porcelain | grep -q .');
  assert.equal(afterSet.tasks[0].gateScript, 'git status --porcelain | grep -q .');
  assert.equal(afterSet.tasks[0].sendMode, 'auto');

  // clear sends null and verifies server removed gateScript
  const cClear = makeConn(baseTask);
  const afterClear = await scheduledApi.mutateScheduledTask(cClear, 'env-1', 'upsert', clearPayload, baseTask);
  assert.equal(cClear.sentPayloads[0].payload.gateScript, null);
  assert.equal(afterClear.tasks[0].gateScript, undefined);
});

// ============================================================================
// 4. ScheduledTasksPanel Form Submission (threadMode, sendMode, 3-state gateScript)
// ============================================================================

test('ScheduledTasksPanel enforces sendMode rules and all 3 gateScript states on form submission', async () => {
  const ScheduledTasksPanel = await loadScheduledTasksPanel();
  const panel = new ScheduledTasksPanel();
  const connection = {
    ready: true,
    generationValue: () => 1,
    canScope: () => true,
    supports: () => true,
    config: {
      environment: { environmentId: 'env' },
      providers: [{ instanceId: 'codex', installed: true, enabled: true, models: [{ slug: 'm' }] }]
    },
    shell: {
      projects: [{ id: 'p', label: 'Repo', workspaceRoot: '/repo' }],
      threads: [{ id: 'thr-1', projectId: 'p', label: 'Main Thread', providerInstanceId: 'codex', model: 'm', updatedAt: '2026-12-01' }]
    }
  };
  Object.assign(panel, {
    connection,
    environmentId: 'env',
    activeLocalId: 'local',
    alive: true,
    loadedOwner: connection,
    loadedGeneration: 1,
    needsRefresh: false,
    timeZone: 'Asia/Shanghai',
    providers: [{ id: 'codex', name: 'Codex', models: [{ id: 'm', name: 'M' }] }],
    scopedProjects: [{ id: 'p', localId: 'local', environmentId: 'env', label: 'Repo' }]
  });

  // --- New task: sendMode disabled for new_thread / fresh_session, enabled for continue ---
  panel.edit();
  panel.titleInput = 'Auto Check';
  panel.prompt = 'Run checks';
  panel.instanceId = 'codex';
  panel.model = 'm';
  panel.selectProject(1);

  assert.equal(panel.canEditSendMode(), false);
  panel.selectSendMode('auto'); // ignored when threadMode === 'new_thread'
  assert.equal(panel.effectiveDraftSendMode(), 'queue');

  panel.selectThreadMode(1); // 'continue'
  assert.equal(panel.canEditSendMode(), true);
  panel.selectSendMode('auto');
  assert.equal(panel.effectiveDraftSendMode(), 'auto');
  panel.prepareSave();
  assert.equal(panel.error, '');
  assert.equal(panel.pending.threadMode, 'continue');
  assert.equal(panel.pending.sendMode, 'auto');
  assert.equal(Object.prototype.hasOwnProperty.call(panel.pending, 'gateScript'), false);

  // Switching threadMode to fresh_session forces effective sendMode back to 'queue'
  panel.confirmation = '';
  panel.selectThreadMode(2); // 'fresh_session'
  assert.equal(panel.canEditSendMode(), false);
  assert.equal(panel.effectiveDraftSendMode(), 'queue');
  panel.prepareSave();
  assert.equal(panel.pending.threadMode, 'fresh_session');
  assert.equal(panel.pending.sendMode, 'queue');

  // --- Existing task WITH gateScript: all 3 states ---
  const existingWithGate = {
    id: 'task-gate',
    title: 'Gated Task',
    prompt: 'Do work',
    enabled: false,
    projectId: 'p',
    threadId: 'thr-1',
    threadMode: 'continue',
    sendMode: 'queue',
    gateScript: 'test -f .ready',
    workspaceStrategy: { type: 'root' },
    modelSelection: { instanceId: 'codex', model: 'm' },
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    schedule: { type: 'interval', everyMs: 60000 },
    updatedAt: '2026-12-01T00:00:00Z',
    nextRunAt: '',
    lastRunStatus: 'never',
    blocked: false
  };

  // State 1: unchanged -> OMITS gateScript completely
  panel.edit(existingWithGate);
  assert.equal(panel.gateScriptState, 'unchanged');
  assert.equal(panel.gateScriptStatusLabel(), '保留现有脚本');
  panel.titleInput = 'Gated Task Renamed';
  panel.prepareSave();
  assert.equal(panel.error, '');
  assert.equal(panel.confirmation, 'upsert');
  assert.equal(Object.prototype.hasOwnProperty.call(panel.pending, 'gateScript'), false);

  // State 2: set -> replaces with trimmed script
  panel.confirmation = '';
  panel.setGateScriptState('set');
  panel.updateGateScriptText('  test -s queue.json  ');
  assert.equal(panel.gateScriptState, 'set');
  assert.equal(panel.gateScriptStatusLabel(), '将替换为新脚本');
  panel.prepareSave();
  assert.equal(panel.error, '');
  assert.equal(panel.pending.gateScript, 'test -s queue.json');

  // Empty text in 'set' state fails validation instead of sending "" or null
  panel.confirmation = '';
  panel.updateGateScriptText('   ');
  panel.prepareSave();
  assert.equal(panel.confirmation, '');
  assert.match(panel.error, /不能为空/);

  // State 3: clear -> sends explicit null
  panel.clearGateScript();
  assert.equal(panel.gateScriptState, 'clear');
  assert.equal(panel.gateScriptStatusLabel(), '将清除现有脚本');
  panel.prepareSave();
  assert.equal(panel.error, '');
  assert.equal(Object.prototype.hasOwnProperty.call(panel.pending, 'gateScript'), true);
  assert.equal(panel.pending.gateScript, null);

  // Reverting back to 'unchanged' restores omission of gateScript
  panel.confirmation = '';
  panel.keepExistingGateScript();
  assert.equal(panel.gateScriptState, 'unchanged');
  panel.prepareSave();
  assert.equal(Object.prototype.hasOwnProperty.call(panel.pending, 'gateScript'), false);

  // Existing task WITHOUT gateScript: untouched and typed-then-erased both omit gateScript
  const existingNoGate = { ...existingWithGate, id: 'task-no-gate', gateScript: undefined };
  panel.edit(existingNoGate);
  assert.equal(panel.gateScriptState, 'unchanged');
  assert.equal(panel.gateScriptStatusLabel(), '未设置');
  panel.prepareSave();
  assert.equal(Object.prototype.hasOwnProperty.call(panel.pending, 'gateScript'), false);

  panel.confirmation = '';
  panel.updateGateScriptText('test -f go');
  assert.equal(panel.gateScriptState, 'set');
  panel.updateGateScriptText('');
  assert.equal(panel.gateScriptState, 'unchanged');
  panel.prepareSave();
  assert.equal(Object.prototype.hasOwnProperty.call(panel.pending, 'gateScript'), false);
});

// ============================================================================
// 5. ArkTS Strict Syntax Guard on Owned Files
// ============================================================================

test('ArkTS strict syntax guard passes across all modified Phase 5 source files', async () => {
  const files = [
    '../entry/src/main/ets/protocol/Issues.ts',
    '../entry/src/main/ets/components/IssuesPanel.ets',
    '../entry/src/main/ets/protocol/ScheduledTasks.ts',
    '../entry/src/main/ets/components/ScheduledTasksPanel.ets',
    '../entry/src/main/ets/protocol/SourceControlSettings.ts'
  ];
  for (const rel of files) {
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    const codeOnly = src.replace(/\/\/[^\n]*/g, '');
    assert.ok(!/:\s*any\b|\bas\s+any\b/.test(codeOnly), `${rel} contains forbidden 'any'`);
    assert.ok(!/:\s*unknown\b|\bas\s+unknown\b/.test(codeOnly), `${rel} contains forbidden 'unknown'`);
    assert.ok(!/\{\s*\.\.\./.test(codeOnly), `${rel} contains forbidden object spread '{...}'`);
    assert.ok(!/\bWeakMap\b|\bWeakSet\b/.test(codeOnly), `${rel} contains forbidden WeakMap/WeakSet`);
    assert.ok(!/\bprivate\s+@Builder\b/.test(codeOnly), `${rel} contains forbidden 'private @Builder'`);
    assert.ok(!/from\s+['"]\.\.?\/[^'"]+\.ts['"]/.test(codeOnly), `${rel} contains forbidden '.ts' relative import`);
  }
});
