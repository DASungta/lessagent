import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, r5Url } from './load-core.mjs';

const source = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const reads = source.slice(source.indexOf('  private alive:'), source.indexOf('  private async saveEdit()'));
const { PanelHarness, getLastDialog, clearLastDialog } = await import(data(compile(`
  import { configEnvironmentId } from ${JSON.stringify(wireUrl)};
  import { buildStackMergeHeads, computeHunkWordDiffs, firstPullRequestCursor, hasPullRequestCursors, isPullRequestFileViewed,
    isStalePullRequestHeadError, mergePullRequestRows, normalizePullRequestCursors, orderParsedDiffFilesForReview,
    parseDiff, parsePullRequestStack, pinPullRequestMutation, pullRequestErrorDetail, pullRequestPatch, pullRequestPinMatches,
    pullRequestProjectChoices, pullRequestRef, reviewCommentDraft, tagPullRequestRows } from ${JSON.stringify(r5Url)};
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
    onDetailChange = () => {};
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
    stackLayers = []; stackNumber = undefined; reviewedHeadSha = ''; draftsStaleHead = false;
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

  // 1. Single-PR merge pins SHA at dialog open time
  clearLastDialog();
  panel.confirmMerge('squash');
  const mergeDialog = getLastDialog();
  assert.ok(mergeDialog);
  assert.match(mergeDialog.message, /aaaa111/);
  // Mutate live detail.headSha BEFORE user clicks confirm
  panel.detail = { ...panel.detail, headSha: 'bbbb999988887777' };
  mergeDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 1);
  assert.equal(actionCalls[0].action, 'merge');
  assert.equal(actionCalls[0].mergeMethod, 'squash');
  assert.equal(actionCalls[0].extra.expectedHeadSha, 'aaaa111122223333');

  // 2. Auto-merge pins SHA at dialog open time
  panel.detail = { ...panel.detail, headSha: 'cccc333344445555' };
  clearLastDialog();
  panel.confirmAutoMerge();
  const autoDialog = getLastDialog();
  assert.ok(autoDialog);
  assert.match(autoDialog.message, /cccc333/);
  panel.detail = { ...panel.detail, headSha: 'dddd666677778888' };
  autoDialog.secondaryButton.action();
  await wait();
  assert.equal(actionCalls.length, 2);
  assert.equal(actionCalls[1].action, 'enable-auto-merge');
  assert.equal(actionCalls[1].extra.expectedHeadSha, 'cccc333344445555');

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
  panel.detail = { ...panel.detail, number: 99, headSha: 'mutated-sha' };
  panel.stackNumber = 999;
  panel.stackLayers[1].headSha = 'mutated-layer-sha';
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
