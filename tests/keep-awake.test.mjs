import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)(
  (process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents') +
  '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript'
);
const original = await readFile(new URL('../entry/src/main/ets/entryability/EntryAbility.ets', import.meta.url), 'utf8');
const storage = new Map();
globalThis.AppStorage = { get: (k) => storage.get(k), setOrCreate: (k, v) => storage.set(k, v) };
const changes = [];
let enabled = false;
const main = {
  async setWindowKeepScreenOn(v) { enabled = v; changes.push(v); },
  getWindowProperties() { return { isKeepScreenOn: enabled }; },
  getUIContext() { return { setKeyboardAvoidMode() {} }; }
};
const pairingUris = [];
const cloudUris = [];
const prioritizedTargets = [];
let pendingNotifTarget = undefined;
let pushPrepared = 0;
let pushDisposed = 0;
const lifecycleOrder = [];
let keepAwakeHandlers = null;

globalThis.__abilityKit = {
  UIAbility: class { context = { filesDir: '/synthetic' }; },
  hilog: { info() {}, warn() {} },
  acceptShortcutWant() { return false; },
  acceptPairingLink(u) { if (u) pairingUris.push(u); },
  acceptCloudCallback(u) {
    if (u && /^(?:lessagent|t3code):\/\/app(?:\/|\?|$)/i.test(u)) {
      cloudUris.push(u);
      return true;
    }
    return false;
  },
  acceptIncomingShare: async () => {},
  acceptNotificationWant(want) {
    if (want && (want.parameters?.t3v === '1' || /^(?:lessagent|t3code):\/\/thread/i.test(want.uri || ''))) {
      pendingNotifTarget = { environmentId: 'env-1', threadId: 'thread-1' };
      return true;
    }
    return false;
  },
  peekNotificationTarget() { return pendingNotifTarget; },
  prepareLocalNotifications: async () => {},
  preparePushRegistration: async () => { pushPrepared += 1; },
  disposePushRegistration() { pushDisposed += 1; },
  client: { disconnect() {}, onUpdate() {} },
  prepareEnvironments() {},
  startNetworkMonitor() {},
  stopNetworkMonitor() {},
  preparePrivacyConsent() { return true; },
  isPrivacyConsentAccepted() { return true; },
  prepareDrafts() {},
  prepareVoicePrefs() { return { subscribe() { return () => {}; } }; },
  prepareCloud: async () => {},
  currentAppearance: 'system',
  prepareAppearance: async () => {},
  prepareWorkspacePreferences: async () => {},
  workspacePrefs: { displayOrientation: 'auto' },
  attachMainWindow() {},
  detachMainWindow() {},
  initializeWindowLayoutStorage() {},
  syncWindowAppearance() {},
  syncWindowLayoutMetrics() {},
  parseDisplayOrientation(v) { return v || 'auto'; },
  sweepPdfPreviewCache() {},
  setMathResourceManager() {},
  projectFaviconStore: { configure() {}, setClientLookup() {}, onEnvironmentReady() {}, clearEnvironment() {} },
  lucideIconStore: { configure() {} },
  voiceSession: {
    setKeepAwakeHandlers(acquire, release) { keepAwakeHandlers = { acquire, release }; },
    setGrantProvider() {},
    onVoicePrefsChanged() {},
    appMovedToForeground() { lifecycleOrder.push('voice.foreground'); },
    appMovedToBackground() { lifecycleOrder.push('voice.background'); },
    dispose() { lifecycleOrder.push('voice.dispose'); }
  },
  cloud: undefined,
  environments: {
    async resume() {},
    suspend() { lifecycleOrder.push('environments.suspend'); },
    shutdown() { lifecycleOrder.push('environments.shutdown'); },
    handleNetworkStatus() {},
    handleNetworkPathChange() {},
    prioritizeNotificationTarget(target) { if (target) prioritizedTargets.push(target); }
  },
  KeyboardAvoidMode: { RESIZE: 1 }
};

const source = original.replace(/^import .*;\n/gm, '');
const compiled = ts.transpileModule(
  'const {UIAbility,hilog,acceptShortcutWant,acceptPairingLink,acceptCloudCallback,acceptIncomingShare,acceptNotificationWant,peekNotificationTarget,prepareLocalNotifications,preparePushRegistration,disposePushRegistration,client,prepareEnvironments,startNetworkMonitor,stopNetworkMonitor,preparePrivacyConsent,isPrivacyConsentAccepted,prepareDrafts,prepareVoicePrefs,prepareCloud,currentAppearance,prepareAppearance,prepareWorkspacePreferences,workspacePrefs,attachMainWindow,detachMainWindow,initializeWindowLayoutStorage,syncWindowAppearance,syncWindowLayoutMetrics,parseDisplayOrientation,sweepPdfPreviewCache,setMathResourceManager,projectFaviconStore,lucideIconStore,voiceSession,cloud,environments,KeyboardAvoidMode}=globalThis.__abilityKit;\n' + source,
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText;
const {
  default: Ability,
  acquireKeepAwake,
  releaseKeepAwake
} = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const settle = () => new Promise(setImmediate);

test('test keep-awake is opt-in, releases in background, restores in foreground, and does not persist', async () => {
  const ability = new Ability();
  ability.onCreate({});
  ability.onWindowStageCreate({ async loadContent() {}, getMainWindowSync() { return main; } });
  await settle();
  assert.equal(enabled, false);
  ability.onNewWant({ parameters: { r1KeepAwake: true } });
  await settle();
  assert.equal(enabled, true);
  ability.onBackground();
  await settle();
  assert.equal(enabled, false);
  ability.onForeground();
  await settle();
  assert.equal(enabled, true);
  ability.onNewWant({ parameters: { r1KeepAwake: false } });
  await settle();
  assert.equal(enabled, false);
  const next = new Ability();
  next.onCreate({});
  next.onWindowStageCreate({ async loadContent() {}, getMainWindowSync() { return main; } });
  await settle();
  assert.equal(enabled, false);
  assert.deepEqual(changes, [false, true, false, true, false, false]);
});

test('tokenized acquireKeepAwake/releaseKeepAwake coexist with r1KeepAwake and bridge voice lifecycle before environments.suspend', async () => {
  lifecycleOrder.length = 0;
  storage.set('t3Foreground', true);
  const ability = new Ability();
  ability.onCreate({});
  ability.onWindowStageCreate({ async loadContent() {}, getMainWindowSync() { return main; } });
  await settle();
  assert.ok(keepAwakeHandlers && typeof keepAwakeHandlers.acquire === 'function');
  assert.equal(enabled, false);

  acquireKeepAwake('voice-recording');
  await settle();
  assert.equal(enabled, true);

  // Overlapping r1KeepAwake keeps screen on even after voice tag is released
  ability.onNewWant({ parameters: { r1KeepAwake: true } });
  await settle();
  releaseKeepAwake('voice-recording');
  await settle();
  assert.equal(enabled, true);

  // Releasing r1KeepAwake turns screen off when no token tags remain
  ability.onNewWant({ parameters: { r1KeepAwake: false } });
  await settle();
  assert.equal(enabled, false);

  // Two distinct tags stay awake until both release
  acquireKeepAwake('voice-recording');
  acquireKeepAwake('other-task');
  await settle();
  assert.equal(enabled, true);
  releaseKeepAwake('voice-recording');
  await settle();
  assert.equal(enabled, true);
  releaseKeepAwake('other-task');
  await settle();
  assert.equal(enabled, false);

  // onBackground calls voiceSession.appMovedToBackground strictly before environments.suspend
  lifecycleOrder.length = 0;
  ability.onBackground();
  await settle();
  const voiceBgIdx = lifecycleOrder.indexOf('voice.background');
  const envSuspendIdx = lifecycleOrder.indexOf('environments.suspend');
  assert.ok(voiceBgIdx >= 0 && envSuspendIdx > voiceBgIdx, `unexpected order: ${JSON.stringify(lifecycleOrder)}`);

  ability.onDestroy();
  assert.ok(lifecycleOrder.includes('voice.dispose'));
});

test('EntryAbility routes lessagent://app and t3code://app callbacks only to cloud inbox without polluting pairing inbox', () => {
  pairingUris.length = 0;
  cloudUris.length = 0;
  const ability = new Ability();
  ability.onCreate({ uri: 't3code://app/?rotating_token_nonce=abc' });
  ability.onNewWant({ uri: 'lessagent://app/?rotating_token_nonce=def' });
  ability.onNewWant({ uri: 't3code://pair?pairingUrl=https%3A%2F%2Fexample.test%2F%23code' });
  ability.onNewWant({ uri: 'lessagent://pair?pairingUrl=https%3A%2F%2Fexample.test%2F%23code2' });
  assert.deepEqual(cloudUris, ['t3code://app/?rotating_token_nonce=abc', 'lessagent://app/?rotating_token_nonce=def']);
  assert.deepEqual(pairingUris, ['t3code://pair?pairingUrl=https%3A%2F%2Fexample.test%2F%23code', 'lessagent://pair?pairingUrl=https%3A%2F%2Fexample.test%2F%23code2']);
});

test('EntryAbility handles notification wants & thread deep links without polluting pairing inbox and manages push lifecycle', async () => {
  pairingUris.length = 0;
  cloudUris.length = 0;
  prioritizedTargets.length = 0;
  pendingNotifTarget = undefined;
  const beforePrepared = pushPrepared;
  const beforeDisposed = pushDisposed;
  const ability = new Ability();
  ability.onCreate({ uri: 'lessagent://thread?environmentId=env-1&threadId=thread-1' });
  ability.onWindowStageCreate({ async loadContent() {}, getMainWindowSync() { return main; } });
  await settle();
  assert.equal(pairingUris.length, 0);
  assert.equal(cloudUris.length, 0);
  assert.equal(pushPrepared, beforePrepared + 1);
  assert.equal(prioritizedTargets.length, 1);

  ability.onNewWant({ parameters: { t3v: '1', environmentId: 'env-1', threadId: 'thread-1' } });
  assert.equal(prioritizedTargets.length, 2);

  ability.onDestroy();
  assert.equal(pushDisposed, beforeDisposed + 1);
});
