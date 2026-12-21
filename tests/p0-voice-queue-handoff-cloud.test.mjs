import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cloudUrl } from './load-cloud.mjs';
import {
  compile,
  composerUrl,
  coreUrl,
  data,
  linkedThreadUrl,
  markdownUrl,
  powerPolicyUrl,
  projectsUrl,
  relayHostRequestsUrl,
  sideThreadUrl,
  threadItemsUrl
} from './load-core.mjs';
import { resolveTranscriptCommit } from '../entry/src/main/ets/protocol/Voice.ts';

const P = await import(projectsUrl);
const TI = await import(threadItemsUrl);
const Composer = await import(composerUrl);
const cloud = await import(cloudUrl);
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const environmentUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/Environment.ts', import.meta.url), 'utf8'))
    .replace("'./Core'", JSON.stringify(coreUrl))
    .replace("'./Wire'", JSON.stringify(wireUrl))
));

// ---------------------------------------------------------------------------
// 1. P0-11: Voice #60867 — whole-draft selection appends instead of overwriting
// ---------------------------------------------------------------------------

function voiceDraft(text, selection, ownerKey = 'local-1\nT:t1') {
  return { ownerKey, text, selection };
}

test('P0-11 Voice #60867: whole-draft selection appends at end with CJK/Latin boundary spacing instead of overwriting', () => {
  // Upstream #60867 canonical case
  const existing = 'first dictation. second dictation.';
  const captured = voiceDraft(existing, { start: 0, end: existing.length });
  const res = resolveTranscriptCommit(captured, captured, 'third dictation', 'en-US');
  assert.deepEqual(res, {
    kind: 'commit',
    text: 'first dictation. second dictation. third dictation',
    selection: {
      start: 'first dictation. second dictation. third dictation'.length,
      end: 'first dictation. second dictation. third dictation'.length
    }
  });

  // Reversed select-all (start === text.length, end === 0) also appends rather than replacing
  const reversed = voiceDraft('Hello', { start: 5, end: 0 });
  assert.deepEqual(resolveTranscriptCommit(reversed, reversed, 'world', 'en-US'), {
    kind: 'commit',
    text: 'Hello world',
    selection: { start: 11, end: 11 }
  });

  // CJK / Latin boundary spacing rules preserved on select-all append
  const spacingCases = [
    ['Hello', 'world', 'auto', 'Hello world'],
    ['Hello', '世界', 'auto', 'Hello世界'],
    ['你好', '世界', 'zh-CN', '你好世界'],
    ['你好', 'API', 'zh-CN', '你好API'],
    ['Hello', 'API', 'zh-CN', 'Hello API'],
    ['Hello ', 'world', 'en-US', 'Hello world'],
    ['🔥测试', '继续', 'zh-CN', '🔥测试继续']
  ];
  for (const [text, spoken, locale, expected] of spacingCases) {
    const snap = voiceDraft(text, { start: 0, end: text.length });
    const out = resolveTranscriptCommit(snap, snap, spoken, locale);
    assert.equal(out.kind, 'commit', `${text} + ${spoken} (${locale})`);
    assert.equal(out.text, expected, `${text} + ${spoken} (${locale})`);
    assert.deepEqual(out.selection, { start: expected.length, end: expected.length });
  }

  // Whole-draft selection + concurrent user edit during recording preserves concurrent edit and appends at end
  const editedCaptured = voiceDraft('alpha', { start: 0, end: 5 });
  const editedCurrent = voiceDraft('alpha beta', { start: 10, end: 10 });
  const editedRes = resolveTranscriptCommit(editedCaptured, editedCurrent, 'gamma', 'en-US');
  assert.deepEqual(editedRes, {
    kind: 'commit',
    text: 'alpha beta gamma',
    selection: { start: 16, end: 16 }
  });
});

test('P0-11 Voice #60867: partial selection replacement and caret insertion remain unchanged', () => {
  // Partial selection (single word) still replaces only the selected range
  const partial = voiceDraft('Fix old_name please', { start: 4, end: 12 });
  assert.deepEqual(resolveTranscriptCommit(partial, partial, 'new_name', 'en-US'), {
    kind: 'commit',
    text: 'Fix new_name please',
    selection: { start: 12, end: 12 }
  });

  // Partial selection touching start (0..3) but not end still replaces
  const prefixSel = voiceDraft('foo bar', { start: 0, end: 3 });
  assert.deepEqual(resolveTranscriptCommit(prefixSel, prefixSel, 'baz', 'en-US'), {
    kind: 'commit',
    text: 'baz bar',
    selection: { start: 3, end: 3 }
  });

  // Caret insertion in the middle still inserts at caret
  const caret = voiceDraft('你好世界', { start: 2, end: 2 });
  assert.deepEqual(resolveTranscriptCommit(caret, caret, '美丽的', 'zh-CN'), {
    kind: 'commit',
    text: '你好美丽的世界',
    selection: { start: 5, end: 5 }
  });

  // Empty draft still commits cleanly
  const empty = voiceDraft('', { start: 0, end: 0 });
  assert.deepEqual(resolveTranscriptCommit(empty, empty, '你好', 'zh-CN'), {
    kind: 'commit',
    text: '你好',
    selection: { start: 2, end: 2 }
  });
});

// ---------------------------------------------------------------------------
// 2. P0-11: QueuePanel five-state edit protection (#59559, #60313)
// ---------------------------------------------------------------------------

async function loadQueuePanelHarness() {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/QueuePanel.ets', import.meta.url),
    'utf8'
  );
  const buildIndex = source.indexOf('\n  build() {');
  assert.ok(buildIndex > 0, 'QueuePanel.ets must define build()');

  // Compile real QueuePanel.ets helpers + struct logic (stripping ArkUI decorators & build body)
  const logicOnly = source
    .slice(0, buildIndex) + '\n}\n';
  const transformed = logicOnly
    .replace(/^import [^\n]*from '\.\.\/common\/Theme';\n/m, '')
    .replace(/^import [^\n]*from '\.\.\/protocol\/Core';\n/m, '')
    .replace(
      /from '\.\.\/protocol\/Composer';/,
      'from ' + JSON.stringify(composerUrl) + ';'
    )
    .replace(/^import [^\n]*from '\.\/ui\/[^\n]*';\n/gm, '')
    .replace(/@Component\s*\nexport struct QueuePanel \{/, 'export class QueuePanel {')
    .replace(/^\s*@(?:Prop|State)\s+/gm, '  ');

  const mod = await import(data(compile(transformed) + '\n//' + Math.random()));
  return { mod, source };
}

test('P0-11 QueuePanel: five-state saveEdit locks UI during submitting, cleans up only on confirmed success, and preserves mentions + model on rejected/unknown', async () => {
  const { mod, source } = await loadQueuePanelHarness();

  // Pure failure classification checks
  assert.equal(mod.isQueueEditUnknownMessage('网络断开，操作结果未确认'), true);
  assert.equal(mod.isQueueEditUnknownMessage('响应超时，状态未知'), true);
  assert.equal(mod.isQueueEditUnknownMessage('当前有未完成或待核对的操作，请稍后重试'), true);
  assert.equal(mod.isQueueEditUnknownMessage('队列消息已开始执行'), false);

  assert.deepEqual(mod.classifyQueueEditFailure(new Error('状态未知')), {
    state: 'unknown',
    message: '操作结果未确认，请先刷新队列核对，不会自动重试'
  });
  assert.deepEqual(mod.classifyQueueEditFailure(new Error('消息已被移除')), {
    state: 'rejected',
    message: '消息已被移除'
  });
  assert.deepEqual(mod.classifyQueueEditFailure(undefined), {
    state: 'rejected',
    message: '保存失败，请检查后重试'
  });

  const run1 = {
    id: 'run-1',
    messageId: 'm-1',
    text: 'Check @[file:src/app.ts] and $review carefully',
    position: 0,
    held: false,
    attachmentNames: ['spec.md'],
    modelSelection: { instanceId: 'codex', model: 'gpt-5', options: [{ id: 'reasoning', value: 'high' }] },
    followsThreadSelection: false
  };
  const run2 = {
    id: 'run-2',
    messageId: 'm-2',
    text: 'Second queued prompt',
    position: 1,
    held: false,
    attachmentNames: [],
    followsThreadSelection: true
  };

  // --- Scenario A: async saveEdit submitting -> lock -> succeeded -> cleanup ---
  const panel = new mod.QueuePanel();
  panel.runs = [run1, run2];
  const calls = [];
  let resolveAction;
  panel.onAction = (action, runId, beforeRunId, prompt, modelSelection) => {
    calls.push({ action, runId, beforeRunId, prompt, modelSelection });
    return new Promise((resolve) => {
      resolveAction = resolve;
    });
  };

  panel.beginEdit(run1);
  assert.equal(panel.editingId, 'run-1');
  assert.equal(panel.editedText, run1.text);
  assert.equal(panel.editSubmitState, 'idle');
  assert.equal(panel.editError, '');

  const updatedTextWithMentions = '  Update @[file:src/app.ts] with $review now  ';
  panel.editedText = updatedTextWithMentions;
  panel.editingModelSelection = { instanceId: 'claude', model: 'claude-sonnet-4-5', options: [{ id: 'thinking', value: true }] };

  const saving = panel.saveEdit(run1);
  // Immediately in submitting state; cancelEdit MUST NOT have been called yet!
  assert.equal(panel.editSubmitState, 'submitting');
  assert.equal(panel.isEditSubmitting(), true);
  assert.equal(panel.isPanelLocked(), true);
  assert.equal(panel.editingId, 'run-1');
  assert.equal(panel.editedText, updatedTextWithMentions);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, 'edit');
  assert.equal(calls[0].runId, 'run-1');
  assert.equal(calls[0].prompt, updatedTextWithMentions.trim());
  assert.deepEqual(calls[0].modelSelection, {
    instanceId: 'claude',
    model: 'claude-sonnet-4-5',
    options: [{ id: 'thinking', value: true }]
  });

  // While submitting: cancel, switch target, option mutations, and duplicate save are all blocked (#59559)
  panel.cancelEdit();
  assert.equal(panel.editingId, 'run-1', 'cancelEdit must be locked while submitting');
  panel.beginEdit(run2);
  assert.equal(panel.editingId, 'run-1', 'switching edit target must be locked while submitting');
  panel.setEditingOption('thinking', false);
  assert.equal(panel.editingModelSelection.options[0].value, true, 'option edit locked while submitting');
  await panel.saveEdit(run1);
  assert.equal(calls.length, 1, 'duplicate saveEdit must be blocked while submitting');

  // Resolve -> confirmed success clears edit state
  resolveAction();
  await saving;
  assert.equal(panel.editingId, '');
  assert.equal(panel.editedText, '');
  assert.equal(panel.editingModelSelection, undefined);
  assert.equal(panel.editSubmitState, 'idle');
  assert.equal(panel.editError, '');

  // --- Scenario B: rejected -> preserves editedText (with mentions) & editingModelSelection ---
  const rejectedPanel = new mod.QueuePanel();
  rejectedPanel.runs = [run1, run2];
  rejectedPanel.beginEdit(run1);
  const mentionDraft = 'Keep @[file:entry/Index.ets] and @[skill:review] intact';
  const pickedModel = { instanceId: 'claude', model: 'claude-opus-4-6', options: [{ id: 'effort', value: 'max' }] };
  rejectedPanel.editedText = mentionDraft;
  rejectedPanel.editingModelSelection = pickedModel;
  rejectedPanel.onAction = async () => {
    throw new Error('排队任务已开始执行，无法修改');
  };

  await rejectedPanel.saveEdit(run1);
  assert.equal(rejectedPanel.editSubmitState, 'rejected');
  assert.equal(rejectedPanel.editError, '排队任务已开始执行，无法修改');
  assert.equal(rejectedPanel.editingId, 'run-1');
  assert.equal(rejectedPanel.editedText, mentionDraft, 'rejected edit must keep full text including mentions');
  assert.deepEqual(rejectedPanel.editingModelSelection, pickedModel, 'rejected edit must keep selected model');
  assert.equal(rejectedPanel.isEditSubmitting(), false);

  // --- Scenario C: unknown -> preserves editedText + model, displays exact notice, never auto-retries ---
  const unknownPanel = new mod.QueuePanel();
  unknownPanel.runs = [run1];
  unknownPanel.beginEdit(run1);
  unknownPanel.editedText = mentionDraft;
  unknownPanel.editingModelSelection = pickedModel;
  let unknownAttempts = 0;
  unknownPanel.onAction = async () => {
    unknownAttempts += 1;
    throw new Error('连接中断，命令提交结果未确认，请核对');
  };

  await unknownPanel.saveEdit(run1);
  assert.equal(unknownAttempts, 1, 'unknown outcome must never auto-retry');
  assert.equal(unknownPanel.editSubmitState, 'unknown');
  assert.equal(unknownPanel.editError, '操作结果未确认，请先刷新队列核对，不会自动重试');
  assert.equal(unknownPanel.editingId, 'run-1');
  assert.equal(unknownPanel.editedText, mentionDraft, 'unknown outcome must keep full text including mentions');
  assert.deepEqual(unknownPanel.editingModelSelection, pickedModel, 'unknown outcome must keep selected model');

  // --- Scenario D: synchronous void onAction remains compatible ---
  const syncPanel = new mod.QueuePanel();
  syncPanel.runs = [run1];
  syncPanel.beginEdit(run1);
  syncPanel.editedText = 'sync edit ok';
  let syncCalled = false;
  syncPanel.onAction = () => {
    syncCalled = true;
  };
  await syncPanel.saveEdit(run1);
  assert.equal(syncCalled, true);
  assert.equal(syncPanel.editingId, '');
  assert.equal(syncPanel.editedText, '');

  // --- Source contract checks for UI lock wiring in build() ---
  assert.match(source, /onBack:\s*\(\)\s*=>\s*\{\s*if\s*\(!this\.isPanelLocked\(\)\)\s*this\.onClose\(\);\s*\}/);
  assert.match(source, /label:\s*this\.isEditSubmitting\(\)\s*\?\s*'保存中…'\s*:\s*'保存'/);
  assert.match(source, /StatusBadge\(\{\s*text:\s*'结果未知',\s*tone:\s*'warning'\s*\}\)/);
  assert.match(source, /操作结果未确认，请先刷新队列核对，不会自动重试/);
});

test('R2-M2 QueuePanel: classifyQueueEditFailure prioritizes structured error.outcome over text keywords', async () => {
  const { mod } = await loadQueuePanelHarness();

  class FakeQueueEditOutcomeError extends Error {
    constructor(outcome, message) {
      super(message);
      this.outcome = outcome;
    }
  }

  // 1. outcome: 'not_sent' MUST classify as rejected (safe to retry), never unknown — even if message contains '状态'/'未知'
  assert.deepEqual(
    mod.classifyQueueEditFailure(new FakeQueueEditOutcomeError('not_sent', '队列任务状态未知，请同步后再操作')),
    { state: 'rejected', message: '队列任务状态未知，请同步后再操作' }
  );
  assert.deepEqual(
    mod.classifyQueueEditFailure({ outcome: 'not_sent', message: '' }),
    { state: 'rejected', message: '未发送请求，请检查后重试' }
  );

  // 2. outcome: 'rejected' MUST classify as rejected even when message contains '状态未知'/'未确认'/'核对'
  assert.deepEqual(
    mod.classifyQueueEditFailure(new FakeQueueEditOutcomeError('rejected', '服务端拒绝：任务状态未知，结果未确认，请核对')),
    { state: 'rejected', message: '服务端拒绝：任务状态未知，结果未确认，请核对' }
  );
  assert.deepEqual(
    mod.classifyQueueEditFailure({ outcome: 'rejected', message: '   ' }),
    { state: 'rejected', message: '保存失败，请检查后重试' }
  );

  // 3. outcome: 'unknown' MUST classify as unknown even when message has no Chinese keywords
  assert.deepEqual(
    mod.classifyQueueEditFailure(new FakeQueueEditOutcomeError('unknown', 'transport closed')),
    { state: 'unknown', message: mod.QUEUE_EDIT_UNKNOWN_NOTICE }
  );
  assert.deepEqual(
    mod.classifyQueueEditFailure({ outcome: 'unknown', message: 'socket reset' }),
    { state: 'unknown', message: mod.QUEUE_EDIT_UNKNOWN_NOTICE }
  );

  // 4. Missing/invalid outcome falls back to text keyword heuristics
  assert.deepEqual(
    mod.classifyQueueEditFailure(new Error('响应超时，状态未知')),
    { state: 'unknown', message: mod.QUEUE_EDIT_UNKNOWN_NOTICE }
  );
  assert.deepEqual(
    mod.classifyQueueEditFailure(new Error('队列消息已开始执行')),
    { state: 'rejected', message: '队列消息已开始执行' }
  );
  assert.deepEqual(
    mod.classifyQueueEditFailure({ outcome: 'other_unrecognized', message: '网络断开，结果未确认' }),
    { state: 'unknown', message: mod.QUEUE_EDIT_UNKNOWN_NOTICE }
  );

  // 5. End-to-end saveEdit with structured outcome: 'rejected' carrying '状态未知' stays rejected (not unknown) and preserves draft
  const run = {
    id: 'run-r2m2',
    messageId: 'm-r2m2',
    text: 'Check @[file:src/main.ts]',
    position: 0,
    held: false,
    attachmentNames: [],
    modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    followsThreadSelection: false
  };
  const panel = new mod.QueuePanel();
  panel.runs = [run];
  panel.beginEdit(run);
  panel.editedText = 'Updated @[file:src/main.ts]';
  panel.onAction = async () => {
    throw new FakeQueueEditOutcomeError('rejected', '服务端拒绝：任务状态未知');
  };
  await panel.saveEdit(run);
  assert.equal(panel.editSubmitState, 'rejected');
  assert.equal(panel.editError, '服务端拒绝：任务状态未知');
  assert.equal(panel.editedText, 'Updated @[file:src/main.ts]');

  // End-to-end saveEdit with structured outcome: 'not_sent' stays rejected and preserves draft
  panel.onAction = async () => {
    throw new FakeQueueEditOutcomeError('not_sent', '队列任务状态已变化，请同步后再操作');
  };
  await panel.saveEdit(run);
  assert.equal(panel.editSubmitState, 'rejected');
  assert.equal(panel.editError, '队列任务状态已变化，请同步后再操作');
  assert.equal(panel.editedText, 'Updated @[file:src/main.ts]');

  // End-to-end saveEdit with structured outcome: 'unknown' transitions to unknown with exact notice
  panel.onAction = async () => {
    throw new FakeQueueEditOutcomeError('unknown', 'eof');
  };
  await panel.saveEdit(run);
  assert.equal(panel.editSubmitState, 'unknown');
  assert.equal(panel.editError, mod.QUEUE_EDIT_UNKNOWN_NOTICE);
  assert.equal(panel.editedText, 'Updated @[file:src/main.ts]');
});

// ---------------------------------------------------------------------------
// 3. P0-08: Projects.ts — handoff, linkOrigin.adopted, handoffBlocked, provider-native read-only subagent
// ---------------------------------------------------------------------------

test('P0-08 Projects.ts: parses ThreadHandoff, ThreadLinkOrigin (adopted), handoffBlocked, and provider-native read-only subagent rules', () => {
  // Upstream wire handoff shapes (pending / departing / departed / failed)
  assert.deepEqual(
    P.parseThreadHandoff({
      state: 'pending',
      handoffId: 'h-1',
      environmentId: 'env-mac',
      label: 'Mac Studio',
      acceptedAt: '2026-12-20T10:00:00.000Z'
    }),
    {
      handoffId: 'h-1',
      status: 'pending',
      targetEnvironmentId: 'env-mac',
      targetEnvironmentLabel: 'Mac Studio',
      targetThreadId: '',
      failure: '',
      startedAt: '2026-12-20T10:00:00.000Z',
      updatedAt: ''
    }
  );

  assert.deepEqual(
    P.parseThreadHandoff({
      state: 'departing',
      handoffId: 'h-2',
      environmentId: 'env-mac',
      label: 'Mac Studio'
    }),
    {
      handoffId: 'h-2',
      status: 'departing',
      targetEnvironmentId: 'env-mac',
      targetEnvironmentLabel: 'Mac Studio',
      targetThreadId: '',
      failure: '',
      startedAt: '',
      updatedAt: ''
    }
  );

  assert.deepEqual(
    P.parseThreadHandoff({
      state: 'departed',
      handoffId: 'h-3',
      environmentId: 'env-mac',
      label: 'Mac Studio',
      threadId: 'thread:import:99'
    }),
    {
      handoffId: 'h-3',
      status: 'departed',
      targetEnvironmentId: 'env-mac',
      targetEnvironmentLabel: 'Mac Studio',
      targetThreadId: 'thread:import:99',
      failure: '',
      startedAt: '',
      updatedAt: ''
    }
  );

  assert.deepEqual(
    P.parseThreadHandoff({
      state: 'failed',
      handoffId: 'h-4',
      environmentId: 'env-mac',
      label: 'Mac Studio',
      lastError: 'Peer connection refused'
    }),
    {
      handoffId: 'h-4',
      status: 'failed',
      targetEnvironmentId: 'env-mac',
      targetEnvironmentLabel: 'Mac Studio',
      targetThreadId: '',
      failure: 'Peer connection refused',
      startedAt: '',
      updatedAt: ''
    }
  );

  // Normalized view shape also round-trips cleanly
  assert.deepEqual(
    P.parseThreadHandoff({
      status: 'departed',
      targetEnvironmentId: 'env-2',
      targetEnvironmentLabel: 'Linux Box',
      targetThreadId: 't-remote',
      failure: '',
      startedAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:01:00.000Z'
    }),
    {
      handoffId: '',
      status: 'departed',
      targetEnvironmentId: 'env-2',
      targetEnvironmentLabel: 'Linux Box',
      targetThreadId: 't-remote',
      failure: '',
      startedAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:01:00.000Z'
    }
  );

  // Unknown future handoff state and malformed values degrade safely to undefined
  assert.equal(P.parseThreadHandoff({ state: 'retrying_future', environmentId: 'env-mac' }), undefined);
  assert.equal(P.parseThreadHandoff({ state: 123 }), undefined);
  assert.equal(P.parseThreadHandoff(null), undefined);
  assert.equal(P.parseThreadHandoff('departed'), undefined);
  assert.equal(P.parseThreadHandoff([]), undefined);

  // parseThreadLinkOrigin (upstream wire sessionId + adopted: true, and normalized linkId/environmentId)
  assert.deepEqual(
    P.parseThreadLinkOrigin({ sessionId: 'sess-peer-1', label: 'Work MacBook', access: 'approval-required', adopted: true }),
    { environmentId: '', label: 'Work MacBook', linkId: 'sess-peer-1', adopted: true }
  );
  assert.deepEqual(
    P.parseThreadLinkOrigin({ environmentId: 'env-src', label: 'Desk', linkId: 'lnk-1', adopted: false }),
    { environmentId: 'env-src', label: 'Desk', linkId: 'lnk-1', adopted: false }
  );
  // Strict boolean check for adopted
  assert.equal(P.parseThreadLinkOrigin({ sessionId: 'sess-1', label: 'A', adopted: 'true' }).adopted, false);
  assert.equal(P.parseThreadLinkOrigin({}), undefined);
  assert.equal(P.parseThreadLinkOrigin(null), undefined);

  // threadView & scopedThreadView full parsing
  const baseRaw = {
    id: 't-1',
    projectId: 'p-1',
    title: 'Move Me',
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:05:00.000Z'
  };

  const departingThread = P.threadView({
    ...baseRaw,
    handoff: { state: 'departing', handoffId: 'h-1', environmentId: 'env-2', label: 'Server' },
    linkOrigin: { sessionId: 'lnk-9', label: 'Origin Mac', adopted: true },
    handoffBlocked: true
  });
  assert.equal(departingThread.handoff?.status, 'departing');
  assert.equal(departingThread.linkOrigin?.adopted, true);
  assert.equal(departingThread.linkOrigin?.linkId, 'lnk-9');
  assert.equal(departingThread.handoffBlocked, true);
  assert.equal(departingThread.isProviderNativeSubagent, false);
  assert.equal(P.threadHandoffClosesComposer(departingThread), true);
  assert.equal(
    P.threadComposerReadOnlyReason(departingThread),
    '此会话正在迁移至目标机器，暂不可发送新消息（未发送草稿已保留）'
  );

  // scopedThreadView preserves all 4 fields
  const scopedDeparting = P.scopedThreadView(departingThread, 'loc-1', 'env-1', 'Local', 'Proj');
  assert.deepEqual(scopedDeparting.handoff, departingThread.handoff);
  assert.deepEqual(scopedDeparting.linkOrigin, departingThread.linkOrigin);
  assert.equal(scopedDeparting.handoffBlocked, true);
  assert.equal(scopedDeparting.isProviderNativeSubagent, false);

  const departedThread = P.threadView({
    ...baseRaw,
    id: 't-2',
    handoff: { state: 'departed', handoffId: 'h-2', environmentId: 'env-2', label: 'Server', threadId: 'thread:import:2' }
  });
  assert.equal(P.threadHandoffClosesComposer(departedThread), true);
  assert.equal(
    P.threadComposerReadOnlyReason(departedThread),
    '此会话已迁移至目标机器，请前往目标会话继续'
  );

  // pending & failed handoffs do NOT close composer
  const pendingThread = P.threadView({
    ...baseRaw,
    id: 't-3',
    handoff: { state: 'pending', handoffId: 'h-3', environmentId: 'env-2', label: 'Server' }
  });
  assert.equal(P.threadHandoffClosesComposer(pendingThread), false);
  assert.equal(P.threadComposerReadOnlyReason(pendingThread), '');

  const failedThread = P.threadView({
    ...baseRaw,
    id: 't-4',
    handoff: { state: 'failed', handoffId: 'h-4', environmentId: 'env-2', label: 'Server', lastError: 'timeout' }
  });
  assert.equal(P.threadHandoffClosesComposer(failedThread), false);
  assert.equal(P.threadComposerReadOnlyReason(failedThread), '');

  // Provider-native read-only subagent vs T3 delegated subagent
  const nativeSubagent = P.threadView({
    ...baseRaw,
    id: 't-native-sub',
    creationSource: 'provider',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 't-1' }
  });
  assert.equal(nativeSubagent.isProviderNativeSubagent, true);
  assert.equal(P.isProviderNativeReadOnlySubagent(nativeSubagent), true);
  assert.equal(
    P.threadComposerReadOnlyReason(nativeSubagent),
    '此子智能体由 Provider 原生管理，仅支持只读查看'
  );

  const delegatedSubagent = P.threadView({
    ...baseRaw,
    id: 't-delegated-sub',
    creationSource: 'user',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 't-1' }
  });
  assert.equal(delegatedSubagent.isProviderNativeSubagent, false);
  assert.equal(P.isProviderNativeReadOnlySubagent(delegatedSubagent), false);
  assert.equal(P.threadComposerReadOnlyReason(delegatedSubagent), '');

  // Unknown handoff state on raw thread does not crash threadView
  const unknownHandoffThread = P.threadView({
    ...baseRaw,
    id: 't-future',
    handoff: { state: 'teleporting', environmentId: 'env-9' },
    handoffBlocked: 'yes'
  });
  assert.equal(unknownHandoffThread.handoff, undefined);
  assert.equal(unknownHandoffThread.handoffBlocked, false);
  assert.equal(P.threadComposerReadOnlyReason(unknownHandoffThread), '');
  assert.equal(P.threadComposerReadOnlyReason(undefined), '');
  assert.equal(P.threadHandoffClosesComposer(undefined), false);
  assert.equal(P.isProviderNativeReadOnlySubagent(undefined), false);
  assert.equal(P.isProviderNativeReadOnlySubagent({ isProviderNativeSubagent: true }), true);
});

// ---------------------------------------------------------------------------
// 4. P0-08: ThreadItems.ts — handoff_request (including accepted + failure)
// ---------------------------------------------------------------------------

test('P0-08 ThreadItems.ts: parses handoff_request items and marks accepted + failure as failed rather than succeeded', () => {
  const pendingItem = {
    id: 'hr-pending',
    type: 'handoff_request',
    runId: 'run-1',
    status: 'pending',
    handoffStatus: 'pending',
    environmentId: 'env-2',
    label: 'Mac Studio',
    projectId: 'proj-2',
    continuationPrompt: 'Continue running tests on Mac Studio'
  };
  const acceptedOkItem = {
    id: 'hr-accepted-ok',
    type: 'handoff_request',
    runId: 'run-1',
    status: 'completed',
    handoffStatus: 'accepted',
    acceptedEnvironmentId: 'env-2',
    acceptedLabel: 'Mac Studio',
    acceptedHandoffId: 'ho-1'
  };
  const acceptedFailedItem = {
    id: 'hr-accepted-fail',
    type: 'handoff_request',
    runId: 'run-1',
    status: 'completed',
    handoffStatus: 'accepted',
    acceptedEnvironmentId: 'env-2',
    acceptedLabel: 'Mac Studio',
    acceptedHandoffId: 'ho-2',
    failure: '目标机器已离线，无法导入会话包'
  };
  const declinedItem = {
    id: 'hr-declined',
    type: 'handoff_request',
    runId: 'run-1',
    handoffStatus: 'declined',
    label: 'Mac Studio'
  };
  const cancelledItem = {
    id: 'hr-cancelled',
    type: 'handoff_request',
    runId: 'run-1',
    handoffStatus: 'cancelled'
  };

  // parseHandoffRequestItem & extractHandoffRequests
  assert.equal(TI.parseHandoffRequestItem({ id: 'x', type: 'handoff' }), undefined);
  assert.equal(TI.parseHandoffRequestItem({ type: 'handoff_request' }), undefined);
  assert.equal(TI.parseHandoffRequestItem(null), undefined);

  const parsedPending = TI.parseHandoffRequestItem(pendingItem);
  assert.equal(parsedPending.status, 'pending');
  assert.equal(parsedPending.handoffStatus, 'pending');
  assert.equal(parsedPending.failed, false);
  assert.equal(parsedPending.targetEnvironmentId, 'env-2');
  assert.equal(parsedPending.targetLabel, 'Mac Studio');
  assert.match(parsedPending.summaryText, /请求迁移至 Mac Studio/);

  const parsedAcceptedOk = TI.parseHandoffRequestItem(acceptedOkItem);
  assert.equal(parsedAcceptedOk.status, 'accepted');
  assert.equal(parsedAcceptedOk.failed, false);
  assert.equal(parsedAcceptedOk.failure, '');
  assert.match(parsedAcceptedOk.summaryText, /已同意迁移至 Mac Studio/);

  // CRITICAL: accepted + failure MUST report failed=true, status='failed', and display failure reason!
  const parsedAcceptedFail = TI.parseHandoffRequestItem(acceptedFailedItem);
  assert.equal(parsedAcceptedFail.handoffStatus, 'accepted');
  assert.equal(parsedAcceptedFail.status, 'failed');
  assert.equal(parsedAcceptedFail.failed, true);
  assert.equal(parsedAcceptedFail.failure, '目标机器已离线，无法导入会话包');
  assert.match(parsedAcceptedFail.summaryText, /失败/);
  assert.match(parsedAcceptedFail.summaryText, /目标机器已离线，无法导入会话包/);
  assert.doesNotMatch(parsedAcceptedFail.summaryText, /已同意/);

  const extracted = TI.extractHandoffRequests([
    { id: 'u1', type: 'user_message', text: 'hi' },
    pendingItem,
    acceptedOkItem,
    acceptedFailedItem,
    declinedItem,
    cancelledItem
  ]);
  assert.deepEqual(
    extracted.map((r) => ({ id: r.id, status: r.status, failed: r.failed })),
    [
      { id: 'hr-pending', status: 'pending', failed: false },
      { id: 'hr-accepted-ok', status: 'accepted', failed: false },
      { id: 'hr-accepted-fail', status: 'failed', failed: true },
      { id: 'hr-declined', status: 'declined', failed: false },
      { id: 'hr-cancelled', status: 'cancelled', failed: false }
    ]
  );

  // activityLines + activitySummary + summarizeWork must keep handoff_request and flag accepted+failure as danger
  const lines = TI.activityLines([pendingItem, acceptedOkItem, acceptedFailedItem, declinedItem, cancelledItem]);
  assert.equal(lines.length, 5);
  assert.equal(lines[0].kind, 'handoff_request');
  assert.equal(lines[2].status, 'failed');
  assert.match(lines[2].text, /目标机器已离线，无法导入会话包/);

  const sumPending = TI.activitySummary(lines[0]);
  assert.equal(sumPending.badge, '待确认');
  assert.equal(sumPending.badgeTone, 'neutral');

  const sumAccepted = TI.activitySummary(lines[1]);
  assert.equal(sumAccepted.badge, '已同意');
  assert.equal(sumAccepted.badgeTone, 'success');

  const sumFailed = TI.activitySummary(lines[2]);
  assert.equal(sumFailed.badge, '失败');
  assert.equal(sumFailed.badgeTone, 'danger');
  assert.match(sumFailed.title, /目标机器已离线，无法导入会话包/);

  const workSummary = TI.summarizeWork([lines[2]]);
  assert.equal(workSummary.failures, 1);
  assert.equal(workSummary.failureLabel, '1 失败');
  assert.equal(workSummary.running, false);

  // Expanded output includes target + failure reason
  const expanded = TI.formatTurnItemExpandedOutput(acceptedFailedItem);
  assert.match(expanded, /Mac Studio/);
  assert.match(expanded, /目标机器已离线，无法导入会话包/);

  // groupWorkByMessage keeps handoff_request, preserves pending across settled run, and updates revision on failure
  const runs = [{ id: 'run-1', status: 'completed', completedAt: '2026-12-20T10:00:05.000Z' }];
  const messages = [
    { id: 'm-u1', role: 'user', text: 'move this thread', streaming: false },
    { id: 'm-a1', role: 'assistant', runId: 'run-1', text: 'Sure, please confirm.', streaming: false }
  ];
  const baseStream = [
    { id: 'item-u1', type: 'user_message', messageId: 'm-u1', runId: 'run-1', text: 'move this thread' },
    pendingItem,
    { id: 'item-a1', type: 'assistant_message', messageId: 'm-a1', runId: 'run-1', text: 'Sure, please confirm.' }
  ];
  const groupedPending = TI.groupWorkByMessage(baseStream, runs, [], messages);
  assert.equal(groupedPending.hasVisible, true);
  const groupBefore = groupedPending.before['m-a1'];
  assert.ok(groupBefore, 'handoff_request must not be dropped from work group');
  assert.equal(groupBefore.items.length, 1);
  assert.equal(groupBefore.items[0].status, 'pending', 'settled run must not rewrite pending handoff_request to completed');
  assert.equal(groupBefore.summary.running, false);

  const groupedAcceptedOk = TI.groupWorkByMessage([baseStream[0], acceptedOkItem, baseStream[2]], runs, [], messages);
  const groupedAcceptedFail = TI.groupWorkByMessage([baseStream[0], acceptedFailedItem, baseStream[2]], runs, [], messages);
  assert.notEqual(groupedPending.revision, groupedAcceptedOk.revision);
  assert.notEqual(groupedAcceptedOk.revision, groupedAcceptedFail.revision);
  assert.equal(groupedAcceptedFail.before['m-a1'].summary.failures, 1);
});

// ---------------------------------------------------------------------------
// 5. Cloud Relay / CloudManager / CloudStores concurrency race regression tests
// ---------------------------------------------------------------------------

async function createRealCloudStack(options = {}) {
  const records = new Map();
  const storage = new Map();
  const files = new Map();
  let asyncYield = Boolean(options.asyncYield);
  const yieldTick = async () => {
    if (asyncYield) await new Promise((resolve) => setImmediate(resolve));
  };
  const decodeKey = (v) => new TextDecoder().decode(v);
  const asset = {
    Tag: { ALIAS: 'alias', SECRET: 'secret', RETURN_TYPE: 'return', ACCESSIBILITY: 'accessibility', CONFLICT_RESOLUTION: 'conflict' },
    ReturnType: { ALL: 'all' },
    Accessibility: { DEVICE_UNLOCKED: 'unlocked' },
    ConflictResolution: { OVERWRITE: 'overwrite' },
    async add(tags) {
      await yieldTick();
      const name = decodeKey(tags.get('alias'));
      const secret = new Uint8Array(tags.get('secret'));
      if (secret.length > 1024) throw new Error('HarmonyOS Asset secret limit exceeded: ' + secret.length);
      records.set(name, secret);
    },
    async query(tags) {
      await yieldTick();
      const name = decodeKey(tags.get('alias'));
      if (!records.has(name)) throw Object.assign(new Error('missing'), { code: 24000002 });
      return [new Map([['secret', new Uint8Array(records.get(name))]])];
    },
    async remove(tags) {
      await yieldTick();
      const name = decodeKey(tags.get('alias'));
      if (!records.delete(name)) throw Object.assign(new Error('missing'), { code: 24000002 });
    }
  };
  class SessionStore {
    constructor(name) { this.name = name; }
    async load() {
      const value = records.get(this.name);
      return value ? JSON.parse(new TextDecoder().decode(value)) : undefined;
    }
    async save(value) {
      records.set(this.name, new TextEncoder().encode(JSON.stringify(value)));
    }
    async clear() { records.delete(this.name); }
  }

  const storesKey = '__p0CloudStores_' + Math.random().toString(36).slice(2);
  globalThis[storesKey] = {
    asset,
    SessionStore,
    util: {
      TextEncoder: class { encodeInto(v) { return new TextEncoder().encode(v); } },
      TextDecoder: class { decodeToString(v) { return new TextDecoder().decode(v); } }
    },
    screenLock: { isScreenLocked: async () => false },
    BusinessError: class {},
    cloud
  };
  const storesSource = (await readFile(new URL('../entry/src/main/ets/storage/CloudStores.ets', import.meta.url), 'utf8'))
    .replace(/^import .*? from .*?;\n/gm, '')
    .replace(
      'class ChunkedAssetStore',
      `const { asset, SessionStore, util, screenLock, cloud } = globalThis[${JSON.stringify(storesKey)}];\n` +
      'const { base64UrlEncode, cloudAccountSession, cloudEnvironmentToken, pendingSsoSignIn, relayTokenCache } = cloud;\n' +
      'class ChunkedAssetStore'
    );
  const storesMod = await import(data(compile(storesSource) + '\n//' + Math.random()));

  class HttpFailure extends Error {
    constructor(status, value) {
      super('http ' + status);
      this.status = status;
      this.value = value;
    }
  }
  const relayKey = '__p0CloudRelay_' + Math.random().toString(36).slice(2);
  let httpHandler = options.httpHandler || (async () => ({ status: 200, value: {}, headers: {} }));
  globalThis[relayKey] = {
    http: { RequestMethod: { GET: 'GET', POST: 'POST', DELETE: 'DELETE' } },
    CloudHttpFailure: HttpFailure,
    cloudHttp: async (...args) => httpHandler(...args),
    RelayTokenStore: storesMod.RelayTokenStore
  };
  const relaySource = (await readFile(new URL('../entry/src/main/ets/services/CloudRelay.ets', import.meta.url), 'utf8'))
    .replace("import { http } from '@kit.NetworkKit';", `const { http } = globalThis[${JSON.stringify(relayKey)}];`)
    .replace("from '../protocol/Wire';", 'from ' + JSON.stringify(wireUrl) + ';')
    .replace("from '../protocol/Cloud';", 'from ' + JSON.stringify(cloudUrl) + ';')
    .replace("from '../protocol/RelayHostRequests';", 'from ' + JSON.stringify(relayHostRequestsUrl) + ';')
    .replace(
      "import { CloudHttpFailure, CloudHttpResult, cloudHttp } from './CloudHttp';",
      `const { CloudHttpFailure, cloudHttp } = globalThis[${JSON.stringify(relayKey)}];`
    )
    .replace("import { DpopSigner } from './Dpop';", 'const DpopSigner = Object;')
    .replace("import { RelayTokenStore } from '../storage/CloudStores';", `const { RelayTokenStore } = globalThis[${JSON.stringify(relayKey)}];`);
  const relayMod = await import(data(compile(relaySource) + '\n//' + Math.random()));

  let activeAccount = '';
  const entries = [];
  const syncCalls = [];
  const registry = {
    directory: { entries },
    clients: new Map(),
    invalidateCloudPairing() {},
    async initialize() {},
    async setCloudAccount(accountId) { activeAccount = accountId; },
    async removeCloudAccount(accountId) {
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        if (entries[i].kind === 'cloud' && entries[i].cloudAccountId === accountId) entries.splice(i, 1);
      }
    },
    findEnvironment(id) { return entries.find((e) => e.environmentId === id); },
    findEnvironmentOfKind(id, kind) { return entries.find((e) => e.environmentId === id && e.kind === kind); },
    async syncCloudEndpoint(id, acct) { syncCalls.push({ id, acct }); },
    async reconnect() {}
  };

  class FakeAuth {
    constructor(cfg) {
      this.config = cfg;
      this.session = undefined;
      this.activeAttempt = undefined;
      this.pendingSsoStrategy = '';
      this.status = '未登录';
    }
    async fetchEnvironment() { return cloud.defaultClerkEnvironment(); }
    async restore() { return undefined; }
    async startEmailSignIn(email) {
      const accountId = email.startsWith('bob') ? 'user-bob' : 'user-alice';
      return {
        kind: 'complete',
        session: {
          version: 2,
          accountId,
          sessionId: 'sess-' + accountId,
          clientToken: 'tok-' + accountId,
          email,
          displayName: accountId,
          publishableKey: this.config.clerk.publishableKey,
          relayUrl: this.config.relay.url,
          jwtTemplate: this.config.clerk.jwtTemplate,
          redirectUri: this.config.clerk.redirectUri
        },
        attempt: undefined
      };
    }
    async getRelayToken() { return 'CLERK_JWT_' + (this.session ? this.session.accountId : 'none'); }
    async persist(session) { this.session = session; }
    async clear() { this.session = undefined; this.status = '未登录'; }
    async cancelPending() {}
  }

  const mgrKey = '__p0CloudMgr_' + Math.random().toString(36).slice(2);
  globalThis[mgrKey] = {
    common: {},
    fileIo: {
      OpenMode: { CREATE: 1, READ_WRITE: 2, TRUNC: 4 },
      readTextSync: (p) => { if (!files.has(p)) throw new Error('enoent'); return files.get(p); },
      openSync: (p) => ({ fd: p }),
      writeSync: (fd, v) => { files.set(fd, v); },
      fsyncSync: () => {},
      closeSync: () => {}
    },
    url: { URL },
    util: { generateRandomUUID: () => '11111111-1111-4111-8111-111111111111', TextDecoder },
    environments: registry,
    CloudAuth: FakeAuth,
    CloudRelay: relayMod.CloudRelay,
    CloudEnvironmentTransport: class { constructor(id) { this.environmentId = id; } },
    dpopSigner: {
      async thumbprint() { return 'Key1ThumbABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'; },
      async prove(method, target, tok) { return 'proof:' + method + ':' + target + ':' + (tok || ''); },
      async reset() {}
    },
    DpopSigner: Object,
    CloudEnvironmentTokenStore: storesMod.CloudEnvironmentTokenStore,
    RelayTokenStore: storesMod.RelayTokenStore,
    CloudConfigOverrideStore: class { load() { return undefined; } save(v) { return v; } clear() {} },
    CloudOnboardingStore: class { isOptedOut() { return true; } optOut() {} },
    AppStorage: { get: (k) => storage.get(k), setOrCreate: (k, v) => storage.set(k, v) }
  };
  globalThis.AppStorage = globalThis[mgrKey].AppStorage;

  const mgrSource = (await readFile(new URL('../entry/src/main/ets/services/CloudManager.ets', import.meta.url), 'utf8'))
    .replace("import { common } from '@kit.AbilityKit';", `const { common } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace("import { fileIo } from '@kit.CoreFileKit';", `const { fileIo } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace("import { url, util } from '@kit.ArkTS';", `const { url, util } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace("from '../protocol/Cloud';", 'from ' + JSON.stringify(cloudUrl) + ';')
    .replace("from '../protocol/RelayHostRequests';", 'from ' + JSON.stringify(relayHostRequestsUrl) + ';')
    .replace("from '../protocol/Environment';", 'from ' + JSON.stringify(environmentUrl) + ';')
    .replace("from '../protocol/PowerPolicy';", 'from ' + JSON.stringify(powerPolicyUrl) + ';')
    .replace("import { environments } from './EnvironmentRegistry';", `const { environments } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace(
      "import { CloudEnvironmentTokenStore, RelayTokenStore } from '../storage/CloudStores';",
      `const { CloudEnvironmentTokenStore, RelayTokenStore } = globalThis[${JSON.stringify(mgrKey)}];`
    )
    .replace(
      "import { CloudConfigOverrideStore, CloudOnboardingStore } from '../storage/CloudPrefsStore';",
      `const { CloudConfigOverrideStore, CloudOnboardingStore } = globalThis[${JSON.stringify(mgrKey)}];`
    )
    .replace("import { CloudAuth, CloudSignInResult } from './CloudAuth';", `const { CloudAuth } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace("import { CloudRelay } from './CloudRelay';", `const { CloudRelay } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace("import { RelayHostRequestView } from '../protocol/RelayHostRequests';", '')
    .replace("import { CloudEnvironmentTransport } from './CloudConnection';", `const { CloudEnvironmentTransport } = globalThis[${JSON.stringify(mgrKey)}];`)
    .replace("import { DpopSigner, dpopSigner } from './Dpop';", `const { DpopSigner, dpopSigner } = globalThis[${JSON.stringify(mgrKey)}];`);
  const mgrMod = await import(data(compile(mgrSource) + '\n//' + Math.random()));

  const cleanup = () => {
    delete globalThis[storesKey];
    delete globalThis[relayKey];
    delete globalThis[mgrKey];
  };

  return {
    storesMod,
    relayMod,
    mgrMod,
    HttpFailure,
    records,
    syncCalls,
    getActiveAccount: () => activeAccount,
    setHttpHandler: (fn) => { httpHandler = fn; },
    setAsyncYield: (v) => { asyncYield = v; },
    cleanup
  };
}

test('Cloud Relay race: signOut during in-flight DPoP token exchange blocks stale credential writeback into real RelayTokenStore', async () => {
  let releaseExchange;
  const stack = await createRealCloudStack({
    asyncYield: true,
    httpHandler: async (targetUrl) => {
      if (targetUrl.endsWith('/v1/client/dpop-token')) {
        await new Promise((resolve) => { releaseExchange = resolve; });
        return {
          status: 200,
          value: {
            access_token: 'STALE_OLD_ACCOUNT_DPOP_' + 'X'.repeat(1200),
            token_type: 'DPoP',
            issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            expires_in: 300,
            scope: 'environment:status environment:connect'
          },
          headers: {}
        };
      }
      throw new Error('unexpected request ' + targetUrl);
    }
  });
  try {
    const relayStore = new stack.storesMod.RelayTokenStore();
    const cfg = {
      clerk: { publishableKey: '', jwtTemplate: 't3-relay', oauthClientId: '', redirectUri: 't3code://app/' },
      relay: { url: 'https://relay.example.test' }
    };
    const env = {
      environmentId: 'env-1',
      label: 'Mac Studio',
      endpoint: { httpBaseUrl: 'https://env-1.example.test', wsBaseUrl: 'wss://env-1.example.test/', providerKind: 'cloudflare_tunnel' },
      linkedAt: Date.parse('2026-01-01T00:00:00Z')
    };
    let active = true;
    const signer = {
      async thumbprint() { return 'thumb-a'; },
      async prove(method, target) { return 'proof:' + method + ':' + target; }
    };
    const relay = new stack.relayMod.CloudRelay(cfg, 'user-alice', async () => 'CLERK_ALICE', () => active, signer, relayStore);

    // Start status() which triggers /v1/client/dpop-token exchange and blocks in flight
    const inFlight = relay.status(env);
    while (!releaseExchange) await new Promise((resolve) => setImmediate(resolve));

    // User signs out while exchange HTTP is still in flight
    active = false;
    await relayStore.clear();
    releaseExchange();

    await assert.rejects(inFlight, /账号已切换/);
    assert.equal(await relayStore.load(), undefined, 'late DPoP response after signOut must never persist old token');
  } finally {
    stack.cleanup();
  }
});

test('Cloud Relay race: concurrent same-account token refresh deduplicates single-flight and aborts cleanly on account switch', async () => {
  let exchangeCount = 0;
  let releaseFirst;
  const env1 = {
    environmentId: 'env-1',
    label: 'Mac 1',
    endpoint: { httpBaseUrl: 'https://env-1.example.test', wsBaseUrl: 'wss://env-1.example.test/', providerKind: 'cloudflare_tunnel' },
    linkedAt: Date.parse('2026-01-01T00:00:00Z')
  };
  const env2 = {
    environmentId: 'env-2',
    label: 'Mac 2',
    endpoint: { httpBaseUrl: 'https://env-2.example.test', wsBaseUrl: 'wss://env-2.example.test/', providerKind: 'cloudflare_tunnel' },
    linkedAt: Date.parse('2026-01-01T00:00:00Z')
  };
  const stack = await createRealCloudStack({
    asyncYield: true,
    httpHandler: async (targetUrl) => {
      if (targetUrl.endsWith('/v1/client/dpop-token')) {
        exchangeCount += 1;
        if (exchangeCount === 1) {
          await new Promise((resolve) => { releaseFirst = resolve; });
        }
        return {
          status: 200,
          value: {
            access_token: 'SHARED_DPOP_' + exchangeCount,
            token_type: 'DPoP',
            issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            expires_in: 300,
            scope: 'environment:status environment:connect'
          },
          headers: {}
        };
      }
      if (targetUrl.endsWith('/env-1/status')) {
        return { status: 200, value: { ...env1, status: 'online', checkedAt: '2026-12-20T00:00:00.000Z' }, headers: {} };
      }
      if (targetUrl.endsWith('/env-2/status')) {
        return { status: 200, value: { ...env2, status: 'online', checkedAt: '2026-12-20T00:00:00.000Z' }, headers: {} };
      }
      if (targetUrl.endsWith('/env-1/connect')) {
        return {
          status: 200,
          value: { environmentId: 'env-1', endpoint: env1.endpoint, credential: 'BOOT_CRED', expiresAt: '2030-01-01T00:00:00.000Z' },
          headers: {}
        };
      }
      throw new Error('unexpected ' + targetUrl);
    }
  });

  try {
    const relayStore = new stack.storesMod.RelayTokenStore();
    const cfg = {
      clerk: { publishableKey: '', jwtTemplate: 't3-relay', oauthClientId: '', redirectUri: 't3code://app/' },
      relay: { url: 'https://relay.example.test' }
    };
    const signer = {
      async thumbprint() { return 'thumb-a'; },
      async prove(method, target, tok) { return 'proof:' + method + ':' + target + ':' + (tok || ''); }
    };
    let generation = 1;
    const relayA = new stack.relayMod.CloudRelay(cfg, 'user-alice', async () => 'CLERK_A', () => generation === 1, signer, relayStore);

    // 1) Two concurrent status() + one connect() share a single DPoP token exchange
    const p1 = relayA.status(env1);
    const p2 = relayA.status(env2);
    const p3 = relayA.connect('env-1', 'dev-1');
    while (!releaseFirst) await new Promise((resolve) => setImmediate(resolve));
    releaseFirst();
    const [r1, r2, c1] = await Promise.all([p1, p2, p3]);
    assert.equal(r1.status, 'online');
    assert.equal(r2.status, 'online');
    assert.equal(c1.credential, 'BOOT_CRED');
    assert.equal(exchangeCount, 1, 'concurrent same-account refreshes must single-flight deduplicate');
    assert.equal((await relayStore.load())?.accessToken, 'SHARED_DPOP_1');

    // 2) Account switch / generation bump aborts in-flight single-flight refresh for all waiters without writing stale token
    await relayStore.clear();
    let releaseSecond;
    stack.setHttpHandler(async (targetUrl) => {
      if (targetUrl.endsWith('/v1/client/dpop-token')) {
        exchangeCount += 1;
        await new Promise((resolve) => { releaseSecond = resolve; });
        return {
          status: 200,
          value: {
            access_token: 'STALE_ALICE_AFTER_SWITCH',
            token_type: 'DPoP',
            issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            expires_in: 300,
            scope: 'environment:status environment:connect'
          },
          headers: {}
        };
      }
      throw new Error('unexpected ' + targetUrl);
    });
    const staleRelay = new stack.relayMod.CloudRelay(cfg, 'user-alice', async () => 'CLERK_A', () => generation === 1, signer, relayStore);
    const w1 = staleRelay.status(env1);
    const w2 = staleRelay.status(env2);
    while (!releaseSecond) await new Promise((resolve) => setImmediate(resolve));

    // Generation flips to account B
    generation = 2;
    releaseSecond();
    await assert.rejects(w1, /账号已切换/);
    await assert.rejects(w2, /账号已切换/);
    assert.equal(exchangeCount, 2, 'single-flight dedupes both stale waiters into 1 exchange');
    assert.equal(await relayStore.load(), undefined, 'stale generation must not write back into RelayTokenStore');
  } finally {
    stack.cleanup();
  }
});

test('CloudStores race: concurrent save followed by signOut clear serializes cleanly with zero leftover chunks', async () => {
  const stack = await createRealCloudStack({ asyncYield: true });
  try {
    const sessionStore = new stack.storesMod.CloudSessionStore();
    const relayStore = new stack.storesMod.RelayTokenStore();
    const key = 'pk_test_' + Buffer.from('clerk.race.test$').toString('base64');
    const largeSession = {
      version: 2,
      accountId: 'user-alice',
      sessionId: 'sess-alice',
      clientToken: 'TOK_' + 'A'.repeat(2000),
      email: 'alice@example.test',
      displayName: 'Alice',
      publishableKey: key,
      relayUrl: 'https://relay.example.test',
      jwtTemplate: 't3-relay',
      redirectUri: 't3code://app/'
    };
    const largeRelay = {
      accountId: 'user-alice',
      clientId: 't3-mobile',
      relayUrl: 'https://relay.example.test',
      thumbprint: 'thumb-a',
      scopes: [cloud.RELAY_STATUS_SCOPE, cloud.RELAY_CONNECT_SCOPE],
      accessToken: 'DPOP_' + 'R'.repeat(1800),
      expiresAtMillis: Date.now() + 300000
    };

    // Interleave multi-chunk writes with signOut clears
    await Promise.all([
      sessionStore.save(largeSession),
      relayStore.save(largeRelay),
      sessionStore.clear(),
      relayStore.clear()
    ]);

    assert.equal(await sessionStore.load(), undefined);
    assert.equal(await relayStore.load(), undefined);
    assert.equal(stack.records.size, 0, 'all chunked records and manifests must be removed after serialized clear');
  } finally {
    stack.cleanup();
  }
});

test('CloudManager + real CloudRelay race: signOut during in-flight discovery never restores old account session, environments, or credentials', async () => {
  const env = {
    environmentId: 'env-1',
    label: 'Mac Studio',
    endpoint: { httpBaseUrl: 'https://env-1.t3.codes', wsBaseUrl: 'wss://env-1.t3.codes/', providerKind: 'cloudflare_tunnel' },
    linkedAt: '2026-01-01T00:00:00.000Z'
  };
  let deferList = false;
  let releaseList;
  const stack = await createRealCloudStack({
    asyncYield: true,
    httpHandler: async (targetUrl) => {
      if (targetUrl.endsWith('/v1/environments')) {
        if (deferList) {
          await new Promise((resolve) => { releaseList = resolve; });
        }
        return { status: 200, value: { environments: [env] }, headers: {} };
      }
      if (targetUrl.endsWith('/v1/client/dpop-token')) {
        return {
          status: 200,
          value: {
            access_token: 'DPOP_ALICE_1',
            token_type: 'DPoP',
            issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            expires_in: 300,
            scope: 'environment:status environment:connect'
          },
          headers: {}
        };
      }
      if (targetUrl.endsWith('/env-1/status')) {
        return { status: 200, value: { ...env, status: 'online', checkedAt: '2026-12-20T00:00:00.000Z' }, headers: {} };
      }
      throw new Error('unexpected ' + targetUrl);
    }
  });

  try {
    const manager = new stack.mgrMod.CloudManager(cloud.OFFICIAL_CLOUD_CONFIG, '', '/synthetic');
    await manager.initialize();
    await manager.startEmailSignIn('alice@example.test');
    assert.equal(manager.signedIn, true);
    assert.equal(manager.environments.length, 1);
    assert.equal(stack.getActiveAccount(), 'user-alice');

    // Start a second discovery refresh that hangs in /v1/environments
    stack.syncCalls.length = 0;
    deferList = true;
    const pendingRefresh = manager.refresh();
    while (!releaseList) await new Promise((resolve) => setImmediate(resolve));

    // User signs out while discovery is in flight
    await manager.signOut();
    assert.equal(manager.signedIn, false);
    assert.equal(manager.session, undefined);
    assert.equal(manager.environments.length, 0);
    assert.equal(stack.getActiveAccount(), '');

    // Late discovery response arrives after signOut
    releaseList();
    await pendingRefresh;

    // Old account session, environments, registry binding, and stored relay token must NOT be resurrected
    assert.equal(manager.signedIn, false, 'late discovery must not restore signedIn');
    assert.equal(manager.session, undefined, 'late discovery must not overwrite empty session');
    assert.equal(manager.environments.length, 0, 'late discovery must not repopulate old environments');
    assert.equal(stack.getActiveAccount(), '', 'late discovery must not re-bind registry account');
    assert.equal(stack.syncCalls.length, 0, 'late discovery must not sync endpoints after signOut');
    const relayStore = new stack.storesMod.RelayTokenStore();
    assert.equal(await relayStore.load(), undefined, 'late discovery must not re-persist relay token');
  } finally {
    stack.cleanup();
  }
});

test('CloudRelay.exchange race: signOut during async signer.thumbprint() after HTTP response never persists stale token', async () => {
  let releaseThumb;
  let thumbCalls = 0;
  const stack = await createRealCloudStack({
    httpHandler: async (targetUrl) => {
      if (targetUrl.endsWith('/v1/client/dpop-token')) {
        return {
          status: 200,
          value: {
            access_token: 'STALE_DPOP_AFTER_THUMB',
            token_type: 'DPoP',
            issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            expires_in: 300,
            scope: 'environment:status environment:connect'
          },
          headers: {}
        };
      }
      throw new Error('unexpected ' + targetUrl);
    }
  });
  try {
    const cfg = cloud.OFFICIAL_CLOUD_CONFIG;
    let active = true;
    const relayStore = new stack.storesMod.RelayTokenStore();
    const signer = {
      thumbprint: async () => {
        thumbCalls += 1;
        if (thumbCalls === 2) {
          await new Promise((resolve) => { releaseThumb = resolve; });
        }
        return 'THUMB_A';
      },
      prove: async () => 'PROOF_A'
    };
    const relay = new stack.relayMod.CloudRelay(cfg, 'user-a', async () => 'CLERK_A', () => active, signer, relayStore);
    let earlyError = null;
    const pending = relay.status({
      environmentId: 'env-1',
      label: 'Mac',
      endpoint: { httpBaseUrl: 'https://env1.t3.codes', wsBaseUrl: 'wss://env1.t3.codes/', providerKind: 'cloudflare_tunnel' },
      linkedAt: '2026-12-20T00:00:00.000Z'
    });
    pending.catch((err) => { earlyError = err; });
    while (!releaseThumb && !earlyError) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(earlyError, null, 'relay.status should reach thumbprint yield before signOut');
    active = false;
    await relayStore.clear();
    releaseThumb();
    await assert.rejects(pending, /账号已切换/);
    assert.equal(await relayStore.load(), undefined, 'stale token must not be saved after thumbprint yield');
  } finally {
    stack.cleanup();
  }
});

test('CloudManager.refresh race: signOut during relay.status() never calls syncCloudEndpoint or overwrites signOut status', async () => {
  let releaseStatus;
  let deferStatus = false;
  const env = {
    environmentId: 'env-1',
    label: 'Mac Studio',
    endpoint: { httpBaseUrl: 'https://env1.t3.codes', wsBaseUrl: 'wss://env1.t3.codes/', providerKind: 'cloudflare_tunnel' },
    linkedAt: '2026-12-20T00:00:00.000Z'
  };
  const stack = await createRealCloudStack({
    httpHandler: async (targetUrl) => {
      if (targetUrl.endsWith('/v1/environments')) {
        return { status: 200, value: { environments: [env] }, headers: {} };
      }
      if (targetUrl.endsWith('/v1/client/dpop-token')) {
        return {
          status: 200,
          value: {
            access_token: 'DPOP_STATUS_TEST',
            token_type: 'DPoP',
            issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            expires_in: 300,
            scope: 'environment:status environment:connect'
          },
          headers: {}
        };
      }
      if (targetUrl.endsWith('/env-1/status')) {
        if (deferStatus) {
          await new Promise((resolve) => { releaseStatus = resolve; });
        }
        return { status: 200, value: { ...env, status: 'online', checkedAt: '2026-12-20T00:00:00.000Z' }, headers: {} };
      }
      throw new Error('unexpected ' + targetUrl);
    }
  });
  try {
    const manager = new stack.mgrMod.CloudManager(cloud.OFFICIAL_CLOUD_CONFIG, '', '/synthetic');
    await manager.initialize();
    await manager.startEmailSignIn('alice@example.test');
    stack.syncCalls.length = 0;
    deferStatus = true;
    let refreshSettled = false;
    const pendingRefresh = manager.refresh().finally(() => { refreshSettled = true; });
    while (!releaseStatus && !refreshSettled) await new Promise((resolve) => setImmediate(resolve));
    assert.ok(releaseStatus, 'manager.refresh should reach relay.status before signOut');
    await manager.signOut();
    const statusAfterSignOut = manager.status;
    releaseStatus();
    await pendingRefresh;
    assert.equal(stack.syncCalls.length, 0, 'late relay.status must not sync cloud endpoint after signOut');
    assert.equal(manager.status, statusAfterSignOut, 'late refresh must not overwrite signOut status');
    assert.equal(manager.error, '', 'late refresh must not pollute error after signOut');
  } finally {
    stack.cleanup();
  }
});

test('P0-08 Index.ets send() blocks departing/departed/provider-native subagent threads while preserving draft, context, and attachments', async () => {
  const indexSource = await readFile(
    new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url),
    'utf8'
  );
  const helperMethods = indexSource.slice(
    indexSource.indexOf('  private currentThreadView():'),
    indexSource.indexOf('  private openHandoffTarget(')
  );
  const sendMethod = indexSource.slice(
    indexSource.indexOf('  private async send(): Promise<void>'),
    indexSource.indexOf('  private async stop(): Promise<void>')
  );
  let sentCount = 0;
  const mockClient = {
    attachments: [{ id: 'att-keep', name: 'notes.md', mimeType: 'text/markdown', sizeBytes: 128 }],
    thread: null,
    send: async () => { sentCount += 1; },
    launch: async () => { sentCount += 1; return 'new-thread'; }
  };
  const voiceSession = { blocksSubmission: () => false };
  const Page = new Function(
    'client',
    'voiceSession',
    'threadComposerReadOnlyReason',
    'threadView',
    compile('return class { ' + helperMethods + '\n' + sendMethod + ' }')
  )(mockClient, voiceSession, P.threadComposerReadOnlyReason, P.threadView);

  const scenarios = [
    {
      label: 'departing',
      thread: P.scopedThreadView(
        P.threadView({
          id: 't-ro',
          projectId: 'p-1',
          title: 'Moving',
          handoff: { state: 'departing', handoffId: 'h-1', environmentId: 'env-2', label: 'Mac Studio' }
        }),
        'loc-1',
        'env-1',
        'Local',
        'Proj'
      ),
      expectPattern: /正在迁移/
    },
    {
      label: 'departed',
      thread: P.scopedThreadView(
        P.threadView({
          id: 't-ro',
          projectId: 'p-1',
          title: 'Moved',
          handoff: { state: 'departed', handoffId: 'h-2', environmentId: 'env-2', label: 'Mac Studio', threadId: 't-remote' }
        }),
        'loc-1',
        'env-1',
        'Local',
        'Proj'
      ),
      expectPattern: /已迁移/
    },
    {
      label: 'provider-native subagent',
      thread: P.scopedThreadView(
        P.threadView({
          id: 't-ro',
          projectId: 'p-1',
          title: 'Codex Subagent',
          creationSource: 'provider',
          lineage: { relationshipToParent: 'subagent', parentThreadId: 't-parent' }
        }),
        'loc-1',
        'env-1',
        'Local',
        'Proj'
      ),
      expectPattern: /Provider 原生管理/
    }
  ];

  for (const scenario of scenarios) {
    const page = Object.assign(new Page(), {
      selectedLocalId: 'loc-1',
      threadId: 't-ro',
      draftMode: false,
      busy: false,
      prompt: 'unsent draft content',
      draftContext: [{ contextId: 'ctx-1', kind: 'comment', text: 'review note' }],
      threads: [scenario.thread],
      scopedThreads: [scenario.thread],
      textDrafts: new Map(),
      contextDrafts: new Map(),
      draftKey: () => 'loc-1\nT:t-ro',
      incomingPairing: () => {},
      status: ''
    });
    await page.send();
    assert.equal(sentCount, 0, `${scenario.label} must block send()`);
    assert.match(page.status, scenario.expectPattern, `${scenario.label} status message`);
    assert.equal(page.prompt, 'unsent draft content', `${scenario.label} must preserve prompt`);
    assert.equal(page.draftContext.length, 1, `${scenario.label} must preserve draftContext`);
    assert.equal(mockClient.attachments.length, 1, `${scenario.label} must preserve attachments`);
  }
});

test('M2 CloudAuth race: signOut clear() or session switch during persistRotatedSessionToken() never backfills cachedTemplateToken and rejects in-flight getRelayToken()', async () => {
  const key = 'pk_test_' + Buffer.from('clerk.m2race.test$').toString('base64');
  const authConfig = {
    clerk: {
      publishableKey: key,
      jwtTemplate: 't3-relay',
      oauthClientId: '',
      redirectUri: 't3code://app/'
    },
    relay: { url: 'https://relay.example.test' }
  };
  const makeJwt = (payload) =>
    'eyJhbGciOiJSUzI1NiJ9.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.sig';

  const loadRealCloudAuth = async (httpHandler, storeOverrides = {}) => {
    const store = {
      value: storeOverrides.stored,
      async load() { return this.value; },
      async save(value) {
        if (storeOverrides.onSave) await storeOverrides.onSave(value);
        this.value = structuredClone(value);
      },
      async clear() { this.value = undefined; }
    };
    const ssoStore = {
      value: undefined,
      async load() { return this.value; },
      async save(v) { this.value = structuredClone(v); },
      async clear() { this.value = undefined; }
    };
    class AuthHttpFailure extends Error {
      constructor(status, value = {}) {
        super('http ' + status);
        this.status = status;
        this.value = value;
      }
    }
    const authKey = '__m2CloudAuth_' + Math.random().toString(36).slice(2);
    globalThis[authKey] = {
      common: {},
      http: { RequestMethod: { GET: 'GET', POST: 'POST', DELETE: 'DELETE' } },
      failure: AuthHttpFailure,
      cloudHttp: async (targetUrl, method, headers, body) => {
        const res = await httpHandler(targetUrl, method, headers, body);
        return { status: res.status || 200, value: res.value, headers: res.headers || {} };
      }
    };
    const authSource = (await readFile(new URL('../entry/src/main/ets/services/CloudAuth.ets', import.meta.url), 'utf8'))
      .replace("import { common } from '@kit.AbilityKit';", `const common = globalThis[${JSON.stringify(authKey)}].common;`)
      .replace("import { http } from '@kit.NetworkKit';", `const http = globalThis[${JSON.stringify(authKey)}].http;`)
      .replace("from '../protocol/Wire';", 'from ' + JSON.stringify(wireUrl) + ';')
      .replace("from '../protocol/Cloud';", 'from ' + JSON.stringify(cloudUrl) + ';')
    .replace("from '../protocol/RelayHostRequests';", 'from ' + JSON.stringify(relayHostRequestsUrl) + ';')
      .replace("import { CloudSessionStore, PendingSsoStore } from '../storage/CloudStores';",
        'const CloudSessionStore = Object; const PendingSsoStore = Object;')
      .replace("import { CloudHttpFailure, CloudHttpResult, cloudHttp } from './CloudHttp';",
        `const { CloudHttpFailure, cloudHttp } = { CloudHttpFailure: globalThis[${JSON.stringify(authKey)}].failure, cloudHttp: globalThis[${JSON.stringify(authKey)}].cloudHttp };`);
    const mod = await import(data(compile(authSource) + '\n//' + Math.random()));
    return {
      auth: new mod.CloudAuth(authConfig, store, ssoStore),
      store,
      cleanup: () => { delete globalThis[authKey]; }
    };
  };

  const sessionA = {
    version: 2,
    accountId: 'user_alice',
    sessionId: 'sess_alice_1',
    clientToken: 'tok_alice_1',
    email: 'alice@example.test',
    displayName: 'Alice',
    publishableKey: key,
    relayUrl: 'https://relay.example.test',
    jwtTemplate: 't3-relay',
    redirectUri: 't3code://app/'
  };

  // Scenario 1: clear(true) and clear(false) while persistRotatedSessionToken() awaits store.save()
  for (const revokeRemote of [true, false]) {
    let releaseRotatedSave;
    let enteredRotatedSave = false;
    const harness = await loadRealCloudAuth(
      async (targetUrl) => {
        if (targetUrl.includes('/tokens/t3-relay')) {
          const exp = Math.floor(Date.now() / 1000) + 120;
          return {
            value: { object: 'token', jwt: makeJwt({ sub: 'user_alice', aud: 't3-code-relay', exp }) },
            headers: { authorization: 'tok_alice_rotated' }
          };
        }
        if (targetUrl.includes('/sessions/sess_alice_1/remove')) {
          return { value: { response: { status: 'removed' } }, headers: {} };
        }
        throw new Error('unexpected ' + targetUrl);
      },
      {
        stored: sessionA,
        onSave: async (saved) => {
          if (saved.clientToken === 'tok_alice_rotated') {
            enteredRotatedSave = true;
            await new Promise((resolve) => { releaseRotatedSave = resolve; });
          }
        }
      }
    );
    try {
      await harness.auth.persist(sessionA);
      const pendingMint = harness.auth.getRelayToken();
      while (!enteredRotatedSave) await new Promise((resolve) => setImmediate(resolve));

      // User signs out while persistRotatedSessionToken is awaiting store.save
      const clearPromise = harness.auth.clear(revokeRemote);
      assert.equal(harness.auth.session, undefined, 'session must clear immediately on signOut');
      assert.equal(harness.auth.cachedTemplateToken, undefined);

      // Now rotated save finishes
      releaseRotatedSave();
      await assert.rejects(
        pendingMint,
        (err) => err instanceof cloud.CloudSessionExpiredError && /账号已切换|已退出/.test(err.message),
        `revokeRemote=${revokeRemote}: stale getRelayToken must reject after signOut during persistRotatedSessionToken`
      );
      await clearPromise;
      assert.equal(harness.auth.session, undefined, `revokeRemote=${revokeRemote}: session must stay empty`);
      assert.equal(harness.auth.cachedTemplateToken, undefined, `revokeRemote=${revokeRemote}: cachedTemplateToken must NOT be backfilled after signOut`);
    } finally {
      harness.cleanup();
    }
  }

  // Scenario 2: same-account re-login with a new sessionId during persistRotatedSessionToken()
  let releaseSwitchSave;
  let enteredSwitchSave = false;
  const sessionA2 = {
    ...sessionA,
    sessionId: 'sess_alice_2',
    clientToken: 'tok_alice_new_session'
  };
  const switchHarness = await loadRealCloudAuth(
    async (targetUrl) => {
      if (targetUrl.includes('/sessions/sess_alice_1/tokens/t3-relay')) {
        const exp = Math.floor(Date.now() / 1000) + 120;
        return {
          value: { object: 'token', jwt: makeJwt({ sub: 'user_alice', aud: 't3-code-relay', exp, sid: 'sess_alice_1' }) },
          headers: { authorization: 'tok_alice_1_rotated' }
        };
      }
      throw new Error('unexpected ' + targetUrl);
    },
    {
      stored: sessionA,
      onSave: async (saved) => {
        if (saved.clientToken === 'tok_alice_1_rotated') {
          enteredSwitchSave = true;
          await new Promise((resolve) => { releaseSwitchSave = resolve; });
        }
      }
    }
  );
  try {
    await switchHarness.auth.persist(sessionA);
    const pendingOldSessionMint = switchHarness.auth.getRelayToken();
    while (!enteredSwitchSave) await new Promise((resolve) => setImmediate(resolve));

    // Switch to a brand-new sessionId for the same account while old rotated save is in flight
    await switchHarness.auth.persist(sessionA2);
    releaseSwitchSave();
    await assert.rejects(
      pendingOldSessionMint,
      (err) => err instanceof cloud.CloudSessionExpiredError && /账号已切换|已退出/.test(err.message),
      'getRelayToken must reject when sessionId changed during persistRotatedSessionToken'
    );
    assert.equal(switchHarness.auth.session?.sessionId, 'sess_alice_2');
    assert.equal(switchHarness.auth.cachedTemplateToken, undefined, 'old session token must not pollute cache of new session');
  } finally {
    switchHarness.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 6. R2-H1: SideThreadPanel.ets — independent details read-only enforcement
// ---------------------------------------------------------------------------

async function loadSideThreadPanelHarness() {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/SideThreadPanel.ets', import.meta.url),
    'utf8'
  );
  const builderIndex = source.indexOf('\n  @Builder');
  assert.ok(builderIndex > 0, 'SideThreadPanel.ets must define @Builder');

  const logicOnly = source.slice(0, builderIndex) + '\n}\n';
  const transformed = logicOnly
    .replace(/^import [^\n]*from '\.\.\/common\/Theme';\n/m, '')
    .replace(/^import [^\n]*from '\.\.\/services\/T3Client';\n/m, '')
    .replace(/from '\.\.\/protocol\/Wire';/, 'from ' + JSON.stringify(wireUrl) + ';')
    .replace(/from '\.\.\/protocol\/Projects';/, 'from ' + JSON.stringify(projectsUrl) + ';')
    .replace(/from '\.\.\/protocol\/LinkedThread';/, 'from ' + JSON.stringify(linkedThreadUrl) + ';')
    .replace(/from '\.\.\/protocol\/PowerPolicy';/, 'from ' + JSON.stringify(powerPolicyUrl) + ';')
    .replace(/from '\.\.\/protocol\/SideThread';/, 'from ' + JSON.stringify(sideThreadUrl) + ';')
    .replace(/from '\.\.\/protocol\/ThreadItems';/, 'from ' + JSON.stringify(threadItemsUrl) + ';')
    .replace(/from '\.\.\/protocol\/Markdown';/, 'from ' + JSON.stringify(markdownUrl) + ';')
    .replace(/^import [^\n]*from '\.\/(?:MarkdownView|ThreadActivity|ui\/[^\n]*)';\n/gm, '')
    .replace(/@Component\s*\nexport struct SideThreadPanel \{/, 'class Scroller {}\nexport class SideThreadPanel {')
    .replace(/^\s*(?:@StorageLink\([^)]*\)\s*)?(?:@Prop\s*)?(?:@Watch\([^)]*\)\s*)?(?:@State\s*)?(?:private\s+)?/gm, (m) => {
      if (m.includes('@') || m.includes('private')) return '  ';
      return m;
    });

  const mod = await import(data(compile(transformed) + '\n//' + Math.random()));
  const wire = await import(wireUrl);
  return { mod, wire, source };
}

test('R2-H1 SideThreadPanel: blocks sendMessage and preserves draft when state.details is departed, departing, or provider-native subagent', async () => {
  const { mod, wire, source } = await loadSideThreadPanelHarness();

  const makePanel = (targetKind = 'side-chat') => {
    const sent = [];
    let streamOnFrame = null;
    const ownerClient = {
      ready: true,
      shell: { projects: [] },
      generationValue: () => 1,
      threadCwd: () => '/work/repo',
      threadReadOnlyReason: () => '',
      subscribeSideThread: (_tid, onFrame) => {
        streamOnFrame = onFrame;
        return () => {};
      },
      sendToSideThread: async (tid, text) => {
        sent.push({ tid, text });
      }
    };
    const panel = new mod.SideThreadPanel();
    panel.target = {
      kind: targetKind,
      localId: 'loc-1',
      environmentId: 'env-1',
      environmentLabel: 'Mac',
      threadId: 'side-thr-1',
      title: 'Side Thread'
    };
    panel.ownerClient = ownerClient;
    panel.ownerReady = true;
    panel.foreground = true;
    return { panel, ownerClient, sent, getOnFrame: () => streamOnFrame };
  };

  // Case 1: state.details is departed -> zero sendToSideThread calls, draft preserved
  {
    const { panel, sent } = makePanel('side-chat');
    panel.state = new wire.ThreadState('side-thr-1');
    panel.state.details = {
      id: 'side-thr-1',
      projectId: 'proj-1',
      title: 'Moved Side Chat',
      handoff: { state: 'departed', handoffId: 'h-1', environmentId: 'env-2', label: 'Mac Studio', threadId: 't-remote' }
    };
    panel.prompt = 'keep this unsent draft';
    await panel.sendMessage();
    assert.equal(sent.length, 0, 'departed side thread must block sendToSideThread');
    assert.equal(panel.prompt, 'keep this unsent draft', 'departed side thread must preserve draft');
    assert.match(panel.errorText, /已迁移/);
    assert.match(panel.effectiveReadOnlyReason(), /已迁移/);
  }

  // Case 2: state.details is departing -> zero sendToSideThread calls, draft preserved
  {
    const { panel, sent } = makePanel('side-chat');
    panel.state = new wire.ThreadState('side-thr-1');
    panel.state.details = {
      id: 'side-thr-1',
      projectId: 'proj-1',
      title: 'Moving Side Chat',
      handoff: { state: 'departing', handoffId: 'h-2', environmentId: 'env-2', label: 'Mac Studio' }
    };
    panel.prompt = 'draft during departing';
    await panel.sendMessage();
    assert.equal(sent.length, 0, 'departing side thread must block sendToSideThread');
    assert.equal(panel.prompt, 'draft during departing', 'departing side thread must preserve draft');
    assert.match(panel.errorText, /正在迁移/);
    assert.match(panel.effectiveReadOnlyReason(), /正在迁移/);
  }

  // Case 3: state.details is provider-native subagent (even when target.kind === 'subagent') -> zero sendToSideThread calls, draft preserved
  {
    const { panel, sent } = makePanel('subagent');
    panel.state = new wire.ThreadState('side-thr-1');
    panel.state.details = {
      id: 'side-thr-1',
      projectId: 'proj-1',
      title: 'Native Subagent',
      creationSource: 'provider',
      lineage: { relationshipToParent: 'subagent', parentThreadId: 'parent-1' }
    };
    panel.prompt = 'cannot send to native subagent';
    await panel.sendMessage();
    assert.equal(sent.length, 0, 'provider-native subagent must block sendToSideThread');
    assert.equal(panel.prompt, 'cannot send to native subagent', 'provider-native subagent must preserve draft');
    assert.match(panel.errorText, /Provider 原生管理/);
    assert.match(panel.effectiveReadOnlyReason(), /Provider 原生管理/);
  }

  // Case 4: Partial details (missing projectId) with departed handoff still fails closed
  {
    const { panel, sent } = makePanel('side-chat');
    panel.state = new wire.ThreadState('side-thr-1');
    panel.state.details = {
      handoff: { state: 'departed', environmentId: 'env-2', threadId: 't-remote' }
    };
    panel.prompt = 'partial details draft';
    await panel.sendMessage();
    assert.equal(sent.length, 0, 'partial departed details must fail closed');
    assert.equal(panel.prompt, 'partial details draft');
    assert.match(panel.errorText, /已迁移/);
  }

  // Case 5: owner.threadReadOnlyReason(target.threadId) blocks send even before state.details arrives
  {
    const { panel, ownerClient, sent } = makePanel('side-chat');
    ownerClient.threadReadOnlyReason = (tid) =>
      tid === 'side-thr-1' ? '此会话已迁移至目标机器，请前往目标会话继续' : '';
    panel.prompt = 'owner says readonly';
    await panel.sendMessage();
    assert.equal(sent.length, 0);
    assert.equal(panel.prompt, 'owner says readonly');
    assert.match(panel.errorText, /已迁移/);
  }

  // Case 6: Live subscription frame transitions side thread to departed -> updates readOnlyReason & blocks send while keeping draft
  {
    const { panel, sent, getOnFrame } = makePanel('side-chat');
    panel.aboutToAppear();
    panel.prompt = 'typed before migration';
    const onFrame = getOnFrame();
    assert.ok(onFrame, 'subscribeSideThread must register frame callback');
    onFrame({
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: {
        thread: {
          id: 'side-thr-1',
          projectId: 'proj-1',
          title: 'Live Side',
          handoff: { state: 'departed', handoffId: 'h-live', environmentId: 'env-2', threadId: 't-remote-2' }
        },
        messages: [],
        runs: [],
        turnItems: []
      }
    });
    assert.match(panel.readOnlyReason, /已迁移/);
    await panel.sendMessage();
    assert.equal(sent.length, 0);
    assert.equal(panel.prompt, 'typed before migration');
    panel.aboutToDisappear();
  }

  // Case 7: Normal writable side-chat still sends and clears draft
  {
    const { panel, sent } = makePanel('side-chat');
    panel.state = new wire.ThreadState('side-thr-1');
    panel.state.details = {
      id: 'side-thr-1',
      projectId: 'proj-1',
      title: 'Writable Side',
      creationSource: 'user',
      lineage: { relationshipToParent: 'fork', parentThreadId: 'parent-1', sideChat: true }
    };
    panel.prompt = '  hello side thread  ';
    await panel.sendMessage();
    assert.deepEqual(sent, [{ tid: 'side-thr-1', text: 'hello side thread' }]);
    assert.equal(panel.prompt, '');
    assert.equal(panel.errorText, '');
  }

  // Source contract check: build() uses effectiveReadOnlyReason() for the read-only composer banner
  assert.match(source, /if\s*\(this\.effectiveReadOnlyReason\(\)\)\s*\{/);
  assert.match(source, /Text\(this\.effectiveReadOnlyReason\(\)\)/);
});
