import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  awarenessUrl,
  compile,
  data,
  localNotificationsUrl,
  projectsUrl,
  pushKitUrl
} from './load-core.mjs';

const api = await import(localNotificationsUrl);
const awarenessApi = await import(awarenessUrl);
const pushKitApi = await import(pushKitUrl);
const projectsApi = await import(projectsUrl);

const target = { localId: 'local-a', environmentId: 'env-a', threadId: 'thread-a' };

test('notification target validates strict IDs, allows optional localId & encoded delegated IDs, and rejects traversal/URLs', () => {
  assert.deepEqual(api.notificationTarget(target), target);
  const longEventId =
    'runtime-request:provider:antigravity:provider-turn:provider-turn%3Aprovider%3Aantigravity%3Anative-turn%3A' +
    'provider-instance%253Aantigravity%253A8de80fc4-3c0c-409d-b16d-28ab7acd255e%253Aturn%253A7:' +
    'native-request:8de80fc4-3c0c-409d-b16d-28ab7acd255e%3Aturn%3A7%3Aelicitation%3A0:00a60cef-6534-45fd-9665-c23517fcc09b';
  assert.deepEqual(api.notificationTarget({ environmentId: 'env-a', threadId: 'thread:delegated-task:command%3Amcp%3A123', kind: 'approval', eventId: longEventId }), {
    environmentId: 'env-a',
    threadId: 'thread:delegated-task:command%3Amcp%3A123',
    kind: 'approval',
    eventId: longEventId
  });
  for (const value of [
    {},
    { ...target, threadId: '../x' },
    { ...target, threadId: 'foo..bar' },
    { ...target, threadId: 'file:///secret' },
    { ...target, localId: '' },
    { ...target, environmentId: 123 },
    { ...target, threadId: 'x'.repeat(2049) },
    { ...target, eventId: 'e'.repeat(2049) },
    { ...target, kind: 'unknown-kind' }
  ]) {
    assert.throws(() => api.notificationTarget(value));
  }
  assert.equal(api.sameNotificationTarget(target, { ...target, localId: 'local-b' }), false);
  assert.equal(api.sameNotificationTarget(target, { environmentId: 'env-a', threadId: 'thread-a' }), true);
});

test('parseNotificationWantParameters accepts t3v=1 regardless of want.action, legacy action, and thread deep links', () => {
  // Remote Push Kit click with actionType=0 (different action) and t3v=1
  const pushTap = api.parseNotificationWantParameters('ohos.want.action.home', {
    t3v: '1',
    environmentId: 'env-prod',
    threadId: 'thread-99',
    kind: 'input'
  }, undefined);
  assert.deepEqual(pushTap, { environmentId: 'env-prod', threadId: 'thread-99', kind: 'input' });

  // Nested JSON string in parameters.data
  const nestedTap = api.parseNotificationWantParameters('', {
    data: JSON.stringify({ t3v: '1', environmentId: 'env-2', threadId: 't-2', kind: 'approval' })
  }, undefined);
  assert.deepEqual(nestedTap, { environmentId: 'env-2', threadId: 't-2', kind: 'approval' });

  // Legacy local notification action without t3v
  const legacyTap = api.parseNotificationWantParameters(api.NOTIFICATION_ACTION, target, undefined);
  assert.deepEqual(legacyTap, target);

  // Thread deep links (query & path forms)
  assert.deepEqual(
    api.parseNotificationWantParameters('ohos.want.action.viewData', {}, 'lessagent://thread?environmentId=env-1&threadId=t-1&kind=failed'),
    { environmentId: 'env-1', threadId: 't-1', kind: 'failed' }
  );
  assert.deepEqual(
    api.parseNotificationWantParameters('ohos.want.action.viewData', {}, 't3code://thread/env-2/thread%3Adelegated%3A1'),
    { environmentId: 'env-2', threadId: 'thread:delegated:1' }
  );

  // Unrelated Wants return null
  assert.equal(api.parseNotificationWantParameters('ohos.want.action.viewData', {}, 'lessagent://pair?pairingUrl=https://example.com'), null);
  assert.equal(api.parseNotificationWantParameters('action.system.home', {}, ''), null);

  // Malformed t3v=1 or thread deep link throws
  assert.throws(() => api.parseNotificationWantParameters('', { t3v: '1', environmentId: 'env-1', threadId: '../bad' }, undefined));
  assert.throws(() => api.parseNotificationWantParameters('ohos.want.action.viewData', {}, 'lessagent://thread?environmentId=env-1'));
});

test('resolveNotificationEnvironment applies priority order: selected > ready+liveSynced > enabled direct > cloud', () => {
  const base = [
    { localId: 'cloud-1', environmentId: 'env-1', kind: 'cloud', enabled: true, deleting: false, visible: true, selected: false, ready: true, liveSynced: false },
    { localId: 'direct-1', environmentId: 'env-1', kind: 'bearer', enabled: true, deleting: false, visible: true, selected: false, ready: false, liveSynced: false },
    { localId: 'cloud-synced', environmentId: 'env-1', kind: 'cloud', enabled: true, deleting: false, visible: true, selected: false, ready: true, liveSynced: true }
  ];
  // ready+liveSynced beats non-ready direct
  assert.deepEqual(api.resolveNotificationEnvironment({ environmentId: 'env-1', threadId: 't1' }, base), { status: 'resolved', localId: 'cloud-synced' });

  // selected beats everything
  const withSelected = base.map((c) => c.localId === 'direct-1' ? { ...c, selected: true } : c);
  assert.deepEqual(api.resolveNotificationEnvironment({ environmentId: 'env-1', threadId: 't1' }, withSelected), { status: 'resolved', localId: 'direct-1' });

  // When none ready+liveSynced and none selected, direct beats cloud
  const noneSynced = base.filter((c) => c.localId !== 'cloud-synced');
  assert.deepEqual(api.resolveNotificationEnvironment({ environmentId: 'env-1', threadId: 't1' }, noneSynced), { status: 'resolved', localId: 'direct-1' });

  // Disabled returns disabled (never hangs waiting)
  const onlyDisabled = [{ ...base[1], enabled: false }];
  assert.deepEqual(api.resolveNotificationEnvironment({ environmentId: 'env-1', threadId: 't1' }, onlyDisabled), { status: 'disabled', localId: 'direct-1' });

  // Deleting / hidden entries are ignored -> missing
  assert.deepEqual(
    api.resolveNotificationEnvironment({ environmentId: 'env-1', threadId: 't1' }, [{ ...base[1], deleting: true }, { ...base[0], visible: false }]),
    { status: 'missing', localId: '' }
  );
});

test('ShellNotificationTracker baselines by (localId, generation, liveSyncEpoch), never object identity, and skips unchanged seq in O(1)', () => {
  const tracker = new api.ShellNotificationTracker();
  const mkThread = (overrides = {}) => projectsApi.threadView({
    id: 't-1',
    title: 'Fix bug',
    projectId: 'p-1',
    status: 'running',
    activityRunStatus: 'running',
    latestRunId: 'run-1',
    updatedAt: '2026-12-03T01:00:00.000Z',
    ...overrides
  });

  // Initial snapshot establishes baseline -> no alert
  const r0 = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 1,
    changedThreadIds: null,
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [mkThread({ status: 'completed', activityRunStatus: '', latestRunId: 'run-0', latestRunCompletedAt: '2026-12-03T00:50:00.000Z' }), mkThread({ id: 't-2', status: 'running', activityRunStatus: 'running', latestRunId: 'run-2' })]
  }, 1000);
  assert.equal(r0.baselined, true);
  assert.equal(r0.alerts.length, 0);

  // Unchanged changeSeq with empty changedThreadIds is instant no-op
  const rNoop = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 1,
    changedThreadIds: [],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: []
  }, 2000);
  assert.equal(rNoop.baselined, false);
  assert.equal(rNoop.alerts.length, 0);

  // Brand-new ThreadView object instance with same (localId, generation=1, liveSyncEpoch=1) holds completion for 5s,
  // then fires on flushConfirmedCompletions (P0-6 + P1 #8)!
  const rDone = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 2,
    changedThreadIds: ['t-2'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ status: 'completed', activityRunStatus: '', latestRunId: 'run-0' }),
      mkThread({ id: 't-2', status: 'completed', activityRunStatus: '', latestRunId: 'run-2', latestRunCompletedAt: '2026-12-03T01:01:00.000Z' })
    ]
  }, 3000);
  assert.equal(rDone.baselined, false);
  assert.equal(rDone.alerts.length, 0);
  assert.equal(rDone.nextConfirmAtMs, 3000 + api.LOCAL_COMPLETION_CONFIRM_DELAY_MS);

  // Before 5s elapses, flush yields nothing
  const rEarly = tracker.flushConfirmedCompletions(3000 + api.LOCAL_COMPLETION_CONFIRM_DELAY_MS - 1);
  assert.equal(rEarly.alerts.length, 0);

  // At 5s, flush confirms and emits completion alert with eventId!
  const rConfirmed = tracker.flushConfirmedCompletions(3000 + api.LOCAL_COMPLETION_CONFIRM_DELAY_MS);
  assert.equal(rConfirmed.alerts.length, 1);
  assert.equal(rConfirmed.alerts[0].target.threadId, 't-2');
  assert.equal(rConfirmed.alerts[0].target.kind, 'completed');
  assert.equal(rConfirmed.alerts[0].target.eventId, 'run-2');
  assert.equal(rConfirmed.alerts[0].state.notifyId, awarenessApi.computeNotifyId('env-1', 't-2'));

  // Re-emitting same completion does not duplicate
  const rDup = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 3,
    changedThreadIds: ['t-2'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ id: 't-2', status: 'completed', activityRunStatus: '', latestRunId: 'run-2', latestRunCompletedAt: '2026-12-03T01:01:00.000Z' })
    ]
  }, 9000);
  assert.equal(rDup.alerts.length, 0);
  assert.equal(rDup.nextConfirmAtMs, 0);

  // P1 #8: Completion that resumes running before 5s cancels confirmation; completion settled during hold STILL emits!
  tracker.observeEnvironment({
    localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 4, changedThreadIds: ['t-cancel', 't-settle'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ id: 't-cancel', status: 'running', activityRunStatus: 'running', latestRunId: 'run-c1' }),
      mkThread({ id: 't-settle', status: 'running', activityRunStatus: 'running', latestRunId: 'run-s1' })
    ]
  }, 10000);
  tracker.observeEnvironment({
    localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 5, changedThreadIds: ['t-cancel', 't-settle'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ id: 't-cancel', status: 'completed', activityRunStatus: '', latestRunId: 'run-c1', latestRunCompletedAt: '2026-12-03T01:02:00.000Z' }),
      mkThread({ id: 't-settle', status: 'completed', activityRunStatus: '', latestRunId: 'run-s1', latestRunCompletedAt: '2026-12-03T01:02:00.000Z' })
    ]
  }, 11000);
  tracker.observeEnvironment({
    localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 6, changedThreadIds: ['t-cancel', 't-settle'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ id: 't-cancel', status: 'running', activityRunStatus: 'running', latestRunId: 'run-c2' }),
      mkThread({ id: 't-settle', status: 'completed', activityRunStatus: '', latestRunId: 'run-s1', settledOverride: 'settled', latestRunCompletedAt: '2026-12-03T01:02:00.000Z' })
    ]
  }, 12000);
  const rHoldFlush = tracker.flushConfirmedCompletions(11000 + api.LOCAL_COMPLETION_CONFIRM_DELAY_MS);
  assert.equal(rHoldFlush.alerts.length, 1);
  assert.equal(rHoldFlush.alerts[0].target.threadId, 't-settle');
  assert.equal(rHoldFlush.alerts[0].target.kind, 'completed');

  // P1 #13: Full scan (changedThreadIds === null, e.g. >256 changes) rebuilds threadParentCache so later subagent removal re-evaluates parent!
  tracker.observeEnvironment({
    localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 300, changedThreadIds: null,
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ id: 't-parent', status: 'completed', activityRunStatus: '', latestRunId: 'run-p1', latestRunCompletedAt: '2026-12-03T01:03:00.000Z' }),
      mkThread({
        id: 't-sub', status: 'waiting', activityRunStatus: 'waiting', latestRunId: 'run-sub',
        lineage: { relationshipToParent: 'subagent', parentThreadId: 't-parent', sideChat: false, workflowStep: false },
        pendingRuntimeRequest: { id: 'req-sub-1', kind: 'command', createdAt: '2026-12-03T01:03:01.000Z' }
      })
    ]
  }, 20000);
  // Now remove t-sub via incremental changedThreadIds=['t-sub']: cached parent t-parent transitions waiting_for_approval -> completed (held)!
  const rSubRemoved = tracker.observeEnvironment({
    localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 301, changedThreadIds: ['t-sub'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [
      mkThread({ id: 't-parent', status: 'completed', activityRunStatus: '', latestRunId: 'run-p1', latestRunCompletedAt: '2026-12-03T01:03:00.000Z' })
    ]
  }, 21000);
  assert.ok(rSubRemoved.nextConfirmAtMs > 0);
  const rParentConfirmed = tracker.flushConfirmedCompletions(21000 + api.LOCAL_COMPLETION_CONFIRM_DELAY_MS);
  assert.equal(rParentConfirmed.alerts.length, 1);
  assert.equal(rParentConfirmed.alerts[0].target.threadId, 't-parent');
  assert.equal(rParentConfirmed.alerts[0].target.kind, 'completed');

  // User-stopped run (latestRunStopRequested=true) NEVER triggers completion alert! (P0-6)
  tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 302,
    changedThreadIds: ['t-3'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [mkThread({ id: 't-3', status: 'running', activityRunStatus: 'running', latestRunId: 'run-3' })]
  }, 30000);
  const rStopped = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 303,
    changedThreadIds: ['t-3'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [mkThread({ id: 't-3', status: 'completed', activityRunStatus: '', latestRunId: 'run-3', latestRunStopRequested: true })]
  }, 31000);
  assert.equal(rStopped.alerts.length, 0);
  assert.equal(rStopped.nextConfirmAtMs, 0);

  // New approval with distinct pendingRequestId fires separately for the same thread
  const rApp1 = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 304,
    changedThreadIds: ['t-3'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [mkThread({ id: 't-3', status: 'waiting', activityRunStatus: 'waiting', latestRunId: 'run-4', pendingRuntimeRequest: { id: 'req-1', kind: 'command', createdAt: '2026-12-03T01:02:00.000Z' } })]
  }, 32000);
  assert.equal(rApp1.alerts.length, 1);
  assert.equal(rApp1.alerts[0].target.kind, 'approval');
  assert.equal(rApp1.alerts[0].target.eventId, 'req-1');

  const rApp2 = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 1,
    changeSeq: 305,
    changedThreadIds: ['t-3'],
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [mkThread({ id: 't-3', status: 'waiting', activityRunStatus: 'waiting', latestRunId: 'run-4', pendingRuntimeRequest: { id: 'req-2', kind: 'command', createdAt: '2026-12-03T01:03:00.000Z' } })]
  }, 33000);
  assert.equal(rApp2.alerts.length, 1);
  assert.equal(rApp2.alerts[0].state.requestId, 'req-2');
  assert.equal(rApp2.alerts[0].target.eventId, 'req-2');

  // Reconnect increments liveSyncEpoch -> rebuilds baseline silently without re-firing
  const rRebase = tracker.observeEnvironment({
    localId: 'loc-1',
    environmentId: 'env-1',
    environmentLabel: 'Mac',
    generation: 1,
    liveSynced: true,
    liveSyncEpoch: 2,
    changeSeq: 306,
    changedThreadIds: null,
    projects: [{ id: 'p-1', label: 'Repo' }],
    threads: [mkThread({ id: 't-4', status: 'failed', activityRunStatus: '', latestRunId: 'run-old-fail' })]
  }, 34000);
  assert.equal(rRebase.baselined, true);
  assert.equal(rRebase.alerts.length, 0);
});

test('LocalNotifications service uses computeNotifyId, eventId dedupe, selective cancel, PushConsent gate, listener retry & rotation ack', async () => {
  const values = new Map();
  const publications = [];
  const cancelledIds = [];
  let cancelAllCalls = 0;
  let enabledBySystem = true;
  let requested = 0;
  let persisted = false;
  let pushConsentAccepted = false;
  let getTokenCalls = 0;
  let failTokenUpdateRemaining = 2;
  let currentReturnedToken = 'HMS_TOKEN_INITIAL_1234567890_ABCDEF';
  let tokenUpdateCb = null;
  let receiveMessageCb = null;
  const pushPrefs = new Map();

  globalThis.AppStorage = { get: (k) => values.get(k), setOrCreate: (k, v) => values.set(k, v) };
  globalThis.__notify = {
    manager: {
      requestEnableNotification: async () => { requested++; },
      isNotificationEnabled: async () => enabledBySystem,
      publish: async (v) => publications.push(v),
      cancelAll: async () => { cancelAllCalls++; },
      cancel: async (id) => { cancelledIds.push(id); },
      SlotType: { SERVICE_INFORMATION: 2 },
      ContentType: { NOTIFICATION_CONTENT_BASIC_TEXT: 0 }
    },
    agent: {
      OperationType: { START_ABILITY: 1 },
      WantAgentFlags: { UPDATE_PRESENT_FLAG: 1 },
      getWantAgent: async (v) => v
    },
    bundle: { getBundleInfoForSelfSync: () => ({ name: 'com.dasungta.lessagent' }) },
    prefs: {
      getPreferences: async (_ctx, name) => name === 'push-registration'
        ? {
            get: async (k, def) => pushPrefs.has(k) ? pushPrefs.get(k) : def,
            put: async (k, v) => pushPrefs.set(k, v),
            flush: async () => {}
          }
        : {
            get: async () => persisted,
            put: async (_k, v) => { persisted = v; },
            flush: async () => {}
          }
    },
    pushService: {
      getToken: async () => { getTokenCalls++; return currentReturnedToken; },
      deleteToken: async () => {},
      on: (type, _ability, cb) => {
        if (type === 'tokenUpdate') {
          if (failTokenUpdateRemaining > 0) {
            failTokenUpdateRemaining -= 1;
            const err = new Error('transient');
            err.code = 1000900010;
            throw err;
          }
          tokenUpdateCb = cb;
        }
      },
      off: (type) => { if (type === 'tokenUpdate') tokenUpdateCb = null; },
      receiveMessage: (type, _ability, cb) => { if (type === 'DEFAULT') receiveMessageCb = cb; }
    },
    hilog: { info() {}, warn() {} },
    isPushConsentAccepted: () => pushConsentAccepted
  };

  let localSource = await readFile(new URL('../entry/src/main/ets/services/LocalNotifications.ets', import.meta.url), 'utf8');
  localSource = localSource
    .replace("import { common, Want, wantAgent, bundleManager } from '@kit.AbilityKit';", 'const wantAgent=globalThis.__notify.agent; const bundleManager=globalThis.__notify.bundle;')
    .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
    .replace("import { notificationManager } from '@kit.NotificationKit';", 'const notificationManager=globalThis.__notify.manager;')
    .replace("import { preferences } from '@kit.ArkData';", 'const preferences=globalThis.__notify.prefs;')
    .replace("'../protocol/LocalNotifications'", JSON.stringify(localNotificationsUrl));
  const localServiceUrl = data(compile(localSource));
  const localService = await import(localServiceUrl);

  let pushSource = await readFile(new URL('../entry/src/main/ets/services/PushRegistration.ets', import.meta.url), 'utf8');
  pushSource = pushSource
    .replace("import { pushService, pushCommon } from '@kit.PushKit';", 'const pushService=globalThis.__notify.pushService;')
    .replace("import { common, UIAbility } from '@kit.AbilityKit';", '')
    .replace("import { preferences } from '@kit.ArkData';", 'const preferences=globalThis.__notify.prefs;')
    .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
    .replace("import { hilog } from '@kit.PerformanceAnalysisKit';", 'const hilog=globalThis.__notify.hilog;')
    .replace("import { isPushConsentAccepted } from './PrivacyConsent';", 'const isPushConsentAccepted=globalThis.__notify.isPushConsentAccepted;')
    .replace("'./LocalNotifications'", JSON.stringify(localServiceUrl))
    .replace("'../protocol/LocalNotifications'", JSON.stringify(localNotificationsUrl))
    .replace("'../protocol/PushKit'", JSON.stringify(pushKitUrl))
    .replace('const FOREGROUND_FALLBACK_DELAY_MS = 3000;', 'const FOREGROUND_FALLBACK_DELAY_MS = 30;');
  const pushServiceMod = await import(data(compile(pushSource)));

  await localService.prepareLocalNotifications({});
  assert.equal(requested, 0);
  assert.equal(localService.localNotificationsEnabled(), false);

  // P1 #10: System notification permission can be requested independently for Push Kit without turning on local toggle
  assert.equal(await localService.requestSystemNotificationPermission(), true);
  assert.equal(requested, 1);
  assert.equal(localService.localNotificationsEnabled(), false);

  // P0 #4: PushRegistration MUST NOT call getToken or register listeners when Push Kit consent is not yet accepted
  const fakeAbility = { context: {} };
  await pushServiceMod.preparePushRegistration(fakeAbility);
  assert.equal(getTokenCalls, 0);
  assert.equal(tokenUpdateCb, null);
  assert.equal(receiveMessageCb, null);
  assert.equal(values.get('t3PushState'), 'pending_consent');

  // After Push Kit consent accepted: receiveMessage registers immediately; returns token promise for UI feedback; tokenUpdate failed transiently on 1st attempt
  pushConsentAccepted = true;
  const acceptedToken = await pushServiceMod.onPrivacyConsentAcceptedForPush();
  assert.equal(acceptedToken, currentReturnedToken);
  assert.equal(getTokenCalls, 1);
  assert.equal(values.get('t3PushState'), 'ready');
  assert.equal(pushServiceMod.getCurrentPushToken(), currentReturnedToken);
  assert.equal(tokenUpdateCb, null);
  assert.ok(typeof receiveMessageCb === 'function');

  // P1 #16: Next refreshPushToken retries ONLY failed tokenUpdate listener!
  await pushServiceMod.refreshPushToken(false);
  assert.ok(typeof tokenUpdateCb === 'function');

  // P1 #16: Token rotation & race-safe acknowledgePushTokenChanged(copiedToken)
  tokenUpdateCb('HMS_TOKEN_ROTATED_9999999999_XYZ');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(values.get('t3PushTokenChanged'), true);
  // Stale copied token MUST NOT clear tokenChangedFlag
  await pushServiceMod.acknowledgePushTokenChanged('HMS_TOKEN_INITIAL_1234567890_ABCDEF');
  assert.equal(values.get('t3PushTokenChanged'), true);
  // Current copied token DOES clear tokenChangedFlag
  await pushServiceMod.acknowledgePushTokenChanged('HMS_TOKEN_ROTATED_9999999999_XYZ');
  assert.equal(values.get('t3PushTokenChanged'), false);

  // P1 #9: Local toggle is OFF, local kernel observes approval -> does NOT swallow foreground Push Kit fallback!
  localService.configureNotificationTargets((t) => t.localId === 'loc-a' && t.environmentId === 'env-a');
  const mkView = (overrides) => projectsApi.threadView({
    id: 'thread-a',
    title: 'Task A',
    projectId: 'p1',
    status: 'running',
    activityRunStatus: 'running',
    latestRunId: 'run-1',
    updatedAt: '2026-12-03T01:00:00.000Z',
    ...overrides
  });
  await localService.observeShellNotifications({
    localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Dev', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 1, changedThreadIds: null,
    projects: [{ id: 'p1', label: 'App' }], threads: [mkView({})]
  });
  await localService.observeShellNotifications({
    localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Dev', generation: 1,
    liveSynced: true, liveSyncEpoch: 1, changeSeq: 2, changedThreadIds: ['thread-a'],
    projects: [{ id: 'p1', label: 'App' }],
    threads: [mkView({ status: 'waiting', activityRunStatus: 'waiting', pendingRuntimeRequest: { id: 'req-off-1', kind: 'command', createdAt: '2026-12-03T01:01:00.000Z' } })]
  });
  assert.equal(publications.length, 0);
  // Remote foreground fallback for req-off-1 MUST still deliver!
  receiveMessageCb({
    type: 'ALERT',
    data: JSON.stringify({
      notification: {
        title: '简码 · 等待审批',
        body: '[Dev] 离线兜底',
        clickAction: { actionType: 1, data: { t3v: '1', environmentId: 'env-a', threadId: 'thread-a', kind: 'approval', eventId: 'req-off-1' } }
      }
    })
  });
  await new Promise((r) => setTimeout(r, 55));
  assert.equal(publications.length, 1);

  // Now enable local online notifications
  await localService.setLocalNotificationsEnabled(true);
  assert.equal(requested, 2);
  await localService.observeShellNotifications({
    localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Dev', generation: 1,
    liveSynced: true, liveSyncEpoch: 2, changeSeq: 10, changedThreadIds: null,
    projects: [{ id: 'p1', label: 'App' }], threads: [mkView({})]
  });
  await localService.observeShellNotifications({
    localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Dev', generation: 1,
    liveSynced: true, liveSyncEpoch: 2, changeSeq: 11, changedThreadIds: ['thread-a'],
    projects: [{ id: 'p1', label: 'App' }],
    threads: [mkView({ status: 'waiting', activityRunStatus: 'waiting', pendingRuntimeRequest: { id: 'req-1', kind: 'command', createdAt: '2026-12-03T01:02:00.000Z' } })]
  });
  assert.equal(publications.length, 2);
  const expectedId = awarenessApi.computeNotifyId('env-a', 'thread-a');
  assert.equal(publications[1].id, expectedId);
  assert.equal(publications[1].wantAgent.requestCode, expectedId);
  assert.equal(publications[1].wantAgent.wants[0].parameters.t3v, '1');
  assert.equal(publications[1].wantAgent.wants[0].parameters.kind, 'approval');
  assert.equal(publications[1].wantAgent.wants[0].parameters.eventId, 'req-1');

  // P1 #9: Same eventId (req-1) via foreground Push Kit skips fallback; distinct eventId (req-2) on SAME thread DOES publish!
  receiveMessageCb({
    type: 'ALERT',
    data: JSON.stringify({
      notification: {
        title: '简码 · 等待审批',
        body: '重复事件',
        clickAction: { actionType: 1, data: { t3v: '1', environmentId: 'env-a', threadId: 'thread-a', kind: 'approval', eventId: 'req-1' } }
      }
    })
  });
  receiveMessageCb({
    type: 'ALERT',
    data: JSON.stringify({
      notification: {
        title: '简码 · 等待审批',
        body: '第二次独立审批',
        clickAction: { actionType: 1, data: { t3v: '1', environmentId: 'env-a', threadId: 'thread-a', kind: 'approval', eventId: 'req-2' } }
      }
    })
  });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(publications.length, 3);
  assert.equal(publications[2].content.normal.text, '第二次独立审批');

  // Tap acceptance + 60s TTL expiration + revision-guarded clearNotificationTarget
  assert.equal(localService.acceptNotificationWant({ parameters: { t3v: '1', environmentId: 'env-remote', threadId: 't-remote', kind: 'input' } }), true);
  const entry1 = localService.peekNotificationEntry(Date.now());
  assert.deepEqual(entry1.target, { environmentId: 'env-remote', threadId: 't-remote', kind: 'input' });
  localService.clearNotificationTarget(entry1.revision - 1); // mismatched revision MUST NOT clear
  assert.ok(localService.peekNotificationEntry(Date.now()));
  assert.equal(localService.peekNotificationTarget(Date.now() + 61000), undefined);
  assert.match(values.get('t3NotificationTapStatus'), /超时/);

  // Malformed want does not leak secret into error
  assert.equal(localService.acceptNotificationWant({ action: api.NOTIFICATION_ACTION, parameters: { ...target, threadId: 'file:///secret' } }), true);
  assert.equal(localService.peekNotificationTarget(), undefined);
  assert.ok(!values.get('t3NotificationTargetError').includes('secret'));

  // P1 #10: Disabling local online notifications cancels ONLY ownedLocalNotifyIds and NEVER calls cancelAll()!
  await localService.setLocalNotificationsEnabled(false);
  assert.equal(cancelAllCalls, 0);
  assert.deepEqual(cancelledIds, [expectedId]);
  assert.equal(localService.localNotificationsEnabled(), false);

  // Error diagnostics cover Huawei Push Kit error codes
  assert.match(pushKitApi.diagnosePushKitError(1000900010), /1000900010/);
  assert.match(pushKitApi.diagnosePushKitError(1000900012), /1000900012/);
  assert.match(pushKitApi.diagnosePushKitError(1000900011), /1000900011/);
  assert.match(pushKitApi.diagnosePushKitError(1000900014), /1000900014/);

  pushServiceMod.disposePushRegistration();
  enabledBySystem = false;
  await assert.rejects(localService.setLocalNotificationsEnabled(true));

  delete globalThis.__notify;
  delete globalThis.AppStorage;
});
