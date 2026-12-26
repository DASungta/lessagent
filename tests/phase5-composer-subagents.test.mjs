import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  compile,
  data,
  htmlRenderUrl,
  linkedThreadUrl,
  markdownUrl,
  mcpAppUrl,
  mentionsUrl,
  powerPolicyUrl,
  projectsUrl,
  r4Url,
  sideThreadUrl,
  threadItemsUrl
} from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;

// Compile standalone PromptSuggestion.ts without touching tests/load-core.mjs
const promptSuggestionSource = await readFile(
  new URL('../entry/src/main/ets/protocol/PromptSuggestion.ts', import.meta.url),
  'utf8'
);
const promptSuggestionUrl = data(compile(promptSuggestionSource));

const PromptSuggestion = await import(promptSuggestionUrl);
const Mentions = await import(mentionsUrl);
const ThreadItems = await import(threadItemsUrl);
const Projects = await import(projectsUrl);
const SideThread = await import(sideThreadUrl);

// Helper to load ArkUI component logic-only class for lifecycle testing
async function loadPromptSuggestionBarClass() {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/PromptSuggestionBar.ets', import.meta.url),
    'utf8'
  );
  const buildIdx = source.indexOf('\n  build()');
  assert.ok(buildIdx > 0, 'PromptSuggestionBar.ets must define build()');
  const logicOnly = source.slice(0, buildIdx) + '\n}\n';
  const transformed = logicOnly
    .replace(/^import [^\n]*from '\.\.\/common\/Theme';\n/m, '')
    .replace(/from '\.\.\/protocol\/PromptSuggestion';/, 'from ' + JSON.stringify(promptSuggestionUrl) + ';')
    .replace(/@Component\s*\nexport struct PromptSuggestionBar \{/, 'export class PromptSuggestionBar {')
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace(/^\s*private\s+/gm, '  ');
  const mod = await import(data(compile(transformed) + '\n//' + Math.random()));
  return { PromptSuggestionBar: mod.PromptSuggestionBar, source };
}

async function loadSideThreadPanelClass() {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/SideThreadPanel.ets', import.meta.url),
    'utf8'
  );
  const builderIdx = source.indexOf('\n  @Builder');
  assert.ok(builderIdx > 0, 'SideThreadPanel.ets must define @Builder');
  const logicOnly = source.slice(0, builderIdx) + '\n}\n';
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
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace(/^\s*private\s+/gm, '  ');
  const mod = await import(data(compile(transformed) + '\n//' + Math.random()));
  return { SideThreadPanel: mod.SideThreadPanel, source };
}

async function loadThreadAgentsPanelClass() {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/ThreadAgentsPanel.ets', import.meta.url),
    'utf8'
  );
  const builderIdx = source.indexOf('\n  @Builder');
  assert.ok(builderIdx > 0, 'ThreadAgentsPanel.ets must define @Builder');
  const logicOnly = source.slice(0, builderIdx) + '\n}\n';
  const floatingStatusSource = (await readFile(
    new URL('../entry/src/main/ets/protocol/FloatingStatus.ts', import.meta.url),
    'utf8'
  ))
    .replace("'./Wire'", JSON.stringify(wireUrl))
    .replace("'./Projects'", JSON.stringify(projectsUrl))
    .replace("'./R4'", JSON.stringify(r4Url));
  const floatingStatusUrl = data(compile(floatingStatusSource));
  const transformed = logicOnly
    .replace(/^import [^\n]*from '\.\.\/common\/Theme';\n/m, '')
    .replace(/from '\.\.\/protocol\/FloatingStatus';/, 'from ' + JSON.stringify(floatingStatusUrl) + ';')
    .replace(/from '\.\.\/protocol\/R4';/, 'from ' + JSON.stringify(r4Url) + ';')
    .replace(/from '\.\.\/protocol\/ThreadItems';/, 'from ' + JSON.stringify(threadItemsUrl) + ';')
    .replace(/^import [^\n]*from '\.\/ui\/[^\n]*';\n/gm, '')
    .replace(/@Component\s*\nexport struct ThreadAgentsPanel \{/, 'type BadgeTone = string;\nconst AlertDialog = { show: () => {} };\nexport class ThreadAgentsPanel {')
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace(/^\s*private\s+/gm, '  ');
  const mod = await import(data(compile(transformed) + '\n//' + Math.random()));
  return { ThreadAgentsPanel: mod.ThreadAgentsPanel, source };
}

// ---------------------------------------------------------------------------
// 1. Prompt Suggestions & sanitizeLinkedPrompt (Golden parity)
// ---------------------------------------------------------------------------

test('PromptSuggestion: parsePromptSuggestion and parsePromptSuggestionEvent handle wire frames and envelopes', () => {
  assert.equal(PromptSuggestion.PROMPT_SUGGESTION_SUBSCRIBE_METHOD, 'orchestration.subscribePromptSuggestion');
  assert.equal(PromptSuggestion.parsePromptSuggestion(null), null);
  assert.equal(PromptSuggestion.parsePromptSuggestion(undefined), null);
  assert.equal(PromptSuggestion.parsePromptSuggestion({ runId: '', text: 'hi' }), null);
  assert.equal(PromptSuggestion.parsePromptSuggestion({ runId: 'r1', text: '   ' }), null);
  assert.deepEqual(
    PromptSuggestion.parsePromptSuggestion({ runId: 'run-42', text: '  Run unit tests  ' }),
    { runId: 'run-42', text: 'Run unit tests' }
  );

  // Raw wire stream chunks (OrchestrationV2PromptSuggestion = null | { runId, text })
  assert.deepEqual(PromptSuggestion.parsePromptSuggestionEvent(null), {
    valid: true, suggestion: null, threadId: ''
  });
  assert.deepEqual(PromptSuggestion.parsePromptSuggestionEvent({ runId: 'r1', text: 'Continue refactor' }), {
    valid: true, suggestion: { runId: 'r1', text: 'Continue refactor' }, threadId: ''
  });
  // Empty text on valid runId clears suggestion
  assert.deepEqual(PromptSuggestion.parsePromptSuggestionEvent({ runId: 'r1', text: '   ' }), {
    valid: true, suggestion: null, threadId: ''
  });
  // Enveloped stream events with threadId
  assert.deepEqual(
    PromptSuggestion.parsePromptSuggestionEvent({
      threadId: 'thr-9',
      suggestion: { runId: 'r2', text: 'Add regression test' }
    }),
    {
      valid: true,
      suggestion: { runId: 'r2', text: 'Add regression test' },
      threadId: 'thr-9'
    }
  );
  assert.deepEqual(
    PromptSuggestion.parsePromptSuggestionEvent({ threadId: 'thr-9', suggestion: null }),
    { valid: true, suggestion: null, threadId: 'thr-9' }
  );
  assert.deepEqual(
    PromptSuggestion.parsePromptSuggestionEvent({ value: { runId: 'r3', text: 'Open PR' } }),
    { valid: true, suggestion: { runId: 'r3', text: 'Open PR' }, threadId: '' }
  );
  // Malformed payloads are rejected cleanly
  assert.equal(PromptSuggestion.parsePromptSuggestionEvent(undefined).valid, false);
  assert.equal(PromptSuggestion.parsePromptSuggestionEvent('oops').valid, false);
  assert.equal(PromptSuggestion.parsePromptSuggestionEvent({ runId: 123, text: 'bad' }).valid, false);
  assert.equal(PromptSuggestion.parsePromptSuggestionEvent({ unrelated: true }).valid, false);
});

test('PromptSuggestion: shouldSubscribePromptSuggestion enforces enabled !== false, foreground, ready, and valid threadId', () => {
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(undefined, true, true, 'thr-1'), true);
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(true, true, true, 'thr-1'), true);
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(false, true, true, 'thr-1'), false);
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(true, false, true, 'thr-1'), false);
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(true, true, false, 'thr-1'), false);
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(true, true, true, ''), false);
  assert.equal(PromptSuggestion.shouldSubscribePromptSuggestion(true, true, true, '   '), false);

  assert.equal(PromptSuggestion.extractThreadIdFromScopeKey('loc-1:thr-42'), 'thr-42');
  assert.equal(PromptSuggestion.extractThreadIdFromScopeKey('loc-1:thr-42:3'), 'thr-42');
  assert.equal(PromptSuggestion.extractThreadIdFromScopeKey('env-a\u0000thr-99'), 'thr-99');
  assert.equal(PromptSuggestion.extractThreadIdFromScopeKey('thr-bare'), 'thr-bare');
  assert.equal(PromptSuggestion.extractThreadIdFromScopeKey(''), '');
});

test('PromptSuggestion: sanitizeLinkedPrompt matches upstream packages/shared/src/promptLinks.ts exactly', () => {
  // Normal text & line ending normalization (\r\n, \r, \u2028, \u2029 -> \n)
  // Matches upstream trimMessageText: multiline non-slash prompts preserve leading indentation while trimming trailing whitespace.
  assert.deepEqual(
    PromptSuggestion.sanitizeLinkedPrompt('  line1\r\nline2\rline3\u2028line4\u2029line5  '),
    { text: '  line1\nline2\nline3\nline4\nline5', hiddenCharacters: 0 }
  );
  assert.deepEqual(
    PromptSuggestion.sanitizeLinkedPrompt('  /review\r\nline2  '),
    { text: '/review\nline2', hiddenCharacters: 0 }
  );

  // Strips zero-width, bidi overrides, control chars, Hangul filler, and Unicode tag block (E0000-E0FFF)
  const injected = 'Review PR\u200B\u202E\u0000\uFEFF\u3164\u{E0001}\u{E0061} safely';
  assert.deepEqual(PromptSuggestion.sanitizeLinkedPrompt(injected), {
    text: 'Review PR safely',
    hiddenCharacters: 7
  });

  // Preserves valid emoji ZWJ sequences (e.g. family emoji, heart-with-VS16 ZWJ)
  const familyEmoji = 'Ship it \u{1F468}\u200D\u{1F469}\u200D\u{1F467} \u{1F469}\u200D\u2764\uFE0F\u200D\u{1F469}';
  assert.deepEqual(PromptSuggestion.sanitizeLinkedPrompt(familyEmoji), {
    text: familyEmoji,
    hiddenCharacters: 0
  });

  // Strips non-emoji ZWJ and leading/trailing ZWJ, counting each as hidden
  assert.deepEqual(PromptSuggestion.sanitizeLinkedPrompt('\u200Da\u200Db\u200D'), {
    text: 'ab',
    hiddenCharacters: 3
  });

  // Consecutive ZWJs between emojis are NOT kept (neighbor is ZWJ, not emoji part)
  assert.deepEqual(PromptSuggestion.sanitizeLinkedPrompt('\u{1F468}\u200D\u200D\u{1F469}'), {
    text: '\u{1F468}\u{1F469}',
    hiddenCharacters: 2
  });

  // Preserves tabs and newlines inside prompt
  assert.deepEqual(PromptSuggestion.sanitizeLinkedPrompt('a\tb\nc'), {
    text: 'a\tb\nc',
    hiddenCharacters: 0
  });

  // Validation: prompt-only-hidden and prompt-too-long
  assert.deepEqual(PromptSuggestion.validateLinkedPrompt('  \u200B\u{E0020}  '), {
    ok: false, value: null, error: 'prompt-only-hidden'
  });
  assert.deepEqual(PromptSuggestion.validateLinkedPrompt('x'.repeat(8001)), {
    ok: false, value: null, error: 'prompt-too-long'
  });
  assert.deepEqual(PromptSuggestion.validateLinkedPrompt('   '), {
    ok: true, value: null
  });
});

test('PromptSuggestionBar: lifecycle subscribes/unsubscribes cleanly, rejects stale events, accepts & dismisses by runId', async () => {
  const { PromptSuggestionBar } = await loadPromptSuggestionBarClass();

  const subs = [];
  const accepted = [];
  let dismissedCount = 0;

  const bar = new PromptSuggestionBar();
  bar.foreground = true;
  bar.ready = true;
  bar.suggestionsEnabled = true;
  bar.threadScopeKey = 'loc-1:thr-1';
  bar.subscribe = (threadId, onUpdate) => {
    const entry = { threadId, onUpdate, unsubscribed: false };
    subs.push(entry);
    return () => {
      entry.unsubscribed = true;
    };
  };
  bar.onAccept = (text) => accepted.push(text);
  bar.onDismiss = () => { dismissedCount += 1; };

  // 1. Mount subscribes once for thr-1
  bar.aboutToAppear();
  assert.equal(subs.length, 1);
  assert.equal(subs[0].threadId, 'thr-1');
  assert.equal(bar.isSubscribed(), true);

  // Deliver suggestion
  subs[0].onUpdate({ runId: 'run-1', text: 'Write tests for edge cases' });
  assert.deepEqual(bar.visibleSuggestion(), { runId: 'run-1', text: 'Write tests for edge cases' });

  // Cross-thread event on same callback is rejected
  subs[0].onUpdate({ threadId: 'thr-other', suggestion: { runId: 'run-x', text: 'Wrong thread' } });
  assert.deepEqual(bar.visibleSuggestion(), { runId: 'run-1', text: 'Write tests for edge cases' });

  // 2. Dismiss hides run-1 cleanly; re-emitting same runId stays hidden, new runId shows
  bar.dismissSuggestion();
  assert.equal(dismissedCount, 1);
  assert.equal(bar.visibleSuggestion(), null);
  subs[0].onUpdate({ runId: 'run-1', text: 'Write tests for edge cases' });
  assert.equal(bar.visibleSuggestion(), null);
  subs[0].onUpdate({ runId: 'run-2', text: 'Run linter next' });
  assert.deepEqual(bar.visibleSuggestion(), { runId: 'run-2', text: 'Run linter next' });

  // 3. Background unsubscribes cleanly and drops stale callbacks
  bar.foreground = false;
  bar.onSubscriptionDepsChanged();
  assert.equal(subs[0].unsubscribed, true);
  assert.equal(bar.isSubscribed(), false);
  assert.equal(bar.visibleSuggestion(), null);
  subs[0].onUpdate({ runId: 'run-stale', text: 'Stale while backgrounded' });
  assert.equal(bar.visibleSuggestion(), null);

  // 4. Return to foreground re-subscribes; previously dismissed run-1 still stays hidden on same thread
  bar.foreground = true;
  bar.onSubscriptionDepsChanged();
  assert.equal(subs.length, 2);
  assert.equal(subs[1].threadId, 'thr-1');
  subs[1].onUpdate({ runId: 'run-1', text: 'Write tests for edge cases' });
  assert.equal(bar.visibleSuggestion(), null);
  subs[1].onUpdate({ runId: 'run-3', text: 'Summarize diff' });
  assert.deepEqual(bar.visibleSuggestion(), { runId: 'run-3', text: 'Summarize diff' });

  // 5. Thread switch unsubscribes old thread, resets dismissedRunId, rejects stale callback from old sub
  const oldSub = subs[1];
  bar.threadScopeKey = 'loc-1:thr-2';
  bar.onSubscriptionDepsChanged();
  assert.equal(oldSub.unsubscribed, true);
  assert.equal(subs.length, 3);
  assert.equal(subs[2].threadId, 'thr-2');
  assert.equal(bar.visibleSuggestion(), null);
  oldSub.onUpdate({ runId: 'run-99', text: 'Leaked from thr-1' });
  assert.equal(bar.visibleSuggestion(), null);

  // Accept inserts suggestion text and clears chip
  subs[2].onUpdate({ runId: 'run-1', text: 'Check build logs' });
  assert.deepEqual(bar.visibleSuggestion(), { runId: 'run-1', text: 'Check build logs' });
  bar.acceptSuggestion();
  assert.deepEqual(accepted, ['Check build logs']);
  assert.equal(bar.visibleSuggestion(), null);

  // 6. Disable unsubscribes immediately; does not resubscribe while disabled
  bar.suggestionsEnabled = false;
  bar.onSubscriptionDepsChanged();
  assert.equal(subs[2].unsubscribed, true);
  assert.equal(bar.isSubscribed(), false);

  // 7. Re-enable and unmount tears down cleanly
  bar.suggestionsEnabled = true;
  bar.onSubscriptionDepsChanged();
  assert.equal(subs.length, 4);
  assert.equal(subs[3].unsubscribed, false);
  bar.aboutToDisappear();
  assert.equal(subs[3].unsubscribed, true);
  assert.equal(bar.isSubscribed(), false);
  subs[3].onUpdate({ runId: 'run-after-unmount', text: 'Ignored' });
  assert.equal(bar.visibleSuggestion(), null);
});

test('PromptSuggestionBar: accepted/dismissed suggestion stays hidden across reconnect, remount, and running turns', async () => {
  PromptSuggestion.clearDismissedPromptSuggestions();
  const { PromptSuggestionBar } = await loadPromptSuggestionBarClass();

  const subs = [];
  const makeBar = () => {
    const bar = new PromptSuggestionBar();
    bar.foreground = true;
    bar.ready = true;
    bar.suggestionsEnabled = true;
    bar.threadId = 'thr-10';
    bar.threadScopeKey = 'loc-1:thr-10:loc-1:1:true:true:true';
    bar.subscribe = (threadId, onUpdate) => {
      const entry = { threadId, onUpdate, unsubscribed: false };
      subs.push(entry);
      return () => { entry.unsubscribed = true; };
    };
    return bar;
  };

  const bar = makeBar();
  bar.aboutToAppear();
  subs[0].onUpdate({ runId: 'run-1', text: '加上创建人、修改人、删除标记这三个字段' });
  assert.deepEqual(bar.visibleSuggestion(), { runId: 'run-1', text: '加上创建人、修改人、删除标记这三个字段' });

  // User selects/accepts the suggestion
  bar.acceptSuggestion();
  assert.equal(bar.visibleSuggestion(), null);

  // Reconnect bumps scheduledConnectionKey suffix on same thread -> must NOT resurrect run-1
  bar.threadScopeKey = 'loc-1:thr-10:loc-1:2:true:true:true';
  bar.onSubscriptionDepsChanged();
  assert.equal(subs.length, 2);
  subs[1].onUpdate({ runId: 'run-1', text: '加上创建人、修改人、删除标记这三个字段' });
  assert.equal(bar.visibleSuggestion(), null);

  // Remounting the bar on the same thread must STILL keep run-1 hidden
  bar.aboutToDisappear();
  const remounted = makeBar();
  remounted.aboutToAppear();
  subs[2].onUpdate({ runId: 'run-1', text: '加上创建人、修改人、删除标记这三个字段' });
  assert.equal(remounted.visibleSuggestion(), null);

  // A new completed run's suggestion shows up once the thread is idle and eligibleRunId matches
  const runningEligibility = PromptSuggestion.resolvePromptSuggestionRunEligibility(
    [{ id: 'run-1', status: 'completed' }, { id: 'run-2', status: 'running' }],
    'run-2',
    'running',
    true
  );
  assert.equal(runningEligibility.hasRunState, true);
  assert.equal(runningEligibility.completed, false);
  remounted.hasRunState = runningEligibility.hasRunState;
  remounted.latestRunCompleted = runningEligibility.completed;
  remounted.eligibleRunId = runningEligibility.eligibleRunId;
  subs[2].onUpdate({ runId: 'run-2', text: '下一步检查单测' });
  assert.equal(remounted.visibleSuggestion(), null);

  // Suppressed while draft has text or busy, even after run-2 completes
  const completedEligibility = PromptSuggestion.resolvePromptSuggestionRunEligibility(
    [{ id: 'run-1', status: 'completed' }, { id: 'run-2', status: 'completed' }],
    'run-2',
    'idle',
    true
  );
  assert.deepEqual(completedEligibility, { hasRunState: true, completed: true, eligibleRunId: 'run-2' });
  remounted.latestRunCompleted = completedEligibility.completed;
  remounted.eligibleRunId = completedEligibility.eligibleRunId;
  remounted.suppressed = true;
  assert.equal(remounted.visibleSuggestion(), null);

  // Once composer is empty & idle, run-2 suggestion appears, while stale run-1 would still be rejected
  remounted.suppressed = false;
  assert.deepEqual(remounted.visibleSuggestion(), { runId: 'run-2', text: '下一步检查单测' });
  subs[2].onUpdate({ runId: 'run-0', text: 'Stale earlier run' });
  assert.equal(remounted.visibleSuggestion(), null);
  remounted.aboutToDisappear();
  PromptSuggestion.clearDismissedPromptSuggestions();
});

// ---------------------------------------------------------------------------
// 2. Composer Mentions: CJK punctuation boundaries, project priority, @skill:/@pr:
// ---------------------------------------------------------------------------

test('Mentions: detectInlineMentionTrigger supports CJK fullwidth & ASCII punctuation boundaries while rejecting emails', () => {
  const cjkSamples = ['，', '。', '！', '？', '；', '：', '（', '）', '【', '】', '《', '》', '“', '”', '‘', '’', '、'];
  for (const punct of cjkSamples) {
    const text = '你好' + punct + '@foo';
    const trigger = Mentions.detectInlineMentionTrigger(text, text.length);
    assert.deepEqual(trigger, {
      kind: 'mention',
      query: 'foo',
      rangeStart: 3,
      rangeEnd: 7
    }, 'Expected CJK boundary to trigger for ' + punct);
  }

  // Closing CJK punctuation after mention closes trigger
  assert.equal(Mentions.detectInlineMentionTrigger('你好（@foo）', 8), undefined);
  assert.deepEqual(Mentions.detectInlineMentionTrigger('你好（@foo）', 7), {
    kind: 'mention', query: 'foo', rangeStart: 3, rangeEnd: 7
  });
  assert.equal(Mentions.detectInlineMentionTrigger('你好，@foo，继续', 10), undefined);

  // ASCII punctuation boundaries
  assert.deepEqual(Mentions.detectInlineMentionTrigger('see(@src/app.ts', 15), {
    kind: 'mention', query: 'src/app.ts', rangeStart: 4, rangeEnd: 15
  });
  assert.deepEqual(Mentions.detectInlineMentionTrigger('Note:@skill:review', 18), {
    kind: 'mention', query: 'skill:review', rangeStart: 5, rangeEnd: 18
  });
  assert.deepEqual(Mentions.detectInlineMentionTrigger('查看【@pr:123】', 10), {
    kind: 'mention', query: 'pr:123', rangeStart: 3, rangeEnd: 10
  });

  // Emails, double-@, and scoped package paths still do NOT trigger
  assert.equal(Mentions.detectInlineMentionTrigger('联系 user@example.com 确认', 20), undefined);
  assert.equal(Mentions.detectInlineMentionTrigger('@@foo', 5), undefined);
  assert.equal(Mentions.detectInlineMentionTrigger('node_modules/@types/node', 24), undefined);
});

test('Mentions: exact current-project priority strictly ranks active project above sibling/secondary repos', () => {
  const entries = [
    { path: 'src/app.ts', kind: 'file', projectId: 'proj-sibling', repositoryName: 'sibling-repo' },
    { path: '../other-repo/src/app.ts', kind: 'file' },
    { path: 'src/utils/app-helper.ts', kind: 'file', projectId: 'proj-active', repositoryName: 'main-repo' },
    { path: 'src/app.ts', kind: 'file', projectId: 'proj-active', repositoryName: 'main-repo' }
  ];

  const ranked = Mentions.rankMentionFileEntries(entries, {
    currentProjectId: 'proj-active',
    query: 'app'
  });
  // Active project entries MUST come strictly before sibling/secondary entries,
  // even when sibling had an exact basename match earlier in input!
  assert.equal(ranked[0].projectId, 'proj-active');
  assert.equal(ranked[0].path, 'src/app.ts');
  assert.equal(ranked[1].projectId, 'proj-active');
  assert.equal(ranked[1].path, 'src/utils/app-helper.ts');
  assert.equal(Mentions.isMentionInCurrentProject(ranked[2], { currentProjectId: 'proj-active' }), false);
  assert.equal(Mentions.isMentionInCurrentProject(ranked[3], { currentProjectId: 'proj-active' }), false);

  // Path-prefix and secondaryRepoPrefixes support
  const multiRepoItems = Mentions.mentionFileItems(
    [
      { path: 'packages/sibling/index.ts', kind: 'file' },
      { path: 'entry/src/index.ts', kind: 'file' }
    ],
    10,
    { secondaryRepoPrefixes: ['packages/sibling'], query: 'index.ts' }
  );
  assert.equal(multiRepoItems[0].path, 'entry/src/index.ts');
  assert.equal(multiRepoItems[0].inCurrentProject, true);
  assert.equal(multiRepoItems[1].path, 'packages/sibling/index.ts');
  assert.equal(multiRepoItems[1].inCurrentProject, false);

  // Thread mention ranking also prioritizes currentProjectId strictly above other projects
  const baseThread = {
    localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac',
    providerInstanceId: 'codex', model: 'gpt-5', interactionMode: 'default', creationSource: 'mobile',
    branch: 'main', worktreePath: '', status: 'idle', activityRunStatus: '', activityRunStartedAt: '',
    blockedOnThreadWait: false, activeRunId: '', latestRunId: '', latestRunRequestedAt: '',
    latestRunStartedAt: '', latestRunCompletedAt: '', lastError: '', lastErrorClass: '',
    createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-25T10:00:00Z', archivedAt: '',
    settledOverride: '', settledAt: '', unsettledAt: '', snoozedUntil: '', snoozedAt: '',
    pinnedAt: '', pinOrderKey: '', activeOrderKey: '', autoSettleDisabledAt: '',
    latestUserMessageAt: '2026-11-25T10:00:00Z', latestUserAuthoredMessageAt: '2026-11-25T10:00:00Z',
    lastVisitedAt: '', pendingKind: '', pendingAt: '', pendingUserOnly: false,
    pendingGuestMessageCount: 0, hasActionableProposedPlan: false, titleRegenerationRequestId: '',
    titleRegenerationStartedAt: '', lineageRelationship: '', lineageParentThreadId: '',
    lineageSideChat: false, lineageWorkflowStep: false, delegatedFromEnvironmentId: '',
    delegatedFromThreadId: '', lastSnoozeWakeAt: '', pendingBackgroundTasks: [], goal: undefined, deletedAt: ''
  };
  const threadMatches = Mentions.matchMentionThreads({
    threads: [
      { ...baseThread, id: 't-other', projectId: 'proj-2', projectLabel: 'Other', label: 'auth', updatedAt: '2026-11-26T12:00:00Z' },
      { ...baseThread, id: 't-curr', projectId: 'proj-1', projectLabel: 'Main', label: 'fix auth token', updatedAt: '2026-11-25T12:00:00Z' }
    ],
    currentEnvironmentId: 'env-1',
    currentProjectId: 'proj-1',
    linkedEnvironmentLabels: {},
    excludeThreadId: '',
    query: 'auth'
  });
  assert.deepEqual(threadMatches.map((m) => m.threadId), ['t-curr', 't-other']);
  assert.equal(threadMatches[0].inCurrentProject, true);
  assert.equal(threadMatches[1].inCurrentProject, false);
});

test('Mentions: @skill: and @pr: prefix parsing, filtering, context serialization, and UI badges', async () => {
  assert.deepEqual(Mentions.parseMentionQuery('skill:code-review'), {
    category: 'skill', prefix: 'skill:', query: 'code-review', rawQuery: 'skill:code-review'
  });
  assert.deepEqual(Mentions.parseMentionQuery('pr:#42'), {
    category: 'pr', prefix: 'pr:', query: '#42', rawQuery: 'pr:#42'
  });
  assert.deepEqual(Mentions.parseMentionQuery('normal'), {
    category: 'all', prefix: '', query: 'normal', rawQuery: 'normal'
  });

  // Skills matching with explicit skill: prefix (including empty after colon)
  const skills = [
    { name: 'code-review', description: 'Review diff carefully', source: 'workspace' },
    { name: 'release-checklist', description: 'Verify release steps', source: 'global' }
  ];
  const allSkills = Mentions.matchMentionSkills(skills, 'skill:');
  assert.equal(allSkills.length, 2);
  assert.equal(allSkills[0].kind, 'skill');
  assert.equal(allSkills[0].skillName, 'code-review');

  const filteredSkills = Mentions.matchMentionSkills(skills, 'skill:rev');
  assert.deepEqual(filteredSkills.map((s) => s.skillName), ['code-review']);
  // pr: prefix must not match skills
  assert.deepEqual(Mentions.matchMentionSkills(skills, 'pr:42'), []);

  const skillCtx = Mentions.deterministicSkillContext('code-review');
  assert.equal(skillCtx.kind, 'skill');
  assert.equal(skillCtx.payload.name, 'code-review');
  assert.equal(Mentions.formatComposerSkillMention('code-review'), 'skill:code-review');

  // PR matching with @pr: prefix and current-project priority
  const prs = [
    { number: 123, title: 'Sync upstream phase 5', repository: 'org/other', state: 'open', projectId: 'proj-other' },
    { number: 1230, title: 'Fix mention boundary', repository: 'org/main', state: 'open', projectId: 'proj-main' },
    { number: 45, title: 'Merged PR', repository: 'org/main', state: 'merged', projectId: 'proj-main', url: 'https://github.com/org/main/pull/45' }
  ];
  const matchedPrs = Mentions.matchMentionPullRequests({
    pullRequests: prs,
    query: 'pr:123',
    currentProjectId: 'proj-main'
  });
  assert.deepEqual(matchedPrs.map((item) => item.prNumber), [1230, 123]);
  assert.equal(matchedPrs[0].kind, 'pr');
  assert.equal(matchedPrs[0].inCurrentProject, true);
  assert.equal(matchedPrs[1].inCurrentProject, false);

  const prCtx = Mentions.deterministicPullRequestContext(prs[2]);
  assert.equal(prCtx.kind, 'pull-request');
  assert.equal(prCtx.payload.number, 45);
  assert.equal(prCtx.payload.repository, 'org/main');
  assert.equal(Mentions.formatComposerPrMention(prs[2]), 'pr:org/main#45');

  // Verify popover & command panel source render @skill: / @pr: badges & tabs
  const popoverSrc = await readFile(new URL('../entry/src/main/ets/components/ComposerMentionPopover.ets', import.meta.url), 'utf8');
  const panelSrc = await readFile(new URL('../entry/src/main/ets/components/ComposerCommandPanel.ets', import.meta.url), 'utf8');
  assert.match(popoverSrc, /proj_icon_sparkles/);
  assert.match(popoverSrc, /ui_tab_pulls/);
  assert.match(popoverSrc, /StatusBadge/);
  assert.match(panelSrc, /MENTION_CATEGORY_TABS/);
  assert.match(panelSrc, /mentionSkills/);
  assert.match(panelSrc, /mentionPullRequests/);
});

// ---------------------------------------------------------------------------
// 3. Subagents Hierarchy Tree, parked state, counts, creation source, trusted shell
// ---------------------------------------------------------------------------

test('ThreadItems: orchestrationV2SubagentDisplayStatus matches exact upstream parked -> waiting rule', () => {
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'idle', parked: true }), 'waiting');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'idle', parked: false }), 'idle');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'idle' }), 'idle');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'running', parked: true }), 'running');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'completed', parked: true }), 'completed');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'waiting' }), 'waiting');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'failed' }), 'failed');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'cancelled' }), 'cancelled');
  assert.equal(ThreadItems.orchestrationV2SubagentDisplayStatus({ status: 'interrupted' }), 'interrupted');
});

test('ThreadItems: buildSubagentTree builds hierarchy, recursive counts, depth capping, cycles, parked, and creationSource', () => {
  const rawRecords = [
    { id: 'root-1', title: 'Coordinator', status: 'running', creationSource: 'workflow', childThreadId: 'thr-r1' },
    { id: 'child-1', title: 'Worker A', status: 'idle', parked: true, parentAgentId: 'root-1', origin: 'provider_native', childThreadId: 'thr-c1' },
    { id: 'grand-1', title: 'Helper 1', status: 'completed', parentThreadId: 'thr-c1', creationSource: 'tool' },
    { id: 'deep-3', title: 'Level 3', status: 'running', parentAgentId: 'grand-1', creationSource: 'delegate' },
    { id: 'deep-4', title: 'Level 4', status: 'completed', parentAgentId: 'deep-3', creationSource: 'manual' },
    { id: 'deep-5', title: 'Level 5 (capped)', status: 'failed', parentAgentId: 'deep-4', source: 'agent' }
  ];
  const parsed = ThreadItems.parseSubagentRecords(rawRecords);
  const tree = ThreadItems.buildSubagentTree(parsed, 4);

  assert.equal(tree.roots.length, 1);
  assert.equal(tree.flat.length, 6);
  assert.deepEqual(tree.flat.map((n) => n.id), ['root-1', 'child-1', 'grand-1', 'deep-3', 'deep-4', 'deep-5']);

  const root = tree.roots[0];
  assert.equal(root.depth, 0);
  assert.equal(root.cappedDepth, 0);
  assert.equal(root.directChildCount, 1);
  assert.equal(root.totalDescendantCount, 5);
  assert.equal(root.activeDescendantCount, 2); // child-1 (parked -> waiting) + deep-3 (running)
  assert.equal(root.creationSourceLabel, '工作流');

  const child = root.children[0];
  assert.equal(child.status, 'idle');
  assert.equal(child.parked, true);
  assert.equal(child.displayStatus, 'waiting');
  assert.equal(child.creationSourceLabel, 'Provider 原生');
  assert.equal(child.totalDescendantCount, 4);

  const deep5 = tree.flat[5];
  assert.equal(deep5.depth, 5);
  assert.equal(deep5.cappedDepth, 4); // capped at maxDepth = 4
  assert.equal(deep5.creationSourceLabel, '智能体');

  assert.deepEqual(tree.counts, {
    total: 6,
    active: 3, // root-1 (running) + child-1 (waiting) + deep-3 (running)
    running: 2,
    waiting: 1,
    parked: 1,
    idle: 0,
    completed: 2,
    failed: 1
  });

  // Cycle protection: A -> B -> A must not loop infinitely
  const cyclicTree = ThreadItems.buildSubagentTree([
    { id: 'a', title: 'A', status: 'running', parentAgentId: 'b' },
    { id: 'b', title: 'B', status: 'running', parentAgentId: 'a' }
  ]);
  assert.equal(cyclicTree.flat.length, 2);
  assert.equal(cyclicTree.roots.length, 1);
});

test('ThreadAgentsPanel: merges rawSubagents parked/hierarchy/creationSource into resolvedTree', async () => {
  const { ThreadAgentsPanel, source } = await loadThreadAgentsPanelClass();
  const panel = new ThreadAgentsPanel();
  panel.subagents = [
    {
      id: 'a-root', title: 'Planner', status: 'running', origin: 'app_owned', driver: 'claudeAgent',
      childThreadId: 't-root', remoteThreadId: '', remoteEnvironmentId: '', remoteLabel: '',
      detail: '', canStop: true, pendingKind: '', runId: 'r1', startedAt: '', completedAt: '', updatedAt: '', isWorkflow: false
    },
    {
      id: 'a-parked', title: 'Swarm Worker', status: 'idle', origin: 'provider_native', driver: 'antigravity',
      childThreadId: 't-worker', remoteThreadId: '', remoteEnvironmentId: '', remoteLabel: '',
      detail: '', canStop: false, pendingKind: '', runId: 'r1', startedAt: '', completedAt: '', updatedAt: '', isWorkflow: false
    }
  ];
  panel.rawSubagents = [
    { id: 'a-root', status: 'running', creationSource: 'workflow' },
    { id: 'a-parked', status: 'idle', parked: true, parentAgentId: 'a-root', creationSource: 'delegate' }
  ];

  const tree = panel.resolvedTree();
  assert.equal(tree.roots.length, 1);
  assert.equal(tree.flat[0].id, 'a-root');
  assert.equal(tree.flat[0].totalDescendantCount, 1);
  assert.equal(tree.flat[1].id, 'a-parked');
  assert.equal(tree.flat[1].depth, 1);
  assert.equal(tree.flat[1].displayStatus, 'waiting');
  assert.equal(tree.flat[1].parked, true);
  assert.equal(tree.flat[1].creationSourceLabel, '委派');

  // Verify zero Circle().fill or Circle().stroke in ThreadAgentsPanel.ets
  assert.doesNotMatch(source, /Circle\s*\(\s*\)\s*\.\s*(fill|stroke)/);
});

test('ThreadItems: parseTrustedShellCommand and activitySummary expose trusted Shell command display metadata without altering untrusted commands', () => {
  // Untrusted command preserves exact 6-key ActivitySummary
  const untrustedLine = ThreadItems.activityLines([
    { id: 'c-plain', type: 'command_execution', status: 'completed', exitCode: 0, input: 'git status' }
  ])[0];
  assert.equal(untrustedLine.trusted, undefined);
  assert.deepEqual(ThreadItems.activitySummary(untrustedLine), {
    icon: 'cmd',
    title: 'git status',
    badge: 'exit 0',
    badgeTone: 'success',
    additions: '',
    deletions: ''
  });

  // Trusted command with nested trust metadata
  const trustedItem = {
    id: 'c-trust',
    type: 'command_execution',
    status: 'completed',
    exitCode: 0,
    input: 'npm test -- --run',
    displayLabel: 'Run unit tests',
    trust: {
      trusted: true,
      scope: 'workspace',
      rule: 'npm test *'
    }
  };
  const parsedTrust = ThreadItems.parseTrustedShellCommand(trustedItem);
  assert.deepEqual(parsedTrust, {
    trusted: true,
    command: 'npm test -- --run',
    displayLabel: 'Run unit tests',
    trustScope: 'workspace',
    trustBadge: '工作区信任',
    trustRule: 'npm test *',
    trustSummary: '工作区信任 · npm test *'
  });
  assert.equal(ThreadItems.formatTrustedShellCommandDisplay(trustedItem), 'Run unit tests · 工作区信任');

  const trustedLine = ThreadItems.activityLines([trustedItem])[0];
  assert.equal(trustedLine.trusted, true);
  assert.equal(trustedLine.trustLabel, '工作区信任');
  assert.equal(trustedLine.trustRule, 'npm test *');
  const trustedSummary = ThreadItems.activitySummary(trustedLine);
  assert.equal(trustedSummary.title, 'Run unit tests');
  assert.equal(trustedSummary.trusted, true);
  assert.equal(trustedSummary.trustBadge, '工作区信任');
  assert.equal(trustedSummary.trustRule, 'npm test *');

  // Top-level boolean trusted + scope variants
  const alwaysTrusted = ThreadItems.parseTrustedShellCommand({
    type: 'command_execution',
    input: 'ls -la',
    trusted: true,
    trustScope: 'always'
  });
  assert.equal(alwaysTrusted.trusted, true);
  assert.equal(alwaysTrusted.trustBadge, '始终信任');
});

// ---------------------------------------------------------------------------
// 4. Search `near` 256-char clamp + Snippet Highlight + SideThread Fork Provenance
// ---------------------------------------------------------------------------

test('Projects: buildThreadSearchNear clamps to 256 chars surrogate-safely, highlights snippets, and resolves jump targets', () => {
  const longBefore = 'A'.repeat(100) + 'B'.repeat(256);
  const longAfter = 'C'.repeat(256) + 'D'.repeat(100);
  const near = Projects.buildThreadSearchNear(longBefore, longAfter);
  assert.equal(near.before.length, 256);
  assert.equal(near.before, 'B'.repeat(256)); // keeps tail closest to hit!
  assert.equal(near.after.length, 256);
  assert.equal(near.after, 'C'.repeat(256)); // keeps head closest to hit!
  assert.equal(Projects.isValidThreadSearchNear(near), true);
  assert.equal(Projects.isValidThreadSearchNear({ before: 'x'.repeat(257), after: '' }), false);
  assert.equal(Projects.isValidThreadSearchNear({ before: '', after: 'y'.repeat(257) }), false);

  // Surrogate pair boundary safety: never leave lone surrogate at clamp edge
  const emoji = '\u{1F680}'; // 2 UTF-16 code units
  const surrogateAfter = 'x'.repeat(255) + emoji + 'tail';
  const clampedSurrogate = Projects.buildThreadSearchNear('head' + emoji + 'y'.repeat(255), surrogateAfter);
  assert.ok(clampedSurrogate.before.length <= 256);
  assert.ok(clampedSurrogate.after.length <= 256);
  assert.equal(clampedSurrogate.after, 'x'.repeat(255));
  assert.equal(clampedSurrogate.before, 'y'.repeat(255));

  // Snippet highlight segments (phrase match + CJK + multi-token fallback)
  assert.deepEqual(Projects.buildSearchSnippetSegments('Hello World hello', 'hello'), [
    { text: 'Hello', highlighted: true },
    { text: ' World ', highlighted: false },
    { text: 'hello', highlighted: true }
  ]);
  assert.deepEqual(Projects.buildSearchSnippetSegments('修复登录态续期问题', '登录态'), [
    { text: '修复', highlighted: false },
    { text: '登录态', highlighted: true },
    { text: '续期问题', highlighted: false }
  ]);
  const multiToken = Projects.buildSearchSnippetSegments('login error: timeout reached', 'login timeout');
  assert.deepEqual(multiToken, [
    { text: 'login', highlighted: true },
    { text: ' error: ', highlighted: false },
    { text: 'timeout', highlighted: true },
    { text: ' reached', highlighted: false }
  ]);

  // Historical message jump target & OrchestrationV2SearchThreadInput builder
  const target = Projects.resolveHistoricalMessageJumpTarget(
    {
      threadId: 'thr-hist',
      entryId: 'msg-88',
      occurrence: 1,
      snippet: 'prefix alpha middle alpha suffix'
    },
    'alpha'
  );
  assert.deepEqual(target, {
    threadId: 'thr-hist',
    entryId: 'msg-88',
    messageId: 'msg-88',
    occurrence: 1,
    query: 'alpha',
    snippet: 'prefix alpha middle alpha suffix',
    near: { before: 'prefix alpha middle ', after: ' suffix' }
  });

  const rpcPayload = Projects.buildThreadSearchInput('thr-hist', 'alpha', target);
  assert.deepEqual(rpcPayload, {
    threadId: 'thr-hist',
    query: 'alpha',
    start: {
      entryId: 'msg-88',
      occurrence: 1,
      near: { before: 'prefix alpha middle ', after: ' suffix' }
    }
  });
});

test('SideThread & SideThreadPanel: parses upstream forkedFrom variants and triggers onOpenForkSource', async () => {
  const knownThreads = [
    { id: 'thr-parent', label: '主线重构会话' }
  ];

  // Variant 1: run fork
  const runFork = SideThread.parseForkedFrom(
    { type: 'run', threadId: 'thr-parent', runId: 'run-77', messageId: 'msg-12', environmentId: 'env-1', environmentLabel: 'Mac Studio' },
    { knownThreads }
  );
  assert.equal(runFork.kind, 'run');
  assert.equal(runFork.sourceThreadId, 'thr-parent');
  assert.equal(runFork.sourceThreadTitle, '主线重构会话');
  assert.equal(runFork.sourceRunId, 'run-77');
  assert.equal(runFork.sourceMessageId, 'msg-12');
  assert.equal(runFork.sourceEnvironmentLabel, 'Mac Studio');
  assert.equal(runFork.canOpenSource, true);
  assert.equal(runFork.label, '分支自「主线重构会话」');
  assert.match(runFork.detail, /Mac Studio/);

  // Variant 2: node fork
  const nodeFork = SideThread.parseForkedFrom({ type: 'node', nodeId: 'node-abc' });
  assert.equal(nodeFork.kind, 'node');
  assert.equal(nodeFork.sourceNodeId, 'node-abc');
  assert.equal(nodeFork.canOpenSource, false);

  // Variant 3: provider_thread fork with lineage fallback
  const ptFork = SideThread.parseThreadForkProvenance(
    {
      id: 'thr-forked',
      lineage: { parentThreadId: 'thr-parent', relationshipToParent: 'fork' },
      forkedFrom: { type: 'provider_thread', providerThreadId: 'pt-99', providerTurnId: 'turn-5' }
    },
    knownThreads,
    'env-1',
    'Mac Studio'
  );
  assert.equal(ptFork.kind, 'provider_thread');
  assert.equal(ptFork.sourceThreadId, 'thr-parent');
  assert.equal(ptFork.sourceThreadTitle, '主线重构会话');
  assert.equal(ptFork.sourceProviderThreadId, 'pt-99');
  assert.equal(ptFork.sourceProviderTurnId, 'turn-5');
  assert.equal(ptFork.canOpenSource, true);

  // SideThreadPanel populates forkProvenance from stream snapshot and fires onOpenForkSource
  const { SideThreadPanel, source } = await loadSideThreadPanelClass();
  const openedSources = [];
  let streamFrameHandler = null;
  const panel = new SideThreadPanel();
  panel.target = {
    kind: 'side-chat',
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac Studio',
    threadId: 'thr-side-fork',
    title: '分支侧聊'
  };
  panel.ownerReady = true;
  panel.ownerClient = {
    ready: true,
    shell: { projects: [], threads: knownThreads },
    generationValue: () => 1,
    threadCwd: () => '/repo',
    threadReadOnlyReason: () => '',
    subscribeSideThread: (_tid, onFrame) => {
      streamFrameHandler = onFrame;
      return () => {};
    }
  };
  panel.onOpenForkSource = (tid) => openedSources.push(tid);
  panel.aboutToAppear();

  streamFrameHandler({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: {
        id: 'thr-side-fork',
        title: '分支侧聊',
        forkedFrom: { type: 'run', threadId: 'thr-parent', runId: 'run-77' }
      },
      messages: [],
      turnItems: [],
      runs: []
    }
  });

  assert.ok(panel.forkProvenance);
  assert.equal(panel.forkProvenance.sourceThreadId, 'thr-parent');
  assert.equal(panel.forkProvenance.label, '分支自「主线重构会话」');
  panel.openForkSource();
  assert.deepEqual(openedSources, ['thr-parent']);
  assert.match(source, /side-thread-fork-provenance/);
  assert.match(source, /onOpenForkSource/);
});

// ---------------------------------------------------------------------------
// 5. Strict ArkTS & API 20 Static Audit across all owned files
// ---------------------------------------------------------------------------

test('Static ArkTS & API 20 audit: zero forbidden syntax or Circle().fill/stroke across owned files', async () => {
  const ownedFiles = [
    '../entry/src/main/ets/protocol/PromptSuggestion.ts',
    '../entry/src/main/ets/components/PromptSuggestionBar.ets',
    '../entry/src/main/ets/protocol/Mentions.ts',
    '../entry/src/main/ets/components/ComposerMentionPopover.ets',
    '../entry/src/main/ets/components/ComposerCommandPanel.ets',
    '../entry/src/main/ets/protocol/ThreadItems.ts',
    '../entry/src/main/ets/protocol/SideThread.ts',
    '../entry/src/main/ets/components/ThreadAgentsPanel.ets',
    '../entry/src/main/ets/components/SideThreadPanel.ets',
    '../entry/src/main/ets/protocol/Projects.ts'
  ];
  for (const rel of ownedFiles) {
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /Circle\s*\(\s*\)\s*\.\s*(fill|stroke)/, rel + ' must not use Circle().fill/stroke');
    assert.doesNotMatch(src, /\bprivate\s+@Builder\b/, rel + ' must not use private @Builder');
    assert.doesNotMatch(src, /:\s*(any|unknown)\b/, rel + ' must not use any or unknown');
    assert.doesNotMatch(src, /\bnew\s+Weak(Map|Set)\b/, rel + ' must not use WeakMap/WeakSet');
  }
});
