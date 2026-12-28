import { loadThreadListClass } from './load-thread-list.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, data, floatingStatusUrl, projectsUrl, threadListPerfUrl } from './load-core.mjs';
import * as ThreadGroups from '../entry/src/main/ets/protocol/ThreadGroups.ts';
import * as ThreadRow from '../entry/src/main/ets/protocol/ThreadRow.ts';
import * as Layout from '../entry/src/main/ets/protocol/Layout.ts';
import * as Keyboard from '../entry/src/main/ets/protocol/Keyboard.ts';

const FloatingStatus = await import(floatingStatusUrl);
const Projects = await import(projectsUrl);
const ThreadListPerf = await import(threadListPerfUrl);

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..');

function makeScopedThread(localId, id, extra = {}) {
  return {
    localId,
    id,
    projectId: extra.projectId ?? 'proj-1',
    environmentId: extra.environmentId ?? ('env-' + localId),
    environmentLabel: extra.environmentLabel ?? ('Host ' + localId),
    projectLabel: extra.projectLabel ?? 'Harmony',
    label: extra.label ?? ('Thread ' + id),
    providerInstanceId: extra.providerInstanceId ?? 'claudeAgent',
    model: extra.model ?? 'claude-opus-4-8',
    interactionMode: extra.interactionMode ?? 'default',
    creationSource: extra.creationSource ?? 'mobile',
    branch: extra.branch ?? '',
    worktreePath: extra.worktreePath ?? '',
    status: extra.status ?? 'idle',
    activityRunStatus: extra.activityRunStatus ?? '',
    activityRunStartedAt: '',
    blockedOnThreadWait: false,
    activeRunId: extra.activeRunId ?? '',
    latestRunId: '',
    latestRunRequestedAt: '',
    latestRunStartedAt: '',
    latestRunCompletedAt: '',
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    lastError: extra.lastError ?? '',
    lastErrorClass: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: extra.updatedAt ?? '2026-01-01T00:00:00.000Z',
    archivedAt: '',
    settledOverride: extra.settledOverride ?? '',
    settledAt: extra.settledAt ?? '',
    unsettledAt: '',
    snoozedUntil: extra.snoozedUntil ?? '',
    snoozedAt: extra.snoozedAt ?? '',
    pinnedAt: extra.pinnedAt ?? '',
    pinOrderKey: '',
    activeOrderKey: '',
    autoSettleDisabledAt: '',
    latestUserMessageAt: extra.latestUserMessageAt ?? '2026-01-01T00:00:00.000Z',
    latestUserAuthoredMessageAt: '',
    lastVisitedAt: '',
    pendingRequestId: '',
    pendingKind: extra.pendingKind ?? '',
    pendingAt: '',
    pendingUserOnly: false,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    titleRegenerationRequestId: '',
    titleRegenerationStartedAt: '',
    lineageRelationship: '',
    lineageParentThreadId: '',
    lineageSideChat: false,
    lineageWorkflowStep: false,
    delegatedFromEnvironmentId: '',
    delegatedFromThreadId: '',
    lastSnoozeWakeAt: '',
    pendingBackgroundTasks: [],
    goal: undefined,
    deletedAt: '',
    projectIcon: undefined,
    ...extra
  };
}

function makeShelves(overrides = {}) {
  return {
    workingShelfEnabled: true,
    pinned: [],
    active: [],
    working: [],
    snoozed: [],
    settled: [],
    matches: [],
    workingCount: 0,
    snoozedCount: 0,
    settledCount: 0,
    ...overrides
  };
}

// ============================================================================
// 1. Thread Groups: Schema Parsing, sameThreadGroup, Command Builder, Grouping
// ============================================================================

test('parseThreadGroup validates upstream ThreadGroup schema boundaries, icons, and optional UI prefs', () => {
  // Valid plain group with trimming
  assert.deepEqual(ThreadGroups.parseThreadGroup({ id: '  grp_Alpha-1  ', name: '  Release 2.0  ' }), {
    id: 'grp_Alpha-1',
    name: 'Release 2.0'
  });

  // Valid icons (emoji, lucide, monogram) + optional local UI color/collapsed
  assert.deepEqual(
    ThreadGroups.parseThreadGroup({
      id: 'g-emoji',
      name: 'Launch',
      icon: { kind: 'emoji', emoji: '🚀' },
      color: 'Emerald',
      collapsed: true
    }),
    {
      id: 'g-emoji',
      name: 'Launch',
      icon: { kind: 'emoji', emoji: '🚀' },
      color: 'emerald',
      collapsed: true
    }
  );
  assert.deepEqual(
    ThreadGroups.parseThreadGroup({
      id: 'g-lucide',
      name: 'Infra',
      icon: { kind: 'lucide', name: 'Rocket', color: 'BLUE' }
    }),
    {
      id: 'g-lucide',
      name: 'Infra',
      icon: { kind: 'lucide', name: 'rocket', color: 'blue' }
    }
  );
  assert.deepEqual(
    ThreadGroups.parseThreadGroup({
      id: 'g-mono',
      name: 'Backend',
      icon: { kind: 'monogram', text: 'BE', color: 'rose' }
    }),
    {
      id: 'g-mono',
      name: 'Backend',
      icon: { kind: 'monogram', text: 'BE', color: 'rose' }
    }
  );

  // Exact length limits: id <= 64, name <= 80
  assert.ok(ThreadGroups.parseThreadGroup({ id: 'a'.repeat(64), name: 'b'.repeat(80) }) !== null);
  assert.equal(ThreadGroups.parseThreadGroup({ id: 'a'.repeat(65), name: 'ok' }), null);
  assert.equal(ThreadGroups.parseThreadGroup({ id: 'ok', name: 'b'.repeat(81) }), null);

  // Invalid id characters (must match /^[a-zA-Z0-9_-]+$/)
  for (const badId of ['', '   ', 'has space', 'bad.dot', 'bad/slash', '中文id', 'id:colon']) {
    assert.equal(ThreadGroups.parseThreadGroup({ id: badId, name: 'Valid' }), null, 'expected null for id=' + badId);
  }

  // Invalid name control characters (Unicode Cc: C0, DEL, C1)
  for (const badName of ['', '   ', 'line1\nline2', 'tab\there', 'null\u0000byte', 'del\u007fchar', 'c1\u0085nel', 'c1\u009bcsi']) {
    assert.equal(ThreadGroups.parseThreadGroup({ id: 'valid_id', name: badName }), null, 'expected null for name=' + JSON.stringify(badName));
  }

  // Malformed or unknown future icon kind degrades gracefully without dropping valid group
  assert.deepEqual(
    ThreadGroups.parseThreadGroup({
      id: 'g-future',
      name: 'Future Icon',
      icon: { kind: 'svg-url', url: 'https://example.com/x.svg' },
      color: 'not-a-color'
    }),
    { id: 'g-future', name: 'Future Icon' }
  );

  // Non-object inputs
  for (const bad of [null, undefined, 'str', 42, [], { id: 123, name: 'x' }]) {
    assert.equal(ThreadGroups.parseThreadGroup(bad), null);
  }
});

test('sameThreadGroup matches exact upstream equality semantics across null/undefined/icons', () => {
  const same = ThreadGroups.sameThreadGroup;
  assert.equal(same(null, null), true);
  assert.equal(same(undefined, undefined), true);
  assert.equal(same(null, undefined), true);
  assert.equal(same(undefined, null), true);

  const base = { id: 'g1', name: 'Platform' };
  assert.equal(same(base, null), false);
  assert.equal(same(null, base), false);
  assert.equal(same(base, { id: 'g1', name: 'Platform' }), true);
  assert.equal(same(base, { id: 'g1', name: 'Platform', icon: undefined }), true);
  assert.equal(same(base, { id: 'g2', name: 'Platform' }), false);
  assert.equal(same(base, { id: 'g1', name: 'Infra' }), false);

  // Local UI preferences (color/collapsed) do NOT alter upstream wire equality
  assert.equal(
    same({ id: 'g1', name: 'Platform', color: 'blue', collapsed: true }, { id: 'g1', name: 'Platform', color: 'rose', collapsed: false }),
    true
  );

  // Icon equality across emoji, lucide, monogram
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🔥' } },
      { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🔥' } }
    ),
    true
  );
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🔥' } },
      { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🚀' } }
    ),
    false
  );
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🔥' } },
      { id: 'g1', name: 'Ops' }
    ),
    false
  );
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'rocket', color: 'blue' } },
      { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'rocket', color: 'blue' } }
    ),
    true
  );
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'rocket', color: 'blue' } },
      { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'rocket', color: 'red' } }
    ),
    false
  );
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'monogram', text: 'OP', color: 'blue' } },
      { id: 'g1', name: 'Ops', icon: { kind: 'monogram', text: 'OP', color: 'blue' } }
    ),
    true
  );
  assert.equal(
    same(
      { id: 'g1', name: 'Ops', icon: { kind: 'monogram', text: 'OP', color: 'blue' } },
      { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'OP', color: 'blue' } }
    ),
    false
  );
});

test('buildThreadGroupSetCommand builds exact thread.group.set wire payloads and strips local UI prefs', () => {
  // Join group without expectedGroup (expectedGroup key MUST be omitted)
  const join = ThreadGroups.buildThreadGroupSetCommand(
    'thr_123',
    { id: 'grp_launch', name: 'Launch', icon: { kind: 'emoji', emoji: '🚀' }, color: 'emerald', collapsed: true },
    undefined,
    'cmd_1'
  );
  assert.deepEqual(join, {
    type: 'thread.group.set',
    commandId: 'cmd_1',
    threadId: 'thr_123',
    group: { id: 'grp_launch', name: 'Launch', icon: { kind: 'emoji', emoji: '🚀' } }
  });
  assert.equal('expectedGroup' in join, false);
  assert.equal('color' in join.group, false);
  assert.equal('collapsed' in join.group, false);

  // Join group with CAS expectedGroup: null (must currently be ungrouped)
  const joinFromUngrouped = ThreadGroups.buildThreadGroupSetCommand(
    'thr_123',
    { id: 'grp_launch', name: 'Launch' },
    null
  );
  assert.equal(joinFromUngrouped.type, 'thread.group.set');
  assert.ok(joinFromUngrouped.commandId.length > 0);
  assert.equal(joinFromUngrouped.threadId, 'thr_123');
  assert.deepEqual(joinFromUngrouped.group, { id: 'grp_launch', name: 'Launch' });
  assert.equal(joinFromUngrouped.expectedGroup, null);
  assert.equal('expectedGroup' in joinFromUngrouped, true);

  // Leave group (group: null) with expectedGroup CAS
  const leave = ThreadGroups.buildThreadGroupSetCommand(
    'thr_123',
    null,
    { id: 'grp_launch', name: 'Launch', color: 'blue' },
    'cmd_2'
  );
  assert.deepEqual(leave, {
    type: 'thread.group.set',
    commandId: 'cmd_2',
    threadId: 'thr_123',
    group: null,
    expectedGroup: { id: 'grp_launch', name: 'Launch' }
  });

  // Invalid inputs reject cleanly
  assert.throws(() => ThreadGroups.buildThreadGroupSetCommand('', null));
  assert.throws(() => ThreadGroups.buildThreadGroupSetCommand('thr_1', { id: 'bad id', name: 'x' }));
  assert.throws(() => ThreadGroups.buildThreadGroupSetCommand('thr_1', null, { id: 'ok', name: 'bad\nname' }));
  assert.throws(() => ThreadGroups.buildThreadGroupSetCommand('thr_1', null, undefined, '   '));
});

test('groupThreadsByThreadGroup joins cross-project/cross-machine by id, isolates name collisions, and toggles collapse', () => {
  const macGroup = { id: 'grp-release', name: 'Release', icon: { kind: 'lucide', name: 'rocket', color: 'emerald' } };
  const linuxSameGroupNoIcon = { id: 'grp-release', name: 'Release' };
  const otherMachineCollision = { id: 'grp-other-machine', name: 'Release', color: 'amber' };

  const items = [
    makeScopedThread('mac', 't1', { projectId: 'proj-api', environmentId: 'env-mac', group: linuxSameGroupNoIcon }),
    makeScopedThread('mac', 't2', { projectId: 'proj-web', environmentId: 'env-mac', group: null }),
    makeScopedThread('linux', 't3', { projectId: 'proj-mobile', environmentId: 'env-linux', group: macGroup }),
    makeScopedThread('win', 't4', { projectId: 'proj-cli', environmentId: 'env-win', group: otherMachineCollision }),
    makeScopedThread('linux', 't5', { projectId: 'proj-api', environmentId: 'env-linux' })
  ];

  // Expanded state
  const expanded = ThreadGroups.groupThreadsByThreadGroup(items, []);
  assert.equal(expanded.totalCount, 5);
  assert.equal(expanded.groupedCount, 3);
  assert.equal(expanded.ungroupedCount, 2);
  assert.deepEqual(expanded.ungrouped.map((t) => t.id), ['t2', 't5']);
  assert.equal(expanded.groups.length, 2);

  // First group joined across Mac + Linux and proj-api + proj-mobile, enriched with icon from t3
  assert.equal(expanded.groups[0].group.id, 'grp-release');
  assert.equal(expanded.groups[0].totalCount, 2);
  assert.deepEqual(expanded.groups[0].visibleItems.map((t) => t.id), ['t1', 't3']);
  assert.deepEqual(expanded.groups[0].projectIds, ['proj-api', 'proj-mobile']);
  assert.deepEqual(expanded.groups[0].environmentIds, ['env-mac', 'env-linux']);
  assert.deepEqual(expanded.groups[0].group.icon, macGroup.icon);
  assert.equal(expanded.groups[0].accentColor, 'emerald');

  // Second group has same display name 'Release' on a different machine id -> stays separate!
  assert.equal(expanded.groups[1].group.id, 'grp-other-machine');
  assert.equal(expanded.groups[1].totalCount, 1);
  assert.equal(expanded.groups[1].accentColor, 'amber');

  // Collapse toggling hides visibleItems while preserving totalCount and ungrouped rows
  const collapsedIds = ThreadGroups.toggleCollapsedGroupId([], 'grp-release');
  assert.deepEqual(collapsedIds, ['grp-release']);
  const collapsed = ThreadGroups.groupThreadsByThreadGroup(items, collapsedIds);
  assert.equal(collapsed.groups[0].collapsed, true);
  assert.equal(collapsed.groups[0].totalCount, 2);
  assert.equal(collapsed.groups[0].visibleItems.length, 0);
  assert.equal(collapsed.groups[1].collapsed, false);
  assert.equal(collapsed.groups[1].visibleItems.length, 1);

  const flat = ThreadGroups.flattenThreadGroupPartition(collapsed);
  assert.deepEqual(
    flat.map((e) => (e.kind === 'group-header' ? 'H:' + e.section.group.id : 'T:' + e.thread.id)),
    ['H:grp-release', 'T:t2', 'H:grp-other-machine', 'T:t4', 'T:t5']
  );

  // Newer ungrouped threads stay ahead of older grouped/forked threads (no hoisting groups to the front)
  const newestFirst = [
    makeScopedThread('mac', 'u-newest', { group: null }),
    makeScopedThread('mac', 'g-mid-1', { group: macGroup }),
    makeScopedThread('mac', 'u-mid', { group: null }),
    makeScopedThread('mac', 'g-old-1', { group: otherMachineCollision }),
    makeScopedThread('linux', 'g-mid-2', { group: linuxSameGroupNoIcon }),
    makeScopedThread('mac', 'u-oldest', { group: null })
  ];
  const interleaved = ThreadGroups.flattenThreadGroupPartition(
    ThreadGroups.groupThreadsByThreadGroup(newestFirst, [])
  );
  assert.deepEqual(
    interleaved.map((e) => (e.kind === 'group-header' ? 'H:' + e.section.group.id : 'T:' + e.thread.id)),
    ['T:u-newest', 'H:grp-release', 'T:g-mid-1', 'T:g-mid-2', 'T:u-mid', 'H:grp-other-machine', 'T:g-old-1', 'T:u-oldest']
  );

  // Second toggle expands back
  assert.deepEqual(ThreadGroups.toggleCollapsedGroupId(collapsedIds, 'grp-release'), []);
});

// ============================================================================
// 2. Sidebar Row Layout (Exact Upstream Parity) & ThreadRow Projection
// ============================================================================

test('sidebarRowLayoutProblem matches exact upstream rules and error strings across all valid and invalid cases', () => {
  const problem = ThreadGroups.sidebarRowLayoutProblem;
  const stock = ThreadGroups.DEFAULT_STORED_SIDEBAR_ROW_LAYOUT;

  // Valid layouts
  assert.equal(problem({}), null);
  assert.equal(problem(stock), null);
  assert.equal(problem({ ...stock, keep: [] }), null);
  assert.equal(problem({ ...stock, keep: ['middle', 'bottom'] }), null);
  assert.equal(problem({ ...stock, keep: ['bottom', 'middle'] }), null);
  assert.equal(
    problem({
      top: ['projectIcon', 'title:wrap', 'spacer', 'time'],
      middle: ['projectName', 'spacer', 'branch:compact'],
      bottom: ['environment:compact', 'spacer', 'terminals', 'subagents', 'pullRequest', 'issues', 'agents'],
      hidden: []
    }),
    null
  );
  // Up to 6 spacers allowed
  assert.equal(
    problem({
      top: ['spacer', 'projectIcon', 'spacer', 'projectName', 'spacer', 'time'],
      middle: ['spacer', 'title:truncate', 'spacer'],
      bottom: ['environment:wide', 'spacer', 'terminals', 'subagents', 'pullRequest', 'issues', 'agents'],
      hidden: ['branch:wide']
    }),
    null
  );
  // All 11 non-spacer items placed in a single line (other lines omitted)
  assert.equal(
    problem({
      top: ['title', 'projectIcon', 'projectName', 'environment', 'branch', 'terminals', 'pullRequest', 'issues', 'agents', 'subagents', 'time']
    }),
    null
  );

  // Invalid `keep`
  for (const badKeep of [['middle'], ['bottom'], ['top', 'bottom'], ['middle', 'middle'], ['middle', 'bottom', 'top']]) {
    assert.equal(
      problem({ ...stock, keep: badKeep }),
      '`keep` must be [] or ["middle", "bottom"].',
      'keep=' + JSON.stringify(badKeep)
    );
  }

  // Unknown line
  assert.equal(
    problem({ ...stock, footer: ['spacer'] }),
    '"footer" is not a line. Use top, middle, bottom, hidden, keep.'
  );

  // Unknown item / extra colon / empty string
  const expectedItemList = 'title, projectIcon, projectName, environment, branch, terminals, pullRequest, issues, agents, subagents, time, spacer';
  assert.equal(problem({ ...stock, top: ['unknownItem'] }), '"unknownItem" is not an item. Use ' + expectedItemList + '.');
  assert.equal(problem({ ...stock, top: [''] }), '"" is not an item. Use ' + expectedItemList + '.');
  assert.equal(problem({ ...stock, middle: ['title:wrap:extra'] }), '"title:wrap:extra" is not an item. Use ' + expectedItemList + '.');

  // Invalid forms
  assert.equal(problem({ ...stock, middle: ['title:wide'] }), '"title" takes the forms truncate, wrap, not "wide".');
  assert.equal(problem({ ...stock, middle: ['title:'] }), '"title" takes the forms truncate, wrap, not "".');
  assert.equal(problem({ ...stock, bottom: ['environment:wrap'] }), '"environment" takes the forms wide, compact, not "wrap".');
  assert.equal(problem({ ...stock, hidden: ['branch:truncate'] }), '"branch" takes the forms wide, compact, not "truncate".');
  assert.equal(problem({ ...stock, top: ['time:compact'] }), '"time" has no forms.');
  assert.equal(problem({ ...stock, top: ['spacer:wide'] }), '"spacer" has no forms.');

  // Hidden spacer / too many spacers / hidden title
  assert.equal(problem({ ...stock, hidden: ['branch:wide', 'spacer'] }), 'A spacer cannot be hidden. Leave it out.');
  assert.equal(
    problem({
      top: ['spacer', 'spacer', 'spacer', 'projectIcon', 'projectName', 'time'],
      middle: ['spacer', 'spacer', 'title'],
      bottom: ['spacer', 'spacer', 'environment', 'terminals', 'subagents', 'pullRequest', 'issues', 'agents'],
      hidden: ['branch']
    }),
    'Use at most 6 spacers.'
  );
  assert.equal(
    problem({
      top: ['projectIcon', 'projectName', 'time'],
      middle: [],
      bottom: ['environment', 'terminals', 'subagents', 'pullRequest', 'issues', 'agents'],
      hidden: ['branch', 'title']
    }),
    'The title cannot be hidden.'
  );

  // Duplicate item (including different forms)
  assert.equal(
    problem({
      ...stock,
      bottom: ['environment:wide', 'branch:compact', 'terminals', 'subagents', 'pullRequest', 'issues', 'agents'],
      hidden: ['branch:wide']
    }),
    '"branch" appears more than once.'
  );

  // Missing items
  assert.equal(
    problem({ top: ['title', 'time'] }),
    'Place every item. Missing: projectIcon, projectName, environment, branch, terminals, pullRequest, issues, agents, subagents. Put ones to hide in "hidden".'
  );
  assert.equal(
    problem({ keep: [] }),
    'Place every item. Missing: title, projectIcon, projectName, environment, branch, terminals, pullRequest, issues, agents, subagents, time. Put ones to hide in "hidden".'
  );
});

test('parseSidebarRowLayout repairs malformed/partial layouts and resolveThreadRowRenderOptions projects layout + group', () => {
  // Default on null / undefined / {}
  for (const empty of [null, undefined, {}]) {
    const parsed = ThreadGroups.parseSidebarRowLayout(empty);
    assert.equal(parsed.title, 'truncate');
    assert.equal(parsed.environment, 'wide');
    assert.equal(parsed.branch, 'wide');
    assert.deepEqual(parsed.keep, []);
    assert.equal(ThreadGroups.sidebarRowLayoutProblem(ThreadGroups.toStoredSidebarRowLayout(parsed)), null);
  }

  // Tolerant repair: hidden title restored to middle, hidden spacer dropped, >6 spacers capped, duplicates dropped
  const repaired = ThreadGroups.parseSidebarRowLayout({
    top: ['projectIcon', 'spacer', 'spacer', 'spacer', 'spacer', 'spacer', 'spacer', 'spacer', 'time', 'bogus'],
    middle: ['branch:compact', 'branch:wide'],
    bottom: ['environment:compact', 'agents'],
    hidden: ['title:wrap', 'spacer'],
    keep: ['middle', 'bottom']
  });
  assert.equal(repaired.environment, 'compact');
  assert.equal(repaired.branch, 'compact');
  assert.equal(repaired.title, 'truncate'); // hidden title was ignored and repaired to stock middle/truncate
  assert.deepEqual(repaired.keep, ['middle', 'bottom']);
  assert.ok(repaired.middle.includes('title'));
  assert.equal(repaired.top.filter((t) => t === 'spacer').length, 6);
  assert.equal(ThreadGroups.sidebarRowLayoutProblem(ThreadGroups.toStoredSidebarRowLayout(repaired)), null);

  // ThreadRow projection respects titleWrap, compactEnvironment, compactBranch, group, and collapsible lines
  const wrappedLayout = ThreadGroups.parseSidebarRowLayout({
    top: ['projectIcon', 'projectName', 'spacer', 'time'],
    middle: ['title:wrap'],
    bottom: ['environment:compact', 'branch:compact', 'spacer', 'terminals', 'subagents', 'pullRequest', 'issues', 'agents'],
    hidden: [],
    keep: []
  });
  const grp = { id: 'grp_ui', name: 'UI Polish', icon: { kind: 'emoji', emoji: '✨' } };
  const optsWithBranch = ThreadRow.resolveThreadRowRenderOptions(wrappedLayout, {
    label: 'Long thread title',
    projectLabel: 'Harmony',
    environmentLabel: 'Mac',
    branch: 'feat/groups',
    status: '',
    timeLabel: '2分钟',
    lastError: '',
    providerInstanceId: 'claudeAgent',
    group: grp
  });
  assert.equal(optsWithBranch.titleWrap, true);
  assert.equal(optsWithBranch.titleMaxLines, 2);
  assert.equal(optsWithBranch.compactEnvironment, true);
  assert.equal(optsWithBranch.compactBranch, true);
  assert.equal(optsWithBranch.showBottomLine, true);
  assert.equal(optsWithBranch.showBranch, true);
  assert.deepEqual(optsWithBranch.group, grp);

  // Empty collapsible bottom line folds away when keep=[], stays open when keep=['middle','bottom']
  const sparseMeta = {
    label: 'Minimal',
    projectLabel: 'Harmony',
    environmentLabel: '',
    branch: '',
    status: '',
    timeLabel: '刚刚',
    lastError: '',
    providerInstanceId: ''
  };
  assert.equal(ThreadRow.resolveThreadRowRenderOptions(wrappedLayout, sparseMeta).showBottomLine, false);
  const uniformLayout = ThreadGroups.parseSidebarRowLayout({
    ...ThreadGroups.toStoredSidebarRowLayout(wrappedLayout),
    keep: ['middle', 'bottom']
  });
  assert.equal(ThreadRow.resolveThreadRowRenderOptions(uniformLayout, sparseMeta).showBottomLine, true);
  assert.notEqual(ThreadRow.threadRowLayoutSignature(wrappedLayout), ThreadRow.threadRowLayoutSignature(uniformLayout));
});

// ============================================================================
// 3. ThreadBatchBar & ThreadList Self-Contained Multi-Select + Group Collapse
// ============================================================================

async function loadThreadBatchBarClass() {
  const raw = await readFile(new URL('../entry/src/main/ets/components/ThreadBatchBar.ets', import.meta.url), 'utf8');
  const body = raw.split('  build() {')[0] + '}';
  const js = body
    .replace(/^import\s+[^\n]*;\n/gm, '')
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace('@Component\nexport struct ThreadBatchBar', 'export class ThreadBatchBar');
  return (await import(data(compile(js)))).ThreadBatchBar;
}

test('ThreadBatchBar enforces in-flight busy guard against rapid double-taps and recovers on failure', async () => {
  const ThreadBatchBar = await loadThreadBatchBarClass();
  const bar = new ThreadBatchBar();
  bar.selectedCount = 2;
  bar.totalCount = 4;
  assert.equal(bar.isAllSelected(), false);
  assert.equal(bar.actionEnabled('settle'), true);

  let settleCalls = 0;
  let archiveCalls = 0;
  let resolveSettle;
  bar.onSettle = () => {
    settleCalls += 1;
    return new Promise((resolve) => { resolveSettle = resolve; });
  };
  bar.onArchive = () => { archiveCalls += 1; };

  // First tap enters busy state
  const firstRun = bar.dispatchAction('settle');
  assert.equal(bar.busy, true);
  assert.equal(bar.activeAction, 'settle');
  assert.equal(bar.actionEnabled('settle'), false);
  assert.equal(bar.actionEnabled('archive'), false);

  // Rapid second taps on same AND other actions are blocked while in-flight
  assert.equal(await bar.dispatchAction('settle'), false);
  assert.equal(await bar.dispatchAction('archive'), false);
  assert.equal(settleCalls, 1);
  assert.equal(archiveCalls, 0);

  // Resolve in-flight action -> busy clears cleanly
  resolveSettle();
  assert.equal(await firstRun, true);
  assert.equal(bar.busy, false);
  assert.equal(bar.activeAction, '');

  // Async failure resets busy so user can retry cleanly
  bar.onSnooze = async () => { throw new Error('network failed'); };
  assert.equal(await bar.dispatchAction('snooze'), false);
  assert.equal(bar.busy, false);
  assert.equal(bar.activeAction, '');

  // Zero selected items blocks all actions
  bar.selectedCount = 0;
  assert.equal(await bar.dispatchAction('archive'), false);
  assert.equal(archiveCalls, 0);
});

test('ThreadList self-contained multi-select toggles, selects all, prunes disappeared keys, and dispatches all 4 batch actions', async () => {
  const ThreadList = await loadThreadListClass();
  const list = new ThreadList();

  const t1 = makeScopedThread('mac', 't1', { label: 'Fix auth' });
  const t2 = makeScopedThread('mac', 't2', { label: 'Build UI' });
  const t3 = makeScopedThread('linux', 't3', { label: 'Deploy worker' });

  list.capabilities = {
    mac: { settlement: true, snooze: true, pinning: true, pinReorder: true, activeReorder: true, autoSettleOptOut: true, titleRegeneration: true },
    linux: { settlement: true, snooze: false, pinning: true, pinReorder: true, activeReorder: true, autoSettleOptOut: false, titleRegeneration: false }
  };
  list.shelves = makeShelves({ active: [t1, t2, t3] });

  // Normal click navigates via onSelect
  const navigated = [];
  list.onSelect = (t) => navigated.push(t.id);
  list.handleRowClick(t1);
  assert.deepEqual(navigated, ['t1']);
  assert.equal(list.selectionMode, false);

  // Enter selection mode from t1; clicking t2 toggles selection instead of navigating
  list.enterSelectionMode(t1);
  assert.equal(list.selectionMode, true);
  assert.deepEqual(list.selectedKeys, ['mac:t1']);
  list.handleRowClick(t2);
  assert.deepEqual(list.selectedKeys, ['mac:t1', 'mac:t2']);
  assert.deepEqual(navigated, ['t1']);

  // Clicking t1 again deselects it
  list.handleRowClick(t1);
  assert.deepEqual(list.selectedKeys, ['mac:t2']);

  // Select all selects all visible; second select-all clears all
  list.selectAllVisibleThreads();
  assert.deepEqual(list.selectedKeys, ['mac:t1', 'mac:t2', 'linux:t3']);
  list.selectAllVisibleThreads();
  assert.deepEqual(list.selectedKeys, []);

  // Re-select all, then remove t2 from shelves -> onShelvesChanged prunes 'mac:t2' automatically!
  list.selectAllVisibleThreads();
  list.shelves = makeShelves({ active: [t1, t3] });
  list.onShelvesChanged();
  assert.deepEqual(list.selectedKeys, ['mac:t1', 'linux:t3']);

  // Dispatch settle, archive, snooze, group callbacks with live selected ScopedThread[]
  const calls = { settle: [], archive: [], snooze: [], group: [] };
  list.onBatchSettle = async (threads) => { calls.settle.push(threads.map((t) => t.id)); };
  list.onBatchArchive = async (threads) => { calls.archive.push(threads.map((t) => t.id)); };
  list.onBatchSnooze = async (threads) => { calls.snooze.push(threads.map((t) => t.id)); };
  list.onBatchGroup = async (threads) => { calls.group.push(threads.map((t) => t.id)); };

  assert.equal(await list.executeBatchAction('settle'), true);
  assert.deepEqual(calls.settle, [['t1', 't3']]);
  assert.equal(list.selectionMode, false);
  assert.deepEqual(list.selectedKeys, []);

  list.enterSelectionMode(t1);
  assert.equal(await list.executeBatchAction('archive'), true);
  assert.deepEqual(calls.archive, [['t1']]);

  // t3 is on linux where snooze capability is false -> ineligible alone; mixed [t1, t3] dispatches ONLY t1
  list.enterSelectionMode(t3);
  assert.equal(await list.executeBatchAction('snooze'), false);
  assert.deepEqual(calls.snooze, []);
  list.toggleThreadSelection(t1);
  assert.equal(await list.executeBatchAction('snooze'), true);
  assert.deepEqual(calls.snooze, [['t1']]);

  list.enterSelectionMode(t1);
  list.toggleThreadSelection(t3);
  assert.equal(await list.executeBatchAction('group'), true);
  assert.deepEqual(calls.group, [['t1', 't3']]);

  // Failed batch action preserves selection so user can retry
  list.enterSelectionMode(t1);
  list.onBatchArchive = async () => { throw new Error('rpc timeout'); };
  assert.equal(await list.executeBatchAction('archive'), false);
  assert.equal(list.selectionMode, true);
  assert.deepEqual(list.selectedKeys, ['mac:t1']);

  // Local group collapse state + rowKey sensitivity
  list.threadGroupsEnabled = true;
  list.threadGroups = {
    'mac:t1': { id: 'grp-1', name: 'Core' },
    'linux:t3': { id: 'grp-1', name: 'Core' }
  };
  assert.equal(list.hasGroupedActiveThreads(), true);
  assert.equal(list.groupedActiveEntries().length, 3); // 1 header + 2 threads
  list.toggleGroupCollapsed('grp-1');
  assert.deepEqual(list.collapsedGroups, ['grp-1']);
  assert.equal(list.groupedActiveEntries().length, 1); // 1 collapsed header only

  const keyBeforeLayout = list.rowKey(t1);
  list.rowLayout = ThreadGroups.parseSidebarRowLayout({
    ...ThreadGroups.DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
    middle: ['title:wrap']
  });
  assert.notEqual(list.rowKey(t1), keyBeforeLayout);
});

test('Thread list and grouping panels obey HarmonyOS API 20 and resource hygiene', async () => {
  const batchBarSrc = await readFile(new URL('../entry/src/main/ets/components/ThreadBatchBar.ets', import.meta.url), 'utf8');
  const threadListSrc = await readFile(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
  const colorJson = JSON.parse(await readFile(path.join(REPO_ROOT, 'entry/src/main/resources/base/element/color.json'), 'utf8'));
  const validColors = new Set(colorJson.color.map((c) => c.name));
  const mediaDir = path.join(REPO_ROOT, 'entry/src/main/resources/base/media');

  const panels = ['ThreadGroupAssignPanel.ets', 'ThreadGroupEditPanel.ets', 'LabsSettingsPanel.ets'];
  const panelSources = await Promise.all(panels.map(async name =>
    [name, await readFile(path.join(REPO_ROOT, 'entry/src/main/ets/components', name), 'utf8')]));
  for (const [name, src] of [['ThreadBatchBar.ets', batchBarSrc], ['ThreadList.ets', threadListSrc], ...panelSources]) {
    assert.equal(/Circle\s*\(\s*\)\s*\.fill\s*\(/.test(src), false, name + ' must never use Circle().fill(...)');
    assert.equal(/\bany\b/.test(src), false, name + ' must avoid ArkTS-forbidden any type');

    for (const match of src.matchAll(/\$r\(\s*'app\.color\.([a-zA-Z0-9_]+)'\s*\)/g)) {
      assert.ok(validColors.has(match[1]), name + ' references missing color: ' + match[1]);
    }
    for (const match of src.matchAll(/\$r\(\s*'app\.media\.([a-zA-Z0-9_]+)'\s*\)/g)) {
      const base = match[1];
      const found = existsSync(path.join(mediaDir, base + '.svg')) || existsSync(path.join(mediaDir, base + '.png'));
      assert.ok(found, name + ' references missing media resource: ' + base);
    }
  }

  // Self-contained state lives inside ThreadBatchBar & ThreadList (zero new root @State needed in Index.ets)
  assert.ok(batchBarSrc.includes('@State private busy: boolean = false;'));
  assert.ok(threadListSrc.includes('@State private collapsedGroups: string[] = [];'));
  assert.ok(threadListSrc.includes('@State private selectionMode: boolean = false;'));
  assert.ok(threadListSrc.includes('@State private selectedKeys: string[] = [];'));
  assert.ok(threadListSrc.includes("import { stableThreadRowKey } from '../protocol/ThreadListPerf';"));
  assert.ok(threadListSrc.includes('return stableThreadRowKey(thread, {'));
  assert.ok(threadListSrc.includes(".id('thread-list-focus')"));
  assert.ok(threadListSrc.includes('.onKeyPreIme((event: KeyEvent): boolean => this.onSearchKeyPreIme(event))'));
});

// ============================================================================
// 4. Mobile UX Regression Suite: Landscape / Keyboard / IME / Capsule / Anchor
// ============================================================================

test('Mobile UX Regression [Landscape]: split-pane 600vp breakpoint, cutout insets, sheet routing, and focus zone gate', () => {
  // Exact 600vp usable width threshold (including cutout deduction)
  const below = Layout.deriveAdaptiveLayout({ widthVp: 637, heightVp: 390, safeLeftVp: 38 });
  assert.equal(below.usableWidthVp, 599);
  assert.equal(below.usesSplitView, false);

  const atBreakpoint = Layout.deriveAdaptiveLayout({ widthVp: 638, heightVp: 390, safeLeftVp: 38 });
  assert.equal(atBreakpoint.usableWidthVp, 600);
  assert.equal(atBreakpoint.usesSplitView, true);
  assert.equal(atBreakpoint.isLandscape, true);
  assert.equal(atBreakpoint.isCompactHeight, true);
  assert.equal(atBreakpoint.navRailWidthVp, Layout.NAV_RAIL_COMPACT_WIDTH_VP);
  assert.equal(atBreakpoint.navRailWidthVp + atBreakpoint.sidebarWidthVp + atBreakpoint.detailWidthVp, 600);
  assert.ok(atBreakpoint.sidebarWidthVp >= Layout.SIDEBAR_MIN_WIDTH_VP);
  assert.ok(atBreakpoint.detailWidthVp >= Layout.DETAIL_MIN_WIDTH_VP);

  // Wide tablet landscape switches to wide nav rail & scales/caps sidebar cleanly up to 340vp
  const tablet1024 = Layout.deriveAdaptiveLayout({ widthVp: 1024, heightVp: 768 });
  assert.equal(tablet1024.usesSplitView, true);
  assert.equal(tablet1024.navRailWidthVp, Layout.NAV_RAIL_WIDE_WIDTH_VP);
  assert.equal(tablet1024.sidebarWidthVp, 328);
  const tabletWide = Layout.deriveAdaptiveLayout({ widthVp: 1120, heightVp: 720 });
  assert.equal(tabletWide.navRailWidthVp, Layout.NAV_RAIL_WIDE_WIDTH_VP);
  assert.equal(tabletWide.sidebarWidthVp, Layout.SIDEBAR_MAX_WIDTH_VP);
  assert.equal(Layout.resolveSheetKind('filter', true), 'side');
  assert.equal(Layout.resolveSheetKind('mcp-app', true), 'center');
  assert.equal(Layout.resolveSheetKind('filter', false), 'bottom');

  // Focus zone highlight only activates in landscape list zone with no panel open
  assert.equal(Keyboard.shouldShowListSelectionHighlight(true, true, false, 'list', false), true);
  assert.equal(Keyboard.shouldShowListSelectionHighlight(true, true, false, 'chat', false), false);
  assert.equal(Keyboard.shouldShowListSelectionHighlight(true, true, false, 'list', true), false);
  assert.equal(Keyboard.shouldShowListSelectionHighlight(false, true, false, 'list', false), false);
});

test('Mobile UX Regression [External Keyboard]: shortcuts, layered Escape, and arrow navigation', () => {
  const ctx = (extra = {}) => ({
    foreground: true,
    composing: false,
    textFocused: false,
    composerFocused: false,
    blocked: false,
    busy: false,
    unknownSubmission: false,
    canSend: true,
    canSearch: true,
    canSearchChat: true,
    canScrollChat: true,
    canNewTask: true,
    canBack: true,
    canListNavigate: true,
    canJumpThread: true,
    canToggleSidebar: true,
    ...extra
  });
  const press = (keyCode, mods = {}, c = {}) => new Keyboard.KeyboardCommands().handle(
    { keyCode, down: true, keyboard: true, deviceId: 1, ctrl: false, alt: false, shift: false, meta: false, ...mods },
    ctx(c)
  );

  // Context-aware search, sidebar toggle, quick jump, and guarded send
  assert.equal(press(Keyboard.KEY_F, { meta: true }, { focusZone: 'list' }), 'search-list');
  assert.equal(press(Keyboard.KEY_F, { meta: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'search-chat');
  assert.equal(press(Keyboard.KEY_K, { ctrl: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'search-list');
  assert.equal(press(Keyboard.KEY_B, { meta: true }, { focusZone: 'chat' }), 'toggle-sidebar');
  assert.equal(press(Keyboard.KEY_N, { ctrl: true }, { focusZone: 'list' }), 'new-task');
  assert.equal(press(Keyboard.KEY_3, { meta: true }, { focusZone: 'chat' }), 'jump-thread:2');
  assert.equal(press(Keyboard.KEY_ENTER, {}, { focusZone: 'chat', composerFocused: true, textFocused: true }), '');
  assert.equal(press(Keyboard.KEY_ENTER, { meta: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'send');

  // Layered Escape priority
  assert.equal(press(Keyboard.KEY_ESCAPE, {}, { panelOpen: true }), 'dismiss-panel');
  assert.equal(press(Keyboard.KEY_ESCAPE, {}, { focusZone: 'chat', composerFocused: true, mentionOpen: true }), 'close-mention');
  assert.equal(press(Keyboard.KEY_ESCAPE, {}, { focusZone: 'chat', chatSearchOpen: true }), 'close-chat-search');
  assert.equal(press(Keyboard.KEY_ESCAPE, {}, { focusZone: 'list', listSearchOpen: true }), 'close-list-search');
  assert.equal(press(Keyboard.KEY_ESCAPE, {}, { focusZone: 'chat', composerFocused: true }), 'focus-list');
  assert.equal(press(Keyboard.KEY_ESCAPE, {}, { focusZone: 'list', listSearchOpen: false }), 'consume-escape');

  // Arrow navigation in list & visibleThreadListEntries stepping
  assert.equal(press(Keyboard.KEY_DOWN, {}, { focusZone: 'list' }), 'list-down');
  assert.equal(press(Keyboard.KEY_UP, {}, { focusZone: 'list' }), 'list-up');
  assert.equal(press(Keyboard.KEY_ENTER, {}, { focusZone: 'list' }), 'list-open');

  const tA = makeScopedThread('e1', 'a');
  const tB = makeScopedThread('e1', 'b');
  const entries = Keyboard.visibleThreadListEntries(makeShelves({ active: [tA, tB] }), {
    query: '',
    searchOpen: false,
    hasFilters: false,
    loading: false,
    selectedKey: 'e1:a',
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: true,
    settledLimit: 10
  });
  assert.equal(Keyboard.stepFocusedThreadEntry(entries, 'e1:a', 1)?.key, 'e1:b');
  assert.equal(Keyboard.stepFocusedThreadEntry(entries, 'e1:b', -1)?.key, 'e1:a');
});

test('Mobile UX Regression [Soft Keyboard / IME]: composingText guard blocks all shortcut hijacking in protocol and Index.ets', async () => {
  const k = new Keyboard.KeyboardCommands();
  const composingCtx = {
    foreground: true,
    composing: true,
    textFocused: true,
    composerFocused: true,
    searchFocused: true,
    chatSearchOpen: true,
    chatSearchFocused: true,
    focusZone: 'chat',
    blocked: false,
    busy: false,
    unknownSubmission: false,
    canSend: true,
    canSearch: true,
    canSearchChat: true,
    canScrollChat: true,
    canNewTask: true,
    canBack: true,
    canListNavigate: true,
    canJumpThread: true,
    canToggleSidebar: true
  };
  const guardedChords = [
    [Keyboard.KEY_ESCAPE, {}],
    [Keyboard.KEY_ENTER, { meta: true }],
    [Keyboard.KEY_ENTER, { ctrl: true }],
    [Keyboard.KEY_F, { meta: true }],
    [Keyboard.KEY_K, { ctrl: true }],
    [Keyboard.KEY_N, { meta: true }],
    [Keyboard.KEY_B, { meta: true }],
    [Keyboard.KEY_1, { meta: true }],
    [Keyboard.KEY_UP, { alt: true }],
    [Keyboard.KEY_DOWN, {}],
    [Keyboard.KEY_PAGE_UP, {}],
    [Keyboard.KEY_PAGE_DOWN, {}],
    [Keyboard.KEY_LEFT_BRACKET, { meta: true }]
  ];
  for (const [keyCode, mods] of guardedChords) {
    assert.equal(
      k.handle({ keyCode, down: true, keyboard: true, deviceId: 1, ctrl: false, alt: false, shift: false, meta: false, ...mods }, composingCtx),
      '',
      'IME composing MUST block shortcut for keyCode=' + keyCode
    );
    k.reset();
  }

  // Verify real Index.ets & ThreadList.ets wire PreviewText composing guard end-to-end
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  const threadListSrc = await readFile(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
  assert.ok(indexSrc.includes('composing: this.composingText || this.searchComposingText || this.chatSearchComposingText'));
  assert.ok(indexSrc.includes('this.composingText = !!previewValue;'));
  assert.ok(indexSrc.includes('if (!this.composingText) {'));
  assert.ok(indexSrc.includes('!context.composing'));
  assert.ok(threadListSrc.includes('this.onSearchComposingChange(!!(preview?.value));'));
});

test('Mobile UX Regression [Floating Status Capsule]: visibility, priority hierarchy, and reconnect debounce', () => {
  const baseThread = Projects.threadView({
    id: 't-main',
    projectId: 'p1',
    title: 'Main',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    status: 'idle'
  });
  const baseInput = (overrides = {}) => ({
    draftMode: false,
    ready: true,
    connecting: false,
    offline: false,
    environmentLabel: 'Mac Studio',
    connectionError: '',
    unknown: false,
    pendingActionCount: 0,
    canOperateThread: true,
    canForceStop: true,
    forceStopping: false,
    backgroundStopPending: false,
    nowMs: Date.parse('2026-01-01T00:02:00.000Z'),
    threadSynced: true,
    runs: [],
    turnItems: [],
    messages: [],
    subagents: [],
    providerThreads: [],
    nodes: [],
    details: { id: 't-main' },
    shellThread: baseThread,
    allThreads: [],
    selectedLocalId: 'local-1',
    queuedCount: 0,
    browserPreviewCount: 0,
    hasWorktreeSetupCard: false,
    supportsSnooze: true,
    supportsSettlement: true,
    ...overrides
  });

  // Draft mode hides capsule completely
  assert.equal(FloatingStatus.deriveFloatingCapsuleModel(baseInput({ draftMode: true, queuedCount: 3 })).visible, false);

  // Idle synced thread with no extras stays hidden
  assert.equal(FloatingStatus.deriveFloatingCapsuleModel(baseInput()).visible, false);

  // Priority 1: Disconnected/offline beats stop & action-needed
  const offlineCap = FloatingStatus.deriveFloatingCapsuleModel(baseInput({
    ready: false,
    offline: true,
    pendingActionCount: 2
  }));
  assert.equal(offlineCap.visible, true);
  assert.equal(offlineCap.status?.kind, 'connection');
  assert.equal(offlineCap.status?.label, '当前离线');

  // Priority 2: Run stop beats pending actions & working
  const stopCap = FloatingStatus.deriveFloatingCapsuleModel(baseInput({
    pendingActionCount: 1,
    runs: [{ id: 'r1', ordinal: 1, status: 'running', startedAt: '2026-01-01T00:01:00.000Z' }],
    turnItems: [{ id: 'i1', runId: 'r1', type: 'run_interrupt_request', unresponsiveAt: '2026-01-01T00:01:30.000Z' }]
  }));
  assert.equal(stopCap.status?.kind, 'stop');
  assert.equal(stopCap.status?.actionKind, 'force-stop');

  // Priority 3: Action needed beats compacting & working
  const actionCap = FloatingStatus.deriveFloatingCapsuleModel(baseInput({
    pendingActionCount: 2,
    runs: [{ id: 'r1', ordinal: 1, status: 'running', startedAt: '2026-01-01T00:01:00.000Z' }]
  }));
  assert.equal(actionCap.status?.kind, 'action-needed');

  // Priority 4: Working duration capsule
  const workingCap = FloatingStatus.deriveFloatingCapsuleModel(baseInput({
    runs: [{ id: 'r1', ordinal: 1, status: 'running', startedAt: '2026-01-01T00:01:30.000Z' }]
  }));
  assert.equal(workingCap.status?.kind, 'working');
  assert.equal(workingCap.status?.label, '运行中 30s');

  // Auxiliary segments (browser preview / queued messages) keep capsule visible even without status
  const previewOnly = FloatingStatus.deriveFloatingCapsuleModel(baseInput({ browserPreviewCount: 2, queuedCount: 1 }));
  assert.equal(previewOnly.visible, true);
  assert.equal(previewOnly.status, undefined);
  assert.equal(previewOnly.browserPreview?.count, 2);
  assert.equal(previewOnly.queuedCount, 1);

  // Reconnect flicker suppression (<400ms) & delayed connection error (>=5000ms)
  let ui = FloatingStatus.initialDelayedConnectionUiState();
  ui = FloatingStatus.stepDelayedConnectionUi(ui, { ready: true, connecting: false, offline: false, error: '', nowMs: 1000 }).state;
  const transient = FloatingStatus.stepDelayedConnectionUi(ui, { ready: false, connecting: true, offline: false, error: 'drop', nowMs: 1200 });
  assert.equal(transient.suppressConnecting, true);
  assert.equal(transient.showError, false);
  const settledErr = FloatingStatus.stepDelayedConnectionUi(transient.state, { ready: false, connecting: true, offline: false, error: 'drop', nowMs: 6300 });
  assert.equal(settledErr.suppressConnecting, false);
  assert.equal(settledErr.showError, true);
});

test('Mobile UX Regression [Bottom Reading Anchor & Prepend Scroll Restoration]: MessageSource delta, Index.ets anchor, and perf stability', async () => {
  // Compile MessageSource.ets and verify delta classification + listener events
  const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
  const rawSource = await readFile(new URL('../entry/src/main/ets/components/MessageSource.ets', import.meta.url), 'utf8');
  const compiledSource = rawSource
    .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
    .replace('implements IDataSource', '')
    .replace(/\bDataChangeListener\b/g, 'any');
  const { classifyMessageListUpdate, MessageSource } = await import(data(compile(compiledSource)));

  const msg = (id, text, streaming = false) => ({ id, role: 'assistant', text, streaming, timestamp: '' });
  const m1 = msg('m1', 'first');
  const m2 = msg('m2', 'second', true);
  const m2Updated = msg('m2', 'second + delta', false);
  const m3 = msg('m3', 'third');
  const old0 = msg('m0', 'older-0');
  const old1 = msg('m00', 'older-1');

  const source = new MessageSource();
  const events = [];
  source.registerDataChangeListener({
    onDataReloaded: () => events.push(['reload']),
    onDataAdd: (idx) => events.push(['add', idx]),
    onDataChange: (idx) => events.push(['change', idx])
  });

  // Initial load -> reload
  assert.equal(source.updateWithDelta([m1, m2]).kind, 'reload');
  // Unchanged -> noop
  assert.equal(source.updateWithDelta([m1, m2]).kind, 'noop');
  // Streaming text delta in-place -> update
  const upd = source.updateWithDelta([m1, m2Updated]);
  assert.equal(upd.kind, 'update');
  assert.deepEqual(upd.changedIndices, [1]);
  // New message at bottom -> append
  const app = source.updateWithDelta([m1, m2Updated, m3]);
  assert.equal(app.kind, 'append');
  assert.equal(app.appendedCount, 1);
  assert.deepEqual(app.addedIndices, [2]);
  // Loading older history at top -> prepend with exact prependedCount for scroll anchor restoration!
  const prep = source.updateWithDelta([old1, old0, m1, m2Updated, m3]);
  assert.equal(prep.kind, 'prepend');
  assert.equal(prep.prependedCount, 2);
  assert.deepEqual(prep.addedIndices, [0, 1]);
  assert.equal(source.lastPrependedCount, 2);
  assert.equal(classifyMessageListUpdate([m1, m2], [m3]).kind, 'reload');

  // Verify Index.ets wires prepend scroll restoration + bottom reading anchor + FloatingStatusCapsule scrollToEnd
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.ok(indexSrc.includes("if (messageDelta.kind === 'prepend' && messageDelta.prependedCount > 0 && this.page === 'chat')"));
  assert.ok(indexSrc.includes('this.scroller.scrollToIndex(Math.max(0, this.chatScrollIndex + messageDelta.prependedCount), false, ScrollAlign.START);'));
  assert.ok(indexSrc.includes('this.chatAwayFromBottom = this.messages.length > 0 && !this.scroller.isAtEnd();'));
  assert.ok(indexSrc.includes('showScrollToEnd: this.chatAwayFromBottom && this.messages.length > 0'));
  assert.ok(indexSrc.includes('this.scroller.scrollEdge(Edge.Bottom);'));

  // Verify ThreadListPerf keeps workspace signature stable across streaming ticks within the same minute
  const t0 = 60_000 * 30_000_000 + 5_000;
  const sigInput = (nowMs) => ({
    environments: [{ localId: 'e1', shellChangeSeq: 3, shellLiveSyncEpoch: 1, ready: true }],
    environmentFilter: '',
    projectFilterKey: '',
    projectFilterRefs: [],
    query: '',
    searchHitsSignature: '',
    selectedKey: 'e1:t1',
    sortOrder: 'updated_at',
    workingShelfEnabled: true,
    nowMs,
    nextSnoozeExpiryMs: 0
  });
  assert.equal(
    ThreadListPerf.computeWorkspaceRebuildSignature(sigInput(t0)),
    ThreadListPerf.computeWorkspaceRebuildSignature(sigInput(t0 + 25_000))
  );
  assert.notEqual(
    ThreadListPerf.computeWorkspaceRebuildSignature(sigInput(t0)),
    ThreadListPerf.computeWorkspaceRebuildSignature(sigInput(t0 + 60_000))
  );
});

test('Batch select all and keyboard navigation agree on collapsed groups, selected tail rows and folder previews', async () => {
  const ThreadList = await loadThreadListClass();
  const list = new ThreadList();
  const group = { id: 'g', name: 'Release' };
  const grouped = (id, local = 'mac') => ({ ...makeScopedThread(local, id), group });
  const pinned = [grouped('same'), grouped('same', 'linux')];
  const active = Array.from({ length: 8 }, (_, i) => makeScopedThread('mac', 'a' + i));
  const settled = [grouped('s1'), makeScopedThread('mac', 'plain'), grouped('tail')];
  const shelves = makeShelves({ pinned, active, settled, settledCount: 3 });
  const scope = Projects.buildProjectGroups([{
    localId: 'mac', environmentId: 'env-mac', id: 'proj-1', label: 'Project', workspaceRoot: '/work',
    isScratch: false, archivedAt: '', pinnedAt: ''
  }], 'separate')[0];
  Object.assign(list, {
    shelves, threadGroupsEnabled: true, threadGroupEnabledByLocalId: { mac: true, linux: true },
    threadGroups: { 'mac:same': group, 'linux:same': group, 'mac:s1': group, 'mac:tail': group },
    toggledThreadGroups: ['g'], selectedKey: 'linux:same', settledLimit: 2,
    settledShelfExpanded: true, projectFolderScopes: [scope], boringSidebarEnabled: true
  });
  const check = expected => {
    const projectFolders = Projects.buildProjectFolderSections({
      scopes: [scope], activeThreads: active, selectedKey: list.selectedKey, filterActive: false,
      collapsedKeys: list.collapsedProjectFolders, showAllKeys: list.showAllProjectFolders
    });
    const keys = Keyboard.visibleThreadListEntries(shelves, {
      query: '', selectedKey: list.selectedKey, toggledThreadGroups: list.toggledThreadGroups,
      settledLimit: 2, settledShelfExpanded: list.settledShelfExpanded, projectFolders
    }).map(entry => entry.key);
    assert.deepEqual(keys, expected);
    list.selectedKeys = [];
    list.selectAllVisibleThreads();
    assert.deepEqual(list.selectedKeys, expected);
  };
  list.selectionMode = true;
  check(['linux:same', 'mac:a0', 'mac:a1', 'mac:a2', 'mac:a3', 'mac:a4', 'mac:a5', 'mac:plain']);
  list.collapsedProjectFolders = [scope.key];
  list.selectedKey = 'mac:a7';
  check(['mac:a7', 'mac:plain']);
  list.selectedKey = 'mac:tail';
  check(['mac:tail', 'mac:plain']);
  list.settledShelfExpanded = false;
  check(['mac:tail']);
});
