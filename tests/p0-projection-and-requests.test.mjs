import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, coreUrl } from './load-core.mjs';
import { canonicalizeJson, canonicalJsonDigest } from '../entry/src/main/ets/protocol/CanonicalDigest.ts';
import {
  ThreadState,
  normalizePullRequestLinkKey,
  preserveRunRecordedFields,
  withPreviousProviderTurnUsage
} from '../entry/src/main/ets/protocol/Wire.ts';
import { BridgeShellState } from '../tools/harmony-push-bridge/shell-state.mjs';

const Core = await import(coreUrl);
const {
  ShellState,
  cards,
  effectiveQuestionMinSelections,
  inputAnswers,
  isQuestionAnswerValid,
  parseSecretFields,
  questionSelectionCount,
  redactUrlForStatus,
  secretRequestErrorMessage,
  secretValuesAnswer,
  secretValuesFromMap
} = Core;

const phase1Vectors = JSON.parse(
  await readFile(new URL('./upstream-golden/phase1-vectors.json', import.meta.url), 'utf8')
);

function materializeUndefined(value, sentinel) {
  if (value === sentinel) return undefined;
  if (Array.isArray(value)) return value.map((item) => materializeUndefined(item, sentinel));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = materializeUndefined(v, sentinel);
    }
    return out;
  }
  return value;
}

const requestCardSource = await readFile(
  new URL('../entry/src/main/ets/components/RequestCard.ets', import.meta.url),
  'utf8'
);
const clearMethod = requestCardSource.slice(
  requestCardSource.indexOf('  private clearPrivateInput('),
  requestCardSource.indexOf('  @Prop card:')
);
const helperMethods = requestCardSource.slice(
  requestCardSource.indexOf('  private finalAnswers('),
  requestCardSource.indexOf('  private async submit(')
);
const submitMethods = requestCardSource.slice(
  requestCardSource.indexOf('  private async submit('),
  requestCardSource.indexOf('  build()')
);
const RequestCardHarness = new Function(
  'inputAnswers',
  'redactUrlForStatus',
  'secretRequestErrorMessage',
  'secretValuesFromMap',
  compile('return class { ' + clearMethod + helperMethods + submitMethods + ' }')
)(inputAnswers, redactUrlForStatus, secretRequestErrorMessage, secretValuesFromMap);

// ---------------------------------------------------------------------------
// 1. CanonicalDigest.ts — all 18 upstream golden vectors
// ---------------------------------------------------------------------------
test('CanonicalDigest matches all 18 upstream phase1 golden vectors including pinned Unicode vector', () => {
  const vectors = phase1Vectors.sections.canonicalDigest;
  const sentinel = phase1Vectors.undefinedSentinel;
  assert.equal(vectors.length, 18);

  for (const vector of vectors) {
    const input = vector.usesUndefinedSentinel
      ? materializeUndefined(vector.input, sentinel)
      : vector.input;
    assert.equal(
      canonicalJsonDigest(input),
      vector.expected,
      `digest mismatch for vector ${vector.id}`
    );
  }

  assert.equal(
    canonicalJsonDigest({ a: 1, b: { y: 'é漢', x: 'hi' } }),
    '2c7090e5b78e7f0d'
  );
  assert.equal(
    canonicalizeJson({ b: 2, a: undefined, c: [1, undefined, null] }),
    '{"b":2,"c":[1,null,null]}'
  );
});

// ---------------------------------------------------------------------------
// 2. Wire.ts — 25 full Thread replacement events & legacy thread.updated
// ---------------------------------------------------------------------------
const ALL_25_FULL_THREAD_EVENTS = [
  'thread.created',
  'thread.archived',
  'thread.unarchived',
  'thread.deleted',
  'thread.settled',
  'thread.unsettled',
  'thread.snoozed',
  'thread.unsnoozed',
  'thread.auto-settle-set',
  'thread.pinned',
  'thread.unpinned',
  'thread.pin-reordered',
  'thread.active-reordered',
  'thread.metadata-updated',
  'thread.runtime-mode-updated',
  'thread.interaction-mode-updated',
  'thread.model-selection-updated',
  'thread.provider-switched',
  'thread.guest-share-updated',
  'thread.pull-request-synced',
  'thread.issue-synced',
  'thread.visited',
  'thread.tags-updated',
  'thread.tool-overrides-updated',
  'thread.marked-unread'
];

test('ThreadState performs full entity replacement on all 25 thread events, clearing stale handoff/group and validating id', () => {
  assert.equal(ALL_25_FULL_THREAD_EVENTS.length, 25);

  for (const eventType of ALL_25_FULL_THREAD_EVENTS) {
    const state = new ThreadState('thr-1');
    state.apply({
      kind: 'snapshot',
      snapshotSequence: 10,
      projection: {
        thread: {
          id: 'thr-1',
          projectId: 'proj-1',
          title: 'Old Title',
          activeProviderThreadId: 'pt-1',
          handoff: { status: 'pending', targetEnvironmentId: 'env-2' },
          group: { id: 'grp-1', name: 'Old Group' },
          deletedAt: null
        },
        messages: []
      }
    });

    const replacement = {
      id: 'thr-1',
      projectId: 'proj-1',
      title: `Updated via ${eventType}`,
      activeProviderThreadId: 'pt-1',
      ...(eventType === 'thread.deleted' ? { deletedAt: '2026-12-20T00:00:00.000Z' } : {})
    };

    state.apply({
      kind: 'event',
      sequence: 11,
      event: {
        threadId: 'thr-1',
        type: eventType,
        payload: replacement
      }
    });

    assert.equal(state.details.title, `Updated via ${eventType}`, `${eventType} should update title`);
    assert.equal(state.details.handoff, undefined, `${eventType} must clear removed handoff`);
    assert.equal(state.details.group, undefined, `${eventType} must clear removed group`);
    assert.equal(Object.hasOwn(state.details, 'handoff'), false, `${eventType} must not leave handoff key`);
    assert.equal(Object.hasOwn(state.details, 'group'), false, `${eventType} must not leave group key`);
    if (eventType === 'thread.deleted') {
      assert.equal(state.details.deletedAt, '2026-12-20T00:00:00.000Z');
    }

    // Mismatched or missing payload.id must fail closed
    assert.throws(() => {
      state.apply({
        kind: 'event',
        sequence: 12,
        event: { threadId: 'thr-1', type: eventType, payload: { id: 'thr-other', title: 'Bad' } }
      });
    }, /身份不一致/);
    assert.throws(() => {
      state.apply({
        kind: 'event',
        sequence: 13,
        event: { threadId: 'thr-1', type: eventType, payload: { title: 'Missing id' } }
      });
    }, /需要字符串/);
  }
});

test('legacy thread.updated replaces only when full core fields are present, otherwise merges compatibly', () => {
  const state = new ThreadState('thr-legacy');
  state.apply({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: {
        id: 'thr-legacy',
        projectId: 'p1',
        title: 'Initial',
        status: 'idle',
        handoff: { status: 'pending' },
        group: { id: 'g1' },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      messages: []
    }
  });

  // Partial legacy thread.updated merges without dropping existing fields
  state.apply({
    kind: 'event',
    sequence: 2,
    event: {
      threadId: 'thr-legacy',
      type: 'thread.updated',
      payload: { title: 'Patched Title' }
    }
  });
  assert.equal(state.details.title, 'Patched Title');
  assert.deepEqual(state.details.handoff, { status: 'pending' });
  assert.deepEqual(state.details.group, { id: 'g1' });

  // Full legacy thread.updated replaces entity and clears dropped handoff/group
  state.apply({
    kind: 'event',
    sequence: 3,
    event: {
      threadId: 'thr-legacy',
      type: 'thread.updated',
      payload: {
        id: 'thr-legacy',
        projectId: 'p1',
        title: 'Replaced Title',
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z'
      }
    }
  });
  assert.equal(state.details.title, 'Replaced Title');
  assert.equal(state.details.status, 'completed');
  assert.equal(state.details.handoff, undefined);
  assert.equal(state.details.group, undefined);

  // thread.visit-recorded still patches without dropping details
  state.apply({
    kind: 'event',
    sequence: 4,
    event: {
      threadId: 'thr-legacy',
      type: 'thread.visit-recorded',
      payload: { lastVisitedAt: '2026-01-03T00:00:00.000Z', opens: 3 }
    }
  });
  assert.equal(state.details.title, 'Replaced Title');
  assert.equal(state.details.lastVisitedAt, '2026-01-03T00:00:00.000Z');
  assert.equal(state.details.opens, 3);
});

// ---------------------------------------------------------------------------
// 3. Wire.ts — run.background-work-cancelled, run.output-submitted,
//    preserveRunRecordedFields, checkpoint.rollback-requested, contextHandoffs/Transfers
// ---------------------------------------------------------------------------
test('ThreadState handles run.output-submitted, run.background-work-cancelled, preserveRunRecordedFields, rollback-requested, and context handoffs/transfers', () => {
  const state = new ThreadState('thr-run');
  state.apply({
    kind: 'snapshot',
    snapshotSequence: 10,
    projection: {
      thread: { id: 'thr-run', projectId: 'p1', title: 'Runs' },
      runs: [
        {
          id: 'r1',
          ordinal: 1,
          status: 'running',
          delegatedCompletion: { status: 'delivered' },
          explicitQueue: true
        }
      ],
      messages: [],
      contextHandoffs: [{ id: 'ch-1', status: 'pending', targetRunId: 'r1' }],
      contextTransfers: [{ id: 'ct-1', status: 'pending', targetThreadId: 'thr-run' }]
    }
  });

  assert.equal(state.contextHandoffs.length, 1);
  assert.equal(state.contextTransfers.length, 1);

  // run.background-work-cancelled updates restartCancelledBackgroundWork without cancelling the run
  state.apply({
    kind: 'event',
    sequence: 11,
    event: {
      threadId: 'thr-run',
      type: 'run.background-work-cancelled',
      payload: {
        runId: 'r1',
        restartCancelledBackgroundWork: [
          { kind: 'shell', label: 'npm run dev', id: 'sh-1', awaited: true }
        ]
      }
    }
  });
  assert.equal(state.runs[0].status, 'running');
  assert.deepEqual(state.runs[0].restartCancelledBackgroundWork, [
    { kind: 'shell', label: 'npm run dev', id: 'sh-1', awaited: true }
  ]);
  assert.equal(state.notices, '');

  // run.output-submitted accepts null value as well as structured JSON value
  state.apply({
    kind: 'event',
    sequence: 12,
    event: {
      threadId: 'thr-run',
      type: 'run.output-submitted',
      payload: {
        runId: 'r1',
        output: { value: null, submittedAt: '2026-12-20T01:00:00.000Z' }
      }
    }
  });
  assert.deepEqual(state.runs[0].output, {
    value: null,
    submittedAt: '2026-12-20T01:00:00.000Z'
  });

  state.apply({
    kind: 'event',
    sequence: 13,
    event: {
      threadId: 'thr-run',
      type: 'run.output-submitted',
      payload: {
        runId: 'r1',
        output: { value: { summary: 'ok' }, submittedAt: '2026-12-20T01:01:00.000Z' }
      }
    }
  });
  assert.deepEqual(state.runs[0].output, {
    value: { summary: 'ok' },
    submittedAt: '2026-12-20T01:01:00.000Z'
  });

  // Subsequent run.updated without recorded fields MUST preserve all 4 recorded fields
  state.apply({
    kind: 'event',
    sequence: 14,
    event: {
      threadId: 'thr-run',
      type: 'run.updated',
      payload: {
        id: 'r1',
        ordinal: 1,
        status: 'completed',
        completedAt: '2026-12-20T01:02:00.000Z'
      }
    }
  });
  assert.equal(state.runs[0].status, 'completed');
  assert.deepEqual(state.runs[0].output, {
    value: { summary: 'ok' },
    submittedAt: '2026-12-20T01:01:00.000Z'
  });
  assert.deepEqual(state.runs[0].restartCancelledBackgroundWork, [
    { kind: 'shell', label: 'npm run dev', id: 'sh-1', awaited: true }
  ]);
  assert.deepEqual(state.runs[0].delegatedCompletion, { status: 'delivered' });
  assert.equal(state.runs[0].explicitQueue, true);

  // Direct helper check for preserveRunRecordedFields
  const preserved = preserveRunRecordedFields(
    { id: 'r1', output: { value: 42, submittedAt: 't' }, explicitQueue: true },
    { id: 'r1', status: 'running' }
  );
  assert.deepEqual(preserved.output, { value: 42, submittedAt: 't' });
  assert.equal(preserved.explicitQueue, true);

  // M1 regression: already-recorded output (v2) MUST win even when a later run.updated/run.created
  // carries a stale output (v1); only run.output-submitted updates output.
  const v1 = { value: { version: 1 }, submittedAt: '2026-12-20T01:00:00.000Z' };
  const v2 = { value: { version: 2 }, submittedAt: '2026-12-20T01:01:00.000Z' };
  const v3 = { value: { version: 3 }, submittedAt: '2026-12-20T01:05:00.000Z' };
  assert.deepEqual(
    preserveRunRecordedFields(
      { id: 'r1', status: 'running', output: v2 },
      { id: 'r1', status: 'completed', output: v1 }
    ).output,
    v2,
    'preserveRunRecordedFields must retain current.output over stale lifecycle output'
  );
  // First submit v2 on r1
  state.apply({
    kind: 'event',
    sequence: 15,
    event: {
      threadId: 'thr-run',
      type: 'run.output-submitted',
      payload: { runId: 'r1', output: v2 }
    }
  });
  assert.deepEqual(state.runs[0].output, v2);
  // Stale run.updated carrying v1 must NOT regress r1.output from v2 to v1
  state.apply({
    kind: 'event',
    sequence: 16,
    event: {
      threadId: 'thr-run',
      type: 'run.updated',
      payload: { id: 'r1', ordinal: 1, status: 'completed', output: v1 }
    }
  });
  assert.deepEqual(state.runs[0].output, v2, 'run.updated with stale v1 must keep v2');
  // Stale run.created carrying v1 must also NOT regress r1.output from v2 to v1
  state.apply({
    kind: 'event',
    sequence: 17,
    event: {
      threadId: 'thr-run',
      type: 'run.created',
      payload: { id: 'r1', ordinal: 1, status: 'completed', output: v1 }
    }
  });
  assert.deepEqual(state.runs[0].output, v2, 'run.created with stale v1 must keep v2');
  // Explicit run.output-submitted updates r1.output to v3
  state.apply({
    kind: 'event',
    sequence: 18,
    event: {
      threadId: 'thr-run',
      type: 'run.output-submitted',
      payload: { runId: 'r1', output: v3 }
    }
  });
  assert.deepEqual(state.runs[0].output, v3, 'run.output-submitted must update output to v3');

  // checkpoint.rollback-requested advances cursor without throwing
  state.apply({
    kind: 'event',
    sequence: 19,
    event: {
      threadId: 'thr-run',
      type: 'checkpoint.rollback-requested',
      payload: { requestId: 'cmd-rb', checkpointId: 'cp-1' }
    }
  });
  assert.equal(state.cursor, 19);

  // context-handoff.updated & context-transfer.created/updated upsert cleanly
  state.apply({
    kind: 'event',
    sequence: 20,
    event: {
      threadId: 'thr-run',
      type: 'context-handoff.updated',
      payload: { id: 'ch-1', status: 'completed', targetRunId: 'r1' }
    }
  });
  assert.equal(state.contextHandoffs.length, 1);
  assert.equal(state.contextHandoffs[0].status, 'completed');

  state.apply({
    kind: 'event',
    sequence: 21,
    event: {
      threadId: 'thr-run',
      type: 'context-transfer.created',
      payload: { id: 'ct-2', status: 'pending', targetThreadId: 'thr-run' }
    }
  });
  state.apply({
    kind: 'event',
    sequence: 22,
    event: {
      threadId: 'thr-run',
      type: 'context-transfer.updated',
      payload: { id: 'ct-2', status: 'applied', targetThreadId: 'thr-run' }
    }
  });
  assert.equal(state.contextTransfers.length, 2);
  assert.equal(state.contextTransfers.find((x) => x.id === 'ct-2')?.status, 'applied');
});

// ---------------------------------------------------------------------------
// 4. Wire.ts — withPreviousProviderTurnUsage + OpenCode exception
// ---------------------------------------------------------------------------
test('provider-turn.updated preserves previous tokenUsage except on completed OpenCode turn with turnTokenUsage', () => {
  const prevUsage = { totalTokens: 12000, contextWindow: 200000 };
  const turns = [
    { id: 'pt-codex', nativeTurnRef: { driver: 'codex', nativeId: 'n1' }, completedAt: null, tokenUsage: prevUsage },
    { id: 'pt-oc', nativeTurnRef: { driver: 'opencode', nativeId: 'n2' }, completedAt: null, tokenUsage: prevUsage }
  ];

  // Non-opencode omits tokenUsage -> preserves previous tokenUsage
  const codexCompleted = withPreviousProviderTurnUsage(turns, {
    id: 'pt-codex',
    nativeTurnRef: { driver: 'codex', nativeId: 'n1' },
    completedAt: '2026-12-20T00:05:00.000Z',
    turnTokenUsage: { inputTokens: 100, outputTokens: 50 }
  });
  assert.deepEqual(codexCompleted.tokenUsage, prevUsage);

  // OpenCode still running (completedAt === null) -> preserves previous tokenUsage
  const ocRunning = withPreviousProviderTurnUsage(turns, {
    id: 'pt-oc',
    nativeTurnRef: { driver: 'opencode', nativeId: 'n2' },
    completedAt: null,
    turnTokenUsage: { inputTokens: 100, outputTokens: 50 }
  });
  assert.deepEqual(ocRunning.tokenUsage, prevUsage);

  // OpenCode completed WITHOUT turnTokenUsage -> preserves previous tokenUsage
  const ocCompletedNoTurnUsage = withPreviousProviderTurnUsage(turns, {
    id: 'pt-oc',
    nativeTurnRef: { driver: 'opencode', nativeId: 'n2' },
    completedAt: '2026-12-20T00:05:00.000Z'
  });
  assert.deepEqual(ocCompletedNoTurnUsage.tokenUsage, prevUsage);

  // OpenCode completed WITH turnTokenUsage and omitted tokenUsage -> OpenCode compaction exception!
  const ocCompacted = withPreviousProviderTurnUsage(turns, {
    id: 'pt-oc',
    nativeTurnRef: { driver: 'opencode', nativeId: 'n2' },
    completedAt: '2026-12-20T00:05:00.000Z',
    turnTokenUsage: { inputTokens: 500, outputTokens: 120 }
  });
  assert.equal(ocCompacted.tokenUsage, undefined);

  // End-to-end through ThreadState.apply
  const state = new ThreadState('thr-turns');
  state.apply({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: { id: 'thr-turns' },
      messages: [],
      providerTurns: turns.map((t) => ({ ...t }))
    }
  });
  state.apply({
    kind: 'event',
    sequence: 2,
    event: {
      threadId: 'thr-turns',
      type: 'provider-turn.updated',
      payload: {
        id: 'pt-codex',
        nativeTurnRef: { driver: 'codex', nativeId: 'n1' },
        completedAt: '2026-12-20T00:05:00.000Z'
      }
    }
  });
  state.apply({
    kind: 'event',
    sequence: 3,
    event: {
      threadId: 'thr-turns',
      type: 'provider-turn.updated',
      payload: {
        id: 'pt-oc',
        nativeTurnRef: { driver: 'opencode', nativeId: 'n2' },
        completedAt: '2026-12-20T00:05:00.000Z',
        turnTokenUsage: { inputTokens: 200, outputTokens: 80 }
      }
    }
  });
  assert.deepEqual(state.providerTurns.find((t) => t.id === 'pt-codex')?.tokenUsage, prevUsage);
  assert.equal(state.providerTurns.find((t) => t.id === 'pt-oc')?.tokenUsage, undefined);
});

// ---------------------------------------------------------------------------
// 5. Wire.ts — thread.pull-request-link-updated (no append on unlinked PR + dedupe)
// ---------------------------------------------------------------------------
test('thread.pull-request-link-updated replaces existing normalized PR key, deduplicates, and never appends unlinked PR', () => {
  assert.equal(
    normalizePullRequestLinkKey({ host: 'GitHub.com', repository: 'Org/Repo%20(1).git', number: 42 }),
    normalizePullRequestLinkKey({ host: 'github.com', repository: 'org/repo%20%281%29', number: 42 })
  );

  const state = new ThreadState('thr-pr');
  state.apply({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: {
        id: 'thr-pr',
        title: 'PR Test',
        pullRequests: [
          { host: 'GitHub.com', repository: 'Org/Repo', number: 10, state: 'open' },
          { host: 'github.com', repository: 'org/other', number: 20, state: 'open' },
          { host: 'github.com', repository: 'org/repo.git', number: 10, state: 'stale-dup' }
        ]
      },
      messages: []
    }
  });

  // Update PR #10 -> replaces first match in place and deduplicates second normalized match
  state.apply({
    kind: 'event',
    sequence: 2,
    event: {
      threadId: 'thr-pr',
      type: 'thread.pull-request-link-updated',
      payload: { host: 'github.com', repository: 'org/repo', number: 10, state: 'merged' }
    }
  });
  assert.deepEqual(state.details.pullRequests, [
    { host: 'github.com', repository: 'org/repo', number: 10, state: 'merged' },
    { host: 'github.com', repository: 'org/other', number: 20, state: 'open' }
  ]);
  assert.equal(state.details.title, 'PR Test');

  // Late update for already-unlinked PR #99 MUST NOT append it
  state.apply({
    kind: 'event',
    sequence: 3,
    event: {
      threadId: 'thr-pr',
      type: 'thread.pull-request-link-updated',
      payload: { host: 'github.com', repository: 'org/repo', number: 99, state: 'open' }
    }
  });
  assert.equal(state.details.pullRequests.length, 2);
  assert.equal(state.details.pullRequests.some((p) => p.number === 99), false);

  // Historical action === 'unlinked' compatibility removes PR #20
  state.apply({
    kind: 'event',
    sequence: 4,
    event: {
      threadId: 'thr-pr',
      type: 'thread.pull-request-link-updated',
      payload: { host: 'github.com', repository: 'org/other', number: 20, action: 'unlinked' }
    }
  });
  assert.equal(state.details.pullRequests.length, 1);
  assert.equal(state.details.pullRequests[0].number, 10);
});

// ---------------------------------------------------------------------------
// 6. Wire.ts — P1-52 attachment receive side fullSizeBytes ?? sizeBytes
// ---------------------------------------------------------------------------
test('P1-52 extractAttachments prefers valid fullSizeBytes over sizeBytes and records fullSizeBytes', () => {
  const state = new ThreadState('thr-att');
  state.apply({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: { id: 'thr-att' },
      messages: [
        {
          id: 'm1',
          threadId: 'thr-att',
          role: 'user',
          text: 'large files',
          streaming: false,
          attachments: [
            {
              id: 'a-big',
              type: 'file',
              name: 'dataset.zip',
              mimeType: 'application/zip',
              sizeBytes: 10485760,
              fullSizeBytes: 52428800,
              relativeUrl: '/secret',
              path: '/private/path'
            },
            {
              id: 'a-normal',
              type: 'file',
              name: 'readme.md',
              mimeType: 'text/markdown',
              sizeBytes: 2048
            },
            {
              id: 'a-invalid-full',
              type: 'file',
              name: 'fallback.bin',
              mimeType: 'application/octet-stream',
              sizeBytes: 4096,
              fullSizeBytes: -10
            },
            {
              id: 'a-zero-full',
              type: 'file',
              name: 'empty.txt',
              mimeType: 'text/plain',
              sizeBytes: 12,
              fullSizeBytes: 0
            }
          ]
        }
      ]
    }
  });

  const atts = state.messages[0].attachments;
  assert.equal(atts.length, 4);
  assert.deepEqual(atts[0], {
    id: 'a-big',
    type: 'file',
    name: 'dataset.zip',
    mimeType: 'application/zip',
    sizeBytes: 52428800,
    fullSizeBytes: 52428800
  });
  assert.deepEqual(atts[1], {
    id: 'a-normal',
    type: 'file',
    name: 'readme.md',
    mimeType: 'text/markdown',
    sizeBytes: 2048
  });
  assert.equal(Object.hasOwn(atts[1], 'fullSizeBytes'), false);
  assert.deepEqual(atts[2], {
    id: 'a-invalid-full',
    type: 'file',
    name: 'fallback.bin',
    mimeType: 'application/octet-stream',
    sizeBytes: 4096
  });
  assert.equal(Object.hasOwn(atts[2], 'fullSizeBytes'), false);
  assert.deepEqual(atts[3], {
    id: 'a-zero-full',
    type: 'file',
    name: 'empty.txt',
    mimeType: 'text/plain',
    sizeBytes: 0,
    fullSizeBytes: 0
  });
  assert.equal(JSON.stringify(atts).includes('/secret'), false);
  assert.equal(JSON.stringify(atts).includes('/private/path'), false);

  // Also works in prependHistory
  state.prependHistory([
    {
      id: 'item-old',
      type: 'user_message',
      messageId: 'm0',
      text: 'earlier',
      attachments: [
        { id: 'a-old', type: 'file', name: 'archive.tar', mimeType: 'application/x-tar', sizeBytes: 100, fullSizeBytes: 999999 }
      ]
    }
  ]);
  assert.equal(state.messages[0].attachments[0].sizeBytes, 999999);
  assert.equal(state.messages[0].attachments[0].fullSizeBytes, 999999);
});

// ---------------------------------------------------------------------------
// 7. Core.ts ShellState & BridgeShellState — synchronized.throughSequence
// ---------------------------------------------------------------------------
for (const [label, createShell] of [
  ['ShellState (Core.ts)', () => new ShellState()],
  ['BridgeShellState (shell-state.mjs)', () => new BridgeShellState()]
]) {
  test(`${label}: advances cursor on synchronized.throughSequence only during resume without authoritative snapshot`, () => {
    const shell = createShell();

    // Fresh shell (not resuming): synchronized.throughSequence must not advance from -1
    shell.apply({ kind: 'synchronized', throughSequence: 50 });
    assert.equal(shell.cursor, -1);
    assert.equal(shell.resumeCursor, -1);

    // Initial authoritative snapshot at seq 10
    shell.apply({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 10,
        projects: [{ id: 'p1', title: 'P1', workspaceRoot: '/ws' }],
        threads: [{ id: 't1', title: 'T1', projectId: 'p1' }]
      }
    });
    assert.equal(shell.cursor, 10);
    assert.equal(shell.resumeCursor, 10);

    // Non-resume synchronized with higher throughSequence must be ignored
    shell.apply({ kind: 'synchronized', throughSequence: 99 });
    assert.equal(shell.cursor, 10);
    assert.equal(shell.resumeCursor, 10);

    // Reconnect resume with NO deltas: throughSequence advances cursor & resumeCursor
    shell.resetForReconnect();
    assert.equal(shell.cursor, -1);
    assert.equal(shell.resumeCursor, 10);
    shell.apply({ kind: 'synchronized', throughSequence: 25 });
    assert.equal(shell.cursor, 25);
    assert.equal(shell.resumeCursor, 25);
    assert.equal(shell.liveSynced, true);

    // Second synchronized without another resetForReconnect must NOT advance again
    shell.apply({ kind: 'synchronized', throughSequence: 40 });
    assert.equal(shell.cursor, 25);
    assert.equal(shell.resumeCursor, 25);

    // Reconnect resume where enrichment snapshot lands before synchronized: still advances!
    shell.resetForReconnect();
    shell.apply({
      kind: 'snapshot',
      resolvedRepositoryIdentityRoots: ['/ws'],
      snapshot: {
        snapshotSequence: 25,
        projects: [{ id: 'p1', title: 'P1', workspaceRoot: '/ws', repositoryIdentity: { canonicalKey: 'gh:a/b' } }],
        threads: []
      }
    });
    shell.apply({ kind: 'synchronized', throughSequence: 33 });
    assert.equal(shell.cursor, 33);
    assert.equal(shell.resumeCursor, 33);

    // Reconnect resume where a delta advances to 36, then lower/invalid throughSequence never regresses
    shell.resetForReconnect();
    shell.apply({
      kind: 'thread.updated',
      sequence: 36,
      location: 'active',
      thread: { id: 't1', title: 'T1 v2', projectId: 'p1' }
    });
    shell.apply({ kind: 'synchronized', throughSequence: 34 });
    assert.equal(shell.cursor, 36);
    assert.equal(shell.resumeCursor, 36);

    for (const bad of [-1, 37.5, Number.NaN, Number.POSITIVE_INFINITY, '50', Number.MAX_SAFE_INTEGER + 1]) {
      shell.resetForReconnect();
      shell.apply({ kind: 'synchronized', throughSequence: bad });
      assert.equal(shell.cursor, 36, `invalid throughSequence ${String(bad)} must not advance`);
      assert.equal(shell.resumeCursor, 36);
    }

    // Reconnect resume where an authoritative snapshot lands: throughSequence MUST NOT advance past it!
    shell.resetForReconnect();
    shell.apply({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 12,
        projects: [{ id: 'p1', title: 'P1', workspaceRoot: '/ws' }],
        threads: [{ id: 't1', title: 'Restarted', projectId: 'p1' }]
      }
    });
    assert.equal(shell.cursor, 12);
    shell.apply({ kind: 'synchronized', throughSequence: 80 });
    assert.equal(shell.cursor, 12);
    assert.equal(shell.resumeCursor, 12);
  });
}

// ---------------------------------------------------------------------------
// 8. Core.ts & RequestCard.ets — P0-10 minSelections & live questions update
// ---------------------------------------------------------------------------
test('P0-10 cards() parses minSelections and questionSelectionCount/isQuestionAnswerValid enforce multi-select bounds', () => {
  const [card] = cards(
    [{ id: 'req-1', status: 'pending', responseCapability: { type: 'live' } }],
    [
      {
        id: 'item-1',
        requestId: 'req-1',
        type: 'user_input_request',
        questions: [
          {
            id: 'q-req-min2',
            header: 'Targets',
            question: 'Pick at least two',
            multiSelect: true,
            minSelections: 2,
            required: true,
            allowCustomAnswer: false,
            options: [{ label: 'Web' }, { label: 'Desktop' }, { label: 'Mobile' }]
          },
          {
            id: 'q-opt-min2',
            header: 'Optional Targets',
            question: 'Optionally pick two',
            multiSelect: true,
            minSelections: 2,
            required: false,
            allowCustomAnswer: true,
            options: [{ label: 'Lint' }, { label: 'Test' }, { label: 'CI' }]
          },
          {
            id: 'q-default-req-multi',
            header: 'Default Req Multi',
            question: 'Pick one+',
            multiSelect: true,
            required: true,
            options: [{ label: 'A' }]
          },
          {
            id: 'q-default-opt-multi',
            header: 'Default Opt Multi',
            question: 'Optional multi',
            multiSelect: true,
            required: false,
            minSelections: -3,
            options: [{ label: 'B' }]
          },
          {
            id: 'q-single',
            header: 'Single',
            question: 'Pick one',
            multiSelect: false,
            required: true,
            options: [{ label: 'X' }]
          }
        ]
      }
    ]
  );

  const [qReqMin2, qOptMin2, qDefaultReq, qDefaultOpt, qSingle] = card.questions;
  assert.equal(qReqMin2.minSelections, 2);
  assert.equal(qOptMin2.minSelections, 2);
  assert.equal(qDefaultReq.minSelections, 1);
  assert.equal(qDefaultOpt.minSelections, 0);
  assert.equal(qSingle.minSelections, 0);
  assert.equal(effectiveQuestionMinSelections(qReqMin2), 2);

  // Required multi-select with minSelections: 2, custom: false
  assert.equal(questionSelectionCount(qReqMin2, ['Web']), 1);
  assert.equal(questionSelectionCount(qReqMin2, ['Web', 'Web']), 1);
  assert.equal(questionSelectionCount(qReqMin2, ['Web'], 'Ignored custom', 2), 1);
  assert.equal(isQuestionAnswerValid(qReqMin2, []), false);
  assert.equal(isQuestionAnswerValid(qReqMin2, ['Web']), false);
  assert.equal(isQuestionAnswerValid(qReqMin2, ['Web'], 'Ignored custom', 1), false);
  assert.equal(isQuestionAnswerValid(qReqMin2, ['Web', 'Mobile']), true);

  // Optional multi-select with minSelections: 2, custom: true
  assert.equal(isQuestionAnswerValid(qOptMin2, []), true);
  assert.equal(isQuestionAnswerValid(qOptMin2, ['Lint']), false);
  assert.equal(isQuestionAnswerValid(qOptMin2, [], 'Custom only'), false);
  assert.equal(questionSelectionCount(qOptMin2, ['Lint'], 'Custom'), 2);
  assert.equal(isQuestionAnswerValid(qOptMin2, ['Lint'], 'Custom'), true);
  assert.equal(questionSelectionCount(qOptMin2, ['Lint'], 'Lint'), 1);
  assert.equal(isQuestionAnswerValid(qOptMin2, ['Lint'], 'Lint'), false);
  assert.equal(isQuestionAnswerValid(qOptMin2, ['Lint', 'CI']), true);
});

test('RequestCard enforces minSelections on submit, renders hint, and preserves local answers across live card.questions updates', async () => {
  assert.ok(requestCardSource.includes('至少选择 '));
  assert.ok(requestCardSource.includes('isQuestionAnswerValid('));
  assert.ok(requestCardSource.includes('questionSelectionCount('));
  assert.ok(requestCardSource.includes("field.optional === true ? field.label + '（可选）' : field.label"));

  const sent = [];
  const q1 = {
    id: 'q1',
    header: 'Targets',
    text: 'Choose at least 2',
    label: 'Targets',
    options: ['Web', 'Desktop', 'Mobile'],
    optionItems: [],
    descriptions: [],
    values: ['Web', 'Desktop', 'Mobile'],
    multi: true,
    required: true,
    custom: true,
    initial: '',
    minSelections: 2
  };
  const card = Object.assign(new RequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-1',
      kind: 'input',
      requestId: 'req-1',
      enabled: true,
      questions: [q1],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map([['q1', ['Web']]]),
    customAnswers: new Map(),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        sent.push(answers);
      }
    }
  });

  // Only 1 selection -> rejected with hint and local answers preserved
  await card.submit('');
  assert.equal(sent.length, 0);
  assert.equal(card.submitted, false);
  assert.equal(card.status, '请至少选择 2 项');
  assert.deepEqual(card.answers.get('q1'), ['Web']);

  // Live update to card.questions adds q2 with initial answer -> existing q1 selection preserved!
  const q2 = {
    id: 'q2',
    header: 'Note',
    text: 'Any note?',
    label: 'Note',
    options: [],
    optionItems: [],
    descriptions: [],
    values: [],
    multi: false,
    required: true,
    custom: true,
    initial: 'prefilled-note',
    minSelections: 0
  };
  card.card = {
    ...card.card,
    questions: [q1, q2]
  };
  assert.deepEqual(card.answers.get('q1'), ['Web']);
  assert.equal(card.finalAnswers().q2, 'prefilled-note');

  // Permission watch change does not wipe unsubmitted answers
  card.canUseSecretReferences = false;
  card.onSecretReferencePermissionChanged();
  assert.deepEqual(card.answers.get('q1'), ['Web']);

  // Foreground staying true does not wipe unsubmitted answers
  card.foreground = true;
  card.clearPrivateInput();
  assert.deepEqual(card.answers.get('q1'), ['Web']);

  // Adding a custom answer brings q1 selection count to 2 (Web + CI) -> submits both!
  card.customAnswers.set('q1', 'CI');
  await card.submit('');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { q1: ['Web', 'CI'], q2: 'prefilled-note' });
  assert.equal(card.submitted, true);
});

test('M6 RequestCard: live option update removes stale selections, blocks invalid minSelections/maxSelections submit, and succeeds after picking valid replacement', async () => {
  const sent = [];
  const makeQuestion = (values, overrides = {}) => ({
    id: 'q-targets',
    header: 'Targets',
    text: 'Pick 2 targets',
    label: 'Targets',
    options: values.slice(),
    optionItems: values.map((v) => ({ label: v, description: '', preview: '', value: v, recommended: false })),
    descriptions: values.map(() => ''),
    values: values.slice(),
    multi: true,
    required: true,
    custom: false,
    initial: '',
    minSelections: 2,
    ...overrides
  });

  const card = Object.assign(new RequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-m6',
      kind: 'input',
      requestId: 'req-m6',
      enabled: true,
      questions: [makeQuestion(['Web', 'Desktop', 'Mobile'])],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map([['q-targets', ['Web', 'Desktop']]]),
    customAnswers: new Map([['q-targets', 'Disallowed Custom']]),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        sent.push(answers);
      }
    }
  });

  // Live update: same question id updates options to ['Web', 'Mobile'] with custom: false
  card.card = {
    ...card.card,
    questions: [makeQuestion(['Web', 'Mobile'], { custom: false, minSelections: 2 })]
  };

  // Even BEFORE reconcileQuestionAnswers() runs, derived count & finalAnswers ignore stale 'Desktop' and disallowed custom text
  assert.equal(card.questionSelectionCountOf(card.card.questions[0]), 1);
  assert.deepEqual(card.finalAnswers(), { 'q-targets': ['Web'] });
  assert.equal(card.validateQuestionAnswer(card.card.questions[0]), '请至少选择 2 项');

  // Submitting directly prunes 'Desktop' & disallowed custom text, blocks submit, and NEVER sends 'Desktop'
  await card.submit('');
  assert.equal(sent.length, 0, 'stale Desktop must not satisfy minSelections=2');
  assert.equal(card.submitted, false);
  assert.equal(card.status, '请至少选择 2 项');
  assert.deepEqual(card.answers.get('q-targets'), ['Web'], 'Desktop must be removed from local answers');
  assert.equal(card.customAnswers.has('q-targets'), false, 'disallowed custom answer must be removed');

  // Selecting 'Mobile' brings valid selection count to 2 -> submit succeeds with ['Web', 'Mobile']
  card.answers.set('q-targets', ['Web', 'Mobile']);
  await card.submit('');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { 'q-targets': ['Web', 'Mobile'] });
  assert.equal(card.submitted, true);

  // maxSelections enforcement + custom preservation when custom: true
  const maxSent = [];
  const maxCard = Object.assign(new RequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-m6-max',
      kind: 'input',
      requestId: 'req-m6-max',
      enabled: true,
      questions: [makeQuestion(['Web', 'Mobile', 'CLI'], { custom: true, minSelections: 1, maxSelections: 2 })],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map([['q-targets', ['Web', 'Desktop', 'Mobile', 'CLI']]]),
    customAnswers: new Map([['q-targets', 'Extra note']]),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        maxSent.push(answers);
      }
    }
  });
  maxCard.reconcileQuestionAnswers();
  assert.deepEqual(maxCard.answers.get('q-targets'), ['Web', 'Mobile', 'CLI'], 'reconcile removes stale Desktop and keeps valid options');
  assert.equal(maxCard.customAnswers.get('q-targets'), 'Extra note', 'reconcile preserves custom text when custom is allowed');
  await maxCard.submit('');
  assert.equal(maxSent.length, 0);
  assert.equal(maxCard.status, '最多选择 2 项');

  // Trim back within maxSelections=2 -> submit succeeds
  maxCard.answers.set('q-targets', ['Web']);
  maxCard.customAnswers.set('q-targets', '');
  await maxCard.submit('');
  assert.equal(maxSent.length, 1);
  assert.deepEqual(maxSent[0], { 'q-targets': ['Web'] });
});

test('R2-M5 RequestCard: clearing all options (options: [], allowCustom: true) clears selected option Desktop instead of promoting it to custom text, while preserving real manual custom input', async () => {
  // Include choose()/selected()/customText() in a full interaction harness for RequestCard.ets
  const chooseSlice = requestCardSource.slice(
    requestCardSource.indexOf('  private choose('),
    requestCardSource.indexOf('  private progressBadgeText(')
  );
  const FullRequestCardHarness = new Function(
    'answerSelected',
    'effectiveQuestionMinSelections',
    'inputAnswers',
    'isQuestionAnswerValid',
    'questionSelectionCount',
    'redactUrlForStatus',
    'secretRequestErrorMessage',
    'secretValuesFromMap',
    compile('return class { ' + clearMethod + chooseSlice + helperMethods + submitMethods + ' }')
  )(
    Core.answerSelected,
    effectiveQuestionMinSelections,
    inputAnswers,
    isQuestionAnswerValid,
    questionSelectionCount,
    redactUrlForStatus,
    secretRequestErrorMessage,
    secretValuesFromMap
  );

  const makeSingleQuestion = (values, overrides = {}) => ({
    id: 'q-platform',
    header: 'Platform',
    text: 'Choose target platform',
    label: 'Platform',
    options: values.slice(),
    optionItems: values.map((v) => ({ label: v, description: '', preview: '', value: v, recommended: false })),
    descriptions: values.map(() => ''),
    values: values.slice(),
    multi: false,
    required: true,
    custom: true,
    initial: '',
    minSelections: 0,
    ...overrides
  });

  // Scenario 1 (exact Astra repro): user single-selects option 'Desktop', then card.questions live-updates
  // to options: [] with custom: true (allowCustom: true) -> 'Desktop' MUST be cleared and MUST NOT be submitted as custom answer!
  const sent1 = [];
  const card1 = Object.assign(new FullRequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-r2m5-1',
      kind: 'input',
      requestId: 'req-r2m5-1',
      enabled: true,
      questions: [makeSingleQuestion(['Web', 'Desktop'], { custom: true, required: true })],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map(),
    customAnswers: new Map(),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        sent1.push(answers);
      }
    }
  });

  card1.choose(card1.card.questions[0], 'Desktop');
  assert.equal(card1.answers.get('q-platform'), 'Desktop');
  assert.equal(card1.selected(card1.card.questions[0], 'Desktop'), true);
  assert.deepEqual(card1.finalAnswers(), { 'q-platform': 'Desktop' });

  // Live update empties all options while keeping custom: true
  card1.card = {
    ...card1.card,
    questions: [makeSingleQuestion([], { custom: true, required: true })]
  };

  // Immediately (even before reconcile runs): 'Desktop' is NOT treated as custom text or valid answer!
  assert.deepEqual(card1.sanitizedOptionSelectionsOf(card1.card.questions[0]), []);
  assert.equal(card1.questionSelectionCountOf(card1.card.questions[0]), 0);
  assert.equal(card1.questionAnswered(card1.card.questions[0]), false);
  assert.equal(card1.allRequiredAnswered(), false);
  assert.deepEqual(card1.finalAnswers(), {});
  assert.equal(card1.validateQuestionAnswer(card1.card.questions[0]), '请回答所有必填问题');

  // Submitting clears stale 'Desktop' from answers and blocks submission!
  await card1.submit('');
  assert.equal(sent1.length, 0, 'stale option Desktop MUST NOT be submitted as custom answer');
  assert.equal(card1.submitted, false);
  assert.equal(card1.answers.has('q-platform'), false, 'Desktop must be cleared from answers');
  assert.equal(card1.customAnswers.has('q-platform'), false);
  assert.equal(card1.status, '请回答所有必填问题');

  // Attempting choose() when options is [] is also a strict no-op
  card1.choose(card1.card.questions[0], 'Desktop');
  assert.equal(card1.answers.has('q-platform'), false);

  // Scenario 2: optional question (required: false) where user selected 'Desktop', then options -> [] with custom: true.
  // Submit MUST clear 'Desktop' and pause with option-updated notice rather than silently submitting 'Desktop' or empty!
  const sent2 = [];
  const card2 = Object.assign(new FullRequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-r2m5-2',
      kind: 'input',
      requestId: 'req-r2m5-2',
      enabled: true,
      questions: [makeSingleQuestion(['Web', 'Desktop'], { custom: true, required: false })],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map(),
    customAnswers: new Map(),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        sent2.push(answers);
      }
    }
  });
  card2.choose(card2.card.questions[0], 'Desktop');
  card2.card = {
    ...card2.card,
    questions: [makeSingleQuestion([], { custom: true, required: false })]
  };
  await card2.submit('');
  assert.equal(sent2.length, 0, 'optional question must not submit cleared option Desktop');
  assert.equal(card2.answers.has('q-platform'), false);
  assert.match(card2.status, /已移除失效选项/);

  // Scenario 3: user manually entered 'MyCustom' in custom input -> options -> [], custom: true ->
  // 'MyCustom' IS preserved and submitted cleanly!
  const sent3 = [];
  const card3 = Object.assign(new FullRequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-r2m5-3',
      kind: 'input',
      requestId: 'req-r2m5-3',
      enabled: true,
      questions: [makeSingleQuestion(['Web', 'Desktop'], { custom: true, required: true })],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map(),
    customAnswers: new Map([['q-platform', 'MyCustom']]),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        sent3.push(answers);
      }
    }
  });
  card3.card = {
    ...card3.card,
    questions: [makeSingleQuestion([], { custom: true, required: true })]
  };
  assert.equal(card3.customText(card3.card.questions[0]), 'MyCustom');
  assert.equal(card3.questionAnswered(card3.card.questions[0]), true);
  assert.deepEqual(card3.finalAnswers(), { 'q-platform': 'MyCustom' });
  await card3.submit('');
  assert.equal(sent3.length, 1);
  assert.deepEqual(sent3[0], { 'q-platform': 'MyCustom' });
  assert.equal(card3.submitted, true);

  // Scenario 4: even if a live update omits options/optionItems/values keys after user chose 'Desktop',
  // optionOriginQuestions still remembers 'Desktop' came from an option and clears it!
  const sent4 = [];
  const card4 = Object.assign(new FullRequestCardHarness(), {
    foreground: true,
    card: {
      id: 'card-r2m5-4',
      kind: 'input',
      requestId: 'req-r2m5-4',
      enabled: true,
      questions: [makeSingleQuestion(['Desktop'], { custom: true, required: true })],
      secretFields: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map(),
    customAnswers: new Map(),
    attachments: new Map(),
    busy: false,
    submitted: false,
    status: '',
    connection: {
      async respond(_requestId, _decision, answers) {
        sent4.push(answers);
      }
    }
  });
  card4.choose(card4.card.questions[0], 'Desktop');
  card4.card = {
    ...card4.card,
    questions: [{ id: 'q-platform', required: true, custom: true, multi: false }]
  };
  await card4.submit('');
  assert.equal(sent4.length, 0);
  assert.equal(card4.answers.has('q-platform'), false);
});

// ---------------------------------------------------------------------------
// 9. Core.ts & RequestCard.ets — P0-10 SecretField.optional
// ---------------------------------------------------------------------------
test('P0-10 SecretField.optional omits empty optional fields while enforcing required fields and at-least-one value', async () => {
  const parsed = parseSecretFields([
    { name: 'email', label: 'Email', secret: false },
    { name: 'password', label: 'Password' },
    { name: 'host', label: 'Host', placeholder: 'api.example.com', secret: false, optional: true },
    { name: 'note', label: 'Note', optional: false }
  ]);
  assert.deepEqual(parsed, [
    { name: 'email', label: 'Email', placeholder: '', secret: false },
    { name: 'password', label: 'Password', placeholder: '', secret: true },
    { name: 'host', label: 'Host', placeholder: 'api.example.com', secret: false, optional: true },
    { name: 'note', label: 'Note', placeholder: '', secret: true }
  ]);

  const mixedFields = [
    { name: 'email', label: 'Email', placeholder: '', secret: false },
    { name: 'password', label: 'Password', placeholder: '', secret: true },
    { name: 'host', label: 'Host', placeholder: '', secret: false, optional: true }
  ];

  // Optional field omitted or blank -> omitted from answer.values
  assert.deepEqual(
    secretValuesAnswer('thr', 'item', { email: ' a@b.dev ', password: ' pw ' }, mixedFields),
    { threadId: 'thr', turnItemId: 'item', answer: { type: 'save', values: { email: 'a@b.dev', password: 'pw' } } }
  );
  assert.deepEqual(
    secretValuesAnswer('thr', 'item', { email: ' a@b.dev ', password: ' pw ', host: '   ' }, mixedFields),
    { threadId: 'thr', turnItemId: 'item', answer: { type: 'save', values: { email: 'a@b.dev', password: 'pw' } } }
  );

  // Optional field filled -> trimmed and included
  assert.deepEqual(
    secretValuesAnswer('thr', 'item', { email: ' a@b.dev ', password: ' pw ', host: ' h:1 ' }, mixedFields),
    { threadId: 'thr', turnItemId: 'item', answer: { type: 'save', values: { email: 'a@b.dev', password: 'pw', host: 'h:1' } } }
  );

  // Required field empty -> rejected even when optional field is filled
  assert.throws(
    () => secretValuesAnswer('thr', 'item', { email: 'a@b.dev', password: '  ', host: 'h:1' }, mixedFields),
    /请填写所有敏感字段/
  );

  // Unknown extra field -> rejected
  assert.throws(
    () => secretValuesAnswer('thr', 'item', { email: 'a@b.dev', password: 'pw', unknown: 'x' }, mixedFields),
    /提交字段与请求不匹配/
  );

  // All-optional fields: empty submission (entries.length === 0) MUST still be rejected!
  const allOptional = [
    { name: 'token', label: 'Token', placeholder: '', secret: true, optional: true },
    { name: 'cookie', label: 'Cookie', placeholder: '', secret: true, optional: true }
  ];
  assert.throws(
    () => secretValuesAnswer('thr', 'item', {}, allOptional),
    /至少填写一个/
  );
  assert.throws(
    () => secretValuesAnswer('thr', 'item', { token: '   ', cookie: '' }, allOptional),
    /至少填写一个/
  );
  assert.deepEqual(
    secretValuesAnswer('thr', 'item', { token: ' tok-1 ', cookie: '  ' }, allOptional),
    { threadId: 'thr', turnItemId: 'item', answer: { type: 'save', values: { token: 'tok-1' } } }
  );

  // secretValuesFromMap omits empty optional fields
  assert.deepEqual(
    secretValuesFromMap(mixedFields, new Map([['email', 'a@b'], ['password', 'pw'], ['host', '   ']])),
    { email: 'a@b', password: 'pw' }
  );

  // RequestCard harness: mixed required + optional
  let submittedSecretValues = null;
  const secretCard = Object.assign(new RequestCardHarness(), {
    card: {
      id: 'sec-opt',
      kind: 'secret',
      secretReference: false,
      secretFields: mixedFields,
      questions: []
    },
    secretValue: '',
    secretValues: new Map([['email', 'a@b.dev']]),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map(),
    customAnswers: new Map(),
    busy: false,
    submitted: false,
    referenceMode: false,
    status: '',
    connection: {
      async secretValues(_id, values) {
        submittedSecretValues = values;
      }
    }
  });
  assert.equal(secretCard.allSecretFieldsFilled(), false);
  await secretCard.submit('');
  assert.equal(submittedSecretValues, null);
  assert.equal(secretCard.submitted, false);
  assert.equal(secretCard.secretValues.get('email'), 'a@b.dev');

  secretCard.setSecretFieldText('password', 'pw');
  assert.equal(secretCard.allSecretFieldsFilled(), true);
  await secretCard.submit('');
  assert.deepEqual(submittedSecretValues, { email: 'a@b.dev', password: 'pw' });
  assert.equal(secretCard.submitted, true);

  // RequestCard harness: all-optional card requires at least one non-empty field
  let allOptSent = null;
  const allOptCard = Object.assign(new RequestCardHarness(), {
    card: {
      id: 'sec-all-opt',
      kind: 'secret',
      secretReference: false,
      secretFields: allOptional,
      questions: []
    },
    secretValue: '',
    secretValues: new Map(),
    secretVisible: false,
    fieldVisible: new Map(),
    answers: new Map(),
    customAnswers: new Map(),
    busy: false,
    submitted: false,
    referenceMode: false,
    status: '',
    connection: {
      async secretValues(_id, values) {
        allOptSent = values;
      }
    }
  });
  assert.equal(allOptCard.allSecretFieldsFilled(), false);
  await allOptCard.submit('');
  assert.equal(allOptSent, null);
  assert.equal(allOptCard.submitted, false);

  allOptCard.setSecretFieldText('cookie', 'sid=123');
  assert.equal(allOptCard.allSecretFieldsFilled(), true);
  await allOptCard.submit('');
  assert.deepEqual(allOptSent, { cookie: 'sid=123' });
  assert.equal(allOptCard.submitted, true);
});
