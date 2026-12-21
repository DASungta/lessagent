import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  MAX_TEXT_DELTA_RESYNCS,
  applyThreadTextDelta,
  canCoalesceThreadTextDeltas,
  coalesceThreadTextDeltas
} from '../entry/src/main/ets/protocol/ThreadDelta.ts';

const ts = createRequire(import.meta.url)(
  (process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents') +
  '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript'
);
const messageSourceRaw = await readFile(
  new URL('../entry/src/main/ets/components/MessageSource.ets', import.meta.url),
  'utf8'
);
const messageSourceCompiled = ts.transpileModule(messageSourceRaw, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
}).outputText;
const {
  MessageSource,
  classifyMessageListUpdate,
  sameStringList
} = await import('data:text/javascript;base64,' + Buffer.from(messageSourceCompiled).toString('base64'));

function makeState(overrides = {}) {
  return {
    messageRecords: overrides.messageRecords || [],
    items: overrides.items || [],
    plans: overrides.plans || []
  };
}

test('MAX_TEXT_DELTA_RESYNCS matches upstream threshold (2)', () => {
  assert.equal(MAX_TEXT_DELTA_RESYNCS, 2);
});

test('applyThreadTextDelta: message target updates record, mirror item, timestamps, dedup flags, and done finalization', () => {
  const msg = {
    id: 'msg-1',
    threadId: 'thread-1',
    role: 'assistant',
    text: 'Hel',
    streaming: true,
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z'
  };
  const mirror = {
    id: 'item-1',
    type: 'assistant_message',
    messageId: 'msg-1',
    status: 'running',
    streaming: true,
    text: 'Hel',
    textOmitted: true,
    bodyDeduped: true,
    updatedAt: '2026-12-21T00:00:00Z'
  };
  const state = makeState({ messageRecords: [msg], items: [mirror] });

  const r1 = applyThreadTextDelta(state, {
    kind: 'text-delta',
    sequence: 10,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 3,
    chunk: 'lo ',
    occurredAt: '2026-12-21T00:00:01Z',
    updatedAt: '2026-12-21T00:00:01.100Z'
  });
  assert.equal(r1.applied, true);
  assert.equal(state.messageRecords[0].text, 'Hello ');
  assert.equal(state.messageRecords[0].streaming, true);
  assert.equal(state.messageRecords[0].updatedAt, '2026-12-21T00:00:01.100Z');
  assert.equal(state.items[0].text, 'Hello ');
  assert.equal(state.items[0].updatedAt, '2026-12-21T00:00:01.100Z');
  assert.equal(state.items[0].streaming, true);
  assert.equal(state.items[0].status, 'running');
  assert.equal('textOmitted' in state.items[0], false);
  assert.equal('bodyDeduped' in state.items[0], false);
  // Original objects were cloned, not mutated in place
  assert.equal(msg.text, 'Hel');
  assert.equal(mirror.text, 'Hel');

  const r2 = applyThreadTextDelta(state, {
    kind: 'text-delta',
    sequence: 11,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 6,
    chunk: 'world!',
    occurredAt: '2026-12-21T00:00:02Z',
    updatedAt: '2026-12-21T00:00:02.100Z',
    mirrorUpdatedAt: '2026-12-21T00:00:02.200Z',
    done: true
  });
  assert.equal(r2.applied, true);
  assert.equal(state.messageRecords[0].text, 'Hello world!');
  assert.equal(state.messageRecords[0].streaming, false);
  assert.equal(state.messageRecords[0].updatedAt, '2026-12-21T00:00:02.100Z');
  assert.equal(state.items[0].text, 'Hello world!');
  assert.equal(state.items[0].streaming, false);
  assert.equal(state.items[0].status, 'completed');
  assert.equal(state.items[0].updatedAt, '2026-12-21T00:00:02.200Z');
  assert.equal(state.items[0].completedAt, '2026-12-21T00:00:02.200Z');

  // Subsequent delta after done fails because streaming is now false
  const r3 = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'message',
    id: 'msg-1',
    offset: 12,
    chunk: 'extra',
    occurredAt: '2026-12-21T00:00:03Z'
  });
  assert.equal(r3.applied, false);
  assert.equal(state.messageRecords[0].text, 'Hello world!');
});

test('applyThreadTextDelta: message without mirrorItemId updates only messageRecords and finds latest id', () => {
  const older = { id: 'msg-1', text: 'old', streaming: false };
  const latest = { id: 'msg-1', text: 'hi', streaming: true };
  const untouchedItem = {
    id: 'item-1',
    type: 'assistant_message',
    messageId: 'msg-1',
    status: 'running',
    streaming: true,
    text: 'hi'
  };
  const state = makeState({ messageRecords: [older, latest], items: [untouchedItem] });

  const res = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'message',
    id: 'msg-1',
    offset: 2,
    chunk: '!',
    occurredAt: '2026-12-21T00:00:05Z'
  });
  assert.equal(res.applied, true);
  assert.equal(state.messageRecords[0], older);
  assert.equal(state.messageRecords[1].text, 'hi!');
  assert.equal(state.messageRecords[1].updatedAt, '2026-12-21T00:00:05Z');
  assert.equal(state.items[0], untouchedItem);
  assert.equal(res.updatedItem, undefined);
});

test('applyThreadTextDelta: atomic rollback when message primary matches but mirror fails', () => {
  const cases = [
    { name: 'missing mirror', items: [] },
    {
      name: 'wrong item type',
      items: [{ id: 'item-1', type: 'reasoning', messageId: 'msg-1', status: 'running', streaming: true, text: 'abc' }]
    },
    {
      name: 'wrong messageId',
      items: [{ id: 'item-1', type: 'assistant_message', messageId: 'msg-other', status: 'running', streaming: true, text: 'abc' }]
    },
    {
      name: 'mirror not running',
      items: [{ id: 'item-1', type: 'assistant_message', messageId: 'msg-1', status: 'completed', streaming: true, text: 'abc' }]
    },
    {
      name: 'mirror not streaming',
      items: [{ id: 'item-1', type: 'assistant_message', messageId: 'msg-1', status: 'running', streaming: false, text: 'abc' }]
    },
    {
      name: 'mirror offset mismatch',
      items: [{ id: 'item-1', type: 'assistant_message', messageId: 'msg-1', status: 'running', streaming: true, text: 'ab' }]
    },
    {
      name: 'mirror text omitted and not restored',
      items: [{ id: 'item-1', type: 'assistant_message', messageId: 'msg-1', status: 'running', streaming: true, textOmitted: true }]
    }
  ];

  for (const tc of cases) {
    const primary = { id: 'msg-1', text: 'abc', streaming: true, updatedAt: '2026-12-21T00:00:00Z' };
    const origItems = tc.items.map((item) => ({ ...item }));
    const state = makeState({ messageRecords: [primary], items: tc.items });

    const res = applyThreadTextDelta(state, {
      kind: 'text-delta',
      target: 'message',
      id: 'msg-1',
      mirrorItemId: 'item-1',
      offset: 3,
      chunk: 'def',
      occurredAt: '2026-12-21T00:00:01Z',
      done: true
    });
    assert.equal(res.applied, false, `expected failure for ${tc.name}`);
    assert.strictEqual(state.messageRecords[0], primary, `primary mutated for ${tc.name}`);
    assert.equal(state.messageRecords[0].text, 'abc', `primary text mutated for ${tc.name}`);
    assert.equal(state.messageRecords[0].streaming, true, `primary streaming mutated for ${tc.name}`);
    assert.deepEqual(state.items, origItems, `items mutated for ${tc.name}`);
  }
});

test('applyThreadTextDelta: turn-item target handles assistant_message, reasoning, proposed_plan and rejects invalid types', () => {
  const state = makeState({
    items: [
      { id: 'ti-msg', type: 'assistant_message', status: 'running', streaming: true, text: 'A' },
      { id: 'ti-reason', type: 'reasoning', status: 'running', streaming: true, text: 'Think' },
      { id: 'ti-plan', type: 'proposed_plan', status: 'running', streaming: true, markdown: '# Plan\n' },
      { id: 'ti-tool', type: 'tool_call', status: 'running', streaming: true, text: 'ls' }
    ]
  });

  const rMsg = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'turn-item',
    id: 'ti-msg',
    offset: 1,
    chunk: 'B',
    occurredAt: '2026-12-21T00:00:01Z',
    done: true
  });
  assert.equal(rMsg.applied, true);
  assert.equal(state.items[0].text, 'AB');
  assert.equal(state.items[0].streaming, false);
  assert.equal(state.items[0].status, 'completed');
  assert.equal(state.items[0].completedAt, '2026-12-21T00:00:01Z');

  const rReason = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'turn-item',
    id: 'ti-reason',
    offset: 5,
    chunk: 'ing...',
    occurredAt: '2026-12-21T00:00:02Z',
    updatedAt: '2026-12-21T00:00:02.500Z'
  });
  assert.equal(rReason.applied, true);
  assert.equal(state.items[1].text, 'Thinking...');
  assert.equal(state.items[1].streaming, true);
  assert.equal(state.items[1].status, 'running');
  assert.equal(state.items[1].updatedAt, '2026-12-21T00:00:02.500Z');

  const rPlan = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'turn-item',
    id: 'ti-plan',
    offset: 7,
    chunk: '- Step 1',
    occurredAt: '2026-12-21T00:00:03Z',
    done: true
  });
  assert.equal(rPlan.applied, true);
  assert.equal(state.items[2].markdown, '# Plan\n- Step 1');
  assert.equal(state.items[2].streaming, false);
  assert.equal(state.items[2].status, 'completed');

  const rTool = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'turn-item',
    id: 'ti-tool',
    offset: 2,
    chunk: ' -la',
    occurredAt: '2026-12-21T00:00:04Z'
  });
  assert.equal(rTool.applied, false);
  assert.equal(state.items[3].text, 'ls');
});

test('applyThreadTextDelta: plan target updates draft/active plan + mirror and rolls back atomically on mirror mismatch', () => {
  const plan = {
    id: 'plan-1',
    kind: 'proposed_plan',
    status: 'draft',
    markdown: '## Goal\n'
  };
  const mirror = {
    id: 'item-plan-1',
    type: 'proposed_plan',
    planId: 'plan-1',
    status: 'running',
    streaming: true,
    markdown: '## Goal\n',
    updatedAt: '2026-12-21T00:00:00Z'
  };
  const state = makeState({ plans: [plan], items: [mirror] });

  const ok = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'plan',
    id: 'plan-1',
    mirrorItemId: 'item-plan-1',
    offset: 8,
    chunk: 'Ship deltas',
    occurredAt: '2026-12-21T00:00:01Z',
    mirrorUpdatedAt: '2026-12-21T00:00:01.200Z'
  });
  assert.equal(ok.applied, true);
  assert.equal(state.plans[0].markdown, '## Goal\nShip deltas');
  assert.equal(state.items[0].markdown, '## Goal\nShip deltas');
  assert.equal(state.items[0].updatedAt, '2026-12-21T00:00:01.200Z');
  assert.equal(state.items[0].streaming, true);

  // Mirror mismatch rolls back plan too
  state.items[0] = { ...state.items[0], planId: 'plan-wrong' };
  const prevPlanRef = state.plans[0];
  const bad = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'plan',
    id: 'plan-1',
    mirrorItemId: 'item-plan-1',
    offset: 19,
    chunk: '\nMore',
    occurredAt: '2026-12-21T00:00:02Z'
  });
  assert.equal(bad.applied, false);
  assert.strictEqual(state.plans[0], prevPlanRef);
  assert.equal(state.plans[0].markdown, '## Goal\nShip deltas');

  // Non-draft/active plan rejected
  state.plans[0] = { ...state.plans[0], status: 'implemented' };
  const badStatus = applyThreadTextDelta(state, {
    kind: 'text-delta',
    target: 'plan',
    id: 'plan-1',
    offset: 19,
    chunk: '!',
    occurredAt: '2026-12-21T00:00:03Z'
  });
  assert.equal(badStatus.applied, false);
});

test('applyThreadTextDelta: rejects malformed delta inputs', () => {
  const state = makeState({
    messageRecords: [{ id: 'msg-1', text: '', streaming: true }]
  });
  const badDeltas = [
    { kind: 'event', target: 'message', id: 'msg-1', offset: 0, chunk: 'a', occurredAt: 't' },
    { kind: 'text-delta', target: 'unknown', id: 'msg-1', offset: 0, chunk: 'a', occurredAt: 't' },
    { kind: 'text-delta', target: 'message', id: '', offset: 0, chunk: 'a', occurredAt: 't' },
    { kind: 'text-delta', target: 'message', id: 'msg-1', offset: -1, chunk: 'a', occurredAt: 't' },
    { kind: 'text-delta', target: 'message', id: 'msg-1', offset: 1.5, chunk: 'a', occurredAt: 't' },
    { kind: 'text-delta', target: 'message', id: 'msg-1', offset: 0, chunk: 42, occurredAt: 't' },
    { kind: 'text-delta', target: 'message', id: 'msg-1', offset: 0, chunk: 'a', occurredAt: '' },
    { kind: 'text-delta', target: 'message', id: 'msg-1', mirrorItemId: '', offset: 0, chunk: 'a', occurredAt: 't' }
  ];
  for (const delta of badDeltas) {
    const res = applyThreadTextDelta(state, delta);
    assert.equal(res.applied, false);
  }
  assert.equal(state.messageRecords[0].text, '');
});

test('canCoalesceThreadTextDeltas & coalesceThreadTextDeltas mirror upstream coalescing rules', () => {
  const d1 = {
    kind: 'text-delta',
    sequence: 1,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 0,
    chunk: 'Hel',
    occurredAt: '2026-12-21T00:00:01Z'
  };
  const d2 = {
    kind: 'text-delta',
    sequence: 2,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 3,
    chunk: 'lo',
    occurredAt: '2026-12-21T00:00:02Z',
    updatedAt: '2026-12-21T00:00:02.100Z'
  };
  const d3Done = {
    kind: 'text-delta',
    sequence: 3,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 5,
    chunk: '',
    occurredAt: '2026-12-21T00:00:03Z',
    done: true
  };
  const d4AfterDone = {
    kind: 'text-delta',
    sequence: 4,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 5,
    chunk: '!',
    occurredAt: '2026-12-21T00:00:04Z'
  };

  assert.equal(canCoalesceThreadTextDeltas(d1, 3, d2), true);
  assert.equal(canCoalesceThreadTextDeltas(d1, 4, d2), false); // offset gap
  assert.equal(canCoalesceThreadTextDeltas(d3Done, 5, d4AfterDone), false); // prev.done === true
  assert.equal(
    canCoalesceThreadTextDeltas(d1, 3, { ...d2, mirrorItemId: undefined }),
    false
  ); // mirrorItemId differs

  // All three coalesce into one when full batch is a single run
  const singleRun = coalesceThreadTextDeltas([d1, d2, d3Done]);
  assert.equal(singleRun.length, 1);
  assert.deepEqual(singleRun[0], {
    kind: 'text-delta',
    sequence: 3,
    target: 'message',
    id: 'msg-1',
    mirrorItemId: 'item-1',
    offset: 0,
    chunk: 'Hello',
    occurredAt: '2026-12-21T00:00:03Z',
    done: true
  });

  // Mixed batch with event barrier, gap, and plan deltas
  const eventBarrier = { kind: 'event', sequence: 5, event: { type: 'run.updated' } };
  const p1 = {
    kind: 'text-delta',
    sequence: 6,
    target: 'plan',
    id: 'plan-1',
    mirrorItemId: 'item-p',
    offset: 0,
    chunk: 'A',
    occurredAt: 't6'
  };
  const p2 = {
    kind: 'text-delta',
    sequence: 7,
    target: 'plan',
    id: 'plan-1',
    mirrorItemId: 'item-p',
    offset: 1,
    chunk: 'B',
    occurredAt: 't7'
  };
  const p3Gap = {
    kind: 'text-delta',
    sequence: 8,
    target: 'plan',
    id: 'plan-1',
    mirrorItemId: 'item-p',
    offset: 9,
    chunk: 'C',
    occurredAt: 't8'
  };
  const mixed = coalesceThreadTextDeltas([d1, d2, d3Done, d4AfterDone, eventBarrier, p1, p2, p3Gap]);
  assert.equal(mixed.length, 5);
  assert.equal(mixed[0].chunk, 'Hello');
  assert.equal(mixed[0].done, true);
  assert.equal(mixed[1], d4AfterDone);
  assert.equal(mixed[2], eventBarrier);
  assert.equal(mixed[3].offset, 0);
  assert.equal(mixed[3].chunk, 'AB');
  assert.equal(mixed[3].sequence, 7);
  assert.equal(mixed[4], p3Gap);
});

test('sameStringList compares optional string arrays without allocation', () => {
  assert.equal(sameStringList(undefined, undefined), true);
  assert.equal(sameStringList(undefined, []), true);
  assert.equal(sameStringList([], undefined), true);
  assert.equal(sameStringList(['a.png', 'b.pdf'], ['a.png', 'b.pdf']), true);
  assert.equal(sameStringList(['a.png'], ['a.png', 'b.pdf']), false);
  assert.equal(sameStringList(['a.png'], ['b.png']), false);
});

test('MessageSource & classifyMessageListUpdate emit incremental prepend, append, tail-change, noop, and reload notifications', () => {
  const m = (id, text, extra = {}) => ({ id, role: 'assistant', text, streaming: false, ...extra });

  // Pure helper classification checks
  assert.equal(classifyMessageListUpdate([], []).kind, 'noop');
  assert.equal(classifyMessageListUpdate([], [m('1', 'a')]).kind, 'reload');
  assert.deepEqual(
    classifyMessageListUpdate([m('2', 'b'), m('3', 'c')], [m('0', 'x'), m('1', 'y'), m('2', 'b'), m('3', 'c!')]),
    {
      kind: 'prepend',
      prependedCount: 2,
      appendedCount: 0,
      addedIndices: [0, 1],
      changedIndices: [3]
    }
  );
  // Simultaneous prepend + append falls back to reload
  assert.equal(
    classifyMessageListUpdate([m('2', 'b')], [m('1', 'a'), m('2', 'b'), m('3', 'c')]).kind,
    'reload'
  );

  // Live MessageSource listener notifications
  const source = new MessageSource();
  const calls = [];
  const listener = {
    onDataAdd: (index) => calls.push(['add', index, source.getData(index).id]),
    onDataChange: (index) => calls.push(['change', index, source.getData(index).text]),
    onDataReloaded: () => calls.push(['reload'])
  };
  source.registerDataChangeListener(listener);

  // Empty -> empty is noop
  const emptyDelta = source.updateWithDelta([]);
  assert.equal(emptyDelta.kind, 'noop');
  assert.deepEqual(calls, []);
  assert.equal(source.lastPrependedCount, 0);

  // Initial load -> reload
  const initialRows = [m('m2', 'two'), m('m3', 'three', { streaming: true })];
  assert.equal(source.update(initialRows), undefined); // void backwards compat
  assert.deepEqual(calls, [['reload']]);
  assert.equal(source.lastPrependedCount, 0);
  calls.length = 0;

  // Identical rows -> noop
  const noopDelta = source.updateWithDelta(initialRows);
  assert.equal(noopDelta.kind, 'noop');
  assert.deepEqual(calls, []);

  // Streaming tail text update -> single onDataChange
  const streamingRows = [initialRows[0], { ...initialRows[1], text: 'three...', streaming: false }];
  const updateDelta = source.updateWithDelta(streamingRows);
  assert.equal(updateDelta.kind, 'update');
  assert.deepEqual(calls, [['change', 1, 'three...']]);
  assert.equal(source.lastPrependedCount, 0);
  calls.length = 0;

  // Attachment list change detected via sameStringList
  const attRows = [streamingRows[0], { ...streamingRows[1], attachmentNames: ['chart.png'] }];
  const attDelta = source.updateWithDelta(attRows);
  assert.equal(attDelta.kind, 'update');
  assert.deepEqual(calls, [['change', 1, 'three...']]);
  calls.length = 0;

  // Pure prepend of older history (+ simultaneous change on shifted tail)
  const prependedRows = [
    m('m0', 'zero'),
    m('m1', 'one'),
    attRows[0],
    { ...attRows[1], text: 'three! final' }
  ];
  const prependDelta = source.updateWithDelta(prependedRows);
  assert.equal(prependDelta.kind, 'prepend');
  assert.equal(prependDelta.prependedCount, 2);
  assert.equal(source.lastPrependedCount, 2);
  assert.deepEqual(calls, [
    ['add', 0, 'm0'],
    ['add', 1, 'm1'],
    ['change', 3, 'three! final']
  ]);
  assert.equal(source.totalCount(), 4);
  assert.equal(source.getData(0).id, 'm0');
  assert.equal(source.getData(3).text, 'three! final');
  calls.length = 0;

  // Pure append resets lastPrependedCount to 0 and only emits onDataAdd
  const appendedRows = [...prependedRows, m('m4', 'four')];
  const appendDelta = source.updateWithDelta(appendedRows);
  assert.equal(appendDelta.kind, 'append');
  assert.equal(appendDelta.appendedCount, 1);
  assert.equal(source.lastPrependedCount, 0);
  assert.deepEqual(calls, [['add', 4, 'm4']]);
  calls.length = 0;

  // Thread switch (different IDs, same length) -> reload
  const switchedRows = [m('x0', 'a'), m('x1', 'b'), m('x2', 'c'), m('x3', 'd'), m('x4', 'e')];
  const reloadDelta = source.updateWithDelta(switchedRows);
  assert.equal(reloadDelta.kind, 'reload');
  assert.equal(source.lastPrependedCount, 0);
  assert.deepEqual(calls, [['reload']]);
});
