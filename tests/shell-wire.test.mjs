import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, projectsUrl } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const shellWireSource = await readFile(new URL('../entry/src/main/ets/protocol/ShellWire.ts', import.meta.url), 'utf8');
const shellWireUrl = data(compile(shellWireSource));
const coreSource = (await readFile(new URL('../entry/src/main/ets/protocol/Core.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Projects'", JSON.stringify(projectsUrl))
  .replace("'./ShellWire'", JSON.stringify(shellWireUrl));
const { ShellState } = await import(data(compile(coreSource)));
const {
  expandCompactShellStreamItem,
  expandCompactShellSnapshot,
  applyThreadShellPatch,
  isShellWireDecodeError,
  isShellPatchBaseMissingError
} = await import(shellWireUrl);

test('compact snapshot expands ID table before deriving providerInstanceId, lineage, and defaults without mutating input', () => {
  const raw = {
    kind: 'snapshot',
    compactShell: true,
    ids: [
      'proj_alpha',
      '/work/alpha',
      'thr_root',
      'thr_child',
      'claude-main',
      'claude-sonnet-4-6',
      'feat/compact',
      '/work/alpha-wt',
      'pt_1',
      'run_1'
    ],
    snapshot: {
      schemaVersion: 1,
      snapshotSequence: 42,
      projects: [
        {
          id: 0,
          title: 'Alpha',
          workspaceRoot: 1,
          defaultModelSelection: { instanceId: 4, model: 5 },
          createdAt: '2026-12-01T00:00:00.000Z'
        }
      ],
      threads: [
        {
          id: 2,
          projectId: 0,
          title: 'Root thread',
          modelSelection: { instanceId: 4, model: 5 },
          branch: 6,
          worktreePath: 7,
          activeProviderThreadId: 8,
          latestRunId: 9,
          providerInstanceHistory: [4],
          settledAt: '2026-12-01T02:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z'
        },
        {
          id: 3,
          projectId: 0,
          title: 'Child thread',
          modelSelection: { instanceId: 4, model: 5 },
          lineage: { parentThreadId: 2 },
          itemCount: 7,
          createdAt: '2026-12-01T01:00:00.000Z'
        }
      ],
      olderSettled: {
        before: '2026-11-01T00:00:00.000Z',
        asOfSequence: 42,
        counts: [{ projectId: 0, count: 3 }]
      },
      counts: [{ projectId: 0, count: 5 }]
    }
  };
  const beforeJson = JSON.stringify(raw);

  const expanded = expandCompactShellStreamItem(raw);
  assert.equal(JSON.stringify(raw), beforeJson, 'input payload must not be mutated');
  assert.equal('ids' in expanded, false);
  assert.equal('compactShell' in expanded, false);

  const snap = expanded.snapshot;
  assert.deepEqual(snap.archivedThreads, []);
  assert.equal(snap.projects[0].id, 'proj_alpha');
  assert.equal(snap.projects[0].workspaceRoot, '/work/alpha');
  assert.deepEqual(snap.projects[0].defaultModelSelection, { instanceId: 'claude-main', model: 'claude-sonnet-4-6' });
  assert.deepEqual(snap.projects[0].scripts, []);
  assert.equal(snap.projects[0].updatedAt, '2026-12-01T00:00:00.000Z');

  const root = snap.threads[0];
  assert.equal(root.id, 'thr_root');
  assert.equal(root.projectId, 'proj_alpha');
  assert.equal(root.providerInstanceId, 'claude-main');
  assert.equal(root.branch, 'feat/compact');
  assert.equal(root.worktreePath, '/work/alpha-wt');
  assert.equal(root.activeProviderThreadId, 'pt_1');
  assert.equal(root.latestRunId, 'run_1');
  assert.equal(root.activeRunId, null);
  assert.deepEqual(root.providerInstanceHistory, ['claude-main']);
  assert.deepEqual(root.pendingBackgroundTasks, []);
  assert.equal(root.createdBy, 'user');
  assert.equal(root.creationSource, 'web');
  assert.equal(root.runtimeMode, 'full-access');
  assert.equal(root.interactionMode, 'default');
  assert.equal(root.status, 'idle');
  assert.equal(root.itemCount, 0);
  assert.equal(root.visibleItemCount, 0);
  assert.equal(root.updatedAt, '2026-12-01T02:00:00.000Z');
  assert.deepEqual(root.lineage, {
    parentThreadId: null,
    relationshipToParent: null,
    rootThreadId: 'thr_root'
  });

  const child = snap.threads[1];
  assert.equal(child.visibleItemCount, 7);
  assert.equal(child.updatedAt, '2026-12-01T01:00:00.000Z');
  assert.deepEqual(child.lineage, {
    parentThreadId: 'thr_root',
    relationshipToParent: null,
    rootThreadId: 'thr_child'
  });
  assert.equal(snap.olderSettled.counts[0].projectId, 'proj_alpha');
  assert.equal(snap.counts[0].projectId, 'proj_alpha');

  // HTTP snapshot container expansion works directly too
  const httpSnap = expandCompactShellSnapshot({
    schemaVersion: 1,
    snapshotSequence: 9,
    compactShell: true,
    ids: ['p_http', 't_http', 'codex'],
    projects: [{ id: 0, title: 'HttpProj', createdAt: '2026-12-01T00:00:00.000Z' }],
    threads: [{ id: 1, projectId: 0, title: 'HttpThread', modelSelection: { instanceId: 2, model: 'gpt-5' }, createdAt: '2026-12-01T00:00:00.000Z' }]
  });
  assert.equal('ids' in httpSnap, false);
  assert.equal('compactShell' in httpSnap, false);
  assert.deepEqual(httpSnap.archivedThreads, []);
  assert.equal(httpSnap.projects[0].defaultModelSelection, null);
  assert.equal(httpSnap.threads[0].providerInstanceId, 'codex');
  assert.equal(httpSnap.threads[0].lineage.rootThreadId, 't_http');

  // ShellState consumes compact snapshot + compact project.updated + compact thread.updated end-to-end
  const state = new ShellState();
  state.apply(raw);
  assert.equal(state.cursor, 42);
  assert.equal(state.projects[0].id, 'proj_alpha');
  assert.equal(state.threads.length, 2);
  assert.equal(state.threads[0].providerInstanceId, 'claude-main');
  assert.equal(state.threads[0].branch, 'feat/compact');
  assert.equal(state.threads[1].lineageParentThreadId, 'thr_root');

  state.apply({
    kind: 'project.updated',
    sequence: 43,
    compactShell: true,
    project: { id: 'proj_beta', title: 'Beta', workspaceRoot: '/work/beta', createdAt: '2026-12-02T00:00:00.000Z' }
  });
  const beta = state.projects.find((p) => p.id === 'proj_beta');
  assert.equal(beta?.updatedAt, '2026-12-02T00:00:00.000Z');
  assert.equal(beta?.defaultModelSelection, null);

  state.apply({
    kind: 'thread.updated',
    sequence: 44,
    location: 'active',
    compactShell: true,
    thread: {
      id: 'thr_compact_delta',
      projectId: 'proj_beta',
      title: 'Compact Delta',
      modelSelection: { instanceId: 'codex', model: 'gpt-5' },
      createdAt: '2026-12-02T00:00:00.000Z'
    }
  });
  const deltaThread = state.threads.find((t) => t.id === 'thr_compact_delta');
  assert.equal(deltaThread?.providerInstanceId, 'codex');
  assert.equal(deltaThread?.status, 'idle');
  assert.equal(deltaThread?.updatedAt, '2026-12-02T00:00:00.000Z');
});

test('compact wire decoding rejects invalid ID table indices, non-string ID entries, and corrupted rows', () => {
  for (const badIndex of [-1, 1, 99, 0.5, Number.NaN]) {
    assert.throws(
      () => expandCompactShellStreamItem({
        kind: 'snapshot',
        compactShell: true,
        ids: ['proj_1'],
        snapshot: {
          snapshotSequence: 1,
          projects: [{ id: badIndex, title: 'Bad' }],
          threads: []
        }
      }),
      (err) => isShellWireDecodeError(err) && /Shell ID 驻留表索引无效/.test(err.message)
    );
  }

  assert.throws(
    () => expandCompactShellStreamItem({
      kind: 'snapshot',
      ids: ['proj_1', 123],
      snapshot: { snapshotSequence: 1, projects: [], threads: [] }
    }),
    (err) => isShellWireDecodeError(err)
  );

  assert.throws(
    () => expandCompactShellStreamItem({
      kind: 'snapshot',
      ids: 'not-an-array',
      snapshot: { snapshotSequence: 1, projects: [], threads: [] }
    }),
    (err) => isShellWireDecodeError(err)
  );

  // Non-object rows in compact snapshot must throw instead of silently dropping
  assert.throws(
    () => expandCompactShellStreamItem({
      kind: 'snapshot',
      compactShell: true,
      snapshot: { snapshotSequence: 1, projects: [null], threads: [] }
    }),
    (err) => isShellWireDecodeError(err)
  );

  // Compact snapshot with an invalid project/thread row fails atomically in ShellState
  const state = new ShellState();
  state.apply({
    kind: 'snapshot',
    snapshot: { snapshotSequence: 10, projects: [{ id: 'p1', title: 'Good' }], threads: [{ id: 't1', title: 'Keep', projectId: 'p1' }] }
  });
  assert.throws(() => state.apply({
    kind: 'snapshot',
    compactShell: true,
    snapshot: { snapshotSequence: 11, projects: [{ id: 'p1', title: 'Good' }], threads: [{ id: '', title: 'Broken', projectId: 'p1' }] }
  }));
  assert.equal(state.cursor, 10);
  assert.equal(state.threads[0].label, 'Keep');
});

test('cursor heartbeat advances cursor cleanly without mutating rows or changeSeq and ignores stale sequences', () => {
  const state = new ShellState();
  state.apply({
    kind: 'snapshot',
    snapshot: {
      snapshotSequence: 10,
      projects: [{ id: 'p1', title: 'P1' }],
      threads: [{ id: 't1', title: 'T1', projectId: 'p1' }]
    }
  });
  const changeSeqBefore = state.changeSeq;
  const epochBefore = state.liveSyncEpoch;

  state.apply({ kind: 'cursor', sequence: 10 });
  state.apply({ kind: 'cursor', sequence: 8 });
  assert.equal(state.cursor, 10);
  assert.equal(state.resumeCursor, 10);

  state.apply({ kind: 'cursor', sequence: 15 });
  assert.equal(state.cursor, 15);
  assert.equal(state.resumeCursor, 15);
  assert.equal(state.changeSeq, changeSeqBefore);
  assert.equal(state.liveSyncEpoch, epochBefore);
  assert.equal(state.threads.length, 1);

  state.resetForReconnect();
  state.apply({ kind: 'cursor', sequence: 14 });
  assert.equal(state.cursor, -1);
  assert.equal(state.resumeCursor, 15);
  state.apply({ kind: 'cursor', sequence: 18 });
  assert.equal(state.cursor, 18);
  assert.equal(state.resumeCursor, 18);

  assert.throws(() => state.apply({ kind: 'cursor', sequence: -1 }));
  assert.throws(() => state.apply({ kind: 'cursor', sequence: '20' }));
});

test('thread.patched applies sparse updates, clears nullable fields, moves active <-> archive, and throws on missing base', () => {
  const base = {
    id: 't1',
    projectId: 'p1',
    title: 'Initial',
    branch: 'feat/old',
    group: { id: 'grp-1', title: 'Group' },
    handoff: { state: 'departing', environmentId: 'env-2', label: 'Mac', threadId: 't2' },
    snoozedUntil: '2026-12-10T00:00:00.000Z',
    pendingRuntimeRequest: { id: 'req-1', kind: 'approval', createdAt: '2026-12-01T00:00:00.000Z' },
    lastError: 'boom',
    status: 'running',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z'
  };
  const patchedRaw = applyThreadShellPatch(base, {
    branch: null,
    handoff: null,
    group: null,
    snoozedUntil: null,
    pendingRuntimeRequest: null,
    lastError: null,
    status: 'idle'
  }, 't1');
  assert.equal(base.branch, 'feat/old', 'base must not be mutated');
  assert.equal(patchedRaw.branch, null);
  assert.equal(patchedRaw.handoff, null);
  assert.equal(patchedRaw.group, null);
  assert.equal(patchedRaw.status, 'idle');
  assert.equal(patchedRaw.projectId, 'p1');
  assert.throws(() => applyThreadShellPatch(base, { id: 't2' }, 't1'), (err) => isShellWireDecodeError(err));

  const state = new ShellState();
  state.apply({
    kind: 'snapshot',
    compactShell: true,
    snapshot: {
      snapshotSequence: 20,
      projects: [{ id: 'p1', title: 'Proj', createdAt: '2026-12-01T00:00:00.000Z' }],
      threads: [base],
      archivedThreads: [{ id: 't_arch', projectId: 'p1', title: 'Archived', archivedAt: '2026-12-01T00:00:00.000Z', createdAt: '2026-12-01T00:00:00.000Z' }]
    }
  });
  const seq0 = state.changeSeq;

  // Sparse patch clears nullable fields & updates title
  state.apply({
    kind: 'thread.patched',
    sequence: 21,
    location: 'active',
    threadId: 't1',
    patch: {
      title: 'Patched Title',
      branch: null,
      handoff: null,
      group: null,
      snoozedUntil: null,
      pendingRuntimeRequest: null,
      lastError: null,
      status: 'idle',
      updatedAt: '2026-12-02T00:00:00.000Z'
    }
  });
  assert.equal(state.cursor, 21);
  assert.equal(state.threads[0].label, 'Patched Title');
  assert.equal(state.threads[0].branch, '');
  assert.equal(state.threads[0].handoff, undefined);
  assert.equal(state.threads[0].snoozedUntil, '');
  assert.equal(state.threads[0].pendingRequestId, '');
  assert.equal(state.threads[0].lastError, '');
  assert.equal(state.threads[0].status, 'idle');
  assert.deepEqual(state.changedThreadIdsSince(seq0), ['t1']);

  // Stale patch sequence is ignored
  state.apply({
    kind: 'thread.patched',
    sequence: 21,
    location: 'active',
    threadId: 't1',
    patch: { title: 'Stale' }
  });
  assert.equal(state.threads[0].label, 'Patched Title');

  // Move active -> archive, then unarchive archive -> active
  state.apply({
    kind: 'thread.patched',
    sequence: 22,
    location: 'archive',
    threadId: 't1',
    patch: { archivedAt: '2026-12-02T01:00:00.000Z' }
  });
  assert.equal(state.threads.length, 0);
  assert.equal(state.archived.find((t) => t.id === 't1')?.archivedAt, '2026-12-02T01:00:00.000Z');

  state.apply({
    kind: 'thread.patched',
    sequence: 23,
    location: 'active',
    threadId: 't_arch',
    patch: { archivedAt: null, title: 'Restored' }
  });
  assert.equal(state.threads.length, 1);
  assert.equal(state.threads[0].id, 't_arch');
  assert.equal(state.threads[0].label, 'Restored');
  assert.equal(state.threads[0].archivedAt, '');

  // Mismatched-location removal preserves base, matching-location removal drops base
  state.apply({ kind: 'thread.removed', sequence: 24, location: 'archive', threadId: 't_arch' });
  state.apply({ kind: 'thread.patched', sequence: 25, location: 'active', threadId: 't_arch', patch: { title: 'Still alive' } });
  assert.equal(state.threads[0].label, 'Still alive');

  state.apply({ kind: 'thread.removed', sequence: 26, location: 'active', threadId: 't_arch' });
  assert.throws(
    () => state.apply({ kind: 'thread.patched', sequence: 27, location: 'active', threadId: 't_arch', patch: { title: 'Ghost' } }),
    (err) => isShellPatchBaseMissingError(err)
  );

  // Unknown threadId throws ShellPatchBaseMissingError
  assert.throws(
    () => state.apply({ kind: 'thread.patched', sequence: 28, location: 'active', threadId: 'missing', patch: { title: 'Nope' } }),
    (err) => isShellPatchBaseMissingError(err)
  );

  // Hydrated cache has no raw base -> patch must throw ShellPatchBaseMissingError
  const cachedState = new ShellState();
  cachedState.hydrateCache(state.projects, [{ ...state.archived[0], id: 't_cached' }]);
  assert.throws(
    () => cachedState.apply({ kind: 'thread.patched', sequence: 1, location: 'active', threadId: 't_cached', patch: { title: 'Fail' } }),
    (err) => isShellPatchBaseMissingError(err)
  );
});
