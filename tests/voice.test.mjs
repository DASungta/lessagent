import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, voiceProtocolUrl } from './load-core.mjs';
import {
  VoiceFrames,
  VoiceTranscript,
  computePcm16Decibels,
  VOICE_NOISE_FLOOR_DECIBELS,
  VOICE_METERING_INTERVAL_MS,
  VOICE_RECORDING_MAX_SECONDS,
  VOICE_REMOTE_RECORDING_MAX_SECONDS,
  createIdleVoiceState,
  createInitialVoiceSessionSnapshot,
  createSilentWaveform,
  normalizeVoiceInputDecibels,
  parseVoiceOwnerKey,
  pushWaveformLevel,
  resolveTranscriptCommit,
  voiceInputBlocksSubmission
} from '../entry/src/main/ets/protocol/Voice.ts';

const VP = await import(voiceProtocolUrl);

const captureSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceCapture.ets', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const inputSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceInput.ets', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const sessionSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceSession.ets', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?from '.*';\n/gm, '')
  .replace(/export const voiceSession[\s\S]*$/, '')
  .replace(/^export /gm, '');

function setup(opts = {}) {
  const create = typeof opts === 'function' ? opts : opts.create;
  let listener;
  let read;
  let interrupt;
  let options;
  let startParams = [];
  let createCalls = [];
  let capturerSources = [];
  let released = 0;
  let stopped = 0;
  let shutdown = 0;
  let finished = 0;
  let writes = [];
  let releaseResolvers = [];
  let startResolvers = [];
  const engine = {
    setListener(v) { listener = v; },
    startListening(p) {
      startParams.push(p);
      if (opts.rejectStartExtra && p.extraParams) throw new Error('401 bad extraParams');
    },
    writeAudio(_id, v) { writes.push([...v]); },
    finish() { finished++; },
    cancel() {},
    shutdown() { shutdown++; }
  };
  const makeCapturer = (source) => ({
    on(k, fn) {
      if (k === 'readData') read = fn;
      if (k === 'audioInterrupt') interrupt = fn;
    },
    off(k) {
      if (k === 'readData') read = undefined;
      if (k === 'audioInterrupt') interrupt = undefined;
    },
    async start() {
      if (opts.failVoiceRecognitionStart && source === 1) {
        throw new Error('voice recognition start rejected');
      }
      if (opts.hangCapturerStart) {
        await new Promise((r) => startResolvers.push(r));
      }
    },
    async stop() { stopped++; },
    async release() {
      if (opts.slowRelease) {
        await new Promise((r) => releaseResolvers.push(r));
      }
      released++;
    }
  });
  const speechRecognizer = {
    async createEngine(v) {
      createCalls.push(v);
      if (opts.rejectLongMode && v.extraParams) throw new Error('unsupported recognizerMode');
      options = v;
      return create ? await create(engine) : engine;
    }
  };
  const audio = {
    async createAudioCapturer(cfg) {
      capturerSources.push(cfg.capturerInfo.source);
      if (opts.rejectVoiceRecognitionSource && cfg.capturerInfo.source === 1) {
        throw new Error('unsupported source');
      }
      return makeCapturer(cfg.capturerInfo.source);
    },
    AudioSamplingRate: { SAMPLE_RATE_16000: 16000 },
    AudioChannel: { CHANNEL_1: 1 },
    AudioSampleFormat: { SAMPLE_FORMAT_S16LE: 1 },
    AudioEncodingType: { ENCODING_TYPE_RAW: 0 },
    SourceType: { SOURCE_TYPE_MIC: 0, SOURCE_TYPE_VOICE_RECOGNITION: 1 },
    InterruptType: { INTERRUPT_TYPE_BEGIN: 1 },
    InterruptHint: {
      INTERRUPT_HINT_NONE: 0,
      INTERRUPT_HINT_RESUME: 1,
      INTERRUPT_HINT_PAUSE: 2,
      INTERRUPT_HINT_STOP: 3,
      INTERRUPT_HINT_DUCK: 4,
      INTERRUPT_HINT_UNDUCK: 5
    }
  };
  const VoiceCaptureKlass = new Function(
    'audio', 'computePcm16Decibels', 'VOICE_NOISE_FLOOR_DECIBELS',
    compile(captureSource) + '\nreturn VoiceCapture;'
  )(audio, computePcm16Decibels, VOICE_NOISE_FLOOR_DECIBELS);
  const VoiceInputKlass = new Function(
    'speechRecognizer', 'VoiceCapture', 'VoiceFrames', 'VoiceTranscript',
    compile(inputSource) + '\nreturn VoiceInput;'
  )(speechRecognizer, VoiceCaptureKlass, VoiceFrames, VoiceTranscript);
  return {
    voice: new VoiceInputKlass(),
    get listener() { return listener; },
    get options() { return options; },
    get createCalls() { return createCalls; },
    get startParams() { return startParams; },
    get capturerSources() { return capturerSources; },
    get released() { return released; },
    get stopped() { return stopped; },
    get shutdown() { return shutdown; },
    get finished() { return finished; },
    writes,
    read(v) { if (read) read(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)); },
    interrupt(hintType) {
      if (interrupt) {
        interrupt(hintType === undefined ? { eventType: 1 } : { eventType: 1, hintType });
      }
    },
    flushReleases() {
      const pending = releaseResolvers.splice(0);
      for (const r of pending) r();
    },
    flushStarts() {
      const pending = startResolvers.splice(0);
      for (const r of pending) r();
    }
  };
}

function createSessionClass() {
  class StubCapture {
    async prepare() {}
    async start() {}
    async stop() {}
    async release() {}
    latestDecibels() { return -60; }
  }
  return new Function(
    'createIdleVoiceState', 'createInitialVoiceSessionSnapshot', 'createSilentWaveform',
    'normalizeVoiceInputDecibels', 'parseVoiceOwnerKey', 'pushWaveformLevel', 'resolveTranscriptCommit',
    'VOICE_METERING_INTERVAL_MS', 'VOICE_NOISE_FLOOR_DECIBELS', 'VOICE_RECORDING_MAX_SECONDS',
    'VOICE_REMOTE_RECORDING_MAX_SECONDS', 'voiceInputBlocksSubmission',
    'CLOUD_SPEECH_LANGUAGES', 'defaultSpeechPostProcessingOptions', 'defaultSpeechTranscriptionOptions',
    'defaultVoicePrefs', 'effectiveSpeechLanguage', 'EnvironmentHttpError',
    'evaluateVoiceSendAuthorization', 'formatCloudSpeechReason', 'formatVoiceHttpError',
    'isValidCloudSpeechModelId', 'sameVoiceDestination', 'shouldUseVoiceStreaming',
    'VOICE_MAX_S16_BYTES', 'VOICE_RETRY_BUFFER_TTL_MS', 'VoiceAbortController', 'VoiceCancelledError',
    'VoiceCapture', 'VoiceInput',
    'EnvironmentStreamTranscriber', 'fetchCloudSpeechKeys', 'fetchVoiceStatus',
    'postProcessVoiceTranscript', 'transcribeCloudBatch', 'transcribeHostBatch',
    compile(sessionSource) + '\nreturn VoiceSession;'
  )(
    createIdleVoiceState, createInitialVoiceSessionSnapshot, createSilentWaveform,
    normalizeVoiceInputDecibels, parseVoiceOwnerKey, pushWaveformLevel, resolveTranscriptCommit,
    VOICE_METERING_INTERVAL_MS, VOICE_NOISE_FLOOR_DECIBELS, VOICE_RECORDING_MAX_SECONDS,
    VOICE_REMOTE_RECORDING_MAX_SECONDS, voiceInputBlocksSubmission,
    VP.CLOUD_SPEECH_LANGUAGES, VP.defaultSpeechPostProcessingOptions, VP.defaultSpeechTranscriptionOptions,
    VP.defaultVoicePrefs, VP.effectiveSpeechLanguage, VP.EnvironmentHttpError,
    VP.evaluateVoiceSendAuthorization, VP.formatCloudSpeechReason, VP.formatVoiceHttpError,
    VP.isValidCloudSpeechModelId, VP.sameVoiceDestination, VP.shouldUseVoiceStreaming,
    VP.VOICE_MAX_S16_BYTES, VP.VOICE_RETRY_BUFFER_TTL_MS, VP.VoiceAbortController, VP.VoiceCancelledError,
    StubCapture, class {},
    class {}, async () => ({}), async () => ({ supported: false, reason: 'stub' }),
    async () => '', async () => '', async () => ''
  );
}

const settle = () => new Promise((r) => setImmediate(r));

test('PCM frames preserve arbitrary callback boundaries and pad only final bytes', () => {
  const frames = new VoiceFrames();
  const bytes = Uint8Array.from({ length: 1500 }, (_, i) => i % 256);
  const a = frames.push(bytes.slice(0, 170));
  assert.equal(a.length, 0);
  const b = frames.push(bytes.slice(170));
  assert.equal(b.length, 2);
  const tail = frames.finish();
  assert.equal(tail.length, 640);
  assert.deepEqual([...b[0], ...b[1], ...tail.slice(0, 220)], [...bytes]);
  assert.ok(tail.slice(220).every((n) => n === 0));
  assert.equal(frames.finish(), undefined);
  frames.push(new Uint8Array(5));
  frames.clear();
  assert.equal(frames.finish(), undefined);
});

test('partial speech replaces partial sentence without duplicating finalized text', () => {
  const t = new VoiceTranscript();
  assert.equal(t.accept('你', false), '你');
  assert.equal(t.accept('你好', true), '你好');
  assert.equal(t.accept('世', false), '你好世');
  assert.equal(t.accept('世界', true), '你好世界');
});

test('service forces offline recognition, uses long mode + voice recognition source with fallback, and cancellation discards stale callbacks', async () => {
  const x = setup();
  const states = [];
  await x.voice.start((s) => states.push(s));
  assert.equal(x.options.online, 1);
  assert.deepEqual(x.options.extraParams, { recognizerMode: 'long' });
  assert.deepEqual(x.capturerSources, [1]);
  assert.deepEqual(x.startParams[0].extraParams, {
    recognitionMode: 1,
    vadBegin: 10000,
    vadEnd: 5000,
    maxAudioDuration: 60000
  });
  const id = x.voice.session;
  x.listener.onStart(id, '');
  await settle();
  x.read(new Uint8Array(900));
  assert.equal(x.writes.length, 1);
  assert.equal(x.writes[0].length, 640);
  await x.voice.cancel();
  const count = states.length;
  x.listener.onResult(id, { result: 'late', isFinal: true, isLast: true });
  await settle();
  assert.equal(states.length, count);
  assert.equal(x.released, 1);
  assert.equal(x.shutdown, 1);
});

test('engine long-mode, startListening extraParams, and VOICE_RECOGNITION source degrade gracefully on rejection', async () => {
  const x = setup({ rejectLongMode: true, rejectStartExtra: true, rejectVoiceRecognitionSource: true });
  const states = [];
  await x.voice.start((s) => states.push(s));
  assert.equal(x.createCalls.length, 2);
  assert.equal(x.createCalls[0].extraParams.recognizerMode, 'long');
  assert.equal(x.createCalls[1].extraParams, undefined);
  assert.deepEqual(x.capturerSources, [1, 0]);
  assert.equal(x.startParams.length, 2);
  assert.ok(x.startParams[0].extraParams);
  assert.equal(x.startParams[1].extraParams, undefined);
  await x.voice.cancel();
});

test('cancel during engine initialization cannot acquire microphone or publish later result', async () => {
  let resolve;
  const x = setup((engine) => new Promise((r) => { resolve = () => r(engine); }));
  const states = [];
  const starting = x.voice.start((s) => states.push(s));
  await settle();
  await x.voice.cancel();
  resolve();
  await starting;
  assert.equal(x.released, 0);
  assert.equal(x.shutdown, 1);
  assert.equal(states.some((s) => s.phase === 'recording'), false);
});

test('early isLast before user stop completes with autoStopped notice and ignores duplicated complete', async () => {
  const x = setup();
  const states = [];
  await x.voice.start((s) => states.push(s));
  const id = x.voice.session;
  x.listener.onStart(id, '');
  await settle();
  x.listener.onResult(id, { result: '草稿', isFinal: true, isLast: true });
  x.listener.onComplete(id, '');
  await settle();
  const readyStates = states.filter((s) => s.phase === 'ready');
  assert.equal(readyStates.length, 1);
  assert.equal(readyStates[0].text, '草稿');
  assert.equal(readyStates[0].autoStopped, true);
  assert.match(readyStates[0].message, /自动结束/);
  assert.equal(x.released, 1);
});

test('background finish immediately releases microphone before engine finishes and rescues recognized text', async () => {
  const x = setup();
  const states = [];
  await x.voice.start((s) => states.push(s));
  const id = x.voice.session;
  x.listener.onStart(id, '');
  await settle();
  x.listener.onResult(id, { result: '后台抢救文本', isFinal: true, isLast: false });
  await x.voice.finish(true);
  // Mic must already be released immediately when backgrounding, before engine onComplete arrives.
  assert.equal(x.released, 1);
  assert.equal(x.finished, 1);
  x.listener.onComplete(id, '');
  await settle();
  const ready = states.find((s) => s.phase === 'ready');
  assert.ok(ready);
  assert.equal(ready.text, '后台抢救文本');
  assert.equal(x.released, 1);
});

test('denied microphone permission never starts the recording service and distinguishes permanent denial', async () => {
  const VoiceSession = createSessionClass();
  let starts = 0;
  const mockEngine = {
    async start() { starts++; },
    async finish() {},
    async cancel() {},
    latestDecibels() { return -60; }
  };
  const session = new VoiceSession(mockEngine);
  session.setDraftHost({
    readDraft: (ownerKey) => ({ ownerKey, text: '', selection: { start: 0, end: 0 } }),
    commitDraft: () => 'committed'
  });

  // Temporary denial -> retry
  session.setPermissionRequester({
    async requestMicrophone() { return { granted: false, canAskAgain: true }; },
    async openMicrophoneSettings() { return false; }
  });
  await session.start('env\nT:1', '会话');
  assert.equal(starts, 0);
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.errorAction, 'retry');
  assert.match(session.getSnapshot().state.error, /权限/);

  // Permanent denial -> settings (requestPermissionOnSetting)
  session.setPermissionRequester({
    async requestMicrophone() { return { granted: false, canAskAgain: false }; },
    async openMicrophoneSettings() { return true; }
  });
  await session.start('env\nT:1', '会话');
  assert.equal(starts, 0);
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.errorAction, 'settings');
});

test('background during pending permission discards the request and cannot auto-resume recording', async () => {
  const VoiceSession = createSessionClass();
  let starts = 0;
  let cancels = 0;
  const mockEngine = {
    async start() { starts++; },
    async finish() {},
    async cancel() { cancels++; },
    latestDecibels() { return -60; }
  };
  const session = new VoiceSession(mockEngine);
  session.setDraftHost({
    readDraft: (ownerKey) => ({ ownerKey, text: '', selection: { start: 0, end: 0 } }),
    commitDraft: () => 'committed'
  });
  let allowPermission;
  session.setPermissionRequester({
    requestMicrophone: () => new Promise((r) => { allowPermission = () => r({ granted: true, canAskAgain: true }); }),
    async openMicrophoneSettings() { return false; }
  });
  const pending = session.start('env\nT:1', '会话');
  await settle();
  session.appMovedToBackground();
  allowPermission();
  await pending;
  session.appMovedToForeground();
  assert.equal(starts, 0);
  assert.equal(cancels, 1);
  assert.equal(session.getSnapshot().state.phase, 'idle');
  assert.equal(session.getSnapshot().liveTranscript, '');
});

test('VoiceSession + VoiceInput race: confirm/error during slow complete() release never arms stale timeout or overwrites committed draft', async () => {
  const x = setup({ slowRelease: true });
  const VoiceSession = createSessionClass();
  const session = new VoiceSession(x.voice);
  const commits = [];
  session.setDraftHost({
    readDraft: (ownerKey) => ({ ownerKey, text: '原始', selection: { start: 2, end: 2 } }),
    commitDraft: (ownerKey, text, selection) => {
      commits.push({ ownerKey, text, selection });
      return 'committed';
    }
  });
  session.setPermissionRequester({
    async requestMicrophone() { return { granted: true, canAskAgain: false }; },
    async openMicrophoneSettings() { return true; }
  });

  await session.start('env\nT:1', '会话');
  const id = x.voice.session;
  x.listener.onStart(id, '');
  await settle();
  assert.equal(session.getSnapshot().state.phase, 'recording');

  // Engine hits isLast first, entering phase='ending' while capture.release() is still pending.
  x.listener.onResult(id, { result: '已说完的话', isFinal: true, isLast: true });
  // Wait one turn for capture.release() to finish stop() and block inside capturer.release().
  await settle();
  // User immediately taps confirm before capture.release() settles, and engine also fires late error/complete.
  const confirming = session.confirm();
  x.listener.onError(id, 100, 'late error during release');
  x.listener.onComplete(id, '');
  x.flushReleases();
  await confirming;
  await settle();

  assert.equal(x.finished, 0, 'finish() must ignore calls once complete() entered ending');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].text, '原始已说完的话');
  assert.equal(session.getSnapshot().state.phase, 'idle');

  // Any even-later engine callback after commit must be ignored.
  x.listener.onError(id, 101, 'very late error');
  await settle();
  assert.equal(session.getSnapshot().state.phase, 'idle');
  session.dispose();
});

test('degraded recognition mode emits accurate auto-stop notice and arms soft limit timer before capture.start settles', async () => {
  const x = setup({ rejectLongMode: true, rejectStartExtra: true });
  const states = [];
  await x.voice.start((s) => states.push(s));
  const id = x.voice.session;
  x.listener.onStart(id, '');
  await settle();
  x.listener.onResult(id, { result: '短语音', isFinal: true, isLast: true });
  await settle();
  const ready = states.find((s) => s.phase === 'ready');
  assert.ok(ready);
  assert.equal(ready.autoStopped, true);
  assert.equal(ready.message, '语音识别已自动结束');

  const hung = setup({ hangCapturerStart: true });
  try {
    await hung.voice.start(() => {});
    hung.listener.onStart(hung.voice.session, '');
    assert.notEqual(hung.voice.timer, -1, 'soft limit timer must be armed immediately on onStart');
  } finally {
    hung.flushStarts();
    await hung.voice.cancel();
  }
});

test('VoiceCapture ignores non-stopping audioInterrupt hints, surfaces interrupted errorCode on STOP, and falls back to SOURCE_TYPE_MIC if capturer.start() rejects', async () => {
  const x = setup({ failVoiceRecognitionStart: true });
  const states = [];
  await x.voice.start((s) => states.push(s));
  const id = x.voice.session;
  x.listener.onStart(id, '');
  await settle();
  // VOICE_RECOGNITION capturer.start() rejected -> released and fell back to SOURCE_TYPE_MIC (0)
  assert.deepEqual(x.capturerSources, [1, 0]);
  assert.equal(x.released, 1);
  x.read(new Uint8Array(640));
  assert.equal(x.writes.length, 1);

  // DUCK / UNDUCK / RESUME / NONE must NOT abort recording
  x.interrupt(4);
  x.interrupt(5);
  x.interrupt(1);
  x.interrupt(0);
  await settle();
  assert.equal(states.some((s) => s.phase === 'error'), false);

  // STOP (hintType 3) MUST abort recording with structured errorCode='interrupted'
  x.interrupt(3);
  await settle();
  const err = states.find((s) => s.phase === 'error');
  assert.ok(err);
  assert.equal(err.errorCode, 'interrupted');
  assert.equal(x.released, 2);
});

test('P1-1: VoiceCapture.prepare returns generation token and stale release(token)/start(token) never disturb a newer capture', async () => {
  let createCalls = 0;
  let resolveFirstCapturer;
  const capturers = [];
  const audio = {
    createAudioCapturer() {
      const idx = ++createCalls;
      const cap = {
        idx,
        started: 0,
        stopped: 0,
        released: 0,
        readCb: null,
        on(ev, cb) { if (ev === 'readData') this.readCb = cb; },
        off(ev) { if (ev === 'readData') this.readCb = null; },
        async start() { this.started++; },
        async stop() { this.stopped++; },
        async release() { this.released++; }
      };
      capturers.push(cap);
      if (idx === 1) {
        return new Promise((r) => { resolveFirstCapturer = () => r(cap); });
      }
      return Promise.resolve(cap);
    },
    AudioSamplingRate: { SAMPLE_RATE_16000: 16000 },
    AudioChannel: { CHANNEL_1: 1 },
    AudioSampleFormat: { SAMPLE_FORMAT_S16LE: 1 },
    AudioEncodingType: { ENCODING_TYPE_RAW: 0 },
    SourceType: { SOURCE_TYPE_MIC: 0, SOURCE_TYPE_VOICE_RECOGNITION: 1 },
    InterruptType: { INTERRUPT_TYPE_BEGIN: 1 },
    InterruptHint: { INTERRUPT_HINT_NONE: 0, INTERRUPT_HINT_RESUME: 1, INTERRUPT_HINT_PAUSE: 2, INTERRUPT_HINT_STOP: 3, INTERRUPT_HINT_DUCK: 4, INTERRUPT_HINT_UNDUCK: 5 }
  };
  const VoiceCaptureKlass = new Function(
    'audio', 'computePcm16Decibels', 'VOICE_NOISE_FLOOR_DECIBELS',
    compile(captureSource) + '\nreturn VoiceCapture;'
  )(audio, computePcm16Decibels, VOICE_NOISE_FLOOR_DECIBELS);

  const capture = new VoiceCaptureKlass();
  const chunksB = [];
  const prepA = capture.prepare({ onData: () => {}, onInterrupt: () => {} });
  await settle();
  await capture.release();
  const tokenB = await capture.prepare({ onData: (c) => chunksB.push(c.byteLength), onInterrupt: () => {} });
  await capture.start(tokenB);
  assert.equal(capturers[1].started, 1);

  // Stale prepare A resolves and caller invokes release(tokenA) -> must be a strict no-op on B
  resolveFirstCapturer();
  const tokenA = await prepA;
  assert.notEqual(tokenA, tokenB);
  assert.equal(capturers[0].released, 1, 'stale capturer A is self-released inside prepare');
  await capture.release(tokenA);
  await capture.start(tokenA);
  assert.equal(capturers[1].released, 0, 'stale release(tokenA) must never release B');
  assert.equal(capturers[1].stopped, 0, 'stale release(tokenA) must never stop B');

  // Capturer B still delivers audio cleanly
  capturers[1].readCb(new ArrayBuffer(320));
  assert.deepEqual(chunksB, [320]);

  // Matching release(tokenB) releases B cleanly; no-arg release() stays compatible
  await capture.release(tokenB);
  assert.equal(capturers[1].released, 1);
  await capture.release();
});
