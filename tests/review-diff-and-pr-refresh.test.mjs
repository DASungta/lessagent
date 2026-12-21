import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, filePreviewUrl, r5Url, threadRepositoriesUrl } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;

const reviewDiffCacheSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/ReviewDiffCache.ts', import.meta.url), 'utf8')
).replace("'./R5'", JSON.stringify(r5Url));
const reviewDiffCacheUrl = data(compile(reviewDiffCacheSource));
const {
  ReviewDiffCache,
  mergeCompletionDelta,
  buildReviewDiffCacheKey,
  DEFAULT_REVIEW_DIFF_CACHE_MAX_ENTRIES
} = await import(reviewDiffCacheUrl);

const prRefreshSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/PullRequestRefresh.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const prRefreshUrl = data(compile(prRefreshSource));
const {
  parsePullRequestRefreshEvent,
  pullRequestRefreshMatchesTarget,
  pullRequestRefreshAffectsList,
  PullRequestRefreshTracker
} = await import(prRefreshUrl);

const workflowsSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const workflowsUrl = data(compile(workflowsSource));

const sampleDiff = (path, oldLine = 'const a = 1;', newLine = 'const a = 2;') =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,1 @@\n-${oldLine}\n+${newLine}\n`;

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

test('ReviewDiffCache: fingerprint hit reuses DiffFile, fingerprint change misses, and LRU enforces capacity bound', () => {
  const cache = new ReviewDiffCache(3);
  assert.equal(DEFAULT_REVIEW_DIFF_CACHE_MAX_ENTRIES, 256);
  assert.equal(cache.capacity(), 3);

  const source1 = {
    id: 'working-tree',
    kind: 'working-tree',
    title: 'Working Tree',
    commitSubject: '',
    baseRef: 'HEAD',
    headRef: '',
    diff: sampleDiff('src/a.ts') + sampleDiff('src/b.ts'),
    diffHash: 'h1',
    truncated: false,
    files: [
      { path: 'src/a.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, fingerprint: 'fp-a1' },
      { path: 'src/b.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, fingerprint: 'fp-b1' }
    ]
  };
  const first = cache.parseSourceFiles('/repo', 'working-tree', '', 'sha-1', source1);
  assert.equal(first.length, 2);
  assert.equal(cache.size(), 2);

  // Fast path: unchanged fingerprints reuse exact cached DiffFile objects even with empty diff payload
  const fastHit = cache.parseSourceFiles('/repo', 'working-tree', '', 'sha-1', {
    ...source1,
    diff: ''
  });
  assert.equal(fastHit.length, 2);
  assert.strictEqual(fastHit[0], first[0]);
  assert.strictEqual(fastHit[1], first[1]);

  // Partial change: a.ts keeps cached object reference while b.ts misses and re-parses
  const partial = cache.parseSourceFiles('/repo', 'working-tree', '', 'sha-1', {
    ...source1,
    diff: sampleDiff('src/a.ts') + sampleDiff('src/b.ts', 'const a = 1;', 'const a = 3;'),
    files: [
      { path: 'src/a.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, fingerprint: 'fp-a1' },
      { path: 'src/b.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, fingerprint: 'fp-b2' }
    ]
  });
  assert.strictEqual(partial[0], first[0]);
  assert.notStrictEqual(partial[1], first[1]);
  assert.equal(partial[1].hunks[0].rows[1].text, 'const a = 3;');
  assert.equal(cache.size(), 3);

  // Touch a.ts to make it most recently used, then insert c.ts -> evicts oldest (fp-b1)
  assert.strictEqual(
    cache.get({ cwd: '/repo', mode: 'working-tree', baseRef: '', headSha: 'sha-1', path: 'src/a.ts', fingerprint: 'fp-a1' }),
    first[0]
  );
  const keyC = { cwd: '/repo', mode: 'working-tree', baseRef: '', headSha: 'sha-1', path: 'src/c.ts', fingerprint: 'fp-c1' };
  cache.set(keyC, { path: 'src/c.ts', previousPath: '', changeType: 'new', additions: 1, deletions: 0, binary: false, hunks: [] });
  assert.equal(cache.size(), 3);
  assert.equal(
    cache.get({ cwd: '/repo', mode: 'working-tree', baseRef: '', headSha: 'sha-1', path: 'src/b.ts', fingerprint: 'fp-b1' }),
    undefined
  );
  assert.ok(cache.get({ cwd: '/repo', mode: 'working-tree', baseRef: '', headSha: 'sha-1', path: 'src/a.ts', fingerprint: 'fp-a1' }));
  assert.ok(cache.get(keyC));
  assert.ok(buildReviewDiffCacheKey(keyC).includes('fp-c1'));
});

test('ReviewDiffCache (7ada8de34e8): headSha change invalidates cwd even when file stats and fingerprints look identical', () => {
  const cache = new ReviewDiffCache();
  const fileA = { path: 'src/a.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, binary: false, hunks: [] };
  const fileOther = { path: 'src/x.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, binary: false, hunks: [] };
  const keyRepo1 = { cwd: '/repo1', mode: 'working-tree', baseRef: '', headSha: 'sha-a', path: 'src/a.ts', fingerprint: 'fp-same' };
  const keyRepo2 = { cwd: '/repo2', mode: 'working-tree', baseRef: '', headSha: 'sha-x', path: 'src/x.ts', fingerprint: 'fp-x' };
  cache.set(keyRepo1, fileA);
  cache.set(keyRepo2, fileOther);

  // Same headSha or empty headSha does not invalidate
  assert.equal(cache.invalidateForHeadSha('/repo1', 'sha-a'), false);
  assert.equal(cache.invalidateForHeadSha('/repo1', ''), false);
  assert.strictEqual(cache.get(keyRepo1), fileA);

  // Moving HEAD (pull / reset with identical 1/1 totals) invalidates /repo1 immediately and preserves /repo2
  assert.equal(cache.invalidateForHeadSha('/repo1', 'sha-b'), true);
  assert.equal(cache.headShaFor('/repo1'), 'sha-b');
  assert.equal(cache.get(keyRepo1), undefined);
  assert.equal(cache.get({ ...keyRepo1, headSha: 'sha-b' }), undefined);
  assert.strictEqual(cache.get(keyRepo2), fileOther);
});

test('mergeCompletionDelta: handles unchanged, append-files without duplicating tracked files, and full fallback', () => {
  const trackedFile = { path: 'src/tracked.ts', previousPath: '', changeType: 'change', additions: 1, deletions: 1, fingerprint: 'fp-t' };
  const untrackedFile = { path: 'src/alpha.ts', previousPath: '', changeType: 'new', additions: 2, deletions: 0, fingerprint: 'fp-u' };
  const base = {
    incomplete: true,
    completionToken: 'tok-1',
    sources: [{
      id: 'working-tree',
      kind: 'working-tree',
      title: 'Working Tree',
      commitSubject: '',
      baseRef: 'HEAD',
      headRef: '',
      diff: sampleDiff('src/tracked.ts'),
      diffHash: 'h-tracked',
      truncated: false,
      files: [trackedFile]
    }]
  };

  // 1. unchanged -> preserves base sources and marks incomplete: false
  const unchanged = mergeCompletionDelta(base, {
    incomplete: false,
    completionMode: 'unchanged',
    sources: []
  });
  assert.equal(unchanged.incomplete, false);
  assert.equal(unchanged.completionToken, undefined);
  assert.deepEqual(unchanged.sources, base.sources);

  // 2. append-files with untracked-only delta diff -> appends cleanly without duplicating tracked files
  const appendedDeltaOnly = mergeCompletionDelta(base, {
    incomplete: false,
    completionMode: 'append-files',
    sources: [{
      id: 'working-tree',
      kind: 'working-tree',
      title: 'Working Tree',
      commitSubject: '',
      baseRef: 'HEAD',
      headRef: '',
      diff: sampleDiff('src/alpha.ts', 'x', 'y'),
      diffHash: 'h-merged',
      truncated: false,
      files: [trackedFile, untrackedFile]
    }]
  });
  assert.equal(appendedDeltaOnly.incomplete, false);
  assert.deepEqual(appendedDeltaOnly.sources[0].files.map((f) => f.path), ['src/alpha.ts', 'src/tracked.ts']);
  assert.equal(appendedDeltaOnly.sources[0].diffHash, 'h-merged');
  assert.equal((appendedDeltaOnly.sources[0].diff.match(/diff --git a\/src\/tracked\.ts/g) || []).length, 1);
  assert.equal((appendedDeltaOnly.sources[0].diff.match(/diff --git a\/src\/alpha\.ts/g) || []).length, 1);

  // 3. append-files when server sends full merged diff -> does not duplicate tracked diff
  const appendedFullDiff = mergeCompletionDelta(base, {
    incomplete: false,
    completionMode: 'append-files',
    sources: [{
      id: 'working-tree',
      kind: 'working-tree',
      title: 'Working Tree',
      commitSubject: '',
      baseRef: 'HEAD',
      headRef: '',
      diff: sampleDiff('src/tracked.ts') + sampleDiff('src/alpha.ts', 'x', 'y'),
      diffHash: 'h-merged-2',
      truncated: false,
      files: [untrackedFile]
    }]
  });
  assert.equal((appendedFullDiff.sources[0].diff.match(/diff --git a\/src\/tracked\.ts/g) || []).length, 1);
  assert.equal((appendedFullDiff.sources[0].diff.match(/diff --git a\/src\/alpha\.ts/g) || []).length, 1);

  // 4. fallback (no completionMode) -> uses full delta
  const fallback = mergeCompletionDelta(base, {
    incomplete: false,
    sources: [{ ...base.sources[0], diffHash: 'h-full', files: [untrackedFile] }]
  });
  assert.equal(fallback.incomplete, false);
  assert.equal(fallback.sources[0].diffHash, 'h-full');
  assert.deepEqual(fallback.sources[0].files, [untrackedFile]);
});

test('PullRequestRefresh: parses legacy & upstream scoped wire events, normalizes host/repo case, and separates list vs detail matching', () => {
  // Legacy unscoped & bare revisions
  assert.deepEqual(parsePullRequestRefreshEvent({}), { kind: 'all' });
  assert.deepEqual(parsePullRequestRefreshEvent({ kind: 'all' }), { kind: 'all' });
  assert.deepEqual(parsePullRequestRefreshEvent(0), { kind: 'all', revision: 0 });
  assert.deepEqual(parsePullRequestRefreshEvent(7), { kind: 'all', revision: 7 });
  assert.equal(parsePullRequestRefreshEvent(null), undefined);
  assert.equal(parsePullRequestRefreshEvent('bad'), undefined);
  assert.equal(parsePullRequestRefreshEvent({ kind: 'unknown' }), undefined);

  // Explicit scoped shapes
  const explicitPr = parsePullRequestRefreshEvent({
    kind: 'pull-request',
    host: 'GitHub.COM',
    repository: 'Org/Repo.git',
    number: 42,
    reason: 'checks-rerun'
  });
  assert.equal(explicitPr.kind, 'pull-request');
  assert.equal(explicitPr.number, 42);
  assert.equal(explicitPr.reason, 'checks-rerun');

  // Upstream wire shape from packages/contracts/src/pullRequest.ts
  const upstreamRefEvent = parsePullRequestRefreshEvent({
    revision: 3,
    streamId: 'srv-1',
    reason: 'mutation',
    scope: {
      projectId: 'proj-1',
      projectIds: ['proj-1', 'proj-2'],
      repositories: [{ host: 'GITHUB.COM', repository: 'MyOrg/MyRepo' }],
      reference: {
        projectId: 'proj-1',
        host: 'github.com',
        repository: 'MyOrg/MyRepo',
        number: 99
      }
    }
  });
  assert.equal(upstreamRefEvent.kind, 'pull-request');
  assert.equal(upstreamRefEvent.revision, 3);
  assert.equal(upstreamRefEvent.number, 99);
  assert.equal(upstreamRefEvent.projectId, 'proj-1');
  assert.deepEqual(upstreamRefEvent.projectIds, ['proj-1', 'proj-2']);

  // Case-insensitive host/repo matching
  const target = { host: 'https://github.com/', repository: 'org/repo', number: 42, projectId: 'proj-1' };
  assert.equal(pullRequestRefreshMatchesTarget(explicitPr, target), true);
  assert.equal(pullRequestRefreshMatchesTarget(explicitPr, { ...target, number: 43 }), false);
  assert.equal(pullRequestRefreshMatchesTarget(explicitPr, { ...target, host: 'gitlab.com' }), false);
  assert.equal(pullRequestRefreshMatchesTarget(explicitPr, { ...target, repository: 'org/other' }), false);

  // List vs detail matching
  const bareList = parsePullRequestRefreshEvent({ kind: 'list', reason: 'invalidate' });
  assert.equal(pullRequestRefreshAffectsList(bareList), true);
  assert.equal(pullRequestRefreshMatchesTarget(bareList, target), false);

  const scopedPush = parsePullRequestRefreshEvent({
    revision: 4,
    reason: 'turn-pushed',
    scope: {
      projectId: 'proj-1',
      repositories: [{ host: 'GitHub.com', repository: 'ORG/REPO' }]
    }
  });
  assert.equal(scopedPush.kind, 'list');
  assert.equal(pullRequestRefreshAffectsList(scopedPush, 'proj-1'), true);
  assert.equal(pullRequestRefreshAffectsList(scopedPush, 'proj-other'), false);
  assert.equal(pullRequestRefreshMatchesTarget(scopedPush, target), true);
  assert.equal(pullRequestRefreshMatchesTarget(scopedPush, { ...target, repository: 'org/other', projectId: 'proj-2' }), false);

  // Non-push turn does not affect list (upstream pullRequestRefreshMatchesList)
  const plainTurn = parsePullRequestRefreshEvent({ revision: 5, reason: 'turn', scope: { projectId: 'proj-1' } });
  assert.equal(pullRequestRefreshAffectsList(plainTurn), false);

  // Tracker: ignores baseline revision 0, deduplicates quiet reconnect replay, widens on stream restart/gap
  const tracker = new PullRequestRefreshTracker();
  assert.equal(tracker.accept(parsePullRequestRefreshEvent(0)), undefined);
  const firstAccepted = tracker.accept({ kind: 'pull-request', revision: 1, streamId: 's1', repository: 'org/repo', number: 42 });
  assert.equal(firstAccepted.kind, 'pull-request');
  assert.equal(tracker.accept({ kind: 'pull-request', revision: 1, streamId: 's1', repository: 'org/repo', number: 42 }), undefined);
  const restarted = tracker.accept({ kind: 'pull-request', revision: 2, streamId: 's2', repository: 'org/repo', number: 42 });
  assert.equal(restarted.kind, 'all');
});

test('ReviewPanel: requests fingerprints, reuses ReviewDiffCache, reloads on headSha move (7ada8de34e8), and stops VCS watch when hidden', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/ReviewPanel.ets', import.meta.url), 'utf8');
  const body = source
    .slice(source.indexOf('@StorageProp(\'t3CodeFontSize\')'), source.indexOf('  private rowBackground('))
    .replace(/@(?:State|Prop|StorageProp|StorageLink)\s*(?:\([^)]*\))?\s*/g, '')
    .replace(/@Watch\([^)]*\)\s*/g, '');
  const navHelpers = source.slice(source.indexOf('  private currentHunk('), source.indexOf('  build() {'));
  const { ReviewPanelHarness } = await import(data(compile(`
    import {
      isRelativePathInsideFolder,
      relativeFolderPath,
      repositoryFilePath,
      threadChangedRepositories,
      threadGitRepositories
    } from ${JSON.stringify(threadRepositoriesUrl)};
    import {
      computeHunkWordDiffs,
      filterDiffTestFiles,
      orderParsedDiffFilesForReview,
      parseDiff,
      reviewCommentContext,
      selectedDiff
    } from ${JSON.stringify(r5Url)};
    import { ReviewDiffCache } from ${JSON.stringify(reviewDiffCacheUrl)};
    import { detectCodeLanguage } from ${JSON.stringify(filePreviewUrl)};
    const setPullRequestHideTestFiles = async () => {};
    export class ReviewPanelHarness {
      ${body}
      ${navHelpers}
    }
  `)));

  const panel = new ReviewPanelHarness();
  panel.cwd = '/repo';
  const previewCalls = [];
  let vcsCallback = null;
  let vcsSubCount = 0;
  let vcsUnsubCount = 0;
  let diffVersion = 1;

  panel.connection = {
    ready: true,
    canReadFiles: () => false,
    reviewDiffPreview: async (...args) => {
      previewCalls.push(args);
      return {
        incomplete: false,
        sources: [{
          id: 'working-tree',
          kind: 'working-tree',
          title: 'Working Tree',
          commitSubject: '',
          baseRef: 'HEAD',
          headRef: '',
          diff: sampleDiff('src/a.ts', 'old', 'new-' + diffVersion),
          diffHash: 'h-' + diffVersion,
          truncated: false,
          files: [{
            path: 'src/a.ts',
            previousPath: '',
            changeType: 'change',
            additions: 1,
            deletions: 1,
            fingerprint: 'fp-constant'
          }]
        }]
      };
    },
    watchVcsSummary: (_cwd, onVcs) => {
      vcsSubCount += 1;
      vcsCallback = onVcs;
      let active = true;
      return () => {
        if (active) {
          active = false;
          vcsUnsubCount += 1;
        }
      };
    }
  };

  panel.aboutToAppear();
  await wait(10);
  assert.equal(previewCalls.length, 1);
  assert.equal(previewCalls[0][5], true, 'must pass includeFileFingerprints: true');
  assert.equal(vcsSubCount, 1);
  assert.equal(vcsUnsubCount, 0);

  // Baseline VCS snapshot sets headSha = sha-a without triggering duplicate reload
  vcsCallback({
    isRepo: true, refName: 'dev', headSha: 'sha-a', insertions: 0, deletions: 0,
    files: [], filesOmitted: true, fileCount: 0, filesDigest: 'd0'
  });
  await wait(10);
  assert.equal(previewCalls.length, 1);

  // Manual reload populates cache under sha-a; subsequent reload with same fingerprint reuses exact DiffFile object
  await panel.load();
  const cachedFileRef = panel.files[0];
  diffVersion = 2;
  await panel.load();
  assert.strictEqual(panel.files[0], cachedFileRef, 'unchanged fingerprint must hit ReviewDiffCache');

  // 7ada8de34e8: HEAD moves sha-a -> sha-b with identical 0/0 totals & digest -> invalidates cache & triggers fresh load
  diffVersion = 3;
  vcsCallback({
    isRepo: true, refName: 'dev', headSha: 'sha-b', insertions: 0, deletions: 0,
    files: [], filesOmitted: true, fileCount: 0, filesDigest: 'd0'
  });
  await wait(15);
  assert.equal(previewCalls.length, 4);
  assert.notStrictEqual(panel.files[0], cachedFileRef, 'headSha change must invalidate cached DiffFile');
  assert.equal(panel.files[0].hunks[0].rows[1].text, 'new-3');

  // Backgrounding stops VCS subscription immediately; late events do not trigger reloads
  panel.foreground = false;
  panel.foregroundChanged();
  assert.equal(vcsUnsubCount, 1);
  vcsCallback({
    isRepo: true, refName: 'dev', headSha: 'sha-c', insertions: 0, deletions: 0,
    files: [], filesOmitted: true, fileCount: 0, filesDigest: 'd0'
  });
  await wait(15);
  assert.equal(previewCalls.length, 4);

  // Returning to foreground re-subscribes cleanly; aboutToDisappear cancels again
  panel.foreground = true;
  panel.foregroundChanged();
  await wait(10);
  assert.equal(vcsSubCount, 2);
  assert.equal(vcsUnsubCount, 1);
  panel.aboutToDisappear();
  assert.equal(vcsUnsubCount, 2);
});

test('PullRequestsPanel: scoped PR refreshes route detail vs debounced list and immediately stop on panelVisible=false, foreground=false, or aboutToDisappear', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
  const reads = source.slice(source.indexOf('  private alive:'), source.indexOf('  private async saveEdit()'));
  const { PanelHarness } = await import(data(compile(`
    import { configEnvironmentId, optionalRecord, record } from ${JSON.stringify(wireUrl)};
    import { allWorkflowRunNodes, groupWorkflowRuns, parseWorkflowRunsAbout, readWorkflowQuestion,
      workflowRunsAboutPayload, workflowRunState } from ${JSON.stringify(workflowsUrl)};
    import {
      parsePullRequestRefreshEvent,
      pullRequestRefreshAffectsList,
      pullRequestRefreshMatchesTarget,
      PullRequestRefreshTracker
    } from ${JSON.stringify(prRefreshUrl)};
    import { buildStackMergeHeads, canEnableStackAutoMerge, collectPullRequestStackNumbers, computeHunkWordDiffs,
      evaluatePullRequestStackScope, firstPullRequestCursor, hasPullRequestCursors, isIncompletePullRequestStack,
      isPullRequestFileViewed, isStalePullRequestHeadError, MAX_CONFIRMED_PULL_REQUEST_STACKS, mergePullRequestRows,
      normalizePullRequestCursors, orderParsedDiffFilesForReview, parseDiff, parsePullRequestStack, pinPullRequestMutation,
      pullRequestErrorDetail, pullRequestHasConflictingStackNumbers, pullRequestKnownInStack,
      pullRequestPatch, pullRequestPinMatches, pullRequestProjectChoices, pullRequestRef, pullRequestStackCacheKey,
      readConfirmedPullRequestStack, resolveDisableAutoMergeTarget, reviewCommentDraft, singlePullRequestMergeAllowed,
      tagPullRequestRows, updateConfirmedPullRequestStackCache } from ${JSON.stringify(r5Url)};
    const localPullRequestSavedViews = () => [];
    const AlertDialog = { show() {} };
    export class PanelHarness {
      foreground = true;
      panelVisible = true;
      projectId = 'proj-1';
      activeLocalId = '';
      environments = [];
      projects = [];
      connectionFor = () => undefined;
      refreshTick = 0;
      openTarget = undefined;
      onConsumeOpenTarget = () => {};
      onDetailChange = () => {};
      onStatus = () => {};
      selectedEnvLocalId = '';
      selectedProjectKey = '';
      busy = false; loading = false; rows = []; errors = [];
      filter = 'open'; query = ''; requestedQuery = ''; nextCursor = '';
      involvementFilter = 'all'; draftFilter = ''; reviewFilter = ''; checksFilter = ''; authorFilter = '';
      selected = undefined; detail = undefined; activity = undefined; tab = 'overview';
      error = ''; notice = ''; patchFiles = []; diffError = '';
      selectedFile = ''; selectedHunk = ''; lineStart = -1; lineEnd = -1;
      lineComment = ''; commenting = false; drafts = []; reviewBody = '';
      commentBody = ''; replyThread = ''; replyBody = ''; editing = false;
      editTitle = ''; editBody = ''; editDirty = false; panelMode = '';
      guide = undefined; guideBusy = false; guideError = ''; activityError = '';
      liveChecks = []; liveChecksState = '';
      viewedServerStates = {}; viewedOptimistic = {}; viewedError = '';
      stackLayers = []; stackNumber = undefined; stackBase = ''; stackFresh = false; stackCheckFailed = false; stackError = '';
      reviewedHeadSha = ''; draftsStaleHead = false;
      aboutWorkflowRuns = [];
      ${reads}
    }
  `)));

  const panel = new PanelHarness();
  panel.prRefreshDebounceMs = 20;
  let listCalls = 0;
  let detailCalls = 0;
  let checksCalls = 0;
  let subCalls = 0;
  let unsubCalls = 0;
  let scopedFlag = null;
  let emitRefresh = null;

  panel.connection = {
    ready: true,
    generationValue: () => 1,
    listPullRequests: async () => {
      listCalls += 1;
      return { rows: [], errors: [], nextCursor: '' };
    },
    pullRequestDetail: async (ref) => {
      detailCalls += 1;
      return {
        projectId: ref.projectId,
        repository: ref.repository,
        number: ref.number,
        title: 'PR #' + ref.number,
        body: '',
        headSha: 'abc1234',
        activity: {}
      };
    },
    pullRequestActivity: async () => ({ comments: [], threads: [], commits: [] }),
    pullRequestDiff: async () => ({ patch: sampleDiff('src/a.ts'), truncated: false, nextCursor: null }),
    pullRequestChecks: async () => {
      checksCalls += 1;
      return { state: 'passing', checks: [{ name: 'ci', status: 'success', description: '', url: '' }] };
    },
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined,
    watchPullRequestRefreshes: (onEvent, scoped) => {
      subCalls += 1;
      scopedFlag = scoped;
      emitRefresh = onEvent;
      let active = true;
      return () => {
        if (active) {
          active = false;
          unsubCalls += 1;
        }
      };
    }
  };

  panel.aboutToAppear();
  await wait(10);
  assert.equal(subCalls, 1);
  assert.equal(scopedFlag, true);
  assert.equal(listCalls, 1);

  // Baseline revision 0 & plain non-push turn do not refetch list
  emitRefresh(0);
  emitRefresh({ revision: 1, reason: 'turn', scope: { projectId: 'proj-1' } });
  await wait(40);
  assert.equal(listCalls, 1);

  // Burst of list-affecting events debounces into a single list reload
  emitRefresh({ revision: 2, reason: 'mutation', scope: { projectId: 'proj-1' } });
  emitRefresh({ revision: 3, reason: 'turn-pushed', scope: { projectId: 'proj-1' } });
  await wait(40);
  assert.equal(listCalls, 2);

  // Hiding panel (panelVisible = false) cancels subscription AND cancels pending debounce timer immediately
  emitRefresh({ revision: 4, reason: 'invalidate' });
  panel.panelVisible = false;
  panel.visibilityChanged();
  assert.equal(unsubCalls, 1);
  await wait(40);
  assert.equal(listCalls, 2, 'pending debounced list refresh must be cancelled on hide');

  // Re-showing panel re-subscribes; foreground = false cancels again
  panel.panelVisible = true;
  panel.visibilityChanged();
  assert.equal(subCalls, 2);
  emitRefresh({ revision: 5, reason: 'invalidate' });
  panel.foreground = false;
  panel.foregroundChanged();
  assert.equal(unsubCalls, 2);
  await wait(40);
  assert.equal(listCalls, 2, 'pending debounced list refresh must be cancelled on background');

  // Return to foreground and open PR #42 detail
  panel.foreground = true;
  panel.foregroundChanged();
  assert.equal(subCalls, 3);
  await panel.open({ host: 'github.com', projectId: 'proj-1', repository: 'Org/Repo', number: 42 });
  assert.equal(detailCalls, 1);
  assert.equal(checksCalls, 1);

  // Non-matching PR refresh does not trigger detail or checks reload
  emitRefresh({
    revision: 6,
    reason: 'mutation',
    scope: { reference: { projectId: 'proj-1', host: 'github.com', repository: 'org/repo', number: 999 } }
  });
  await wait(40);
  assert.equal(detailCalls, 1);
  assert.equal(checksCalls, 1);

  // Matching checks-rerun refreshes checks without full detail reload
  emitRefresh({
    revision: 7,
    reason: 'checks-rerun',
    scope: { reference: { projectId: 'proj-1', host: 'GITHUB.COM', repository: 'org/repo', number: 42 } }
  });
  await wait(40);
  assert.equal(detailCalls, 1);
  assert.equal(checksCalls, 2);

  // Matching mutation refreshes full detail
  emitRefresh({
    revision: 8,
    reason: 'mutation',
    scope: { reference: { projectId: 'proj-1', host: 'github.com', repository: 'ORG/REPO', number: 42 } }
  });
  await wait(40);
  assert.equal(detailCalls, 2);
  assert.equal(checksCalls, 3);

  // aboutToDisappear cancels subscription & pending detail timer immediately
  emitRefresh({ revision: 9, reason: 'invalidate' });
  panel.aboutToDisappear();
  assert.equal(unsubCalls, 3);
  await wait(40);
  assert.equal(detailCalls, 2, 'pending detail refresh must be cancelled on unmount');
});

test('Phase 2 R1 H1: ReviewPanel skips offline VCS watch without throwing and re-subscribes once on reconnect without stale generation leak', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/ReviewPanel.ets', import.meta.url), 'utf8');
  const body = source
    .slice(source.indexOf('@StorageProp(\'t3CodeFontSize\')'), source.indexOf('  private rowBackground('))
    .replace(/@(?:State|Prop|StorageProp|StorageLink)\s*(?:\([^)]*\))?\s*/g, '')
    .replace(/@Watch\([^)]*\)\s*/g, '');
  const pickRowMethod = source.slice(source.indexOf('  private pickRow('), source.indexOf('  private headerSubtitle('));
  const navHelpers = source.slice(source.indexOf('  private currentHunk('), source.indexOf('  build() {'));
  const { ReviewPanelHarness } = await import(data(compile(`
    import {
      isRelativePathInsideFolder, relativeFolderPath, repositoryFilePath,
      threadChangedRepositories, threadGitRepositories
    } from ${JSON.stringify(threadRepositoriesUrl)};
    import {
      computeHunkWordDiffs, filterDiffTestFiles, orderParsedDiffFilesForReview,
      parseDiff, reviewCommentContext, selectedDiff
    } from ${JSON.stringify(r5Url)};
    import { ReviewDiffCache } from ${JSON.stringify(reviewDiffCacheUrl)};
    const setPullRequestHideTestFiles = async () => {};
    export class ReviewPanelHarness {
      ${body}
      ${pickRowMethod}
      ${navHelpers}
    }
  `)));

  const panel = new ReviewPanelHarness();
  panel.cwd = '/repo';
  let ready = false;
  let generation = 1;
  let subCalls = 0;
  let unsubCalls = 0;
  const callbacksByGen = new Map();
  let previewCalls = 0;

  panel.connection = {
    get ready() { return ready; },
    generationValue: () => generation,
    canReadFiles: () => false,
    reviewDiffPreview: async () => {
      previewCalls += 1;
      if (!ready) throw new Error('请先连接服务器');
      return {
        incomplete: false,
        sources: [{
          id: 'working-tree', kind: 'working-tree', title: 'Working Tree',
          commitSubject: '', baseRef: 'HEAD', headRef: '',
          diff: sampleDiff('src/a.ts', 'old', 'new'), diffHash: 'h1', truncated: false,
          files: [{ path: 'src/a.ts', additions: 1, deletions: 1, fingerprint: 'fp-1' }]
        }]
      };
    },
    watchVcsSummary: (_cwd, cb) => {
      if (!ready) throw new Error('请先连接服务器');
      subCalls += 1;
      const g = generation;
      callbacksByGen.set(g, cb);
      return () => { unsubCalls += 1; };
    }
  };

  // Offline mount & foreground resume must NOT throw synchronously
  assert.doesNotThrow(() => panel.aboutToAppear());
  assert.equal(subCalls, 0);
  panel.foreground = false;
  panel.foregroundChanged();
  panel.foreground = true;
  assert.doesNotThrow(() => panel.foregroundChanged());
  assert.equal(subCalls, 0);

  // Reconnect at gen 2 -> connectionStateChanged subscribes once
  ready = true;
  generation = 2;
  panel.connectionKey = '1:2';
  panel.connectionStateChanged();
  await wait(15);
  assert.equal(subCalls, 1);
  assert.equal(unsubCalls, 0);

  // Reconnect at gen 3 -> evicts gen 2 slot and subscribes once for gen 3; stale gen 2 callback ignored
  generation = 3;
  panel.connectionKey = '1:3';
  panel.connectionStateChanged();
  await wait(15);
  assert.equal(subCalls, 2);
  assert.equal(unsubCalls, 1);
  const beforeStale = previewCalls;
  callbacksByGen.get(2)({
    isRepo: true, refName: 'main', headSha: 'stale-sha', filesOmitted: true, fileCount: 1, filesDigest: 'd-stale',
    files: [], insertions: 1, deletions: 0
  });
  await wait(15);
  assert.equal(previewCalls, beforeStale, 'stale generation VCS callback must be ignored');
  // Verify Index.ets binds ReviewPanel.connectionKey to reactive @State scheduledConnectionKey (H1)
  const indexSource = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.match(indexSource, /@State\s+scheduledConnectionKey:\s*string/);
  assert.match(indexSource, /ReviewPanel\(\{\s*connection:\s*client,\s*\n\s*connectionKey:\s*this\.scheduledConnectionKey,/);
  assert.match(indexSource, /this\.scheduledConnectionKey\s*=\s*this\.selectedLocalId\s*\+\s*':'\s*\+\s*client\.generationValue\(\)\s*\+\s*':'\s*\+\s*\n?\s*String\(client\.ready\)/);
  panel.aboutToDisappear();
  assert.equal(unsubCalls, 2);
});

test('Phase 2 R1 H2: ReviewPanel auto-refresh guards shrunk hunks, changed lines, and removed files while preserving unsaved comment drafts', async () => {
  const r5 = await import(r5Url);
  const source = await readFile(new URL('../entry/src/main/ets/components/ReviewPanel.ets', import.meta.url), 'utf8');
  const body = source
    .slice(source.indexOf('@StorageProp(\'t3CodeFontSize\')'), source.indexOf('  private rowBackground('))
    .replace(/@(?:State|Prop|StorageProp|StorageLink)\s*(?:\([^)]*\))?\s*/g, '')
    .replace(/@Watch\([^)]*\)\s*/g, '');
  const pickRowMethod = source.slice(source.indexOf('  private pickRow('), source.indexOf('  private headerSubtitle('));
  const navHelpers = source.slice(source.indexOf('  private currentHunk('), source.indexOf('  build() {'));
  const { ReviewPanelHarness } = await import(data(compile(`
    import {
      isRelativePathInsideFolder, relativeFolderPath, repositoryFilePath,
      threadChangedRepositories, threadGitRepositories
    } from ${JSON.stringify(threadRepositoriesUrl)};
    import {
      computeHunkWordDiffs, filterDiffTestFiles, orderParsedDiffFilesForReview,
      parseDiff, reviewCommentContext, selectedDiff
    } from ${JSON.stringify(r5Url)};
    import { ReviewDiffCache } from ${JSON.stringify(reviewDiffCacheUrl)};
    const setPullRequestHideTestFiles = async () => {};
    export class ReviewPanelHarness {
      ${body}
      ${pickRowMethod}
      ${navHelpers}
    }
  `)));

  const sixLineDiff = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,6 +1,6 @@',
    ' a',
    ' b',
    ' c',
    ' d',
    ' e',
    '+f'
  ].join('\n');
  const fourLineDiff = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,6 +1,6 @@',
    ' a',
    ' b',
    ' c',
    '+d2'
  ].join('\n');
  const changedLineDiff = sixLineDiff.replace('+f', '+g');

  // Direct R5.selectedDiff out-of-bounds protection
  const parsedFour = r5.parseDiff(fourLineDiff)[0];
  assert.throws(() => r5.selectedDiff(parsedFour, parsedFour.hunks[0], 5, 5), /超出当前 Diff 范围/);

  let activeDiff = sixLineDiff;
  let activeFp = 'fp-six';
  const composed = [];
  const panel = new ReviewPanelHarness();
  panel.cwd = '/repo';
  panel.onCompose = (ctx) => { composed.push(ctx); return true; };
  panel.connection = {
    ready: true,
    generationValue: () => 1,
    canReadFiles: () => false,
    watchVcsSummary: () => () => {},
    reviewDiffPreview: async () => ({
      incomplete: false,
      sources: [{
        id: 'working-tree', kind: 'working-tree', title: 'Working Tree',
        commitSubject: '', baseRef: 'HEAD', headRef: '',
        diff: activeDiff, diffHash: activeFp, truncated: false,
        files: activeDiff ? [{ path: 'src/a.ts', additions: 1, deletions: 0, fingerprint: activeFp }] : []
      }]
    })
  };

  // Scenario 1: hunk shrinks from 6 rows to 4 rows while row 5 selected with draft
  await panel.load(false);
  panel.selectedPath = 'src/a.ts';
  panel.pickRow(panel.currentEntry().file.hunks[0], 5);
  panel.openCommentEditor();
  panel.comment = 'Discuss f';
  const draftId1 = panel.pendingCommentId;

  activeDiff = fourLineDiff;
  activeFp = 'fp-four';
  await panel.load(true);
  assert.equal(panel.start, -1, 'stale out-of-range selection must be cleared');
  assert.equal(panel.diffSelection(panel.currentEntry().file.hunks[0]), undefined);
  assert.equal(panel.comment, 'Discuss f', 'unsaved comment draft must be preserved');
  assert.equal(panel.pendingCommentId, draftId1);
  assert.equal(panel.commenting, true);

  // Scenario 2: same path and line count, content +f -> +g
  activeDiff = sixLineDiff;
  activeFp = 'fp-six-2';
  await panel.load(false);
  panel.selectedPath = 'src/a.ts';
  panel.pickRow(panel.currentEntry().file.hunks[0], 5);
  panel.openCommentEditor();
  panel.comment = 'Discuss f';
  const draftId2 = panel.pendingCommentId;

  activeDiff = changedLineDiff;
  activeFp = 'fp-six-g';
  await panel.load(true);
  assert.equal(panel.start, -1, 'changed line content must invalidate selection');
  await panel.submitComment(panel.currentEntry().file.hunks[0]);
  assert.equal(composed.length, 0, 'must never compose comment against changed +g context');
  assert.equal(panel.comment, 'Discuss f');
  assert.equal(panel.pendingCommentId, draftId2);

  // Scenario 3: selected file disappears from diff -> draft & pendingCommentId preserved
  activeDiff = '';
  activeFp = 'fp-empty';
  await panel.load(true);
  assert.equal(panel.selectedPath, '');
  assert.equal(panel.comment, 'Discuss f', 'disappeared file must not wipe unsaved comment');
  assert.equal(panel.pendingCommentId, draftId2);
  assert.equal(panel.commenting, true);

  // Scenario 4 (R2 H2): switching a.ts -> b.ts while load(true) is pending must validate b.ts against b.ts's own snapshot
  const makeTwoFileDiff = (aLine, bLine) => [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,2 +1,2 @@',
    ' const x = 1;',
    aLine,
    'diff --git a/src/b.ts b/src/b.ts',
    '--- a/src/b.ts',
    '+++ b/src/b.ts',
    '@@ -1,2 +1,2 @@',
    ' const y = 1;',
    bLine
  ].join('\n');
  let holdPreview = false;
  let releasePreview = null;
  let nextTwoDiff = makeTwoFileDiff('+return true;', '+return false;');
  let nextTwoStats = [
    { path: 'src/a.ts', additions: 1, deletions: 0, fingerprint: 'fp-A' },
    { path: 'src/b.ts', additions: 1, deletions: 0, fingerprint: 'fp-B-OLD' }
  ];
  panel.connection.reviewDiffPreview = async () => {
    if (holdPreview) {
      await new Promise((r) => { releasePreview = r; });
    }
    return {
      incomplete: false,
      sources: [{
        id: 'working-tree', kind: 'working-tree', title: 'Working Tree',
        commitSubject: '', baseRef: 'HEAD', headRef: '',
        diff: nextTwoDiff, diffHash: nextTwoStats[1].fingerprint, truncated: false,
        files: nextTwoStats
      }]
    };
  };
  await panel.load(false);
  panel.selectedPath = 'src/a.ts';
  panel.pickRow(panel.currentEntry().file.hunks[0], 1); // +return true; in a.ts

  // Start auto-refresh and hold response
  holdPreview = true;
  nextTwoDiff = makeTwoFileDiff('+return true;', '+return true;'); // b.ts changed +return false -> +return true
  nextTwoStats = [
    { path: 'src/a.ts', additions: 1, deletions: 0, fingerprint: 'fp-A' },
    { path: 'src/b.ts', additions: 1, deletions: 0, fingerprint: 'fp-B-NEW' }
  ];
  const pendingLoad = panel.load(true);
  await wait(10);

  // Switch to b.ts during pending refresh, pick +return false;, type comment
  panel.selectedPath = 'src/b.ts';
  panel.clearCommentDraft();
  panel.pickRow(panel.currentEntry().file.hunks[0], 1);
  panel.openCommentEditor();
  panel.comment = 'Why return false?';

  // Resolve refresh -> b.ts changed from fp-B-OLD (+return false;) to fp-B-NEW (+return true;)
  releasePreview();
  await pendingLoad;
  assert.equal(panel.start, -1, 'b.ts selection must be invalidated using b.ts live snapshot, not stale a.ts snapshot');
  await panel.submitComment(panel.currentEntry().file.hunks[0]);
  assert.equal(composed.length, 0, 'must never compose comment for b.ts against mutated +return true; line');
  assert.equal(panel.comment, 'Why return false?', 'unsaved b.ts comment draft must be preserved');
  panel.aboutToDisappear();
});

test('Phase 2 R1 H3: PullRequestsPanel auto-refresh preserves editTitle/editBody (both pre-existing and mid-flight edits) while retaining headSha drift check', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
  const reads = source.slice(source.indexOf('  private alive:'), source.indexOf('  private async saveEdit()'));
  const { PanelHarness } = await import(data(compile(`
    import { configEnvironmentId, optionalRecord, record } from ${JSON.stringify(wireUrl)};
    import { allWorkflowRunNodes, groupWorkflowRuns, parseWorkflowRunsAbout, readWorkflowQuestion,
      workflowRunsAboutPayload, workflowRunState } from ${JSON.stringify(workflowsUrl)};
    import {
      parsePullRequestRefreshEvent, pullRequestRefreshAffectsList,
      pullRequestRefreshMatchesTarget, PullRequestRefreshTracker
    } from ${JSON.stringify(prRefreshUrl)};
    import { buildStackMergeHeads, canEnableStackAutoMerge, collectPullRequestStackNumbers, computeHunkWordDiffs,
      evaluatePullRequestStackScope, firstPullRequestCursor, hasPullRequestCursors, isIncompletePullRequestStack,
      isPullRequestFileViewed, isStalePullRequestHeadError, MAX_CONFIRMED_PULL_REQUEST_STACKS, mergePullRequestRows,
      normalizePullRequestCursors, orderParsedDiffFilesForReview, parseDiff, parsePullRequestStack, pinPullRequestMutation,
      pullRequestErrorDetail, pullRequestHasConflictingStackNumbers, pullRequestKnownInStack,
      pullRequestPatch, pullRequestPinMatches, pullRequestProjectChoices, pullRequestRef, pullRequestStackCacheKey,
      readConfirmedPullRequestStack, resolveDisableAutoMergeTarget, reviewCommentDraft, singlePullRequestMergeAllowed,
      tagPullRequestRows, updateConfirmedPullRequestStackCache } from ${JSON.stringify(r5Url)};
    const localPullRequestSavedViews = () => [];
    const AlertDialog = { show() {} };
    export class PanelHarness {
      foreground = true; panelVisible = true; projectId = 'proj-1'; activeLocalId = '';
      environments = []; projects = []; connectionFor = () => undefined;
      refreshTick = 0; openTarget = undefined;
      onConsumeOpenTarget = () => {}; onDetailChange = () => {}; onStatus = () => {};
      selectedEnvLocalId = ''; selectedProjectKey = '';
      busy = false; loading = false; rows = []; errors = [];
      filter = 'open'; query = ''; requestedQuery = ''; nextCursor = '';
      involvementFilter = 'all'; draftFilter = ''; reviewFilter = ''; checksFilter = ''; authorFilter = '';
      selected = undefined; detail = undefined; activity = undefined; tab = 'overview';
      error = ''; notice = ''; patchFiles = []; diffError = '';
      selectedFile = ''; selectedHunk = ''; lineStart = -1; lineEnd = -1;
      lineComment = ''; commenting = false; drafts = []; draftsHeadSha = ''; reviewBody = '';
      commentBody = ''; replyThread = ''; replyBody = ''; editing = false;
      editTitle = ''; editBody = ''; editDirty = false; panelMode = '';
      guide = undefined; guideBusy = false; guideError = ''; activityError = '';
      liveChecks = []; liveChecksState = '';
      viewedServerStates = {}; viewedOptimistic = {}; viewedError = '';
      stackLayers = []; stackNumber = undefined; stackBase = ''; stackFresh = false; stackCheckFailed = false; stackError = '';
      reviewedHeadSha = ''; draftsStaleHead = false; aboutWorkflowRuns = [];
      ${reads}
    }
  `)));

  const panel = new PanelHarness();
  panel.prRefreshDebounceMs = 15;
  let emitRefresh = null;
  let serverHead = 'sha-1';
  let releaseMidFlight = null;
  let holdDetail = false;

  panel.connection = {
    ready: true,
    generationValue: () => 1,
    pullRequestDetail: async (ref) => {
      if (holdDetail) {
        await new Promise((r) => { releaseMidFlight = r; });
      }
      return {
        projectId: ref.projectId, repository: ref.repository, number: ref.number,
        title: 'PR #42', body: '', headSha: serverHead, activity: {}
      };
    },
    pullRequestActivity: async () => ({ comments: [], threads: [], commits: [] }),
    pullRequestDiff: async () => ({ patch: '', truncated: false, nextCursor: null }),
    pullRequestChecks: async () => ({ state: 'passing', checks: [] }),
    pullRequestReviewGuide: async () => undefined,
    watchPullRequestRefreshes: (cb) => { emitRefresh = cb; return () => {}; }
  };

  panel.aboutToAppear();
  await panel.open({ host: 'github.com', projectId: 'proj-1', repository: 'org/repo', number: 42 });
  assert.equal(panel.editTitle, 'PR #42');

  // Case 1: editing=true before auto-refresh fires -> local title/body preserved AND headSha drift detected
  panel.editing = true;
  panel.editTitle = 'LocalTitle';
  panel.editBody = 'UnsavedInput';
  panel.editDirty = true;
  panel.drafts = [{ id: 'd1' }];
  panel.draftsHeadSha = 'sha-1';
  serverHead = 'sha-2';
  emitRefresh({
    revision: 1, reason: 'mutation',
    scope: { reference: { projectId: 'proj-1', host: 'github.com', repository: 'org/repo', number: 42 } }
  });
  await wait(40);
  assert.equal(panel.editing, true);
  assert.equal(panel.editTitle, 'LocalTitle');
  assert.equal(panel.editBody, 'UnsavedInput');
  assert.equal(panel.reviewedHeadSha, 'sha-2');
  assert.equal(panel.draftsStaleHead, true, 'headSha drift check must still run during edit-preserving refresh');

  // Case 2: user enters edit mode & types AFTER auto-refresh started -> mid-flight local edits preserved
  panel.editing = false;
  panel.editDirty = false;
  panel.editTitle = 'PR #42';
  panel.editBody = '';
  holdDetail = true;
  serverHead = 'sha-3';
  const refreshPromise = panel.open(panel.selected, panel.detailConnection, undefined, true);
  await wait(10);
  panel.editing = true;
  panel.editDirty = true;
  panel.editTitle = 'MidFlightTitle';
  panel.editBody = 'MidFlightBody';
  releaseMidFlight();
  await refreshPromise;
  assert.equal(panel.editTitle, 'MidFlightTitle');
  assert.equal(panel.editBody, 'MidFlightBody');
  assert.equal(panel.reviewedHeadSha, 'sha-3');

  // Case 3 (R2 N1): while auto-refresh detail returns new sha-4 and pullRequestDiff is STILL pending,
  // old patchFiles must be cleared and addLineDraft must refuse to bind old diff lines to sha-4.
  holdDetail = false;
  let holdDiff = false;
  let releaseDiff = null;
  let activePrPatch = [
    'diff --git a/src/c.ts b/src/c.ts',
    '--- a/src/c.ts',
    '+++ b/src/c.ts',
    '@@ -1,1 +1,1 @@',
    '+dangerousCall();'
  ].join('\n');
  panel.connection.pullRequestDiff = async () => {
    if (holdDiff) {
      await new Promise((r) => { releaseDiff = r; });
    }
    return { patch: activePrPatch, truncated: false, nextCursor: null };
  };
  await panel.open(panel.selected, panel.detailConnection, undefined, false);
  assert.equal(panel.patchFiles.length, 1);
  const oldHunk = panel.patchFiles[0].hunks[0];
  panel.selectedFile = 'src/c.ts';
  panel.editing = true;
  panel.editDirty = true;
  panel.editTitle = 'KeepTitleDuringDiffLoad';
  panel.editBody = 'KeepBodyDuringDiffLoad';

  // Trigger auto-refresh to sha-4 with diff held pending
  serverHead = 'sha-4';
  holdDiff = true;
  activePrPatch = activePrPatch.replace('+dangerousCall();', '+unrelatedCall();');
  const pendingAuto = panel.open(panel.selected, panel.detailConnection, undefined, true);
  await wait(15);
  // Detail arrived (reviewedHeadSha = sha-4), diff still pending
  assert.equal(panel.reviewedHeadSha, 'sha-4');
  assert.equal(panel.patchFiles.length, 0, 'old patchFiles must be cleared before new diff arrives');
  assert.equal(panel.selectedFile, '', 'old selectedFile must be cleared before new diff arrives');
  panel.lineStart = 0;
  panel.lineEnd = 0;
  panel.lineComment = 'Reviewing dangerousCall';
  panel.drafts = [];
  panel.addLineDraft(oldHunk);
  assert.equal(panel.drafts.length, 0, 'must refuse adding line draft against old hunk while new diff is in flight');
  assert.equal(panel.editTitle, 'KeepTitleDuringDiffLoad', 'title edit stays preserved during auto-refresh');
  assert.equal(panel.editBody, 'KeepBodyDuringDiffLoad', 'body edit stays preserved during auto-refresh');

  releaseDiff();
  await pendingAuto;
  assert.equal(panel.patchFiles.length, 1);
  assert.equal(panel.editTitle, 'KeepTitleDuringDiffLoad');
  assert.equal(panel.editBody, 'KeepBodyDuringDiffLoad');
  panel.aboutToDisappear();
});
