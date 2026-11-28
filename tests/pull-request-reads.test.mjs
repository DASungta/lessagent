import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, r5Url } from './load-core.mjs';

const source = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const workflowsUrl = data(compile(workflowsSource));
const reads = source.slice(source.indexOf('  private alive:'), source.indexOf('  private async saveEdit()'));
const { PanelHarness, getLastDialog, clearLastDialog } = await import(data(compile(`
  import { configEnvironmentId, optionalRecord, record } from ${JSON.stringify(wireUrl)};
  import { allWorkflowRunNodes, groupWorkflowRuns, parseWorkflowRunsAbout, readWorkflowQuestion,
    workflowRunsAboutPayload, workflowRunState } from ${JSON.stringify(workflowsUrl)};
  import { buildStackMergeHeads, canEnableStackAutoMerge, collectPullRequestStackNumbers, computeHunkWordDiffs,
    evaluatePullRequestStackScope, firstPullRequestCursor, hasPullRequestCursors, isIncompletePullRequestStack,
    isPullRequestFileViewed, isStalePullRequestHeadError, MAX_CONFIRMED_PULL_REQUEST_STACKS, mergePullRequestRows,
    normalizePullRequestCursors, orderParsedDiffFilesForReview, parseDiff, parsePullRequestStack, pinPullRequestMutation,
    pullRequestErrorDetail, pullRequestHasConflictingStackNumbers, pullRequestKnownInStack,
    pullRequestPatch, pullRequestPinMatches, pullRequestProjectChoices, pullRequestRef, pullRequestStackCacheKey,
    readConfirmedPullRequestStack, resolveDisableAutoMergeTarget, reviewCommentDraft, singlePullRequestMergeAllowed,
    tagPullRequestRows, updateConfirmedPullRequestStackCache } from ${JSON.stringify(r5Url)};
  const localPullRequestSavedViews = () => [];
  let lastDialog;
  export function getLastDialog() { return lastDialog; }
  export function clearLastDialog() { lastDialog = undefined; }
  const AlertDialog = { show(value) { lastDialog = value; } };
  export class PanelHarness {
    projectId = 'project';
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
    editTitle = ''; editBody = ''; panelMode = '';
    guide = undefined; guideBusy = false; guideError = ''; activityError = '';
    liveChecks = []; liveChecksState = '';
    viewedServerStates = {}; viewedOptimistic = {}; viewedError = '';
    stackLayers = []; stackNumber = undefined; stackBase = ''; stackFresh = false; stackCheckFailed = false; stackError = '';
    reviewedHeadSha = ''; draftsStaleHead = false;
    aboutWorkflowRuns = [];
    ${reads}
  }
`)));

const row = number => ({ projectId: 'project', repository: 'org/repo', number });
const diff = path => ({
  patch: 'diff --git a/' + path + ' b/' + path + '\n--- a/' + path + '\n+++ b/' + path + '\n@@ -1 +1 @@\n-old\n+new',
  truncated: false, nextCursor: null
});
const wait = () => new Promise(setImmediate);
function harness() {
  const panel = new PanelHarness();
  panel.alive = true;
  let generation = 1;
  const calls = [];
  const deferred = [];
  const connection = {
    generationValue: () => generation,
    listPullRequests: async () => ({ rows: [], errors: [], nextCursor: '' }),
    pullRequestDetail: async ref => ({ ...row(ref.number), title: 'PR ' + ref.number, body: '', activity: {} }),
    pullRequestActivity: async () => ({}),
    pullRequestDiff: ref => {
      calls.push(ref.number);
      return new Promise(resolve => deferred.push(resolve));
    },
    pullRequestChecks: async () => undefined,
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined
  };
  panel.connection = connection;
  return { panel, connection, calls, deferred, swapGeneration: () => { generation++; } };
}

test('A→B→A ignores the first A diff and its completion while the newest A still loads', async () => {
  const { panel, calls, deferred } = harness();
  const firstA = panel.open(row(1)); await wait();
  panel.closeDetail();
  const b = panel.open(row(2)); await wait();
  panel.closeDetail();
  const lastA = panel.open(row(1)); await wait();
  assert.deepEqual(calls, [1, 2, 1]);
  deferred[0](diff('stale-a')); await firstA;
  deferred[1](diff('stale-b')); await b;
  assert.equal(panel.loading, true);
  assert.equal(panel.busy, true);
  assert.deepEqual(panel.patchFiles, []);
  deferred[2](diff('current-a')); await lastA;
  assert.deepEqual(panel.patchFiles.map(file => file.path), ['current-a']);
  assert.equal(panel.loading, false);
});

test('leaving and replacing the connection generation ignore late diffs', async () => {
  const { panel, connection, deferred, swapGeneration } = harness();
  let checks = 0;
  connection.pullRequestChecks = async () => { checks++; };
  const closing = panel.open(row(1)); await wait();
  panel.aboutToDisappear();
  deferred[0](diff('left')); await closing;
  assert.deepEqual(panel.patchFiles, []);
  assert.equal(checks, 0);

  panel.alive = true;
  const old = panel.open(row(2)); await wait();
  swapGeneration();
  deferred[1](diff('old-connection')); await old;
  assert.deepEqual(panel.patchFiles, []);
  assert.equal(checks, 0);
  assert.equal(panel.busy, false);
});

test('a late or mismatched detail never starts a diff for another PR', async () => {
  const { panel, connection, calls } = harness();
  let finish;
  connection.pullRequestDetail = () => new Promise(resolve => { finish = resolve; });
  const stale = panel.open(row(1)); await wait();
  panel.closeDetail();
  finish({ ...row(1), activity: {} }); await stale;
  assert.equal(panel.detail, undefined);
  connection.pullRequestDetail = async () => ({ ...row(3), activity: {} });
  await panel.open(row(2));
  assert.match(panel.error, /不匹配/);
  assert.deepEqual(calls, []);
});

test('a failed diff is distinguishable from an empty patch and clears on a successful read', async () => {
  const { panel, connection } = harness();
  connection.pullRequestDiff = async () => { throw Error('provider error'); };
  await panel.open(row(1));
  assert.equal(panel.selected.number, 1);
  assert.match(panel.diffError, /读取失败/);
  connection.pullRequestDiff = async () => diff('file.txt');
  await panel.open(row(1));
  assert.equal(panel.diffError, '');
  assert.deepEqual(panel.patchFiles.map(file => file.path), ['file.txt']);
});

test('pagination never pairs an old cursor with newly typed PR search text', async () => {
  const { panel, connection } = harness();
  const calls = [];
  connection.listPullRequests = async (filter, query, cursor) => {
    calls.push([query, cursor]);
    return { rows: [], errors: [], nextCursor: 'page-for-' + query };
  };
  panel.query = 'first';
  await panel.loadList();
  panel.query = 'second';
  await panel.loadMore();
  assert.deepEqual(calls, [['first', '']]);
  await panel.loadList();
  await panel.loadMore();
  assert.deepEqual(calls.slice(1), [['second', ''], ['second', 'page-for-second']]);
});

test('home pull requests aggregate environments, filter by projectId, forward full cursor maps, and route detail to row client', async () => {
  const panel = new PanelHarness();
  panel.alive = true;
  panel.projectId = '';
  panel.activeLocalId = 'mac';
  const macCalls = [];
  const ca02Calls = [];
  const detailClients = [];
  const makeClient = (name, calls, pages) => ({
    ready: true,
    generationValue: () => 1,
    listPullRequests: async (filter, query, cursor, projectId, cursors) => {
      calls.push({ filter, query, cursor, projectId, cursors });
      return pages.shift() || { rows: [], errors: [], nextCursor: '', nextCursors: {} };
    },
    pullRequestDetail: async ref => {
      detailClients.push([name, ref.projectId, ref.number]);
      return { projectId: ref.projectId, repository: ref.repository, number: ref.number, title: 'T', body: '', activity: {} };
    },
    pullRequestActivity: async () => ({ comments: [], threads: [], commits: [] }),
    pullRequestDiff: async () => diff('a.ts'),
    pullRequestChecks: async () => undefined,
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined
  });
  const prRow = (projectId, repository, number, updatedAt) => ({
    provider: 'gitlab', host: 'gitlab.example', projectId, projectTitle: 'yxbuddy',
    repository, number, title: 'PR #' + number, url: 'u', author: 'dev', headBranch: 'h', baseBranch: 'main',
    state: 'open', draft: false, additions: 1, deletions: 0, updatedAt, reviewDecision: '', checksState: '',
    labels: [], stackPosition: 0, stackSize: 0
  });
  const macClient = makeClient('mac', macCalls, [
    { rows: [prRow('p-yx-mac', 'base/yxbuddy', 39, '2026-11-22T02:00:00Z')], errors: [], nextCursor: 'cur-mac-1',
      nextCursors: { 'gitlab.example:base/yxbuddy': 'cur-mac-1' } },
    { rows: [prRow('p-yx-mac', 'base/yxbuddy', 38, '2026-11-21T02:00:00Z')], errors: [], nextCursor: '', nextCursors: {} },
    { rows: [], errors: [], nextCursor: '', nextCursors: {} }
  ]);
  const ca02Client = makeClient('ca02', ca02Calls, [
    { rows: [prRow('p-yx-ca02', 'base/yxbuddy', 39, '2026-11-22T02:00:00Z'), prRow('p-only-ca02', 'team/other', 7, '2026-11-22T04:00:00Z')],
      errors: [], nextCursor: '', nextCursors: {} }
  ]);
  panel.connection = macClient;
  panel.connectionFor = id => (id === 'mac' ? macClient : id === 'ca02' ? ca02Client : undefined);
  panel.environments = [
    { localId: 'mac', environmentId: 'env-mac', label: 'iMac', enabled: true },
    { localId: 'ca02', environmentId: 'env-ca02', label: 'ca02', enabled: true }
  ];
  panel.projects = [
    { localId: 'mac', environmentId: 'env-mac', environmentLabel: 'iMac', id: 'p-harm', label: 't3code-harmony',
      workspaceRoot: '/harm', archivedAt: '', pinnedAt: '', isScratch: false,
      repository: { canonicalKey: 'github.com/dasungta/t3code-harmony', displayName: 'DASungta/t3code-harmony' } },
    { localId: 'ca02', environmentId: 'env-ca02', environmentLabel: 'ca02', id: 'p-only-ca02', label: 'other',
      workspaceRoot: '/other', archivedAt: '', pinnedAt: '', isScratch: false,
      repository: { canonicalKey: 'gitlab.example/team/other', displayName: 'team/other' } }
  ];

  await panel.loadList();
  assert.deepEqual(panel.rows.map(r => [r.number, r.localId]), [[7, 'ca02'], [39, 'mac']]);
  assert.equal(panel.nextCursor, 'cur-mac-1');

  await panel.loadMore();
  assert.deepEqual(macCalls[1].cursors, { 'gitlab.example:base/yxbuddy': 'cur-mac-1' });
  assert.equal(ca02Calls.length, 1);
  assert.deepEqual(panel.rows.map(r => r.number), [7, 39, 38]);

  await panel.open(panel.rows[0]);
  assert.deepEqual(detailClients, [['ca02', 'p-only-ca02', 7]]);
  panel.selected = undefined;
  panel.detailConnection = undefined;

  panel.selectedProjectKey = 'mac:p-harm';
  await panel.loadList();
  assert.equal(macCalls[2].projectId, 'p-harm');
  assert.equal(ca02Calls.length, 1);
  assert.deepEqual(panel.rows, []);
});

test('6A-6 #41761: merge, auto-merge, stack-merge, and review confirm dialogs pin headSha at open time even if detail mutates before confirm', async () => {
  const { panel, connection } = harness();
  const actionCalls = [];
  const reviewCalls = [];
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'aaaa111122223333',
    mergeMethods: ['squash', 'merge'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge'],
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestAction = async (ref, action, mergeMethod, updateMethod, extra) => {
    actionCalls.push({ ref, action, mergeMethod, updateMethod, extra });
    return {};
  };
  connection.pullRequestReview = async (ref, verdict, body, drafts, expectedHeadSha) => {
    reviewCalls.push({ ref, verdict, body, drafts, expectedHeadSha });
    return {};
  };

  await panel.open(row(10));
  assert.equal(panel.reviewedHeadSha, 'aaaa111122223333');

  // 1. Single-PR merge pins SHA at dialog open time and rejects client-side if headSha mutates before confirm
  clearLastDialog();
  panel.confirmMerge('squash');
  const mergeDialog = getLastDialog();
  assert.ok(mergeDialog);
  assert.match(mergeDialog.message, /aaaa111/);
  // Confirming while headSha matches sends exact pinned expectedHeadSha
  mergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.equal(actionCalls[0].action, 'merge');
  assert.equal(actionCalls[0].mergeMethod, 'squash');
  assert.equal(actionCalls[0].extra.expectedHeadSha, 'aaaa111122223333');
  // Mutate live detail.headSha BEFORE confirming a second dialog -> refused client-side!
  clearLastDialog();
  panel.confirmMerge('squash');
  const staleMergeDialog = getLastDialog();
  panel.detail = { ...panel.detail, headSha: 'bbbb999988887777' };
  staleMergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.match(panel.error, /最新提交已更新/);

  // 2. Auto-merge pins SHA at dialog open time and rejects client-side if headSha mutates before confirm
  panel.detail = { ...panel.detail, headSha: 'cccc333344445555' };
  panel.error = '';
  clearLastDialog();
  panel.confirmAutoMerge();
  const autoDialog = getLastDialog();
  assert.ok(autoDialog);
  assert.match(autoDialog.message, /cccc333/);
  autoDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 2);
  assert.equal(actionCalls[1].action, 'enable-auto-merge');
  assert.equal(actionCalls[1].extra.expectedHeadSha, 'cccc333344445555');
  clearLastDialog();
  panel.confirmAutoMerge();
  const staleAutoDialog = getLastDialog();
  panel.detail = { ...panel.detail, headSha: 'dddd666677778888' };
  staleAutoDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 2);
  assert.match(panel.error, /最新提交已更新/);

  // 3. Stack merge loads real stack.number (7, NOT PR #42) and pins stackNumber, headSha, and expectedStackHeads at dialog open time
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'eeee111122223333',
    mergeMethods: ['squash', 'merge'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge'],
    stacks: true,
    stackActions: true,
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: false },
    activity: {}
  });
  connection.pullRequestStack = async () => ({
    stack: {
      number: 7,
      layers: [
        { number: 41, title: 'Base', state: 'open', headSha: 'base1111', mergeability: 'mergeable', position: 1 },
        { number: 42, title: 'Top', state: 'open', headSha: 'eeee111122223333', mergeability: 'mergeable', position: 2 }
      ]
    }
  });
  await panel.open({ ...row(42), stackSize: 2 });
  assert.equal(panel.stackNumber, 7);
  clearLastDialog();
  panel.confirmStackMerge();
  const stackDialog = getLastDialog();
  assert.ok(stackDialog);
  assert.match(stackDialog.message, /eeee111/);
  stackDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 3);
  assert.equal(actionCalls[2].extra.expectedHeadSha, 'eeee111122223333');
  assert.equal(actionCalls[2].extra.stackNumber, 7);
  assert.notEqual(actionCalls[2].extra.stackNumber, 42);
  assert.deepEqual(actionCalls[2].extra.expectedStackHeads, [
    { number: 41, headSha: 'base1111' },
    { number: 42, headSha: 'eeee111122223333' }
  ]);
  // If stackNumber or layer heads mutate while an open stack merge dialog waits, confirming is refused
  clearLastDialog();
  panel.confirmStackMerge();
  const driftedStackDialog = getLastDialog();
  assert.ok(driftedStackDialog);
  panel.stackLayers[1].headSha = 'mutated-layer-sha';
  driftedStackDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 3);
  assert.match(panel.error, /已更新|重新核对/);

  // 4. Review submission pins reviewedHeadSha at dialog open time and passes it as 5th arg to pullRequestReview
  panel.reviewedHeadSha = 'ffff444455556666';
  panel.detail = { ...panel.detail, number: 42, headSha: 'gggg777788889999' };
  panel.reviewBody = 'Looks good';
  panel.drafts = [{ path: 'src/a.ts', body: 'nit' }];
  clearLastDialog();
  panel.confirmSubmitReview('approve');
  const reviewDialog = getLastDialog();
  assert.ok(reviewDialog);
  assert.match(reviewDialog.message, /ffff444/);
  assert.match(reviewDialog.message, /1 条/);
  panel.reviewedHeadSha = 'hhhh000011112222';
  reviewDialog.secondaryButton.action();
  await wait();
  assert.equal(reviewCalls.length, 1);
  assert.equal(reviewCalls[0].verdict, 'approve');
  assert.equal(reviewCalls[0].body, 'Looks good');
  assert.equal(reviewCalls[0].expectedHeadSha, 'ffff444455556666');
});

test('6A-6 #41761: switching PR or environment while confirm dialog is open refuses to execute', async () => {
  const { panel, connection } = harness();
  let actionCount = 0;
  let reviewCount = 0;
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'sha-' + ref.number,
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge'],
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestAction = async () => { actionCount += 1; return {}; };
  connection.pullRequestReview = async () => { reviewCount += 1; return {}; };

  await panel.open(row(1));
  clearLastDialog();
  panel.confirmMerge('squash');
  const mergeDialog = getLastDialog();

  // Switch to PR #2 before user confirms PR #1 dialog
  await panel.open(row(2));
  mergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCount, 0);
  assert.match(panel.error, /已切换|已取消/);

  // Open review dialog on PR #2, then switch environment before confirm
  clearLastDialog();
  panel.confirmSubmitReview('approve');
  const reviewDialog = getLastDialog();
  connection.config = { environment: { environmentId: 'env-2' } };
  reviewDialog.secondaryButton.action();
  await wait();
  assert.equal(reviewCount, 0);
  assert.match(panel.error, /已切换|已取消/);
});

test('6A-6 #41761: stale head error preserves reviewBody, drafts, and lineComment and prompts user to refresh', async () => {
  const { panel, connection } = harness();
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'abc1234567',
    mergeMethods: ['squash'],
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestReview = async () => {
    throw new Error('expectedHeadSha mismatch: head changed on remote');
  };
  connection.pullRequestAction = async () => {
    throw new Error('PR head commit is stale');
  };

  await panel.open(row(5));
  panel.reviewBody = 'My detailed review';
  panel.drafts = [{ path: 'src/a.ts', body: 'Check null' }];
  panel.lineComment = 'In-progress inline note';

  await panel.submitReview('request-changes');
  assert.equal(panel.reviewBody, 'My detailed review');
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.lineComment, 'In-progress inline note');
  assert.match(panel.error, /远端 PR 已推送新提交.*已保留您的输入.*刷新核对/);

  await panel.runAction('merge', 'squash', { expectedHeadSha: 'abc1234567' });
  assert.equal(panel.reviewBody, 'My detailed review');
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.lineComment, 'In-progress inline note');
  assert.match(panel.error, /远端 PR 已推送新提交.*已保留您的输入.*刷新核对/);
});

test('6A-6 #41761: switching to a different PR or closing clears drafts while refreshing the same PR preserves drafts and updates reviewedHeadSha', async () => {
  const { panel, connection } = harness();
  let shaForPr1 = '1111aaaa';
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: ref.number === 1 ? shaForPr1 : '2222bbbb',
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');

  await panel.open(row(1));
  assert.equal(panel.reviewedHeadSha, '1111aaaa');
  panel.reviewBody = 'Draft review on PR 1';
  panel.drafts = [{ path: 'src/a.ts', body: 'Inline draft 1' }];
  panel.lineComment = 'Unfinished line comment';
  panel.commenting = true;
  panel.lineStart = 1;
  panel.lineEnd = 2;

  // Refreshing the SAME PR preserves drafts/reviewBody/lineComment and updates reviewedHeadSha
  shaForPr1 = '1111cccc';
  await panel.open(row(1));
  assert.equal(panel.reviewedHeadSha, '1111cccc');
  assert.equal(panel.reviewBody, 'Draft review on PR 1');
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.lineComment, 'Unfinished line comment');

  // Switching to a DIFFERENT PR clears all drafts/inputs so nothing leaks across PRs
  await panel.open(row(2));
  assert.equal(panel.reviewedHeadSha, '2222bbbb');
  assert.deepEqual(panel.drafts, []);
  assert.equal(panel.reviewBody, '');
  assert.equal(panel.lineComment, '');
  assert.equal(panel.commenting, false);
  assert.equal(panel.lineStart, -1);
  assert.equal(panel.lineEnd, -1);

  // Closing detail also clears all drafts/inputs
  panel.reviewBody = 'Draft review on PR 2';
  panel.drafts = [{ path: 'src/a.ts', body: 'Inline draft 2' }];
  panel.lineComment = 'More text';
  panel.commenting = true;
  panel.closeDetail();
  assert.deepEqual(panel.drafts, []);
  assert.equal(panel.reviewBody, '');
  assert.equal(panel.lineComment, '');
  assert.equal(panel.commenting, false);
  assert.equal(panel.reviewedHeadSha, '');
  assert.equal(panel.draftsStaleHead, false);
  assert.equal(panel.stackNumber, undefined);
});

test('F2 #2: stack merge is refused when stackActions !== true or any open layer lacks headSha', async () => {
  const { panel, connection } = harness();
  let actionCount = 0;
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestAction = async () => { actionCount += 1; return {}; };

  // Case 1: server does not advertise stackActions === true
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'sha42',
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge'],
    stacks: true,
    stackActions: false,
    capabilities: { stacks: true, stackActions: false, stackAutoMerge: false },
    activity: {}
  });
  connection.pullRequestStack = async () => ({
    stack: {
      number: 7,
      layers: [
        { number: 41, title: 'Base', state: 'open', headSha: 'sha41', position: 1 },
        { number: 42, title: 'Top', state: 'open', headSha: 'sha42', position: 2 }
      ]
    }
  });
  await panel.open({ ...row(42), stackSize: 2 });
  assert.equal(panel.stackNumber, 7);
  assert.equal(panel.stackMergeHeads(), undefined);
  clearLastDialog();
  panel.confirmStackMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(actionCount, 0);
  assert.match(panel.error, /不支持 Stack/);

  // Case 2: stackActions === true, but an open layer up through target PR lacks headSha
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'sha42',
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge'],
    stacks: true,
    stackActions: true,
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: false },
    activity: {}
  });
  connection.pullRequestStack = async () => ({
    stack: {
      number: 7,
      layers: [
        { number: 41, title: 'Base missing sha', state: 'open', headSha: '', position: 1 },
        { number: 42, title: 'Top', state: 'open', headSha: 'sha42', position: 2 }
      ]
    }
  });
  await panel.open({ ...row(42), stackSize: 2 });
  assert.equal(panel.stackMergeHeads(), undefined);
  clearLastDialog();
  panel.confirmStackMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(actionCount, 0);
  assert.match(panel.error, /缺少提交 SHA|不完整/);
});

test('F2 #4: guarded PR mutations refuse when detail.headSha is empty or missing', async () => {
  const { panel, connection } = harness();
  let actionCount = 0;
  let reviewCount = 0;
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: '',
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge'],
    stackActions: true,
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: false },
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestStack = async () => ({
    stack: {
      number: 7,
      layers: [
        { number: 41, title: 'Base', state: 'open', headSha: 'sha41', position: 1 },
        { number: 42, title: 'Top', state: 'open', headSha: 'sha42', position: 2 }
      ]
    }
  });
  connection.pullRequestAction = async () => { actionCount += 1; return {}; };
  connection.pullRequestReview = async () => { reviewCount += 1; return {}; };

  await panel.open({ ...row(42), stackSize: 2 });
  assert.equal(panel.reviewedHeadSha, '');

  // Merge confirm dialog refused
  clearLastDialog();
  panel.confirmMerge('squash');
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  // Auto-merge confirm dialog refused
  panel.error = '';
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  // Stack merge confirm dialog refused
  panel.error = '';
  clearLastDialog();
  panel.confirmStackMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  // Submit review confirm dialog refused
  panel.error = '';
  clearLastDialog();
  panel.confirmSubmitReview('approve');
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  // Direct runAction / submitReview also refused without expectedHeadSha
  panel.error = '';
  await panel.runAction('merge', 'squash');
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  panel.error = '';
  await panel.runAction('enable-auto-merge', 'squash');
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  panel.error = '';
  await panel.runAction('merge-stack', 'squash');
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  panel.error = '';
  await panel.submitReview('approve');
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  // addLineDraft also refuses when headSha is missing
  panel.error = '';
  panel.selectedFile = 'src/a.ts';
  panel.lineStart = 0;
  panel.lineEnd = 0;
  panel.lineComment = 'Should not be added without headSha';
  panel.addLineDraft(panel.patchFiles[0].hunks[0]);
  assert.equal(panel.drafts.length, 0);
  assert.equal(panel.error, '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。');

  assert.equal(actionCount, 0);
  assert.equal(reviewCount, 0);
});

test('F2 #4: refreshing the same PR with a new headSha marks inline drafts stale, blocks submission until revalidated or cleared, and succeeds after explicit revalidation', async () => {
  const { panel, connection } = harness();
  let currentSha = '1111aaaa0000';
  const reviewCalls = [];
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: currentSha,
    reviewVerdicts: ['approve', 'comment'],
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestReview = async (ref, verdict, body, drafts, expectedHeadSha) => {
    reviewCalls.push({ ref, verdict, body, drafts, expectedHeadSha });
    return {};
  };

  await panel.open(row(12));
  panel.selectedFile = 'src/a.ts';
  panel.lineStart = 0;
  panel.lineEnd = 0;
  panel.lineComment = 'Check edge case here';
  panel.reviewBody = 'Overall looks solid';
  panel.addLineDraft(panel.patchFiles[0].hunks[0]);
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.draftsStaleHead, false);
  panel.lineComment = 'Half-written second comment';

  // Refresh the SAME PR with a new head commit
  currentSha = '2222bbbb9999';
  await panel.open(row(12));
  assert.equal(panel.reviewedHeadSha, '2222bbbb9999');
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.reviewBody, 'Overall looks solid');
  assert.equal(panel.lineComment, 'Half-written second comment');
  assert.equal(panel.draftsStaleHead, true);
  assert.match(panel.error, /2222bbb.*1111aaa/);

  // Submission is blocked while drafts are stale
  clearLastDialog();
  panel.confirmSubmitReview('approve');
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /原有行内评论基于旧提交/);
  await panel.submitReview('approve');
  assert.equal(reviewCalls.length, 0);

  // Explicit revalidation clears stale flag and enables submission at new headSha
  panel.revalidateDraftsForCurrentHead();
  assert.equal(panel.draftsStaleHead, false);
  assert.equal(panel.error, '');
  clearLastDialog();
  panel.confirmSubmitReview('approve');
  const dialog = getLastDialog();
  assert.ok(dialog);
  assert.match(dialog.message, /2222bbb/);
  dialog.secondaryButton.action();
  await wait();
  assert.equal(reviewCalls.length, 1);
  assert.equal(reviewCalls[0].expectedHeadSha, '2222bbbb9999');
  assert.equal(reviewCalls[0].drafts.length, 1);
  assert.equal(panel.drafts.length, 0);
  assert.equal(panel.draftsStaleHead, false);

  // Also test clearing stale inline drafts keeps reviewBody and unblocks submission
  panel.selectedFile = 'src/a.ts';
  panel.lineStart = 0;
  panel.lineEnd = 0;
  panel.lineComment = 'Draft on second sha';
  panel.reviewBody = 'Keep review summary';
  panel.addLineDraft(panel.patchFiles[0].hunks[0]);
  assert.equal(panel.drafts.length, 1);

  currentSha = '3333cccc8888';
  await panel.open(row(12));
  assert.equal(panel.draftsStaleHead, true);
  panel.clearStaleLineDrafts();
  assert.equal(panel.drafts.length, 0);
  assert.equal(panel.draftsStaleHead, false);
  assert.equal(panel.reviewBody, 'Keep review summary');
  assert.equal(panel.error, '');
  await panel.submitReview('comment');
  assert.equal(reviewCalls.length, 2);
  assert.equal(reviewCalls[1].expectedHeadSha, '3333cccc8888');
  assert.equal(reviewCalls[1].drafts.length, 0);
  assert.match(source, /已核对，应用到当前提交/);
  assert.match(source, /清空旧行内草稿/);
});

test('F2 #11: real RpcFailure with upstream stale-head errorMessage triggers refresh guidance and preserves drafts', async () => {
  const wire = await import(wireUrl);
  const { panel, connection } = harness();
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    headSha: 'aaaa11112222',
    mergeMethods: ['squash'],
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestReview = async () => {
    throw {
      message: '服务端拒绝请求或任务失败，请在远端服务端核对详情',
      errorMessage: 'The head is now 9999aaaa. Review the new commits first.'
    };
  };
  connection.pullRequestAction = async () => {
    throw new wire.RpcFailure(
      '服务端拒绝请求或任务失败，请在远端服务端核对详情',
      true,
      'PullRequestError',
      'stale_head',
      'The head is now 9999aaaa. Review the new commits first.'
    );
  };

  await panel.open(row(15));
  panel.reviewBody = 'Keep this review body';
  panel.drafts = [{ path: 'src/a.ts', body: 'Keep this inline draft' }];
  panel.lineComment = 'Keep this draft line';

  await panel.submitReview('approve');
  assert.equal(panel.reviewBody, 'Keep this review body');
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.lineComment, 'Keep this draft line');
  assert.match(panel.error, /远端 PR 已推送新提交.*已保留您的输入.*刷新核对/);

  panel.error = '';
  await panel.runAction('merge', 'squash', { expectedHeadSha: 'aaaa11112222' });
  assert.equal(panel.reviewBody, 'Keep this review body');
  assert.equal(panel.drafts.length, 1);
  assert.equal(panel.lineComment, 'Keep this draft line');
  assert.match(panel.error, /远端 PR 已推送新提交.*已保留您的输入.*刷新核对/);

  // Non-stale RpcFailure surfaces real errorMessage instead of generic wrapper message
  connection.pullRequestAction = async () => {
    throw new wire.RpcFailure(
      '服务端拒绝请求或任务失败，请在远端服务端核对详情',
      true,
      'PullRequestError',
      'checks_failed',
      'Required status check ci is failing'
    );
  };
  await panel.runAction('merge', 'squash', { expectedHeadSha: 'aaaa11112222' });
  assert.match(panel.error, /Required status check ci is failing/);
});

test('Slice 3 #41809: stack auto-merge pins dialog-open heads, rejects live head drift, gates on capability/freshness/scope, and cancels without heads/freshness', async () => {
  const { panel, connection } = harness();
  const actionCalls = [];
  let stackQueries = 0;
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestAction = async (ref, action, mergeMethod, updateMethod, extra) => {
    actionCalls.push({ ref, action, mergeMethod, updateMethod, extra });
    return {};
  };

  // 1. Happy path: stackAutoMerge capability triggers stack query even when row.stackSize is 0, sets stackBase + stackFresh
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    state: 'open',
    draft: false,
    headSha: 'sha42',
    mergeMethods: ['squash', 'rebase'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge', 'disable-auto-merge'],
    autoMergeEnabled: false,
    autoMergeMethod: '',
    stacks: true,
    stackActions: true,
    stackAutoMerge: true,
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: true },
    activity: {}
  });
  connection.pullRequestStack = async () => {
    stackQueries += 1;
    return {
      stack: {
        number: 7,
        base: 'main',
        layers: [
          { number: 40, title: 'Merged', state: 'merged', headSha: '', isDraft: false, position: 1 },
          { number: 41, title: 'Base', state: 'open', headSha: 'sha41', isDraft: false, position: 2 },
          { number: 42, title: 'Top', state: 'open', headSha: 'sha42', isDraft: false, position: 3 }
        ]
      }
    };
  };
  await panel.open(row(42));
  assert.equal(stackQueries, 1);
  assert.equal(panel.stackNumber, 7);
  assert.equal(panel.stackBase, 'main');
  assert.equal(panel.stackFresh, true);
  assert.equal(panel.stackCheckFailed, false);
  assert.equal(panel.stackAutoMergeButtonLabel(), '开启 Stack 自动合并（2 个 PR）');
  assert.equal(panel.canTriggerAutoMerge(), true);

  clearLastDialog();
  panel.confirmAutoMerge('rebase');
  const okDialog = getLastDialog();
  assert.ok(okDialog);
  assert.equal(okDialog.title, '开启 Stack 自动合并？');
  assert.match(okDialog.message, /#41 → #42/);
  assert.match(okDialog.message, /main/);
  assert.match(okDialog.message, /rebase/);
  assert.match(okDialog.message, /sha42/);
  okDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.equal(actionCalls[0].action, 'enable-auto-merge');
  assert.equal(actionCalls[0].mergeMethod, 'rebase');
  assert.deepEqual(actionCalls[0].extra, {
    expectedHeadSha: 'sha42',
    stackNumber: 7,
    expectedStackHeads: [
      { number: 41, headSha: 'sha41' },
      { number: 42, headSha: 'sha42' }
    ]
  });

  // 2. CRITICAL: if ANY stack layer head OR detail.headSha changes while the confirm dialog is open, refuse!
  clearLastDialog();
  panel.confirmAutoMerge('squash');
  const driftLayerDialog = getLastDialog();
  assert.ok(driftLayerDialog);
  panel.stackLayers[1].headSha = 'sha41-new-push';
  driftLayerDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.equal(panel.error, 'PR 或 Stack 提交已更新，请重新核对后再操作。');

  // Restore layer head, test detail.headSha drift while dialog is open
  panel.stackLayers[1].headSha = 'sha41';
  panel.error = '';
  clearLastDialog();
  panel.confirmAutoMerge('squash');
  const driftPrDialog = getLastDialog();
  assert.ok(driftPrDialog);
  panel.detail = { ...panel.detail, headSha: 'sha42-new-push' };
  driftPrDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.equal(panel.error, 'PR 或 Stack 提交已更新，请重新核对后再操作。');

  // 3. Single unmerged open layer in a stack (lower layers already merged) is allowed for stack auto-merge
  panel.detail = { ...panel.detail, headSha: 'sha42' };
  panel.stackLayers = [
    { number: 41, title: 'Merged', state: 'merged', headSha: '', mergeable: 'unknown', position: 1, isDraft: false },
    { number: 42, title: 'Top', state: 'open', headSha: 'sha42', mergeable: 'mergeable', position: 2, isDraft: false }
  ];
  panel.error = '';
  clearLastDialog();
  panel.confirmAutoMerge('squash');
  const singleLayerDialog = getLastDialog();
  assert.ok(singleLayerDialog);
  singleLayerDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 2);
  assert.deepEqual(actionCalls[1].extra, {
    expectedHeadSha: 'sha42',
    stackNumber: 7,
    expectedStackHeads: [{ number: 42, headSha: 'sha42' }]
  });

  // 4. Draft layer, closed layer, missing stackAutoMerge capability, stale stackFresh all gate stack auto-merge
  panel.stackLayers = [
    { number: 41, title: 'Draft base', state: 'open', headSha: 'sha41', mergeable: 'mergeable', position: 1, isDraft: true },
    { number: 42, title: 'Top', state: 'open', headSha: 'sha42', mergeable: 'mergeable', position: 2, isDraft: false }
  ];
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, '请先将待合并的所有草稿 PR 标记为就绪。');

  panel.stackLayers[0].isDraft = false;
  panel.stackLayers[0].state = 'closed';
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, '请先重新打开下层已关闭的 PR 再操作。');

  panel.stackLayers[0].state = 'open';
  panel.stackFresh = false;
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /刷新/);

  // 5. Cancel stack auto-merge works EVEN WHEN stackFresh === false and headSha === '', sending ONLY stackNumber
  panel.detail = { ...panel.detail, headSha: '', autoMergeEnabled: true, autoMergeMethod: 'squash' };
  assert.equal(panel.autoMergeStatusBadgeText(), '自动合并已开启 · squash');
  panel.error = '';
  clearLastDialog();
  panel.confirmDisableAutoMerge();
  const disableDialog = getLastDialog();
  assert.ok(disableDialog);
  assert.equal(disableDialog.title, '取消 Stack 自动合并？');
  disableDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 3);
  assert.equal(actionCalls[2].action, 'disable-auto-merge');
  assert.equal(actionCalls[2].mergeMethod, '');
  assert.deepEqual(actionCalls[2].extra, { stackNumber: 7 });
  assert.equal('expectedHeadSha' in actionCalls[2].extra, false);
  assert.equal('expectedStackHeads' in actionCalls[2].extra, false);

  // 6. On stack action error, stackFresh becomes false
  connection.pullRequestAction = async () => { throw new Error('stack action rejected'); };
  panel.stackFresh = true;
  panel.detail = { ...panel.detail, headSha: 'sha42', autoMergeEnabled: false };
  await panel.runAction('enable-auto-merge', 'squash', {
    expectedHeadSha: 'sha42',
    stackNumber: 7,
    expectedStackHeads: [
      { number: 41, headSha: 'sha41' },
      { number: 42, headSha: 'sha42' }
    ]
  });
  assert.equal(panel.stackFresh, false);
  assert.match(panel.error, /stack action rejected/);

  // 7. When stack refresh fails for a previously confirmed Stack PR, stackNumber is retained for cancel while enable-auto-merge stays blocked;
  //    for a different unconfirmed PR on a stackActions-capable host, hasStack stays false and single-PR auto-merge is blocked
  connection.pullRequestAction = async (ref, action, mergeMethod, updateMethod, extra) => {
    actionCalls.push({ ref, action, mergeMethod, updateMethod, extra });
    return {};
  };
  connection.pullRequestStack = async () => { throw new Error('stack api timeout'); };
  await panel.open(row(42));
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.hasStack(), true);
  assert.equal(panel.stackNumber, 7);
  assert.equal(panel.canTriggerAutoMerge(), false);
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /Stack 状态检查失败/);

  await panel.open(row(43));
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.hasStack(), false);
  assert.equal(panel.canTriggerAutoMerge(), false);
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /Stack 状态检查失败/);

  // 8. UI renders active badge, stack auto-merge button, disable hint, and wires confirmDisableAutoMerge
  assert.match(source, /自动合并已开启/);
  assert.match(source, /开启 Stack 自动合并/);
  assert.match(source, /取消 Stack 自动合并/);
  assert.match(source, /取消自动合并/);
  assert.match(source, /this\.confirmDisableAutoMerge\(\)/);
  assert.match(source, /this\.autoMergeBlockedReason\(\)/);
});

test('Finding #2: failed Stack refresh retains confirmed stackNumber for disable-auto-merge, isolates PRs/envs, blocks unknown-number stack cancellation, and clears cache on confirmed non-stack', async () => {
  const { panel, connection } = harness();
  const actionCalls = [];
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestAction = async (ref, action, mergeMethod, updateMethod, extra) => {
    actionCalls.push({ ref, action, mergeMethod, updateMethod, extra });
    return {};
  };
  let detailOverride = () => ({});
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    state: 'open',
    draft: false,
    headSha: 'sha-' + ref.number,
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge', 'disable-auto-merge'],
    autoMergeEnabled: true,
    autoMergeMethod: 'squash',
    stacks: true,
    stackActions: true,
    stackAutoMerge: true,
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: true },
    activity: {},
    ...detailOverride(ref)
  });

  // 1. Confirm PR #100 belongs to Stack #42 on env-1
  connection.pullRequestStack = async () => ({
    stack: {
      number: 42,
      base: 'main',
      layers: [
        { number: 99, title: 'Base', state: 'open', headSha: 'sha-99', isDraft: false, position: 1 },
        { number: 100, title: 'Top', state: 'open', headSha: 'sha-100', isDraft: false, position: 2 }
      ]
    }
  });
  await panel.open(row(100));
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.stackFresh, true);
  assert.equal(panel.stackCheckFailed, false);

  // Refresh PR #100 when pullRequestStack fails: retains stackNumber=42, keeps stackFresh=false
  connection.pullRequestStack = async () => { throw new Error('stack api 503'); };
  await panel.open(row(100));
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.stackError, 'stack api 503');
  assert.match(panel.stackLookupNotice(), /Stack #42.*stack api 503/);

  // enable-auto-merge and stack merge stay blocked while stackFresh === false
  panel.detail = { ...panel.detail, autoMergeEnabled: false };
  assert.equal(panel.canTriggerAutoMerge(), false);
  clearLastDialog();
  panel.confirmAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /Stack 状态检查失败/);
  assert.equal(panel.stackMergeHeads(), undefined);
  clearLastDialog();
  panel.confirmStackMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /Stack 状态检查失败/);

  // disable-auto-merge STILL retains stackNumber=42 (never silently narrows to single PR)
  panel.detail = { ...panel.detail, autoMergeEnabled: true };
  panel.error = '';
  assert.deepEqual(panel.disableAutoMergeTarget(), {
    allowed: true,
    stackNumber: 42,
    isStackCancel: true,
    reason: ''
  });
  clearLastDialog();
  panel.confirmDisableAutoMerge();
  const retainedCancelDialog = getLastDialog();
  assert.ok(retainedCancelDialog);
  assert.equal(retainedCancelDialog.title, '取消 Stack 自动合并？');
  assert.match(retainedCancelDialog.message, /Stack #42/);
  retainedCancelDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.equal(actionCalls[0].action, 'disable-auto-merge');
  assert.deepEqual(actionCalls[0].extra, { stackNumber: 42 });

  // Direct runAction('disable-auto-merge') without stackNumber refuses while Stack #42 is retained
  panel.error = '';
  await panel.runAction('disable-auto-merge');
  assert.equal(actionCalls.length, 1);
  assert.match(panel.error, /Stack #42/);

  // Closing and reopening PR #100 while pullRequestStack still fails still retains Stack #42
  panel.closeDetail();
  assert.equal(panel.stackNumber, undefined);
  await panel.open(row(100));
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);

  // 2. Switching to a different PR or a different environment does NOT leak Stack #42
  await panel.open(row(101));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.disableAutoMergeTarget().stackNumber, undefined);

  connection.config = { environment: { environmentId: 'env-2' } };
  await panel.open(row(100));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.disableAutoMergeTarget().stackNumber, undefined);

  // Switching back to env-1 + PR #100 restores Stack #42
  connection.config = { environment: { environmentId: 'env-1' } };
  await panel.open(row(100));
  assert.equal(panel.stackNumber, 42);

  // 3. Known stack membership (row.stackSize > 1) with failed pullRequestStack and no confirmed stackNumber BLOCKS cancellation
  await panel.open({ ...row(200), stackSize: 3, stackPosition: 2 });
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  const blockedTarget = panel.disableAutoMergeTarget();
  assert.equal(blockedTarget.allowed, false);
  assert.equal(blockedTarget.stackNumber, undefined);
  assert.match(blockedTarget.reason, /Stack 信息查询失败.*Stack 编号/);
  assert.match(panel.stackLookupNotice(), /Stack 信息查询失败.*stack api 503/);

  clearLastDialog();
  panel.confirmDisableAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /Stack 信息查询失败.*Stack 编号/);

  panel.error = '';
  await panel.runAction('disable-auto-merge');
  assert.equal(actionCalls.length, 1);
  assert.match(panel.error, /Stack 信息查询失败.*Stack 编号/);

  // Known stack membership via detail.autoMergePlan.scope === 'stack' (without stackNumber) ALSO blocks cancellation
  detailOverride = () => ({ autoMergePlan: { scope: 'stack' } });
  await panel.open(row(201));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.disableAutoMergeTarget().allowed, false);
  clearLastDialog();
  panel.confirmDisableAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /Stack 信息查询失败/);

  // Known stackNumber directly on detail.autoMergePlan recovers stack cancel even when pullRequestStack fails
  detailOverride = () => ({ autoMergePlan: { scope: 'stack', stackNumber: 88 } });
  await panel.open(row(202));
  assert.equal(panel.stackNumber, 88);
  assert.equal(panel.stackFresh, false);
  assert.deepEqual(panel.disableAutoMergeTarget(), {
    allowed: true,
    stackNumber: 88,
    isStackCancel: true,
    reason: ''
  });
  detailOverride = () => ({});

  // Retrying stack lookup on PR #200 recovers stackNumber=55 and unblocks Stack cancellation
  await panel.open({ ...row(200), stackSize: 3, stackPosition: 2 });
  assert.equal(panel.disableAutoMergeTarget().allowed, false);
  connection.pullRequestStack = async () => ({
    stack: {
      number: 55,
      base: 'main',
      layers: [
        { number: 199, title: 'Base', state: 'open', headSha: 'sha-199', position: 1 },
        { number: 200, title: 'Top', state: 'open', headSha: 'sha-200', position: 2 }
      ]
    }
  });
  await panel.retryStackLookup();
  assert.equal(panel.stackNumber, 55);
  assert.equal(panel.stackFresh, true);
  assert.equal(panel.stackCheckFailed, false);
  assert.equal(panel.stackLookupNotice(), '');
  clearLastDialog();
  panel.confirmDisableAutoMerge();
  const recoveredDialog = getLastDialog();
  assert.ok(recoveredDialog);
  assert.equal(recoveredDialog.title, '取消 Stack 自动合并？');
  recoveredDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 2);
  assert.deepEqual(actionCalls[1].extra, { stackNumber: 55 });

  // 4. Confirmed non-stack PR clears stale stack cache and allows single-PR disable-auto-merge
  connection.pullRequestStack = async () => ({ stack: null });
  await panel.open(row(100));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackFresh, true);
  assert.equal(panel.stackCheckFailed, false);
  assert.deepEqual(panel.disableAutoMergeTarget(), {
    allowed: true,
    stackNumber: undefined,
    isStackCancel: false,
    reason: ''
  });
  clearLastDialog();
  panel.confirmDisableAutoMerge();
  const singleCancelDialog = getLastDialog();
  assert.ok(singleCancelDialog);
  assert.equal(singleCancelDialog.title, '取消自动合并？');
  singleCancelDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 3);
  assert.equal(actionCalls[2].action, 'disable-auto-merge');
  assert.equal(actionCalls[2].extra, undefined);

  // Subsequent failed refresh on PR #100 does NOT resurrect cleared Stack #42
  connection.pullRequestStack = async () => { throw new Error('transient error'); };
  await panel.open(row(100));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackCheckFailed, true);

  // 5. UI surfaces failed lookup notice + Retry button before offering cancellation and gates cancel button on target.allowed
  assert.match(source, /this\.stackLookupNotice\(\)/);
  assert.match(source, /重试 Stack 查询/);
  assert.match(source, /this\.retryStackLookup\(\)/);
  assert.match(source, /this\.detail\.actions\.includes\('disable-auto-merge'\) && this\.disableAutoMergeTarget\(\)\.allowed/);
});

test('Finding #2 Round 2: cached 42 vs fresh autoMergePlan 88 + failed stack lookup blocks cancel, stale open dialogs refuse after stack:null or stackFresh=false, and incomplete stack reply blocks single-PR cancel', async () => {
  const { panel, connection } = harness();
  const actionCalls = [];
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestAction = async (ref, action, mergeMethod, updateMethod, extra) => {
    actionCalls.push({ ref, action, mergeMethod, updateMethod, extra });
    return {};
  };
  let detailOverride = () => ({});
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'PR ' + ref.number,
    body: '',
    state: 'open',
    draft: false,
    headSha: 'sha-' + ref.number,
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge', 'disable-auto-merge'],
    autoMergeEnabled: true,
    autoMergeMethod: 'squash',
    stacks: true,
    stackActions: true,
    stackAutoMerge: true,
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: true },
    activity: {},
    ...detailOverride(ref)
  });

  // Scenario 1: Cache Stack 42, refresh same PR with autoMergePlan.stackNumber = 88, then fail pullRequestStack -> BLOCKED (never sends 42!)
  connection.pullRequestStack = async () => ({
    stack: {
      number: 42,
      base: 'main',
      layers: [
        { number: 99, title: 'Base', state: 'open', headSha: 'sha-99', isDraft: false, position: 1 },
        { number: 100, title: 'Top', state: 'open', headSha: 'sha-100', isDraft: false, position: 2 }
      ]
    }
  });
  await panel.open(row(100));
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.stackFresh, true);

  detailOverride = () => ({ autoMergePlan: { scope: 'stack', stackNumber: 88 } });
  connection.pullRequestStack = async () => { throw new Error('stack lookup 503'); };
  await panel.open(row(100));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  const conflictTarget = panel.disableAutoMergeTarget();
  assert.equal(conflictTarget.allowed, false);
  assert.equal(conflictTarget.stackNumber, undefined);
  assert.equal(conflictTarget.reason, 'Stack 编号与最新 PR 详情不一致，请先刷新确认 Stack 后再取消自动合并。');

  clearLastDialog();
  panel.confirmDisableAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.equal(panel.error, 'Stack 编号与最新 PR 详情不一致，请先刷新确认 Stack 后再取消自动合并。');

  // Direct runAction with stale 42 or without stackNumber is ALSO refused inside runAction
  panel.error = '';
  await panel.runAction('disable-auto-merge', '', { stackNumber: 42 });
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /不一致/);

  panel.error = '';
  await panel.runAction('disable-auto-merge');
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /不一致/);

  // Even a subsequent refresh where autoMergePlan has no stackNumber and pullRequestStack still fails NEVER resurrects stale 42
  detailOverride = () => ({ autoMergePlan: { scope: 'stack' } });
  await panel.open(row(100));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.disableAutoMergeTarget().allowed, false);
  assert.equal(actionCalls.length, 0);

  // Recovering with a fresh stack lookup for 88 clears conflict and unblocks Stack 88 cancel
  detailOverride = () => ({ autoMergePlan: { scope: 'stack', stackNumber: 88 } });
  connection.pullRequestStack = async () => ({
    stack: {
      number: 88,
      base: 'main',
      layers: [
        { number: 99, title: 'Base', state: 'open', headSha: 'sha-99', isDraft: false, position: 1 },
        { number: 100, title: 'Top', state: 'open', headSha: 'sha-100', isDraft: false, position: 2 }
      ]
    }
  });
  await panel.retryStackLookup();
  assert.equal(panel.stackNumber, 88);
  assert.equal(panel.stackFresh, true);
  assert.equal(panel.disableAutoMergeTarget().allowed, true);
  assert.equal(panel.disableAutoMergeTarget().stackNumber, 88);

  // Scenario 2: Existing open cancel dialog for Stack 42 MUST NOT dispatch 42 after refresh reports { stack: null }
  detailOverride = () => ({});
  connection.pullRequestStack = async () => ({
    stack: {
      number: 42,
      base: 'main',
      layers: [
        { number: 109, title: 'Base', state: 'open', headSha: 'sha-109', isDraft: false, position: 1 },
        { number: 110, title: 'Top', state: 'open', headSha: 'sha-110', isDraft: false, position: 2 }
      ]
    }
  });
  await panel.open(row(110));
  assert.equal(panel.stackNumber, 42);
  clearLastDialog();
  panel.confirmDisableAutoMerge();
  const staleCancelDialog = getLastDialog();
  assert.ok(staleCancelDialog);
  assert.match(staleCancelDialog.message, /Stack #42/);

  // Refresh reports explicit non-Stack { stack: null }
  connection.pullRequestStack = async () => ({ stack: null });
  await panel.open(row(110));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackFresh, true);

  // Confirming the stale open cancel dialog is BLOCKED (never dispatches 42!)
  panel.error = '';
  staleCancelDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /Stack 状态已变化/);

  // Direct runAction('disable-auto-merge', '', { stackNumber: 42 }) is ALSO blocked when live target is non-stack
  panel.error = '';
  await panel.runAction('disable-auto-merge', '', { stackNumber: 42 });
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /Stack 状态已变化/);

  // Scenario 3: Existing open merge & enable-auto-merge dialogs MUST NOT dispatch when stackFresh becomes false (failed refresh)
  detailOverride = () => ({ autoMergeEnabled: false });
  connection.pullRequestStack = async () => ({
    stack: {
      number: 42,
      base: 'main',
      layers: [
        { number: 119, title: 'Base', state: 'open', headSha: 'sha-119', isDraft: false, position: 1 },
        { number: 120, title: 'Top', state: 'open', headSha: 'sha-120', isDraft: false, position: 2 }
      ]
    }
  });
  await panel.open(row(120));
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.stackFresh, true);

  // Open Stack merge dialog, Stack enable-auto-merge dialog, and single-PR merge dialog while stackFresh === true
  clearLastDialog();
  panel.confirmStackMerge();
  const staleStackMergeDialog = getLastDialog();
  assert.ok(staleStackMergeDialog);

  clearLastDialog();
  panel.confirmAutoMerge('squash');
  const staleAutoMergeDialog = getLastDialog();
  assert.ok(staleAutoMergeDialog);

  clearLastDialog();
  panel.confirmMerge('squash');
  const staleSingleMergeDialog = getLastDialog();
  assert.ok(staleSingleMergeDialog);

  // Now a refresh fails so stackFresh becomes false (while stackNumber=42 and stackLayers remain retained!)
  connection.pullRequestStack = async () => { throw new Error('stack timeout'); };
  await panel.open(row(120));
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);

  // Confirming ALL THREE stale dialogs is BLOCKED inside runAction — zero RPCs sent!
  panel.error = '';
  staleStackMergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /尚未刷新完成或已过期/);

  panel.error = '';
  staleAutoMergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /尚未刷新完成或已过期/);

  panel.error = '';
  staleSingleMergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /尚未刷新完成或已过期/);

  // Direct runAction calls while stackFresh === false are ALSO blocked
  panel.error = '';
  await panel.runAction('merge', 'squash', {
    expectedHeadSha: 'sha-120',
    stackNumber: 42,
    expectedStackHeads: [
      { number: 119, headSha: 'sha-119' },
      { number: 120, headSha: 'sha-120' }
    ]
  });
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /尚未刷新完成或已过期/);

  panel.error = '';
  await panel.runAction('enable-auto-merge', 'squash', {
    expectedHeadSha: 'sha-120',
    stackNumber: 42,
    expectedStackHeads: [
      { number: 119, headSha: 'sha-119' },
      { number: 120, headSha: 'sha-120' }
    ]
  });
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /尚未刷新完成或已过期/);

  // Single-PR enable-auto-merge dialog opened on stack:null is ALSO blocked if stackFresh becomes false or PR joins a stack
  connection.pullRequestStack = async () => ({ stack: null });
  await panel.open(row(125));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackFresh, true);
  clearLastDialog();
  panel.confirmAutoMerge('squash');
  const staleSingleAutoDialog = getLastDialog();
  assert.ok(staleSingleAutoDialog);
  connection.pullRequestStack = async () => { throw new Error('stack timeout'); };
  await panel.open(row(125));
  assert.equal(panel.stackFresh, false);
  panel.error = '';
  staleSingleAutoDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /尚未刷新完成或已过期/);

  connection.pullRequestStack = async () => ({
    stack: {
      number: 77,
      base: 'main',
      layers: [
        { number: 124, title: 'Base', state: 'open', headSha: 'sha-124', isDraft: false, position: 1 },
        { number: 125, title: 'Top', state: 'open', headSha: 'sha-125', isDraft: false, position: 2 }
      ]
    }
  });
  await panel.open(row(125));
  assert.equal(panel.stackNumber, 77);
  assert.equal(panel.stackFresh, true);
  panel.error = '';
  staleSingleAutoDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /Stack 状态已变化/);

  // Scenario 4: pullRequestStack reply containing layers (or size > 1) WITHOUT stackNumber is NOT fresh, preserves membership, and BLOCKS single-PR disable-auto-merge
  detailOverride = () => ({ autoMergeEnabled: true });
  connection.pullRequestStack = async () => ({
    layers: [
      { number: 129, title: 'Base', state: 'open', headSha: 'sha-129', position: 1 },
      { number: 130, title: 'Top', state: 'open', headSha: 'sha-130', position: 2 }
    ],
    stackNumber: undefined
  });
  await panel.open(row(130));
  assert.equal(panel.stackNumber, undefined);
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.stackError, 'Stack 信息缺少编号，请刷新重试');
  assert.equal(panel.stackLayers.length, 2);
  const incompleteTarget = panel.disableAutoMergeTarget();
  assert.equal(incompleteTarget.allowed, false);
  assert.equal(incompleteTarget.stackNumber, undefined);
  assert.match(incompleteTarget.reason, /缺少编号/);

  clearLastDialog();
  panel.confirmDisableAutoMerge();
  assert.equal(getLastDialog(), undefined);
  assert.match(panel.error, /缺少编号/);

  panel.error = '';
  await panel.runAction('disable-auto-merge');
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /缺少编号/);

  // Also verify incomplete reply does NOT wipe previously confirmed Stack #42 on PR #120
  connection.pullRequestStack = async () => ({
    layers: [
      { number: 119, title: 'Base', state: 'open', headSha: 'sha-119', position: 1 },
      { number: 120, title: 'Top', state: 'open', headSha: 'sha-120', position: 2 }
    ],
    stackNumber: undefined
  });
  await panel.open(row(120));
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.stackError, 'Stack 信息缺少编号，请刷新重试');
  assert.equal(panel.stackNumber, 42);
  assert.equal(panel.disableAutoMergeTarget().isStackCancel, true);
  assert.equal(panel.disableAutoMergeTarget().stackNumber, 42);
  // Single-PR cancel without stackNumber is still blocked!
  panel.error = '';
  await panel.runAction('disable-auto-merge');
  assert.equal(actionCalls.length, 0);
  assert.match(panel.error, /Stack #42/);

  // Also verify size > 1 with empty layers and no stackNumber blocks single-PR cancel
  connection.pullRequestStack = async () => ({ stack: { size: 2, layers: [] } });
  await panel.open(row(131));
  assert.equal(panel.stackFresh, false);
  assert.equal(panel.stackCheckFailed, true);
  assert.equal(panel.stackError, 'Stack 信息缺少编号，请刷新重试');
  assert.equal(panel.disableAutoMergeTarget().allowed, false);
  panel.error = '';
  await panel.runAction('disable-auto-merge');
  assert.equal(actionCalls.length, 0);
});

test('Round 3 #2: single-PR merge and enable-auto-merge reject stale expectedHeadSha after PR refreshes to a new head', async () => {
  const { panel, connection } = harness();
  let currentSha = 'aaa';
  const actionCalls = [];
  connection.config = { environment: { environmentId: 'env-1' } };
  connection.pullRequestDetail = async (ref) => ({
    ...row(ref.number),
    title: 'Single PR ' + ref.number,
    body: '',
    headSha: currentSha,
    mergeMethods: ['squash'],
    mergeable: 'mergeable',
    actions: ['merge', 'enable-auto-merge'],
    stackActions: false,
    capabilities: { stacks: false, stackActions: false, stackAutoMerge: false },
    activity: {}
  });
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.pullRequestStack = async () => ({ stack: null });
  connection.pullRequestAction = async (ref, action, extra) => {
    actionCalls.push({ ref, action, extra });
    return {};
  };

  await panel.open(row(55));
  clearLastDialog();
  panel.confirmMerge('squash');
  const staleMergeDialog = getLastDialog();
  assert.ok(staleMergeDialog);

  clearLastDialog();
  panel.confirmAutoMerge();
  const staleAutoDialog = getLastDialog();
  assert.ok(staleAutoDialog);

  // Same PR refreshes to new head 'bbb' before user confirms old dialogs
  currentSha = 'bbb';
  await panel.open(row(55));
  assert.equal(panel.detail.headSha, 'bbb');

  await staleMergeDialog.secondaryButton.action();
  assert.equal(actionCalls.length, 0, 'stale single-PR merge dialog must not dispatch aaa after refresh to bbb');
  assert.match(panel.error, /最新提交已更新/);

  panel.error = '';
  await staleAutoDialog.secondaryButton.action();
  assert.equal(actionCalls.length, 0, 'stale single-PR enable-auto-merge dialog must not dispatch aaa after refresh to bbb');
  assert.match(panel.error, /最新提交已更新/);
});

test('Batch 7A Round 1 #2 & #4: revoking workflowsEnabled or orchestration:read clears aboutWorkflowRuns, drops in-flight response, and fail-closes when scope is undefined', async () => {
  const { panel, connection } = harness();
  let scopeAllowed = undefined;
  let aboutCalls = 0;
  const aboutDeferred = [];
  const sampleRunReply = {
    runs: [{
      runId: 'wf-run-1',
      workflow: 'pr-review',
      version: 1,
      title: 'Review PR #88',
      status: 'waiting',
      detail: null,
      result: null,
      pauses: 0,
      retired: false,
      resumesAt: null,
      parentRunId: null,
      parentStep: null,
      startedAt: '2026-11-28T00:00:00Z',
      updatedAt: '2026-11-28T00:01:00Z',
      endedAt: null
    }],
    questions: []
  };

  connection.ready = true;
  connection.workflowsEnabled = true;
  connection.currentEnvironmentId = () => 'env-a';
  connection.canScope = (scope) => (scope === 'orchestration:read' ? scopeAllowed : true);
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.workflowRunsAbout = () => {
    aboutCalls += 1;
    return new Promise((resolve) => aboutDeferred.push(resolve));
  };

  // 1. Fail-closed when canScope('orchestration:read') === undefined
  await panel.open({ ...row(88), url: 'https://github.com/org/repo/pull/88' });
  assert.equal(aboutCalls, 0);
  assert.deepEqual(panel.aboutWorkflowRuns, []);

  // 2. When scope resolves to true and refreshTick fires, fetches and populates aboutWorkflowRuns
  scopeAllowed = true;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  await wait();
  assert.equal(aboutCalls, 1);
  aboutDeferred.shift()(sampleRunReply);
  await wait();
  assert.equal(panel.aboutWorkflowRuns.length, 1);
  assert.equal(panel.aboutWorkflowRuns[0].run.runId, 'wf-run-1');

  // 3. Disabling workflowsEnabled + refreshTick clears aboutWorkflowRuns immediately
  connection.workflowsEnabled = false;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  assert.deepEqual(panel.aboutWorkflowRuns, []);

  // Re-enable and reload
  connection.workflowsEnabled = true;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  await wait();
  assert.equal(aboutCalls, 2);
  aboutDeferred.shift()(sampleRunReply);
  await wait();
  assert.equal(panel.aboutWorkflowRuns.length, 1);

  // 4. Revoking orchestration:read (false or undefined) + refreshTick clears aboutWorkflowRuns immediately
  scopeAllowed = false;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  assert.deepEqual(panel.aboutWorkflowRuns, []);

  // 5. In-flight workflowRunsAbout dropped when workflowsEnabled turns false before reply arrives
  scopeAllowed = true;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  await wait();
  assert.equal(aboutCalls, 3);
  connection.workflowsEnabled = false;
  aboutDeferred.shift()(sampleRunReply);
  await wait();
  assert.deepEqual(panel.aboutWorkflowRuns, []);

  // 6. In-flight workflowRunsAbout invalidated by refreshTick on scope downgrade stays dropped even if scope later returns
  connection.workflowsEnabled = true;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  await wait();
  assert.equal(aboutCalls, 4);
  const staleResolve = aboutDeferred.shift();
  scopeAllowed = undefined;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  scopeAllowed = true;
  staleResolve(sampleRunReply);
  await wait();
  assert.deepEqual(panel.aboutWorkflowRuns, []);
});

test('Batch 7A Round 1 #3: openTarget strictly requires matching localId and environmentId and never falls back to current connection', async () => {
  const panel = new PanelHarness();
  panel.alive = true;
  panel.projectId = '';
  panel.activeLocalId = 'loc-a';

  const callsA = [];
  const callsB = [];
  let envIdB = 'env-b';
  let readyB = true;
  let mutateEnvDuringFetch = false;

  const makeConn = (tag, calls, getEnvId, getReady) => ({
    get ready() { return getReady(); },
    workflowsEnabled: false,
    generationValue: () => 1,
    currentEnvironmentId: () => getEnvId(),
    canScope: () => true,
    listPullRequests: async () => ({ rows: [], errors: [], nextCursor: '' }),
    pullRequestDetail: async (ref) => {
      calls.push(ref.number);
      if (tag === 'B' && mutateEnvDuringFetch) {
        envIdB = 'env-mutated';
      }
      return {
        projectId: ref.projectId,
        repository: ref.repository,
        number: ref.number,
        title: tag + ' PR #' + ref.number,
        body: '',
        activity: {}
      };
    },
    pullRequestActivity: async () => ({ comments: [], threads: [], commits: [] }),
    pullRequestDiff: async () => diff('src/' + tag + '.ts'),
    pullRequestChecks: async () => undefined,
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined
  });

  const connA = makeConn('A', callsA, () => 'env-a', () => true);
  const connB = makeConn('B', callsB, () => envIdB, () => readyB);
  const registryMap = new Map([['loc-a', connA]]);

  panel.connection = connA;
  panel.connectionFor = (id) => registryMap.get(id);
  panel.environments = [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Env B', enabled: true }
  ];

  // 1. Target B removed from registry -> MUST NOT fall back to connA!
  await panel.openFromTarget({
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'proj-shared',
    repository: 'org/repo',
    number: 42,
    nonce: 1
  });
  assert.deepEqual(callsA, []);
  assert.deepEqual(callsB, []);
  assert.equal(panel.selected, undefined);
  assert.equal(panel.detailConnection, undefined);
  assert.match(panel.error, /不可用|不匹配/);

  // 2. Target B present in registry but offline -> refused, zero calls to connA or connB
  registryMap.set('loc-b', connB);
  readyB = false;
  panel.error = '';
  await panel.openFromTarget({
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'proj-shared',
    repository: 'org/repo',
    number: 42,
    nonce: 2
  });
  assert.deepEqual(callsA, []);
  assert.deepEqual(callsB, []);
  assert.equal(panel.selected, undefined);
  assert.match(panel.error, /不可用|不匹配/);

  // 3. Target B ready, but its live environmentId does not match target.environmentId -> refused
  readyB = true;
  envIdB = 'env-wrong';
  panel.error = '';
  await panel.openFromTarget({
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'proj-shared',
    repository: 'org/repo',
    number: 42,
    nonce: 3
  });
  assert.deepEqual(callsA, []);
  assert.deepEqual(callsB, []);
  assert.equal(panel.selected, undefined);
  assert.match(panel.error, /不可用|不匹配/);

  // 4. Target B matches initially, but environmentId drifts while detail is in-flight -> open() rejects post-response
  envIdB = 'env-b';
  mutateEnvDuringFetch = true;
  panel.error = '';
  await panel.openFromTarget({
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'proj-shared',
    repository: 'org/repo',
    number: 42,
    nonce: 4
  });
  assert.deepEqual(callsA, []);
  assert.deepEqual(callsB, [42]);
  assert.equal(panel.selected, undefined);
  assert.equal(panel.detailConnection, undefined);
  assert.match(panel.error, /不匹配/);

  // 5. Target B matches both localId and environmentId -> opens strictly on connB
  envIdB = 'env-b';
  mutateEnvDuringFetch = false;
  panel.error = '';
  await panel.openFromTarget({
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'proj-shared',
    repository: 'org/repo',
    number: 42,
    nonce: 5
  });
  assert.deepEqual(callsA, []);
  assert.deepEqual(callsB, [42, 42]);
  assert.equal(panel.detailConnection, connB);
  assert.equal(panel.detail.title, 'B PR #42');
});

test('Batch 7A Round 1 #7: openTarget invokes onConsumeOpenTarget immediately once on both failure and success', async () => {
  const panel = new PanelHarness();
  panel.alive = true;
  panel.projectId = '';
  const consumed = [];
  const statuses = [];
  const connB = {
    ready: true,
    workflowsEnabled: false,
    generationValue: () => 1,
    currentEnvironmentId: () => 'env-b',
    canScope: () => true,
    listPullRequests: async () => ({ rows: [], errors: [], nextCursor: '' }),
    pullRequestDetail: async (ref) => ({
      projectId: ref.projectId,
      repository: ref.repository,
      number: ref.number,
      title: 'PR #' + ref.number,
      body: '',
      activity: {}
    }),
    pullRequestActivity: async () => ({ comments: [], threads: [], commits: [] }),
    pullRequestDiff: async () => diff('src/b.ts'),
    pullRequestChecks: async () => undefined,
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined
  };
  panel.connectionFor = (id) => (id === 'loc-b' ? connB : undefined);
  panel.onStatus = (msg) => statuses.push(msg);
  panel.onConsumeOpenTarget = (token) => {
    consumed.push(token);
    if (panel.openTarget && panel.openTarget.nonce === token) {
      panel.openTarget = undefined;
    }
  };

  // 1. Unavailable target via openTargetChanged still consumes once and clears parent openTarget
  panel.openTarget = {
    localId: 'loc-missing',
    environmentId: 'env-missing',
    projectId: 'p1',
    repository: 'org/repo',
    number: 9,
    nonce: 101
  };
  panel.openTargetChanged();
  await wait();
  assert.deepEqual(consumed, [101]);
  assert.equal(panel.openTarget, undefined);
  assert.equal(panel.selected, undefined);
  assert.ok(statuses.length >= 1);

  // 2. Valid target via aboutToAppear consumes once and opens detail without re-firing on duplicate openTargetChanged
  const fresh = new PanelHarness();
  const consumedFresh = [];
  fresh.projectId = '';
  fresh.connectionFor = (id) => (id === 'loc-b' ? connB : undefined);
  fresh.onConsumeOpenTarget = (token) => {
    consumedFresh.push(token);
    if (fresh.openTarget && fresh.openTarget.nonce === token) {
      fresh.openTarget = undefined;
    }
  };
  fresh.openTarget = {
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'p1',
    repository: 'org/repo',
    number: 10,
    nonce: 202
  };
  fresh.aboutToAppear();
  await wait();
  assert.deepEqual(consumedFresh, [202]);
  assert.equal(fresh.openTarget, undefined);
  assert.equal(fresh.detail.number, 10);
  // Repeating same nonce must not re-consume
  fresh.openTarget = {
    localId: 'loc-b',
    environmentId: 'env-b',
    projectId: 'p1',
    repository: 'org/repo',
    number: 10,
    nonce: 202
  };
  fresh.openTargetChanged();
  assert.deepEqual(consumedFresh, [202]);
});

test('Batch 7A Round 2 #3: openTarget requires non-empty environmentId, never backfills from client, consumes target, and reports error', async () => {
  const panel = new PanelHarness();
  panel.alive = true;
  panel.projectId = '';
  const detailCalls = [];
  const consumed = [];
  const statuses = [];
  const connB = {
    ready: true,
    workflowsEnabled: false,
    generationValue: () => 1,
    currentEnvironmentId: () => 'env-b',
    canScope: () => true,
    listPullRequests: async () => ({ rows: [], errors: [], nextCursor: '' }),
    pullRequestDetail: async (ref) => {
      detailCalls.push(ref.number);
      return {
        projectId: ref.projectId,
        repository: ref.repository,
        number: ref.number,
        title: 'PR #' + ref.number,
        body: '',
        activity: {}
      };
    },
    pullRequestActivity: async () => ({ comments: [], threads: [], commits: [] }),
    pullRequestDiff: async () => diff('src/b.ts'),
    pullRequestChecks: async () => undefined,
    pullRequestStack: async () => ({ stack: null }),
    pullRequestReviewGuide: async () => undefined
  };
  panel.connection = connB;
  panel.connectionFor = (id) => (id === 'loc-b' ? connB : undefined);
  panel.environments = [{ localId: 'loc-b', environmentId: 'env-b', label: 'Env B', enabled: true }];
  panel.onStatus = (msg) => statuses.push(msg);
  panel.onConsumeOpenTarget = (token) => {
    consumed.push(token);
    if (panel.openTarget && panel.openTarget.nonce === token) {
      panel.openTarget = undefined;
    }
  };

  // 1. Missing environmentId (undefined) via openTargetChanged -> strictly rejected, consumed once, clear error
  const missingTarget = {
    localId: 'loc-b',
    projectId: 'p1',
    repository: 'org/repo',
    number: 77,
    nonce: 301
  };
  assert.equal(panel.resolveStrictTargetClient(missingTarget), undefined);
  panel.openTarget = missingTarget;
  panel.openTargetChanged();
  await wait();
  assert.deepEqual(consumed, [301]);
  assert.equal(panel.openTarget, undefined);
  assert.deepEqual(detailCalls, []);
  assert.equal(panel.selected, undefined);
  assert.equal(panel.detailConnection, undefined);
  assert.match(panel.error, /缺少环境标识/);
  assert.match(statuses.at(-1), /缺少环境标识/);

  // 2. Whitespace-only environmentId -> strictly rejected, never backfilled from connB, consumed once
  panel.error = '';
  const blankTarget = {
    localId: 'loc-b',
    environmentId: '   ',
    projectId: 'p1',
    repository: 'org/repo',
    number: 78,
    nonce: 302
  };
  assert.equal(panel.resolveStrictTargetClient(blankTarget), undefined);
  panel.openTarget = blankTarget;
  panel.openTargetChanged();
  await wait();
  assert.deepEqual(consumed, [301, 302]);
  assert.equal(panel.openTarget, undefined);
  assert.deepEqual(detailCalls, []);
  assert.equal(panel.selected, undefined);
  assert.match(panel.error, /缺少环境标识/);

  // 3. Direct openFromTarget call with empty environmentId also consumes target and refuses without RPC
  panel.error = '';
  await panel.openFromTarget({
    localId: 'loc-b',
    environmentId: '',
    projectId: 'p1',
    repository: 'org/repo',
    number: 79,
    nonce: 303
  });
  assert.deepEqual(consumed, [301, 302, 303]);
  assert.deepEqual(detailCalls, []);
  assert.equal(panel.selected, undefined);
  assert.match(panel.error, /缺少环境标识/);
});

test('Batch 7A Round 2 Extra #4: denied or workflows-off workflowRunsAbout remembers denied key across 5 refreshTicks and retries on access/generation change or manual refresh', async () => {
  const wire = await import(wireUrl);
  const { panel, connection, swapGeneration } = harness();
  let scopeAllowed = true;
  let aboutCalls = 0;
  let refreshAccessCalls = 0;
  let mode = 'auth-denied';
  const sampleRunReply = {
    runs: [{
      runId: 'wf-run-ok',
      workflow: 'pr-review',
      version: 1,
      title: 'Review PR #99',
      status: 'running',
      detail: null,
      result: null,
      pauses: 0,
      retired: false,
      resumesAt: null,
      parentRunId: null,
      parentStep: null,
      startedAt: '2026-11-28T00:00:00Z',
      updatedAt: '2026-11-28T00:01:00Z',
      endedAt: null
    }],
    questions: []
  };

  connection.ready = true;
  connection.workflowsEnabled = true;
  connection.currentEnvironmentId = () => 'env-a';
  connection.canScope = (scope) => (scope === 'orchestration:read' ? scopeAllowed : true);
  connection.refreshSessionAccess = async () => { refreshAccessCalls += 1; };
  connection.pullRequestDiff = async () => diff('src/a.ts');
  connection.workflowRunsAbout = async () => {
    aboutCalls += 1;
    if (mode === 'auth-denied') {
      throw new wire.RpcFailure('没有查看工作流的权限', true, 'EnvironmentAuthorizationError', 'forbidden', 'not authorized');
    }
    if (mode === 'workflows-off') {
      throw new Error('Workflows are off on this server');
    }
    return sampleRunReply;
  };

  // 1. Open PR #99 -> rejected by EnvironmentAuthorizationError -> calls refreshSessionAccess once and remembers deniedKey
  await panel.open({ ...row(99), url: 'https://github.com/org/repo/pull/99' });
  await wait();
  assert.equal(aboutCalls, 1);
  assert.equal(refreshAccessCalls, 1);
  assert.deepEqual(panel.aboutWorkflowRuns, []);

  // 2. Five consecutive refreshTicks with unchanged access/generation MUST NOT fire any additional RPCs
  for (let i = 0; i < 5; i += 1) {
    panel.refreshTick += 1;
    panel.onRefreshTick();
    await wait();
  }
  assert.equal(aboutCalls, 1, '5 refreshTicks after auth denial must still total only 1 workflowRunsAbout RPC');
  assert.equal(refreshAccessCalls, 1);

  // 3. Reconnecting (generation changes) invalidates deniedKey and retries -> workflows-off also remembered across 5 ticks
  mode = 'workflows-off';
  swapGeneration();
  panel.refreshTick += 1;
  panel.onRefreshTick();
  await wait();
  assert.equal(aboutCalls, 2);
  assert.equal(refreshAccessCalls, 2);
  assert.deepEqual(panel.aboutWorkflowRuns, []);
  for (let i = 0; i < 5; i += 1) {
    panel.refreshTick += 1;
    panel.onRefreshTick();
    await wait();
  }
  assert.equal(aboutCalls, 2, '5 refreshTicks after workflows-off denial must not re-request');

  // 4. Explicit manual refresh (open / force=true) clears aboutWorkflowDeniedKey and succeeds once server allows
  mode = 'ok';
  await panel.open({ ...row(99), url: 'https://github.com/org/repo/pull/99' });
  await wait();
  assert.equal(aboutCalls, 3);
  assert.equal(panel.aboutWorkflowRuns.length, 1);
  assert.equal(panel.aboutWorkflowRuns[0].run.runId, 'wf-run-ok');

  // 5. Scope drop + re-grant also clears deniedKey so recovery works automatically
  mode = 'auth-denied';
  await panel.loadAboutWorkflowRuns(connection, panel.selected, panel.detail, 'project', true);
  assert.equal(aboutCalls, 4);
  assert.deepEqual(panel.aboutWorkflowRuns, []);
  for (let i = 0; i < 3; i += 1) {
    panel.refreshTick += 1;
    panel.onRefreshTick();
    await wait();
  }
  assert.equal(aboutCalls, 4);
  scopeAllowed = false;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  mode = 'ok';
  scopeAllowed = true;
  panel.refreshTick += 1;
  panel.onRefreshTick();
  await wait();
  assert.equal(aboutCalls, 5);
  assert.equal(panel.aboutWorkflowRuns.length, 1);
});
