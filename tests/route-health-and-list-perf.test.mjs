import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  PROBE_DEBOUNCE_MS,
  ROUTE_FAILURE_BASE_BACKOFF_MS,
  ROUTE_FAILURE_MAX_BACKOFF_MS,
  RouteHealthTracker
} from '../entry/src/main/ets/protocol/RouteHealth.ts';
import {
  buildProjectLookupMap,
  computeNextSnoozeBoundaryMs,
  computeSearchHitsSignature,
  computeTurnableThreads,
  computeWorkspaceRebuildSignature,
  equalBooleanRecord,
  scopedEntityKey,
  stableThreadRowKey
} from '../entry/src/main/ets/protocol/ThreadListPerf.ts';

const route = (base, credentialRef = 'ref-' + base) => ({ base, credentialRef });

const makeProject = (localId, id, extra = {}) => ({
  localId,
  id,
  projectId: id,
  environmentId: 'env-' + localId,
  environmentLabel: 'Env ' + localId,
  label: 'Proj ' + id,
  workspaceRoot: '/work/' + id,
  repository: undefined,
  pinnedAt: '',
  archivedAt: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  hasCustomTitle: false,
  isScratch: false,
  ...extra
});

const makeThread = (localId, id, projectId, extra = {}) => ({
  localId,
  id,
  projectId,
  environmentId: 'env-' + localId,
  environmentLabel: 'Env ' + localId,
  projectLabel: 'Proj ' + projectId,
  label: 'Thread ' + id,
  worktreePath: '',
  settledOverride: '',
  lastVisitedAt: '',
  latestRunCompletedAt: '',
  snoozedUntil: '',
  pinnedAt: '',
  lastError: '',
  projectIcon: undefined,
  ...extra
});

const fullCaps = (extra = {}) => ({
  settlement: true,
  snooze: true,
  pinning: true,
  pinReorder: true,
  activeReorder: true,
  autoSettleOptOut: true,
  titleRegeneration: true,
  ...extra
});

// ---------------------------------------------------------------------------
// RouteHealthTracker tests
// ---------------------------------------------------------------------------

test('RouteHealthTracker applies exponential backoff with 60s cap and resets on success or clear', () => {
  const tracker = new RouteHealthTracker();
  assert.equal(ROUTE_FAILURE_BASE_BACKOFF_MS, 2000);
  assert.equal(ROUTE_FAILURE_MAX_BACKOFF_MS, 60000);
  assert.equal(PROBE_DEBOUNCE_MS, 3000);

  const t0 = 1_700_000_000_000;
  const expectedDelays = [2000, 4000, 8000, 16000, 32000, 60000, 60000];
  expectedDelays.forEach((expected, idx) => {
    const now = t0 + idx * 100;
    const delay = tracker.recordFailure('env-1', 'https://lan.local:3773/', 'timeout #' + (idx + 1), now);
    assert.equal(delay, expected);
    const rec = tracker.getRecord('env-1', 'https://lan.local:3773');
    assert.equal(rec.consecutiveFailures, idx + 1);
    assert.equal(rec.nextRetryAt, now + expected);
    assert.equal(rec.lastFailureAt, now);
    assert.equal(rec.lastError, 'timeout #' + (idx + 1));
  });

  // Success resets consecutiveFailures, nextRetryAt, and lastError while recording lastSuccessAt.
  tracker.recordSuccess('env-1', 'https://lan.local:3773', t0 + 5000);
  const recovered = tracker.getRecord('env-1', 'https://lan.local:3773/');
  assert.equal(recovered.consecutiveFailures, 0);
  assert.equal(recovered.nextRetryAt, 0);
  assert.equal(recovered.lastSuccessAt, t0 + 5000);
  assert.equal(recovered.lastError, '');

  // Next failure restarts from base 2000ms.
  assert.equal(tracker.recordFailure('env-1', 'https://lan.local:3773', 'again', t0 + 6000), 2000);
  assert.equal(tracker.isBackedOff('env-1', 'https://lan.local:3773', t0 + 7500), true);
  assert.equal(tracker.isBackedOff('env-1', 'https://lan.local:3773', t0 + 8000), false);

  // clearRoute removes only the targeted route; clearForEnvironment removes all routes for that env.
  tracker.recordFailure('env-1', 'https://vpn.local:3773', 'err', t0 + 6000);
  tracker.recordFailure('env-2', 'https://other.local:3773', 'err', t0 + 6000);
  tracker.clearRoute('env-1', 'https://lan.local:3773/');
  assert.equal(tracker.getRecord('env-1', 'https://lan.local:3773'), undefined);
  assert.ok(tracker.getRecord('env-1', 'https://vpn.local:3773'));

  tracker.clearForEnvironment('env-1');
  assert.equal(tracker.getRecord('env-1', 'https://vpn.local:3773'), undefined);
  assert.ok(tracker.getRecord('env-2', 'https://other.local:3773'));
});

test('RouteHealthTracker orders healthy/eligible routes first, respects manualRetry, and avoids all-backed-off deadlock', () => {
  const tracker = new RouteHealthTracker();
  const t0 = 1_700_000_000_000;
  const routes = [
    route('http://192.168.1.10:3773'),
    route('https://mac.tailnet.ts.net'),
    route('https://public.example.com'),
    route('http://10.0.0.5:3773')
  ];

  // 1) Most recently succeeded healthy route goes first among eligible routes while preserving relative rank of others.
  tracker.recordSuccess('e1', routes[1].base, t0 + 100);
  tracker.recordSuccess('e1', routes[2].base, t0 + 250);
  assert.deepEqual(
    tracker.orderRoutesForReconnect('e1', routes, t0 + 300, false).map((r) => r.base),
    [routes[2].base, routes[0].base, routes[1].base, routes[3].base]
  );

  // 2) Eligible routes come before backed-off routes; a recently-failed route whose backoff expired is NOT healthy.
  tracker.recordFailure('e1', routes[0].base, 'unreachable', t0 + 300); // nextRetryAt = t0 + 2300
  tracker.recordFailure('e1', routes[2].base, 'reset', t0 + 300);       // nextRetryAt = t0 + 2300 (was healthy, now failed!)
  assert.deepEqual(
    tracker.orderRoutesForReconnect('e1', routes, t0 + 1000, false).map((r) => r.base),
    [routes[1].base, routes[3].base, routes[0].base, routes[2].base]
  );

  // After routes[2] backoff expires, routes[1] (healthy) still leads; routes[2] does NOT jump ahead of routes[0].
  assert.deepEqual(
    tracker.orderRoutesForReconnect('e1', routes, t0 + 2500, false).map((r) => r.base),
    [routes[1].base, routes[0].base, routes[2].base, routes[3].base]
  );

  // 3) Manual retry bypasses backoff: keeps preferred/healthy route first without demoting backed-off routes.
  const trackerManual = new RouteHealthTracker();
  const pair = [route('http://lan.local:3773'), route('https://tailnet.ts.net'), route('https://pub.example')];
  trackerManual.recordFailure('e2', pair[0].base, 'err', t0);       // backoff 2s -> t0+2000
  trackerManual.recordFailure('e2', pair[0].base, 'err', t0 + 10);  // backoff 4s -> t0+4010
  // Auto retry puts eligible pair[1], pair[2] before backed-off pair[0].
  assert.deepEqual(
    trackerManual.orderRoutesForReconnect('e2', pair, t0 + 500, false).map((r) => r.base),
    [pair[1].base, pair[2].base, pair[0].base]
  );
  // Manual retry with no healthy route keeps saved preferred order [0, 1, 2] without skipping backed-off route 0.
  assert.deepEqual(
    trackerManual.orderRoutesForReconnect('e2', pair, t0 + 500, true).map((r) => r.base),
    [pair[0].base, pair[1].base, pair[2].base]
  );
  // Manual retry with a healthy route (pair[1]) puts healthy route first and keeps backed-off pair[0] right after.
  trackerManual.recordSuccess('e2', pair[1].base, t0 + 400);
  assert.deepEqual(
    trackerManual.orderRoutesForReconnect('e2', pair, t0 + 500, true).map((r) => r.base),
    [pair[1].base, pair[0].base, pair[2].base]
  );

  // 4) All routes backed off: auto retry still returns all routes ordered by earliest nextRetryAt (no deadlock!).
  const trackerAllDown = new RouteHealthTracker();
  const trio = [route('https://a.test'), route('https://b.test'), route('https://c.test')];
  trackerAllDown.recordFailure('e3', trio[0].base, 'e1', t0);
  trackerAllDown.recordFailure('e3', trio[0].base, 'e2', t0); // +4000
  trackerAllDown.recordFailure('e3', trio[0].base, 'e3', t0); // +8000 -> nextRetryAt = t0 + 8000
  trackerAllDown.recordFailure('e3', trio[1].base, 'e1', t0); // +2000 -> nextRetryAt = t0 + 2000
  trackerAllDown.recordFailure('e3', trio[2].base, 'e1', t0);
  trackerAllDown.recordFailure('e3', trio[2].base, 'e2', t0); // +4000 -> nextRetryAt = t0 + 4000

  assert.deepEqual(
    trackerAllDown.orderRoutesForReconnect('e3', trio, t0 + 500, false).map((r) => r.base),
    [trio[1].base, trio[2].base, trio[0].base]
  );
  // Manual retry on all-down respects saved preferred order instead of backoff timers.
  assert.deepEqual(
    trackerAllDown.orderRoutesForReconnect('e3', trio, t0 + 500, true).map((r) => r.base),
    [trio[0].base, trio[1].base, trio[2].base]
  );
});

test('RouteHealthTracker probe debounce skips within 3000ms, resets on failure/clear, and never throttles manual retries', () => {
  const tracker = new RouteHealthTracker();
  const t0 = 1_700_000_000_000;

  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0), false);
  tracker.recordProbeSuccess('e1', 'https://a.test/', t0);
  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0), true);
  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0 + 2999), true);
  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0 + 3000), false);
  // Manual retries remain unthrottled inside the debounce window.
  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0 + 500, true), false);
  // Clock jumping backward never locks probes out.
  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0 - 1000), false);

  // Failure immediately invalidates recent probe cache.
  tracker.recordFailure('e1', 'https://a.test', 'drop', t0 + 500);
  assert.equal(tracker.shouldSkipRecentProbe('e1', 'https://a.test', t0 + 600), false);
});

test('RouteHealthTracker exportState / hydrateState persists backoff safely and clamps stale future timestamps', () => {
  const t0 = 1_700_000_000_000;
  const source = new RouteHealthTracker();
  source.recordFailure('e1', 'https://a.test', 'timeout', t0);
  source.recordFailure('e1', 'https://a.test', 'timeout 2', t0 + 100);
  source.recordSuccess('e1', 'https://b.test', t0 + 200);

  const exported = JSON.parse(JSON.stringify(source.exportState()));
  assert.equal(exported.version, 1);
  // Tamper with stale far-future timestamps (e.g. clock jumped backwards across device reboot).
  const recA = exported.environments.e1.find((r) => r.base === 'https://a.test');
  const recB = exported.environments.e1.find((r) => r.base === 'https://b.test');
  recA.nextRetryAt = t0 + 99_999_999;
  recA.lastFailureAt = t0 + 88_888_888;
  recB.lastSuccessAt = t0 + 77_777_777;

  const restored = new RouteHealthTracker();
  const hydrateNow = t0 + 500;
  restored.hydrateState(exported, hydrateNow);

  const restoredA = restored.getRecord('e1', 'https://a.test');
  const restoredB = restored.getRecord('e1', 'https://b.test');
  assert.equal(restoredA.consecutiveFailures, 2);
  assert.equal(restoredA.nextRetryAt, hydrateNow + ROUTE_FAILURE_MAX_BACKOFF_MS);
  assert.equal(restoredA.lastFailureAt, hydrateNow);
  assert.equal(restoredB.consecutiveFailures, 0);
  assert.equal(restoredB.nextRetryAt, 0);
  assert.equal(restoredB.lastSuccessAt, hydrateNow);

  // Malformed payloads are ignored safely without throwing or corrupting existing state.
  restored.hydrateState(null, hydrateNow);
  restored.hydrateState({ version: 99, environments: {} }, hydrateNow);
  restored.hydrateState('corrupt', hydrateNow);
  assert.equal(restored.getRecord('e1', 'https://a.test')?.consecutiveFailures, 2);
});

// ---------------------------------------------------------------------------
// ThreadListPerf tests
// ---------------------------------------------------------------------------

test('buildProjectLookupMap + computeTurnableThreads eliminate O(N*M) lookup and memoize per-env capability', () => {
  const projects = [
    makeProject('envA', 'p-scratch', { isScratch: true }),
    makeProject('envA', 'p-normal', { isScratch: false }),
    makeProject('envB', 'p-scratch', { isScratch: true })
  ];
  const map = buildProjectLookupMap(projects);
  assert.equal(map.size, 3);
  assert.equal(map.get(scopedEntityKey('envA', 'p-scratch')).isScratch, true);
  assert.equal(map.get(scopedEntityKey('envA', 'p-normal')).isScratch, false);
  assert.equal(map.get(scopedEntityKey('envB', 'p-scratch')).localId, 'envB');

  const threads = [
    makeThread('envA', 't1', 'p-scratch', { worktreePath: '/tmp/wt-1' }),
    makeThread('envA', 't2', 'p-scratch', { worktreePath: '/tmp/wt-2' }),
    makeThread('envA', 't3', 'p-scratch', { worktreePath: '' }),
    makeThread('envA', 't4', 'p-normal', { worktreePath: '/tmp/wt-4' }),
    makeThread('envB', 't5', 'p-scratch', { worktreePath: '/tmp/wt-5' }),
    makeThread('envA', 't6', 'p-missing', { worktreePath: '/tmp/wt-6' })
  ];

  const capabilityCalls = [];
  const turnable = computeTurnableThreads(threads, map, (localId) => {
    capabilityCalls.push(localId);
    return localId === 'envA';
  });

  assert.deepEqual(turnable, { 'envA:t1': true, 'envA:t2': true });
  // Memoized: checked at most once per distinct environment that has eligible scratch+worktree threads.
  assert.deepEqual(capabilityCalls, ['envA', 'envB']);

  assert.equal(equalBooleanRecord(turnable, { 'envA:t1': true, 'envA:t2': true }), true);
  assert.equal(equalBooleanRecord(turnable, { 'envA:t1': true }), false);
  assert.equal(equalBooleanRecord(turnable, { 'envA:t1': true, 'envA:t2': false }), false);
  assert.equal(equalBooleanRecord(turnable, { 'envA:t1': true, 'envA:t9': true }), false);
});

test('computeWorkspaceRebuildSignature stays stable during chat streaming ticks and invalidates on shell, filter, query, minute, and snooze wake', () => {
  const baseTime = 60_000 * 30_000_000 + 10_000; // exact minute + 10s
  const snoozeWake = baseTime + 25_000;          // same minute + 35s
  const baseInput = (extra = {}) => ({
    environments: [
      { localId: 'b', shellChangeSeq: 10, shellLiveSyncEpoch: 2, ready: true, caps: fullCaps(), canTurnFromScratch: true },
      { localId: 'a', shellChangeSeq: 4, shellLiveSyncEpoch: 1, ready: true, caps: fullCaps(), canTurnFromScratch: false }
    ],
    environmentFilter: '',
    projectFilterKey: '',
    projectFilterRefs: [],
    query: '',
    searchHitsSignature: '',
    selectedKey: 'a:t1',
    sortOrder: 'updated_at',
    workingShelfEnabled: true,
    nowMs: baseTime,
    nextSnoozeExpiryMs: snoozeWake,
    ...extra
  });

  const sig0 = computeWorkspaceRebuildSignature(baseInput());

  // High-frequency active-chat streaming ticks within the same minute & before snooze expiry keep signature identical.
  assert.equal(computeWorkspaceRebuildSignature(baseInput({ nowMs: baseTime + 50 })), sig0);
  assert.equal(computeWorkspaceRebuildSignature(baseInput({ nowMs: baseTime + 15_000 })), sig0);
  assert.equal(computeWorkspaceRebuildSignature(baseInput({ nowMs: snoozeWake - 1 })), sig0);

  // Environment order independence (deterministic sorting by localId).
  const reversedEnvs = baseInput().environments.slice().reverse();
  assert.equal(computeWorkspaceRebuildSignature(baseInput({ environments: reversedEnvs })), sig0);

  // Crossing mid-minute snooze wake boundary invalidates signature immediately (both cached & recomputed boundary).
  const sigSnoozeCrossed = computeWorkspaceRebuildSignature(baseInput({ nowMs: snoozeWake }));
  assert.notEqual(sigSnoozeCrossed, sig0);
  const sigSnoozeCleared = computeWorkspaceRebuildSignature(baseInput({ nowMs: snoozeWake, nextSnoozeExpiryMs: 0 }));
  assert.notEqual(sigSnoozeCleared, sig0);
  assert.notEqual(sigSnoozeCleared, sigSnoozeCrossed);

  // computeNextSnoozeBoundaryMs finds earliest future wake and ignores expired/empty entries.
  const snoozedThreads = [
    makeThread('a', 't1', 'p1', { snoozedUntil: new Date(baseTime - 1000).toISOString() }),
    makeThread('a', 't2', 'p1', { snoozedUntil: new Date(baseTime + 45_000).toISOString() }),
    makeThread('a', 't3', 'p1', { snoozedUntil: new Date(snoozeWake).toISOString() }),
    makeThread('a', 't4', 'p1', { snoozedUntil: '' })
  ];
  assert.equal(computeNextSnoozeBoundaryMs(snoozedThreads, baseTime), snoozeWake);
  assert.equal(computeNextSnoozeBoundaryMs(snoozedThreads, snoozeWake), baseTime + 45_000);

  // Crossing minute bucket boundary invalidates signature so relative times refresh.
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ nowMs: baseTime + 60_000 })), sig0);

  // Every structural input change invalidates signature.
  assert.notEqual(
    computeWorkspaceRebuildSignature(baseInput({
      environments: [
        { localId: 'b', shellChangeSeq: 11, shellLiveSyncEpoch: 2, ready: true, caps: fullCaps(), canTurnFromScratch: true },
        { localId: 'a', shellChangeSeq: 4, shellLiveSyncEpoch: 1, ready: true, caps: fullCaps(), canTurnFromScratch: false }
      ]
    })),
    sig0
  );
  assert.notEqual(
    computeWorkspaceRebuildSignature(baseInput({
      environments: [
        { localId: 'b', shellChangeSeq: 10, shellLiveSyncEpoch: 3, ready: true, caps: fullCaps(), canTurnFromScratch: true },
        { localId: 'a', shellChangeSeq: 4, shellLiveSyncEpoch: 1, ready: true, caps: fullCaps(), canTurnFromScratch: false }
      ]
    })),
    sig0
  );
  assert.notEqual(
    computeWorkspaceRebuildSignature(baseInput({
      environments: [
        { localId: 'b', shellChangeSeq: 10, shellLiveSyncEpoch: 2, ready: false, caps: fullCaps(), canTurnFromScratch: true },
        { localId: 'a', shellChangeSeq: 4, shellLiveSyncEpoch: 1, ready: true, caps: fullCaps(), canTurnFromScratch: false }
      ]
    })),
    sig0
  );
  assert.notEqual(
    computeWorkspaceRebuildSignature(baseInput({
      environments: [
        { localId: 'b', shellChangeSeq: 10, shellLiveSyncEpoch: 2, ready: true, caps: fullCaps({ snooze: false }), canTurnFromScratch: true },
        { localId: 'a', shellChangeSeq: 4, shellLiveSyncEpoch: 1, ready: true, caps: fullCaps(), canTurnFromScratch: false }
      ]
    })),
    sig0
  );
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ environmentFilter: 'a' })), sig0);
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ projectFilterKey: 'repo:x' })), sig0);
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ projectFilterRefs: ['a:p1'] })), sig0);
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ query: 'fix' })), sig0);
  assert.notEqual(
    computeWorkspaceRebuildSignature(baseInput({
      searchHitsSignature: computeSearchHitsSignature({ 'a:t1': 'matched snippet' })
    })),
    sig0
  );
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ selectedKey: 'a:t2' })), sig0);
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ sortOrder: 'created_at' })), sig0);
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ workingShelfEnabled: false })), sig0);
  assert.notEqual(computeWorkspaceRebuildSignature(baseInput({ boringSidebarEnabled: true })), sig0);
  const changed = baseInput();
  changed.environments[1].caps = fullCaps({ threadGroups: true });
  assert.notEqual(computeWorkspaceRebuildSignature(changed), sig0);

  // Order-independent search hits signature.
  assert.equal(
    computeSearchHitsSignature({ 'b:t2': 'two', 'a:t1': 'one' }),
    computeSearchHitsSignature({ 'a:t1': 'one', 'b:t2': 'two' })
  );
});

test('stableThreadRowKey is stable for unchanged rows and sensitive to every visual/reactive attribute', async () => {
  const thread = makeThread('e1', 't1', 'p1', {
    label: 'Investigate reconnect',
    projectLabel: 'Harmony',
    projectIcon: { kind: 'lucide', name: 'rocket', color: 'blue', emoji: '', text: '' }
  });
  const baseOpts = {
    slim: false,
    selected: false,
    keyboardFocused: false,
    hasQuery: false,
    status: '',
    snippet: '',
    snoozed: false,
    settled: false,
    splitMode: false
  };

  const k0 = stableThreadRowKey(thread, baseOpts);
  assert.equal(stableThreadRowKey(thread, { ...baseOpts }), k0);
  // Toggling splitMode on an UNSELECTED row does not churn its row key.
  assert.equal(stableThreadRowKey(thread, { ...baseOpts, splitMode: true }), k0);

  // Every visual/reactive field produces a distinct key.
  assert.notEqual(stableThreadRowKey(thread, { ...baseOpts, status: '运行中' }), k0);
  assert.notEqual(stableThreadRowKey({ ...thread, label: 'Renamed title' }, baseOpts), k0);
  assert.notEqual(stableThreadRowKey(thread, { ...baseOpts, selected: true }), k0);
  assert.notEqual(
    stableThreadRowKey(thread, { ...baseOpts, selected: true, splitMode: true }),
    stableThreadRowKey(thread, { ...baseOpts, selected: true, splitMode: false })
  );
  assert.notEqual(stableThreadRowKey(thread, { ...baseOpts, keyboardFocused: true }), k0);
  assert.notEqual(stableThreadRowKey(thread, { ...baseOpts, snippet: 'hit text' }), k0);
  assert.notEqual(stableThreadRowKey({ ...thread, pinnedAt: '2026-01-01T00:00:00.000Z' }, baseOpts), k0);
  assert.notEqual(stableThreadRowKey({ ...thread, snoozedUntil: '2026-01-02T00:00:00.000Z' }, { ...baseOpts, slim: true, snoozed: true }), k0);
  assert.notEqual(
    stableThreadRowKey(thread, { ...baseOpts, slim: true, snoozed: true }),
    stableThreadRowKey(thread, { ...baseOpts, slim: true, settled: true })
  );
  assert.notEqual(stableThreadRowKey({ ...thread, settledOverride: 'settled' }, baseOpts), k0);
  assert.notEqual(
    stableThreadRowKey({ ...thread, projectIcon: { kind: 'emoji', name: '', color: '', emoji: '🔥', text: '' } }, baseOpts),
    k0
  );
  assert.notEqual(stableThreadRowKey({ ...thread, lastError: 'network down' }, baseOpts), k0);
  assert.notEqual(stableThreadRowKey(thread, { ...baseOpts, hasQuery: true }), k0);

  // Verify ThreadList.ets integrates stableThreadRowKey cleanly while preserving keyboard/a11y contracts.
  const listSource = await readFile(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
  assert.ok(listSource.includes("import { stableThreadRowKey } from '../protocol/ThreadListPerf';"));
  assert.ok(listSource.includes('return stableThreadRowKey(thread, {'));
  assert.equal(listSource.includes("].join('|');"), false);
  assert.ok(listSource.includes(".id('thread-list-focus')"));
  assert.ok(listSource.includes('.onKeyPreIme((event: KeyEvent): boolean => this.onSearchKeyPreIme(event))'));
});
