import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, projectsUrl } from './load-core.mjs';

const powerPolicySource = await readFile(
  new URL('../entry/src/main/ets/protocol/PowerPolicy.ts', import.meta.url),
  'utf8'
);
const policy = await import(data(compile(powerPolicySource)));
const wireSource = await readFile(
  new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url),
  'utf8'
);
const wire = await import(data(compile(wireSource)));

test('PowerPolicy exports exact constants matching #36507 and Spike B parameters', () => {
  assert.equal(policy.HEARTBEAT_INTERVAL_MS, 10000);
  assert.equal(policy.HEARTBEAT_TIMEOUT_MS, 15000);
  assert.equal(policy.HEARTBEAT_PING_SUPPRESS_MS, 5000);
  assert.equal(policy.HEARTBEAT_FREEZE_GAP_MS, 20000);
  assert.equal(policy.HEARTBEAT_RESUME_GRACE_MS, 5000);

  assert.equal(policy.LONG_BACKGROUND_AFTER_MS, 10000);
  assert.equal(policy.UNFREEZE_BACKGROUND_THRESHOLD_MS, 2500);
  assert.equal(policy.UNFREEZE_SETTLE_DELAY_MS, 150);
  assert.equal(policy.MAX_CONCURRENT_WAKEUPS, 2);
  assert.equal(policy.RETRY_BACKOFF_MAX_MS, 120000);

  assert.equal(policy.CLOUD_REFRESH_MIN_INTERVAL_MS, 60000);
  assert.equal(policy.CLOUD_RENEWAL_LEAD_MS, 30000);
  assert.equal(policy.CLOUD_RENEWAL_MIN_DELAY_MS, 5000);
  assert.equal(policy.CLOUD_RENEWAL_UNKNOWN_EXPIRY_MS, 30000);
  assert.equal(policy.CLOUD_RENEWAL_FAILURE_BASE_MS, 30000);
  assert.equal(policy.CLOUD_RENEWAL_FAILURE_MAX_MS, 300000);
});

test('heartbeat scheduler suppresses redundant pings after inbound traffic and never false-timeouts before an unanswered ping', () => {
  let state = policy.createHeartbeatState(1000);
  assert.deepEqual(state, { lastInboundAt: 1000, lastTickAt: 1000, awaitingPong: false, freezeGraceUsed: false });

  // Inbound frame at t=7000; tick at t=11000 sees 4000ms < 5000ms -> suppressed noop
  state = policy.recordHeartbeatInbound(state, 7000);
  assert.equal(state.awaitingPong, false);
  let step = policy.stepHeartbeat(state, 11000);
  assert.equal(step.action, 'noop');
  assert.equal(step.freezeRecovered, false);
  assert.equal(step.state.awaitingPong, false);
  assert.equal(step.state.lastTickAt, 11000);

  // Even if next tick fires late at t=22500 (15500ms > 15000ms since lastInboundAt),
  // awaitingPong is still false so it MUST ping first instead of timing out!
  step = policy.stepHeartbeat(step.state, 22500);
  assert.equal(step.action, 'ping');
  assert.equal(step.freezeRecovered, false);
  assert.equal(step.state.awaitingPong, true);
  assert.equal(step.state.lastTickAt, 22500);

  // No pong arrives; next tick at t=32500 sees awaitingPong === true and elapsed > 15000 -> timeout
  step = policy.stepHeartbeat(step.state, 32500);
  assert.equal(step.action, 'timeout');
  assert.equal(step.freezeRecovered, false);
  assert.equal(step.state.awaitingPong, true);
});

test('heartbeat scheduler handles exact boundaries and OS freeze gap recovery', () => {
  let state = policy.createHeartbeatState(0);

  // Exact 5000ms since inbound -> sends ping (suppression is strict < 5000)
  let step = policy.stepHeartbeat(state, 5000);
  assert.equal(step.action, 'ping');
  assert.equal(step.state.awaitingPong, true);

  // Exact 15000ms since inbound while awaitingPong -> still ping (timeout is strict > 15000)
  step = policy.stepHeartbeat(step.state, 15000);
  assert.equal(step.action, 'ping');
  assert.equal(step.state.awaitingPong, true);

  // 15001ms since inbound while awaitingPong -> timeout
  const timedOut = policy.stepHeartbeat(step.state, 15001);
  assert.equal(timedOut.action, 'timeout');

  // OS freeze gap (> 20000ms between ticks) clamps lastInboundAt to grant 5s resume grace and pings first
  const frozen = policy.stepHeartbeat(step.state, 50000);
  assert.equal(frozen.action, 'ping');
  assert.equal(frozen.freezeRecovered, true);
  assert.equal(frozen.state.awaitingPong, true);
  assert.equal(frozen.state.lastTickAt, 50000);
  assert.equal(frozen.state.lastInboundAt, 40000); // 50000 - (15000 - 5000)

  // If no pong arrives within grace, next tick at +10s times out
  const deadAfterFreeze = policy.stepHeartbeat(frozen.state, 60000);
  assert.equal(deadAfterFreeze.action, 'timeout');

  // If pong arrives within grace at t=56000, tick at t=60000 suppresses ping cleanly
  const aliveState = policy.recordHeartbeatInbound(frozen.state, 56000);
  const aliveStep = policy.stepHeartbeat(aliveState, 60000);
  assert.equal(aliveStep.action, 'noop');
  assert.equal(aliveStep.state.awaitingPong, false);
});

test('foreground wakeup classification and unfreeze settle delay follow Spike B timings', () => {
  assert.equal(policy.classifyForegroundWakeup(0, 50000), 'skip');
  assert.equal(policy.classifyForegroundWakeup(-10, 50000), 'skip');
  assert.equal(policy.classifyForegroundWakeup(50000, 50000), 'probe');
  assert.equal(policy.classifyForegroundWakeup(40001, 50000), 'probe');
  assert.equal(policy.classifyForegroundWakeup(40000, 50000), 'long');
  assert.equal(policy.classifyForegroundWakeup(10000, 50000), 'long');

  assert.equal(policy.foregroundSettleDelayMs(0), 0);
  assert.equal(policy.foregroundSettleDelayMs(2499), 0);
  assert.equal(policy.foregroundSettleDelayMs(2500), 150);
  assert.equal(policy.foregroundSettleDelayMs(15000), 150);
});

test('planEnvironmentWakeups filters eligible entries, puts selected first, and dedupes', () => {
  const planned = policy.planEnvironmentWakeups([
    { localId: 'disabled', enabled: false, visible: true },
    { localId: 'deleting', enabled: true, deleting: true, visible: true },
    { localId: 'hidden', enabled: true, visible: false },
    { localId: 'bg-1', enabled: true, visible: true },
    { localId: 'active', enabled: true, visible: true },
    { localId: 'bg-1', enabled: true, visible: true },
    { localId: 'bg-2', enabled: true, visible: true },
    { localId: '', enabled: true, visible: true }
  ], 'active');
  assert.deepEqual(planned, ['active', 'bg-1', 'bg-2']);

  // Selected not eligible -> remaining stay in order
  const unselected = policy.planEnvironmentWakeups([
    { localId: 'a', enabled: true, visible: true },
    { localId: 'b', enabled: false, visible: true },
    { localId: 'c', enabled: true, visible: true }
  ], 'b');
  assert.deepEqual(unselected, ['a', 'c']);
});

test('runBoundedWakeups runs active first, enforces concurrency cap, dedupes, and isolates errors', async () => {
  const started = [];
  const finished = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let activeFinishedBeforeOthersStarted = false;

  await policy.runBoundedWakeups(['active', 'b1', 'b2', 'b1', 'b3', 'b4'], 2, async (id) => {
    started.push(id);
    if (id !== 'active' && !activeFinishedBeforeOthersStarted) {
      activeFinishedBeforeOthersStarted = finished.includes('active');
    }
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, id === 'active' ? 15 : 20));
    inFlight -= 1;
    finished.push(id);
    if (id === 'b2') throw new Error('boom');
  }, true);

  assert.equal(started[0], 'active');
  assert.equal(activeFinishedBeforeOthersStarted, true);
  assert.equal(maxInFlight, 2);
  assert.equal(started.length, 5); // deduped 'b1'
  assert.deepEqual(new Set(finished), new Set(['active', 'b1', 'b2', 'b3', 'b4']));

  // Error in active item still drains remaining items
  const ranAfterActiveError = [];
  await policy.runBoundedWakeups(['active', 'b1', 'b2'], 2, async (id) => {
    ranAfterActiveError.push(id);
    if (id === 'active') throw new Error('active failed');
  }, true);
  assert.deepEqual(ranAfterActiveError, ['active', 'b1', 'b2']);

  // activeFirst = false runs up to concurrency immediately
  let concurrentPeak = 0;
  let current = 0;
  await policy.runBoundedWakeups(['x', 'y', 'z'], 2, async () => {
    current += 1;
    concurrentPeak = Math.max(concurrentPeak, current);
    await new Promise((r) => setTimeout(r, 15));
    current -= 1;
  }, false);
  assert.equal(concurrentPeak, 2);
});

test('cloud foreground refresh cooldown, renewal backoff, and token expiry gating work accurately', () => {
  const base = 1000000;
  // Never refreshed -> always refresh
  assert.equal(policy.shouldRefreshCloudOnForeground(0, 0, false, base), true);
  assert.equal(policy.shouldRefreshCloudOnForeground(0, 1000, true, base), true);
  // Within 60s with environments -> skip
  assert.equal(policy.shouldRefreshCloudOnForeground(base, 2000, true, base + 5000), false);
  assert.equal(policy.shouldRefreshCloudOnForeground(base, 15000, true, base + 59999), false);
  // Within 60s without environments: skip brief switch, refresh after long background (>=10s)
  assert.equal(policy.shouldRefreshCloudOnForeground(base, 1000, false, base + 5000), false);
  assert.equal(policy.shouldRefreshCloudOnForeground(base, 10000, false, base + 15000), true);
  // At/after 60s -> refresh
  assert.equal(policy.shouldRefreshCloudOnForeground(base, 2000, true, base + 60000), true);

  // Cloud renewal delay
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 0, true), 0);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 3, true), 0);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 0, false), 90000);
  assert.equal(policy.cloudRenewalDelayMs(base + 20000, base, 0, false), 5000);
  assert.equal(policy.cloudRenewalDelayMs(0, base, 0, false), 30000);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 1, false), 30000);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 2, false), 60000);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 3, false), 120000);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 4, false), 240000);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 5, false), 300000);
  assert.equal(policy.cloudRenewalDelayMs(base + 120000, base, 50, false), 300000);

  // Cached token renewal gating (default lead = 35000ms)
  assert.equal(policy.shouldRenewCachedToken(0, base), true);
  assert.equal(policy.shouldRenewCachedToken(base + 35000, base), true);
  assert.equal(policy.shouldRenewCachedToken(base + 35001, base), false);
  assert.equal(policy.shouldRenewCachedToken(base + 10000, base, 5000), false);
  assert.equal(policy.shouldRenewCachedToken(base + 5000, base, 5000), true);
});

test('shouldHoldForegroundStream requires foreground, mounted, and ready', () => {
  for (const fg of [false, true]) {
    for (const mounted of [false, true]) {
      for (const ready of [false, true]) {
        assert.equal(
          policy.shouldHoldForegroundStream(fg, mounted, ready),
          fg && mounted && ready
        );
      }
    }
  }
});

test('repeated freeze-gap timer delays grant grace at most once until inbound traffic resumes', () => {
  const initial = policy.createHeartbeatState(0);
  assert.equal(initial.freezeGraceUsed, false);

  // Tick 1 at 21s (> 20s freeze gap, zero inbound): grants freeze grace once and sends ping.
  const tick1 = policy.stepHeartbeat(initial, 21000);
  assert.equal(tick1.action, 'ping');
  assert.equal(tick1.freezeRecovered, true);
  assert.equal(tick1.state.awaitingPong, true);
  assert.equal(tick1.state.freezeGraceUsed, true);

  // Tick 2 at 42s (another > 20s delay, still zero inbound): must NOT re-grant grace -> timeout!
  const tick2 = policy.stepHeartbeat(tick1.state, 42000);
  assert.equal(tick2.action, 'timeout');
  assert.equal(tick2.freezeRecovered, false);
  assert.equal(tick2.state.awaitingPong, true);
  assert.equal(tick2.state.freezeGraceUsed, true);

  // After real inbound traffic arrives, freezeGraceUsed resets and a future freeze gap gets grace once again.
  const recovered = policy.recordHeartbeatInbound(tick1.state, 22000);
  assert.equal(recovered.freezeGraceUsed, false);
  assert.equal(recovered.awaitingPong, false);

  const nextFreeze1 = policy.stepHeartbeat(recovered, 50000);
  assert.equal(nextFreeze1.action, 'ping');
  assert.equal(nextFreeze1.freezeRecovered, true);
  assert.equal(nextFreeze1.state.freezeGraceUsed, true);

  const nextFreeze2 = policy.stepHeartbeat(nextFreeze1.state, 75000);
  assert.equal(nextFreeze2.action, 'timeout');
  assert.equal(nextFreeze2.freezeRecovered, false);
});

test('ThreadState.applyPreservingHistory preserves prepended older history across fresh snapshots and updates newer items', () => {
  const state = new wire.ThreadState('thr-side-1');
  const makeSnapshot = (seq, items, messageRecords, historyCursor, hasMoreHistory) => ({
    kind: 'snapshot',
    snapshotSequence: seq,
    historyCursor,
    hasMoreHistory,
    projection: {
      thread: { id: 'thr-side-1', title: 'Side thread' },
      messages: messageRecords,
      turnItems: items,
      runs: []
    }
  });

  // Initial snapshot with recent tail [item-3, item-4]
  state.apply(makeSnapshot(
    10,
    [
      { id: 'item-3', type: 'user_message', messageId: 'm3', text: 'recent question' },
      { id: 'item-4', type: 'assistant_message', messageId: 'm4', text: 'partial answer', streaming: true }
    ],
    [
      { id: 'm3', threadId: 'thr-side-1', role: 'user', text: 'recent question', streaming: false },
      { id: 'm4', threadId: 'thr-side-1', role: 'assistant', text: 'partial answer', streaming: true }
    ],
    'cur-page-1',
    true
  ));
  assert.equal(state.hasLoadedOlderHistory, false);
  assert.deepEqual(state.messages.map((m) => m.id), ['m3', 'm4']);

  // User loads an older history page [item-1, item-2]
  state.prependHistory([
    { id: 'item-1', type: 'user_message', messageId: 'm1', text: 'old question' },
    { id: 'item-2', type: 'assistant_message', messageId: 'm2', text: 'old answer', streaming: false }
  ]);
  state.historyCursor = 'cur-page-2';
  state.hasMoreHistory = true;
  assert.equal(state.hasLoadedOlderHistory, true);
  assert.deepEqual(state.messages.map((m) => m.id), ['m1', 'm2', 'm3', 'm4']);

  // Foreground resubscribe delivers a fresh snapshot with updated m4 and new m5 (m3 aged out of tail window)
  state.applyPreservingHistory(makeSnapshot(
    15,
    [
      { id: 'item-4', type: 'assistant_message', messageId: 'm4', text: 'final answer', streaming: false },
      { id: 'item-5', type: 'user_message', messageId: 'm5', text: 'follow-up' }
    ],
    [
      { id: 'm4', threadId: 'thr-side-1', role: 'assistant', text: 'final answer', streaming: false },
      { id: 'm5', threadId: 'thr-side-1', role: 'user', text: 'follow-up', streaming: false }
    ],
    'cur-tail-reset',
    true
  ));
  assert.deepEqual(state.items.map((i) => i.id), ['item-1', 'item-2', 'item-3', 'item-4', 'item-5']);
  assert.deepEqual(state.messages.map((m) => m.id), ['m1', 'm2', 'm3', 'm4', 'm5']);
  assert.equal(state.messages.find((m) => m.id === 'm4').text, 'final answer');
  assert.equal(state.messages.find((m) => m.id === 'm4').streaming, false);
  assert.deepEqual(state.messageRecords.map((r) => r.id), ['m3', 'm4', 'm5']);
  assert.equal(state.historyCursor, 'cur-page-2');
  assert.equal(state.hasMoreHistory, true);
  assert.equal(state.hasLoadedOlderHistory, true);
  assert.equal(state.cursor, 15);

  // Incremental event via applyPreservingHistory still appends normally and preserves hasLoadedOlderHistory
  state.applyPreservingHistory({
    kind: 'event',
    sequence: 16,
    event: {
      threadId: 'thr-side-1',
      type: 'turn-item.updated',
      payload: { id: 'item-6', type: 'assistant_message', messageId: 'm6', text: 'reply 6', streaming: false }
    }
  });
  assert.deepEqual(state.messages.map((m) => m.id), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
  assert.equal(state.hasLoadedOlderHistory, true);

  // Paging all the way to the beginning (hasMoreHistory=false) survives another fresh snapshot
  state.historyCursor = '';
  state.hasMoreHistory = false;
  state.applyPreservingHistory(makeSnapshot(
    18,
    [{ id: 'item-6', type: 'assistant_message', messageId: 'm6', text: 'reply 6 edited', streaming: false }],
    [{ id: 'm6', threadId: 'thr-side-1', role: 'assistant', text: 'reply 6 edited', streaming: false }],
    'cur-tail-again',
    true
  ));
  assert.deepEqual(state.messages.map((m) => m.id), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
  assert.equal(state.messages.find((m) => m.id === 'm6').text, 'reply 6 edited');
  assert.equal(state.historyCursor, '');
  assert.equal(state.hasMoreHistory, false);
  assert.equal(state.hasLoadedOlderHistory, true);

  // Regular apply() full snapshot replacement resets hasLoadedOlderHistory
  state.apply(makeSnapshot(
    20,
    [{ id: 'item-7', type: 'user_message', messageId: 'm7', text: 'fresh' }],
    [{ id: 'm7', threadId: 'thr-side-1', role: 'user', text: 'fresh', streaming: false }],
    'cur-fresh',
    true
  ));
  assert.equal(state.hasLoadedOlderHistory, false);
  assert.deepEqual(state.messages.map((m) => m.id), ['m7']);
});

test('Finding #13a: ThreadState.applyPreservingHistory does not stitch hidden gaps on disjoint foreground snapshots', () => {
  const state = new wire.ThreadState('thr-gap-1');
  const makeSnapshot = (seq, items, messageRecords, historyCursor, hasMoreHistory) => ({
    kind: 'snapshot',
    snapshotSequence: seq,
    historyCursor,
    hasMoreHistory,
    projection: {
      thread: { id: 'thr-gap-1', title: 'Gap test' },
      messages: messageRecords,
      turnItems: items,
      runs: []
    }
  });

  // Initial tail snapshot [item-2], then user paginates all the way to [item-1, item-2] (hasMoreHistory = false).
  state.apply(makeSnapshot(
    10,
    [{ id: 'item-2', type: 'assistant_message', messageId: 'm2', text: 'msg 2', streaming: false }],
    [{ id: 'm2', threadId: 'thr-gap-1', role: 'assistant', text: 'msg 2', streaming: false }],
    'cur-2',
    true
  ));
  state.prependHistory([
    { id: 'item-1', type: 'user_message', messageId: 'm1', text: 'msg 1' }
  ]);
  state.historyCursor = '';
  state.hasMoreHistory = false;
  assert.equal(state.hasLoadedOlderHistory, true);
  assert.deepEqual(state.items.map((i) => i.id), ['item-1', 'item-2']);

  // Foreground returns after 98 new messages with a DISJOINT tail snapshot [item-99, item-100] and cursor 'cur-99'.
  state.applyPreservingHistory(makeSnapshot(
    120,
    [
      { id: 'item-99', type: 'user_message', messageId: 'm99', text: 'msg 99' },
      { id: 'item-100', type: 'assistant_message', messageId: 'm100', text: 'msg 100', streaming: false }
    ],
    [
      { id: 'm99', threadId: 'thr-gap-1', role: 'user', text: 'msg 99', streaming: false },
      { id: 'm100', threadId: 'thr-gap-1', role: 'assistant', text: 'msg 100', streaming: false }
    ],
    'cur-99',
    true
  ));

  // Must NOT stitch [1, 2, 99, 100] with lost 3..98; must keep fresh contiguous window and pagination cursor!
  assert.deepEqual(state.items.map((i) => i.id), ['item-99', 'item-100']);
  assert.deepEqual(state.messages.map((m) => m.id), ['m99', 'm100']);
  assert.equal(state.historyCursor, 'cur-99');
  assert.equal(state.hasMoreHistory, true);
  assert.equal(state.hasLoadedOlderHistory, false);

  // Subsequent pagination + overlapping snapshot still preserves older pages properly.
  state.prependHistory([
    { id: 'item-98', type: 'assistant_message', messageId: 'm98', text: 'msg 98', streaming: false }
  ]);
  state.historyCursor = 'cur-98';
  state.hasMoreHistory = true;
  state.applyPreservingHistory(makeSnapshot(
    125,
    [
      { id: 'item-100', type: 'assistant_message', messageId: 'm100', text: 'msg 100 updated', streaming: false },
      { id: 'item-101', type: 'user_message', messageId: 'm101', text: 'msg 101' }
    ],
    [
      { id: 'm100', threadId: 'thr-gap-1', role: 'assistant', text: 'msg 100 updated', streaming: false },
      { id: 'm101', threadId: 'thr-gap-1', role: 'user', text: 'msg 101', streaming: false }
    ],
    'cur-100',
    true
  ));
  assert.deepEqual(state.items.map((i) => i.id), ['item-98', 'item-99', 'item-100', 'item-101']);
  assert.deepEqual(state.messages.map((m) => m.id), ['m98', 'm99', 'm100', 'm101']);
  assert.equal(state.historyCursor, 'cur-98');
  assert.equal(state.hasMoreHistory, true);
  assert.equal(state.hasLoadedOlderHistory, true);
});

test('Finding #13b: SideThreadPanel and LinkedThreadPanel reset loadingOlder when backgrounded or cancelled mid-request', async () => {
  const wireUrl = data(compile(wireSource));
  const powerPolicyUrl = data(compile(powerPolicySource));
  const compileProto = async (file, extraRewrites = []) => {
    let src = await readFile(new URL(`../entry/src/main/ets/protocol/${file}`, import.meta.url), 'utf8');
    src = src.replace("'./Wire'", JSON.stringify(wireUrl));
    for (const [from, to] of extraRewrites) src = src.replace(from, JSON.stringify(to));
    return data(compile(src));
  };
  const linkedThreadUrl = await compileProto('LinkedThread.ts');
  const sideThreadUrl = await compileProto('SideThread.ts');
  const htmlRenderUrl = await compileProto('HtmlRender.ts');
  const mcpAppUrl = await compileProto('McpApp.ts');
  const markdownUrl = await compileProto('Markdown.ts');
  const threadItemsUrl = await compileProto('ThreadItems.ts', [
    ["'./HtmlRender'", htmlRenderUrl],
    ["'./McpApp'", mcpAppUrl],
    ["'./Markdown'", markdownUrl]
  ]);

  const loadPanelClass = async (fileName, className) => {
    const raw = await readFile(
      new URL(`../entry/src/main/ets/components/${fileName}`, import.meta.url),
      'utf8'
    );
    const trimmed = raw.split('  @Builder')[0] + '\n}';
    const js = trimmed
      .replace(/^import\s+[^;]*?from\s+['"](?:\.\/|\.\.\/common\/Theme|\.\.\/services\/T3Client)[^'"]*['"];\n/gm, '')
      .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
      .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
      .replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
      .replace("'../protocol/LinkedThread'", JSON.stringify(linkedThreadUrl))
      .replace("'../protocol/SideThread'", JSON.stringify(sideThreadUrl))
      .replace("'../protocol/ThreadItems'", JSON.stringify(threadItemsUrl))
      .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
      .replace(/@(?:Prop|State)\s+/g, '')
      .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
      .replace(`@Component\nexport struct ${className}`, `export class ${className}`)
      .replace(/private scroller:\s*Scroller\s*=\s*new Scroller\(\);/, 'private scroller: Object = {};');
    const mod = await import(data(compile(js)));
    return { cls: mod[className], raw };
  };

  const makeInitialSnapshot = (threadId) => ({
    kind: 'snapshot',
    snapshotSequence: 5,
    historyCursor: 'cur-1',
    hasMoreHistory: true,
    projection: {
      thread: { id: threadId, title: 'Panel' },
      messages: [{ id: 'm2', threadId, role: 'user', text: 'latest', streaming: false }],
      turnItems: [{ id: 'item-2', type: 'user_message', messageId: 'm2', text: 'latest' }],
      runs: []
    }
  });

  // 1. SideThreadPanel
  {
    const { cls: SideThreadPanel, raw } = await loadPanelClass('SideThreadPanel.ets', 'SideThreadPanel');
    assert.match(raw, /stopSubscription\(\)[\s\S]*?this\.loadingOlder\s*=\s*false/);

    const panel = new SideThreadPanel();
    const pageResolvers = [];
    panel.target = { threadId: 'thr-side', kind: 'subagent', title: 'Sub' };
    panel.ownerReady = true;
    panel.ownerClient = {
      ready: true,
      generationValue: () => 1,
      threadCwd: () => '',
      shell: { projects: [] },
      subscribeSideThread: (_tid, onFrame) => {
        onFrame(makeInitialSnapshot('thr-side'));
        return () => {};
      },
      sideThreadHistoryPage: () => new Promise((resolve) => { pageResolvers.push(resolve); })
    };

    panel.aboutToAppear();
    assert.equal(panel.hasMoreHistory, true);
    assert.equal(panel.loadingOlder, false);

    // Start loadOlder() #1 -> in flight
    const p1 = panel.loadOlder();
    assert.equal(panel.loadingOlder, true);
    assert.equal(pageResolvers.length, 1);

    // Background while loadOlder #1 is pending -> loadingOlder MUST reset immediately
    panel.foreground = false;
    panel.foregroundChanged();
    assert.equal(panel.loadingOlder, false);

    // Return to foreground -> start loadOlder() #2 before #1 resolves
    panel.foreground = true;
    panel.foregroundChanged();
    assert.equal(panel.loadingOlder, false);
    const p2 = panel.loadOlder();
    assert.equal(panel.loadingOlder, true);
    assert.equal(pageResolvers.length, 2);

    // Stale #1 settles -> must NOT clear loadingOlder for #2 or apply stale items
    pageResolvers[0]({
      items: [{ id: 'item-stale', type: 'user_message', messageId: 'm-stale', text: 'stale' }],
      nextCursor: 'cur-stale',
      hasMoreHistory: false
    });
    await p1;
    assert.equal(panel.loadingOlder, true);
    assert.equal(panel.messages.some((m) => m.id === 'm-stale'), false);

    // Active #2 settles -> applies page and clears loadingOlder
    pageResolvers[1]({
      items: [{ id: 'item-1', type: 'user_message', messageId: 'm1', text: 'older' }],
      nextCursor: '',
      hasMoreHistory: false
    });
    await p2;
    assert.equal(panel.loadingOlder, false);
    assert.deepEqual(panel.messages.map((m) => m.id), ['m1', 'm2']);
    assert.equal(panel.hasMoreHistory, false);
    panel.aboutToDisappear();
  }

  // 2. LinkedThreadPanel
  {
    const { cls: LinkedThreadPanel, raw } = await loadPanelClass('LinkedThreadPanel.ets', 'LinkedThreadPanel');
    assert.match(raw, /stopSubscription\(\)[\s\S]*?this\.loadingOlder\s*=\s*false/);

    const panel = new LinkedThreadPanel();
    const pageResolvers = [];
    let emitLinkedFrame = null;
    panel.target = { environmentId: 'env-2', threadId: 'thr-linked', label: 'Peer', viaLabel: 'Main' };
    panel.viaReady = true;
    panel.viaClient = {
      ready: true,
      subscribeLinkedThread: (_eid, _tid, onFrame) => {
        emitLinkedFrame = onFrame;
        onFrame(makeInitialSnapshot('thr-linked'));
        return () => {};
      },
      linkedThreadHistoryPage: () => new Promise((resolve) => { pageResolvers.push(resolve); })
    };

    panel.aboutToAppear();
    assert.equal(panel.hasMoreHistory, true);
    assert.equal(panel.loadingOlder, false);

    const p1 = panel.loadOlder();
    assert.equal(panel.loadingOlder, true);
    assert.equal(pageResolvers.length, 1);

    // Background while loadOlder #1 is pending -> loadingOlder resets immediately
    panel.foreground = false;
    panel.foregroundChanged();
    assert.equal(panel.loadingOlder, false);

    // Foreground and retry loadOlder #2 before #1 resolves
    panel.foreground = true;
    panel.foregroundChanged();
    assert.equal(panel.loadingOlder, false);
    const p2 = panel.loadOlder();
    assert.equal(panel.loadingOlder, true);
    assert.equal(pageResolvers.length, 2);

    pageResolvers[0]({
      items: [{ id: 'item-stale', type: 'user_message', messageId: 'm-stale', text: 'stale' }],
      nextCursor: 'cur-stale',
      hasMoreHistory: false
    });
    await p1;
    assert.equal(panel.loadingOlder, true);
    assert.equal(panel.messages.some((m) => m.id === 'm-stale'), false);

    pageResolvers[1]({
      items: [{ id: 'item-1', type: 'user_message', messageId: 'm1', text: 'older' }],
      nextCursor: '',
      hasMoreHistory: false
    });
    await p2;
    assert.equal(panel.loadingOlder, false);
    assert.deepEqual(panel.messages.map((m) => m.id), ['m1', 'm2']);
    assert.equal(panel.hasMoreHistory, false);

    // Round 3 #13: within the SAME subscription, a disjoint snapshot arriving while loadOlder() is in flight
    // increments historyEpoch so the stale older page does NOT prepend onto [i99] or overwrite the new cursor!
    panel.state.historyCursor = 'cur-before-disjoint';
    panel.state.hasMoreHistory = true;
    panel.hasMoreHistory = true;
    const pDisjoint = panel.loadOlder();
    assert.equal(pageResolvers.length, 3);
    // Disjoint snapshot arrives on the SAME subscription before pDisjoint resolves
    emitLinkedFrame({
      kind: 'snapshot',
      snapshotSequence: 50,
      historyCursor: 'cur-99',
      hasMoreHistory: true,
      projection: {
        thread: { id: 'thr-linked', title: 'Test' },
        messages: [{ id: 'm99', threadId: 'thr-linked', role: 'user', text: 'latest', streaming: false }],
        turnItems: [{ id: 'item-99', type: 'user_message', messageId: 'm99', text: 'latest' }],
        runs: []
      }
    });
    assert.equal(panel.state.historyCursor, 'cur-99');
    assert.equal(panel.state.hasMoreHistory, true);
    // Now stale HTTP loadOlder resolves with old [item-0] and empty cursor -> MUST be discarded!
    pageResolvers[2]({
      items: [{ id: 'item-0', type: 'user_message', messageId: 'm0', text: 'stale-old' }],
      nextCursor: '',
      hasMoreHistory: false
    });
    await pDisjoint;
    assert.deepEqual(panel.state.messages.map((m) => m.id), ['m99']);
    assert.equal(panel.state.historyCursor, 'cur-99', 'stale loadOlder must not overwrite new disjoint cursor');
    assert.equal(panel.state.hasMoreHistory, true);

    // Round 4 #13: stale loadOlder REJECTION after disjoint snapshot must NOT overwrite error text on the new snapshot!
    panel.historyError = '';
    const rejectResolvers = [];
    panel.viaClient.linkedThreadHistoryPage = () => new Promise((_res, rej) => { rejectResolvers.push(rej); });
    const pFailStale = panel.loadOlder();
    emitLinkedFrame({
      kind: 'snapshot',
      snapshotSequence: 60,
      historyCursor: 'cur-120',
      hasMoreHistory: true,
      projection: {
        thread: { id: 'thr-linked', title: 'Test' },
        messages: [{ id: 'm120', threadId: 'thr-linked', role: 'user', text: 'newest', streaming: false }],
        turnItems: [{ id: 'item-120', type: 'user_message', messageId: 'm120', text: 'newest' }],
        runs: []
      }
    });
    rejectResolvers[0](new Error('old cursor expired'));
    await pFailStale;
    assert.equal(panel.historyError, '', 'stale loadOlder rejection after disjoint snapshot must not set historyError');
    panel.aboutToDisappear();
  }
});
