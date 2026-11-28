import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const wire = await import(wireUrl);
const source = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const api = await import(data(compile(source)));

const two = value => String(value).padStart(2, '0');
const at = (minute, second = 0) => `2026-11-01T00:${two(minute)}:${two(second)}.000Z`;

const makeRun = (runId, fields = {}) => ({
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
});

const makeStep = (name, kind, from, to, fields = {}) => ({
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
});

const makeQuestion = (runId, request = { title: 'Ship?' }, fields = {}) => ({
  runId,
  name: 'approve',
  request,
  askedAt: at(1),
  thread: null,
  ...fields
});

test('parseWorkflowRunsSnapshot drops malformed elements and preserves unknown run status', () => {
  const snapshot = api.parseWorkflowRunsSnapshot({
    workflows: [
      {
        name: 'release',
        version: 2,
        triggers: ['webhook tags', 123],
        asks: [
          { kind: 'ship', label: 'Ship release?' },
          { kind: '', label: 'invalid' },
          null
        ]
      },
      { name: '', version: 1 },
      'broken'
    ],
    runs: [
      {
        ...makeRun('r1', {
          status: 'future_draining_status',
          tags: ['prod', 99, 'urgent'],
          subject: {
            kind: 'pullRequest',
            key: 'pr-1',
            address: { projectId: 'p1', repository: 'org/repo', number: 42 },
            title: 'Fix crash',
            url: 'https://github.com/org/repo/pull/42'
          }
        })
      },
      {
        ...makeRun('r2', {
          subject: { kind: '', key: 'bad' }
        })
      },
      { runId: '', workflow: 'release', status: 'running', startedAt: at(0) },
      { runId: 'r-no-status', workflow: 'release', startedAt: at(0) },
      null
    ],
    questions: [
      {
        ...makeQuestion('r1', { title: 'Approve?' }, {
          kind: 'ship',
          thread: { threadId: 't-1', environmentId: 'env-2' }
        })
      },
      { runId: 'r1', name: '', askedAt: at(1) },
      42
    ],
    definition: { revision: 3, problem: 'syntax error on line 4' }
  });

  assert.equal(snapshot.workflows.length, 1);
  assert.deepEqual(snapshot.workflows[0], {
    name: 'release',
    version: 2,
    triggers: ['webhook tags'],
    asks: [{ kind: 'ship', label: 'Ship release?' }]
  });
  assert.equal(snapshot.runs.length, 2);
  assert.equal(snapshot.runs[0].status, 'future_draining_status');
  assert.deepEqual(snapshot.runs[0].tags, ['prod', 'urgent']);
  assert.equal(snapshot.runs[0].subject.title, 'Fix crash');
  // Malformed subject is ignored rather than dropping the run.
  assert.equal(snapshot.runs[1].subject, undefined);
  assert.equal(snapshot.questions.length, 1);
  assert.deepEqual(snapshot.questions[0].thread, { threadId: 't-1', environmentId: 'env-2' });
  assert.deepEqual(snapshot.definition, { revision: 3, problem: 'syntax error on line 4' });
  assert.throws(() => api.parseWorkflowRunsSnapshot('not-an-object'));
});

test('parseWorkflowRunsUpdate handles snapshot, incremental changed frames, and rejects unknown tags', () => {
  const full = api.parseWorkflowRunsUpdate({
    workflows: [{ name: 'ci', version: 1, triggers: [] }],
    runs: [makeRun('r1')],
    questions: []
  });
  assert.equal(full._tag, undefined);
  assert.equal(full.runs.length, 1);

  const delta = api.parseWorkflowRunsUpdate({
    _tag: 'changed',
    runs: [makeRun('r2'), { broken: true }],
    removed: ['r1', '', 5],
    questions: [makeQuestion('r2'), null],
    closed: [{ runId: 'r1', name: 'approve' }, { runId: '', name: 'x' }]
  });
  assert.equal(delta._tag, 'changed');
  assert.equal(delta.runs.length, 1);
  assert.deepEqual(delta.removed, ['r1']);
  assert.equal(delta.questions.length, 1);
  assert.deepEqual(delta.closed, [{ runId: 'r1', name: 'approve' }]);

  assert.throws(() => api.parseWorkflowRunsUpdate({ _tag: 'future_frame_kind' }));
});

test('applyWorkflowRunsUpdate merges, deduplicates, sorts newest runs and oldest questions first', () => {
  assert.notEqual(api.workflowQuestionKey('a:b', 'c'), api.workflowQuestionKey('a', 'b:c'));

  const first = api.applyWorkflowRunsUpdate(undefined, {
    workflows: [{ name: 'release', version: 1, triggers: ['manual'], asks: [] }],
    runs: [
      makeRun('c', { startedAt: at(3) }),
      makeRun('b', { startedAt: at(2) }),
      makeRun('a', { startedAt: at(0) })
    ],
    questions: [makeQuestion('b'), makeQuestion('c')],
    definition: { revision: 1, problem: null }
  });

  const later = makeQuestion('d', { title: 'Later?' }, { askedAt: at(2) });
  const next = api.applyWorkflowRunsUpdate(first, {
    _tag: 'changed',
    runs: [
      makeRun('b', { startedAt: at(2), status: 'waiting' }),
      // Duplicate runId in same change frame: latest entry wins.
      makeRun('b', { startedAt: at(2), status: 'completed' }),
      makeRun('d', { startedAt: at(4) })
    ],
    removed: ['a'],
    questions: [
      later,
      makeQuestion('c', { title: 'Draft?' }),
      makeQuestion('c', { title: 'Ship now?' })
    ],
    closed: [{ runId: 'b', name: 'approve' }]
  });

  assert.deepEqual(
    next.runs.map(entry => [entry.runId, entry.status]),
    [['d', 'running'], ['c', 'running'], ['b', 'completed']]
  );
  assert.deepEqual(next.questions, [makeQuestion('c', { title: 'Ship now?' }), later]);
  assert.deepEqual(next.workflows, first.workflows);
  assert.deepEqual(next.definition, { revision: 1, problem: null });

  // Change against undefined snapshot starts from an empty base.
  const fromScratch = api.applyWorkflowRunsUpdate(undefined, {
    _tag: 'changed',
    runs: [makeRun('x', { startedAt: at(1) })],
    removed: [],
    questions: [],
    closed: []
  });
  assert.deepEqual(fromScratch.runs.map(r => r.runId), ['x']);
});

test('parseWorkflowCounts, parseWorkflowRunDetail and parseWorkflowRunsAbout tolerate partial/future payloads', () => {
  assert.deepEqual(api.parseWorkflowCounts({ needsYou: 2, active: 5, total: 12 }), {
    needsYou: 2,
    active: 5,
    total: 12
  });
  assert.deepEqual(api.parseWorkflowCounts({ needsYou: -1, active: 'bad' }), {
    needsYou: 0,
    active: 0,
    total: 0
  });
  assert.throws(() => api.parseWorkflowCounts(null));

  const detail = api.parseWorkflowRunDetail({
    run: makeRun('r1'),
    steps: [
      makeStep('queue-pool', 'queue', at(0), null, { ahead: 3 }),
      makeStep('future-hook', 'hook_v2', at(1), at(2), { status: 'weird_status' }),
      { name: '', kind: 'step', status: 'running', startedAt: at(0) }
    ],
    references: [
      {
        kind: 'pullRequest',
        key: '42',
        address: { projectId: 'p1', repository: 'org/repo', number: 42 },
        title: 'PR 42',
        url: 'https://github.com/org/repo/pull/42',
        state: 'open',
        steps: ['review', 123],
        origin: 'trigger'
      },
      { kind: '', key: 'bad' }
    ]
  });
  assert.equal(detail.steps.length, 2);
  assert.equal(detail.steps[0].ahead, 3);
  assert.equal(detail.steps[1].kind, 'step');
  assert.equal(detail.steps[1].rawKind, 'hook_v2');
  assert.equal(detail.steps[1].status, 'completed');
  assert.equal(detail.references.length, 1);
  assert.deepEqual(detail.references[0].steps, ['review']);

  // Older server without references field.
  const olderDetail = api.parseWorkflowRunDetail({ run: makeRun('r1'), steps: [] });
  assert.deepEqual(olderDetail.references, []);

  const about = api.parseWorkflowRunsAbout({
    runs: [makeRun('r1'), null],
    questions: [makeQuestion('r1'), { invalid: true }]
  });
  assert.equal(about.runs.length, 1);
  assert.equal(about.questions.length, 1);
});

test('workflowRunRefreshKey refreshes ended runs only on updatedAt change and active runs on every snapshot', () => {
  const ended = makeRun('old', { endedAt: at(5), updatedAt: at(5) });
  const before = { workflows: [], runs: [ended, makeRun('busy', { updatedAt: at(6) })], questions: [] };
  const after = { workflows: [], runs: [ended, makeRun('busy', { updatedAt: at(6) })], questions: [] };
  const endedUpdated = {
    workflows: [],
    runs: [makeRun('old', { endedAt: at(5), updatedAt: at(9) })],
    questions: []
  };
  assert.equal(api.workflowRunRefreshKey(before, 'old'), api.workflowRunRefreshKey(after, 'old'));
  assert.notEqual(api.workflowRunRefreshKey(before, 'old'), api.workflowRunRefreshKey(endedUpdated, 'old'));
  assert.equal(api.workflowRunRefreshKey(before, 'busy'), api.workflowRunRefreshKey(before, 'busy'));
  assert.notEqual(api.workflowRunRefreshKey(before, 'busy'), api.workflowRunRefreshKey(after, 'busy'));
  assert.equal(typeof api.workflowRunRefreshKey(undefined, 'busy'), 'string');
});

test('listedWorkflowRuns hides root skipped runs but retains invoked child skipped runs', () => {
  const runs = [
    makeRun('ignored', { status: 'skipped', endedAt: at(1) }),
    makeRun('parent'),
    makeRun('child', { status: 'skipped', endedAt: at(1), parentRunId: 'parent' })
  ];
  assert.deepEqual(api.listedWorkflowRuns(runs, false), { runs: [runs[1], runs[2]], skipped: 1 });
  assert.deepEqual(api.listedWorkflowRuns(runs, true), { runs, skipped: 1 });
});

test('groupWorkflowRuns, lists, default run/tab, and question kinds work across hierarchies', () => {
  const registered = [
    {
      name: 'release',
      version: 1,
      triggers: ['webhook tags'],
      asks: [
        { kind: 'feature', label: '是否需要新功能' },
        { kind: 'intended', label: '预期行为或缺陷' }
      ]
    },
    { name: 'check', version: 1, triggers: [], asks: [] },
    { name: 'report', version: 2, triggers: ['daily at 09:00'], asks: [] }
  ];
  const groups = api.groupWorkflowRuns(
    registered,
    [
      makeRun('done', { status: 'completed', endedAt: at(9), updatedAt: at(9) }),
      makeRun('busy', { updatedAt: at(4) }),
      makeRun('parent', { status: 'waiting', detail: 'check', updatedAt: at(5) }),
      makeRun('child', {
        workflow: 'check',
        status: 'paused',
        parentRunId: 'parent',
        parentStep: 'check',
        updatedAt: at(6)
      }),
      makeRun('asks', { workflow: 'old', status: 'waiting', detail: 'approve', updatedAt: at(7) }),
      makeRun('orphan', { workflow: 'old', status: 'completed', endedAt: at(8), updatedAt: at(8), parentRunId: 'missing' })
    ],
    [makeQuestion('asks')]
  );

  assert.deepEqual(groups.needsYou.map(node => node.run.runId), ['parent', 'asks']);
  assert.deepEqual(groups.needsYou[0].children.map(node => node.run.runId), ['child']);
  assert.deepEqual(groups.workflows.map(section => section.name), ['release', 'old', 'check', 'report']);
  assert.equal(groups.workflows[2].invokedOnly, true);
  assert.equal(groups.workflows[3].neverRan, true);
  assert.equal(api.defaultWorkflowRunId(groups), 'child');
  assert.equal(api.defaultWorkflowListTab(groups), 'needs-you');
  assert.deepEqual(
    api.allWorkflowRunNodes(groups).map(node => node.run.runId),
    ['parent', 'child', 'asks', 'busy', 'done', 'orphan']
  );

  const lists = api.workflowRunLists(groups);
  assert.deepEqual(lists['needs-you'].map(node => node.run.runId), ['asks', 'parent']);
  assert.deepEqual(lists.running.map(node => node.run.runId), ['busy']);
  assert.deepEqual(lists.all.map(node => node.run.runId), ['asks', 'parent', 'busy', 'done', 'orphan']);
  assert.equal(api.workflowRunInvolves(groups.needsYou[0], 'check'), true);
  assert.equal(api.workflowRunInvolves(groups.needsYou[0], 'report'), false);

  assert.equal(api.WORKFLOW_OTHER_KIND, '');
  const kindGroups = api.groupWorkflowRuns(
    registered,
    [
      makeRun('a', { status: 'waiting' }),
      makeRun('b', { status: 'waiting' }),
      makeRun('b-child', { status: 'waiting', parentRunId: 'b' }),
      makeRun('c', { status: 'waiting' })
    ],
    [
      makeQuestion('a', { title: 'Q1' }, { name: 'q1', kind: 'intended' }),
      makeQuestion('a', { title: 'Q2' }, { name: 'q2', kind: 'feature' }),
      makeQuestion('b-child', { title: 'Q3' }, { name: 'q3', kind: 'intended' }),
      makeQuestion('b', { title: 'Q4' }, { name: 'q4', kind: 'retired' }),
      makeQuestion('c', { title: 'Q5' }, { name: 'q5' })
    ]
  );
  const needsYou = api.workflowRunLists(kindGroups)['needs-you'];
  assert.deepEqual(api.workflowQuestionKinds([{ workflows: registered, nodes: needsYou }]), [
    { kind: 'feature', label: '是否需要新功能', count: 1 },
    { kind: 'intended', label: '预期行为或缺陷', count: 2 },
    { kind: '', label: null, count: 2 }
  ]);
  assert.deepEqual(
    needsYou.filter(node => api.workflowRunAsksKind(registered, node, 'intended')).map(n => n.run.runId).sort(),
    ['a', 'b']
  );
  assert.deepEqual(
    needsYou.filter(node => api.workflowRunAsksKind(registered, node, api.WORKFLOW_OTHER_KIND)).map(n => n.run.runId).sort(),
    ['b', 'c']
  );
  assert.deepEqual(api.workflowQuestionKinds([{ workflows: [], nodes: [needsYou[0]] }]), []);
  assert.deepEqual(
    api.workflowQuestionKinds([{ workflows: registered, nodes: [] }], 'feature'),
    [{ kind: 'feature', label: '是否需要新功能', count: 0 }]
  );
  assert.deepEqual(
    api.workflowQuestionKinds([{ workflows: registered, nodes: [] }], ''),
    [{ kind: '', label: null, count: 0 }]
  );

  // Workflow explicitly declaring kind: '__other__' does not collide with WORKFLOW_OTHER_KIND ('').
  const declaredOtherWorkflows = [
    {
      name: 'audit',
      version: 1,
      triggers: ['manual'],
      asks: [{ kind: '__other__', label: '人工复核' }]
    }
  ];
  const declaredOtherGroups = api.groupWorkflowRuns(
    declaredOtherWorkflows,
    [
      makeRun('m1', { workflow: 'audit', status: 'waiting' }),
      makeRun('m2', { workflow: 'audit', status: 'waiting' })
    ],
    [
      makeQuestion('m1', { title: 'Manual check?' }, { name: 'q-manual', kind: '__other__' }),
      makeQuestion('m2', { title: 'Fallback check?' }, { name: 'q-fallback' })
    ]
  );
  const declaredOtherNeedsYou = api.workflowRunLists(declaredOtherGroups)['needs-you'];
  assert.deepEqual(
    api.workflowQuestionKinds([{ workflows: declaredOtherWorkflows, nodes: declaredOtherNeedsYou }]),
    [
      { kind: '__other__', label: '人工复核', count: 1 },
      { kind: '', label: null, count: 1 }
    ]
  );
  assert.deepEqual(
    declaredOtherNeedsYou
      .filter(node => api.workflowRunAsksKind(declaredOtherWorkflows, node, '__other__'))
      .map(n => n.run.runId),
    ['m1']
  );
  assert.deepEqual(
    declaredOtherNeedsYou
      .filter(node => api.workflowRunAsksKind(declaredOtherWorkflows, node, api.WORKFLOW_OTHER_KIND))
      .map(n => n.run.runId),
    ['m2']
  );
  assert.deepEqual(
    api.workflowQuestionKinds([{ workflows: declaredOtherWorkflows, nodes: [] }], '__other__'),
    [{ kind: '__other__', label: '人工复核', count: 0 }]
  );
  assert.deepEqual(
    api.workflowQuestionKinds([{ workflows: declaredOtherWorkflows, nodes: [] }], ''),
    [{ kind: '', label: null, count: 0 }]
  );

  // Cyclic parentRunId does not infinite-loop.
  const cyclic = api.groupWorkflowRuns(
    [],
    [
      makeRun('loop-a', { parentRunId: 'loop-b' }),
      makeRun('loop-b', { parentRunId: 'loop-a' })
    ],
    []
  );
  assert.ok(Array.isArray(cyclic.workflows));
});

test('workflowChip, workflowRunState, and workflowRunNow format states, queue ahead, sleep and child waits', () => {
  assert.equal(api.workflowChip('nightly-report').letters, 'NR');
  assert.equal(api.workflowChip('issue').letters, 'IS');
  assert.equal(api.workflowChip('𠮷野-report').letters, '𠮷R');
  assert.equal(api.workflowChip('a𝒜b').letters, 'A𝒜');
  const chip = api.workflowChip('issue');
  assert.equal(chip.tone >= 0 && chip.tone < 5, true);
  assert.deepEqual(chip, api.workflowChip('issue'));

  const nodeOf = (fields, questions = []) =>
    api.allWorkflowRunNodes(api.groupWorkflowRuns([], [makeRun('r1', fields)], questions))[0];

  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'waiting', detail: 'agent review' })), {
    word: '运行中',
    tone: 'working'
  });
  assert.match(api.workflowRunNow(nodeOf({ status: 'waiting', detail: 'agent review' })), /review/);

  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'waiting', detail: 'sleep night' })), {
    word: '休眠中',
    tone: 'quiet'
  });
  assert.match(
    api.workflowRunNow(nodeOf({ status: 'waiting', detail: 'sleep night', resumesAt: '2026-11-02T09:00:00Z' })),
    /2026-11-02T09:00:00Z/
  );

  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'waiting', detail: 'queue deploy' })), {
    word: '排队中',
    tone: 'quiet'
  });
  assert.match(api.workflowRunNow(nodeOf({ status: 'waiting', detail: 'queue deploy' }), 3), /前方 3 项/);
  assert.match(api.workflowRunNow(nodeOf({ status: 'waiting', detail: 'queue deploy' }), 0), /即将执行/);
  assert.equal(api.workflowQueueAheadText(2), '排队中，前方 2 项');
  assert.equal(api.workflowQueueAheadText(0), '排队中，即将执行');

  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'paused', detail: 'build failed\nstack' })), {
    word: '已暂停',
    tone: 'failed'
  });
  assert.equal(api.workflowRunNow(nodeOf({ status: 'paused', detail: 'build failed\nstack' })), 'build failed');

  assert.deepEqual(
    api.workflowRunState(nodeOf({ status: 'waiting' }, [makeQuestion('r1', { title: '发布？' })])),
    { word: '待处理', tone: 'input' }
  );
  assert.equal(
    api.workflowRunNow(nodeOf({ status: 'waiting' }, [makeQuestion('r1', { title: '发布？' })])),
    '提问：发布？'
  );

  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'completed', endedAt: at(1) })), {
    word: '已完成',
    tone: 'done'
  });
  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'stopped', endedAt: at(1) })), {
    word: '已停止',
    tone: 'quiet'
  });
  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'skipped', endedAt: at(1) })), {
    word: '已跳过',
    tone: 'quiet'
  });
  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'cancelled', endedAt: at(1) })), {
    word: '已取消',
    tone: 'quiet'
  });
  // Unknown future status degrades gracefully without throwing.
  assert.deepEqual(api.workflowRunState(nodeOf({ status: 'future_state' })), {
    word: 'future_state',
    tone: 'quiet'
  });

  // Child waiting on question surfaces on parent.
  const nested = api.groupWorkflowRuns(
    [],
    [
      makeRun('child', { parentRunId: 'parent', status: 'waiting', title: '子检查' }),
      makeRun('parent', { status: 'waiting', detail: 'check' })
    ],
    [makeQuestion('child', { title: '允许合并？' })]
  );
  const parentNode = api.allWorkflowRunNodes(nested)[0];
  assert.deepEqual(api.workflowRunState(parentNode), { word: '待处理', tone: 'input' });
  assert.equal(api.workflowRunNow(parentNode), '子检查：提问：允许合并？');
});

test('readWorkflowQuestion strictly filters links to http/https and parses choices/details', () => {
  const view = api.readWorkflowQuestion(
    makeQuestion('r1', {
      title: 'Build this?',
      choices: ['Yes', 'No', 42],
      choiceDetails: [
        { value: 'No', description: 'Close issue', requireReason: true }
      ],
      data: { body: 'Small diff.' },
      links: [
        { label: 'PR', url: 'https://github.com/org/repo/pull/1' },
        { label: 'Local', url: 'http://localhost:8080/status' },
        { label: 'IPv6', url: 'http://[::1]:3000/ok' },
        { label: 'AtPath', url: 'https://example.com/@team/doc' },
        { label: 'IDN', url: 'https://例子.测试/help' },
        { label: 'IDNPort', url: 'https://中文.example.com:8443/a?b=1#c' },
        { label: 'IDNCred', url: 'https://user:pass@例子.测试/' },
        { label: 'XSS', url: 'javascript:alert(1)' },
        { label: 'UpperXSS', url: 'JAVASCRIPT:alert(1)' },
        { label: 'Data', url: 'data:text/html,<script>alert(1)</script>' },
        { label: 'File', url: 'file:///etc/passwd' },
        { label: 'Mail', url: 'mailto:a@b.com' },
        { label: 'ProtoRel', url: '//evil.example/x' },
        { label: 'CredPhish', url: 'https://github.com@evil.example/x' },
        { label: 'BadPort', url: 'https://example.com:99999/x' },
        { label: 'Broken', url: 'not a url' },
        { label: '   ', url: 'https://example.com/blank-label' }
      ]
    })
  );
  assert.deepEqual(view, {
    title: 'Build this?',
    choices: [
      { value: 'Yes', description: null, requireReason: false },
      { value: 'No', description: 'Close issue', requireReason: true }
    ],
    body: 'Small diff.',
    links: [
      { label: 'PR', url: 'https://github.com/org/repo/pull/1' },
      { label: 'Local', url: 'http://localhost:8080/status' },
      { label: 'IPv6', url: 'http://[::1]:3000/ok' },
      { label: 'AtPath', url: 'https://example.com/@team/doc' },
      { label: 'IDN', url: 'https://例子.测试/help' },
      { label: 'IDNPort', url: 'https://中文.example.com:8443/a?b=1#c' }
    ]
  });
  assert.deepEqual(api.readWorkflowQuestion(makeQuestion('r1', null)), {
    title: 'approve',
    choices: [],
    body: null,
    links: []
  });
});

test('workflowAnswer, isOwnWorkflowAnswer, and workflowWithdrawal parse attribution safely', () => {
  const ans = api.workflowAnswer({
    choice: 'Hold',
    reason: 'Too risky',
    answeredBy: 'Chrome on macOS',
    answeredBySession: 'sess-1',
    answeredAt: '2026-11-24T10:00:00.000Z'
  });
  assert.deepEqual(ans, {
    choice: 'Hold',
    reason: 'Too risky',
    answeredBy: 'Chrome on macOS',
    answeredBySession: 'sess-1',
    answeredAt: '2026-11-24T10:00:00.000Z'
  });
  assert.equal(api.isOwnWorkflowAnswer(ans, 'sess-1'), true);
  assert.equal(api.isOwnWorkflowAnswer(ans, 'sess-2'), false);
  assert.equal(api.isOwnWorkflowAnswer(ans, null), false);

  const legacy = api.workflowAnswer({ choice: 'Ship', reason: '  ', answeredBy: 'Chrome on macOS' });
  assert.equal(legacy.reason, null);
  assert.equal(legacy.answeredBySession, null);
  assert.equal(api.isOwnWorkflowAnswer(legacy, 'sess-1'), false);
  assert.equal(api.workflowAnswer('done'), null);

  assert.deepEqual(
    api.workflowWithdrawal({ withdrawn: { by: 't3 CLI', reason: 'settled elsewhere' } }),
    { by: 't3 CLI', reason: 'settled elsewhere' }
  );
  assert.deepEqual(
    api.workflowWithdrawal({ withdrawn: { by: 'run r1', reason: '  ' } }),
    { by: 'run r1', reason: null }
  );
  assert.equal(api.workflowWithdrawal({ choice: 'Ship' }), null);
});

test('buildWorkflowTimeline, buildWorkflowFeed, paused beat and focus follow 1000ms quick threshold', () => {
  assert.equal(api.WORKFLOW_QUICK_STEP_MS, 1000);
  const parent = makeRun('r', { startedAt: at(0), endedAt: at(10) });
  const child = makeRun('c', { parentRunId: 'r', parentStep: 'check', title: 'Check web' });
  const timeline = api.buildWorkflowTimeline(
    parent,
    [
      makeStep('fast-999ms', 'step', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.999Z'), // 999ms < 1000ms -> quick
      makeStep('fast-queue', 'queue', '2026-11-01T00:00:01.000Z', '2026-11-01T00:00:01.500Z'), // 500ms < 1000ms -> quick
      makeStep('exact-1000ms', 'step', '2026-11-01T00:00:02.000Z', '2026-11-01T00:00:03.000Z'), // 1000ms >= 1000ms -> beat
      makeStep('slow-1001ms', 'step', '2026-11-01T00:00:03.000Z', '2026-11-01T00:00:04.001Z'), // 1001ms >= 1000ms -> beat
      makeStep('triage', 'agent', at(1), at(3), { threadId: 't1' }),
      makeStep('review-a', 'agent', at(3), at(5)),
      makeStep('review-b', 'agent', at(3), at(6)),
      makeStep('check/start', 'step', at(6), at(6)),
      makeStep('check', 'wait', at(6), at(8)),
      makeStep('publish', 'step', at(9), at(9), { status: 'failed', detail: '503' })
    ],
    [child],
    Date.parse(at(10))
  );

  assert.deepEqual(
    timeline.rows.map(row =>
      row.kind === 'quick'
        ? 'quick:' + row.steps.map(s => s.name).join(',')
        : row.kind + ':' + row.name + (row.parallel ? ':parallel' : '')
    ),
    [
      'quick:fast-999ms,fast-queue',
      'step:exact-1000ms',
      'step:slow-1001ms',
      'agent:triage',
      'agent:review-a:parallel',
      'agent:review-b:parallel',
      'run:check',
      'step:publish'
    ]
  );
  const runBeat = timeline.rows.find(row => row.kind === 'run');
  assert.equal(runBeat.childRun.title, 'Check web');

  const feed = api.buildWorkflowFeed(timeline);
  assert.deepEqual(
    feed.map(row => (row.kind === 'together' ? row.beats.map(b => b.name).join('+') : row.kind === 'quick' ? 'quick' : row.name)),
    ['quick', 'exact-1000ms', 'slow-1001ms', 'triage', 'review-a+review-b', 'check', 'publish']
  );

  assert.equal(api.workflowPausedBeat(feed, 'paused')?.name, 'publish');
  assert.equal(api.workflowPausedBeat(feed, 'running'), null);
  assert.equal(api.workflowFlowFocus(feed, 'waiting', false, ['approve']), 'question:approve');
  assert.equal(api.workflowFlowFocus(feed, 'paused', false, []), 'step:publish');
  assert.equal(api.workflowFlowFocus(feed, 'completed', true, []), 'end');
  assert.equal(api.workflowFlowFocus(feed, 'running', false, []), 'step:publish');

  // Caught failure followed by another step is not the paused beat.
  const caught = api.buildWorkflowFeed(
    api.buildWorkflowTimeline(
      makeRun('r2', { startedAt: at(0) }),
      [
        makeStep('lint', 'agent', at(0), at(2), { status: 'failed' }),
        makeStep('build', 'agent', at(2), at(4))
      ],
      [],
      Date.parse(at(5))
    )
  );
  assert.equal(api.workflowPausedBeat(caught, 'paused'), null);
  assert.equal(api.workflowFlowFocus(caught, 'paused', false, []), 'pause');
});

test('workflowAgentSummary, workflowSaidStart (UTF-16 safe), workflowResultLines, and references work', () => {
  assert.deepEqual(
    api.workflowAgentSummary({
      said: 'Reproduced on main.',
      result: { kind: 'bug', reproduced: true, surfaces: ['web', 'mobile'], prUrl: null }
    }),
    {
      said: 'Reproduced on main.',
      facts: [
        { label: 'kind', value: 'bug' },
        { label: 'reproduced', value: 'yes' },
        { label: 'surfaces', value: 'web, mobile' }
      ]
    }
  );
  const prose = 'The draft is stored per thread id, and a reload before the thread exists drops it for good.';
  assert.deepEqual(
    api.workflowAgentSummary({ said: null, result: { verdict: 'merge', summary: prose } }),
    { said: prose, facts: [{ label: 'verdict', value: 'merge' }] }
  );

  const said = 'It is a real bug.\n\n**Where:** line 5.\n\n**Reproduced:** yes, with 3660 seconds.';
  assert.equal(api.workflowSaidStart(said, 200), null);
  assert.equal(api.workflowSaidStart(said, 40), 'It is a real bug.\n\n**Where:** line 5.');
  assert.equal(api.workflowSaidStart(said, 10), 'It is a real bug.');
  assert.equal(api.workflowSaidStart('这个问题出现在解析器中。'.repeat(60), 10), '这个问题出现在解析器…');
  // Surrogate pair boundary: 9 UTF-16 code units falls inside the 5th emoji -> must step back to 8.
  assert.equal(api.workflowSaidStart('😀'.repeat(30), 9), '😀😀😀😀…');

  assert.deepEqual(api.workflowResultLines({ sent: true, to: 'everyone' }), [
    { label: 'sent', value: 'true' },
    { label: 'to', value: 'everyone' }
  ]);
  assert.deepEqual(api.workflowResultLines('done'), [{ label: null, value: 'done' }]);
  assert.deepEqual(api.workflowResultLines(null), []);

  const prRef = {
    kind: 'pullRequest',
    key: 'pr-418',
    address: { projectId: 'p1', host: 'github.com', repository: 'me/app', number: 418 },
    title: 'Fix login',
    url: 'https://github.com/me/app/pull/418'
  };
  const issueRef = {
    kind: 'issue',
    key: 'ENG-12',
    address: { projectId: 'p1', tracker: 'linear', scope: 'ENG', key: 'ENG-12' },
    title: 'Crash on launch',
    url: 'https://linear.app/team/issue/ENG-12'
  };
  const threadRef = {
    kind: 'thread',
    key: 't1',
    address: { threadId: 't1' },
    title: 'Investigate',
    url: null
  };
  const urlRef = {
    kind: 'url',
    key: 'u1',
    address: { url: 'https://status.example.com/incidents/9' },
    title: '',
    url: 'https://status.example.com/incidents/9'
  };

  assert.deepEqual(api.workflowReferencePullRequest(prRef), {
    projectId: 'p1',
    repository: 'me/app',
    number: 418,
    host: 'github.com'
  });
  assert.equal(api.workflowReferencePullRequest(issueRef), null);
  assert.equal(
    api.workflowReferencePullRequest({
      ...prRef,
      address: { projectId: 'p1', repository: 'me/app', number: 0 }
    }),
    null
  );
  assert.deepEqual(api.workflowReferenceIssue(issueRef), {
    projectId: 'p1',
    tracker: 'linear',
    scope: 'ENG',
    key: 'ENG-12'
  });
  assert.equal(api.workflowReferenceIssue(prRef), null);
  assert.equal(api.workflowReferenceThreadId(threadRef), 't1');
  assert.equal(api.workflowReferenceThreadId(prRef), null);

  assert.equal(api.workflowSubjectLine(prRef), '#418 Fix login');
  assert.equal(api.workflowSubjectLine(issueRef), 'ENG-12 Crash on launch');
  assert.equal(api.workflowSubjectLine(urlRef), 'status.example.com');
  assert.equal(api.workflowSafeWebUrl('https://status.example.com/a'), 'https://status.example.com/a');
  assert.equal(api.workflowSafeWebUrl('https://例子.测试/help'), 'https://例子.测试/help');
  assert.equal(api.workflowSafeWebUrl('https://例子。测试/help'), 'https://例子.测试/help');
  assert.equal(api.workflowSafeWebUrl('https://例子．测试/help'), 'https://例子.测试/help');
  assert.equal(api.workflowSafeWebUrl('https://例子｡测试:8443/a?b=1#c'), 'https://例子.测试:8443/a?b=1#c');
  assert.equal(api.workflowSafeWebUrl('https://中文.example.com:8443/a?b=1#c'), 'https://中文.example.com:8443/a?b=1#c');
  assert.equal(api.workflowSafeWebUrl('http://127.0.0.1:8080/ok'), 'http://127.0.0.1:8080/ok');
  assert.equal(
    api.workflowSubjectLine({
      kind: 'url',
      key: 'u-idn',
      address: null,
      title: '',
      url: 'https://例子。测试/help'
    }),
    '例子.测试'
  );
  assert.equal(api.workflowSafeWebUrl('\nhttps://example.com'), null);
  assert.equal(api.workflowSafeWebUrl(' https://example.com '), null);
  assert.equal(api.workflowSafeWebUrl('https://example.com\r\n'), null);
  assert.equal(api.workflowSafeWebUrl('\thttps://example.com'), null);
  assert.equal(api.workflowSafeWebUrl('\u3000https://example.com'), null);
  assert.equal(api.workflowSafeWebUrl('javascript:alert(1)'), null);
  assert.equal(api.workflowSafeWebUrl('data:text/plain,hi'), null);
  assert.equal(api.workflowSafeWebUrl('file:///etc/passwd'), null);
  assert.equal(api.workflowSafeWebUrl('https://user:pass@例子.测试/'), null);
  assert.equal(api.workflowSafeWebUrl('https://user:pass@例子。测试/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子..测试/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子。。测试/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子.。测试/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://-例子。测试/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子-。测试/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子.测试\\evil.com/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子。测试\\evil.com/help'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子.测试/bad path'), null);
  assert.equal(api.workflowSafeWebUrl('https://例子.测试/\u0007'), null);

  assert.equal(api.workflowStepTime(342), '0.3s');
  assert.equal(api.workflowStepTime(9950), '10s');
  assert.equal(api.workflowStepTime(59500), '1m 0s');
  assert.equal(
    api.workflowOneLine('## Done\n\n```json\n{"ok":true}\n```\nFixed `my_fn` and **tests** pass. Next.'),
    'Fixed my_fn and tests pass.'
  );
  const stepRefs = [
    { ...prRef, state: 'open', steps: ['review', 'checks'], origin: 'trigger' },
    { ...issueRef, state: 'open', steps: ['triage'], origin: 'step' }
  ];
  assert.equal(api.workflowStepReferences(stepRefs, 'checks').length, 1);
  assert.equal(api.workflowStepReferences(stepRefs, 'deploy').length, 0);
});

test('workflowNeedsYouCount matches upstream SQL openQuestions + pausedRuns across combinations', () => {
  assert.equal(api.workflowNeedsYouCount(undefined), 0);
  assert.equal(api.workflowNeedsYouCount({ workflows: [], runs: [], questions: [] }), 0);

  // Single run with 2 open questions counts as 2
  assert.equal(
    api.workflowNeedsYouCount({
      workflows: [],
      runs: [makeRun('r1', { status: 'waiting' })],
      questions: [
        makeQuestion('r1', { title: 'Q1' }, { name: 'q1' }),
        makeQuestion('r1', { title: 'Q2' }, { name: 'q2' })
      ]
    }),
    2
  );

  // Parent and child runs with combined paused + open questions
  assert.equal(
    api.workflowNeedsYouCount({
      workflows: [],
      runs: [
        makeRun('parent-waiting', { status: 'waiting' }),
        makeRun('child-paused', { status: 'paused', parentRunId: 'parent-waiting' }),
        makeRun('parent-paused', { status: 'paused' }),
        makeRun('child-waiting', { status: 'waiting', parentRunId: 'parent-paused' }),
        makeRun('done', { status: 'completed', endedAt: at(5) }),
        makeRun('skipped', { status: 'skipped', endedAt: at(5) })
      ],
      questions: [
        makeQuestion('parent-waiting', { title: 'P?' }, { name: 'p' }),
        makeQuestion('child-waiting', { title: 'C1?' }, { name: 'c1' }),
        makeQuestion('child-waiting', { title: 'C2?' }, { name: 'c2' })
      ]
    }),
    5 // 3 open questions + 2 paused runs
  );

  // A paused run that also has an open question contributes both (matches SQL COUNT(waits) + COUNT(paused))
  assert.equal(
    api.workflowNeedsYouCount({
      workflows: [],
      runs: [makeRun('both', { status: 'paused' })],
      questions: [makeQuestion('both', { title: 'Still open?' })]
    }),
    2
  );
});

test('write payload builders preserve verbatim choice/name/runId and enforce strict contract validation', () => {
  assert.deepEqual(api.workflowAnswerPayload('r1', 'approve', 'Ship'), {
    runId: 'r1',
    name: 'approve',
    choice: 'Ship'
  });
  assert.deepEqual(api.workflowAnswerPayload('r1', 'approve', 'Hold', '  '), {
    runId: 'r1',
    name: 'approve',
    choice: 'Hold'
  });
  assert.deepEqual(api.workflowAnswerPayload('r1', 'approve', 'Hold', '  Line 1\nLine 2  '), {
    runId: 'r1',
    name: 'approve',
    choice: 'Hold',
    reason: 'Line 1\nLine 2'
  });

  // Regression #1: verbatim preservation when workflow declares both "Approve" and " Approve " and padded name/runId
  const snap = api.parseWorkflowRunsSnapshot({
    workflows: [],
    runs: [makeRun(' run-1 ')],
    questions: [
      makeQuestion(' run-1 ', { title: 'Choose', choices: ['Approve', ' Approve '] }, { name: ' approve ' })
    ]
  });
  assert.equal(snap.runs[0].runId, ' run-1 ');
  assert.equal(snap.questions[0].runId, ' run-1 ');
  assert.equal(snap.questions[0].name, ' approve ');
  const qView = api.readWorkflowQuestion(snap.questions[0]);
  assert.deepEqual(qView.choices.map(c => c.value), ['Approve', ' Approve ']);
  assert.deepEqual(
    api.workflowAnswerPayload(snap.questions[0].runId, snap.questions[0].name, qView.choices[1].value),
    {
      runId: ' run-1 ',
      name: ' approve ',
      choice: ' Approve '
    }
  );
  // No artificial length limits on runId, name, choice
  const longRunId = 'r'.repeat(500);
  const longName = 'n'.repeat(500);
  const longChoice = 'c'.repeat(2000);
  assert.deepEqual(api.workflowAnswerPayload(longRunId, longName, longChoice), {
    runId: longRunId,
    name: longName,
    choice: longChoice
  });

  assert.throws(() => api.workflowAnswerPayload('', 'approve', 'Ship'));
  assert.throws(() => api.workflowAnswerPayload('r1', '', 'Ship'));
  assert.throws(() => api.workflowAnswerPayload('r1', 'approve', ''));
  assert.throws(() => api.workflowAnswerPayload(null, 'approve', 'Ship'));
  assert.throws(() => api.workflowAnswerPayload('r1', 'approve', 'Ship', 123));

  assert.deepEqual(api.workflowResumePayload(' r1 '), { runId: ' r1 ' });
  assert.deepEqual(api.workflowResumePayload(longRunId), { runId: longRunId });
  assert.throws(() => api.workflowResumePayload(''));

  assert.deepEqual(api.workflowCancelPayload(' r1 '), { runId: ' r1 ' });
  assert.deepEqual(api.workflowCancelPayload('r1', '  '), { runId: 'r1' });
  assert.deepEqual(api.workflowCancelPayload('r1', '  superseded  '), {
    runId: 'r1',
    reason: 'superseded'
  });
  assert.throws(() => api.workflowCancelPayload(''));

  assert.deepEqual(api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12'), {
    subject: 'https://github.com/org/repo/pull/12'
  });
  assert.deepEqual(
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      projectId: 'p1',
      repository: 'org/repo',
      number: 12,
      host: 'github.com',
      extraIgnored: 'nope'
    }),
    {
      subject: 'https://github.com/org/repo/pull/12',
      pullRequest: {
        projectId: 'p1',
        repository: 'org/repo',
        number: 12,
        host: 'github.com'
      }
    }
  );
  assert.throws(() => api.workflowRunsAboutPayload(''));
  assert.throws(() =>
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      provider: 'github',
      owner: 'org',
      repo: 'repo',
      number: 12
    })
  );
  assert.throws(() =>
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      projectId: 'p1',
      repository: 'org/repo',
      number: -1
    })
  );
  assert.throws(() =>
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      projectId: '',
      repository: 'org/repo',
      number: 12
    })
  );
  assert.throws(() =>
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      projectId: 'p1',
      repository: '',
      number: 12
    })
  );
  assert.throws(() =>
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      projectId: 'p1',
      repository: 'org/repo',
      number: 12,
      host: '   '
    })
  );
  assert.throws(() =>
    api.workflowRunsAboutPayload('https://github.com/org/repo/pull/12', {
      projectId: 'p1',
      repository: 'org/repo',
      number: 12,
      host: null
    })
  );
});

test('isWorkflowAccessDeniedOrDisabledError distinguishes auth/disabled errors from normal failures', () => {
  const serverOffRpc = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    'WorkflowRequestError',
    '',
    'Workflows are off on this server. Turn them on in its Settings → Labs → Workflows, or without a desktop, set "workflowsEnabled": true in userdata/settings.json in its T3 home (~/.t3 by default).'
  );
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(serverOffRpc), true);
  assert.equal(api.isWorkflowDisabledError(serverOffRpc), true);
  assert.equal(api.isWorkflowAuthorizationError(serverOffRpc), false);

  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('Workflows are off on this server.')), true);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('当前环境工作流未开启')), true);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('工作流已关闭')), true);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError({ _tag: 'WorkflowInputError', problem: 'Workflows   are   off on this server' }), true);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new wire.RpcFailure('rejected', true, 'WorkflowRequestError', 'workflows_disabled')), true);

  const authRpc = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    'EnvironmentAuthorizationError',
    'unauthorized',
    'Missing required scope orchestration:read'
  );
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(authRpc), true);
  assert.equal(api.isWorkflowAuthorizationError(authRpc), true);
  assert.equal(api.isWorkflowDisabledError(authRpc), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('此连接没有查看工作流的权限')), true);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('会话权限尚未确认，暂无法查看工作流')), true);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError({ errorTag: 'ForbiddenError' }), true);

  // Normal network, timeout, and non-disabled workflow errors must not trigger access revocation.
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('Network timeout')), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('Failed to fetch')), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new Error('ECONNREFUSED 127.0.0.1:3773')), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(new wire.RpcFailure('请求超时，请重试', false)), false);
  assert.equal(
    api.isWorkflowAccessDeniedOrDisabledError(
      new wire.RpcFailure(
        '服务端拒绝请求或任务失败，请在远端服务端核对详情',
        true,
        'WorkflowRequestError',
        '',
        'Workflow run r1 was not found.'
      )
    ),
    false
  );
  // Regression #2: upstream WorkflowRunNotFoundError / WorkflowNotRegisteredError / WorkflowHookBusyError embed user IDs and must never trip auth/disabled classifiers
  assert.equal(
    api.isWorkflowAccessDeniedOrDisabledError(
      new wire.RpcFailure(
        '服务端拒绝请求或任务失败，请在远端服务端核对详情',
        true,
        'WorkflowRequestError',
        '',
        'Workflow run permission-check was not found.'
      )
    ),
    false
  );
  assert.equal(
    api.isWorkflowAuthorizationError(new Error('Workflow run permission-check was not found.')),
    false
  );
  assert.equal(
    api.isWorkflowAuthorizationError(new Error('Workflow run forbidden-audit was not found.')),
    false
  );
  assert.equal(
    api.isWorkflowAuthorizationError(new Error('No workflow named unauthorized is registered.')),
    false
  );
  assert.equal(
    api.isWorkflowAuthorizationError(new Error('Hook permission-hook has started as many runs as it may in a minute.')),
    false
  );
  assert.equal(
    api.isWorkflowDisabledError(new Error('Workflow run workflows are off was not found.')),
    false
  );
  assert.equal(
    api.isWorkflowAuthorizationError(new Error('Permission check step timed out')),
    false
  );
  // Regression Round 4 P2 #2: multiline entity IDs and >512-char Wire-truncated WorkflowRequestError messages must stay non-auth
  const multilineNotFound = wire.inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'WorkflowRequestError',
      message: 'Workflow run forbidden\naudit was not found.'
    }
  });
  const multilineRpc = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    multilineNotFound.tag,
    multilineNotFound.reason,
    multilineNotFound.message
  );
  assert.equal(api.isWorkflowAuthorizationError(multilineRpc), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(multilineRpc), false);

  const longRunId = 'forbidden-' + 'x'.repeat(520);
  const truncatedNotFound = wire.inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'WorkflowRequestError',
      message: `Workflow run ${longRunId} was not found.`
    }
  });
  assert.equal(truncatedNotFound.message.length, 512, 'Wire truncates errorMessage at 512 chars');
  const truncatedRpc = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    truncatedNotFound.tag,
    truncatedNotFound.reason,
    truncatedNotFound.message
  );
  assert.equal(api.isWorkflowAuthorizationError(truncatedRpc), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(truncatedRpc), false);

  const truncatedOff = wire.inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'WorkflowRequestError',
      message: 'Workflows are off on this server. Turn them on in its Settings → Labs → Workflows.'
    }
  });
  const offRpc = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    truncatedOff.tag,
    truncatedOff.reason,
    truncatedOff.message
  );
  assert.equal(api.isWorkflowDisabledError(offRpc), true);
  assert.equal(api.isWorkflowAuthorizationError(offRpc), false);

  const wireAuth = wire.inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'EnvironmentAuthorizationError',
      reason: 'forbidden',
      message: 'Missing required scope orchestration:operate'
    }
  });
  const wireAuthRpc = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    wireAuth.tag,
    wireAuth.reason,
    wireAuth.message
  );
  assert.equal(api.isWorkflowAuthorizationError(wireAuthRpc), true);

  assert.equal(
    api.isWorkflowAuthorizationError(new Error('Forbidden')),
    true
  );
  assert.equal(
    api.isWorkflowAuthorizationError(new Error('Permission denied')),
    true
  );
  assert.equal(
    api.isWorkflowAccessDeniedOrDisabledError(
      new wire.RpcFailure(
        '服务端拒绝请求或任务失败，请在远端服务端核对详情',
        true,
        'WorkflowRequestError',
        '',
        'This server defines no workflows yet. Add a file to the workflows folder of its T3 home.'
      )
    ),
    false
  );
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(undefined), false);
  assert.equal(api.isWorkflowAccessDeniedOrDisabledError(null), false);
});
