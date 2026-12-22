import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, r5Url, threadRepositoriesUrl } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const prRefreshSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/PullRequestRefresh.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const prRefreshUrl = data(compile(prRefreshSource));
const workflowsSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const workflowsUrl = data(compile(workflowsSource));

const R5 = await import(r5Url);
const TR = await import(threadRepositoriesUrl);
const Wire = await import(wireUrl);

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// 1. PR Merge Queue, Approval Advisory, Review Decision, Removal, Stack & Timestamps
// ---------------------------------------------------------------------------

test('Phase 5 PR: mergeQueue parsing, prHasAutoMergeOrQueue, badge labels/tones, and stack auto-merge gating', () => {
  assert.equal(R5.parsePullRequestMergeQueue(undefined), undefined);
  assert.equal(R5.parsePullRequestMergeQueue(null), undefined);
  assert.equal(R5.parsePullRequestMergeQueue({}), undefined);
  assert.equal(R5.parsePullRequestMergeQueue({ position: -1 }), undefined);

  const states = [
    ['queued', 1, '合并队列中 #1', 'info'],
    ['awaiting-checks', 2, '队列等待检查 #2', 'info'],
    ['mergeable', 0, '队列可合并 #0', 'success'],
    ['unmergeable', 4, '队列不可合并 #4', 'danger'],
    ['locked', 3, '队列已锁定 #3', 'warning'],
    ['future-state', null, '合并队列 · future-state', 'info']
  ];
  for (const [state, position, expectedLabel, expectedTone] of states) {
    const parsed = R5.parsePullRequestMergeQueue({ state, position });
    assert.deepEqual(parsed, { state, position });
    assert.equal(R5.mergeQueueBadgeLabel(parsed), expectedLabel);
    assert.equal(R5.mergeQueueBadgeTone(parsed), expectedTone);
    assert.equal(R5.prHasAutoMergeOrQueue({ autoMergeEnabled: false, mergeQueue: parsed }), true);
  }

  assert.equal(R5.prHasAutoMergeOrQueue(undefined), false);
  assert.equal(R5.prHasAutoMergeOrQueue({ autoMergeEnabled: false }), false);
  assert.equal(R5.prHasAutoMergeOrQueue({ autoMergeEnabled: true }), true);
  assert.equal(R5.prHasAutoMergeOrQueue({ mergeQueue: { position: 2 } }), true);
  assert.equal(R5.mergeQueueBadgeLabel({ position: 2 }), '合并队列 #2');

  const summary = R5.pullRequestSummary({
    provider: 'github',
    projectId: 'p1',
    repository: 'org/repo',
    number: 101,
    title: 'Queue test',
    url: 'https://github.com/org/repo/pull/101',
    state: 'open',
    isDraft: false,
    headBranch: 'feat/q',
    baseBranch: 'main',
    updatedAt: '2026-12-22T01:00:00Z',
    author: { login: 'alice', name: 'Alice', avatarUrl: null },
    reviewDecision: 'APPROVED',
    mergeQueue: { state: 'awaiting-checks', position: 2 },
    pushedAt: '2026-12-22T00:55:00Z',
    stoppedAt: '2026-12-22T00:59:00Z'
  });
  assert.deepEqual(summary.mergeQueue, { state: 'awaiting-checks', position: 2 });
  assert.equal(summary.reviewDecision, 'approved');
  assert.equal(summary.pushedAt, '2026-12-22T00:55:00Z');
  assert.equal(summary.stoppedAt, '2026-12-22T00:59:00Z');
  assert.equal(R5.prHasAutoMergeOrQueue(summary), true);

  const detail = R5.pullRequestDetail({
    number: 101,
    title: 'Queue test',
    body: 'desc',
    url: 'https://github.com/org/repo/pull/101',
    state: 'open',
    isDraft: false,
    repository: 'org/repo',
    projectId: 'p1',
    headBranch: 'feat/q',
    baseBranch: 'main',
    additions: 10,
    deletions: 2,
    changedFiles: 1,
    mergeability: 'mergeable',
    headSha: 'abc1234',
    capabilities: {
      mergeMethods: ['squash'],
      stacks: true,
      stackActions: true,
      stackAutoMerge: true,
      review: { inlineComment: true, verdicts: ['approve', 'comment'] }
    },
    viewerPermissions: {
      actions: ['merge', 'enable-auto-merge', 'disable-auto-merge'],
      comment: true,
      resolve: true,
      verdicts: ['approve', 'comment'],
      requestReviewers: true
    },
    autoMergeEnabled: false,
    mergeQueue: { state: 'queued', position: 1 }
  });
  assert.deepEqual(detail.mergeQueue, { state: 'queued', position: 1 });
  assert.equal(R5.prHasAutoMergeOrQueue(detail), true);
  // Active mergeQueue counts as auto-merge, so stack auto-merge cannot be enabled again
  assert.equal(
    R5.canEnableStackAutoMerge(
      detail,
      7,
      [{ number: 101, title: 'Queue test', state: 'open', headSha: 'abc1234', mergeable: 'mergeable', position: 1 }],
      true
    ),
    false
  );
});

test('Phase 5 PR: approvalAdvisory, reviewDecision, mergeQueueRemoval, stack-dismissed, and pushedAt/stoppedAt parsing', () => {
  const detail = R5.pullRequestDetail({
    number: 202,
    title: 'Advisory & removal',
    body: 'Body',
    url: 'https://github.com/org/repo/pull/202',
    state: 'open',
    isDraft: false,
    repository: 'org/repo',
    projectId: 'p1',
    headBranch: 'feat/review',
    baseBranch: 'main',
    additions: 5,
    deletions: 1,
    changedFiles: 2,
    mergeability: 'mergeable',
    headSha: 'def5678',
    reviewDecision: 'CHANGES_REQUESTED',
    mergeQueueRemoval: {
      id: 'rm-1',
      removedAt: '2026-12-22T02:10:00Z',
      reason: 'CI checks failed in merge group'
    },
    source: 'stack-dismissed',
    stackDismissedAt: '2026-12-22T02:11:00Z',
    pushedAt: '2026-12-22T02:00:00Z',
    stoppedAt: '2026-12-22T02:12:00Z',
    capabilities: { mergeMethods: ['squash'], review: { inlineComment: true, verdicts: ['approve', 'request-changes', 'comment'] } },
    viewerPermissions: {
      actions: ['merge'],
      comment: true,
      resolve: true,
      verdicts: ['approve', 'request-changes', 'comment'],
      requestReviewers: false,
      approvalAdvisory: true
    },
    checks: [
      {
        name: 'unit-tests',
        status: 'failure',
        description: 'failed',
        url: 'https://ci.example/1',
        required: true,
        pushedAt: '2026-12-22T02:00:00Z',
        stoppedAt: '2026-12-22T02:05:00Z'
      }
    ],
    commits: [
      { oid: 'def5678', messageHeadline: 'fix: race', committedDate: '2026-12-22T01:59:00Z', pushedAt: '2026-12-22T02:00:00Z' }
    ],
    reviewThreads: [
      { id: 't1', path: 'src/a.ts', isResolved: true, comments: [{ id: 'tc1', author: { login: 'bob' }, body: 'done' }] }
    ]
  });

  assert.equal(detail.reviewDecision, 'changes-requested');
  assert.equal(R5.reviewDecisionLabel(detail.reviewDecision), '需修改');
  assert.equal(R5.reviewDecisionTone(detail.reviewDecision), 'danger');
  assert.equal(R5.reviewDecisionLabel('REVIEW_REQUIRED'), '待评审');
  assert.equal(R5.reviewDecisionTone('review-required'), 'warning');
  assert.equal(R5.reviewDecisionLabel('approved'), '已批准');
  assert.equal(R5.reviewDecisionTone('APPROVED'), 'success');

  assert.equal(detail.approvalAdvisory, true);
  assert.equal(detail.viewerPermissions.approvalAdvisory, true);
  assert.match(R5.pullRequestApprovalAdvisoryNotice(detail), /仅作参考/);

  // String form of approvalAdvisory preserves custom text
  const customAdvisory = R5.pullRequestDetail({
    number: 203, title: 'T', body: '', url: 'u', state: 'open', isDraft: false,
    repository: 'org/repo', projectId: 'p1', headBranch: 'h', baseBranch: 'main',
    additions: 0, deletions: 0, changedFiles: 0,
    viewerPermissions: { actions: [], comment: true, resolve: false, verdicts: ['approve'], requestReviewers: false, approvalAdvisory: '仅写权限成员的批准计入必需评审' }
  });
  assert.equal(customAdvisory.approvalAdvisory, true);
  assert.equal(R5.pullRequestApprovalAdvisoryNotice(customAdvisory), '仅写权限成员的批准计入必需评审');

  assert.deepEqual(detail.mergeQueueRemoval, {
    id: 'rm-1',
    removedAt: '2026-12-22T02:10:00Z',
    reason: 'CI checks failed in merge group'
  });
  assert.match(R5.mergeQueueRemovalMessage(detail.mergeQueueRemoval), /已移出合并队列.*CI checks failed/);

  assert.equal(detail.stackDismissed, true);
  assert.equal(detail.stackDismissedAt, '2026-12-22T02:11:00Z');
  assert.equal(detail.pushedAt, '2026-12-22T02:00:00Z');
  assert.equal(detail.stoppedAt, '2026-12-22T02:12:00Z');
  assert.equal(detail.checks[0].required, true);
  assert.equal(detail.checks[0].pushedAt, '2026-12-22T02:00:00Z');
  assert.equal(detail.checks[0].stoppedAt, '2026-12-22T02:05:00Z');
  assert.equal(detail.activity.commits[0].sha, 'def5678');
  assert.equal(detail.activity.commits[0].subject, 'fix: race');
  assert.equal(detail.activity.commits[0].pushedAt, '2026-12-22T02:00:00Z');
  assert.equal(detail.activity.threads[0].resolved, true);

  // PullRequestChecks parser preserves pushedAt/stoppedAt/required
  const checks = R5.pullRequestChecks({
    state: 'failing',
    pushedAt: '2026-12-22T02:00:00Z',
    stoppedAt: '2026-12-22T02:06:00Z',
    workflowApprovalsRequired: 1,
    checks: [{ name: 'build', status: 'failure', description: '', url: '', required: true, stoppedAt: '2026-12-22T02:05:00Z' }]
  });
  assert.equal(checks.workflowApprovalsRequired, 1);
  assert.equal(checks.pushedAt, '2026-12-22T02:00:00Z');
  assert.equal(checks.stoppedAt, '2026-12-22T02:06:00Z');
  assert.equal(checks.checks[0].stoppedAt, '2026-12-22T02:05:00Z');

  // pullRequestRows + tagPullRequestRows preserve mergeQueue, normalized reviewDecision, pushedAt, stoppedAt, stackDismissed
  const parsedRows = R5.pullRequestRows({
    entries: [{
      provider: 'github', host: 'github.com', projectId: 'p1', projectTitle: 'Repo',
      repository: 'org/repo', number: 202, title: 'Row', url: 'https://github.com/org/repo/pull/202',
      author: { login: 'alice' }, headBranch: 'feat', baseBranch: 'main', state: 'open', isDraft: false,
      additions: 1, deletions: 0, updatedAt: '2026-12-22T02:00:00Z',
      reviewDecision: 'REVIEW_REQUIRED',
      mergeQueue: { state: 'queued', position: 3 },
      pushedAt: '2026-12-22T01:55:00Z',
      source: 'stack-dismissed',
      labels: []
    }],
    errors: [],
    providers: [],
    truncated: false
  });
  assert.equal(parsedRows.rows[0].reviewDecision, 'review-required');
  assert.deepEqual(parsedRows.rows[0].mergeQueue, { state: 'queued', position: 3 });
  assert.equal(parsedRows.rows[0].stackDismissed, true);
  assert.equal(parsedRows.rows[0].pushedAt, '2026-12-22T01:55:00Z');
  const tagged = R5.tagPullRequestRows(parsedRows.rows, 'loc-1', 'Mac');
  assert.deepEqual(tagged[0].mergeQueue, { state: 'queued', position: 3 });
  assert.equal(tagged[0].stackDismissed, true);

  // linkedPullRequests handles stack-dismissed, watch.stoppedAt, pushedAt, mergeQueue
  const links = R5.linkedPullRequests({
    pullRequests: [
      {
        host: 'github.com', repository: 'org/repo', number: 10, url: 'u10', source: 'stack',
        snapshot: { state: 'open', title: 'Active', headBranch: 'b1', baseBranch: 'main', mergeQueue: { state: 'queued', position: 1 }, pushedAt: '2026-12-22T03:00:00Z' },
        watch: { checksPending: true }
      },
      {
        host: 'github.com', repository: 'org/repo', number: 11, url: 'u11', source: 'stack-dismissed',
        snapshot: { state: 'open', title: 'Dismissed', headBranch: 'b2', baseBranch: 'b1' },
        watch: { checksPending: true }
      },
      {
        host: 'github.com', repository: 'org/repo', number: 12, url: 'u12', source: 'manual',
        snapshot: { state: 'open', title: 'Stopped watch', headBranch: 'b3', baseBranch: 'main' },
        watch: { checksPending: false, stoppedAt: '2026-12-22T03:05:00Z' }
      }
    ]
  });
  assert.equal(links[0].watching, true);
  assert.deepEqual(links[0].mergeQueue, { state: 'queued', position: 1 });
  assert.equal(links[0].pushedAt, '2026-12-22T03:00:00Z');
  assert.equal(links[1].stackDismissed, true);
  assert.equal(links[1].watching, false);
  assert.equal(links[2].watching, false);
  assert.equal(links[2].stoppedAt, '2026-12-22T03:05:00Z');
  assert.deepEqual(R5.visibleLinkedPullRequests(links).map((l) => l.number), [10, 12]);
});

// ---------------------------------------------------------------------------
// 2. PullRequestsPanel Concurrent Reaction Guard & Phase 5 UI Helpers
// ---------------------------------------------------------------------------

async function createPrPanelHarness() {
  const source = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
  const methods = source
    .slice(source.indexOf('  private alive:'), source.indexOf('  @Builder\n  scopeFilterSheet()'))
    .replace(/\bprivate\s+/g, '');
  const dialogs = [];
  const { PrPanelHarness } = await import(data(compile(`
    import { configEnvironmentId, optionalRecord, record, text } from ${JSON.stringify(wireUrl)};
    import { allWorkflowRunNodes, groupWorkflowRuns, parseWorkflowRunsAbout, readWorkflowQuestion,
      workflowRunsAboutPayload, workflowRunState } from ${JSON.stringify(workflowsUrl)};
    import {
      parsePullRequestRefreshEvent, pullRequestRefreshAffectsList,
      pullRequestRefreshMatchesTarget, PullRequestRefreshTracker
    } from ${JSON.stringify(prRefreshUrl)};
    import {
      buildStackMergeHeads, canEnableStackAutoMerge, collectPullRequestStackNumbers, computeHunkWordDiffs,
      evaluatePullRequestStackScope, firstPullRequestCursor, hasPullRequestCursors, isIncompletePullRequestStack,
      isPullRequestFileViewed, isStalePullRequestHeadError, MAX_CONFIRMED_PULL_REQUEST_STACKS, mergePullRequestRows,
      mergeQueueBadgeLabel, mergeQueueBadgeTone, mergeQueueRemovalMessage, normalizePullRequestCursors,
      orderParsedDiffFilesForReview, parseDiff, parsePullRequestStack, pinPullRequestMutation, prHasAutoMergeOrQueue,
      pullRequestApprovalAdvisoryNotice, pullRequestErrorDetail, pullRequestHasConflictingStackNumbers,
      pullRequestKnownInStack, pullRequestPatch, pullRequestPinMatches, pullRequestProjectChoices,
      pullRequestReactionTargetKey, pullRequestRef, pullRequestSavedViewSignature, pullRequestStackCacheKey,
      readConfirmedPullRequestStack, resolveDisableAutoMergeTarget, reviewCommentDraft, reviewDecisionLabel,
      reviewDecisionTone, singlePullRequestMergeAllowed, tagPullRequestRows, updateConfirmedPullRequestStackCache
    } from ${JSON.stringify(r5Url)};
    const localPullRequestSavedViews = () => [];
    const savePullRequestSavedView = async () => [];
    const deletePullRequestSavedView = async () => [];
    const AlertDialog = { show(opts) { globalThis.__phase5PrDialogs.push(opts); } };
    export class PrPanelHarness {
      foreground = true; panelVisible = true; projectId = 'proj-1'; activeLocalId = '';
      environments = []; projects = []; connectionFor = () => undefined;
      refreshTick = 0; openTarget = undefined;
      onConsumeOpenTarget = () => {}; onDetailChange = () => {}; onStatus = () => {};
      selectedEnvLocalId = ''; selectedProjectKey = '';
      busy = false; loading = false; rows = []; errors = [];
      filter = 'open'; query = ''; requestedQuery = ''; nextCursor = '';
      involvementFilter = 'all'; draftFilter = ''; reviewFilter = ''; checksFilter = ''; authorFilter = '';
      savedViews = []; saveViewName = ''; filterSheetOpen = false;
      selected = undefined; detail = undefined; activity = undefined; tab = 'overview';
      error = ''; notice = ''; patchFiles = []; diffError = '';
      selectedFile = ''; selectedHunk = ''; lineStart = -1; lineEnd = -1;
      lineComment = ''; commenting = false; drafts = []; reviewBody = '';
      commentBody = ''; replyThread = ''; replyBody = ''; editing = false;
      editTitle = ''; editBody = ''; editDirty = false;
      candidates = []; reviewerCandidates = []; panelMode = '';
      guide = undefined; guideBusy = false; guideError = ''; activityError = '';
      liveChecks = []; liveChecksState = '';
      viewedServerStates = {}; viewedOptimistic = {}; viewedError = '';
      stackLayers = []; stackNumber = undefined; stackBase = ''; stackFresh = false; stackCheckFailed = false; stackError = '';
      reviewedHeadSha = ''; draftsStaleHead = false; aboutWorkflowRuns = [];
      reactingTargetsTick = 0;
      ${methods}
    }
  `)));
  globalThis.__phase5PrDialogs = dialogs;
  return { PrPanelHarness, dialogs };
}

test('Phase 5 PR Panel: concurrent reaction guard blocks duplicate taps per target, allows distinct targets, and isolates PR/env switches', async () => {
  const { PrPanelHarness, dialogs } = await createPrPanelHarness();
  const panel = new PrPanelHarness();
  let connGen = 1;
  let envId = 'env-1';
  const reactionCalls = [];
  const pendingResolvers = new Map();
  let detailResponse = (ref) => R5.pullRequestDetail({
    projectId: ref.projectId,
    repository: ref.repository,
    number: ref.number,
    title: 'PR #' + ref.number,
    body: 'Body',
    url: 'https://github.com/' + ref.repository + '/pull/' + ref.number,
    state: 'open',
    isDraft: false,
    headBranch: 'feat/' + ref.number,
    baseBranch: 'main',
    additions: 3,
    deletions: 1,
    changedFiles: 1,
    mergeability: 'mergeable',
    headSha: 'sha-' + ref.number,
    reviewDecision: 'APPROVED',
    mergeQueue: { state: 'queued', position: 2 },
    mergeQueueRemoval: { id: 'rm-9', removedAt: '2026-12-22T01:00:00Z', reason: 'conflict' },
    pushedAt: '2026-12-22T00:50:00Z',
    stoppedAt: '2026-12-22T01:05:00Z',
    capabilities: { mergeMethods: ['squash'], review: { inlineComment: true, verdicts: ['approve', 'comment'] } },
    viewerPermissions: {
      actions: ['merge', 'enable-auto-merge'],
      comment: true,
      resolve: true,
      verdicts: ['approve', 'comment'],
      requestReviewers: true,
      approvalAdvisory: true
    }
  });

  panel.connection = {
    ready: true,
    get config() { return { environment: { environmentId: envId } }; },
    currentEnvironmentId: () => envId,
    generationValue: () => connGen,
    listPullRequests: async () => ({ rows: [], errors: [], nextCursor: '' }),
    pullRequestDetail: async (ref) => detailResponse(ref),
    pullRequestActivity: async () => ({ comments: [{ id: 'c1', author: 'a', body: 'hi', createdAt: 'now' }], threads: [], commits: [] }),
    pullRequestDiff: async () => ({ patch: '', truncated: false, nextCursor: null }),
    pullRequestChecks: async () => ({ state: 'passing', checks: [] }),
    pullRequestFilesViewed: async () => ({ files: [], truncated: false }),
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined,
    watchPullRequestRefreshes: () => () => {},
    setPullRequestReaction: (ref, subjectId, content) => {
      const id = `${ref.number}:${subjectId}:${content}:${reactionCalls.length}`;
      reactionCalls.push({ number: ref.number, subjectId, content, id });
      return new Promise((resolve, reject) => {
        pendingResolvers.set(id, { resolve, reject });
      });
    }
  };

  panel.aboutToAppear();
  await panel.open({ host: 'github.com', projectId: 'proj-1', repository: 'org/repo', number: 1 });

  // Verify Phase 5 UI helper outputs on loaded detail
  assert.equal(panel.detailHasAutoMergeOrQueue(), true);
  assert.equal(panel.canTriggerAutoMerge(), false, 'active mergeQueue disables enable-auto-merge trigger');
  assert.equal(panel.mergeQueueBadgeText(), '合并队列中 #2');
  assert.equal(panel.reviewDecisionBadgeText(), '已批准');
  assert.match(panel.approvalAdvisoryText(), /仅作参考/);
  assert.match(panel.mergeQueueRemovalText(), /已移出合并队列.*conflict/);
  assert.match(panel.detailTimelineMeta(), /最近推送：2026-12-22T00:50:00Z/);
  assert.match(panel.detailTimelineMeta(), /已停止：2026-12-22T01:05:00Z/);

  // Approve confirm dialog includes advisory note
  panel.confirmSubmitReview('approve');
  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0].message, /仅作参考/);

  // Case 1: Rapid duplicate taps on the SAME (comment, c1, thumbs-up) -> only 1 RPC fires
  const p1 = panel.react('c1', 'thumbs-up', 'comment');
  const p2 = panel.react('c1', 'thumbs-up', 'comment');
  const p3 = panel.react('c1', 'thumbs-up', 'comment');
  assert.equal(reactionCalls.length, 1, 'duplicate taps on same target must be blocked while in flight');
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), true);

  // Case 2: Concurrent taps on DIFFERENT targets (same comment different emoji, different comment, different kind) proceed independently
  const pDiffEmoji = panel.react('c1', 'heart', 'comment');
  const pDiffComment = panel.react('c2', 'thumbs-up', 'comment');
  const pDiffKind = panel.react('c1', 'thumbs-up', 'thread-comment');
  assert.equal(reactionCalls.length, 4, 'distinct targets must not block each other');
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'heart'), true);
  assert.equal(panel.isReactionInFlight('comment', 'c2', 'thumbs-up'), true);
  assert.equal(panel.isReactionInFlight('thread-comment', 'c1', 'thumbs-up'), true);

  // Resolve all 4 -> in-flight set empties cleanly
  for (const [, entry] of pendingResolvers) entry.resolve({});
  pendingResolvers.clear();
  await Promise.all([p1, p2, p3, pDiffEmoji, pDiffComment, pDiffKind]);
  assert.equal(panel.reactingTargets.size, 0);
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), false);

  // Case 3: Switch PR while reaction on PR #1 is in flight -> clears reactingTargets, ignores stale PR #1 error/result,
  // and does NOT delete a new reaction with the same key on PR #2!
  panel.error = '';
  panel.notice = '';
  const stalePr1Reaction = panel.react('c1', 'thumbs-up', 'comment');
  const staleId = reactionCalls[reactionCalls.length - 1].id;
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), true);

  // Switch to PR #2
  await panel.open({ host: 'github.com', projectId: 'proj-1', repository: 'org/repo', number: 2 });
  assert.equal(panel.reactingTargets.size, 0, 'switching PR must clear reactingTargets');
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), false);

  // Start a new reaction with the same key on PR #2
  const pr2Reaction = panel.react('c1', 'thumbs-up', 'comment');
  const pr2Id = reactionCalls[reactionCalls.length - 1].id;
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), true);

  // Stale PR #1 reaction rejects -> must NOT pollute PR #2 error OR clear PR #2's in-flight key!
  pendingResolvers.get(staleId).reject(new Error('stale pr1 boom'));
  pendingResolvers.delete(staleId);
  await stalePr1Reaction;
  assert.equal(panel.error, '', 'stale PR #1 rejection must not overwrite PR #2 error');
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), true, 'stale PR #1 finally must not delete PR #2 guard');

  // Resolve PR #2 reaction -> succeeds and clears guard
  pendingResolvers.get(pr2Id).resolve({});
  pendingResolvers.delete(pr2Id);
  await pr2Reaction;
  assert.equal(panel.isReactionInFlight('comment', 'c1', 'thumbs-up'), false);
  assert.equal(panel.notice, 'Reaction 已提交');

  // Case 4: Connection generation reconnect while reaction is in-flight -> stale response ignored
  panel.notice = '';
  panel.error = '';
  const reconnectReaction = panel.react('c9', 'laugh', 'comment');
  const reconnId = reactionCalls[reactionCalls.length - 1].id;
  connGen = 2;
  pendingResolvers.get(reconnId).reject(new Error('old generation error'));
  pendingResolvers.delete(reconnId);
  await reconnectReaction;
  assert.equal(panel.error, '', 'stale connection generation reaction error must be ignored');

  // Case 5: aboutToDisappear clears reactingTargets
  const unmountReaction = panel.react('c10', 'heart', 'comment');
  const unmountId = reactionCalls[reactionCalls.length - 1].id;
  assert.equal(panel.reactingTargets.size, 1);
  panel.aboutToDisappear();
  assert.equal(panel.reactingTargets.size, 0, 'unmount must clear reactingTargets');
  pendingResolvers.get(unmountId).resolve({});
  await unmountReaction;

  // Static check: Phase 2 H3/N1 protections & Phase 5 UI markers remain present
  const prSource = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
  assert.ok(prSource.includes('preserveEditOnStart'));
  assert.ok(prSource.includes('keepLocalEdit'));
  assert.ok(prSource.includes('private reactingTargets: Set<string>'));
  assert.ok(prSource.includes('this.mergeQueueBadgeText()'));
  assert.ok(prSource.includes('this.reviewDecisionBadgeText()'));
  assert.ok(prSource.includes('this.approvalAdvisoryText()'));
  assert.ok(prSource.includes('this.mergeQueueRemovalText()'));
  assert.ok(prSource.includes('this.detailTimelineMeta()'));
});

// ---------------------------------------------------------------------------
// 3. Multi-Repo Git: hasCommits, baseBranch, late-added repos & Worktree Setup attemptId
// ---------------------------------------------------------------------------

test('Phase 5 Git: VcsView hasCommits & baseBranch parsing with backward-compatible defaults', () => {
  // Older server omitting hasCommits and baseBranch
  const legacy = R5.applyVcsStatus(R5.emptyVcs(), {
    _tag: 'snapshot',
    local: {
      isRepo: true,
      refName: 'main',
      hasPrimaryRemote: true,
      isDefaultRef: true,
      hasWorkingTreeChanges: false,
      workingTree: { files: [], insertions: 0, deletions: 0 }
    },
    remote: { hasUpstream: true, aheadCount: 0, behindCount: 0, pr: null, refsRevision: 5 }
  });
  assert.equal(legacy.hasCommits, undefined);
  assert.equal(R5.vcsHasCommits(legacy), true, 'omitted hasCommits defaults to true for a repo');
  assert.equal(legacy.baseBranch, undefined);
  assert.equal(legacy.refsRevision, '5', 'numeric upstream refsRevision decodes cleanly');
  assert.equal(R5.vcsHasCommits(R5.emptyVcs()), false);

  // Empty repo with hasCommits: false and baseBranch from branchChanges.baseRef
  const emptyRepo = R5.applyVcsStatus(R5.emptyVcs(), {
    _tag: 'snapshot',
    local: {
      isRepo: true,
      hasCommits: false,
      refName: 'main',
      hasPrimaryRemote: false,
      isDefaultRef: true,
      hasWorkingTreeChanges: true,
      workingTree: { files: [{ path: 'README.md', insertions: 3, deletions: 0 }], insertions: 3, deletions: 0 },
      branchChanges: { baseRef: 'origin/main', insertions: 3, deletions: 0 }
    },
    remote: null
  });
  assert.equal(emptyRepo.hasCommits, false);
  assert.equal(R5.vcsHasCommits(emptyRepo), false);
  assert.equal(emptyRepo.baseBranch, 'origin/main');

  // Partial remoteUpdated preserves hasCommits & baseBranch
  const afterRemote = R5.applyVcsStatus(emptyRepo, {
    _tag: 'remoteUpdated',
    remote: { hasUpstream: false, aheadCount: 0, behindCount: 0, pr: null }
  });
  assert.equal(afterRemote.hasCommits, false);
  assert.equal(afterRemote.baseBranch, 'origin/main');

  // Explicit baseBranch: null clears baseBranch
  const cleared = R5.applyVcsStatus(afterRemote, {
    _tag: 'localUpdated',
    local: { hasCommits: true, baseBranch: null }
  });
  assert.equal(cleared.hasCommits, true);
  assert.equal(R5.vcsHasCommits(cleared), true);
  assert.equal(cleared.baseBranch, null);
});

test('Phase 5 Multi-Repo: ThreadRepositories parses hasCommits/baseBranch, merges late-added repos, and preserves active selection', () => {
  const folders = TR.parseWorkspaceFolders({
    folders: [
      { name: 'api', path: '/work/hub/api', state: 'git', hasCommits: false, baseBranch: 'main' },
      { name: 'web', path: '/work/hub/web', state: 'git', baseRef: 'develop' },
      { name: 'legacy', path: '/work/hub/legacy', state: 'git' }
    ]
  });
  assert.equal(folders[0].hasCommits, false);
  assert.equal(folders[0].baseBranch, 'main');
  assert.equal(TR.repositoryHasCommits(folders[0]), false);
  assert.equal(folders[1].baseBranch, 'develop');
  assert.equal(TR.repositoryHasCommits(folders[1]), true);
  assert.equal(folders[2].hasCommits, undefined);
  assert.equal(TR.repositoryHasCommits(folders[2]), true);

  const initialTaskFolder = TR.parseTaskFolder({
    root: '/wt/task-1',
    projectId: 'proj-1',
    projectRoot: '/work/hub',
    anchor: '/work',
    projectPath: '/wt/task-1/hub',
    projectIsWorktree: false,
    repositories: [
      { repositoryPath: '/work/hub/r1', worktreePath: '/wt/task-1/r1', name: 'r1', hasCommits: true, baseBranch: 'main' },
      { repositoryPath: '/work/hub/r2', worktreePath: '/wt/task-1/r2', name: 'r2', hasCommits: false, baseBranch: null },
      { repositoryPath: '/work/hub/r3', worktreePath: '/wt/task-1/r3', name: 'r3' },
      { repositoryPath: '/work/hub/r4', worktreePath: '/wt/task-1/r4', name: 'r4' },
      { repositoryPath: '/work/hub/r5', worktreePath: '/wt/task-1/r5', name: 'r5', baseBranch: 'release' }
    ]
  });
  assert.equal(initialTaskFolder.repositories[1].hasCommits, false);
  assert.equal(initialTaskFolder.repositories[1].baseBranch, null);

  // Late-added repo `r6` arrives with reordered array + duplicate entry -> keeps stable order & appends r6
  const refreshedIncoming = {
    ...initialTaskFolder,
    repositories: [
      { repositoryPath: '/work/hub/r6', worktreePath: '/wt/task-1/r6', name: 'r6', hasCommits: false, baseBranch: 'main' },
      { repositoryPath: '/work/hub/r5', worktreePath: '/wt/task-1/r5', name: 'r5', baseBranch: 'release/v2' },
      { repositoryPath: '/work/hub/r1', worktreePath: '/wt/task-1/r1', name: 'r1', baseBranch: 'main' },
      { repositoryPath: '/work/hub/r2', worktreePath: '/wt/task-1/r2', name: 'r2', hasCommits: true, baseBranch: 'main' },
      { repositoryPath: '/work/hub/r3', worktreePath: '/wt/task-1/r3', name: 'r3' },
      { repositoryPath: '/work/hub/r4', worktreePath: '/wt/task-1/r4', name: 'r4' },
      { repositoryPath: '/work/hub/r6', worktreePath: '/wt/task-1/r6', name: 'r6-updated', hasCommits: false, baseBranch: 'main' }
    ]
  };
  const merged = TR.mergeTaskFolderRepositories(initialTaskFolder, refreshedIncoming);
  assert.deepEqual(
    merged.repositories.map((r) => r.repositoryPath),
    ['/work/hub/r1', '/work/hub/r2', '/work/hub/r3', '/work/hub/r4', '/work/hub/r5', '/work/hub/r6']
  );
  assert.equal(merged.repositories[1].hasCommits, true, 'existing repo metadata updates');
  assert.equal(merged.repositories[5].name, 'r6-updated', 'deduplication keeps latest metadata');

  const added = TR.lateAddedTaskFolderRepositories(initialTaskFolder, merged);
  assert.deepEqual(added.map((r) => r.repositoryPath), ['/work/hub/r6']);

  // Active repo r5 sits beyond visible cap (4) -> reconcileActiveRepository against allThreadRepositorySections preserves it!
  const allSections = TR.allThreadRepositorySections([], [], '/wt/task-1/hub', merged, true, folders);
  assert.equal(allSections.length, 6);
  const activeBefore = { key: '/work/hub/r5', name: 'r5', cwd: '/wt/task-1/r5', origin: 'worktree', baseBranch: 'release' };
  const reconciled = TR.reconcileActiveRepository(activeBefore, allSections);
  assert.ok(reconciled, 'active selection beyond top-4 visible cap must not be dropped');
  assert.equal(reconciled.key, '/work/hub/r5');
  assert.equal(reconciled.baseBranch, 'release/v2', 'active selection reflects refreshed metadata');

  // appendTaskFolderRepository appends cleanly without mutating input
  const appended = TR.appendTaskFolderRepository(merged, {
    repositoryPath: '/work/hub/r7',
    worktreePath: '/wt/task-1/r7',
    name: 'r7',
    hasCommits: false
  });
  assert.equal(merged.repositories.length, 6);
  assert.equal(appended.repositories.length, 7);
});

test('Phase 5 Worktree Setup: strict attemptId matching prevents stale attempt events from overwriting newer setup run', () => {
  // Direct attemptId match checks
  assert.equal(TR.extractWorktreeSetupAttemptId({ attemptId: ' att-2 ' }), 'att-2');
  assert.equal(TR.extractWorktreeSetupAttemptId({ attemptId: 'bad\nctl' }), '');
  assert.equal(TR.worktreeSetupAttemptMatches({ attemptId: 'att-2', threadId: 'thr-1' }, 'att-2', 'thr-1'), true);
  assert.equal(TR.worktreeSetupAttemptMatches({ attemptId: 'att-1', threadId: 'thr-1' }, 'att-2', 'thr-1'), false);
  assert.equal(TR.worktreeSetupAttemptMatches({ threadId: 'thr-1', phase: 'failed' }, 'att-2', 'thr-1'), false);
  assert.equal(TR.worktreeSetupAttemptMatches({ attemptId: 'att-2', threadId: 'thr-2' }, 'att-2', 'thr-1'), false);
  assert.equal(TR.worktreeSetupAttemptMatches({ attemptId: 'att-2' }, null, 'thr-1'), false);

  // Full attempt transition flow
  let state = TR.beginWorktreeSetupAttempt('thr-1', 'att-1');
  state = TR.acceptWorktreeSetupEvent(state, {
    attemptId: 'att-1',
    threadId: 'thr-1',
    phase: 'running',
    branch: 'feat/old',
    baseBranch: 'main'
  });
  assert.equal(state.latest.attemptId, 'att-1');
  assert.equal(state.latest.phase, 'running');

  // User retries -> new attempt att-2 begins
  state = TR.beginWorktreeSetupAttempt('thr-1', 'att-2');
  assert.equal(state.activeAttemptId, 'att-2');
  assert.equal(state.latest, undefined);

  // Stale failure from att-1 arrives late -> strictly ignored!
  state = TR.acceptWorktreeSetupEvent(state, {
    attemptId: 'att-1',
    threadId: 'thr-1',
    phase: 'failed',
    error: 'old attempt failed'
  });
  assert.equal(state.latest, undefined, 'stale attempt failure must never overwrite newer attempt');

  // Event missing attemptId while att-2 is active -> strictly ignored!
  state = TR.acceptWorktreeSetupEvent(state, {
    threadId: 'thr-1',
    phase: 'failed',
    error: 'missing attemptId'
  });
  assert.equal(state.latest, undefined);

  // Matching att-2 event arrives -> accepted!
  state = TR.acceptWorktreeSetupEvent(state, {
    attemptId: 'att-2',
    threadId: 'thr-1',
    phase: 'ready',
    branch: 'feat/new',
    baseBranch: 'develop',
    worktreePath: '/wt/task-2',
    hasCommits: true
  });
  assert.equal(state.latest.attemptId, 'att-2');
  assert.equal(state.latest.phase, 'ready');
  assert.equal(state.latest.baseBranch, 'develop');
  assert.equal(state.latest.hasCommits, true);

  // Another late att-1 event after att-2 succeeded -> still strictly ignored!
  state = TR.acceptWorktreeSetupEvent(state, {
    attemptId: 'att-1',
    threadId: 'thr-1',
    phase: 'cancelled'
  });
  assert.equal(state.latest.attemptId, 'att-2');
  assert.equal(state.latest.phase, 'ready');

  // Legacy server without attemptId still works when activeAttemptId is empty
  let legacyState = TR.beginWorktreeSetupAttempt('thr-legacy', '');
  legacyState = TR.acceptWorktreeSetupEvent(legacyState, {
    threadId: 'thr-legacy',
    phase: 'running',
    branch: 'feat/legacy'
  });
  assert.equal(legacyState.latest.phase, 'running');
});

// ---------------------------------------------------------------------------
// 4. Granular Git Error Codes & GitPanel Behavioral Tests
// ---------------------------------------------------------------------------

test('Phase 5 Git Errors: covers all 14 GitCommandFailureReason + 13 GitManagerFailureReason + 7 SourceControlFailureReason codes', () => {
  assert.equal(R5.GIT_COMMAND_FAILURE_REASONS.length, 14);
  assert.equal(R5.GIT_MANAGER_FAILURE_REASONS.length, 13);
  assert.equal(R5.SOURCE_CONTROL_FAILURE_REASONS.length, 7);

  const allCodes = [
    ...R5.GIT_COMMAND_FAILURE_REASONS,
    ...R5.GIT_MANAGER_FAILURE_REASONS,
    ...R5.SOURCE_CONTROL_FAILURE_REASONS
  ];
  for (const code of allCodes) {
    const label = R5.gitErrorCodeLabel(code);
    assert.ok(label.length > 0, `expected Chinese label for ${code}`);

    // 1. Parse from RpcFailure.errorReason
    const rpcErr = new Wire.RpcFailure('Git failed', true, 'GitCommandError', code, 'raw detail');
    assert.equal(R5.parseGitErrorCode(rpcErr), code);
    const formattedRpc = R5.formatGitError(rpcErr);
    assert.ok(formattedRpc.startsWith(label), `expected formatted RpcFailure to start with label for ${code}`);
    assert.ok(formattedRpc.includes('raw detail'));
    // Idempotent formatting (no double wrapping)
    assert.equal(R5.formatGitError(formattedRpc), formattedRpc);

    // 2. Parse from upstream GitCommandError.message suffix `(${code})`
    const suffixMsg = `Git command failed in push (/repo): rejected (${code})`;
    assert.equal(R5.parseGitErrorCode(suffixMsg), code);
    assert.ok(R5.formatGitError(suffixMsg).startsWith(label));

    // 3. Parse from plain DTO object `{ reason: code }`
    assert.equal(R5.parseGitErrorCode({ reason: code, detail: 'ctx' }), code);
  }

  // Forward-compatible: unknown future error code falls back cleanly to raw message
  assert.equal(R5.parseGitErrorCode({ reason: 'future_git_error_2099', detail: 'something new' }), '');
  assert.equal(R5.gitErrorCodeLabel('future_git_error_2099'), '');
  assert.equal(R5.formatGitError(new Error('pre-commit hook failed')), 'pre-commit hook failed');
});

test('Phase 5 GitPanel: empty-repo guard (hasCommits=false), baseBranch display, late-added repos & granular localized errors', async () => {
  const gitSource = await readFile(new URL('../entry/src/main/ets/components/GitPanel.ets', import.meta.url), 'utf8');
  const retainedHelper = gitSource.slice(gitSource.indexOf('const MAX_RETAINED_COMMIT_MESSAGES'), gitSource.indexOf('@Component'));
  const gitMethods = gitSource
    .slice(gitSource.indexOf('  aboutToAppear(): void {'), gitSource.indexOf('  @Builder\n  repoSwitcherBar()'))
    .replace(/\bprivate\s+/g, '');
  const { GitPanelHarness } = await import(data(compile(`
    import { record, text } from ${JSON.stringify(wireUrl)};
    import { emptyVcs, formatGitError, gitCommitDraftKey, mergeRefPages, pullRequestStateLabel,
      shouldClearCommitMessage, vcsHasCommits } from ${JSON.stringify(r5Url)};
    import {
      allThreadRepositorySections, lateAddedTaskFolderRepositories, mergeTaskFolderRepositories,
      mergeWorkspaceFolders, otherTaskFolderRepositories, pinThreadRepository, reconcileActiveRepository,
      threadChangedRepositories, threadGitRepositories, threadRepositorySections, unpinThreadRepository
    } from ${JSON.stringify(threadRepositoriesUrl)};
    const AlertDialog = { show() {} };
    ${retainedHelper}
    export class GitPanelHarness {
      connection = undefined;
      cwd = '/wt/task-1/hub';
      threadId = 'thr-1';
      projectId = 'proj-1';
      worktreePath = '/wt/task-1/hub';
      project = { id: 'proj-1', label: 'Hub', trackedFolders: [{ path: '/work/hub/api', name: 'api' }] };
      checkpointScopes = [];
      checkpoints = [];
      status = emptyVcs();
      refs = [];
      branchNextCursor = null;
      branchTotalCount = 0;
      branchesLoadingMore = false;
      view = 'overview';
      commitMessage = '';
      featureBranch = false;
      busy = false;
      error = '';
      notice = '';
      branchQuery = '';
      taskFolder = undefined;
      folders = [];
      pinnedRepos = [];
      showAllRepos = false;
      repoPickerOpen = false;
      addingRepoName = '';
      activeRepo = undefined;
      repoStatuses = {};
      repoStatusTick = 0;
      rootStream = undefined;
      repoStreams = new Map();
      loadGeneration = 0;
      branchReqSeq = 0;
      branchSearchTimer = 0;
      ${gitMethods}
    }
  `)));

  let taskFolderReply = {
    root: '/wt/task-1',
    projectId: 'proj-1',
    projectRoot: '/work/hub',
    anchor: '/work',
    projectPath: '/wt/task-1/hub',
    projectIsWorktree: false,
    repositories: [
      { repositoryPath: '/work/hub/api', worktreePath: '/wt/task-1/api', name: 'api', hasCommits: false, baseBranch: 'main' }
    ]
  };
  const watchedCwds = new Set();
  const gitActionCalls = [];
  let gitActionFailure = null;

  const panel = new GitPanelHarness();
  panel.connection = {
    ready: true,
    currentEnvironmentId: () => 'env-1',
    generationValue: () => 1,
    canReadFiles: () => true,
    getTaskFolder: async () => taskFolderReply,
    listWorkspaceFolders: async () => [
      { name: 'api', path: '/work/hub/api', state: 'git', hasCommits: false, baseBranch: 'main' },
      { name: 'web', path: '/work/hub/web', state: 'git', hasCommits: true, baseBranch: 'develop' }
    ],
    addTaskFolderRepository: async (_threadId, repoPath) => ({
      ...taskFolderReply,
      repositories: taskFolderReply.repositories.concat([
        { repositoryPath: repoPath, worktreePath: '/wt/task-1/web', name: 'web', hasCommits: true, baseBranch: 'develop' }
      ])
    }),
    watchVcsStatus: (cwd, cb) => {
      watchedCwds.add(cwd);
      if (cwd === '/wt/task-1/api') {
        cb({ ...R5.emptyVcs(), isRepo: true, hasCommits: false, refName: 'main', baseBranch: 'main', hasWorkingTreeChanges: true, files: [{ path: 'init.ts', insertions: 1, deletions: 0 }] });
      }
      return () => {};
    },
    stopRpcStream: () => {},
    refreshVcs: async (cwd) => {
      if (cwd === '/wt/task-1/api') {
        return { ...R5.emptyVcs(), isRepo: true, hasCommits: false, refName: 'main', baseBranch: 'main', hasPrimaryRemote: true, hasWorkingTreeChanges: true, files: [{ path: 'init.ts', insertions: 1, deletions: 0 }] };
      }
      if (cwd === '/wt/task-1/web') {
        return { ...R5.emptyVcs(), isRepo: true, hasCommits: true, refName: 'feat/web', baseBranch: 'develop', hasPrimaryRemote: true };
      }
      return { ...R5.emptyVcs(), isRepo: false };
    },
    workspaceRefsPage: async () => ({ refs: [], nextCursor: null, totalCount: 0, isRepo: true }),
    gitAction: async (...args) => {
      gitActionCalls.push(args);
      if (gitActionFailure) throw gitActionFailure;
      return { commit: { status: 'created' } };
    }
  };

  panel.aboutToAppear();
  await wait(20);

  // Open empty api repo -> verify empty-repo state, baseBranch indicator, and push/create_pr guard
  const apiSection = panel.switcherSections()[0];
  assert.equal(apiSection.name, 'api');
  assert.equal(panel.repoIsEmpty(apiSection), true);
  assert.equal(panel.repoBaseBranch(apiSection), 'main');

  panel.switchRepository(apiSection);
  await wait(10);
  assert.equal(panel.isEmptyRepo(panel.targetStatus()), true);
  assert.equal(panel.targetBaseBranch(), 'main');
  assert.match(panel.summaryFor(panel.targetStatus()), /尚无提交/);

  await panel.run('push');
  assert.equal(gitActionCalls.length, 0, 'push must be blocked when hasCommits === false');
  assert.match(panel.error, /尚无提交记录/);

  // Late-added repo `web` discovered via pickOtherRepository -> merges cleanly & preserves activeRepo (`api`)!
  await panel.pickOtherRepository({ repositoryPath: '/work/hub/web', name: 'web' });
  await wait(10);
  assert.equal(panel.activeRepo.key, '/work/hub/api', 'adding late repo must preserve active selection');
  assert.deepEqual(panel.switcherSections().map((s) => s.name), ['api', 'web']);
  assert.ok(watchedCwds.has('/wt/task-1/web'), 'late-added repo must start VCS watch stream');

  // Switch to `web` via repo switcher and trigger granular GitCommandError -> localized Chinese message
  const webSection = panel.switcherSections()[1];
  panel.switchRepository(webSection);
  await wait(10);
  assert.equal(panel.targetBaseBranch(), 'develop');

  gitActionFailure = new Wire.RpcFailure(
    'Git command failed in push (/wt/task-1/web): non-fast-forward',
    true,
    'GitCommandError',
    'push_rejected_non_fast_forward',
    'rejected by remote'
  );
  await panel.execute('push');
  assert.match(panel.displayedError(), /非快进推送被拒绝/);
  assert.match(panel.displayedError(), /push_rejected_non_fast_forward/);

  // Static check: GitPanel.ets renders repoSwitcherBar, empty-repo badge, baseBranch badge, and displayedError()
  assert.ok(gitSource.includes('this.repoSwitcherBar()'));
  assert.ok(gitSource.includes('空仓库 · 尚无提交'));
  assert.ok(gitSource.includes('this.targetBaseBranch()'));
  assert.ok(gitSource.includes('Text(this.displayedError())'));
});
