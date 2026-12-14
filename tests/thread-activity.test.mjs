import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, htmlRenderUrl, markdownUrl, mcpAppUrl } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const source = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadItems.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./HtmlRender'", JSON.stringify(htmlRenderUrl))
  .replace("'./McpApp'", JSON.stringify(mcpAppUrl))
  .replace("'./Markdown'", JSON.stringify(markdownUrl));
const {
  activityLines, activitySummary, isPlainUserText,
  USER_MESSAGE_FOLDED_HEIGHT, isTallEnoughToFold, toggleExpandedUserMessage,
  isHiddenWorkItem, isProminentWorkItem, summarizeWork,
  formatWorkDuration, deriveCheckpointBadges, groupWorkByMessage,
  parseDiffPreviewLines, resolveExpandedActivityBody, isActivityInProgress,
  canForkAssistantItem, buildMessageFooterMap, formatMessageTimestamp,
  deriveLiveThinkingRow, emptyLiveThinkingRow, providerDisplayName,
  providerStartingPhaseLabel, resolveRunStartupPhase, runHasProviderOutput,
  extractGeneratedImagePaths, extractToolOutputImageCount, extractViewedImagePath,
  formatTurnItemExpandedOutput, isImageGenerationToolItem,
  workGroupGeneratedImages, workGroupViewedImages
} = await import(data(compile(source)));

test('command_execution summarizes first command line and exit tone', () => {
  const [ok, fail, running, empty] = activityLines([
    { id: '1', type: 'command_execution', status: 'completed', exitCode: 0, input: 'rg   "复制全部" entry/src', output: 'hit' },
    { id: '2', type: 'command_execution', status: 'failed', exitCode: 2, input: 'npm test', output: 'err' },
    { id: '3', type: 'command_execution', status: 'inProgress', input: 'sleep 1' },
    { id: '4', type: 'command_execution', status: 'completed' },
  ]).map(activitySummary);

  assert.deepEqual(ok, { icon: 'cmd', title: 'rg "复制全部" entry/src', badge: 'exit 0', badgeTone: 'success', additions: '', deletions: '' });
  assert.deepEqual(fail, { icon: 'cmd', title: 'npm test', badge: 'exit 2', badgeTone: 'danger', additions: '', deletions: '' });
  assert.deepEqual(running, { icon: 'cmd', title: 'sleep 1', badge: '运行中', badgeTone: 'neutral', additions: '', deletions: '' });
  assert.deepEqual(empty, { icon: 'cmd', title: '命令', badge: '完成', badgeTone: 'success', additions: '', deletions: '' });
});

test('file_change splits file title and additions/deletions', () => {
  const [changed] = activityLines([
    { id: 'f1', type: 'file_change', fileName: 'TerminalPanel.ets', additions: 18, deletions: 9 }
  ]).map(activitySummary);
  assert.deepEqual(changed, { icon: 'file', title: 'TerminalPanel.ets', badge: '', badgeTone: 'neutral', additions: '+18', deletions: '−9' });
});

test('file_search, reasoning, checkpoint and error summarize cleanly', () => {
  const [search, reasoning, checkpoint, err] = activityLines([
    { id: 's1', type: 'file_search', status: 'completed', pattern: '*.ets', results: [] },
    { id: 'r1', type: 'reasoning', status: 'inProgress', text: 'thinking...' },
    { id: 'c1', type: 'checkpoint', files: [{ path: 'a.ts' }] },
    { id: 'e1', type: 'error', failure: { class: 'network', message: 'timeout' } },
  ]).map(activitySummary);

  assert.deepEqual(search, { icon: 'file', title: '搜索 *.ets', badge: '完成', badgeTone: 'success', additions: '', deletions: '' });
  assert.deepEqual(reasoning, { icon: 'thinking', title: 'thinking...', badge: '思考中', badgeTone: 'neutral', additions: '', deletions: '' });
  assert.deepEqual(checkpoint, { icon: 'info', title: '检查点', badge: '', badgeTone: 'neutral', additions: '', deletions: '' });
  assert.equal(err.badge, '失败');
  assert.equal(err.badgeTone, 'danger');
});

test('isPlainUserText detects plain vs markdown messages', () => {
  assert.equal(isPlainUserText('1'), true);
  assert.equal(isPlainUserText('把终端选字的按钮挪到输出区域下面'), true);
  assert.equal(isPlainUserText('第一行\n第二行'), true);
  assert.equal(isPlainUserText('看看 `Index.ets`'), false);
  assert.equal(isPlainUserText('- item 1'), false);
  assert.equal(isPlainUserText('# Title'), false);
  assert.equal(isPlainUserText('**bold**'), false);
  assert.equal(isPlainUserText('https://example.com'), false);
});

test('isHiddenWorkItem filters pure noise while keeping failures and prominent items', () => {
  assert.equal(isHiddenWorkItem({ id: 'cp', type: 'checkpoint', files: [] }), true);
  assert.equal(isHiddenWorkItem({ id: 'todo', type: 'todo_list', steps: [] }), true);
  assert.equal(isHiddenWorkItem({ id: 'req', type: 'run_interrupt_request' }), true);
  assert.equal(isHiddenWorkItem({ id: 'prep-ok', type: 'command_execution', status: 'completed', exitCode: 0, input: 'Preparing workspace' }), true);
  assert.equal(isHiddenWorkItem({ id: 'prep-defer', type: 'command_execution', status: 'completed', exitCode: 0, input: 'Preparing workspace', deferredWork: true }), false);
  assert.equal(isHiddenWorkItem({ id: 'prep-fail', type: 'command_execution', status: 'failed', exitCode: 1, input: 'Preparing workspace' }), false);
  assert.equal(isHiddenWorkItem({ id: 'prep-cancel-err', type: 'error', status: 'cancelled', failure: { code: 'workspace_preparation_failed' } }), true);

  assert.equal(isProminentWorkItem({ id: 'e', type: 'error', status: 'failed', failure: { message: 'boom' } }), true);
  assert.equal(isProminentWorkItem({ id: 'int', type: 'run_interrupt_result', message: 'stopped' }), true);
  assert.equal(isProminentWorkItem({ id: 'c', type: 'command_execution', status: 'completed', input: 'ls' }), false);
});

test('summarizeWork and formatWorkDuration format counts, failures, and elapsed time', () => {
  assert.equal(formatWorkDuration(0), '');
  assert.equal(formatWorkDuration(400), '<1 秒');
  assert.equal(formatWorkDuration(23000), '23 秒');
  assert.equal(formatWorkDuration(72000), '1 分 12 秒');
  assert.equal(formatWorkDuration(3720000), '1 小时 2 分');

  const lines = activityLines([
    { id: 'c1', type: 'command_execution', status: 'completed', exitCode: 0, input: 'rg foo' },
    { id: 'f1', type: 'file_change', fileName: 'a.ts', additions: 12, deletions: 3 },
    { id: 'c2', type: 'command_execution', status: 'failed', exitCode: 1, input: 'npm test' },
    { id: 's1', type: 'file_search', status: 'completed', pattern: '*.ts' },
  ]);
  const s = summarizeWork(lines);
  assert.equal(s.totalSteps, 4);
  assert.equal(s.commands, 2);
  assert.equal(s.files, 1);
  assert.equal(s.searches, 1);
  assert.equal(s.failures, 1);
  assert.equal(s.additions, 12);
  assert.equal(s.deletions, 3);
  assert.equal(s.label, '运行 2 条命令，修改 1 个文件，搜索 1 次');
  assert.equal(s.failureLabel, '1 失败');
});

test('deriveCheckpointBadges ignores empty checkpoints and honors filesTotal', () => {
  const messages = [{ id: 'a1', role: 'assistant', text: 'ok', streaming: false, runId: 'r1' }];
  const derived = deriveCheckpointBadges(
    [
      { id: 'cp0', runId: 'r0', status: 'ready', files: [] },
      { id: 'cp-miss', runId: 'r1', status: 'missing', files: [{ path: 'x.ts', additions: 1, deletions: 0 }] },
      {
        id: 'cp1',
        runId: 'r1',
        status: 'ready',
        files: [{ path: 'auth/session.ts', additions: 12, deletions: 3 }],
        filesTotal: { count: 2, additions: 24, deletions: 6 }
      }
    ],
    [{ id: 'cp-item-empty', type: 'checkpoint', runId: 'r0', files: [] }],
    messages
  );
  assert.equal(derived.byRun['r0'], undefined);
  assert.equal(derived.byAssistantMessage['a1']?.fileCount, 2);
  assert.equal(derived.byAssistantMessage['a1']?.diffLabel, '+24 −6');
  assert.equal(derived.byAssistantMessage['a1']?.label, '2 文件');
});

test('groupWorkByMessage places work chronologically, hides pure Q&A noise, and handles interrupted tail', () => {
  const clean = groupWorkByMessage(
    [
      { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'hi' },
      { id: 'tp1', type: 'command_execution', runId: 'r1', status: 'completed', exitCode: 0, input: 'Preparing workspace' },
      { id: 'ta1', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: 'hello' },
      { id: 'tc1', type: 'checkpoint', runId: 'r1', status: 'completed', files: [] }
    ],
    [{ id: 'r1', status: 'completed', startedAt: '2026-11-18T08:55:39Z', completedAt: '2026-11-18T08:55:50Z' }],
    [{ id: 'cp1', runId: 'r1', status: 'ready', files: [] }],
    [
      { id: 'u1', role: 'user', text: 'hi', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: 'hello', streaming: false, runId: 'r1' }
    ]
  );
  assert.equal(clean.hasVisible, false);
  assert.equal(Object.keys(clean.before).length, 0);
  assert.equal(clean.tail, undefined);

  const rich = groupWorkByMessage(
    [
      { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'fix' },
      { id: 'tp1', type: 'command_execution', runId: 'r1', status: 'completed', exitCode: 0, input: 'Preparing workspace' },
      { id: 'w1', type: 'file_search', runId: 'r1', status: 'completed', pattern: 'session' },
      { id: 'w2', type: 'command_execution', runId: 'r1', status: 'failed', exitCode: 1, input: 'npm test' },
      { id: 'ta1', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: 'fixed' },
      { id: 'tu2', type: 'user_message', messageId: 'u2', runId: 'r2', text: 'refactor' },
      { id: 'w3', type: 'file_search', runId: 'r2', status: 'completed', pattern: '*.ts' },
      { id: 'e2', type: 'error', runId: 'r2', status: 'failed', failure: { class: 'provider', message: 'stopped' } }
    ],
    [
      { id: 'r1', status: 'completed', startedAt: '2026-11-18T08:00:00Z', completedAt: '2026-11-18T08:01:12Z' },
      { id: 'r2', status: 'interrupted', startedAt: '2026-11-18T08:02:00Z', completedAt: '2026-11-18T08:02:23Z' }
    ],
    [
      { id: 'cp1', runId: 'r1', status: 'ready', files: [{ path: 'auth/session.ts', additions: 12, deletions: 3 }] }
    ],
    [
      { id: 'u1', role: 'user', text: 'fix', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: 'fixed', streaming: false, runId: 'r1' },
      { id: 'u2', role: 'user', text: 'refactor', streaming: false, runId: 'r2' }
    ]
  );
  assert.equal(rich.hasVisible, true);
  assert.equal(rich.before['a1'].items.length, 2);
  assert.equal(rich.before['a1'].runMeta.headerLabel, '已工作 1 分 12 秒 · 2 步');
  assert.equal(rich.before['a1'].checkpoint.diffLabel, '+12 −3');
  assert.equal(rich.before['a1'].defaultExpanded, false);
  assert.equal(rich.tail.runMeta.headerLabel, '你在 23 秒后停止了');
  assert.equal(rich.tail.prominent.length, 1);
  assert.equal(rich.tail.defaultExpanded, true);
});

test('checkpoint turn item emitted after assistant_message does not duplicate into tail', () => {
  const res = groupWorkByMessage(
    [
      { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'q1' },
      { id: 'ta1', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: 'ans1' },
      { id: 'tc1', type: 'checkpoint', runId: 'r1', status: 'completed', files: [{ path: 'MATH.md', additions: 3, deletions: 0 }] },
      { id: 'tu2', type: 'user_message', messageId: 'u2', runId: 'r2', text: 'q2' },
      { id: 'ta2', type: 'assistant_message', messageId: 'a2', runId: 'r2', text: 'ans2' },
      { id: 'tc2', type: 'checkpoint', runId: 'r2', status: 'completed', files: [] }
    ],
    [
      { id: 'r1', status: 'completed', startedAt: '2026-11-18T15:25:06Z', completedAt: '2026-11-18T15:25:12Z' },
      { id: 'r2', status: 'completed', startedAt: '2026-11-18T15:29:33Z', completedAt: '2026-11-18T15:29:39Z' }
    ],
    [
      { id: 'cp1', runId: 'r1', status: 'ready', files: [{ path: 'MATH.md', kind: 'modified', additions: 3, deletions: 0 }] },
      { id: 'cp2', runId: 'r2', status: 'ready', files: [] }
    ],
    [
      { id: 'u1', role: 'user', text: 'q1', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: 'ans1', streaming: false, runId: 'r1' },
      { id: 'u2', role: 'user', text: 'q2', streaming: false, runId: 'r2' },
      { id: 'a2', role: 'assistant', text: 'ans2', streaming: false, runId: 'r2' }
    ]
  );
  assert.equal(Object.keys(res.before).length, 1);
  assert.equal(res.before['a1'].checkpoint.diffLabel, '+3');
  assert.equal(res.tail, undefined);
});

test('parseDiffPreviewLines classifies add, del, hunk and file headers, preserving changed -- and ++ lines inside hunks', () => {
  assert.deepEqual(
    parseDiffPreviewLines('--- a.ts\n+++ a.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n ctx'),
    [
      { text: '--- a.ts', tone: 'plain' },
      { text: '+++ a.ts', tone: 'plain' },
      { text: '@@ -1,2 +1,2 @@', tone: 'hunk' },
      { text: '-old', tone: 'del' },
      { text: '+new', tone: 'add' },
      { text: ' ctx', tone: 'plain' }
    ]
  );

  // Inside a hunk, deleted --- and added +++ content lines stay del/add, while a new diff --git resets inHunk.
  assert.deepEqual(
    parseDiffPreviewLines([
      'diff --git a/doc.md b/doc.md',
      '--- a/doc.md',
      '+++ b/doc.md',
      '@@ -1,3 +1,3 @@',
      '---',
      '--- --old-flag',
      '+++ ++new-counter',
      '+++',
      'diff --git a/other.ts b/other.ts',
      '--- /dev/null',
      '+++ b/other.ts',
      '@@ -0,0 +1,1 @@',
      '+++ added line'
    ].join('\n')),
    [
      { text: 'diff --git a/doc.md b/doc.md', tone: 'plain' },
      { text: '--- a/doc.md', tone: 'plain' },
      { text: '+++ b/doc.md', tone: 'plain' },
      { text: '@@ -1,3 +1,3 @@', tone: 'hunk' },
      { text: '---', tone: 'del' },
      { text: '--- --old-flag', tone: 'del' },
      { text: '+++ ++new-counter', tone: 'add' },
      { text: '+++', tone: 'add' },
      { text: 'diff --git a/other.ts b/other.ts', tone: 'plain' },
      { text: '--- /dev/null', tone: 'plain' },
      { text: '+++ b/other.ts', tone: 'plain' },
      { text: '@@ -0,0 +1,1 @@', tone: 'hunk' },
      { text: '+++ added line', tone: 'add' }
    ]
  );

  // Hunkless snippet with non-header --- or +++ lines treats them as changed lines, while lone git headers stay plain.
  assert.deepEqual(
    parseDiffPreviewLines('--- deleted comment\n+++i;\n--- a/x.ts\n+++ b/x.ts'),
    [
      { text: '--- deleted comment', tone: 'del' },
      { text: '+++i;', tone: 'add' },
      { text: '--- a/x.ts', tone: 'plain' },
      { text: '+++ b/x.ts', tone: 'plain' }
    ]
  );
});

test('groupWorkByMessage places post-assistant failure into afterAssistant and gives unique groupIds per message', async () => {
  const { threadItemsUrl } = await import('./load-core.mjs');
  const { activityLines, activitySummary } = await import(threadItemsUrl);

  const res = groupWorkByMessage(
    [
      { id: 'u1', type: 'user_message', role: 'user', text: 'go', runId: 'r1' },
      { id: 't1', type: 'tool_call', title: 'Read foo.ts', status: 'completed', runId: 'r1' },
      { id: 'a1a', type: 'assistant_message', role: 'assistant', text: 'part 1', runId: 'r1' },
      { id: 't2', type: 'tool_call', title: 'Read bar.ts', status: 'completed', runId: 'r1' },
      { id: 'a1b', type: 'assistant_message', role: 'assistant', text: 'part 2', runId: 'r1' },
      { id: 'err-r1', type: 'error', status: 'failed', failure: { message: 'provider_error 4m36s timeout' }, runId: 'r1' },
      { id: 'u2', type: 'user_message', role: 'user', text: 'next', runId: 'r2' },
      { id: 'a2', type: 'assistant_message', role: 'assistant', text: 'done', runId: 'r2' }
    ],
    [],
    [],
    [
      { id: 'u1', role: 'user', text: 'go', streaming: false, runId: 'r1' },
      { id: 'a1a', role: 'assistant', text: 'part 1', streaming: false, runId: 'r1' },
      { id: 'a1b', role: 'assistant', text: 'part 2', streaming: false, runId: 'r1' },
      { id: 'u2', role: 'user', text: 'next', streaming: false, runId: 'r2' },
      { id: 'a2', role: 'assistant', text: 'done', streaming: false, runId: 'r2' }
    ]
  );

  assert.equal(res.tail, undefined);
  assert.ok(res.before['a1a']);
  assert.ok(res.before['a1b']);
  assert.notEqual(res.before['a1a'].groupId, res.before['a1b'].groupId);
  assert.ok(res.afterAssistant?.['a1b']);
  assert.equal(res.afterAssistant['a1b'].prominent.some((a) => a.id === 'err-r1'), true);
  assert.equal(res.before['a2'], undefined);

  const [summary] = activityLines([
    {
      id: 'dt1',
      type: 'dynamic_tool',
      toolName: 'Read',
      title: 'Read src/App.ets',
      status: 'completed',
      runId: 'r1'
    }
  ]).map(activitySummary);
  assert.equal(summary.title.includes('dynamic_tool'), false);
  assert.equal(summary.title.includes('completed'), false);
});

test('resolveExpandedActivityBody tracks live reasoning deltas and fetched historical snapshots', () => {
  assert.equal(
    resolveExpandedActivityBody(
      { itemId: 'r1', kind: 'reasoning', label: '思考过程 · inProgress', text: 'The new user request indicates a desire for logos and better wrapping.' },
      'The new user request indicates a desire for'
    ),
    'The new user request indicates a desire for logos and better wrapping.'
  );
  assert.equal(
    resolveExpandedActivityBody(
      { itemId: 'r2', kind: 'reasoning', label: '思考过程 · completed', text: '' },
      'Loaded full reasoning text from turnItem RPC.'
    ),
    'Loaded full reasoning text from turnItem RPC.'
  );
  assert.equal(
    resolveExpandedActivityBody(
      { itemId: 'c1', kind: 'command_execution', label: '命令 · completed · exit 0', text: 'ls\npartial' },
      'ls\nfull output'
    ),
    'ls\nfull output'
  );
});

test('completed work groups inside a still-running run do not show 正在执行', () => {
  const res = groupWorkByMessage(
    [
      { id: 'u1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'monitor' },
      { id: 'dt1', type: 'dynamic_tool', runId: 'r1', status: 'completed', toolName: 't3_thread_read', title: null },
      { id: 'dt2', type: 'dynamic_tool', runId: 'r1', status: 'completed', toolName: 'schedule', title: 'Run schedule' },
      { id: 'a1', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: '其余 3 个会话仍在运行中，90 秒后继续复查。' },
      { id: 'rs1', type: 'reasoning', runId: 'r1', status: 'running', text: 'checking status' },
      { id: 'dt3', type: 'dynamic_tool', runId: 'r1', status: 'completed', title: null },
      { id: 'a2', type: 'assistant_message', messageId: 'a2', runId: 'r1', text: '其余 3 个会话仍在运行中，90 秒后继续复查。' },
      { id: 'rs2', type: 'reasoning', runId: 'r1', status: 'running', text: 'preparing next check' },
      { id: 'cmd1', type: 'command_execution', runId: 'r1', status: 'running', input: 'npm test' }
    ],
    [{ id: 'r1', status: 'running', startedAt: '2026-11-22T03:48:00Z', completedAt: null }],
    [],
    [
      { id: 'u1', role: 'user', text: 'monitor', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: '其余 3 个会话仍在运行中，90 秒后继续复查。', streaming: false, runId: 'r1' },
      { id: 'a2', role: 'assistant', text: '其余 3 个会话仍在运行中，90 秒后继续复查。', streaming: false, runId: 'r1' }
    ]
  );

  // Earlier completed groups before assistant messages must NOT show 正在执行 or stay auto-expanded
  assert.equal(res.before['a1'].runMeta.running, false);
  assert.equal(res.before['a1'].summary.running, false);
  assert.equal(res.before['a1'].runMeta.headerLabel, '2 步执行过程');
  assert.equal(res.before['a1'].defaultExpanded, false);

  // Superseded reasoning in an earlier group must be settled to completed
  assert.equal(res.before['a2'].runMeta.running, false);
  assert.equal(res.before['a2'].summary.running, false);
  assert.equal(res.before['a2'].runMeta.headerLabel, '2 步执行过程');
  assert.equal(res.before['a2'].defaultExpanded, false);
  assert.equal(res.before['a2'].items[0].status, 'completed');

  // Active tail with a running command DOES show 正在执行, while superseded reasoning before it is settled
  assert.equal(res.tail.runMeta.running, true);
  assert.equal(res.tail.summary.running, true);
  assert.equal(res.tail.runMeta.headerLabel, '正在执行 · 2 步');
  assert.equal(res.tail.defaultExpanded, true);
  assert.equal(res.tail.items[0].status, 'completed');
  assert.equal(res.tail.items[1].status, 'running');
});

test('tail group with all steps completed does not falsely show 正在执行', () => {
  const runningWait = groupWorkByMessage(
    [
      { id: 'u1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'check' },
      { id: 'dt1', type: 'dynamic_tool', runId: 'r1', status: 'completed', title: 'Read App.ets' },
      { id: 'dt2', type: 'dynamic_tool', runId: 'r1', status: 'completed', title: 'Run schedule' }
    ],
    [{ id: 'r1', status: 'running', startedAt: '2026-11-22T03:48:00Z', completedAt: null }],
    [],
    [{ id: 'u1', role: 'user', text: 'check', streaming: false, runId: 'r1' }]
  );
  assert.equal(runningWait.tail.runMeta.running, false);
  assert.equal(runningWait.tail.summary.running, false);
  assert.equal(runningWait.tail.runMeta.headerLabel, '2 步执行过程');
  assert.equal(runningWait.tail.defaultExpanded, true);

  const waitingRun = groupWorkByMessage(
    [
      { id: 'u1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'check' },
      { id: 'dt1', type: 'dynamic_tool', runId: 'r1', status: 'completed', title: 'Run schedule' }
    ],
    [{ id: 'r1', status: 'waiting', startedAt: '2026-11-22T03:48:00Z', completedAt: null }],
    [],
    [{ id: 'u1', role: 'user', text: 'check', streaming: false, runId: 'r1' }]
  );
  assert.equal(waitingRun.tail.runMeta.running, false);
  assert.equal(waitingRun.tail.runMeta.headerLabel, '1 步执行过程');
  assert.equal(waitingRun.tail.defaultExpanded, false);
});

test('settled run clears stale running items and multi-group interrupted run marks only final group', () => {
  const settled = groupWorkByMessage(
    [
      { id: 'u1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'go' },
      { id: 'c1', type: 'command_execution', runId: 'r1', status: 'running', input: 'ls' },
      { id: 'a1', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: 'done' }
    ],
    [{ id: 'r1', status: 'completed', startedAt: '2026-11-22T04:00:00Z', completedAt: '2026-11-22T04:00:10Z' }],
    [],
    [
      { id: 'u1', role: 'user', text: 'go', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: 'done', streaming: false, runId: 'r1' }
    ]
  );
  assert.equal(settled.before['a1'].runMeta.running, false);
  assert.equal(settled.before['a1'].summary.running, false);
  assert.equal(settled.before['a1'].runMeta.headerLabel, '已工作 10 秒 · 1 步');
  assert.equal(settled.before['a1'].items[0].status, 'completed');

  const multiInterrupted = groupWorkByMessage(
    [
      { id: 'u1', type: 'user_message', messageId: 'u1', runId: 'r2', text: 'loop' },
      { id: 'dt1', type: 'dynamic_tool', runId: 'r2', status: 'completed', title: 'Run schedule' },
      { id: 'a1', type: 'assistant_message', messageId: 'a1', runId: 'r2', text: 'step 1' },
      { id: 'c2', type: 'command_execution', runId: 'r2', status: 'running', input: 'sleep 10' },
      { id: 'int1', type: 'run_interrupt_result', runId: 'r2', status: 'completed', message: 'stopped' }
    ],
    [{ id: 'r2', status: 'interrupted', startedAt: '2026-11-22T04:00:00Z', completedAt: '2026-11-22T04:00:25Z' }],
    [],
    [
      { id: 'u1', role: 'user', text: 'loop', streaming: false, runId: 'r2' },
      { id: 'a1', role: 'assistant', text: 'step 1', streaming: false, runId: 'r2' }
    ]
  );
  assert.equal(multiInterrupted.before['a1'].runMeta.interrupted, false);
  assert.equal(multiInterrupted.before['a1'].runMeta.headerLabel, '1 步执行过程');
  assert.equal(multiInterrupted.before['a1'].defaultExpanded, false);
  assert.equal(multiInterrupted.tail.runMeta.interrupted, true);
  assert.equal(multiInterrupted.tail.runMeta.headerLabel, '你在 25 秒后停止了');
  assert.equal(multiInterrupted.tail.defaultExpanded, true);
  assert.equal(multiInterrupted.tail.items[0].status, 'interrupted');
});

test('wire v2 statuses (running/pending/waiting) and untitled dynamic_tool summarize cleanly', () => {
  const lines = activityLines([
    { id: 'c1', type: 'command_execution', status: 'running', input: 'npm test' },
    { id: 'r1', type: 'reasoning', status: 'running', text: 'thinking' },
    { id: 'd1', type: 'dynamic_tool', status: 'completed', title: null, toolName: 't3_thread_read' },
    { id: 'd2', type: 'dynamic_tool', status: 'completed', title: null, toolName: null },
    { id: 'd3', type: 'dynamic_tool', status: 'pending', title: 'Run schedule' },
    { id: 'w1', type: 'web_search', status: 'running', patterns: ['harmony'] }
  ]);
  const summaries = lines.map(activitySummary);

  assert.equal(summaries[0].badge, '运行中');
  assert.equal(isActivityInProgress(lines[0]), true);
  assert.equal(summaries[1].badge, '思考中');
  assert.equal(isActivityInProgress(lines[1]), true);
  assert.equal(summaries[2].icon, 't3');
  assert.equal(summaries[2].title, '已读取会话');
  assert.equal(summaries[2].badge, '完成');
  assert.equal(isActivityInProgress(lines[2]), false);
  assert.equal(summaries[3].title, '工具调用');
  assert.equal(summaries[3].title.includes('completed'), false);
  assert.equal(summaries[4].title, '执行 schedule');
  assert.equal(summaries[4].badge, '进行中');
  assert.equal(summaries[5].icon, 'browser');
  assert.equal(summaries[5].title, '搜索 harmony');
  assert.equal(summaries[5].badge, '进行中');

  assert.equal(isHiddenWorkItem({ id: 'prep-run', type: 'command_execution', status: 'running', input: 'Preparing workspace' }), false);
});

test('T3 MCP tools, eye file reads, and thinking reasoning rows resolve Android-parity icons, labels, and SVG assets', async () => {
  const lines = activityLines([
    { id: 't1', type: 'dynamic_tool', status: 'completed', toolName: 'mcp__t3-code__t3_environment_links', title: null },
    { id: 't2', type: 'dynamic_tool', status: 'running', toolName: 'default_api:mcp_t3-code_t3_thread_search', title: null },
    { id: 't3', type: 'dynamic_tool', status: 'completed', toolName: 't3-code.t3_thread_read', title: '已读取会话“打包”' },
    { id: 't4', type: 'dynamic_tool', status: 'completed', toolName: 't3-code · orchestrator_capabilities', title: null },
    { id: 't5', type: 'dynamic_tool', status: 'completed', toolName: 't3-code.preview_snapshot', title: null },
    { id: 't6', type: 'dynamic_tool', status: 'completed', toolName: 't3-code.pull_request_read', title: null },
    { id: 'r1', type: 'dynamic_tool', status: 'completed', toolName: 'read_file', title: 'Read /Users/zhangyc/App.ets' },
    { id: 'r2', type: 'dynamic_tool', status: 'running', toolName: 'read_file', title: null, input: '/Users/zhangyc/Index.ets' },
    { id: 'th1', type: 'reasoning', status: 'completed', text: '**The Antigravity** check\nsecond line' },
    { id: 'th2', type: 'reasoning', status: 'running', text: '' }
  ]);
  const s = lines.map(activitySummary);

  assert.equal(s[0].icon, 't3');
  assert.equal(s[0].title, '已列出关联的环境');
  assert.equal(s[1].icon, 't3');
  assert.equal(s[1].title, '正在搜索会话内容');
  assert.equal(s[2].icon, 't3');
  assert.equal(s[2].title, '已读取会话“打包”');
  assert.equal(s[3].icon, 't3');
  assert.equal(s[3].title, '已获取编排能力');
  assert.equal(s[4].icon, 'browser');
  assert.equal(s[5].icon, 'pr');
  assert.equal(s[6].icon, 'eye');
  assert.equal(s[6].title, '已读取 App.ets');
  assert.equal(s[7].icon, 'eye');
  assert.equal(s[7].title, '正在读取 /Users/zhangyc/Index.ets');
  assert.equal(s[8].icon, 'thinking');
  assert.equal(s[8].title, 'The Antigravity check');
  assert.equal(s[9].icon, 'thinking');
  assert.equal(s[9].title, '思考过程');

  assert.equal(summarizeWork(lines.slice(0, 4)).summaryIcon, 't3');
  assert.equal(summarizeWork([lines[6], lines[7]]).summaryIcon, 'eye');
  assert.equal(summarizeWork([lines[8], lines[9]]).summaryIcon, 'thinking');

  for (const theme of ['base', 'dark']) {
    const t3Svg = await readFile(new URL(`../entry/src/main/resources/${theme}/media/ui_tool_t3.svg`, import.meta.url), 'utf8');
    assert.ok(t3Svg.includes('<svg') && t3Svg.includes('94.3941 56.96'), `${theme}/ui_tool_t3.svg`);
    const eyeSvg = await readFile(new URL(`../entry/src/main/resources/${theme}/media/ui_tool_eye.svg`, import.meta.url), 'utf8');
    assert.ok(eyeSvg.includes('<svg') && eyeSvg.includes('viewBox="0 0 24 24"'), `${theme}/ui_tool_eye.svg`);
  }
});

test('canForkAssistantItem mirrors upstream native fork, full handoff, and historical fallback rules', () => {
  const completed = { id: 'it-1', type: 'assistant_message', messageId: 'a1', runId: 'r1', status: 'completed' };
  assert.equal(canForkAssistantItem(completed, undefined), true);
  assert.equal(canForkAssistantItem({ ...completed, status: 'streaming' }, undefined), false);
  assert.equal(canForkAssistantItem({ ...completed, runId: '' }, undefined), false);
  assert.equal(canForkAssistantItem({ ...completed, type: 'user_message' }, undefined), false);

  assert.equal(canForkAssistantItem(completed, {
    threads: { canForkThread: true, canForkFromTurn: true },
    identity: { nativeThreadIds: 'strong' },
    context: { supportsFullThreadHandoff: false }
  }), true);
  assert.equal(canForkAssistantItem(completed, {
    threads: { canForkThread: false, canForkFromTurn: false },
    identity: { nativeThreadIds: 'weak' },
    context: { supportsFullThreadHandoff: true }
  }), true);
  assert.equal(canForkAssistantItem(completed, {
    threads: { canForkThread: true, canForkFromTurn: false },
    identity: { nativeThreadIds: 'strong' },
    context: { supportsFullThreadHandoff: false }
  }), false);
});

test('buildMessageFooterMap enables copy and fork on terminal completed assistant turns and respects inherited sourceThreadId and capabilities', () => {
  const messages = [
    { id: 'u1', role: 'user', text: 'hello', streaming: false, runId: 'r1', timestamp: '2026-11-22T05:50:00Z' },
    { id: 'a1-mid', role: 'assistant', text: 'checking...', streaming: false, runId: 'r1', timestamp: '2026-11-22T05:51:00Z' },
    { id: 'a1-end', role: 'assistant', text: 'inherited answer', streaming: false, runId: 'r1', timestamp: '2026-11-22T05:52:00Z' },
    { id: 'u2', role: 'user', text: '   ', streaming: false, runId: 'r2', timestamp: '2026-11-22T05:53:00Z', attachmentNames: ['pic.png'] },
    { id: 'a2', role: 'assistant', text: 'incapable answer', streaming: false, runId: 'r2', timestamp: '2026-11-22T05:54:00Z' },
    { id: 'a3', role: 'assistant', text: 'still running', streaming: false, runId: 'r3', timestamp: '2026-11-22T05:55:00Z' },
    { id: 'a4', role: 'assistant', text: 'streaming...', streaming: true, runId: 'r4', timestamp: '2026-11-22T05:56:00Z' }
  ];
  const items = [
    { id: 'i1', type: 'assistant_message', messageId: 'a1-mid', runId: 'r1', status: 'completed', sourceThreadId: 'parent-thread' },
    { id: 'i2', type: 'assistant_message', messageId: 'a1-end', runId: 'r1', status: 'completed', sourceThreadId: 'parent-thread' },
    { id: 'i3', type: 'assistant_message', messageId: 'a2', runId: 'r2', status: 'completed', providerThreadId: 'pt-incapable' },
    { id: 'i4', type: 'assistant_message', messageId: 'a3', runId: 'r3', status: 'completed' },
    { id: 'i5', type: 'assistant_message', messageId: 'a4', runId: 'r4', status: 'streaming' }
  ];
  const runs = [
    { id: 'r1', status: 'completed' },
    { id: 'r2', status: 'completed' },
    { id: 'r3', status: 'waiting' },
    { id: 'r4', status: 'running' }
  ];
  const providerThreads = [{ id: 'pt-incapable', providerSessionId: 'ps-incapable' }];
  const providerSessions = [{
    id: 'ps-incapable',
    capabilities: {
      threads: { canForkThread: false, canForkFromTurn: false },
      identity: { nativeThreadIds: 'none' },
      context: { supportsFullThreadHandoff: false }
    }
  }];

  const map = buildMessageFooterMap('child-thread', messages, items, runs, providerThreads, providerSessions);
  assert.deepEqual(map['u1'], { showFooter: true, canCopy: true, canFork: false, forkRunId: '', forkSourceThreadId: '' });
  assert.deepEqual(map['a1-mid'], { showFooter: false, canCopy: false, canFork: false, forkRunId: '', forkSourceThreadId: '' });
  assert.deepEqual(map['a1-end'], { showFooter: true, canCopy: true, canFork: true, forkRunId: 'r1', forkSourceThreadId: 'parent-thread' });
  assert.deepEqual(map['u2'], { showFooter: true, canCopy: false, canFork: false, forkRunId: '', forkSourceThreadId: '' });
  assert.deepEqual(map['a2'], { showFooter: true, canCopy: true, canFork: false, forkRunId: '', forkSourceThreadId: '' });
  assert.equal(map['a3'].showFooter, false);
  assert.equal(map['a4'].showFooter, false);
});

test('formatMessageTimestamp omits seconds on today messages and prefixes date on older days', () => {
  const now = new Date(2026, 10, 22, 14, 0, 0).getTime();
  const sameDay = new Date(2026, 10, 22, 13, 55, 37).toISOString();
  const earlierDay = new Date(2026, 10, 20, 9, 5, 12).toISOString();
  const earlierYear = new Date(2025, 4, 1, 8, 30, 0).toISOString();

  assert.equal(formatMessageTimestamp('', now), '');
  assert.equal(formatMessageTimestamp('invalid', now), '');
  const todayLabel = formatMessageTimestamp(sameDay, now);
  assert.ok(todayLabel.includes('55'));
  assert.equal(todayLabel.includes(':37'), false);
  const olderLabel = formatMessageTimestamp(earlierDay, now);
  assert.ok(olderLabel.includes('20'));
  assert.ok(olderLabel.includes('05'));
  const prevYearLabel = formatMessageTimestamp(earlierYear, now);
  assert.ok(prevYearLabel.includes('2025'));
});

test('deriveLiveThinkingRow immediately surfaces starting and thinking states and suppresses when live work or streaming starts', async () => {
  const base = (overrides = {}) => ({
    draftMode: false,
    threadSynced: true,
    runs: [],
    items: [],
    messages: [{ id: 'u1', role: 'user', text: '为什么标题会变成英文？', streaming: false, runId: 'r1' }],
    providerTurns: [],
    providerSessions: [],
    nodes: [],
    details: { id: 't1' },
    tailGroup: undefined,
    pendingActionCount: 0,
    hasPendingBackgroundWork: false,
    hasWorktreeSetupCard: false,
    isCompacting: false,
    isStopping: false,
    fallbackProviderDriver: '',
    configProviders: [],
    ...overrides
  });

  // 1. Brand-new thread right after send: status=starting, no providerSession yet, resolved from configProviders -> 正在启动 Antigravity…
  const startingNew = deriveLiveThinkingRow(base({
    runs: [{ id: 'r1', ordinal: 1, status: 'starting', providerInstanceId: 'antigravity-default', activeAttemptId: 'att-1', modelSelection: { instanceId: 'antigravity-default', model: 'gemini-4-neon' } }],
    items: [{ id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: '为什么标题会变成英文？' }],
    configProviders: [{ instanceId: 'antigravity-default', driver: 'antigravity', displayName: 'Antigravity' }]
  }));
  assert.deepEqual(startingNew, {
    visible: true,
    kind: 'starting',
    label: '正在启动 Antigravity…',
    runId: 'r1',
    providerDriver: 'antigravity',
    providerModel: 'gemini-4-neon'
  });

  // 2. Run switches to running before providerTurn starts -> still 正在启动 Claude… (from providerSessions)
  const runningBeforeTurn = deriveLiveThinkingRow(base({
    runs: [{ id: 'r1', ordinal: 1, status: 'running', providerInstanceId: 'claude-1', activeAttemptId: 'att-1' }],
    providerSessions: [{ id: 'ps-1', providerInstanceId: 'claude-1', driver: 'claudeAgent', status: 'starting' }]
  }));
  assert.deepEqual(runningBeforeTurn, {
    visible: true,
    kind: 'starting',
    label: '正在启动 Claude…',
    runId: 'r1',
    providerDriver: 'claudeAgent',
    providerModel: ''
  });

  // 3. Provider turn started (pending/running), waiting for first reasoning token (TTFT) -> 正在思考…
  const ttftWaiting = deriveLiveThinkingRow(base({
    runs: [{ id: 'r1', ordinal: 1, status: 'running', providerInstanceId: 'antigravity-default', activeAttemptId: 'att-1' }],
    providerTurns: [{ id: 'pt-1', runAttemptId: 'att-1', ordinal: 1, status: 'running' }]
  }));
  assert.deepEqual(ttftWaiting, {
    visible: true,
    kind: 'thinking',
    label: '正在思考…',
    runId: 'r1',
    providerDriver: 'antigravity-default',
    providerModel: ''
  });

  // 4. First reasoning item arrives (inProgress) -> tailGroup.summary.running is true -> placeholder hides seamlessly
  const liveReasoningItems = [
    { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'hi' },
    { id: 'rs1', type: 'reasoning', runId: 'r1', status: 'inProgress', text: 'Thinking...' }
  ];
  const liveRuns = [{ id: 'r1', ordinal: 1, status: 'running', activeAttemptId: 'att-1' }];
  const liveWork = groupWorkByMessage(liveReasoningItems, liveRuns, [], base().messages);
  assert.equal(deriveLiveThinkingRow(base({
    runs: liveRuns,
    items: liveReasoningItems,
    providerTurns: [{ id: 'pt-1', runAttemptId: 'att-1', ordinal: 1, status: 'running' }],
    tailGroup: liveWork.tail
  })).visible, false);

  // 5. After completed tools in a still-running turn (tailGroup.summary.running === false) -> shows 正在思考…
  const completedToolItems = [
    { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'check' },
    { id: 'dt1', type: 'dynamic_tool', runId: 'r1', status: 'completed', title: 'Read App.ets' }
  ];
  const completedToolWork = groupWorkByMessage(completedToolItems, liveRuns, [], base().messages);
  const betweenTools = deriveLiveThinkingRow(base({
    runs: liveRuns,
    items: completedToolItems,
    tailGroup: completedToolWork.tail
  }));
  assert.deepEqual(betweenTools, {
    visible: true,
    kind: 'thinking',
    label: '正在思考…',
    runId: 'r1',
    providerDriver: '',
    providerModel: ''
  });

  // 6. Streaming assistant message hides thinking placeholder
  assert.equal(deriveLiveThinkingRow(base({
    runs: liveRuns,
    messages: [
      { id: 'u1', role: 'user', text: 'hi', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: '答复中', streaming: true, runId: 'r1' }
    ]
  })).visible, false);

  // 7. Ended providerTurn, pending action, stopping, compacting, preparing with worktree card, waiting with bg work all suppress placeholder
  assert.equal(deriveLiveThinkingRow(base({
    runs: liveRuns,
    providerTurns: [{ id: 'pt-1', runAttemptId: 'att-1', ordinal: 1, status: 'completed' }]
  })).visible, false);
  assert.equal(deriveLiveThinkingRow(base({ runs: liveRuns, pendingActionCount: 1 })).visible, false);
  assert.equal(deriveLiveThinkingRow(base({ runs: liveRuns, isStopping: true })).visible, false);
  assert.equal(deriveLiveThinkingRow(base({ runs: liveRuns, isCompacting: true })).visible, false);
  assert.equal(deriveLiveThinkingRow(base({
    runs: [{ id: 'r1', ordinal: 1, status: 'preparing' }],
    hasWorktreeSetupCard: true
  })).visible, false);
  assert.deepEqual(deriveLiveThinkingRow(base({
    runs: [{ id: 'r1', ordinal: 1, status: 'preparing' }],
    hasWorktreeSetupCard: false
  })), {
    visible: true,
    kind: 'preparing',
    label: '正在准备工作区…',
    runId: 'r1',
    providerDriver: '',
    providerModel: ''
  });
  assert.equal(deriveLiveThinkingRow(base({
    runs: [{ id: 'r1', ordinal: 1, status: 'waiting' }],
    hasPendingBackgroundWork: true
  })).visible, false);

  // 8. Trailing active subagents show waiting-subagents label
  const waitingSubagents = deriveLiveThinkingRow(base({
    runs: liveRuns,
    items: [
      { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', text: 'delegate' },
      { id: 'sa1', type: 'subagent', runId: 'r1', status: 'running', title: 'Worker 1' },
      { id: 'sa2', type: 'subagent', runId: 'r1', status: 'pending', title: 'Worker 2' }
    ],
    providerTurns: [{ id: 'pt-1', runAttemptId: 'att-1', ordinal: 1, status: 'running' }]
  }));
  assert.deepEqual(waitingSubagents, {
    visible: true,
    kind: 'waiting-subagents',
    label: '等待 2 个子 Agent…',
    runId: 'r1',
    providerDriver: '',
    providerModel: ''
  });

  // 9. Provider-native runless subagent thread with active root_turn node shows 正在思考…
  const runlessSubagent = deriveLiveThinkingRow(base({
    details: { id: 't1', creationSource: 'provider', lineage: { relationshipToParent: 'subagent' } },
    nodes: [{ id: 'n1', kind: 'root_turn', runId: null, status: 'running' }]
  }));
  assert.deepEqual(runlessSubagent, {
    visible: true,
    kind: 'thinking',
    label: '正在思考…',
    runId: '',
    providerDriver: '',
    providerModel: ''
  });

  // 10. Completed / idle / draft / unsynced thread hides placeholder
  assert.deepEqual(deriveLiveThinkingRow(base({ runs: [{ id: 'r1', ordinal: 1, status: 'completed' }] })), emptyLiveThinkingRow());
  assert.equal(deriveLiveThinkingRow(base({ draftMode: true, runs: liveRuns })).visible, false);
  assert.equal(deriveLiveThinkingRow(base({ threadSynced: false, runs: liveRuns })).visible, false);

  // 11. Provider display name mapping + light/dark thinking icon SVGs exist
  assert.equal(providerDisplayName('antigravity'), 'Antigravity');
  assert.equal(providerDisplayName('claudeAgent'), 'Claude');
  assert.equal(providerDisplayName('claude-agent'), 'Claude');
  assert.equal(providerDisplayName('claude_agent'), 'Claude');
  assert.equal(providerDisplayName('codex'), 'Codex');
  assert.equal(providerDisplayName('acpRegistry'), 'ACP Registry');
  assert.equal(providerDisplayName('acp-registry'), 'ACP Registry');
  assert.equal(providerDisplayName('acp_registry'), 'ACP Registry');
  assert.equal(providerDisplayName('acp'), 'ACP Registry');
  assert.equal(providerDisplayName('muse'), 'Muse Code');
  assert.equal(providerDisplayName('muse-code'), 'Muse Code');
  assert.equal(providerDisplayName('museCode'), 'Muse Code');
  assert.equal(providerDisplayName('fx'), 'fx');
  assert.equal(providerDisplayName('cursor'), 'Cursor');
  assert.equal(providerDisplayName('grok'), 'Grok');
  assert.equal(providerDisplayName('opencode'), 'OpenCode');
  assert.equal(providerDisplayName('kiro'), 'Kiro');
  assert.equal(providerDisplayName('pi'), 'Pi');
  for (const theme of ['base', 'dark']) {
    const svg = await readFile(new URL(`../entry/src/main/resources/${theme}/media/ui_thinking.svg`, import.meta.url), 'utf8');
    assert.ok(svg.includes('<svg') && svg.includes('viewBox="0 0 24 24"'), `${theme}/ui_thinking.svg`);
  }
});

test('#41928: startupPhase stays scoped per thread, supports resume phase, and stays visible after turn opens until first provider output', () => {
  assert.equal(providerStartingPhaseLabel('resume', 'Claude'), '正在恢复 Claude 会话…');
  assert.equal(providerStartingPhaseLabel('resume', ''), '正在恢复会话…');
  assert.equal(providerStartingPhaseLabel('mcp', 'Codex'), '正在启动 Codex MCP 服务…');
  assert.equal(providerStartingPhaseLabel('plugins', 'Claude'), '正在加载 Claude 插件…');
  assert.equal(providerStartingPhaseLabel('hooks', 'Claude'), '正在加载 Claude 钩子…');
  assert.equal(providerStartingPhaseLabel('skills', 'Claude'), '正在加载 Claude 规则与技能…');
  assert.equal(providerStartingPhaseLabel('connecting', 'Antigravity'), '正在连接 Antigravity…');
  assert.equal(providerStartingPhaseLabel('', 'Claude'), '正在启动 Claude…');
  assert.equal(providerStartingPhaseLabel('', ''), '正在启动…');

  // Strict thread match: never leaks another thread's startupPhase
  assert.equal(
    resolveRunStartupPhase('claude-1', 't1', [
      { id: 'ps-1', providerInstanceId: 'claude-1', status: 'starting', startupPhase: 'mcp', startupPhaseThreadId: 't1' }
    ]),
    'mcp'
  );
  assert.equal(
    resolveRunStartupPhase('claude-1', 't1', [
      { id: 'ps-1', providerInstanceId: 'claude-1', status: 'starting', startupPhase: 'mcp', startupPhaseThreadId: 't2' }
    ]),
    ''
  );

  // Old-server fallback (startupPhaseThreadId omitted): unambiguous succeeds, ambiguous suppresses
  assert.equal(
    resolveRunStartupPhase('claude-1', 't1', [
      { id: 'ps-1', providerInstanceId: 'claude-1', status: 'starting', startupPhase: 'plugins' }
    ], [{ id: 'pt-1', providerSessionId: 'ps-1', appThreadId: 't1' }]),
    'plugins'
  );
  // Multiple non-stopped sessions -> ambiguous
  assert.equal(
    resolveRunStartupPhase('claude-1', 't1', [
      { id: 'ps-1', providerInstanceId: 'claude-1', status: 'running', startupPhase: 'plugins' },
      { id: 'ps-2', providerInstanceId: 'claude-1', status: 'starting', startupPhase: 'mcp' }
    ]),
    ''
  );
  // Multiple distinct appThreadIds on providerThreads -> ambiguous
  assert.equal(
    resolveRunStartupPhase('claude-1', 't1', [
      { id: 'ps-1', providerInstanceId: 'claude-1', status: 'starting', startupPhase: 'mcp' }
    ], [
      { id: 'pt-1', providerSessionId: 'ps-1', appThreadId: 't1' },
      { id: 'pt-2', providerSessionId: 'ps-1', appThreadId: 't2' }
    ]),
    ''
  );
  // Single mismatched appThreadId -> ambiguous
  assert.equal(
    resolveRunStartupPhase('claude-1', 't1', [
      { id: 'ps-1', providerInstanceId: 'claude-1', status: 'starting', startupPhase: 'mcp' }
    ], [{ id: 'pt-1', providerSessionId: 'ps-1', appThreadId: 't2' }]),
    ''
  );

  // runHasProviderOutput checks runId, non-empty providerTurnId, and excludes user_message
  assert.equal(runHasProviderOutput([{ id: 'u1', runId: 'r1', providerTurnId: 'pt-1', type: 'user_message' }], 'r1'), false);
  assert.equal(runHasProviderOutput([{ id: 'i1', runId: 'r1', type: 'reasoning' }], 'r1'), false);
  assert.equal(runHasProviderOutput([{ id: 'i1', runId: 'r2', providerTurnId: 'pt-1', type: 'reasoning' }], 'r1'), false);
  assert.equal(runHasProviderOutput([{ id: 'i1', runId: 'r1', providerTurnId: 'pt-1', type: 'reasoning' }], 'r1'), true);

  // Turn already running, startupPhase='resume' for current thread, no provider output yet -> stays kind='starting'
  const resuming = deriveLiveThinkingRow({
    draftMode: false,
    threadSynced: true,
    threadId: 't1',
    runs: [{ id: 'r1', ordinal: 1, status: 'running', providerInstanceId: 'claude-1', activeAttemptId: 'att-1', modelSelection: { instanceId: 'claude-1', model: 'claude-sonnet-4-6' } }],
    items: [{ id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', providerTurnId: 'pt-1', text: 'hi' }],
    messages: [{ id: 'u1', role: 'user', text: 'hi', streaming: false, runId: 'r1' }],
    providerTurns: [{ id: 'pt-1', runAttemptId: 'att-1', ordinal: 1, status: 'running' }],
    providerSessions: [{ id: 'ps-1', providerInstanceId: 'claude-1', driver: 'claudeAgent', status: 'starting', startupPhase: 'resume', startupPhaseThreadId: 't1' }],
    nodes: [],
    details: { id: 't1' },
    tailGroup: undefined,
    pendingActionCount: 0,
    hasPendingBackgroundWork: false,
    hasWorktreeSetupCard: false,
    isCompacting: false,
    isStopping: false
  });
  assert.deepEqual(resuming, {
    visible: true,
    kind: 'starting',
    label: '正在恢复 Claude 会话…',
    runId: 'r1',
    providerDriver: 'claudeAgent',
    providerModel: 'claude-sonnet-4-6'
  });

  // Once provider output item arrives, transitions to thinking even if startupPhase lingers
  const afterOutput = deriveLiveThinkingRow({
    draftMode: false,
    threadSynced: true,
    threadId: 't1',
    runs: [{ id: 'r1', ordinal: 1, status: 'running', providerInstanceId: 'claude-1', activeAttemptId: 'att-1' }],
    items: [
      { id: 'tu1', type: 'user_message', messageId: 'u1', runId: 'r1', providerTurnId: 'pt-1', text: 'hi' },
      { id: 'dt1', type: 'dynamic_tool', runId: 'r1', providerTurnId: 'pt-1', status: 'completed', title: 'Read a.ts' }
    ],
    messages: [{ id: 'u1', role: 'user', text: 'hi', streaming: false, runId: 'r1' }],
    providerTurns: [{ id: 'pt-1', runAttemptId: 'att-1', ordinal: 1, status: 'running' }],
    providerSessions: [{ id: 'ps-1', providerInstanceId: 'claude-1', driver: 'claudeAgent', status: 'running', startupPhase: 'resume', startupPhaseThreadId: 't1' }],
    nodes: [],
    details: { id: 't1' },
    tailGroup: undefined,
    pendingActionCount: 0,
    hasPendingBackgroundWork: false,
    hasWorktreeSetupCard: false,
    isCompacting: false,
    isStopping: false
  });
  assert.equal(afterOutput.kind, 'thinking');
  assert.equal(afterOutput.label, '正在思考…');
  assert.equal(afterOutput.providerDriver, 'claudeAgent');
});

test('U2: long user messages fold only at >= 2x folded height, avoid clipped-height feedback loop, and track expansion by message id', async () => {
  assert.equal(USER_MESSAGE_FOLDED_HEIGHT, 176);
  assert.equal(isTallEnoughToFold(0), false);
  assert.equal(isTallEnoughToFold(176), false);
  assert.equal(isTallEnoughToFold(351.9), false);
  assert.equal(isTallEnoughToFold(352), true);
  assert.equal(isTallEnoughToFold(600), true);
  assert.equal(isTallEnoughToFold(Number.NaN), false);

  let expanded = {};
  expanded = toggleExpandedUserMessage(expanded, 'u-1');
  assert.equal(expanded['u-1'], true);
  assert.equal(expanded['u-2'], undefined);
  expanded = toggleExpandedUserMessage(expanded, 'u-2');
  assert.deepEqual(expanded, { 'u-1': true, 'u-2': true });
  expanded = toggleExpandedUserMessage(expanded, 'u-1');
  assert.deepEqual(expanded, { 'u-1': false, 'u-2': true });

  const component = await readFile(new URL('../entry/src/main/ets/components/CollapsibleUserMessageBody.ets', import.meta.url), 'utf8');
  assert.match(component, /if \(!this\.isCollapsed\(\)\)/, 'must ignore clipped height while collapsed');
  assert.match(component, /USER_MESSAGE_FOLDED_HEIGHT/);
  assert.match(component, /linearGradient/);
  assert.match(component, /展开全文/);
  assert.match(component, /收起/);
  const indexSource = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.match(indexSource, /CollapsibleUserMessageBody/);
  assert.match(indexSource, /expandedUserMessages/);
});

test('extracts Codex generated images, viewedImagePath, tool-output images, and structured dynamic_tool output', () => {
  const savedPath = '/Users/zhangyc/.codex/generated_images/01a2694a/exec-6c702dd0.png';
  const wireImageGen = {
    id: 'item-img-1',
    type: 'dynamic_tool',
    runId: 'r1',
    status: 'completed',
    toolName: 'image_gen.imagegen',
    title: 'Generate image',
    input: { prompt: 'Two wuxia heroines in a seaside bell tower', transparent_background: false },
    outputOmitted: true
  };
  const detailImageGen = {
    ...wireImageGen,
    outputOmitted: false,
    output: { status: 'completed', savedPath }
  };
  const failedImageGen = {
    id: 'item-img-fail',
    type: 'dynamic_tool',
    runId: 'r1',
    status: 'failed',
    toolName: 'image_gen.imagegen',
    title: 'Generate image',
    output: { status: 'failed', savedPath: '/tmp/bad.png', failure: 'limit' }
  };
  const viewItem = {
    id: 'item-view-1',
    type: 'dynamic_tool',
    runId: 'r1',
    status: 'completed',
    toolName: 'view_image',
    input: { path: '/Users/zhangyc/youart-video/分析/母版.jpg' },
    viewedImagePath: '/Users/zhangyc/youart-video/分析/母版.jpg'
  };
  const mcpImageItem = {
    id: 'item-mcp-img',
    type: 'dynamic_tool',
    runId: 'r1',
    status: 'completed',
    toolName: 'experimental_image_generate',
    output: {
      content: [
        { type: 'text', text: 'Saved image' },
        { type: 'image', mimeType: 'image/png', data: 'A'.repeat(400) },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'B'.repeat(400) } },
        { type: 'image', mimeType: 'image/svg+xml', data: 'PHN2Zz48L3N2Zz4=' }
      ]
    }
  };

  assert.equal(isImageGenerationToolItem(wireImageGen), true);
  assert.equal(isImageGenerationToolItem(viewItem), false);
  assert.equal(isImageGenerationToolItem(mcpImageItem), true);
  assert.deepEqual(extractGeneratedImagePaths(detailImageGen), [savedPath]);
  assert.deepEqual(extractGeneratedImagePaths(failedImageGen), []);
  assert.equal(extractViewedImagePath(viewItem), '/Users/zhangyc/youart-video/分析/母版.jpg');
  assert.equal(extractToolOutputImageCount(mcpImageItem.output), 2);

  // Structured object output is formatted instead of dropped to empty string, and base64 blobs are omitted
  const expandedGen = formatTurnItemExpandedOutput(detailImageGen);
  assert.match(expandedGen, /Two wuxia heroines/);
  assert.match(expandedGen, /exec-6c702dd0\.png/);
  const expandedMcp = formatTurnItemExpandedOutput(mcpImageItem);
  assert.match(expandedMcp, /"mimeType": "image\/png"/);
  assert.doesNotMatch(expandedMcp, /A{100}/);

  // Friendly Chinese summaries for image generation & viewing
  const summaries = activityLines([wireImageGen, viewItem]).map(activitySummary);
  assert.equal(summaries[0].icon, 'image');
  assert.equal(summaries[0].title, '已生成图片');
  assert.equal(summaries[1].icon, 'eye');
  assert.equal(summaries[1].title, '已查看 母版.jpg');

  // Mid-turn work group (before assistant message without markdown image):
  // generated image needs detail fetch on wire snapshot, and viewed image is collected.
  const midTurn = groupWorkByMessage(
    [
      { id: 'u1-item', type: 'user_message', messageId: 'u1', runId: 'r1', text: '生图' },
      viewItem,
      wireImageGen,
      { id: 'a1-item', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: '三张定妆图都出来了。' }
    ],
    [{ id: 'r1', status: 'running', startedAt: '2026-12-12T08:07:29Z' }],
    [],
    [
      { id: 'u1', role: 'user', text: '生图', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: '三张定妆图都出来了。', streaming: false, runId: 'r1' }
    ]
  );
  const group = midTurn.before['a1'];
  assert.ok(group);
  assert.equal(group.viewedImages.length, 1);
  assert.equal(group.viewedImages[0].path, '/Users/zhangyc/youart-video/分析/母版.jpg');
  assert.equal(group.viewedImages[0].pending, false);
  assert.equal(group.generatedImages.length, 1);
  assert.equal(group.generatedImages[0].itemId, 'item-img-1');
  assert.equal(group.generatedImages[0].needsDetailFetch, true);
  assert.deepEqual(group.adjacentMessageImagePaths, []);
  assert.match(group.summary.label, /生成 1 张图片/);

  // Settled turn where following assistant message already embeds the generated image: deduped
  const settledDedup = groupWorkByMessage(
    [
      { id: 'u1-item', type: 'user_message', messageId: 'u1', runId: 'r1', text: '生图' },
      detailImageGen,
      { id: 'a1-item', type: 'assistant_message', messageId: 'a1', runId: 'r1', text: '好了\n\n![](<' + savedPath + '>)' }
    ],
    [{ id: 'r1', status: 'completed', startedAt: '2026-12-12T08:07:29Z', completedAt: '2026-12-12T08:08:00Z' }],
    [],
    [
      { id: 'u1', role: 'user', text: '生图', streaming: false, runId: 'r1' },
      { id: 'a1', role: 'assistant', text: '好了\n\n![](<' + savedPath + '>)', streaming: false, runId: 'r1' }
    ]
  );
  assert.equal(settledDedup.before['a1'].generatedImages.length, 0);
  assert.deepEqual(settledDedup.before['a1'].adjacentMessageImagePaths, [savedPath]);
});
