import test from 'node:test';
import assert from 'node:assert/strict';
import * as Awareness from '../entry/src/main/ets/protocol/Awareness.ts';
import { projectsUrl } from './load-core.mjs';

const Projects = await import(projectsUrl);

function makeRawShell(overrides = {}) {
  return {
    id: 'thread-1',
    projectId: 'proj-1',
    title: 'Implement push',
    status: 'completed',
    activityRunStatus: null,
    latestRunId: 'run-1',
    latestRunCompletedAt: '2026-12-03T02:00:00.000Z',
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    settledOverride: null,
    archivedAt: null,
    deletedAt: null,
    updatedAt: '2026-12-03T02:00:00.000Z',
    snoozedAt: null,
    snoozedUntil: null,
    pendingGuestMessageCount: 0,
    creationSource: 'user',
    lineage: {
      relationshipToParent: 'root',
      parentThreadId: null,
      sideChat: false,
      workflowStep: false
    },
    pendingRuntimeRequest: null,
    pendingBackgroundTasks: [],
    modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    ...overrides
  };
}

function projectBothPaths(rawShell, allRawShells = [rawShell], extra = {}) {
  const rawThreads = allRawShells.map((s) => Awareness.awarenessThreadFromRaw(s));
  const rawSubs = Awareness.resolvePendingSubagentRequests(rawThreads);
  const rawTarget = rawThreads.find((t) => t.id === rawShell.id);
  const rawState = Awareness.projectThreadAwareness({
    environmentId: 'env-1',
    projectTitle: 'LessAgent',
    thread: rawTarget,
    pendingSubagentRequest: rawSubs.get(rawTarget.id) ?? null,
    ...extra
  });

  const viewThreads = allRawShells.map((s) => Awareness.awarenessThreadFromView(Projects.threadView(s)));
  const viewSubs = Awareness.resolvePendingSubagentRequests(viewThreads);
  const viewTarget = viewThreads.find((t) => t.id === rawShell.id);
  const viewState = Awareness.projectThreadAwareness({
    environmentId: 'env-1',
    projectTitle: 'LessAgent',
    thread: viewTarget,
    pendingSubagentRequest: viewSubs.get(viewTarget.id) ?? null,
    ...extra
  });

  // Parity invariant: HarmonyOS client (ThreadView) and Node Bridge (raw shell) MUST agree 100%.
  assert.deepEqual(viewState, rawState);
  return rawState;
}

test('computeNotifyId is deterministic FNV-1a32 masked to [1, 2^31-1] and handles UTF-8', () => {
  const id1 = Awareness.computeNotifyId('env-mac', 'thread-abc');
  const id2 = Awareness.computeNotifyId('env-mac', 'thread-abc');
  const idOther = Awareness.computeNotifyId('env-mac', 'thread-abd');
  const idUtf8 = Awareness.computeNotifyId('环境-1', '会话-🚀');

  assert.equal(id1, id2);
  assert.notEqual(id1, idOther);
  for (const id of [id1, idOther, idUtf8]) {
    assert.ok(Number.isSafeInteger(id) && id >= 1 && id <= 0x7fffffff, `out of range: ${id}`);
  }
});

test('golden fixtures: core phases, stopRequested, settledOverride, and non-alert statuses', () => {
  const completed = projectBothPaths(makeRawShell());
  assert.equal(completed.phase, 'completed');
  assert.equal(completed.alertKind, 'completed');
  assert.equal(completed.dedupeKey, 'env-1|thread-1|completed|run-1');

  const failed = projectBothPaths(makeRawShell({ status: 'failed' }));
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.alertKind, 'failed');

  const approval = projectBothPaths(makeRawShell({
    status: 'waiting',
    activityRunStatus: 'waiting',
    pendingRuntimeRequest: { id: 'req-cmd-1', kind: 'command', createdAt: '2026-12-03T02:01:00.000Z' }
  }));
  assert.equal(approval.phase, 'waiting_for_approval');
  assert.equal(approval.alertKind, 'approval');
  assert.equal(approval.dedupeKey, 'env-1|thread-1|waiting_for_approval|req-cmd-1');

  const userInput = projectBothPaths(makeRawShell({
    status: 'waiting',
    activityRunStatus: 'waiting',
    pendingRuntimeRequest: { id: 'req-q-1', kind: 'user_input', createdAt: '2026-12-03T02:01:00.000Z' }
  }));
  assert.equal(userInput.phase, 'waiting_for_input');
  assert.equal(userInput.alertKind, 'input');
  assert.equal(userInput.dedupeKey, 'env-1|thread-1|waiting_for_input|req-q-1');

  // auth_refresh does NOT trigger approval alert
  const authRefresh = projectBothPaths(makeRawShell({
    status: 'running',
    activityRunStatus: 'running',
    pendingRuntimeRequest: { id: 'req-auth', kind: 'auth_refresh', createdAt: '2026-12-03T02:01:00.000Z' }
  }));
  assert.equal(authRefresh.phase, 'running');
  assert.equal(authRefresh.alertKind, null);

  // latestRunStopRequested suppresses completed
  assert.equal(projectBothPaths(makeRawShell({ latestRunStopRequested: true })), null);

  // settledOverride suppresses completed & failed, unless ignoreSettledOverride is set (for 5s settle hold)
  assert.equal(projectBothPaths(makeRawShell({ settledOverride: 'settled' })), null);
  assert.equal(projectBothPaths(makeRawShell({ status: 'failed', settledOverride: 'settled' })), null);
  const heldSettled = projectBothPaths(makeRawShell({ settledOverride: 'settled' }), undefined, { ignoreSettledOverride: true });
  assert.equal(heldSettled.phase, 'completed');

  // Waiting request stays visible even if settledOverride === 'settled'
  const settledWaiting = projectBothPaths(makeRawShell({
    settledOverride: 'settled',
    pendingRuntimeRequest: { id: 'req-2', kind: 'command', createdAt: '2026-12-03T02:02:00.000Z' }
  }));
  assert.equal(settledWaiting.phase, 'waiting_for_approval');

  // idle / queued / interrupted / cancelled / rolled_back / archived -> null
  for (const status of ['idle', 'queued', 'interrupted', 'cancelled', 'rolled_back']) {
    assert.equal(projectBothPaths(makeRawShell({ status })), null);
  }
  assert.equal(projectBothPaths(makeRawShell({ archivedAt: '2026-12-03T02:05:00.000Z' })), null);
});

test('golden fixtures: pendingBackgroundTasks and monitorHoldsWakeCompletion', () => {
  // subagent & background_task hold completion -> running
  const bgSubagent = projectBothPaths(makeRawShell({
    pendingBackgroundTasks: [{ taskId: 'bg-1', kind: 'subagent', awaited: false }]
  }));
  assert.equal(bgSubagent.phase, 'running');

  const bgTask = projectBothPaths(makeRawShell({
    pendingBackgroundTasks: [{ taskId: 'bg-2', kind: 'background_task', awaited: false }]
  }));
  assert.equal(bgTask.phase, 'running');

  // unawaited command/monitor does NOT hold completion
  const unawaitedCmd = projectBothPaths(makeRawShell({
    pendingBackgroundTasks: [{ taskId: 'cmd-1', kind: 'command', awaited: false }]
  }));
  assert.equal(unawaitedCmd.phase, 'completed');

  // awaited command DOES hold completion
  const awaitedCmd = projectBothPaths(makeRawShell({
    pendingBackgroundTasks: [{ taskId: 'cmd-2', kind: 'command', awaited: true }]
  }));
  assert.equal(awaitedCmd.phase, 'running');

  // latestRunBackgroundWake + non-PR monitor holds completion
  const wakeMonitor = projectBothPaths(makeRawShell({
    latestRunBackgroundWake: true,
    pendingBackgroundTasks: [{ taskId: 'mon-1', kind: 'monitor', awaited: false }]
  }));
  assert.equal(wakeMonitor.phase, 'running');

  // latestRunBackgroundWake + pull-request-watch monitor does NOT hold completion
  const prWatchMonitor = projectBothPaths(makeRawShell({
    latestRunBackgroundWake: true,
    pendingBackgroundTasks: [{ taskId: 'pull-request-watch:github.com/org/repo#1', kind: 'monitor', awaited: false }]
  }));
  assert.equal(prWatchMonitor.phase, 'completed');
});

test('golden fixtures: snoozedCompletion including pendingGuestMessageCount and completion timestamps', () => {
  // Completed while actively snoozed -> suppressed
  assert.equal(projectBothPaths(makeRawShell({
    snoozedAt: '2026-12-03T01:00:00.000Z',
    snoozedUntil: '2026-12-03T05:00:00.000Z',
    latestRunCompletedAt: '2026-12-03T02:00:00.000Z'
  })), null);

  // Completed AFTER snooze expired -> NOT suppressed
  const afterWake = projectBothPaths(makeRawShell({
    snoozedAt: '2026-12-03T01:00:00.000Z',
    snoozedUntil: '2026-12-03T01:30:00.000Z',
    latestRunCompletedAt: '2026-12-03T02:00:00.000Z'
  }));
  assert.equal(afterWake.phase, 'completed');

  // pendingGuestMessageCount > 0 wakes snooze -> NOT suppressed
  const guestWake = projectBothPaths(makeRawShell({
    snoozedAt: '2026-12-03T01:00:00.000Z',
    snoozedUntil: '2026-12-03T05:00:00.000Z',
    latestRunCompletedAt: '2026-12-03T02:00:00.000Z',
    pendingGuestMessageCount: 1
  }));
  assert.equal(guestWake.phase, 'completed');

  // Failed run is NEVER suppressed by snoozedCompletion (only completed is checked)
  const failedWhileSnoozed = projectBothPaths(makeRawShell({
    status: 'failed',
    snoozedAt: '2026-12-03T01:00:00.000Z',
    snoozedUntil: '2026-12-03T05:00:00.000Z',
    latestRunCompletedAt: '2026-12-03T02:00:00.000Z'
  }));
  assert.equal(failedWhileSnoozed.phase, 'failed');
});

test('golden fixtures: subagent and side-chat waiting requests roll up multi-hop to top-level thread', () => {
  const root = makeRawShell({
    id: 'root-1',
    status: 'completed',
    activityRunStatus: null,
    updatedAt: '2026-12-03T02:00:00.000Z'
  });
  const midSub = makeRawShell({
    id: 'sub-mid',
    status: 'running',
    activityRunStatus: 'running',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 'root-1', sideChat: false, workflowStep: false },
    updatedAt: '2026-12-03T02:01:00.000Z'
  });
  const deepSub = makeRawShell({
    id: 'sub-deep',
    status: 'waiting',
    activityRunStatus: 'waiting',
    creationSource: 'mcp',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 'sub-mid', sideChat: false, workflowStep: false },
    pendingRuntimeRequest: { id: 'sub-req-1', kind: 'command', createdAt: '2026-12-03T02:02:00.000Z' },
    updatedAt: '2026-12-03T02:02:00.000Z'
  });

  // Subagent itself is NOT listed -> projects to null
  assert.equal(projectBothPaths(deepSub, [root, midSub, deepSub]), null);

  // Root receives rolled-up approval with child's requestId & updatedAt
  const rolledUp = projectBothPaths(root, [root, midSub, deepSub]);
  assert.equal(rolledUp.phase, 'waiting_for_approval');
  assert.equal(rolledUp.requestId, 'sub-req-1');
  assert.equal(rolledUp.updatedAt, '2026-12-03T02:02:00.000Z');
  assert.equal(rolledUp.dedupeKey, 'env-1|root-1|waiting_for_approval|sub-req-1');

  // Provider-native subagent does NOT roll up
  const nativeSub = makeRawShell({
    id: 'sub-native',
    status: 'waiting',
    activityRunStatus: 'waiting',
    creationSource: 'provider',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 'root-1', sideChat: false, workflowStep: false },
    pendingRuntimeRequest: { id: 'native-req', kind: 'command', createdAt: '2026-12-03T02:03:00.000Z' },
    updatedAt: '2026-12-03T02:03:00.000Z'
  });
  assert.equal(projectBothPaths(root, [root, nativeSub]).phase, 'completed');

  // Non-userOnly subagent user_input is coordinator-handled -> does NOT roll up
  const coordInputSub = makeRawShell({
    id: 'sub-coord-q',
    status: 'waiting',
    activityRunStatus: 'waiting',
    creationSource: 'mcp',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 'root-1', sideChat: false, workflowStep: false },
    pendingRuntimeRequest: { id: 'q-coord', kind: 'user_input', userOnly: false, createdAt: '2026-12-03T02:03:00.000Z' },
    updatedAt: '2026-12-03T02:03:00.000Z'
  });
  assert.equal(projectBothPaths(root, [root, coordInputSub]).phase, 'completed');

  // userOnly subagent user_input DOES roll up as waiting_for_input
  const userOnlySub = makeRawShell({
    id: 'sub-secret',
    status: 'waiting',
    activityRunStatus: 'waiting',
    creationSource: 'mcp',
    lineage: { relationshipToParent: 'subagent', parentThreadId: 'root-1', sideChat: false, workflowStep: false },
    pendingRuntimeRequest: { id: 'secret-req', kind: 'user_input', userOnly: true, createdAt: '2026-12-03T02:04:00.000Z' },
    updatedAt: '2026-12-03T02:04:00.000Z'
  });
  const rolledInput = projectBothPaths(root, [root, userOnlySub]);
  assert.equal(rolledInput.phase, 'waiting_for_input');
  assert.equal(rolledInput.dedupeKey, 'env-1|root-1|waiting_for_input|secret-req');

  // Side chat ordinary runtime request does NOT roll up to parent (upstream rule R4: only needsUserAction background work bubbles)
  const sideChatRuntimeReq = makeRawShell({
    id: 'side-1',
    status: 'waiting',
    activityRunStatus: null,
    lineage: { relationshipToParent: 'fork', parentThreadId: 'root-1', sideChat: true, workflowStep: false },
    pendingRuntimeRequest: { id: 'side-req-1', kind: 'user_input', createdAt: '2026-12-03T02:05:00.000Z' },
    updatedAt: '2026-12-03T02:05:00.000Z'
  });
  const rolledSideRuntime = projectBothPaths(root, [root, sideChatRuntimeReq]);
  assert.equal(rolledSideRuntime.phase, 'completed');

  // Side chat background task with needsUserAction DOES roll up to parent as waiting_for_input
  const sideChatBg = makeRawShell({
    id: 'side-2',
    status: 'completed',
    activityRunStatus: null,
    lineage: { relationshipToParent: 'fork', parentThreadId: 'root-1', sideChat: true, workflowStep: false },
    pendingBackgroundTasks: [
      { taskId: 'bg-side-1', kind: 'background_task', label: 'Wait login', needsUserAction: true, needsUserActionAt: '2026-12-03T02:06:00.000Z' }
    ],
    updatedAt: '2026-12-03T02:06:00.000Z'
  });
  const rolledSideBg = projectBothPaths(root, [root, sideChatBg]);
  assert.equal(rolledSideBg.phase, 'waiting_for_input');
  assert.equal(rolledSideBg.dedupeKey, 'env-1|root-1|waiting_for_input|background:bg-side-1@2026-12-03T02:06:00.000Z');
});
