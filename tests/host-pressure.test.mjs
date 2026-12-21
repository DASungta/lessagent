import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildStrainedMachineViews,
  CALM_HOST_PRESSURE,
  canHideHostPressureUntilClear,
  formatPressureBytes,
  hideHostPressure,
  hostPressureAgentUsage,
  hostPressureCulprit,
  hostPressureExplanation,
  hostPressureRanking,
  hostPressureSummary,
  hostPressureTitle,
  hostPressureWarningKinds,
  macOSMemoryMessage,
  parseHostPressure,
  parseHostPressureDismissals,
  severeHostPressureKinds,
  shownHostPressureKinds,
  worstHostPressureLevel
} from '../entry/src/main/ets/protocol/HostPressure.ts';

const HOUR_MS = 60 * 60 * 1000;

function makePressure(overrides = {}) {
  return { ...CALM_HOST_PRESSURE, ...overrides };
}

test('parseHostPressure and parseHostPressureDismissals validate wire data and stay forward-compatible', () => {
  assert.equal(parseHostPressure(null), undefined);
  assert.equal(parseHostPressure({ memory: 'bogus', cpu: 'none', io: 'none', disk: 'none' }), undefined);

  const parsed = parseHostPressure({
    memory: 'elevated',
    cpu: 'severe',
    io: 'none',
    disk: 'severe',
    diskFreeBytes: 512 * 1024 * 1024,
    heaviestAgents: [
      { threadId: 't-1', agent: 'claude', memoryBytes: 2_147_483_648, cpuCores: 2.5 },
      { threadId: null, agent: 'codex', memoryBytes: 500_000_000, cpuCores: null },
      { threadId: 'bad', agent: '', memoryBytes: 100, cpuCores: 1 }
    ],
    macOSMemory: { since: 1000, agentBytes: 3_221_225_472 },
    severeSince: { cpu: 2000, disk: 3000 }
  });
  assert.ok(parsed);
  assert.equal(parsed.heaviestAgents.length, 2);
  assert.equal(parsed.heaviestAgents[1].threadId, null);
  assert.deepEqual(parsed.macOSMemory, { since: 1000, agentBytes: 3_221_225_472 });
  assert.deepEqual(parsed.severeSince, { cpu: 2000, disk: 3000 });

  // Preserves explicit macOSMemory: null (distinct from undefined) and empty severeSince: {}.
  const macNull = parseHostPressure({
    memory: 'severe',
    cpu: 'none',
    io: 'none',
    disk: 'none',
    diskFreeBytes: null,
    heaviestAgents: [],
    macOSMemory: null,
    severeSince: {}
  });
  assert.ok(macNull);
  assert.equal(macNull.macOSMemory, null);
  assert.deepEqual(macNull.severeSince, {});

  const dismissals = parseHostPressureDismissals([
    { environmentId: 'env-1', kind: 'memory', since: 1000, until: null },
    { environmentId: 'env-1', kind: 'invalid', since: 1000, until: null },
    { environmentId: '', kind: 'cpu', since: 1000, until: 2000 },
    null
  ]);
  assert.deepEqual(dismissals, [{ environmentId: 'env-1', kind: 'memory', since: 1000, until: null }]);
});

test('ranking, warning kinds (including macOS rules), and culprit detection match upstream resourceTelemetry', () => {
  const multi = makePressure({
    memory: 'severe',
    cpu: 'severe',
    io: 'severe',
    disk: 'severe',
    heaviestAgents: [{ threadId: 't-1', agent: 'claude', memoryBytes: 1024, cpuCores: 4 }]
  });
  assert.equal(worstHostPressureLevel(multi), 'severe');
  assert.deepEqual(severeHostPressureKinds(multi), ['memory', 'disk', 'cpu', 'io']);
  assert.equal(hostPressureRanking(multi), 'memory');
  assert.equal(hostPressureCulprit(multi, 't-1')?.agent, 'claude');
  assert.equal(hostPressureCulprit(multi, 't-other'), null);

  // Linux ranks by CPU only when cpu pressure exceeds memory pressure.
  assert.equal(hostPressureRanking(makePressure({ memory: 'elevated', cpu: 'severe' })), 'cpu');
  assert.equal(hostPressureRanking(makePressure({ memory: 'severe', cpu: 'severe' })), 'memory');

  // macOS non-null macOSMemory warns on elevated memory and forces memory ranking.
  const macElevated = makePressure({
    memory: 'elevated',
    cpu: 'severe',
    macOSMemory: { since: 1000, agentBytes: 2_000_000_000 }
  });
  assert.deepEqual(hostPressureWarningKinds(macElevated), ['memory', 'cpu']);
  assert.equal(hostPressureRanking(macElevated), 'memory');

  // macOS null macOSMemory suppresses memory warning even if memory === severe.
  const macSuppressed = makePressure({
    memory: 'severe',
    disk: 'severe',
    macOSMemory: null
  });
  assert.deepEqual(hostPressureWarningKinds(macSuppressed), ['disk']);
});

test('dismissal lifecycle handles untilClear episode tracking, 1-hour expiry, tomorrow 9am, and per-kind isolation', () => {
  const overloaded = {
    environmentId: 'studio',
    pressure: makePressure({ cpu: 'severe', severeSince: { cpu: 1_000 } }),
    kinds: ['cpu']
  };

  assert.equal(canHideHostPressureUntilClear([overloaded]), true);
  assert.equal(
    canHideHostPressureUntilClear([{ environmentId: 'legacy', pressure: makePressure({ cpu: 'severe' }) }]),
    false
  );

  // untilClear stays hidden across long durations for the same episode, resets on new episode or clear.
  const hiddenUntilClear = hideHostPressure([], [overloaded], 'untilClear', 5_000);
  assert.deepEqual(shownHostPressureKinds(hiddenUntilClear, overloaded, 5_000 + 48 * HOUR_MS), []);

  const returnedEpisode = {
    environmentId: 'studio',
    pressure: makePressure({ cpu: 'severe', severeSince: { cpu: 90_000 } })
  };
  assert.deepEqual(shownHostPressureKinds(hiddenUntilClear, returnedEpisode, 100_000), ['cpu']);

  // Another problem on the same machine still shows immediately.
  const alsoDiskFull = {
    environmentId: 'studio',
    pressure: makePressure({ cpu: 'severe', disk: 'severe', severeSince: { cpu: 1_000, disk: 6_000 } })
  };
  assert.deepEqual(shownHostPressureKinds(hiddenUntilClear, alsoDiskFull, 7_000), ['disk']);

  // 1-hour timed hide expires at exact boundary.
  const hiddenHour = hideHostPressure([], [overloaded], 'hour', 5_000);
  assert.deepEqual(shownHostPressureKinds(hiddenHour, overloaded, 5_000 + HOUR_MS - 1), []);
  assert.deepEqual(shownHostPressureKinds(hiddenHour, overloaded, 5_000 + HOUR_MS), ['cpu']);

  // Tomorrow snooze wakes at 09:00 next local calendar day.
  const lateEvening = new Date(2026, 2, 27, 23, 30, 0, 0).getTime();
  const nextMorning = new Date(2026, 2, 28, 9, 0, 0, 0).getTime();
  const hiddenTomorrow = hideHostPressure([], [overloaded], 'tomorrow', lateEvening);
  assert.deepEqual(shownHostPressureKinds(hiddenTomorrow, overloaded, nextMorning - 1), []);
  assert.deepEqual(shownHostPressureKinds(hiddenTomorrow, overloaded, nextMorning), ['cpu']);

  // Without severeSince, untilClear safely falls back to a 1-hour timed hide.
  const legacyTarget = {
    environmentId: 'legacy',
    pressure: makePressure({ cpu: 'severe' }),
    kinds: ['cpu']
  };
  const legacyHidden = hideHostPressure([], [legacyTarget], 'untilClear', 10_000);
  assert.equal(legacyHidden[0].until, 10_000 + HOUR_MS);
});

test('Chinese copy, byte formatting, and buildStrainedMachineViews work cleanly', () => {
  assert.equal(formatPressureBytes(512), '512 B');
  assert.equal(formatPressureBytes(1536), '1.5 KB');
  assert.equal(formatPressureBytes(1024 * 1024 * 512), '512 MB');
  assert.equal(formatPressureBytes(2.5 * 1024 * 1024 * 1024), '2.5 GB');

  assert.equal(hostPressureTitle('memory', 'Studio'), 'Studio 内存紧张');
  assert.equal(hostPressureTitle('disk', null), '磁盘空间不足');
  assert.equal(hostPressureTitle('io', null), '磁盘 I/O 等待');
  assert.equal(hostPressureTitle('cpu', 'Linux'), 'Linux CPU 过载');

  const m1 = { environmentId: 'e1', pressure: makePressure({ memory: 'severe' }), kinds: ['memory'] };
  const m2 = { environmentId: 'e2', pressure: makePressure({ memory: 'severe' }), kinds: ['memory'] };
  const m3 = { environmentId: 'e3', pressure: makePressure({ disk: 'severe' }), kinds: ['disk'] };
  assert.equal(hostPressureSummary([m1, m2]), '2 台主机内存紧张');
  assert.equal(hostPressureSummary([m1, m3]), '2 台主机需要关注');

  assert.match(hostPressureExplanation('disk', makePressure({ diskFreeBytes: 2 * 1024 ** 3 })), /2\.0 GB/);
  assert.match(hostPressureExplanation('disk', null), /工作树/);
  assert.match(macOSMemoryMessage({ since: 1, agentBytes: 3 * 1024 ** 3 }), /3\.0 GB/);
  assert.match(macOSMemoryMessage({ since: 1, agentBytes: null }), /macOS/);
  assert.equal(hostPressureAgentUsage({ threadId: 't1', agent: 'claude', memoryBytes: 1024, cpuCores: 3 }, 'cpu'), '3 核');

  const views = buildStrainedMachineViews(
    [
      {
        localId: 'local-1',
        environmentId: 'env-1',
        label: 'Mac Studio',
        connected: true,
        canForceStop: true,
        pressure: makePressure({
          memory: 'severe',
          severeSince: { memory: 1000 },
          heaviestAgents: [
            { threadId: 'th-1', agent: 'claude', memoryBytes: 2 * 1024 ** 3, cpuCores: 1.5 },
            { threadId: null, agent: 'codex', memoryBytes: 512 * 1024 ** 2, cpuCores: null }
          ]
        }),
        threadTitles: { 'th-1': '修复协议同步' },
        threadRunIds: { 'th-1': 'run-42' }
      },
      {
        localId: 'local-2',
        environmentId: 'env-2',
        label: 'Offline Box',
        connected: false,
        canForceStop: false,
        pressure: makePressure({ cpu: 'severe', severeSince: { cpu: 1000 } })
      }
    ],
    [],
    5000
  );

  assert.equal(views.length, 1);
  assert.equal(views[0].localId, 'local-1');
  assert.equal(views[0].agents.length, 2);
  assert.equal(views[0].agents[0].title, '修复协议同步');
  assert.equal(views[0].agents[0].runId, 'run-42');
  assert.equal(views[0].agents[0].usageText, '2.0 GB');
  assert.equal(views[0].agents[1].title, 'codex（共享）');
});

test('HostPressure.ts and HostPressurePill.ets satisfy ArkTS strict & API 20 invariants', async () => {
  const [protoSrc, pillSrc, colorJson] = await Promise.all([
    readFile(new URL('../entry/src/main/ets/protocol/HostPressure.ts', import.meta.url), 'utf8'),
    readFile(new URL('../entry/src/main/ets/components/HostPressurePill.ets', import.meta.url), 'utf8'),
    readFile(new URL('../entry/src/main/resources/base/element/color.json', import.meta.url), 'utf8')
  ]);

  for (const src of [protoSrc, pillSrc]) {
    assert.equal(/\bany\b/.test(src), false);
    assert.equal(/\bunknown\b/.test(src), false);
    assert.equal(/Object\.hasOwn\b/.test(src), false);
  }

  // HostPressurePill ArkUI contract & API 20 safety.
  assert.match(pillSrc, /export struct HostPressurePill/);
  assert.match(pillSrc, /@State expanded: boolean = false;/);
  assert.match(pillSrc, /entries: StrainedMachineView\[\]/);
  assert.match(pillSrc, /onOpenThread:/);
  assert.match(pillSrc, /onForceStop:/);
  assert.match(pillSrc, /onDismiss:/);
  assert.match(pillSrc, /直到恢复/);
  assert.match(pillSrc, /1 小时/);
  assert.match(pillSrc, /明天/);
  assert.match(pillSrc, /强制停止/);
  assert.equal(/\bCircle\s*\(/.test(pillSrc), false, 'must not use Circle/Circle.fill/stroke');

  // Every $r('app.color.xxx') referenced in HostPressurePill.ets exists in color.json.
  const definedColors = new Set(JSON.parse(colorJson).color.map((entry) => entry.name));
  for (const match of pillSrc.matchAll(/\$r\('app\.color\.([a-z0-9_]+)'\)/g)) {
    assert.equal(definedColors.has(match[1]), true, `color token ${match[1]} must exist`);
  }
});
