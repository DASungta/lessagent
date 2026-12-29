// Contract examples from client-runtime/state/{threadGroups,threadList,threadListLayout,
// homeProjectScopes}.ts at 03fcd6265a3. No checkout of the upstream repo needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadThreadListClass } from './load-thread-list.mjs';
import { resolveGroupedRowVisibility } from '../entry/src/main/ets/protocol/ThreadRow.ts';
import { compile, coreUrl, projectsUrl, threadGroupsUrl } from './load-core.mjs';

const P = await import(projectsUrl);
const G = await import(threadGroupsUrl);
const source = name => readFile(new URL('../entry/src/main/ets/' + name, import.meta.url), 'utf8');
const at = day => new Date(Date.UTC(2026, 0, day)).toISOString();
const group = { id: 'release', name: 'Release' };
const other = { id: 'another', name: 'Release' };
const snooze = { snoozedAt: at(9), snoozedUntil: at(12) };
const settled = { settledOverride: 'settled', settledAt: at(9) };
const pin = { pinnedAt: at(5), pinOrderKey: 'a' };
const ids = rows => rows.map(row => row.id);
const key = row => row.localId + ':' + row.id;
const caps = { settlement: true, snooze: true, pinning: true, threadGroups: true };

function thread(id, { localId = 'a', day = 1, ...fields } = {}) {
  const row = P.threadView({
    id, title: id, projectId: 'p', createdAt: at(day), updatedAt: at(day),
    latestUserMessageAt: at(day), status: 'idle',
    modelSelection: { model: 'one', instanceId: 'provider' }, ...fields
  });
  return P.scopedThreadView(row, localId, 'env-' + localId, localId, 'Repo');
}

function shelves(threads, options = {}) {
  return P.buildThreadShelves({
    threads, environmentId: '', projectRefs: [], query: '', searchHits: {}, nowMs: Date.parse(at(10)),
    capabilities: { a: caps, b: caps }, sortOrder: 'updated_at', selectedKey: '',
    workingShelfEnabled: true, threadGroupsEnabledByLocalId: { a: true, b: true }, ...options
  });
}

test('Pinned absorbs active siblings across machines but leaves parked members and unrelated names in place', () => {
  const rows = [
    thread('pin', { group, ...pin }), thread('live', { group, localId: 'b', status: 'running' }),
    thread('plain', { status: 'running' }), thread('name', { group: other, status: 'running' }),
    thread('sleep', { group, ...pin, ...snooze }), thread('done', { group, ...pin, ...settled }),
    thread('archived', { group, archivedAt: at(8) })
  ];
  const result = shelves(rows);
  assert.deepEqual(ids(result.pinned), ['pin', 'live']);
  assert.deepEqual(ids(result.active), ['name']);
  assert.deepEqual(ids(result.working), ['plain']);
  assert.deepEqual(ids(result.snoozed), ['sleep']);
  assert.deepEqual(ids(result.settled), ['done']);
  assert.equal(rows[1].pinnedAt, '', 'promoting the row must not persist another pin');
  assert.deepEqual(ids(shelves(rows, { environmentId: 'b' }).active), ['live']);
  const search = shelves(rows, { query: 'live' });
  assert.deepEqual(ids(search.matches), ['live']);
  assert.equal(search.pinned.length + search.active.length + search.working.length, 0);
});

test('Active and Snoozed put blocks first, Pinned retains the position of each first pin', () => {
  const rows = [
    thread('plain', { day: 5 }), thread('a1', { group, day: 4 }),
    thread('b1', { group: other, day: 3 }), thread('a2', { group, day: 2 }),
    thread('last', { day: 1 })
  ];
  for (const workingShelfEnabled of [true, false]) {
    assert.deepEqual(ids(shelves(rows, { workingShelfEnabled }).active), ['b1', 'a2', 'a1', 'plain', 'last']);
  }
  const parked = rows.map((row, i) => ({ ...row, ...snooze, snoozedUntil: at(12 + i) }));
  assert.deepEqual(ids(shelves(parked).snoozed), ['a1', 'a2', 'b1', 'plain', 'last']);
  const pins = rows.map((row, i) => ({ ...row, ...pin, pinOrderKey: String.fromCharCode(97 + i) }));
  assert.deepEqual(ids(shelves(pins).pinned), ['plain', 'a1', 'a2', 'b1', 'last']);
});

test('Boring Sidebar keeps Active flat in send order and disables Working while retaining the other shelves', () => {
  const rows = [
    thread('a1', { group, day: 4 }), thread('running', { day: 1, latestUserAuthoredMessageAt: at(3), status: 'running' }),
    thread('a2', { group, day: 2 }), thread('pin', { group: other, ...pin }),
    thread('member', { group: other }), thread('done', { ...settled, group }), thread('sleep', { ...snooze, group })
  ];
  const result = shelves(rows, { boringSidebarEnabled: true });
  assert.equal(result.workingShelfEnabled, false);
  assert.equal(result.workingCount, 0);
  assert.deepEqual(ids(result.active), ['a1', 'running', 'a2']);
  assert.deepEqual(ids(result.pinned).sort(), ['member', 'pin']);
  assert.deepEqual(ids(result.settled), ['done']);
  assert.deepEqual(ids(result.snoozed), ['sleep']);
});

test('Later activity and joining a group do not move its origin, even across shelves', () => {
  const earlier = thread('origin', { group, day: 1 });
  const child = thread('child', { group, day: 4, status: 'running', latestRunRequestedAt: at(9) });
  const rows = [child, thread('between', { group: other, day: 2 }), thread('remote', { localId: 'b', group, day: 5 })];
  assert.deepEqual(ids(shelves([...rows, earlier]).active), ['between', 'origin', 'child', 'remote']);
  assert.deepEqual(ids(shelves([...rows, { ...earlier, ...settled }]).active), ['between', 'child', 'remote']);
});

test('Group toggles share Pinned/Active, invert parked defaults and evict only the oldest key', () => {
  const collapsed = (section, toggles) => G.threadGroupCollapsed(section, group.id, toggles);
  const toggle = (toggles, section) => G.toggleThreadGroupCollapse(toggles, section, group.id);
  const sections = ['pinned', 'active', 'snoozed', 'settled'];
  const states = toggles => sections.map(section => collapsed(section, toggles));
  assert.deepEqual(states([]), [false, false, true, true]);
  const active = toggle([], 'active');
  assert.deepEqual(active, ['release']);
  assert.deepEqual(states(active), [true, true, true, true]);
  assert.deepEqual(toggle(active, 'pinned'), []);
  const parked = toggle(toggle(active, 'snoozed'), 'settled');
  assert.deepEqual(parked, ['release', 'snoozed:release', 'settled:release']);
  assert.deepEqual(states(parked), [true, true, false, false]);
  assert.deepEqual(states(toggle(parked, 'snoozed')), [true, true, true, false]);
  const full = Array.from({ length: 200 }, (_, i) => 'g-' + i);
  assert.deepEqual(toggle(full, 'settled'), [...full.slice(1), 'settled:release']);
  assert.equal(full.length, 200);
});

function pr(number, repository = 'org/repo', source = 'manual') {
  return { number, repository, source, snapshot: null, stack: null, host: 'github.com', url: 'https://github.com/' + repository + '/pull/' + number, linkedAt: at(1) };
}

test('Group differences compare each row to the first, including instance, environment-scoped project and all PRs', () => {
  const first = thread('first', { group, pullRequests: [pr(1)] });
  for (let mask = 0; mask < 16; mask++) {
    const environment = Boolean(mask & 1);
    const model = Boolean(mask & 2);
    const pullRequest = Boolean(mask & 4);
    const project = Boolean(mask & 8);
    const last = thread('last', {
      group, localId: environment ? 'b' : 'a', projectId: project ? 'q' : 'p',
      modelSelection: { instanceId: model ? 'different' : 'provider', model: 'one' },
      pullRequests: pullRequest ? [pr(1), pr(2)] : [pr(1)]
    });
    const result = G.computeGroupDifferences([first, { ...first, id: 'middle' }, last]);
    // The layout supports all 16 combinations. Runtime project keys also include
    // the environment, so a cross-machine comparison always changes that key.
    const multiline = Number(environment) + Number(model) + Number(pullRequest) > 1;
    const visibility = resolveGroupedRowVisibility({ environment, model, pullRequest, project, multiline });
    assert.deepEqual(visibility, {
      showProjectIcon: project, showEnvironment: environment, showAgents: model,
      showPullRequest: pullRequest, multiline,
      minimal: mask === 0
    }, 'visibility mask ' + mask);
    assert.deepEqual([result.environment, result.model, result.pullRequest, result.project, result.multiline],
      [environment, model, pullRequest, environment || project, multiline],
      'changed dimensions ' + mask.toString(2).padStart(4, '0'));
  }
  assert.equal(G.computeGroupDifferences([first, { ...first, model: 'two' }]).model, true);
});

test('PR identity ignores order and dismissed stack links, dedupes forks and includes legacy fallback', () => {
  const a = thread('a', { group, pullRequests: [pr(1), pr(2), pr(3, 'org/repo', 'stack-dismissed')] });
  const b = thread('b', { group, pullRequests: [pr(2), pr(1)] });
  const legacy = { projectId: 'p', repository: 'org/repo', number: 1, url: pr(1).url };
  const c = thread('c', { group, linkedPullRequest: legacy });
  const d = thread('d', { group, branchPullRequest: { ...legacy, url: 'https://git.example.org/org/repo/pull/1' } });
  assert.equal(G.computeGroupDifferences([a, b]).pullRequest, false);
  assert.equal(G.computeGroupDifferences([thread('one', { group, pullRequests: [pr(1)] }), c]).pullRequest, false);
  assert.equal(G.computeGroupDifferences([c, d]).pullRequest, true);
  assert.equal(G.threadGroupPullRequestCount([a, b, c]), 2);
  assert.equal(G.threadGroupPullRequestCount([a, b, c, d]), 3);
  assert.equal(G.threadGroupPullRequestCount([thread('none')]), 0);
});

test('Unpin reaches hidden pins only, while rename and dissolve reach every non-archived group member', () => {
  const visible = [thread('pin', { group, ...pin }), thread('sibling', { group })];
  const all = [...visible, thread('sleep', { group, ...pin, ...snooze }),
    thread('done', { group, ...pin, ...settled }), thread('pin', { localId: 'b', group, ...pin }),
    thread('hidden', { projectId: 'q', group }), thread('archived', { group, ...pin, archivedAt: at(3) }),
    thread('another', { group: other, ...pin })];
  const pins = G.threadGroupPinTargets('pinned', group.id, visible, all);
  assert.deepEqual(pins.map(key).sort(), ['a:done', 'a:pin', 'a:sleep', 'b:pin']);
  assert.deepEqual(G.threadGroupPinTargets('active', group.id, visible, all).map(key), visible.map(key));
  assert.deepEqual(G.threadGroupEditTargets(all, group.id).map(key).sort(),
    ['a:done', 'a:hidden', 'a:pin', 'a:sibling', 'a:sleep', 'b:pin']);
});

test('Scoped shelf flags isolate identical thread ids without erasing metadata needed when re-enabled', () => {
  const rows = [thread('same', { group, ...pin }), thread('same', { group, status: 'running', localId: 'b' })];
  const isolated = shelves(rows, { threadGroupsEnabledByLocalId: { a: true, b: false } });
  assert.deepEqual(isolated.pinned.map(key), ['a:same']);
  assert.deepEqual(isolated.working.map(key), ['b:same']);
  assert.equal(isolated.working[0].group ?? null, null);
  assert.equal(isolated.pinned[0].group.id, group.id);
  assert.deepEqual(shelves(rows).pinned.map(key), ['a:same', 'b:same']);
});

test('Shell updates propagate group metadata and remove stale group/PR data after a patch', async () => {
  const { ShellState } = await import(coreUrl);
  const shell = new ShellState();
  const raw = { id: 'live', title: 'Live', projectId: 'p', status: 'running', group, pullRequests: [pr(1)] };
  shell.apply({ kind: 'snapshot', snapshot: { snapshotSequence: 1, threads: [raw], projects: [] } });
  const scoped = () => P.scopedThreadView(shell.threads[0], 'a', 'env-a', 'A', 'Repo');
  assert.deepEqual(ids(shelves([scoped()]).active), ['live']);
  assert.equal(G.threadGroupPullRequestCount([scoped()]), 1);
  const patch = (sequence, patch) => shell.apply({ kind: 'thread.patched', sequence, threadId: 'live', location: 'active', patch });
  patch(2, { group: { ...group, name: 'Renamed' } });
  assert.equal(scoped().group.name, 'Renamed');
  assert.equal(G.threadGroupPullRequestCount([scoped()]), 1);
  patch(3, { group: null, pullRequests: [] });
  assert.deepEqual(ids(shelves([scoped()]).working), ['live']);
  assert.equal(G.threadGroupPullRequestCount([scoped()]), 0);
  patch(4, { group: { id: 2, name: false }, pullRequests: [null, {}] });
  assert.equal(scoped().group ?? null, null);
  assert.equal(G.threadGroupPullRequestCount([scoped()]), 0);
});

test('Boring send order distinguishes missing authored time from an explicit null and ignores later system activity', () => {
  const rows = [
    thread('explicit-null', { day: 1, latestRunRequestedAt: at(9), latestUserAuthoredMessageAt: null }),
    thread('legacy', { day: 2, latestRunRequestedAt: at(8) }),
    thread('recent', { day: 6, latestUserAuthoredMessageAt: at(3) }),
    thread('authored', { day: 2, latestUserAuthoredMessageAt: at(5), latestRunRequestedAt: at(9) })
  ];
  assert.deepEqual(ids(shelves(rows, { boringSidebarEnabled: true }).active),
    ['legacy', 'recent', 'authored', 'explicit-null']);
});

test('Group membership actions respect archived, settled, snoozed and older icon-less clients', () => {
  const icon = { kind: 'lucide', name: 'bug', color: 'blue' };
  const rows = [
    thread('archived', { group: { ...group, icon: { ...icon, color: 'red' } }, archivedAt: at(4) }),
    thread('no-icon', { group }), thread('icon', { group: { ...group, icon }, ...snooze }),
    thread('done', { group: other, ...settled })
  ];
  assert.deepEqual(G.listedThreadGroups(rows), [{ ...group, icon }]);
  assert.deepEqual(['active', 'pinned', 'snoozed', 'settled'].map(section => G.threadGroupPinnable(section)),
    [true, true, false, false]);
  assert.equal(G.threadGroupName(' \nRelease\tA\u0000'), 'Release A');
  assert.equal(G.threadGroupName('x'.repeat(79) + '🚀'), 'x'.repeat(79));
  assert.equal(G.threadGroupName(' \n '), null);
});

const nowMs = Date.parse(at(10));
const attention = { pendingRuntimeRequest: { id: 'r', kind: 'user_input', createdAt: at(9) } };
const unread = { latestRunCompletedAt: at(9), lastVisitedAt: at(8) };

test('Hidden status priority is attention > failed > working > unread independent of row order', () => {
  const rows = [thread('plain')];
  assert.equal(P.resolveProjectFolderDot(rows, nowMs) ?? null, null);
  for (const [dot, fields] of [['unread', unread], ['working', { status: 'running' }],
    ['failed', { status: 'failed' }], ['attention', attention]]) {
    rows.push(thread(dot, fields));
    assert.equal(P.resolveProjectFolderDot(rows, nowMs), dot);
    assert.equal(P.resolveProjectFolderDot(rows.slice().reverse(), nowMs), dot);
  }
  assert.equal(P.resolveProjectFolderDot([thread('limited', { status: 'failed', lastErrorClass: 'usage_limit' })], nowMs), 'attention');
});

function project(id, { localId = 'a', root = '/work/' + id, ...fields } = {}) {
  const view = P.projectView({
    id, title: id, workspaceRoot: root, createdAt: at(1), updatedAt: at(2), scripts: [], ...fields
  });
  return P.scopedProjectView(view, localId, 'env-' + localId, localId, false);
}

function folders(projectGroups, activeThreads, options = {}) {
  const scopes = P.buildBoringProjectFolderScopes({ projectGroups, threads: activeThreads, filterGroup: options.filterGroup });
  return P.buildProjectFolderSections({
    scopes, activeThreads, collapsedKeys: [], showAllKeys: [], selectedKey: '',
    filterActive: !!options.filterGroup, nowMs, ...options
  });
}

test('Folder grouping follows repository mode and scopes a shared project id by machine', () => {
  const repositoryIdentity = {
    canonicalKey: 'github:org/repo', displayName: 'repo', name: 'repo', rootPath: '/work/repo',
    locator: { source: 'git-remote', remoteName: 'origin', remoteUrl: 'https://github.com/org/repo.git' }
  };
  const projects = [
    project('p', { root: '/work/repo', repositoryIdentity }),
    project('p', { root: '/work/repo', repositoryIdentity, localId: 'b' }),
    project('api', { root: '/work/repo/api', repositoryIdentity })
  ];
  const rows = [thread('one'), thread('two', { localId: 'b' }), thread('api', { projectId: 'api' })];
  for (const [mode, counts] of [['repository', [3]], ['repository_path', [1, 2]], ['separate', [1, 1, 1]]]) {
    const groups = P.buildProjectGroups(projects, mode);
    const sections = folders(groups, rows);
    assert.deepEqual(sections.map(folder => folder.threads.length).sort(), counts, mode);
    assert.deepEqual(ids(sections.flatMap(folder => folder.threads)).sort(), ['api', 'one', 'two']);
  }
});

test('Pinned empty folders stay above activity, archived projects with open rows stay last and filtering keeps an empty scope', () => {
  const groups = P.buildProjectGroups([
    project('empty'), project('p'), project('old'), project('fixed', pin),
    project('archived', { ...pin, archivedAt: at(2) }), project('gone', { archivedAt: at(2) })
  ], 'separate');
  const rows = [thread('recent', { day: 5 }), thread('older', { projectId: 'old', day: 2 }),
    thread('last', { projectId: 'archived', day: 8 })];
  const scope = id => groups.find(g => g.representative.id === id);
  const keys = sections => sections.map(folder => folder.key);
  assert.deepEqual(keys(folders(groups, rows)), ['fixed', 'p', 'old', 'archived'].map(id => scope(id).key));
  assert.deepEqual(keys(folders(groups, [])), [scope('fixed').key]);
  assert.deepEqual(keys(folders(groups, [], { filterGroup: scope('empty') })), [scope('empty').key]);
});

test('Folder preview counts only hidden rows and exposes a selected tail row even while collapsed', () => {
  assert.equal(P.PROJECT_FOLDER_PREVIEW_COUNT, 6);
  const groups = P.buildProjectGroups([project('p')], 'separate');
  const [scope] = groups;
  const rows = Array.from({ length: 9 }, (_, i) => thread('row' + i,
    i === 8 ? attention : i === 7 ? { status: 'running' } : {}));
  const render = options => folders(groups, rows, options)[0];
  const preview = render({});
  assert.deepEqual(ids(preview.visibleThreads), ids(rows.slice(0, 6)));
  assert.equal(preview.hiddenCount, 3);
  assert.equal(preview.dot, 'attention');
  const selectedKey = key(rows[8]);
  const selected = render({ selectedKey });
  assert.deepEqual(ids(selected.visibleThreads), [...ids(rows.slice(0, 6)), 'row8']);
  assert.equal(selected.hiddenCount, 2);
  assert.equal(selected.dot, 'working', 'visible attention row must not contribute to hidden status');
  const all = render({ selectedKey, showAllKeys: [scope.key] });
  assert.deepEqual(ids(all.visibleThreads), ids(rows));
  assert.equal(all.canShowLess, true);
  assert.equal(all.hiddenCount, 0);
  assert.equal(all.dot ?? null, null);
  const closed = render({ selectedKey, collapsedKeys: [scope.key], showAllKeys: [scope.key] });
  assert.deepEqual(ids(closed.visibleThreads), ['row8']);
  assert.equal(closed.hiddenCount, 8);
  assert.equal(closed.canShowLess, false);
  assert.equal(closed.dot, 'working');
});

test('Folder creation prefers an eligible selected checkout and never targets an archived, scratch or unavailable checkout', () => {
  const a = project('p');
  const b = project('p', { localId: 'b' });
  const preferredProjectRef = { localId: 'b', environmentId: 'env-b', projectId: 'p' };
  const scope = { ...P.buildProjectGroups([a], 'separate')[0], projects: [a, b] };
  const pick = (target, canOperate) => P.resolveProjectFolderNewThreadProject({ scope: target, preferredProjectRef, canOperate });
  assert.equal(pick(scope, () => true), b);
  assert.equal(pick(scope, (localId, env) => localId === 'a' && env === 'env-a'), a);
  assert.equal(pick(scope, () => false), undefined);
  assert.equal(pick({ ...scope, archived: true }, () => true), undefined);
  for (const fields of [{ isScratch: true }, { archivedAt: at(4) }]) {
    assert.equal(pick({ ...scope, projects: [a, { ...b, ...fields }] }, () => true), a);
  }
});

test('Protocol modules keep erasable types for Node-based offline checks', async () => {
  const { stripTypeScriptTypes } = await import('node:module');
  for (const file of ['ThreadGroups', 'ThreadRow', 'Projects', 'Keyboard', 'ThreadListPerf', 'LabsSettings']) {
    const raw = await source('protocol/' + file + '.ts');
    assert.doesNotThrow(() => stripTypeScriptTypes(raw, { mode: 'strip' }), file);
  }
});

test('Pure adjacency preserves first positions and group id boundaries, even for interleaved equal names', () => {
  const plain = thread('plain');
  const first = thread('first', { group });
  const between = thread('middle', { group: other });
  const last = thread('last', { group });
  const rows = [plain, first, between, last];
  assert.deepEqual(ids(G.adjacentGroupMembers(rows)), ['plain', 'first', 'last', 'middle']);
  assert.deepEqual(ids(G.adjacentGroupMembers(rows, true)), ['first', 'last', 'middle', 'plain']);
  assert.deepEqual(ids(rows), ['plain', 'first', 'middle', 'last']);
  const pinned = [first];
  const active = [plain, between, last];
  G.placePinnedGroups(pinned, active);
  assert.deepEqual(ids(pinned), ['first', 'last']);
  assert.deepEqual(ids(active), ['plain', 'middle']);
});

const layout = (section, threads, options = {}) => G.layoutThreadGroupSection({
  section, threads, selectedKey: '', toggledGroupKeys: [],
  resolveDot: members => P.resolveProjectFolderDot(members, nowMs), ...options
});

test('A collapsed heading retains precisely the selected scoped row, the full count, icon and highest status', () => {
  const icon = { kind: 'monogram', text: 'R', color: 'blue' };
  const rows = [thread('same', { group, ...attention }), thread('same', { localId: 'b', group })];
  const groupIcons = G.threadGroupIcons([...rows, thread('hidden', { group: { ...group, icon } })]);
  const result = layout('active', rows, { selectedKey: 'b:same', toggledGroupKeys: [group.id], groupIcons });
  assert.equal(result.length, 2);
  const [header, selected] = result;
  assert.equal(header.heading.group.id, group.id);
  assert.deepEqual(header.heading.group.icon, icon);
  assert.equal(header.heading.count, 2);
  assert.equal(header.heading.active, true);
  assert.equal(header.heading.dot, 'attention');
  assert.equal(key(selected.thread), 'b:same');
  assert.equal(selected.memberMeta.groupEnd, true);
  const expanded = layout('active', rows);
  assert.equal(expanded[0].heading.dot ?? null, null);
  assert.equal(expanded[1].memberMeta.groupEnd, false);
  assert.equal(expanded[2].memberMeta.groupEnd, true);
  assert.equal(layout('active', rows, { toggledGroupKeys: [group.id] }).length, 1);
});

test('Only an identical Snoozed wake time moves to the heading, regardless of collapse', () => {
  const a = thread('a', { group, ...snooze });
  const b = thread('b', { group, ...snooze });
  for (const toggledGroupKeys of [[], ['snoozed:release']]) {
    const same = layout('snoozed', [a, b], { toggledGroupKeys });
    assert.equal(same[0].heading.sharedWakeAt, snooze.snoozedUntil);
    const mixed = layout('snoozed', [a, { ...b, snoozedUntil: at(15) }], { toggledGroupKeys });
    assert.ok(!mixed[0].heading.sharedWakeAt);
    if (toggledGroupKeys.length) {
      assert.deepEqual(same.slice(1).map(item => item.memberMeta.suppressWakeLabel), [true, true]);
      assert.deepEqual(mixed.slice(1).map(item => item.memberMeta.suppressWakeLabel), [false, false]);
    }
  }
  assert.ok(!layout('active', [a, b])[0].heading.sharedWakeAt);
});

test('Settled paginates before regrouping, appends selected off-page thread and reports partial loaded membership', () => {
  const rows = ['g1', 'plain', 'g2', 'g3', 'g4'].map((id, i) =>
    thread(id, { group: id === 'plain' ? null : group, ...settled, settledAt: at(9 - i) }));
  const loaded = shelves(rows.slice().reverse()).settled;
  assert.deepEqual(ids(loaded), ids(rows));
  const page = (limit, selected = '', expanded = true) => G.deriveSettledPageWithGroups(loaded, limit, selected, expanded).rendered;
  assert.deepEqual(ids(page(2)), ['g1', 'plain']);
  assert.deepEqual(ids(page(3)), ['g1', 'g2', 'plain']);
  assert.deepEqual(ids(page(2, 'a:g4')), ['g1', 'g4', 'plain']);
  assert.deepEqual(ids(page(2, 'a:g4', false)), ['g4']);
  const partial = layout('settled', page(2), { loaded });
  assert.equal(partial[0].heading.count, 1);
  assert.equal(partial[0].heading.partial, true);
  assert.equal(partial[0].heading.collapsed, true);
  assert.deepEqual(ids(partial.slice(1).map(entry => entry.thread)), ['plain']);
  const full = layout('settled', page(5), { loaded, toggledGroupKeys: ['settled:release'] });
  assert.equal(full[0].heading.count, 4);
  assert.equal(full[0].heading.partial, false);
  assert.deepEqual(ids(full.slice(1).map(entry => entry.thread)), ['g1', 'g2', 'g3', 'g4', 'plain']);
});

test('Group editor validates new icons, supports composed emoji and clears icons deliberately', () => {
  const draft = G.createThreadGroupDraft(group);
  for (const emoji of ['text', '🚀🥳', '']) {
    assert.equal(G.buildEditedThreadGroup({ ...draft, mode: 'emoji', emoji }), null);
  }
  for (const emoji of ['🚀', '👩🏽‍💻', '🇨🇳']) {
    assert.deepEqual(G.buildEditedThreadGroup({ ...draft, mode: 'emoji', emoji }).icon, { kind: 'emoji', emoji });
  }
  for (const letters of ['!!', '🚀', 'abc']) {
    assert.equal(G.buildEditedThreadGroup({ ...draft, mode: 'monogram', letters }), null);
  }
  assert.equal(G.buildEditedThreadGroup({ ...draft, mode: 'monogram', letters: 'ａ中' }).icon.text, 'A中');
  assert.deepEqual(G.buildEditedThreadGroup({ ...draft, mode: 'lucide', iconName: '' }), group);
});

test('Edits preserve concurrent changes to untouched fields and send each member’s original expectedGroup', () => {
  const icon = { kind: 'lucide', name: 'bug', color: 'blue' };
  const draft = G.createThreadGroupDraft({ ...group, icon });
  const live = [
    { id: 'first', group: { ...group, name: 'Concurrent', icon } },
    { id: 'second', group: { ...group, icon: { kind: 'emoji', emoji: '🚀' } } },
    { id: 'moved', group: other }, { id: 'old', group, archivedAt: at(1) }
  ];
  assert.deepEqual(G.planThreadGroupEdits(draft, live), []);
  const renamed = G.planThreadGroupEdits({ ...draft, name: 'Release 2' }, live);
  assert.deepEqual(renamed.map(change => change.thread.id), ['first', 'second']);
  for (const change of renamed) {
    const cmd = G.buildThreadGroupSetCommand(change.thread.id, change.group, change.thread.group);
    assert.deepEqual(cmd.expectedGroup, change.thread.group);
    assert.deepEqual(cmd.group, { ...change.thread.group, name: 'Release 2' });
  }
  const recolored = G.planThreadGroupEdits({ ...draft, color: 'red' }, live);
  assert.equal(recolored[0].group.name, 'Concurrent');
  assert.equal(recolored[0].group.icon.color, 'red');
});

test('A later run of the first member preserves its observed pre-group return position per environment', () => {
  const order = (day, localId = 'a') => ids(shelves([
    thread('rerun-origin', { group, localId, day: 1, latestRunRequestedAt: at(day) }),
    thread('between-groups', { group: other, day: 3 }),
    thread('rerun-child', { group, localId, day: 5 })
  ]).active);
  const original = ['between-groups', 'rerun-origin', 'rerun-child'];
  assert.deepEqual(order(2), original);
  assert.deepEqual(order(8), original, 'a newer run must not shift a group we have already seen');
  assert.deepEqual(order(8, 'b'), ['rerun-origin', 'rerun-child', 'between-groups'],
    'another machine without a previous observation uses the formation time');
});

test('Group layout uses section-scoped heading keys, counts deduped PRs and only tints colored icons', () => {
  for (const [icon, tint] of [[undefined, ''], [{ kind: 'emoji', emoji: '🚀' }, ''],
    [{ kind: 'lucide', name: 'bug', color: 'red' }, 'red']]) {
    const rows = [thread('a', { group: { ...group, icon }, pullRequests: [pr(1)] }),
      thread('b', { group, localId: 'b', pullRequests: [pr(1), pr(2)] })];
    for (const section of ['pinned', 'active', 'snoozed', 'settled']) {
      const toggles = ['settled:release', 'snoozed:release'];
      const [header, first, last] = layout(section, rows, { selectedKey: 'b:b', toggledGroupKeys: new Set(toggles) });
      assert.equal(header.heading.key, 'group:' + section + ':release');
      assert.equal(header.heading.pullRequestCount, 2);
      assert.deepEqual(header.heading.threadKeys, ['a:a', 'b:b']);
      assert.deepEqual(header.heading.environmentIds, ['env-a', 'env-b']);
      assert.equal(header.heading.tintColor, tint);
      assert.equal(first.memberMeta.tintColor, tint);
      assert.equal(last.memberMeta.groupActive, true);
    }
  }
});

test('Collapsed status excludes quiet completions and prioritizes background work that needs the user', () => {
  const quiet = thread('quiet', { ...unread, latestRunQuiet: true });
  const userOnly = thread('action', {
    pendingBackgroundTasks: [{ taskId: 'login', kind: 'command', awaited: true, needsUserAction: true }]
  });
  assert.deepEqual([P.resolveProjectFolderDot([quiet], nowMs), P.resolveProjectFolderDot([userOnly], nowMs)],
    [null, 'attention']);
});

// Run the panels' real event handlers without the ArkUI view DSL.
async function panelInstance(name) {
  const raw = await source('components/' + name + '.ets');
  const fields = raw.split('export struct ' + name + ' {')[1].split(/\n  (?:@Builder|build\(\))/)[0];
  const body = fields.replace(/@(Prop|State)\s+/g, '');
  const Panel = new Function(...Object.keys(G), compile('return class { ' + body + ' }'))(...Object.values(G));
  return new Panel();
}

test('Assign panel searches, validates names, ignores re-entry and surfaces a failed removal', async () => {
  const panel = await panelInstance('ThreadGroupAssignPanel');
  const selected = thread('same', { group });
  const calls = [];
  const destination = { ...other, name: 'Design' };
  let finish;
  Object.assign(panel, {
    thread: selected, groups: [group, destination], currentGroup: group, query: '  DeSi  ',
    onClose: () => calls.push('close'),
    onCreateGroup: async (row, name) => calls.push(['create', key(row), name]),
    onJoinGroup: (row, target) => {
      calls.push(['join', key(row), target.id]);
      return new Promise(resolve => { finish = resolve; });
    },
    onRemoveGroup: async () => { throw Error('offline'); }
  });
  assert.deepEqual(panel.filteredGroups(), [destination]);
  await panel.submitCreate();
  assert.ok(panel.error);
  assert.equal(calls.length, 0);
  panel.newName = '  Next  ';
  await panel.submitCreate();
  await panel.submitJoin(group);
  const pending = panel.submitJoin(destination);
  assert.equal(panel.busy, true);
  await panel.submitJoin(destination);
  finish();
  await pending;
  assert.deepEqual(calls, [['create', 'a:same', 'Next'], 'close', ['join', 'a:same', other.id]]);
  await panel.submitRemove();
  assert.match(panel.error, /offline/);
  assert.equal(panel.busy, false);
});

test('Edit panel preloads the resolved group icon and validates changes before dispatch', async () => {
  const panel = await panelInstance('ThreadGroupEditPanel');
  const icon = { kind: 'lucide', name: 'bug', color: 'blue' };
  const calls = [];
  Object.assign(panel, { group, existingIcon: icon, onSave: async draft => { calls.push(draft); } });
  panel.aboutToAppear();
  assert.deepEqual(panel.previewGroup(), { ...group, icon });
  panel.mode = 'emoji';
  panel.emoji = 'text';
  await panel.submit();
  assert.equal(calls.length, 0);
  assert.match(panel.error, /Emoji/i);
  panel.emoji = '🚀';
  panel.groupName = 'Next';
  await panel.submit();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].originalIcon, icon);
  assert.equal(calls[0].originalName, group.name);
  assert.deepEqual(G.buildEditedThreadGroup(calls[0]), { id: group.id, name: 'Next', icon: { kind: 'emoji', emoji: '🚀' } });
});

test('Sidebar renders sections without top labels and wires group, folder and machine-specific settings through Index', async () => {
  const [list, page, labs] = await Promise.all([
    source('components/ThreadList.ets'), source('pages/Index.ets'), source('components/LabsSettingsPanel.ets')
  ]);
  const build = list.slice(list.indexOf('  build()'));
  assert.doesNotMatch(build, /(?:sectionHeader|Text)\(\s*['"](?:固定|未完成)['"]/);
  for (const fn of ['layoutThreadGroupSection', 'deriveSettledPageWithGroups', 'buildProjectFolderSections',
    'resolveProjectFolderNewThreadProject', 'resolveGroupedRowVisibility']) {
    assert.match(list, new RegExp('\\b' + fn + '(?:<[^>]+>)?\\('), fn);
  }
  const props = ['canTriageByLocalId', 'canOperateByLocalId', 'threadGroupEnabledByLocalId', 'toggledThreadGroups', 'boringSidebarEnabled',
    'sidebarThreadGroupTint', 'projectFolderScopes', 'collapsedProjectFolders', 'onGroupAction',
    'onThreadGroupMenu', 'onToggleThreadGroup', 'onToggleProjectFolder', 'onNewThreadInProject',
    'showAllProjectFolders', 'onToggleProjectFolderShowAll'];
  const start = page.indexOf('ThreadList({');
  assert.ok(start >= 0);
  const pane = page.slice(start, page.indexOf('\n        })', start));
  for (const prop of props) {
    assert.match(list, new RegExp('this\\.' + prop + '\\b'), 'ThreadList should consume ' + prop);
    assert.match(pane, new RegExp('\\b' + prop + '\\s*:'), 'Index should supply ' + prop);
  }
  assert.match(page, /ThreadGroupAssignPanel\(\{/);
  assert.match(page, /ThreadGroupEditPanel\(\{/);
  assert.match(page, /threadGroupsEnabledByLocalId\s*:/);
  assert.match(labs, /'threadGroupsEnabled'\s*,\s*this\.isFirstBetaSetting/);
  assert.match(labs, /onToggle:.*toggleBoringSidebar\(/);
  assert.match(labs, /onToggle:.*toggleSidebarGroupTint\(/);
});

test('Group header and member builders render real entries, a left chevron, optional icon, status, tree, menu and tint', async () => {
  const list = await source('components/ThreadList.ets');
  const builder = name => {
    const start = list.indexOf('  @Builder\n  ' + name + '(');
    assert.ok(start >= 0, name);
    return list.slice(start, list.indexOf('\n  }', start));
  };
  const heading = builder('groupHeadingRow');
  const [sample] = layout('active', [thread('sample', { group })]);
  assert.ok(builder('sectionEntryItem').includes("entry.kind === '" + sample.kind + "'"));
  const chevron = heading.indexOf('ui_chevron_down');
  const icon = heading.indexOf('heading.group.icon');
  const name = heading.indexOf('Text(heading.group.name)');
  assert.ok(chevron >= 0 && chevron < icon && icon < name);
  assert.doesNotMatch(heading.slice(icon, name), /\}\s*else\s*\{|Circle\(|[●•]/);
  assert.match(heading, /heading\.collapsed && heading\.dot/);
  assert.match(heading, /heading\.sharedWakeAt/);
  assert.match(heading, /heading\.partial\s*\?\s*'\+'/);
  assert.match(heading, /\.bindMenu\(this\.groupMenu\(heading\)\)/);
  assert.match(heading, /this\.onToggleThreadGroup\(heading\.section, heading\.group\.id\)/);
  assert.match(heading, /this\.sidebarThreadGroupTint && heading\.tintColor/);
  const member = builder('groupedMemberRow');
  assert.match(member, /border\(\{ width: \{ left: [\d.]+, bottom: [\d.]+/);
  assert.match(member, /if \(!meta\.groupEnd\)/);
  assert.doesNotMatch(member, /ItemAlign\.Stretch/);
  assert.doesNotMatch(member, /Row\(\)\s*\.width\([\d.]+\)\s*\.layoutWeight\(1\)/);
  assert.match(member, /this\.sidebarThreadGroupTint && meta\.tintColor/);
  for (const flag of ['showProjectIcon', 'showEnvironment', 'showPullRequest', 'showAgents', 'multiline']) {
    assert.ok(member.includes('resolveGroupedRowVisibility(meta.differences).' + flag), flag);
  }
  assert.match(builder('groupedMemberTrailing'), /!meta\.suppressWakeLabel/);
  for (const action of ['pin', 'unpin', 'settle', 'unsettle', 'snooze', 'wake', 'edit', 'ungroup']) {
    assert.ok(builder('groupMenu').includes("'" + action + "'"), action);
  }
  for (const action of ['assign', 'remove']) {
    assert.ok(builder('rowMenu').includes("this.onThreadGroupMenu(thread, '" + action + "')"));
  }
  const folder = builder('projectFolderHeaderRow');
  assert.match(folder, /ui_plus/);
  assert.match(folder, /this\.onNewThreadInProject\(target\)/);
  assert.match(folder, /this\.onToggleProjectFolder\(folder\.scope\.key\)/);
  assert.match(builder('folderThreadRow'), /Text\(thread\.label\)[^]*?\.maxLines\(1\)/);
  assert.match(builder('projectFolderMoreRow'), /onToggleProjectFolderShowAll/);
});

test('Group list keys invalidate stale menus after same-size membership changes and respond to tint, wake and dot changes', async () => {
  const List = await loadThreadListClass();
  const list = Object.assign(new List(), { nowMs, threadGroupsEnabled: true, toggledThreadGroups: ['release'] });
  const row = thread('a', { group });
  const next = thread('b', { group });
  const entry = rows => list.sectionGroupEntries('active', rows)[0];
  const first = entry([row]);
  const before = list.sectionEntryKey(first);
  assert.notEqual(list.sectionEntryKey(entry([next])), before);
  assert.notEqual(list.sectionEntryKey(entry([thread('a', { group, ...attention })])), before);
  assert.notEqual(list.sectionEntryKey(entry([{ ...row, projectLabel: 'OtherProj' }])), before);
  assert.notEqual(list.sectionEntryKey(entry([{ ...row, environmentLabel: 'OtherHost' }])), before);
  assert.notEqual(list.sectionEntryKey(entry([{ ...row, providerInstanceId: 'openai', model: 'gpt-5' }])), before);
  list.sidebarThreadGroupTint = true;
  assert.notEqual(list.sectionEntryKey(first), before);
  const snoozedKey = until => list.sectionEntryKey(list.sectionGroupEntries('snoozed', [{ ...row, snoozedUntil: until }])[0]);
  assert.notEqual(snoozedKey(at(11)), snoozedKey(at(12)));
});

test('Group headings roll up shared project, environment and provider only when members do not differ', () => {
  const projIcon = { kind: 'lucide', name: 'globe-2', color: 'blue', emoji: '', text: '' };
  const a = {
    ...thread('a', { group, projectId: 'p1' }),
    projectLabel: 'Network Ops', projectIcon: projIcon, environmentLabel: 'iMac Pro',
    providerInstanceId: 'antigravity', model: 'neon'
  };
  const b = {
    ...thread('b', { group, projectId: 'p1' }),
    projectLabel: 'Network Ops', environmentLabel: 'iMac Pro',
    providerInstanceId: 'antigravity', model: 'neon'
  };
  const sameAll = layout('active', [a, b])[0].heading;
  assert.deepEqual(sameAll.sharedProject, { id: 'p1', label: 'Network Ops', icon: projIcon });
  assert.equal(sameAll.sharedEnvironmentLabel, 'iMac Pro');
  assert.deepEqual(sameAll.sharedProvider, { providerInstanceId: 'antigravity', model: 'neon' });

  const diffModel = layout('active', [a, { ...b, providerInstanceId: 'codex', model: 'gpt-5' }])[0].heading;
  assert.deepEqual(diffModel.sharedProject, { id: 'p1', label: 'Network Ops', icon: projIcon });
  assert.equal(diffModel.sharedEnvironmentLabel, 'iMac Pro');
  assert.equal(diffModel.sharedProvider, undefined);

  const diffProjAndEnv = layout('active', [a, { ...b, localId: 'b', environmentId: 'env-b', environmentLabel: 'ca02', projectId: 'p2', projectLabel: 'Deploy' }])[0].heading;
  assert.equal(diffProjAndEnv.sharedProject, undefined);
  assert.equal(diffProjAndEnv.sharedEnvironmentLabel, undefined);
  assert.deepEqual(diffProjAndEnv.sharedProvider, { providerInstanceId: 'antigravity', model: 'neon' });
});

test('Project folder slots render a fixed empty folder, preview, show less, collapse and search-safe creation target', async () => {
  const List = await loadThreadListClass();
  const active = Array.from({ length: 8 }, (_, i) => thread('item' + i));
  const groups = P.buildProjectGroups([project('empty', pin), project('p')], 'separate');
  const list = Object.assign(new List(), {
    nowMs, shelves: shelves(active, { boringSidebarEnabled: true }), boringSidebarEnabled: true,
    projectFolderScopes: P.buildBoringProjectFolderScopes({ projectGroups: groups, threads: active }),
    canOperateByLocalId: { a: true }, selectedKey: key(active[7])
  });
  const preview = list.boringFolderSlots();
  assert.deepEqual(preview.map(slot => slot.kind),
    ['folder-header', 'folder-header', ...Array(7).fill('folder-thread'), 'folder-more']);
  assert.equal(new Set(preview.map(slot => slot.key)).size, preview.length);
  const folder = preview[1].folder;
  assert.equal(list.newThreadProjectForFolder(folder).id, 'p');
  list.canOperateByLocalId = { a: false };
  assert.equal(list.newThreadProjectForFolder(folder), undefined);
  list.showAllProjectFolders = [folder.key];
  const expanded = list.boringFolderSlots();
  assert.equal(expanded.at(-1).folder.canShowLess, true);
  assert.equal(expanded.length, 11);
  list.collapsedProjectFolders = [folder.key];
  assert.deepEqual(list.boringFolderSlots().map(slot => slot.thread?.id ?? slot.kind),
    ['folder-header', 'folder-header', 'item7']);
  list.boringSidebarEnabled = false;
  assert.deepEqual(list.boringFolderSlots(), []);
});

// Run rowMenu with a MenuItem recorder so a click can outlive the preferences used to build it.
async function reorderList() {
  const List = await loadThreadListClass();
  const raw = await source('components/ThreadList.ets');
  const body = raw.match(/  rowMenu\(thread: ScopedThread\) \{\s*Menu\(\) \{([^]*?)\n    \}\n  \}/)[1];
  const render = new Function('thread', 'MenuItem', ...Object.keys(P), compile(body));
  const rows = ['a', 'b', 'c'].flatMap((order, i) => [
    thread('active-' + order, { activeOrderKey: order, day: 3 - i }),
    thread('pin-' + order, { ...pin, pinOrderKey: order })
  ]);
  const moves = [];
  const list = Object.assign(new List(), {
    nowMs, capabilities: { a: { ...caps, activeReorder: true, pinReorder: true } },
    onMove: (...args) => moves.push(args)
  });
  function configure(boringSidebarEnabled, workingShelfEnabled) {
    list.boringSidebarEnabled = boringSidebarEnabled;
    list.shelves = shelves(rows, { boringSidebarEnabled, workingShelfEnabled });
  }
  function menu(row) {
    const items = new Map();
    render.call(list, row, ({ content }) => {
      const item = {
        enabled(value) { this.available = value; return this; },
        onClick(click) { this.click = click; }
      };
      items.set(content, item);
      return item;
    }, ...Object.values(P));
    return items;
  }
  return { list, configure, moves, menu };
}

test('Boring Sidebar omits both Active move entries regardless of the stored Working preference', async () => {
  const { list, configure, menu, moves } = await reorderList();
  for (const working of [false, true]) {
    configure(true, working);
    const row = list.shelves.active[1];
    const items = menu(row);
    assert.ok(items.has('固定'));
    assert.equal(items.has('上移'), false);
    assert.equal(items.has('下移'), false);
    for (const up of [true, false]) {
      assert.equal(list.canMove(row, up), false);
      list.shift(row, up);
      assert.equal(moves.length, 0);
    }
  }
});

test('Old Active menu callbacks cannot dispatch after switching to folders or Working', async () => {
  const { list, configure, menu, moves } = await reorderList();
  configure(false, false);
  const items = menu(list.shelves.active[1]);
  for (const [folders, working] of [[true, false], [true, true], [false, true]]) {
    configure(folders, working);
    items.get('上移').click();
    items.get('下移').click();
    assert.equal(moves.length, 0);
  }
});

test('Ordinary Active and pinned rows still move in both directions using their own shelf', async () => {
  const { list, configure, menu, moves } = await reorderList();
  for (const [folders, working] of [[false, false], [false, true], [true, false], [true, true]]) {
    configure(folders, working);
    const { pinned, active } = list.shelves;
    for (const rows of folders || working ? [pinned] : [pinned, active]) {
      const items = menu(rows[1]);
      for (const [label, up] of [['上移', true], ['下移', false]]) {
        assert.equal(items.get(label).available, true);
        items.get(label).click();
        assert.deepEqual(moves.splice(0), [[rows[1], rows, up]]);
      }
    }
  }
});

test('Index onMove rechecks live folder and Working preferences independently of the row menu', async () => {
  const page = await source('pages/Index.ets');
  const callback = page.slice(page.indexOf('ThreadList({')).match(/\bonMove:\s*([^]*?),\n        \w+:/)[1];
  const prefs = { boringSidebarEnabled: false, workingShelfEnabled: false };
  const moves = [];
  const instance = {
    workspace: () => ({ move: async (...args) => moves.push(args) }),
    busy: false, rebuildWorkspace() {}
  };
  const onMove = new Function('workspacePrefs', ...Object.keys(P), compile('return (' + callback + ');'))
    .call(instance, prefs, ...Object.values(P));
  const { list, configure } = await reorderList();
  for (const [folders, working] of [[true, false], [true, true], [false, true], [false, false]]) {
    prefs.boringSidebarEnabled = folders;
    prefs.workingShelfEnabled = working;
    configure(folders, working);
    instance.shelves = list.shelves;
    const { active, pinned } = instance.shelves;
    for (const rows of [active, pinned]) {
      for (const up of [true, false]) {
        onMove(rows[1], rows, up);
        await new Promise(setImmediate);
        assert.equal(instance.busy, false);
        if (rows === active && (folders || working)) assert.equal(moves.length, 0);
        else assert.deepEqual(moves.splice(0), [[rows[1], rows, up]]);
      }
    }
  }
});

test('Group menus check the target machine and every heading member, including colliding thread ids', async () => {
  const List = await loadThreadListClass();
  const rows = [thread('same', { group }), thread('same', { localId: 'b', group })];
  const list = Object.assign(new List(), {
    nowMs, capabilities: { a: caps, b: caps }, threadGroupEnabledByLocalId: { a: true, b: true },
    canOperateByLocalId: { a: true, b: false }, threadGroupsEnabled: true
  });
  assert.equal(list.canGroupThread(rows[0]), true);
  assert.equal(list.canGroupThread(rows[1]), false);
  const permissions = section => list.groupHeadingPerms(layout(section, rows)[0].heading);
  assert.equal(permissions('active').canEdit, false);
  assert.equal(permissions('active').canPin, false);
  list.canTriageByLocalId = { a: true, b: true };
  assert.deepEqual(permissions('active'), { canEdit: false, canPin: false, canSettle: true, canSnooze: true });
  list.canOperateByLocalId.b = true;
  assert.equal(permissions('active').canEdit, true);
  assert.equal(permissions('pinned').canPin, true);
  assert.equal(permissions('snoozed').canPin, false);
  assert.equal(permissions('settled').canPin, false);
  assert.equal(permissions('settled').canSnooze, true);
  list.threadGroupEnabledByLocalId.b = false;
  assert.equal(list.canGroupThread(rows[1]), false, 'a supported capability must not override a disabled preference');
  assert.equal(permissions('active').canEdit, false);
  list.threadGroupEnabledByLocalId.b = true;
  list.capabilities.b = { ...caps, snooze: false, settlement: false, pinning: false };
  assert.deepEqual(permissions('active'), { canEdit: true, canPin: false, canSnooze: false, canSettle: false });
});

// Exercise the page handlers with independent machine shells and a filtered list.
// Only the transport, dialogs and ArkUI lifecycle are replaced.
async function groupPage(threads, visible = threads) {
  const page = await source('pages/Index.ets');
  const methods = page.slice(page.indexOf('  private threadGroupsEnabled('), page.indexOf('  private currentRawSubagents(')) +
    page.slice(page.indexOf('  private resolveLatestScopedThread('), page.indexOf('  private async renameSelected('));
  const commands = [];
  const actions = [];
  const alerts = [];
  const live = new Map(threads.map(t => [key(t), t]));
  const clients = new Map(['a', 'b'].map(localId => [localId, {
    ready: true, threadGroupsEnabled: true, supports: () => true, canScope: () => true,
    activeEnvironmentId: () => 'env-' + localId,
    shell: {
      liveSynced: true, cursor: 1, threads: threads.filter(t => t.localId === localId),
      rawThread: id => live.get(localId + ':' + id)
    },
    setThreadGroup: async cmd => commands.push([localId, cmd])
  }]));
  const workspace = Object.fromEntries(['settle', 'unsettle', 'snooze', 'unsnooze', 'pin', 'unpin'].map(action =>
    [action, async (row, value) => actions.push([action, key(row), value])]));
  const deps = { ...G, ...P, AlertDialog: { show: dialog => alerts.push(dialog) }, client: clients.get('a') };
  const Page = new Function(...Object.keys(deps), compile('return class { ' + methods + ' }'))(...Object.values(deps));
  const instance = Object.assign(new Page(), {
    environmentEntries: [...clients.keys()].map(localId => ({ localId, environmentId: 'env-' + localId, enabled: true })),
    optionalRegistry: () => ({ clients }), registry: () => ({ clients }), workspace: () => workspace,
    scopedThreads: threads, shelves: shelves(visible), busy: false, panelOpen: false,
    rebuildWorkspace() {}, openPanel(panel) { this.panel = panel; this.panelOpen = true; }
  });
  return { instance, clients, commands, actions, alerts, live };
}

// Start with a previously opened editor or a confirmed dissolve. A menu-time check
// alone cannot protect these callbacks from a permission change before submission.
async function submitGroupChange(instance, action) {
  if (action === 'dissolve') {
    await instance.ungroupAllMembers(group.id, group.name);
    return instance.status;
  }
  instance.editGroupTarget = group;
  instance.openPanel('group-edit');
  const panel = await panelInstance('ThreadGroupEditPanel');
  panel.group = group;
  panel.onSave = draft => instance.saveEditedThreadGroup(draft);
  panel.aboutToAppear();
  if (action === 'rename') panel.groupName = 'New';
  else Object.assign(panel, { mode: 'emoji', emoji: '🌙' });
  await panel.submit();
  assert.equal(panel.busy, false);
  return instance.panelOpen ? panel.error : instance.status;
}

const readOnly = { canScope: scope => scope !== 'orchestration:operate' };

test('A visible heading reports the hidden read-only environment before opening an editor or confirmation', async () => {
  const first = thread('same', { group });
  const hidden = thread('same', { localId: 'b', group, ...settled });
  for (const action of ['edit', 'ungroup']) {
    const { instance, clients, commands, alerts } = await groupPage([first, hidden], [first]);
    Object.assign(clients.get('b'), readOnly);
    await instance.handleGroupAction(layout('active', [first])[0].heading, action);
    assert.equal(instance.panelOpen, false);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].message, /b/);
    assert.match(alerts[0].message, /权限|无权|只读/);
    assert.equal(alerts[0].secondaryButton, undefined);
    assert.deepEqual(commands, []);
  }
});

for (const action of ['rename', 'icon', 'dissolve']) {
  test('Index ' + action + ' preflights filtered and settled read-only siblings before the first write', async () => {
    const first = thread('same', { group });
    for (const parked of [false, true]) {
      const second = thread('same', { localId: 'b', group, ...(parked ? settled : {}) });
      const rows = [first, second];
      const { instance, clients, commands } = await groupPage(rows, parked ? rows : [first]);
      assert.deepEqual(instance.shelves.active.map(key), ['a:same']);
      assert.deepEqual(instance.shelves.settled.map(key), parked ? ['b:same'] : []);
      Object.assign(clients.get('b'), readOnly);
      const feedback = await submitGroupChange(instance, action);
      assert.deepEqual(commands, [], parked ? 'settled' : 'filtered');
      assert.match(feedback, /权限|无权|只读/);
      assert.equal(instance.busy, false);
    }
  });
}

for (const [state, unavailable, reason] of [
  ['offline', { ready: false }, /连接|离线/],
  ['unsupported', { supports: feature => feature !== 'threadGroups' }, /不支持|未启用/],
  ['disabled in Labs', { threadGroupsEnabled: false }, /未启用|关闭/],
  // T3Client.setThreadGroup requires a granted scope. Unknown is rejected too.
  ['unverified', { canScope: () => undefined }, /权限|无权|只读/]
]) {
  test('Index edit and dissolve write nothing when a hidden environment is ' + state, async () => {
    const first = thread('same', { group });
    const hidden = thread('same', { localId: 'b', group });
    for (const action of ['rename', 'dissolve']) {
      const { instance, clients, commands } = await groupPage([first, hidden], [first]);
      Object.assign(clients.get('b'), unavailable);
      const feedback = await submitGroupChange(instance, action);
      assert.deepEqual(commands, [], action);
      assert.match(feedback, reason);
      assert.equal(instance.busy, false);
    }
  });
}

test('An open dissolve confirmation cannot bypass a later permission change on a hidden member', async () => {
  const first = thread('same', { group });
  const hidden = thread('same', { localId: 'b', group });
  const { instance, clients, commands, alerts } = await groupPage([first, hidden], [first]);
  await instance.handleGroupAction(layout('active', [first])[0].heading, 'ungroup');
  Object.assign(clients.get('b'), readOnly);
  alerts[0].secondaryButton.action();
  await new Promise(setImmediate);
  assert.deepEqual(commands, []);
  assert.match(instance.status, /权限|无权|只读/);
});

test('Group changes cannot use a stale shell during reconnect or after an environment switch', async () => {
  const first = thread('same', { group });
  const hidden = thread('same', { localId: 'b', group });
  for (const action of ['rename', 'dissolve']) {
    for (const change of ['reconnect', 'switch']) {
      const { instance, clients, commands } = await groupPage([first, hidden], [first]);
      const b = clients.get('b');
      if (change === 'reconnect') Object.assign(b.shell, { liveSynced: false, cursor: -1 });
      else b.activeEnvironmentId = () => 'replacement';
      const feedback = await submitGroupChange(instance, action);
      assert.deepEqual(commands, [], action + ' ' + change);
      assert.match(feedback, /同步|环境|连接/);
      assert.equal(instance.busy, false);
    }
  }
});

test('Index skips archived and unrelated read-only rows when preflighting a whole group', async () => {
  const first = thread('same', { group });
  const rows = [first, thread('same', { localId: 'b', group: other }),
    thread('archived', { localId: 'b', group, archivedAt: at(7) })];
  for (const action of ['rename', 'dissolve']) {
    const { instance, clients, commands } = await groupPage(rows, [first]);
    Object.assign(clients.get('b'), readOnly);
    await submitGroupChange(instance, action);
    assert.deepEqual(commands.map(([id, cmd]) => id + ':' + cmd.threadId), [key(first)]);
  }
});

for (const [change, reason] of [
  ['moved', /变更分组|移出分组/], ['archived', /归档/], ['removed', /删除|不存在|移除/],
  ['read-only', /权限|无权/], ['failed', /B conflict/]
]) {
  test('Index reports partial group changes after the first write (' + change + ')', async () => {
    const first = thread('same', { group });
    const hidden = thread('same', { group: { ...group, name: 'Earlier' }, localId: 'b', ...settled });
    for (const action of ['rename', 'icon', 'dissolve']) {
      const { instance, clients, commands, live, alerts } = await groupPage([first, hidden], [first]);
      const a = clients.get('a');
      const b = clients.get('b');
      const write = a.setThreadGroup;
      a.setThreadGroup = async cmd => {
        await write(cmd);
        if (change === 'read-only') {
          Object.assign(b, readOnly);
          return;
        }
        if (change === 'removed') {
          live.delete(key(hidden));
          b.shell.threads = [];
          return;
        }
        // Even if B changes its name under the same group id, do not authorize the
        // old edit against that newer snapshot by replacing the expectedGroup.
        const next = { ...hidden };
        if (change === 'moved') next.group = other;
        if (change === 'archived') next.archivedAt = at(10);
        if (change === 'failed') next.group = { ...group, name: 'Concurrent' };
        live.set(key(hidden), next);
        b.shell.threads = next.archivedAt ? [] : [next];
      };
      if (change === 'failed') {
        b.setThreadGroup = async cmd => {
          commands.push(['b', cmd]);
          if (!G.sameThreadGroup(cmd.expectedGroup, live.get(key(hidden)).group)) throw Error('B conflict');
        };
      }
      const feedback = await submitGroupChange(instance, action);
      assert.deepEqual(commands.map(([id]) => id), change === 'failed' ? ['a', 'b'] : ['a'], change);
      assert.deepEqual(commands[0][1].expectedGroup, first.group);
      if (change === 'failed') assert.deepEqual(commands[1][1].expectedGroup, hidden.group);
      assert.match(feedback, /已(?:更新|解散)\s*1\s*个会话/);
      assert.match(feedback, ['moved', 'archived', 'removed'].includes(change) ? /1\s*个已跳过/ : /1\s*个失败/);
      assert.match(feedback, reason);
      if (action === 'dissolve') assert.equal(alerts.at(-1)?.message, feedback);
      else assert.equal(instance.panelOpen, true);
      assert.equal(instance.busy, false);
    }
  });
}

test('Index rename, icon and dissolve include filtered members and use their individual expectedGroup snapshots', async () => {
  const first = thread('same', { group });
  const hidden = thread('same', { group: { ...group, icon: { kind: 'emoji', emoji: '🚀' } }, localId: 'b', ...settled });
  const rows = [first, hidden, thread('skip', { group: other }), thread('archived', { group, archivedAt: at(7) })];
  for (const action of ['rename', 'icon', 'dissolve']) {
    const { instance, commands } = await groupPage(rows, [first]);
    const feedback = await submitGroupChange(instance, action);
    assert.equal(commands.length, 2);
    for (const row of [first, hidden]) {
      const cmd = commands.find(([id]) => id === row.localId)[1];
      assert.equal(cmd.type, 'thread.group.set');
      assert.equal(cmd.threadId, row.id);
      assert.deepEqual(cmd.expectedGroup, row.group);
      const edit = action === 'rename' ? { name: 'New' } : { icon: { kind: 'emoji', emoji: '🌙' } };
      assert.deepEqual(cmd.group, action === 'dissolve' ? null : { ...row.group, ...edit });
    }
    assert.match(feedback, action === 'dissolve' ? /已解散/ : /已更新/);
    assert.equal(instance.panelOpen, false);
    assert.equal(instance.busy, false);
  }
});

test('Index unpins hidden pins, ignores members that moved away and rechecks a delayed Snooze submission', async () => {
  const first = thread('first', { group, ...pin });
  const moved = thread('moved', { group });
  const hidden = thread('hidden', { localId: 'b', group, ...pin, ...snooze });
  const { instance, actions, live } = await groupPage([first, moved, hidden], [first, moved]);
  const heading = layout('pinned', [first, moved])[0].heading;
  await instance.handleGroupAction(heading, 'unpin');
  assert.deepEqual(actions.map(a => a.slice(0, 2)).sort(), [['unpin', 'a:first'], ['unpin', 'b:hidden']]);
  actions.length = 0;
  await instance.handleGroupAction(heading, 'snooze');
  const changed = { ...moved, group: other };
  live.set(key(moved), changed);
  instance.scopedThreads = [first, changed, hidden];
  const wake = new Date(Date.now() + 3600000).toISOString();
  await instance.snoozeGroupMembers(wake);
  assert.deepEqual(actions, [['snooze', 'a:first', wake]]);
  actions.length = 0;
  await instance.handleGroupAction(heading, 'settle');
  assert.deepEqual(actions.map(a => a.slice(0, 2)), [['settle', 'a:first']]);
});

test('Index never writes to a replacement group using a stale edit target', async () => {
  const row = thread('same', { group });
  const { instance, commands, live } = await groupPage([row]);
  live.set(key(row), { ...row, group: other });
  for (const action of ['rename', 'dissolve']) {
    await submitGroupChange(instance, action);
    assert.deepEqual(commands, []);
  }
});

test('A pending approval blocks the entire group Snooze before opening the sheet or writing anything', async () => {
  const rows = [thread('ready', { group }), thread('blocked', {
    group, pendingRuntimeRequest: { id: 'r', kind: 'command_approval', createdAt: at(3) }
  })];
  const { instance, actions, alerts } = await groupPage(rows);
  await instance.handleGroupAction(layout('active', rows)[0].heading, 'snooze');
  assert.equal(alerts.length, 1);
  assert.equal(instance.panelOpen, false);
  assert.deepEqual(actions, []);
});

test('Index single-row create reuses an offered name, guards disabled machines and removes only the observed group', async () => {
  const first = thread('first', { group });
  const free = thread('free', { localId: 'b' });
  const { instance, clients, commands, live } = await groupPage([first, free]);
  clients.get('b').threadGroupsEnabled = false;
  assert.deepEqual(instance.threadGroupEnabledByLocalIdMap(), { a: true, b: false });
  await assert.rejects(instance.setSingleThreadGroup(free, group), /未启用/);
  assert.deepEqual(commands, []);
  clients.get('b').threadGroupsEnabled = true;
  await instance.createAndJoinThreadGroup(free, ' release ');
  assert.equal(commands[0][0], 'b');
  assert.deepEqual(commands[0][1].group, group);
  assert.equal(commands[0][1].expectedGroup, null);
  live.set(key(first), { ...first, group: other });
  await instance.handleThreadGroupMenu(first, 'remove');
  assert.equal(commands.length, 1, 'a stale single-row menu cannot clear the replacement group');
  live.set(key(first), first);
  await instance.handleThreadGroupMenu(first, 'remove');
  assert.equal(commands[1][0], 'a');
  assert.deepEqual(commands[1][1].expectedGroup, group);
  assert.equal(commands[1][1].group, null);
});

test('Index batch grouping does not dispatch to a supported machine where Labs is disabled', async () => {
  const rows = [thread('same'), thread('same', { localId: 'b' })];
  const { instance, clients, commands } = await groupPage(rows);
  clients.get('b').threadGroupsEnabled = false;
  const outcome = await instance.batchTriageThreads(rows, 'group');
  assert.deepEqual(outcome.succeededKeys, ['a:same']);
  assert.deepEqual(outcome.skippedKeys, ['b:same']);
  assert.equal(commands.length, 1);
  const [[localId, cmd]] = commands;
  assert.equal(localId, 'a');
  assert.equal(cmd.threadId, 'same');
  assert.ok(cmd.group.id);
  assert.equal(cmd.expectedGroup, null);
});
