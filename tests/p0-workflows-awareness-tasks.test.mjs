import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { compile, composerUrl, data, projectsUrl, r4Url } from './load-core.mjs';
import * as Awareness from '../entry/src/main/ets/protocol/Awareness.ts';
import { EnvironmentAwarenessEngine } from '../tools/harmony-push-bridge/awareness-engine.mjs';
import { BridgeShellState } from '../tools/harmony-push-bridge/shell-state.mjs';

const require = createRequire(import.meta.url);
const deveco = process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents';
const ts = require(deveco + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const wireMod = await import(wireUrl);

const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const Workflows = await import(data(compile(workflowsSource)));

const scheduledTasksSource = (await readFile(new URL('../entry/src/main/ets/protocol/ScheduledTasks.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Composer'", JSON.stringify(composerUrl))
  .replace("'./R4'", JSON.stringify(r4Url))
  .replace("'./Projects'", JSON.stringify(projectsUrl));
const ScheduledTasks = await import(data(compile(scheduledTasksSource)));

const phase1Vectors = JSON.parse(
  await readFile(new URL('./upstream-golden/phase1-vectors.json', import.meta.url), 'utf8')
);

const two = (v) => String(v).padStart(2, '0');
const at = (minute, second = 0) => `2026-11-01T00:${two(minute)}:${two(second)}.000Z`;

function makeRun(runId, fields = {}) {
  return {
    runId,
    workflow: 'release',
    version: 1,
    title: runId,
    status: 'running',
    detail: null,
    result: null,
    pauses: 0,
    retired: false,
    resumesAt: null,
    parentRunId: null,
    parentStep: null,
    startedAt: at(0),
    updatedAt: at(0),
    endedAt: null,
    ...fields
  };
}

function makeQuestion(runId, name = 'approve', fields = {}) {
  return {
    runId,
    name,
    request: { title: `Decide ${name}?`, choices: ['Yes', 'No'] },
    askedAt: at(1),
    thread: null,
    ...fields
  };
}

function makeStep(name, kind, from, to, fields = {}) {
  return {
    name,
    kind,
    status: to === null ? 'running' : 'completed',
    attempts: 1,
    detail: null,
    threadId: null,
    environmentId: null,
    result: null,
    said: null,
    startedAt: from,
    endedAt: to,
    ...fields
  };
}

// ============================================================================
// 1. P0-09 Durable Workflows: progress, unlisted, bounded list integrity, detail
// ============================================================================

test('P0-09: WorkflowRun parses progress accurately and ignores malformed progress without dropping the run', () => {
  const snapshot = Workflows.parseWorkflowRunsSnapshot({
    workflows: [{ name: 'release', version: 1, triggers: ['manual'] }],
    runs: [
      makeRun('r-active', {
        progress: {
          done: 3,
          failed: 0,
          step: { name: 'agent-review', kind: 'agent', status: 'running', startedAt: at(2) }
        }
      }),
      makeRun('r-null-step', {
        progress: { done: 5, failed: 1, step: null }
      }),
      makeRun('r-bad-step', {
        progress: { done: 2, failed: 0, step: { name: '', kind: 'agent' } }
      }),
      makeRun('r-bad-progress', {
        progress: { done: -1, failed: 0, step: null }
      })
    ],
    questions: []
  });

  assert.equal(snapshot.runs.length, 4);
  assert.deepEqual(snapshot.runs[0].progress, {
    done: 3,
    failed: 0,
    step: { name: 'agent-review', kind: 'agent', status: 'running', startedAt: at(2) }
  });
  assert.deepEqual(snapshot.runs[1].progress, { done: 5, failed: 1, step: null });
  assert.deepEqual(snapshot.runs[2].progress, { done: 2, failed: 0, step: null });
  assert.equal(snapshot.runs[3].progress, undefined);

  assert.equal(
    Workflows.workflowRunProgressSummary(snapshot.runs[0].progress),
    '已完成 3 步 · 当前：agent review'
  );
  assert.equal(
    Workflows.workflowRunProgressSummary(snapshot.runs[1].progress),
    '已完成 5 步 · 失败 1 步'
  );
  assert.equal(Workflows.workflowRunProgressSummary({ done: 0, failed: 0, step: null }), '');
  assert.equal(Workflows.workflowRunProgressSummary(undefined), '');
});

test('P0-09: WorkflowRunsSnapshot & WorkflowRunsChange handle unlisted and never infer question closure from bounded runs', () => {
  const initial = Workflows.parseWorkflowRunsUpdate({
    workflows: [{ name: 'release', version: 1, triggers: ['manual'] }],
    runs: [makeRun('r-newest', { startedAt: at(5) }), makeRun('r-older', { startedAt: at(1) })],
    questions: [
      makeQuestion('r-older', 'q-older', { askedAt: at(2) }),
      makeQuestion('r-unlisted', 'q-unlisted', { askedAt: at(1) })
    ],
    unlisted: { runs: 4, questions: 7 }
  });
  assert.deepEqual(initial.unlisted, { runs: 4, questions: 7 });
  assert.equal(Workflows.hasUnlistedWorkflowItems(initial.unlisted), true);
  assert.match(Workflows.workflowUnlistedNotice(initial.unlisted), /4.*待处理运行.*7.*未回答提问/);

  // Bounded list drops `r-older` via `removed` WITHOUT listing `q-older` or `q-unlisted` in `closed`:
  // BOTH open questions MUST remain open!
  const deltaWithUnlisted = Workflows.parseWorkflowRunsUpdate({
    _tag: 'changed',
    runs: [makeRun('r-brand-new', { startedAt: at(6) })],
    removed: ['r-older'],
    questions: [],
    closed: [],
    unlisted: { runs: 5, questions: 7 }
  });
  assert.deepEqual(deltaWithUnlisted.unlisted, { runs: 5, questions: 7 });

  const afterDrop = Workflows.applyWorkflowRunsUpdate(initial, deltaWithUnlisted);
  assert.deepEqual(afterDrop.runs.map((r) => r.runId), ['r-brand-new', 'r-newest']);
  assert.deepEqual(
    afterDrop.questions.map((q) => [q.runId, q.name]),
    [['r-unlisted', 'q-unlisted'], ['r-older', 'q-older']],
    'questions must NEVER be closed solely because their run left the bounded runs list'
  );
  assert.deepEqual(afterDrop.unlisted, { runs: 5, questions: 7 });

  // Explicit `closed` closes only the named question; omitting `unlisted` clears it (upstream WorkflowEngine contract: absent when 0).
  const deltaClose = Workflows.parseWorkflowRunsUpdate({
    _tag: 'changed',
    runs: [],
    removed: [],
    questions: [],
    closed: [{ runId: 'r-older', name: 'q-older' }]
  });
  assert.equal(deltaClose.unlisted, undefined);
  const afterClose = Workflows.applyWorkflowRunsUpdate(afterDrop, deltaClose);
  assert.deepEqual(afterClose.questions.map((q) => [q.runId, q.name]), [['r-unlisted', 'q-unlisted']]);
  assert.equal(afterClose.unlisted, undefined);
  assert.equal(Workflows.hasUnlistedWorkflowItems(afterClose.unlisted), false);
  assert.equal(Workflows.workflowUnlistedNotice(afterClose.unlisted), '');

  // Full snapshot replaces unlisted completely.
  const fullReplacement = Workflows.applyWorkflowRunsUpdate(afterDrop, Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-only')],
    questions: [],
    unlisted: { runs: 2, questions: 0 }
  }));
  assert.deepEqual(fullReplacement.unlisted, { runs: 2, questions: 0 });
  assert.match(Workflows.workflowUnlistedNotice(fullReplacement.unlisted), /2 个待处理运行/);

  // Questions with identical askedAt sort deterministically by runId then name.
  const tieSorted = Workflows.applyWorkflowRunsUpdate(undefined, {
    _tag: 'changed',
    runs: [],
    removed: [],
    questions: [
      makeQuestion('r-b', 'q-2', { askedAt: at(1) }),
      makeQuestion('r-a', 'q-2', { askedAt: at(1) }),
      makeQuestion('r-a', 'q-1', { askedAt: at(1) })
    ],
    closed: []
  });
  assert.deepEqual(
    tieSorted.questions.map((q) => `${q.runId}:${q.name}`),
    ['r-a:q-1', 'r-a:q-2', 'r-b:q-2']
  );
});

test('P0-09: WorkflowRunDetail parses questions & children, and withWorkflowRun / workflowRunChildren merge bounded views', () => {
  const detail = Workflows.parseWorkflowRunDetail({
    run: makeRun('r-parent', { status: 'waiting', detail: 'child-check' }),
    steps: [makeStep('child-check', 'wait', at(1), null)],
    references: [],
    questions: [
      makeQuestion('r-parent', 'confirm-deploy', { askedAt: at(2) }),
      { broken: true }
    ],
    children: [
      makeRun('r-child-unlisted', {
        workflow: 'sub-verify',
        title: 'Verify Staging',
        parentRunId: 'r-parent',
        parentStep: 'child-check',
        status: 'paused',
        startedAt: at(1),
        updatedAt: at(3)
      }),
      null
    ]
  });

  assert.equal(detail.questions.length, 1);
  assert.equal(detail.questions[0].name, 'confirm-deploy');
  assert.equal(detail.children.length, 1);
  assert.equal(detail.children[0].runId, 'r-child-unlisted');

  // Older servers omitting questions / children default to [].
  const legacyDetail = Workflows.parseWorkflowRunDetail({ run: makeRun('r-legacy'), steps: [] });
  assert.deepEqual(legacyDetail.questions, []);
  assert.deepEqual(legacyDetail.children, []);

  // withWorkflowRun injects an unlisted run + its open questions without duplicating existing ones.
  const boundedSnap = Workflows.parseWorkflowRunsSnapshot({
    workflows: [{ name: 'release', version: 1, triggers: [] }],
    runs: [makeRun('r-other')],
    questions: [],
    unlisted: { runs: 1, questions: 1 }
  });
  const enriched = Workflows.withWorkflowRun(boundedSnap, detail);
  assert.deepEqual(enriched.runs.map((r) => r.runId), ['r-other', 'r-parent']);
  assert.deepEqual(enriched.questions.map((q) => q.name), ['confirm-deploy']);
  assert.deepEqual(enriched.unlisted, { runs: 1, questions: 1 });
  assert.equal(Workflows.withWorkflowRun(enriched, detail), enriched);

  // workflowRunChildren prefers live snapshot copy while keeping unlisted children from detail.
  const liveChild = makeRun('r-child-live', { parentRunId: 'r-parent', status: 'completed', endedAt: at(4) });
  const staleLiveChild = makeRun('r-child-live', { parentRunId: 'r-parent', status: 'running' });
  const node = {
    run: detail.run,
    questions: [],
    children: [{ run: liveChild, questions: [], children: [] }]
  };
  const mergedChildren = Workflows.workflowRunChildren(node, {
    ...detail,
    children: [detail.children[0], staleLiveChild]
  });
  assert.deepEqual(
    mergedChildren.map((c) => [c.runId, c.status]),
    [['r-child-unlisted', 'paused'], ['r-child-live', 'completed']]
  );
});

test('P0-09: WorkflowsPanel renders progress, unlisted truncation notice, and unbounded badge indicator', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/WorkflowsPanel.ets', import.meta.url), 'utf8');
  assert.ok(source.includes('workflowRunProgressSummary('), 'WorkflowsPanel must render run.progress summary');
  assert.ok(source.includes('workflowUnlistedNotice('), 'WorkflowsPanel must format unlisted notice');
  assert.ok(source.includes('列表已截断'), 'WorkflowsPanel must show clear truncation notice');
  assert.ok(source.includes('this.progressRow(node, node.run.progress)'), 'WorkflowsPanel must render progressRow');

  // Execute WorkflowsPanel.computeState directly to verify bounded-list model invariants
  const helperCode = source.slice(
    source.indexOf('const TAB_ORDER:'),
    source.indexOf('function workflowBadgeTone(')
  );
  const emptyFn = source.slice(
    source.indexOf('function emptyWorkflowPanelState('),
    source.indexOf('@Component\nexport struct WorkflowsPanel')
  );
  const classBody = source.slice(
    source.indexOf('  private computeState(): WorkflowPanelComputed'),
    source.indexOf('  private emptyTabMessage(')
  );
  const compiled = ts.transpileModule(
    `${helperCode}\n${emptyFn}\nreturn class {\n${classBody}\n}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  const Panel = new Function(
    'defaultWorkflowListTab',
    'groupWorkflowRuns',
    'hasUnlistedWorkflowItems',
    'listedWorkflowRuns',
    'workflowQuestionKinds',
    'workflowRunAsksKind',
    'workflowRunLists',
    'workflowRunsForTab',
    'workflowUnlistedNotice',
    compiled
  )(
    Workflows.defaultWorkflowListTab,
    Workflows.groupWorkflowRuns,
    Workflows.hasUnlistedWorkflowItems,
    Workflows.listedWorkflowRuns,
    Workflows.workflowQuestionKinds,
    Workflows.workflowRunAsksKind,
    Workflows.workflowRunLists,
    Workflows.workflowRunsForTab,
    Workflows.workflowUnlistedNotice
  );

  const panel = Object.assign(new Panel(), {
    entries: [
      {
        localId: 'loc-1',
        environmentId: 'env-1',
        label: 'Mac',
        connected: true,
        workflowsEnabled: true,
        loading: false,
        error: '',
        snapshot: Workflows.parseWorkflowRunsSnapshot({
          workflows: [{ name: 'release', version: 1, triggers: [] }],
          runs: [],
          questions: [],
          unlisted: { runs: 3, questions: 5 }
        })
      }
    ],
    pickedTab: '',
    selectedKind: null,
    showSkippedByEnv: {},
    panelState: undefined
  });

  const computed = panel.computeState();
  panel.panelState = computed;
  assert.equal(computed.hasAnyRuns, true, 'unlisted runs must prevent false empty-state screen');
  assert.equal(computed.hasVisibleContent, true, 'unlisted notice must keep section visible');
  assert.equal(computed.totalUnlistedRuns, 3);
  assert.equal(computed.totalUnlistedQuestions, 5);
  assert.match(computed.sections[0].unlistedNotice, /3.*5/);
  assert.equal(panel.tabItems(computed.needsYouCount)[0].label, '待你处理 +');
});

test('P0-09: WorkflowRunPanel surfaces detail.questions & detail.children (including unlisted runs) and routes child selection via onSelectRun/onOpenRun', async () => {
  const panelSource = await readFile(new URL('../entry/src/main/ets/components/WorkflowRunPanel.ets', import.meta.url), 'utf8');
  assert.ok(panelSource.includes('onSelectRun: ((runId: string) => void) | undefined = undefined;'));
  assert.ok(panelSource.includes('childrenCard()'), 'WorkflowRunPanel must render dedicated childrenCard');
  assert.ok(panelSource.includes('this.selectChildRun('), 'WorkflowRunPanel must route child clicks via selectChildRun');

  const helperSlice = panelSource.slice(
    panelSource.indexOf('function questionDraftKey('),
    panelSource.indexOf('@Component\nstruct WorkflowQuestionCard')
  );
  const methodsSlice = panelSource.slice(
    panelSource.indexOf('  private hasReadAccess(): boolean'),
    panelSource.indexOf('  private toggleQuick(')
  );
  const selectSlice = panelSource.slice(
    panelSource.indexOf('  private findChildNode('),
    panelSource.indexOf('  private stateOf(')
  );
  const compiled = ts.transpileModule(
    `${helperSlice}\nreturn class {\n${methodsSlice}\n${selectSlice}\n}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  const Panel = new Function(
    'RpcFailure',
    'allWorkflowRunNodes',
    'buildWorkflowFeed',
    'buildWorkflowTimeline',
    'groupWorkflowRuns',
    'isWorkflowAccessDeniedOrDisabledError',
    'isWorkflowAuthorizationError',
    'isWorkflowDisabledError',
    'parseWorkflowRunDetail',
    'workflowPausedBeat',
    'workflowQuestionKey',
    'workflowRunRefreshKey',
    compiled
  )(
    wireMod.RpcFailure,
    Workflows.allWorkflowRunNodes,
    Workflows.buildWorkflowFeed,
    Workflows.buildWorkflowTimeline,
    Workflows.groupWorkflowRuns,
    Workflows.isWorkflowAccessDeniedOrDisabledError,
    Workflows.isWorkflowAuthorizationError,
    Workflows.isWorkflowDisabledError,
    Workflows.parseWorkflowRunDetail,
    Workflows.workflowPausedBeat,
    Workflows.workflowQuestionKey,
    Workflows.workflowRunRefreshKey
  );

  const unlistedDetail = {
    run: makeRun('r-unlisted', { status: 'waiting', detail: 'sub-step' }),
    steps: [
      makeStep('ask-deploy', 'ask', at(1), null),
      makeStep('sub-step', 'wait', at(1), null)
    ],
    references: [],
    questions: [
      makeQuestion('r-unlisted', 'ask-deploy', { askedAt: at(1) }),
      makeQuestion('r-unlisted', 'loose-check', { askedAt: at(2) })
    ],
    children: [
      makeRun('r-child-1', {
        workflow: 'verify',
        title: 'Run Integration',
        parentRunId: 'r-unlisted',
        parentStep: 'sub-step',
        status: 'running',
        startedAt: at(1),
        updatedAt: at(2)
      })
    ]
  };

  const conn = {
    ready: true,
    workflowsEnabled: true,
    generationValue: () => 1,
    canScope: () => true,
    workflowRunDetail: async () => unlistedDetail
  };
  const selectedViaSelectRun = [];
  const selectedViaOpenRun = [];
  const panel = Object.assign(new Panel(), {
    connection: conn,
    localId: 'loc-a',
    environmentId: 'env-a',
    environmentLabel: 'Mac',
    runId: 'r-unlisted',
    // Snapshot does NOT contain r-unlisted (it fell outside the 500-item bounded list)
    snapshot: Workflows.parseWorkflowRunsSnapshot({
      workflows: [],
      runs: [makeRun('r-recent')],
      questions: [],
      unlisted: { runs: 1, questions: 2 }
    }),
    snapshotRevision: 1,
    canRead: true,
    workflowsEnabled: true,
    canOperate: true,
    onOpenRun: (id) => selectedViaOpenRun.push(id),
    onSelectRun: (id) => selectedViaSelectRun.push(id),
    onRefreshList: () => {},
    onAccessDeniedOrDisabled: () => {},
    detail: undefined,
    detailLoading: false,
    detailError: '',
    accessRevoked: false,
    accessRevokedDisabled: false,
    activeNode: undefined,
    activeTimeline: undefined,
    questionDraftReasons: new Map(),
    questionDraftChoices: new Map(),
    questionSubmittingChoices: new Map(),
    questionSubmitErrors: new Map(),
    questionReasonExpanded: new Map(),
    draftVersion: 0,
    nowMs: Date.parse(at(5)),
    alive: true,
    detailGeneration: 0,
    detailInFlight: false,
    detailInFlightTarget: '',
    detailInFlightClient: undefined,
    detailInFlightClientGen: -1,
    detailRefreshQueued: false,
    lastDetailRefreshKey: '',
    lastTargetKey: 'loc-a\0r-unlisted',
    actionSeq: 0,
    acting: false,
    questionSubmitSeqs: new Map()
  });

  await panel.loadDetail(true);
  assert.equal(panel.activeNode?.run.runId, 'r-unlisted');
  assert.deepEqual(
    panel.activeNode.questions.map((q) => q.name),
    ['ask-deploy', 'loose-check'],
    'unlisted run detail.questions must populate activeNode.questions'
  );
  assert.deepEqual(
    panel.activeNode.children.map((c) => c.run.runId),
    ['r-child-1'],
    'detail.children must populate activeNode.children'
  );
  assert.equal(
    panel.activeTimeline.beats.some((b) => b.kind === 'run' && b.childRun?.runId === 'r-child-1'),
    true,
    'timeline wait step must link to detail.children'
  );
  assert.deepEqual(
    panel.activeTimeline.looseQuestions.map((q) => q.name),
    ['loose-check'],
    'unmatched open detail.questions must surface in looseQuestions'
  );

  // User types draft reason for unlisted run's open question; snapshot refresh MUST NOT wipe it!
  panel.updateQuestionDraft('env-a', unlistedDetail.questions[0], 'No', 'Need rollback plan');
  const draftKey = `env-a\0r-unlisted\0ask-deploy\0${at(1)}`;
  assert.equal(panel.questionDraftReasons.get(draftKey), 'Need rollback plan');
  panel.pruneClosedQuestionDrafts();
  assert.equal(panel.questionDraftReasons.get(draftKey), 'Need rollback plan');

  // Child selection prefers onSelectRun, falls back to onOpenRun
  panel.selectChildRun('r-child-1');
  assert.deepEqual(selectedViaSelectRun, ['r-child-1']);
  assert.deepEqual(selectedViaOpenRun, []);
  panel.onSelectRun = undefined;
  panel.selectChildRun('r-child-1');
  assert.deepEqual(selectedViaOpenRun, ['r-child-1']);

  // M5 regression 1: Listed run whose question closed MUST NOT resurrect stale detail.questions
  // solely because OTHER unlisted runs have snapshot.unlisted.questions > 0, and draft pruning
  // must stay strictly consistent with displayed questions.
  const listedRunOld = makeRun('r-listed', { status: 'waiting', updatedAt: at(2) });
  const listedQuestion = makeQuestion('r-listed', 'approve-prod', { askedAt: at(1) });
  const listedDetail = {
    run: listedRunOld,
    steps: [makeStep('approve-prod', 'ask', at(1), null)],
    references: [],
    questions: [listedQuestion],
    children: []
  };
  const listedConn = {
    ready: true,
    workflowsEnabled: true,
    generationValue: () => 1,
    canScope: () => true,
    workflowRunDetail: async () => listedDetail
  };
  const listedPanel = Object.assign(new Panel(), {
    connection: listedConn,
    localId: 'loc-a',
    environmentId: 'env-a',
    environmentLabel: 'Mac',
    runId: 'r-listed',
    snapshot: Workflows.parseWorkflowRunsSnapshot({
      workflows: [],
      runs: [listedRunOld],
      questions: [listedQuestion],
      unlisted: { runs: 2, questions: 4 }
    }),
    snapshotRevision: 1,
    canRead: true,
    workflowsEnabled: true,
    canOperate: true,
    onOpenRun: () => {},
    onSelectRun: () => {},
    onRefreshList: () => {},
    onAccessDeniedOrDisabled: () => {},
    detail: undefined,
    detailLoading: false,
    detailError: '',
    accessRevoked: false,
    accessRevokedDisabled: false,
    activeNode: undefined,
    activeTimeline: undefined,
    questionDraftReasons: new Map(),
    questionDraftChoices: new Map(),
    questionSubmittingChoices: new Map(),
    questionSubmitErrors: new Map(),
    questionReasonExpanded: new Map(),
    draftVersion: 0,
    nowMs: Date.parse(at(5)),
    alive: true,
    detailGeneration: 0,
    detailInFlight: false,
    detailInFlightTarget: '',
    detailInFlightClient: undefined,
    detailInFlightClientGen: -1,
    detailRefreshQueued: false,
    lastDetailRefreshKey: '',
    lastTargetKey: 'loc-a\0r-listed',
    actionSeq: 0,
    acting: false,
    questionSubmitSeqs: new Map()
  });

  await listedPanel.loadDetail(true);
  listedPanel.updateQuestionDraft('env-a', listedQuestion, 'No', 'Hold for QA');
  const listedDraftKey = `env-a\0r-listed\0approve-prod\0${at(1)}`;
  assert.deepEqual(listedPanel.activeNode.questions.map((q) => q.name), ['approve-prod']);
  assert.equal(listedPanel.questionDraftReasons.get(listedDraftKey), 'Hold for QA');

  // Snapshot confirms r-listed's question is now CLOSED, while OTHER runs still have unlisted.questions = 4.
  // Keep detail stale (still holding approve-prod) by making follow-up detail fetch hang.
  listedConn.workflowRunDetail = () => new Promise(() => {});
  listedPanel.snapshot = Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-listed', { status: 'running', updatedAt: at(3) })],
    questions: [],
    unlisted: { runs: 2, questions: 4 }
  });
  listedPanel.onSnapshotChange();
  assert.deepEqual(
    listedPanel.activeNode.questions,
    [],
    'closed question on listed run must NOT resurrect when other runs have unlisted.questions > 0'
  );
  assert.deepEqual(listedPanel.activeTimeline.looseQuestions, []);
  assert.equal(
    listedPanel.questionDraftReasons.has(listedDraftKey),
    false,
    'draft for closed question must be pruned consistently with displayed questions'
  );

  // M5 regression 2: Listed run with genuinely newer detail (detail.updatedAt > liveRun.updatedAt)
  // retains BOTH display and draft consistently (no split between shown question and pruned draft).
  const fresherQuestion = makeQuestion('r-listed', 'second-signoff', { askedAt: at(4) });
  listedPanel.detail = Workflows.parseWorkflowRunDetail({
    run: makeRun('r-listed', { status: 'waiting', updatedAt: at(4) }),
    steps: [makeStep('second-signoff', 'ask', at(4), null)],
    references: [],
    questions: [fresherQuestion],
    children: []
  });
  listedPanel.updateQuestionDraft('env-a', fresherQuestion, 'Yes', 'Ready to ship');
  const fresherDraftKey = `env-a\0r-listed\0second-signoff\0${at(4)}`;
  listedPanel.pruneClosedQuestionDrafts();
  listedPanel.syncViewState();
  assert.deepEqual(listedPanel.activeNode.questions.map((q) => q.name), ['second-signoff']);
  assert.equal(
    listedPanel.questionDraftReasons.get(fresherDraftKey),
    'Ready to ship',
    'draft must stay preserved whenever detail question is authoritatively displayed'
  );

  // M5 regression 3: Unlisted run whose server snapshot explicitly reports unlisted.questions = 0
  // drops stale detail questions AND prunes drafts in lockstep.
  panel.snapshot = Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-recent')],
    questions: [],
    unlisted: { runs: 1, questions: 0 }
  });
  panel.pruneClosedQuestionDrafts();
  panel.syncViewState();
  assert.deepEqual(panel.activeNode.questions, []);
  assert.equal(panel.questionDraftReasons.has(draftKey), false);

  // R2-H4 regression (exact Astra sequence):
  // Listed run with open question -> user fills draft -> new snapshot evicts the run from the
  // bounded 500-run list and increases unlisted.questions ->
  //   1) Immediately (before follow-up detail returns): questions.length === 1 AND draft is preserved!
  //   2) Follow-up workflows.getRunDetail returns the SAME open question -> questions.length === 1 AND draft is STILL preserved!
  //   3) Later authoritative workflows.getRunDetail confirms the question is closed (detail.questions = [])
  //      even while other unlisted runs still have unlisted.questions > 0 -> questions.length === 0 AND draft IS cleanly pruned!
  const evictRun = makeRun('r-evict', { status: 'waiting', updatedAt: at(2) });
  const evictQuestion = makeQuestion('r-evict', 'confirm-release', { askedAt: at(1) });
  const evictDetailOpen = {
    run: evictRun,
    steps: [makeStep('confirm-release', 'ask', at(1), null)],
    references: [],
    questions: [evictQuestion],
    children: []
  };
  let resolveEvictDetail;
  let evictDetailImpl = async () => evictDetailOpen;
  const evictConn = {
    ready: true,
    workflowsEnabled: true,
    generationValue: () => 1,
    canScope: () => true,
    workflowRunDetail: () => evictDetailImpl()
  };
  const evictPanel = Object.assign(new Panel(), {
    connection: evictConn,
    localId: 'loc-a',
    environmentId: 'env-a',
    environmentLabel: 'Mac',
    runId: 'r-evict',
    snapshot: Workflows.parseWorkflowRunsSnapshot({
      workflows: [],
      runs: [evictRun],
      questions: [evictQuestion],
      unlisted: { runs: 1, questions: 2 }
    }),
    snapshotRevision: 1,
    canRead: true,
    workflowsEnabled: true,
    canOperate: true,
    onOpenRun: () => {},
    onSelectRun: () => {},
    onRefreshList: () => {},
    onAccessDeniedOrDisabled: () => {},
    detail: undefined,
    detailLoading: false,
    detailError: '',
    accessRevoked: false,
    accessRevokedDisabled: false,
    activeNode: undefined,
    activeTimeline: undefined,
    questionDraftReasons: new Map(),
    questionDraftChoices: new Map(),
    questionSubmittingChoices: new Map(),
    questionSubmitErrors: new Map(),
    questionReasonExpanded: new Map(),
    draftVersion: 0,
    nowMs: Date.parse(at(5)),
    alive: true,
    detailGeneration: 0,
    detailInFlight: false,
    detailInFlightTarget: '',
    detailInFlightClient: undefined,
    detailInFlightClientGen: -1,
    detailRefreshQueued: false,
    lastDetailRefreshKey: '',
    lastTargetKey: 'loc-a\0r-evict',
    actionSeq: 0,
    acting: false,
    questionSubmitSeqs: new Map()
  });

  // Initial listed state: observe snapshot + load detail + user enters draft reason
  evictPanel.recordSnapshotQuestionTransitions();
  await evictPanel.loadDetail(true);
  evictPanel.updateQuestionDraft('env-a', evictQuestion, 'No', 'Wait for canary verification');
  const evictDraftKey = `env-a\0r-evict\0confirm-release\0${at(1)}`;
  assert.equal(evictPanel.activeNode.questions.length, 1);
  assert.equal(evictPanel.questionDraftReasons.get(evictDraftKey), 'Wait for canary verification');

  // Snapshot evicts r-evict from bounded runs (500 cap) and increases unlisted.questions (2 -> 3).
  // Hold the follow-up getRunDetail call so we can inspect the immediate post-snapshot state!
  evictDetailImpl = () => new Promise((resolve) => { resolveEvictDetail = resolve; });
  evictPanel.snapshot = Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-newer-501', { startedAt: at(10), updatedAt: at(10) })],
    questions: [],
    unlisted: { runs: 2, questions: 3 }
  });
  evictPanel.snapshotRevision = 2;
  evictPanel.onSnapshotChange();

  // Immediate state check BEFORE follow-up detail returns:
  assert.equal(
    evictPanel.activeNode.questions.length,
    1,
    'R2-H4: evicting run from bounded snapshot MUST NOT drop its open question immediately'
  );
  assert.equal(evictPanel.activeNode.questions[0].name, 'confirm-release');
  assert.equal(
    evictPanel.questionDraftReasons.get(evictDraftKey),
    'Wait for canary verification',
    'R2-H4: evicting run from bounded snapshot MUST NOT prematurely prune user answer draft'
  );

  // Follow-up authoritative detail returns the SAME open question -> question & draft remain intact!
  assert.equal(typeof resolveEvictDetail, 'function', 'onSnapshotChange must trigger follow-up getRunDetail');
  resolveEvictDetail(evictDetailOpen);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(evictPanel.activeNode.questions.length, 1);
  assert.equal(evictPanel.activeNode.questions[0].name, 'confirm-release');
  assert.equal(
    evictPanel.questionDraftReasons.get(evictDraftKey),
    'Wait for canary verification',
    'R2-H4: user draft must still be intact after authoritative detail returns same open question'
  );

  // Now another snapshot triggers a follow-up detail that authoritatively confirms confirm-release CLOSED
  // (detail.questions = []), while OTHER unlisted runs still keep unlisted.questions = 2.
  evictDetailImpl = async () => ({
    run: makeRun('r-evict', { status: 'running', updatedAt: at(6) }),
    steps: [makeStep('confirm-release', 'ask', at(1), at(6))],
    references: [],
    questions: [],
    children: []
  });
  evictPanel.snapshot = Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-newer-502', { startedAt: at(11), updatedAt: at(11) })],
    questions: [],
    unlisted: { runs: 2, questions: 2 }
  });
  evictPanel.snapshotRevision = 3;
  evictPanel.onSnapshotChange();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    evictPanel.activeNode.questions,
    [],
    'R2-H4: authoritative detail confirming closure must clear questions'
  );
  assert.equal(
    evictPanel.questionDraftReasons.has(evictDraftKey),
    false,
    'R2-H4: authoritative detail confirming closure must prune the closed question draft'
  );

  // R2-H4 bonus case: even when prior detail was stale (did NOT yet include q1 when q1 appeared in
  // snapshot.questions), evicting the run preserves q1 and user draft until fresh post-eviction detail arrives!
  const staleRun = makeRun('r-stale-evict', { status: 'waiting', updatedAt: at(3) });
  const staleQ = makeQuestion('r-stale-evict', 'late-q', { askedAt: at(3) });
  let resolveStaleDetail;
  const staleConn = {
    ready: true,
    workflowsEnabled: true,
    generationValue: () => 1,
    canScope: () => true,
    workflowRunDetail: () => new Promise((resolve) => { resolveStaleDetail = resolve; })
  };
  const stalePanel = Object.assign(new Panel(), {
    connection: staleConn,
    localId: 'loc-a',
    environmentId: 'env-a',
    environmentLabel: 'Mac',
    runId: 'r-stale-evict',
    snapshot: Workflows.parseWorkflowRunsSnapshot({
      workflows: [],
      runs: [staleRun],
      questions: [staleQ],
      unlisted: { runs: 0, questions: 0 }
    }),
    snapshotRevision: 1,
    canRead: true,
    workflowsEnabled: true,
    canOperate: true,
    onOpenRun: () => {},
    onSelectRun: () => {},
    onRefreshList: () => {},
    onAccessDeniedOrDisabled: () => {},
    // Detail was fetched earlier before late-q existed!
    detail: Workflows.parseWorkflowRunDetail({
      run: makeRun('r-stale-evict', { status: 'running', updatedAt: at(1) }),
      steps: [],
      references: [],
      questions: [],
      children: []
    }),
    detailLoading: false,
    detailError: '',
    accessRevoked: false,
    accessRevokedDisabled: false,
    activeNode: undefined,
    activeTimeline: undefined,
    questionDraftReasons: new Map(),
    questionDraftChoices: new Map(),
    questionSubmittingChoices: new Map(),
    questionSubmitErrors: new Map(),
    questionReasonExpanded: new Map(),
    draftVersion: 0,
    nowMs: Date.parse(at(5)),
    alive: true,
    detailGeneration: 0,
    detailInFlight: false,
    detailInFlightTarget: '',
    detailInFlightClient: undefined,
    detailInFlightClientGen: -1,
    detailRefreshQueued: false,
    lastDetailRefreshKey: '',
    lastTargetKey: 'loc-a\0r-stale-evict',
    actionSeq: 0,
    acting: false,
    questionSubmitSeqs: new Map()
  });
  stalePanel.recordSnapshotQuestionTransitions();
  stalePanel.syncViewState();
  stalePanel.updateQuestionDraft('env-a', staleQ, 'Yes', 'Keep this draft');
  const staleDraftKey = `env-a\0r-stale-evict\0late-q\0${at(3)}`;

  stalePanel.snapshot = Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-newer-cap', { startedAt: at(12), updatedAt: at(12) })],
    questions: [],
    unlisted: { runs: 1, questions: 1 }
  });
  stalePanel.snapshotRevision = 2;
  stalePanel.onSnapshotChange();
  assert.equal(stalePanel.activeNode.questions.length, 1);
  assert.equal(stalePanel.activeNode.questions[0].name, 'late-q');
  assert.equal(stalePanel.questionDraftReasons.get(staleDraftKey), 'Keep this draft');

  resolveStaleDetail({
    run: staleRun,
    steps: [makeStep('late-q', 'ask', at(3), null)],
    references: [],
    questions: [staleQ],
    children: []
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(stalePanel.activeNode.questions.length, 1);
  assert.equal(stalePanel.questionDraftReasons.get(staleDraftKey), 'Keep this draft');
});

test('M5: workflowNeedsYouCount prefers authoritative WorkflowCounts and includes unlisted backlog when falling back to snapshot', () => {
  const boundedSnap = Workflows.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun('r-paused', { status: 'paused' }), makeRun('r-waiting', { status: 'waiting' })],
    questions: [makeQuestion('r-waiting', 'q1')],
    unlisted: { runs: 2, questions: 5 }
  });

  // Authoritative server WorkflowCounts always wins (includes unlisted runs/questions accurately)
  assert.equal(
    Workflows.workflowNeedsYouCount(boundedSnap, { needsYou: 9, active: 15, total: 600 }),
    9
  );
  assert.equal(
    Workflows.workflowNeedsYouCount(undefined, { needsYou: 4, active: 6, total: 20 }),
    4
  );
  assert.equal(
    Workflows.workflowNeedsYouCount(boundedSnap, { needsYou: 0, active: 0, total: 10 }),
    0
  );

  // Without WorkflowCounts: fallback incorporates snapshot.unlisted so badge never ignores unlisted backlog
  assert.equal(Workflows.workflowNeedsYouCount(boundedSnap), 7); // 1 listed question + 1 listed paused + max(2, 5)
  assert.equal(
    Workflows.workflowNeedsYouCount(
      Workflows.parseWorkflowRunsSnapshot({
        workflows: [],
        runs: [],
        questions: [],
        unlisted: { runs: 3, questions: 0 }
      })
    ),
    3,
    'unlisted paused runs with 0 unlisted questions must still contribute to badge count'
  );
  assert.equal(
    Workflows.workflowNeedsYouCount(
      Workflows.parseWorkflowRunsSnapshot({
        workflows: [],
        runs: [makeRun('r-paused', { status: 'paused' })],
        questions: [makeQuestion('r-paused', 'q1')]
      })
    ),
    2
  );
  assert.equal(Workflows.workflowNeedsYouCount(undefined), 0);
});

// ============================================================================
// 2. P0-13 Scheduled Tasks: lastRunQueued / lastRunInProgress & real run status
// ============================================================================

test('P0-13: ScheduledTasks parses lastRunQueued/lastRunInProgress and achieves 12/12 golden parity', () => {
  const vectors = phase1Vectors.sections.scheduledTask.reportedScheduledRunStatus;
  assert.equal(vectors.length, 12);
  for (const vector of vectors) {
    assert.equal(
      ScheduledTasks.reportedScheduledRunStatus(vector.input),
      vector.expected,
      `scheduledTask golden vector mismatch: ${vector.id}`
    );
  }

  const baseRow = {
    id: 't-1',
    title: 'Nightly Check',
    prompt: 'Check build',
    enabled: true,
    schedule: { type: 'interval', everyMs: 60000 },
    projectId: 'p-1',
    threadId: null,
    workspaceStrategy: { type: 'root' },
    modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    updatedAt: '2026-11-20T00:00:00Z',
    nextRunAt: '2026-11-20T01:00:00Z',
    lastRunStatus: 'succeeded'
  };

  const snap = ScheduledTasks.scheduleSnapshot({
    timeZone: 'Asia/Shanghai',
    tasks: [
      { ...baseRow, id: 't-queued', lastRunQueued: true, lastRunInProgress: false },
      { ...baseRow, id: 't-running', lastRunQueued: false, lastRunInProgress: true },
      { ...baseRow, id: 't-both', lastRunQueued: true, lastRunInProgress: true },
      { ...baseRow, id: 't-legacy' }
    ]
  });

  assert.equal(snap.tasks[0].lastRunQueued, true);
  assert.equal(snap.tasks[0].lastRunInProgress, false);
  assert.equal(ScheduledTasks.reportedScheduledRunStatus(snap.tasks[0]), 'queued');

  assert.equal(snap.tasks[1].lastRunQueued, false);
  assert.equal(snap.tasks[1].lastRunInProgress, true);
  assert.equal(ScheduledTasks.reportedScheduledRunStatus(snap.tasks[1]), 'running');

  assert.equal(ScheduledTasks.reportedScheduledRunStatus(snap.tasks[2]), 'queued');

  assert.equal('lastRunQueued' in snap.tasks[3], false);
  assert.equal('lastRunInProgress' in snap.tasks[3], false);
  assert.equal(ScheduledTasks.reportedScheduledRunStatus(snap.tasks[3]), 'succeeded');
});

test('P0-13: ScheduledTasksPanel renders queued/running/succeeded/failed labels & tones via reportedScheduledRunStatus', async () => {
  const panelSource = await readFile(new URL('../entry/src/main/ets/components/ScheduledTasksPanel.ets', import.meta.url), 'utf8');
  assert.ok(panelSource.includes('reportedScheduledRunStatus(this.selected)'));
  assert.ok(panelSource.includes('reportedScheduledRunStatus(task)'));
  assert.ok(!panelSource.includes('this.runLabel(this.selected.lastRunStatus)'), 'must never pass raw lastRunStatus directly to runLabel');

  const helperSlice = panelSource.slice(
    panelSource.indexOf('  private runLabel(value: string)'),
    panelSource.indexOf('  private scheduleLabel(value: Object)')
  );
  const compiled = ts.transpileModule(
    `return class {\n${helperSlice}\n}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  const Helper = new Function(compiled)();
  const helper = new Helper();

  assert.equal(helper.runLabel('queued'), '排队中');
  assert.equal(helper.runLabel('running'), '运行中');
  assert.equal(helper.runLabel('succeeded'), '已成功');
  assert.equal(helper.runLabel('failed'), '失败');
  assert.equal(helper.runLabel('never'), '尚未运行');

  assert.equal(helper.runStatusTone('queued'), 'warning');
  assert.equal(helper.runStatusTone('running'), 'info');
  assert.equal(helper.runStatusTone('succeeded'), 'success');
  assert.equal(helper.runStatusTone('failed'), 'danger');
  assert.equal(helper.runStatusTone('never'), 'neutral');
});

// ============================================================================
// 3. P0-13 Awareness: all 6 upstream rules, 56/56 golden parity & Push Bridge
// ============================================================================

test('P0-13: Awareness achieves 56/56 golden parity across all 6 behavioral rules and turnItemCanChangeUserWait', () => {
  const section = phase1Vectors.sections.agentAwareness;
  assert.equal(
    section.projectThreadAwarenessV2.length +
      section.subagentUserWait.length +
      section.turnItemCanChangeUserWait.length,
    56
  );

  for (const vector of section.projectThreadAwarenessV2) {
    const thread = Awareness.awarenessThreadFromRaw({
      projectId: 'proj-synth',
      latestRunId: 'run-synth-1',
      latestRunCompletedAt: '',
      archivedAt: '',
      deletedAt: '',
      snoozedAt: '',
      snoozedUntil: '',
      pendingGuestMessageCount: 0,
      creationSource: 'web',
      ...vector.input.thread
    });
    const sub = vector.input.pendingSubagentRequest
      ? {
          requestId: vector.input.pendingSubagentRequest.requestId,
          updatedAt: vector.input.pendingSubagentRequest.updatedAt,
          waitsForInput: vector.input.pendingSubagentRequest.waitsForInput === true,
          childThreadId: 'child-synth-1'
        }
      : null;
    const actual = Awareness.projectThreadAwareness({
      environmentId: vector.input.environmentId,
      projectTitle: vector.input.project.title,
      thread,
      pendingSubagentRequest: sub
    });
    if (vector.expected === null) {
      assert.equal(actual, null, `expected null for ${vector.id}`);
      continue;
    }
    assert.ok(actual !== null, `expected non-null for ${vector.id}`);
    assert.deepEqual(
      {
        environmentId: actual.environmentId,
        threadId: actual.threadId,
        projectTitle: actual.projectTitle,
        threadTitle: actual.threadTitle,
        phase: actual.phase,
        headline: actual.headline,
        detail: actual.detail,
        modelTitle: actual.modelTitle,
        updatedAt: actual.updatedAt
      },
      {
        environmentId: vector.expected.environmentId,
        threadId: vector.expected.threadId,
        projectTitle: vector.expected.projectTitle,
        threadTitle: vector.expected.threadTitle,
        phase: vector.expected.phase,
        headline: vector.expected.headline,
        detail: vector.expected.detail ?? '',
        modelTitle: vector.expected.modelTitle,
        updatedAt: vector.expected.updatedAt
      },
      `projectThreadAwareness mismatch for ${vector.id}`
    );
    if (vector.expectedBackgroundWaitId !== undefined) {
      assert.equal(
        actual.requestId,
        vector.expectedBackgroundWaitId,
        `backgroundWaitId mismatch for ${vector.id}`
      );
    }
  }

  for (const vector of section.subagentUserWait) {
    const childThread = Awareness.awarenessThreadFromRaw({
      id: 'child-synth-1',
      projectId: 'proj-synth',
      title: 'Child Thread',
      status: vector.input.activityRunStatus ?? 'completed',
      latestRunId: 'run-child-1',
      latestRunCompletedAt: '',
      latestRunStopRequested: false,
      latestRunBackgroundWake: false,
      settledOverride: null,
      archivedAt: '',
      deletedAt: '',
      updatedAt: '2026-06-01T12:00:00.000Z',
      snoozedAt: '',
      snoozedUntil: '',
      pendingGuestMessageCount: 0,
      modelSelection: { instanceId: 'codex', model: 'gpt-5.4' },
      ...vector.input
    });
    assert.deepEqual(
      Awareness.subagentUserWait(childThread),
      vector.expected,
      `subagentUserWait mismatch for ${vector.id}`
    );
  }

  for (const item of section.turnItemCanChangeUserWait) {
    assert.equal(
      Awareness.turnItemCanChangeUserWait({ type: item.type }),
      item.expected,
      `turnItemCanChangeUserWait mismatch for ${item.type}`
    );
  }
});

test('P0-13: Awareness R1-R6 edge cases, view/raw parity, and re-marked background needsUserActionAt dedupe', () => {
  const baseRaw = {
    id: 'top-1',
    projectId: 'proj-1',
    title: 'Deploy Flow',
    status: 'completed',
    activityRunStatus: null,
    latestRunId: 'run-1',
    latestRunCompletedAt: '2026-06-01T12:00:00.000Z',
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    latestRunQuiet: false,
    delegatedFrom: null,
    settledOverride: null,
    archivedAt: null,
    deletedAt: null,
    updatedAt: '2026-06-01T12:00:00.000Z',
    snoozedAt: null,
    snoozedUntil: null,
    pendingGuestMessageCount: 0,
    creationSource: 'user',
    lineage: { relationshipToParent: 'root', parentThreadId: null, sideChat: false, workflowStep: false },
    pendingRuntimeRequest: null,
    pendingBackgroundTasks: [],
    modelSelection: { instanceId: 'codex', model: 'gpt-5.4' }
  };

  // Rule 1: latestRunQuiet suppresses completed only, never waiting_for_input / waiting_for_approval / failed
  assert.equal(
    Awareness.projectThreadAwareness({
      environmentId: 'env-1',
      projectTitle: 'Repo',
      thread: Awareness.awarenessThreadFromRaw({ ...baseRaw, latestRunQuiet: true })
    }),
    null
  );
  const quietBg = Awareness.projectThreadAwareness({
    environmentId: 'env-1',
    projectTitle: 'Repo',
    thread: Awareness.awarenessThreadFromRaw({
      ...baseRaw,
      latestRunQuiet: true,
      pendingBackgroundTasks: [
        { taskId: 'sso', kind: 'command', awaited: true, needsUserAction: true, needsUserActionAt: '2026-06-01T12:05:00.000Z' }
      ]
    })
  });
  assert.equal(quietBg.phase, 'waiting_for_input');
  assert.equal(quietBg.requestId, 'background:sso@2026-06-01T12:05:00.000Z');
  assert.equal(quietBg.dedupeKey, 'env-1|top-1|waiting_for_input|background:sso@2026-06-01T12:05:00.000Z');

  // Rule 2: delegatedFrom string or object suppresses completed/failed, never user wait; awarenessThreadFromView maps delegatedFromEnvironmentId
  assert.equal(
    Awareness.projectThreadAwareness({
      environmentId: 'env-1',
      projectTitle: 'Repo',
      thread: Awareness.awarenessThreadFromRaw({ ...baseRaw, delegatedFrom: 'env-peer:t-parent' })
    }),
    null
  );
  assert.equal(
    Awareness.projectThreadAwareness({
      environmentId: 'env-1',
      projectTitle: 'Repo',
      thread: Awareness.awarenessThreadFromView({
        id: 'top-1',
        projectId: 'proj-1',
        label: 'Deploy Flow',
        model: 'gpt-5.4',
        status: 'failed',
        activityRunStatus: '',
        latestRunId: 'run-1',
        latestRunCompletedAt: '2026-06-01T12:00:00.000Z',
        settledOverride: '',
        archivedAt: '',
        deletedAt: '',
        updatedAt: '2026-06-01T12:00:00.000Z',
        snoozedAt: '',
        snoozedUntil: '',
        pendingGuestMessageCount: 0,
        creationSource: 'user',
        lineageRelationship: 'root',
        lineageParentThreadId: '',
        lineageSideChat: false,
        lineageWorkflowStep: false,
        pendingKind: '',
        pendingAt: '',
        pendingUserOnly: false,
        pendingBackgroundTasks: [],
        delegatedFromEnvironmentId: 'env-peer',
        delegatedFromThreadId: 't-parent'
      })
    }),
    null
  );

  // Rule 4: sideChat ignores pendingRuntimeRequest, only bubbles needsUserAction background task
  const sideRuntimeOnly = Awareness.awarenessThreadFromRaw({
    ...baseRaw,
    id: 'side-1',
    status: 'waiting',
    activityRunStatus: 'waiting',
    lineage: { relationshipToParent: 'fork', parentThreadId: 'top-1', sideChat: true, workflowStep: false },
    pendingRuntimeRequest: { id: 'req-side', kind: 'user_input', userOnly: true, createdAt: '2026-06-01T12:01:00.000Z' }
  });
  assert.equal(Awareness.subagentUserWait(sideRuntimeOnly), null);
  assert.equal(Awareness.sideChatAwaitsUser(sideRuntimeOnly), false);

  const sideBg = Awareness.awarenessThreadFromRaw({
    ...baseRaw,
    id: 'side-2',
    status: 'completed',
    activityRunStatus: null,
    lineage: { relationshipToParent: 'fork', parentThreadId: 'top-1', sideChat: true, workflowStep: false },
    pendingBackgroundTasks: [
      { taskId: 'oauth', kind: 'command', awaited: true, needsUserAction: true, needsUserActionAt: '2026-06-01T12:12:00.000Z' }
    ]
  });
  assert.deepEqual(Awareness.subagentUserWait(sideBg), {
    id: 'background:oauth@2026-06-01T12:12:00.000Z',
    waitsForInput: true
  });
  assert.equal(Awareness.sideChatAwaitsUser(sideBg), true);

  // Rule 6: Re-marking needsUserActionAt in the SAME run changes dedupeKey so second alert is never swallowed
  const mark1 = Awareness.projectThreadAwareness({
    environmentId: 'env-1',
    projectTitle: 'Repo',
    thread: Awareness.awarenessThreadFromRaw({
      ...baseRaw,
      status: 'running',
      activityRunStatus: 'running',
      pendingBackgroundTasks: [
        { taskId: 'login', kind: 'command', awaited: true, needsUserAction: true, needsUserActionAt: '2026-06-01T12:01:00.000Z' }
      ]
    })
  });
  const mark2 = Awareness.projectThreadAwareness({
    environmentId: 'env-1',
    projectTitle: 'Repo',
    thread: Awareness.awarenessThreadFromRaw({
      ...baseRaw,
      status: 'running',
      activityRunStatus: 'running',
      pendingBackgroundTasks: [
        { taskId: 'login', kind: 'command', awaited: true, needsUserAction: true, needsUserActionAt: '2026-06-01T12:05:00.000Z' }
      ]
    })
  });
  assert.notEqual(mark1.dedupeKey, mark2.dedupeKey);
  assert.equal(mark1.requestId, 'background:login@2026-06-01T12:01:00.000Z');
  assert.equal(mark2.requestId, 'background:login@2026-06-01T12:05:00.000Z');
});

test('P0-13: Push Bridge EnvironmentAwarenessEngine respects R1 quiet, R2 delegatedFrom, R4 side-chat bg, and R6 re-mark dedupe', () => {
  const shell = new BridgeShellState();
  const sentKeys = new Set();
  const alerts = [];
  const stateStore = {
    hasSent: (k) => sentKeys.has(k),
    markSent: (k) => sentKeys.add(k)
  };
  const engine = new EnvironmentAwarenessEngine({
    environmentId: 'env-push',
    environmentLabel: 'Mac',
    shell,
    stateStore,
    confirmDelayMs: 0,
    startedAtMs: Date.parse('2026-06-01T12:00:00.000Z'),
    now: () => Date.parse('2026-06-01T12:05:00.000Z'),
    onAlert: (alert) => {
      sentKeys.add(alert.dedupeKey);
      alerts.push(alert);
    }
  });

  try {
    const baseThread = {
      id: 't-main',
      projectId: 'p-1',
      title: 'Main Task',
      status: 'running',
      activityRunStatus: 'running',
      latestRunId: 'run-1',
      latestRunCompletedAt: null,
      latestRunStopRequested: false,
      latestRunBackgroundWake: false,
      latestRunQuiet: false,
      delegatedFrom: null,
      settledOverride: null,
      archivedAt: null,
      deletedAt: null,
      updatedAt: '2026-06-01T12:00:00.000Z',
      snoozedAt: null,
      snoozedUntil: null,
      pendingGuestMessageCount: 0,
      creationSource: 'user',
      lineage: { relationshipToParent: 'root', parentThreadId: null, sideChat: false, workflowStep: false },
      pendingRuntimeRequest: null,
      pendingBackgroundTasks: [],
      modelSelection: { instanceId: 'codex', model: 'gpt-5.4' }
    };

    engine.onShellApplied(shell.apply({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 1,
        projects: [{ id: 'p-1', title: 'App', workspaceRoot: '/repo' }],
        threads: [baseThread]
      }
    }));
    assert.equal(alerts.length, 0);

    // 1st background user-action mark fires alert
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated',
      sequence: 2,
      location: 'active',
      thread: {
        ...baseThread,
        pendingBackgroundTasks: [
          { taskId: 'oauth', kind: 'command', awaited: true, needsUserAction: true, needsUserActionAt: '2026-06-01T12:01:00.000Z' }
        ]
      }
    }));
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].kind, 'input');
    assert.equal(alerts[0].eventId, 'background:oauth@2026-06-01T12:01:00.000Z');

    // Re-marking the SAME task in the SAME run with a newer timestamp fires a 2nd alert (not swallowed!)
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated',
      sequence: 3,
      location: 'active',
      thread: {
        ...baseThread,
        pendingBackgroundTasks: [
          { taskId: 'oauth', kind: 'command', awaited: true, needsUserAction: true, needsUserActionAt: '2026-06-01T12:02:00.000Z' }
        ]
      }
    }));
    assert.equal(alerts.length, 2);
    assert.equal(alerts[1].eventId, 'background:oauth@2026-06-01T12:02:00.000Z');

    // Quiet completion emits NO alert
    engine.onShellApplied(shell.apply({
      kind: 'thread.updated',
      sequence: 4,
      location: 'active',
      thread: {
        ...baseThread,
        status: 'completed',
        activityRunStatus: null,
        latestRunCompletedAt: '2026-06-01T12:03:00.000Z',
        latestRunQuiet: true,
        pendingBackgroundTasks: []
      }
    }));
    assert.equal(alerts.length, 2);
  } finally {
    engine.dispose();
  }
});

// ============================================================================
// 4. ArkTS Strict Syntax Guard on all 6 owned source files
// ============================================================================

test('ArkTS strict syntax: zero any/unknown/object-spread or .ts relative imports in owned source files', async () => {
  const ownedFiles = [
    '../entry/src/main/ets/protocol/Workflows.ts',
    '../entry/src/main/ets/components/WorkflowsPanel.ets',
    '../entry/src/main/ets/components/WorkflowRunPanel.ets',
    '../entry/src/main/ets/protocol/ScheduledTasks.ts',
    '../entry/src/main/ets/components/ScheduledTasksPanel.ets',
    '../entry/src/main/ets/protocol/Awareness.ts'
  ];
  for (const rel of ownedFiles) {
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    // Strip single-line comments to avoid false positives on explanatory prose
    const codeOnly = src.replace(/\/\/[^\n]*/g, '');
    assert.ok(!/:\s*any\b|\bas\s+any\b/.test(codeOnly), `${rel} contains forbidden 'any'`);
    assert.ok(!/:\s*unknown\b|\bas\s+unknown\b/.test(codeOnly), `${rel} contains forbidden 'unknown'`);
    assert.ok(!/\{\s*\.\.\./.test(codeOnly), `${rel} contains forbidden object spread '{...}'`);
    assert.ok(!/from\s+['"]\.\.?\/[^'"]+\.ts['"]/.test(codeOnly), `${rel} contains forbidden '.ts' relative import`);
  }
});
