import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, voiceProtocolUrl } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hostsUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url), 'utf8')));

const readAloudSource = (await readFile(new URL('../entry/src/main/ets/protocol/ReadAloud.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const readAloudUrl = data(compile(readAloudSource));
const RA = await import(readAloudUrl);
const VP = await import(voiceProtocolUrl);

const controllerRawSource = await readFile(
  new URL('../entry/src/main/ets/services/ReadAloudController.ets', import.meta.url),
  'utf8'
);
const barRawSource = await readFile(
  new URL('../entry/src/main/ets/components/ReadAloudBar.ets', import.meta.url),
  'utf8'
);
const directPolicySource = (await readFile(
  new URL('../entry/src/main/ets/services/DirectHttpPolicy.ets', import.meta.url),
  'utf8'
))
  .replace("import { http } from '@kit.NetworkKit';\n", '')
  .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl));
const directPolicyUrl = data(compile(directPolicySource));

const mockNetworkState = {
  requests: [],
  nextHandler: null
};

const mockKitUrls = {
  coreSpeech: data(`
    export const textToSpeech = {
      async createEngine() { throw new Error('use injected SystemTtsAdapter'); }
    };
  `),
  media: data(`
    export const media = {
      PlaybackSpeed: {
        SPEED_FORWARD_0_75_X: 0,
        SPEED_FORWARD_1_00_X: 1,
        SPEED_FORWARD_1_25_X: 2,
        SPEED_FORWARD_1_75_X: 3,
        SPEED_FORWARD_2_00_X: 4,
        SPEED_FORWARD_0_50_X: 5,
        SPEED_FORWARD_1_50_X: 6
      },
      async createAVPlayer() { throw new Error('use injected AvPlayerAdapter'); }
    };
  `),
  coreFile: data(`
    export const fileIo = {
      OpenMode: { READ_ONLY: 0, WRITE_ONLY: 1, READ_WRITE: 2, CREATE: 64, TRUNC: 512, NOFOLLOW: 131072 },
      lstatSync() { throw new Error('use injected ReadAloudFileStoreAdapter'); },
      statSync() { throw new Error('use injected ReadAloudFileStoreAdapter'); },
      mkdirSync() { throw new Error('use injected ReadAloudFileStoreAdapter'); },
      openSync() { throw new Error('use injected ReadAloudFileStoreAdapter'); },
      writeSync() { throw new Error('use injected ReadAloudFileStoreAdapter'); },
      closeSync() {},
      unlinkSync() {},
      listFileSync() { return []; }
    };
  `),
  network: data(`
    export const http = {
      RequestMethod: { GET: 'GET', POST: 'POST' },
      HttpDataType: { STRING: 0, OBJECT: 1, ARRAY_BUFFER: 2 },
      createHttp() {
        const listeners = {};
        let destroyed = false;
        const req = {
          on(ev, cb) { listeners[ev] = cb; },
          off(ev) { delete listeners[ev]; },
          destroy() { destroyed = true; },
          async requestInStream(url, options) {
            const hook = globalThis.__readAloudMockHttp;
            if (!hook) throw new Error('no mock http handler');
            return await hook(url, options, listeners, () => destroyed);
          }
        };
        return req;
      }
    };
  `),
  basicServices: data(`export class BusinessError extends Error {}`)
};

const controllerPatchedSource = controllerRawSource
  .replace("'@kit.CoreSpeechKit'", JSON.stringify(mockKitUrls.coreSpeech))
  .replace("'@kit.MediaKit'", JSON.stringify(mockKitUrls.media))
  .replace("'@kit.CoreFileKit'", JSON.stringify(mockKitUrls.coreFile))
  .replace("'@kit.NetworkKit'", JSON.stringify(mockKitUrls.network))
  .replace("'@kit.BasicServicesKit'", JSON.stringify(mockKitUrls.basicServices))
  .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
  .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl))
  .replace("'../protocol/ReadAloud'", JSON.stringify(readAloudUrl))
  .replace("'./DirectHttpPolicy'", JSON.stringify(directPolicyUrl));

const controllerUrl = data(compile(controllerPatchedSource));
const RC = await import(controllerUrl);

const settle = () => new Promise((resolve) => setImmediate(resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Test Fakes ---

function createFakeSystemTts() {
  let callbacks = null;
  const calls = [];
  const adapter = {
    async init(language, backgroundPlayback, cb) {
      calls.push({ op: 'init', language, backgroundPlayback });
      callbacks = cb;
    },
    speak(utterance, options) {
      calls.push({ op: 'speak', utterance, options });
    },
    stop() {
      calls.push({ op: 'stop' });
    },
    shutdown() {
      calls.push({ op: 'shutdown' });
    }
  };
  return {
    adapter,
    calls,
    emitStart(requestId) { callbacks?.onStart(requestId); },
    emitComplete(requestId, type = 1) { callbacks?.onComplete(requestId, type); },
    emitStop(requestId) { callbacks?.onStop(requestId); },
    emitError(requestId, code, message) { callbacks?.onError(requestId, code, message); },
    lastSpeak() {
      for (let i = calls.length - 1; i >= 0; i--) {
        if (calls[i].op === 'speak') return calls[i];
      }
      return undefined;
    }
  };
}

function createFakeAvPlayerAdapter(behavior = {}) {
  const instances = [];
  const adapter = {
    async create(callbacks) {
      const idx = instances.length;
      const inst = {
        idx,
        url: '',
        fdSrc: null,
        speeds: [],
        prepared: 0,
        played: 0,
        paused: 0,
        stopped: 0,
        released: 0,
        callbacks,
        setUrl(url) {
          this.url = url;
          queueMicrotask(() => {
            if (this.released > 0) return;
            if (behavior.failStreamAt === idx) {
              callbacks.onError(5400106, 'stream open failed');
              return;
            }
            callbacks.onStateChange('initialized');
          });
        },
        setFdSrc(fd, offset, length) {
          this.fdSrc = { fd, offset, length };
          queueMicrotask(() => {
            if (this.released > 0) return;
            if (behavior.failFileAt === idx) {
              callbacks.onError(5400106, 'fd decode failed');
              return;
            }
            callbacks.onStateChange('initialized');
          });
        },
        async prepare() {
          this.prepared += 1;
          if (behavior.failPrepareAt === idx) {
            throw new Error('prepare failed');
          }
          queueMicrotask(() => {
            if (this.released > 0) return;
            callbacks.onStateChange('prepared');
          });
        },
        async play() {
          this.played += 1;
          queueMicrotask(() => {
            if (this.released > 0) return;
            callbacks.onStateChange('playing');
          });
        },
        async pause() {
          this.paused += 1;
          queueMicrotask(() => {
            if (this.released > 0) return;
            callbacks.onStateChange('paused');
          });
        },
        async stop() {
          this.stopped += 1;
        },
        setSpeed(speed) {
          this.speeds.push(speed);
        },
        async release() {
          this.released += 1;
        }
      };
      instances.push(inst);
      return inst;
    }
  };
  return { adapter, instances };
}

function createFakeFileStore() {
  let nextFd = 100;
  const dirs = new Set();
  const files = new Map(); // path -> Uint8Array
  const openFds = new Map(); // fd -> { path, mode }
  const closedFds = [];
  const unlinkedPaths = [];

  const adapter = {
    ensureDir(dirPath) {
      dirs.add(dirPath);
    },
    openForWrite(filePath) {
      const fd = nextFd++;
      files.set(filePath, new Uint8Array(0));
      openFds.set(fd, { path: filePath, mode: 'w' });
      return fd;
    },
    writeSync(fd, chunk) {
      const entry = openFds.get(fd);
      if (!entry || entry.mode !== 'w') throw new Error('EBADF');
      const existing = files.get(entry.path) || new Uint8Array(0);
      const incoming = new Uint8Array(chunk);
      const merged = new Uint8Array(existing.byteLength + incoming.byteLength);
      merged.set(existing, 0);
      merged.set(incoming, existing.byteLength);
      files.set(entry.path, merged);
      return incoming.byteLength;
    },
    openForRead(filePath) {
      const data = files.get(filePath);
      if (!data) throw new Error('ENOENT');
      const fd = nextFd++;
      openFds.set(fd, { path: filePath, mode: 'r' });
      return { path: filePath, fd, size: data.byteLength };
    },
    closeFd(fd) {
      if (openFds.has(fd)) {
        openFds.delete(fd);
        closedFds.push(fd);
      }
    },
    unlink(filePath) {
      if (files.has(filePath)) {
        files.delete(filePath);
        unlinkedPaths.push(filePath);
      }
    },
    listOwnedFiles(dirPath) {
      const prefix = dirPath + '/';
      const matched = [];
      for (const fullPath of files.keys()) {
        if (!fullPath.startsWith(prefix)) continue;
        const name = fullPath.slice(prefix.length);
        if (!name.includes('/') && RA.isOwnedReadAloudTempName(name)) {
          matched.push(fullPath);
        }
      }
      return matched;
    }
  };

  return {
    adapter,
    dirs,
    files,
    openFds,
    closedFds,
    unlinkedPaths,
    seedFile(filePath, bytes) {
      files.set(filePath, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    }
  };
}

function createFakeHttpClient(options = {}) {
  const calls = [];
  let gen = options.generation ?? 1;
  let ready = options.ready ?? true;
  const client = {
    get ready() { return ready; },
    set ready(v) { ready = v; },
    activeBase() { return options.base || 'https://host.example.com'; },
    activeEnvironmentId() { return options.environmentId || 'env-1'; },
    generationValue() { return gen; },
    bumpGeneration() { gen += 1; },
    async voiceHttpJson(path, method, body, timeoutMs, signal) {
      const parsedBody = body ? JSON.parse(body) : undefined;
      calls.push({ path, method, body: parsedBody, timeoutMs, signal });
      if (options.handler) {
        return await options.handler(path, method, parsedBody, timeoutMs, signal, calls);
      }
      if (path.endsWith('/stream')) {
        return { token: options.token || 'tok-abc-123' };
      }
      if (path === '/api/voice/synthesis/timings') {
        return { words: [], done: true, durationSeconds: 2.5 };
      }
      throw new Error('unexpected path ' + path);
    }
  };
  return { client, calls };
}

// --- 1. Protocol Tests (ReadAloud.ts) ---

test('parseReadAloudSettings maps legacy openai/chatgpt to off, clamps speed, defaults backgroundPlayback=true', () => {
  assert.deepEqual(RA.parseReadAloudSettings(undefined), {
    provider: 'off',
    environmentId: null,
    model: '',
    voice: '',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  const openaiLegacy = RA.parseReadAloudSettings({ provider: 'openai', speed: 0.2, skipCodeBlocks: false });
  assert.equal(openaiLegacy.provider, 'off');
  assert.equal(openaiLegacy.speed, 0.7);
  assert.equal(openaiLegacy.skipCodeBlocks, false);
  assert.equal(openaiLegacy.backgroundPlayback, true);

  const chatgptLegacy = RA.parseReadAloudSettings({ provider: 'chatgpt', speed: 3.0, backgroundPlayback: false });
  assert.equal(chatgptLegacy.provider, 'off');
  assert.equal(chatgptLegacy.speed, 1.5);
  assert.equal(chatgptLegacy.backgroundPlayback, false);

  const valid = RA.parseReadAloudSettings({
    provider: 'elevenlabs',
    environmentId: 'env-9',
    model: 'eleven_v2',
    voice: 'rachel',
    speed: 1.25,
    language: 'zh-CN',
    skipCodeBlocks: true,
    backgroundPlayback: false
  });
  assert.deepEqual(valid, {
    provider: 'elevenlabs',
    environmentId: 'env-9',
    model: 'eleven_v2',
    voice: 'rachel',
    speed: 1.25,
    language: 'zh-CN',
    skipCodeBlocks: true,
    backgroundPlayback: false
  });

  const badSpeed = RA.parseReadAloudSettings({ provider: 'xai', speed: Number.NaN, language: 'x' });
  assert.equal(badSpeed.provider, 'xai');
  assert.equal(badSpeed.speed, 1);
  assert.equal(badSpeed.language, 'auto');
});

test('parseSpeechSynthesisCatalog and speechSpeedAppliedByProvider honor per-model overrides', () => {
  const catalog = RA.parseSpeechSynthesisCatalog({
    defaultModel: 'm-default',
    apiKeyProvider: 'xai',
    supportsModelSelection: true,
    supportsVoiceSelection: true,
    speedAppliedByProvider: false,
    wordTimings: 'provider',
    wordTimingModel: { state: 'downloadable', size: 12345 },
    models: [
      { id: 'm-default', name: 'Default', voices: ['v1'], speedAppliedByProvider: true },
      { id: 'm-inherit', name: 'Inherit', voices: ['v2'] },
      { id: 'm-local', name: 'Local', voices: ['v3'], install: { state: 'installed', size: 1000 }, speedAppliedByProvider: false }
    ]
  });

  assert.equal(catalog.defaultModel, 'm-default');
  assert.equal(catalog.wordTimings, 'provider');
  assert.equal(catalog.wordTimingModel?.state, 'downloadable');
  assert.equal(RA.speechSpeedAppliedByProvider(catalog, 'm-default'), true);
  assert.equal(RA.speechSpeedAppliedByProvider(catalog, 'm-inherit'), false);
  assert.equal(RA.speechSpeedAppliedByProvider(catalog, 'm-local'), false);
  assert.equal(RA.speechSpeedAppliedByProvider(catalog, 'unknown'), false);

  const providerAppliedCatalog = RA.parseSpeechSynthesisCatalog({
    defaultModel: 'a',
    apiKeyProvider: 'elevenlabs',
    supportsModelSelection: true,
    supportsVoiceSelection: true,
    speedAppliedByProvider: true,
    models: [{ id: 'a', name: 'A', voices: [], speedAppliedByProvider: false }]
  });
  assert.equal(RA.speechSpeedAppliedByProvider(providerAppliedCatalog, 'a'), false);
  assert.equal(RA.speechSpeedAppliedByProvider(providerAppliedCatalog, 'other'), true);
});

test('resolveEffectivePlaybackRate, needsClientSpeedAdjustment, and buildSynthesisAudioUrl', () => {
  assert.equal(RA.resolveEffectivePlaybackRate(1.25, true), 1);
  assert.equal(RA.needsClientSpeedAdjustment(1.25, true), false);
  assert.equal(RA.resolveEffectivePlaybackRate(1.25, false), 1.25);
  assert.equal(RA.needsClientSpeedAdjustment(1.25, false), true);
  assert.equal(RA.needsClientSpeedAdjustment(1, false), false);

  assert.equal(
    RA.buildSynthesisAudioUrl('https://host.example.com/', 'tok/1+2'),
    'https://host.example.com/api/voice/synthesis/audio?token=tok%2F1%2B2'
  );
  assert.throws(() => RA.buildSynthesisAudioUrl('https://host.example.com', ''));
  assert.throws(() => RA.buildSynthesisAudioUrl('https://host.example.com', '   '));
  assert.throws(() => RA.buildSynthesisAudioUrl('https://host.example.com', 'abc\r\ndef'));
  assert.throws(() => RA.buildSynthesisAudioUrl('https://host.example.com', 'abc\ndef'));
  assert.throws(() => RA.buildSynthesisAudioUrl('https://host.example.com', 'abc\u0000def'));
  assert.throws(() => RA.buildSynthesisAudioUrl('ftp://invalid', 'tok'));
});

test('extractReadAloudSpeech handles markdown, skips/keeps code blocks, always skips mermaid, and chunks surrogate-safely', () => {
  const md = [
    '# Heading Title',
    '',
    'Hello **bold** and *italic* with `foo_bar_baz` and [Docs](https://example.com/docs) ![img](a.png) and <span>HTML</span>.',
    '',
    '> [!NOTE]',
    '> Quoted line<br/>Second break',
    '',
    '| Name | Score |',
    '| --- | --- |',
    '| Alice | 98 |',
    '',
    '```mermaid',
    'graph TD; A-->B;',
    '```',
    '',
    '```ts',
    'const answer = 42;',
    '```',
    '',
    '- First bullet',
    '- [x] Done task'
  ].join('\n');

  const skipped = RA.extractReadAloudSpeech(md, true);
  assert.ok(skipped.text.includes('Heading Title.'));
  assert.ok(skipped.text.includes('Hello bold and italic with foo_bar_baz and Docs and HTML.'));
  assert.ok(!skipped.text.includes('https://example.com/docs'));
  assert.ok(!skipped.text.includes('a.png'));
  assert.ok(!skipped.text.includes('[!NOTE]'));
  assert.ok(skipped.text.includes('Quoted line.'));
  assert.ok(skipped.text.includes('Second break.'));
  assert.ok(skipped.text.includes('Name, Score.'));
  assert.ok(skipped.text.includes('Alice, 98.'));
  assert.ok(!skipped.text.includes('graph TD'));
  assert.ok(!skipped.text.includes('const answer = 42'));
  assert.ok(skipped.text.includes('First bullet.'));
  assert.ok(skipped.text.includes('Done task.'));
  for (const span of skipped.sentences) {
    assert.equal(skipped.text.slice(span.start, span.end), span.text);
  }

  const kept = RA.extractReadAloudSpeech(md, false);
  assert.ok(kept.text.includes('const answer = 42;'), 'non-mermaid code block kept when skipCodeBlocks=false');
  assert.ok(!kept.text.includes('graph TD'), 'mermaid diagram is ALWAYS skipped even when skipCodeBlocks=false');

  // Surrogate-pair boundary safety at CORE_SPEECH_MAX_CHUNK_CHARS (10000) and SPEECH_SYNTHESIS_MAX_TEXT (32000).
  const atBoundary10k = 'a'.repeat(RA.CORE_SPEECH_MAX_CHUNK_CHARS - 1) + '😀' + 'b'.repeat(50);
  const extractedLong = RA.extractReadAloudSpeech(atBoundary10k, true);
  assert.ok(extractedLong.sentences.length >= 2);
  for (const s of extractedLong.sentences) {
    assert.ok(s.text.length <= RA.CORE_SPEECH_MAX_CHUNK_CHARS);
    const lastCode = s.text.charCodeAt(s.text.length - 1);
    const firstCode = s.text.charCodeAt(0);
    assert.equal(lastCode >= 0xd800 && lastCode <= 0xdbff, false, 'must not end with unpaired high surrogate');
    assert.equal(firstCode >= 0xdc00 && firstCode <= 0xdfff, false, 'must not start with unpaired low surrogate');
  }

  const atBoundary32k = 'x'.repeat(RA.SPEECH_SYNTHESIS_MAX_TEXT - 1) + '😀' + 'y'.repeat(100);
  const spans32k = RA.splitReadAloudSpans(atBoundary32k, RA.SPEECH_SYNTHESIS_MAX_TEXT);
  assert.equal(spans32k.length, 2);
  assert.equal(spans32k[0].text.length, RA.SPEECH_SYNTHESIS_MAX_TEXT - 1);
  assert.ok(spans32k[1].text.startsWith('😀'));
  assert.equal(spans32k[0].text + spans32k[1].text, atBoundary32k);
});

test('findActiveWordIndex and formatSpeechSynthesisError cover all edge cases and 8 reasons', () => {
  const words = [
    { start: 0, end: 5, startSeconds: 0.2, endSeconds: 0.5 },
    { start: 6, end: 11, startSeconds: 0.6, endSeconds: 1.0 },
    { start: 12, end: 16, startSeconds: 1.2, endSeconds: 1.6 }
  ];
  assert.equal(RA.findActiveWordIndex([], 0.5), -1);
  assert.equal(RA.findActiveWordIndex(words, -0.1), -1);
  assert.equal(RA.findActiveWordIndex(words, 0.1), -1);
  assert.equal(RA.findActiveWordIndex(words, 0.2), 0);
  assert.equal(RA.findActiveWordIndex(words, 0.55), 0);
  assert.equal(RA.findActiveWordIndex(words, 0.6), 1);
  assert.equal(RA.findActiveWordIndex(words, 1.35), 2);
  assert.equal(RA.findActiveWordIndex(words, 5.0), 2);

  const reasons = [
    'missing-key',
    'key-changed',
    'unreadable-key',
    'rejected-key',
    'rate-limit',
    'unavailable',
    'model-unavailable',
    'missing-model'
  ];
  const seen = new Set();
  for (const reason of reasons) {
    const msg = RA.formatSpeechSynthesisError('xai', reason);
    assert.ok(msg.length > 0, `reason ${reason} must return non-empty message`);
    assert.ok(/[\u4e00-\u9fff]/.test(msg), `reason ${reason} must be localized Chinese`);
    seen.add(msg);
  }
  assert.equal(seen.size, 8, 'all 8 upstream reasons produce distinct messages');
});

// --- 2. Static API 20 Compatibility Guards ---

test('ReadAloudController and ReadAloudBar contain zero API > 20 calls (no CoreSpeech pause/resume, no maxRedirects, no setPlaybackRate)', () => {
  assert.equal(/engine\.pause\s*\(/.test(controllerRawSource), false, 'NEVER call API 26 TextToSpeechEngine.pause()');
  assert.equal(/engine\.resume\s*\(/.test(controllerRawSource), false, 'NEVER call API 26 TextToSpeechEngine.resume()');
  assert.equal(/createMediaSourceWithFd/.test(controllerRawSource), false, 'NEVER call API 26 createMediaSourceWithFd');
  assert.equal(/maxRedirects/.test(controllerRawSource), false, 'NEVER use API 23 HttpRequestOptions.maxRedirects');
  assert.equal(/setPlaybackRate/.test(controllerRawSource), false, 'use API 12+ setSpeed(PlaybackSpeed)');
  assert.equal(/@Builder[\s\S]{0,40}private\s+/.test(barRawSource), false, 'no private @Builder in ReadAloudBar');
  assert.equal(RC.mapPlaybackSpeedToEnum(0.75), 0);
  assert.equal(RC.mapPlaybackSpeedToEnum(1), 1);
  assert.equal(RC.mapPlaybackSpeedToEnum(1.25), 2);
  assert.equal(RC.mapPlaybackSpeedToEnum(1.5), 6);
});

// --- 3. Tier 1 System TTS Tests ---

test('Tier 1 System TTS: sentence-by-sentence playback, pause uses stop() (never pause/resume), resume continues from sentenceIndex, prev/next & idle shutdown', async () => {
  const tts = createFakeSystemTts();
  const controller = new RC.ReadAloudController({
    systemTts: tts.adapter,
    idleCleanupTimeoutMs: 30
  });
  controller.setSettings({
    provider: 'system',
    environmentId: null,
    model: '',
    voice: '',
    speed: 1,
    language: 'zh-CN',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  const snapshots = [];
  const unsubscribe = controller.subscribe((s) => snapshots.push(s));

  await controller.speak('msg-1', '第一句。第二句！第三句？');
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(controller.getSnapshot().tier, 'system');
  assert.equal(controller.getSnapshot().sentenceCount, 3);
  assert.equal(controller.getSnapshot().sentenceIndex, 0);
  assert.equal(controller.getSnapshot().activeText, '第一句。');

  const req0 = tts.lastSpeak().options.requestId;
  assert.match(req0, /^[a-zA-Z0-9]+$/, 'CoreSpeechKit requestId must be alphanumeric only');

  // Synthesis complete (type=0) must NOT advance early.
  tts.emitComplete(req0, 0);
  assert.equal(controller.getSnapshot().sentenceIndex, 0);

  // Playback complete (type=1) advances to sentence 1.
  tts.emitComplete(req0, 1);
  assert.equal(controller.getSnapshot().sentenceIndex, 1);
  assert.equal(controller.getSnapshot().activeText, '第二句！');

  // Pause must call stop(), NEVER pause(), and remember sentenceIndex=1.
  const stopsBeforePause = tts.calls.filter((c) => c.op === 'stop').length;
  controller.pause();
  assert.equal(controller.getSnapshot().phase, 'paused');
  assert.equal(controller.getSnapshot().sentenceIndex, 1);
  assert.equal(tts.calls.filter((c) => c.op === 'stop').length, stopsBeforePause + 1);

  // Wait past idleCleanupTimeoutMs while paused -> engine automatically shuts down.
  await sleep(60);
  assert.equal(tts.calls.filter((c) => c.op === 'shutdown').length, 1);
  assert.equal(controller.getSnapshot().phase, 'paused');

  // Resume re-initializes engine and speaks from remembered sentenceIndex=1.
  await controller.resume();
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(controller.getSnapshot().sentenceIndex, 1);
  assert.equal(tts.lastSpeak().utterance, '第二句！');
  assert.equal(tts.calls.filter((c) => c.op === 'init').length, 2);

  // Next / Prev step cleanly.
  assert.equal(controller.nextSentence(), true);
  assert.equal(controller.getSnapshot().sentenceIndex, 2);
  assert.equal(tts.lastSpeak().utterance, '第三句？');
  assert.equal(controller.nextSentence(), false);

  assert.equal(controller.prevSentence(), true);
  assert.equal(controller.getSnapshot().sentenceIndex, 1);
  assert.equal(tts.lastSpeak().utterance, '第二句！');

  // Cycling speed restarts active sentence with new speed.
  assert.equal(controller.cycleSpeed(), 1.25);
  assert.equal(tts.lastSpeak().options.speed, 1.25);
  assert.equal(tts.lastSpeak().utterance, '第二句！');

  // Complete sentence 1 -> sentence 2 -> idle -> idle shutdown fires.
  tts.emitComplete(tts.lastSpeak().options.requestId, 1);
  assert.equal(controller.getSnapshot().sentenceIndex, 2);
  tts.emitComplete(tts.lastSpeak().options.requestId, 1);
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(controller.getSnapshot().tier, 'none');

  await sleep(60);
  assert.equal(tts.calls.filter((c) => c.op === 'shutdown').length, 2);
  assert.ok(snapshots.length > 0);
  unsubscribe();
  controller.dispose();
});

// --- 4. Tier 2A Stream + Timings Polling Tests ---

test('Tier 2A Stream: single POST /stream, AVPlayer stream playback, /timings polling & activeWordIndex updates', async () => {
  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  let timingsPollCount = 0;
  const httpMock = createFakeHttpClient({
    base: 'https://host.example.com',
    handler: async (path, method, body) => {
      if (path === '/api/voice/synthesis/xai/stream') {
        assert.equal(method, 'POST');
        assert.equal(body.speed, 1);
        return { token: 'stream-tok-1' };
      }
      if (path === '/api/voice/synthesis/timings') {
        timingsPollCount += 1;
        assert.equal(body.token, 'stream-tok-1');
        if (timingsPollCount === 1) {
          assert.equal(body.after, 0);
          assert.equal(body.levelsAfter, 0);
          return {
            words: [
              { start: 0, end: 5, startSeconds: 0.1, endSeconds: 0.5 },
              { start: 6, end: 11, startSeconds: 0.6, endSeconds: 1.0 }
            ],
            levels: [{ seconds: 0.2, level: 0.7 }],
            done: false
          };
        }
        assert.equal(body.after, 2);
        assert.equal(body.levelsAfter, 1);
        return {
          words: [{ start: 13, end: 18, startSeconds: 1.2, endSeconds: 1.8 }],
          done: true,
          durationSeconds: 2.0
        };
      }
      throw new Error('unexpected ' + path);
    }
  });

  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    fileStore: fs.adapter,
    cacheDir: '/tmp/test-cache',
    timingsPollDelayMs: 5
  });
  controller.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'grok-tts',
    voice: 'eve',
    speed: 1,
    language: 'en',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  await controller.speak('msg-stream', 'Hello world.\nNext line.', {
    client: httpMock.client,
    speedAppliedByProvider: false
  });
  await sleep(30);

  const streamPosts = httpMock.calls.filter((c) => c.path.endsWith('/stream'));
  assert.equal(streamPosts.length, 1);
  assert.equal(av.instances.length, 1);
  assert.equal(av.instances[0].url, 'https://host.example.com/api/voice/synthesis/audio?token=stream-tok-1');
  assert.equal(controller.getSnapshot().tier, 'stream');
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(timingsPollCount, 2);
  assert.equal(controller.getSnapshot().durationSeconds, 2.0);
  assert.equal(controller.getWords().length, 3);

  // Advance playback time -> activeWordIndex & activeText follow the spoken word/sentence.
  av.instances[0].callbacks.onTimeUpdate(700);
  assert.equal(controller.getSnapshot().activeWordIndex, 1);
  assert.equal(controller.getSnapshot().activeText, 'Hello world.');

  av.instances[0].callbacks.onTimeUpdate(1300);
  assert.equal(controller.getSnapshot().activeWordIndex, 2);
  assert.equal(controller.getSnapshot().activeText, 'Next line.');

  // Pause & resume on Tier 2A.
  controller.pause();
  await settle();
  assert.equal(controller.getSnapshot().phase, 'paused');
  assert.equal(av.instances[0].paused, 1);

  await controller.resume();
  await settle();
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(av.instances[0].played, 2);

  // Complete -> idle & released.
  av.instances[0].callbacks.onStateChange('completed');
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(av.instances[0].released, 1);
  controller.dispose();
});

// --- 5. Tier 2B Speed Adjustment & Fallback WITHOUT Double-Billing ---

test('Tier 2B on client speed adjustment (effectiveRate != 1): single POST /stream, temp file fd://, setSpeed, cleanup on complete', async () => {
  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  const httpMock = createFakeHttpClient({ base: 'https://host.example.com', token: 'speed-tok-1' });
  const downloadedUrls = [];
  const downloader = {
    async downloadStream(req) {
      downloadedUrls.push(req.url);
      req.onChunk(new Uint8Array([0x49, 0x44, 0x33, 0x01]).buffer);
      req.onChunk(new Uint8Array([0xaa, 0xbb]).buffer);
      return 200;
    }
  };

  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    downloader,
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller.setSettings({
    provider: 'openrouter',
    environmentId: 'env-1',
    model: 'or-tts',
    voice: 'alloy',
    speed: 1.25,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  await controller.speak('msg-speed', 'Speed adjusted sentence.', {
    client: httpMock.client,
    speedAppliedByProvider: false
  });
  await sleep(20);

  // Assert strictly 1 billing POST to /stream.
  const streamPosts = httpMock.calls.filter((c) => c.path.endsWith('/stream'));
  assert.equal(streamPosts.length, 1);
  assert.deepEqual(downloadedUrls, ['https://host.example.com/api/voice/synthesis/audio?token=speed-tok-1']);
  assert.equal(controller.getSnapshot().tier, 'file');
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(av.instances.length, 1);
  assert.equal(av.instances[0].url, '');
  assert.ok(av.instances[0].fdSrc);
  assert.equal(av.instances[0].fdSrc.offset, 0);
  assert.equal(av.instances[0].fdSrc.length, 6);
  assert.deepEqual(av.instances[0].speeds, [1.25]);
  assert.equal(fs.files.size, 1);
  assert.equal(fs.openFds.size, 1);

  // Live speed change in Tier 2B updates AVPlayer speed immediately without re-POSTing.
  controller.setSpeed(1.5);
  assert.deepEqual(av.instances[0].speeds, [1.25, 1.5]);
  assert.equal(httpMock.calls.filter((c) => c.path.endsWith('/stream')).length, 1);

  // Playback completion closes fd and unlinks temp file.
  av.instances[0].callbacks.onStateChange('completed');
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(av.instances[0].released, 1);
  assert.equal(fs.openFds.size, 0, 'fd must be closed on completion');
  assert.equal(fs.files.size, 0, 'temp file must be unlinked on completion');
  assert.equal(fs.unlinkedPaths.length, 1);
  controller.dispose();
});

test('Tier 2B fallback on Tier 2A stream error reuses SAME token/audioUrl with ZERO second POST /stream (no double-billing)', async () => {
  const av = createFakeAvPlayerAdapter({ failStreamAt: 0 });
  const fs = createFakeFileStore();
  const httpMock = createFakeHttpClient({ base: 'http://192.168.1.50:3773', token: 'once-only-tok' });
  const downloadedUrls = [];
  const downloader = {
    async downloadStream(req) {
      downloadedUrls.push(req.url);
      req.onChunk(new Uint8Array([1, 2, 3, 4, 5]).buffer);
      return 200;
    }
  };

  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    downloader,
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller.setSettings({
    provider: 'elevenlabs',
    environmentId: 'env-1',
    model: 'eleven_v2',
    voice: 'rachel',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  await controller.speak('msg-fallback', 'Stream fails then falls back to file.', {
    client: httpMock.client,
    speedAppliedByProvider: true
  });
  await sleep(30);

  // CRITICAL: POST /stream count MUST be 1!
  const streamPosts = httpMock.calls.filter((c) => c.path.endsWith('/stream'));
  assert.equal(streamPosts.length, 1, 'fallback MUST NOT re-POST /stream');
  assert.equal(av.instances.length, 2, 'instance 0 tried stream, instance 1 plays fd://');
  assert.equal(av.instances[0].released, 1);
  assert.deepEqual(downloadedUrls, ['http://192.168.1.50:3773/api/voice/synthesis/audio?token=once-only-tok']);
  assert.equal(controller.getSnapshot().tier, 'file');
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(av.instances[1].fdSrc.length, 5);
  assert.equal(fs.files.size, 1);

  // Stop cleans up player, fd, and temp file.
  controller.stop();
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(av.instances[1].released, 1);
  assert.equal(fs.openFds.size, 0);
  assert.equal(fs.files.size, 0);
  controller.dispose();
});

test('Temp file cleanup on Tier 2B AVPlayer error, download cancellation, non-200 HTTP, and sweepOrphanTempFiles', async () => {
  // 1) AVPlayer error during Tier 2B cleans up fd and temp file.
  const avFail = createFakeAvPlayerAdapter({ failFileAt: 0 });
  const fs1 = createFakeFileStore();
  const http1 = createFakeHttpClient({ token: 'tok-err' });
  const controller1 = new RC.ReadAloudController({
    avPlayer: avFail.adapter,
    downloader: {
      async downloadStream(req) {
        req.onChunk(new Uint8Array([9, 8, 7]).buffer);
        return 200;
      }
    },
    fileStore: fs1.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller1.setSettings({
    provider: 'local',
    environmentId: 'env-1',
    model: 'kokoro',
    voice: 'v1',
    speed: 1.5,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller1.speak('msg-err', 'Error test.', { client: http1.client, speedAppliedByProvider: false });
  await sleep(20);
  assert.equal(controller1.getSnapshot().phase, 'error');
  assert.equal(fs1.openFds.size, 0, 'fd closed on Tier 2B error');
  assert.equal(fs1.files.size, 0, 'temp file unlinked on Tier 2B error');
  controller1.dispose();

  // 2) Cancellation mid-download closes write fd and unlinks partial temp file.
  const fs2 = createFakeFileStore();
  let resumeDownload;
  const controller2 = new RC.ReadAloudController({
    avPlayer: createFakeAvPlayerAdapter().adapter,
    downloader: {
      async downloadStream(req) {
        req.onChunk(new Uint8Array([1, 2]).buffer);
        await new Promise((resolve) => {
          resumeDownload = resolve;
          req.signal.onAbort(() => resolve());
        });
        return 200;
      }
    },
    fileStore: fs2.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller2.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'm',
    voice: 'v',
    speed: 1.25,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  const pendingSpeak = controller2.speak('msg-cancel', 'Cancel during download.', {
    client: createFakeHttpClient({ token: 'tok-cancel' }).client,
    speedAppliedByProvider: false
  });
  await sleep(15);
  assert.equal(fs2.files.size, 1, 'partial temp file exists while downloading');
  controller2.stop();
  resumeDownload?.();
  await pendingSpeak;
  await settle();
  assert.equal(controller2.getSnapshot().phase, 'idle');
  assert.equal(fs2.openFds.size, 0, 'write fd closed on cancel');
  assert.equal(fs2.files.size, 0, 'partial temp file unlinked on cancel');
  controller2.dispose();

  // 3) Non-200 HTTP download unlinks temp file and transitions to error.
  const fsHttpErr = createFakeFileStore();
  const controllerHttpErr = new RC.ReadAloudController({
    avPlayer: createFakeAvPlayerAdapter().adapter,
    downloader: {
      async downloadStream(req) {
        req.onChunk(new Uint8Array([1, 2]).buffer);
        return 502;
      }
    },
    fileStore: fsHttpErr.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controllerHttpErr.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'm',
    voice: 'v',
    speed: 1.25,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controllerHttpErr.speak('msg-502', 'Server error download.', {
    client: createFakeHttpClient({ token: 'tok-502' }).client,
    speedAppliedByProvider: false
  });
  await settle();
  assert.equal(controllerHttpErr.getSnapshot().phase, 'error');
  assert.match(controllerHttpErr.getSnapshot().error, /502/);
  assert.equal(fsHttpErr.openFds.size, 0, 'write fd closed on non-200');
  assert.equal(fsHttpErr.files.size, 0, 'temp file unlinked on non-200');
  controllerHttpErr.dispose();

  // 4) sweepOrphanTempFiles removes owned ra-*.mp3 files and preserves unrelated files.
  const fs3 = createFakeFileStore();
  fs3.seedFile('/data/cache/read-aloud/ra-old-1.mp3', [1, 2, 3]);
  fs3.seedFile('/data/cache/read-aloud/ra-old_2.mp3', [4, 5]);
  fs3.seedFile('/data/cache/read-aloud/keep-other.txt', [6, 7]);
  const removed = RC.sweepOrphanTempFiles('/data/cache', fs3.adapter);
  assert.equal(removed, 2);
  assert.equal(fs3.files.has('/data/cache/read-aloud/ra-old-1.mp3'), false);
  assert.equal(fs3.files.has('/data/cache/read-aloud/ra-old_2.mp3'), false);
  assert.equal(fs3.files.has('/data/cache/read-aloud/keep-other.txt'), true);
});

// --- 6. Direct Proxy Policy Verification on Real Default Downloader ---

test('default MediaHttpAudioDownloader applies withDirectProxyPolicy (bypasses proxy on LAN, keeps default on public)', async () => {
  const seenOptions = [];
  globalThis.__readAloudMockHttp = async (url, options, listeners) => {
    seenOptions.push({ url, options });
    listeners.dataReceive?.(new Uint8Array([0x11, 0x22, 0x33]).buffer);
    return 200;
  };
  try {
    const fs = createFakeFileStore();
    const av = createFakeAvPlayerAdapter();
    const controller = new RC.ReadAloudController({
      avPlayer: av.adapter,
      fileStore: fs.adapter,
      cacheDir: '/data/cache',
      timingsPollDelayMs: 5
    });
    controller.setSettings({
      provider: 'local',
      environmentId: 'env-1',
      model: 'local-1',
      voice: 'v',
      speed: 1.25,
      language: 'auto',
      skipCodeBlocks: true,
      backgroundPlayback: true
    });

    await controller.speak('msg-lan', 'LAN host download.', {
      client: createFakeHttpClient({ base: 'http://192.168.1.20:3773', token: 'lan-tok' }).client,
      speedAppliedByProvider: false
    });
    await sleep(20);
    assert.equal(seenOptions.length, 1);
    assert.equal(seenOptions[0].options.usingProxy, false, 'LAN host must bypass system proxy');
    controller.stop();
    await settle();

    await controller.speak('msg-pub', 'Public host download.', {
      client: createFakeHttpClient({ base: 'https://cloud.example.com', token: 'pub-tok' }).client,
      speedAppliedByProvider: false
    });
    await sleep(20);
    assert.equal(seenOptions.length, 2);
    assert.equal(seenOptions[1].options.usingProxy, undefined, 'public host must keep default proxy');
    controller.stop();
    await settle();
    controller.dispose();
  } finally {
    delete globalThis.__readAloudMockHttp;
  }
});

// --- 7. Audio Focus Hook, Background Policy, Generation Isolation, Structured Errors ---

test('audio focus hook fires on speak/resume and stopForVoiceInput stops playback & cleans temp file', async () => {
  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  let hookCalls = 0;
  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    downloader: {
      async downloadStream(req) {
        req.onChunk(new Uint8Array([7, 7, 7]).buffer);
        return 200;
      }
    },
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller.setOnStartHook(() => { hookCalls += 1; });
  controller.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'm',
    voice: 'v',
    speed: 1.25,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  await controller.speak('msg-focus', 'Focus check.', {
    client: createFakeHttpClient({ token: 'focus-tok' }).client,
    speedAppliedByProvider: false
  });
  await sleep(20);
  assert.equal(hookCalls, 1);
  assert.equal(fs.files.size, 1);

  controller.pause();
  await settle();
  await controller.resume();
  await settle();
  assert.equal(hookCalls, 2, 'resume also invokes onStartHook');

  controller.stopForVoiceInput();
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(fs.openFds.size, 0);
  assert.equal(fs.files.size, 0);
  controller.dispose();
});

test('setForeground(false) respects backgroundPlayback setting and cleans Tier 2B temp file when disallowed', async () => {
  const tts = createFakeSystemTts();
  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  const controller = new RC.ReadAloudController({
    systemTts: tts.adapter,
    avPlayer: av.adapter,
    downloader: {
      async downloadStream(req) {
        req.onChunk(new Uint8Array([1, 2, 3]).buffer);
        return 200;
      }
    },
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });

  // backgroundPlayback: true -> stays playing
  controller.setSettings({
    provider: 'system',
    environmentId: null,
    model: '',
    voice: '',
    speed: 1,
    language: 'zh-CN',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller.speak('msg-bg-1', '后台继续朗读。');
  controller.setForeground(false);
  assert.equal(controller.getSnapshot().phase, 'playing');

  // backgroundPlayback: false -> Tier 1 pauses cleanly
  controller.setSettings({
    provider: 'system',
    environmentId: null,
    model: '',
    voice: '',
    speed: 1,
    language: 'zh-CN',
    skipCodeBlocks: true,
    backgroundPlayback: false
  });
  controller.setForeground(true);
  controller.setForeground(false);
  assert.equal(controller.getSnapshot().phase, 'paused');

  // backgroundPlayback: false -> Tier 2B stops and cleans temp file
  controller.setForeground(true);
  controller.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'm',
    voice: 'v',
    speed: 1.25,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: false
  });
  await controller.speak('msg-bg-2', 'Background stop cleanup.', {
    client: createFakeHttpClient({ token: 'bg-tok' }).client,
    speedAppliedByProvider: false
  });
  await sleep(20);
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(fs.files.size, 1);

  controller.setForeground(false);
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(fs.openFds.size, 0);
  assert.equal(fs.files.size, 0);
  controller.dispose();
});

test('generation isolation ignores stale synthesis/timings responses and formats EnvironmentHttpError reasons', async () => {
  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  let resolveStaleStream;
  let resolveStaleTimings;
  let streamCall = 0;

  const httpMock = createFakeHttpClient({
    handler: async (path) => {
      if (path.endsWith('/stream')) {
        streamCall += 1;
        if (streamCall === 1) {
          return await new Promise((resolve) => { resolveStaleStream = () => resolve({ token: 'stale-tok' }); });
        }
        if (streamCall === 2) {
          return { token: 'fresh-tok' };
        }
        throw new VP.EnvironmentHttpError(422, 'SpeechSynthesisError', 'rejected-key', 'bad key', '{}', 'xai');
      }
      if (path === '/api/voice/synthesis/timings') {
        return await new Promise((resolve) => {
          resolveStaleTimings = () => resolve({
            words: [{ start: 0, end: 4, startSeconds: 0.1, endSeconds: 0.5 }],
            done: true,
            durationSeconds: 9.9
          });
        });
      }
      throw new Error('unexpected ' + path);
    }
  });

  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'grok-tts',
    voice: 'eve',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  // Start call 1, stop before it resolves, then resolve stale response -> must be ignored.
  const firstSpeak = controller.speak('msg-stale', 'Stale text.', {
    client: httpMock.client,
    speedAppliedByProvider: true
  });
  await settle();
  controller.stop();
  resolveStaleStream();
  await firstSpeak;
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(av.instances.length, 0, 'stale synthesis response must never create AVPlayer');

  // Start call 2, stop before timings resolves, then resolve stale timings -> must be ignored.
  await controller.speak('msg-fresh', 'Fresh text.', {
    client: httpMock.client,
    speedAppliedByProvider: true
  });
  await settle();
  assert.equal(av.instances.length, 1);
  controller.stop();
  await settle();
  resolveStaleTimings();
  await settle();
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(controller.getSnapshot().durationSeconds, 0);
  assert.equal(controller.getWords().length, 0);

  // Call 3 fails with structured EnvironmentHttpError -> localized Chinese message.
  await controller.speak('msg-rejected', 'Key rejected.', {
    client: httpMock.client,
    speedAppliedByProvider: true
  });
  assert.equal(controller.getSnapshot().phase, 'error');
  assert.equal(controller.getSnapshot().error, RA.formatSpeechSynthesisError('xai', 'rejected-key'));

  // Stale AVPlayer callbacks from call 2 must never mutate call 3's state.
  av.instances[0].callbacks.onTimeUpdate(500);
  av.instances[0].callbacks.onStateChange('playing');
  av.instances[0].callbacks.onStateChange('completed');
  assert.equal(controller.getSnapshot().phase, 'error');
  assert.equal(controller.getSnapshot().messageId, 'msg-rejected');
  controller.dispose();
});

// --- 8. Round 2 Regressions: H1 (Voice Focus), B1 (Synthesis Catalog & Speed), D2 (Temp File FD Isolation) ---

test('H1 regression: ReadAloud preserves transcribing/post_processing voice input, blocks while mic active, and skips hooks on empty text', async () => {
  const voiceSrc = (await readFile(new URL('../entry/src/main/ets/protocol/Voice.ts', import.meta.url), 'utf8'));
  const Voice = await import(data(compile(voiceSrc)));
  assert.equal(Voice.isVoiceMicrophoneActive('idle'), false);
  assert.equal(Voice.isVoiceMicrophoneActive('error'), false);
  assert.equal(Voice.isVoiceMicrophoneActive('preparing'), true);
  assert.equal(Voice.isVoiceMicrophoneActive('recording'), true);
  assert.equal(Voice.isVoiceMicrophoneActive('transcribing'), false);
  assert.equal(Voice.isVoiceMicrophoneActive('post_processing'), false);

  const tts = createFakeSystemTts();
  const controller = new RC.ReadAloudController({ systemTts: tts.adapter, idleCleanupTimeoutMs: 5000 });
  controller.setSettings({
    provider: 'system',
    environmentId: null,
    model: '',
    voice: '',
    speed: 1,
    language: 'zh-CN',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  let voicePhase = 'transcribing';
  let cancelCalls = 0;
  let guardCalls = 0;
  let startHookCalls = 0;
  controller.setCanStartHook(() => {
    guardCalls += 1;
    return Voice.isVoiceMicrophoneActive(voicePhase) ? '正在语音输入，请先结束录音后再朗读' : '';
  });
  controller.setOnStartHook(() => {
    startHookCalls += 1;
  });

  // 1) Code-only markdown with skipCodeBlocks=true -> fails BEFORE calling canStartHook or onStartHook
  voicePhase = 'recording';
  await controller.speak('msg-empty', '```ts\nconst onlyCode = 1;\n```');
  assert.equal(controller.getSnapshot().phase, 'error');
  assert.equal(controller.getSnapshot().error, '没有可朗读的文本内容');
  assert.equal(guardCalls, 0, 'empty spoken text must fail before invoking focus guard');
  assert.equal(startHookCalls, 0);
  assert.equal(cancelCalls, 0);

  // 2) While preparing or recording -> Read Aloud is refused without cancelling voice input or starting TTS
  for (const activeMicPhase of ['preparing', 'recording']) {
    voicePhase = activeMicPhase;
    await controller.speak('msg-mic', '你好世界。');
    assert.equal(controller.getSnapshot().phase, 'error');
    assert.match(controller.getSnapshot().error, /正在语音输入/);
    assert.equal(tts.calls.length, 0, `must not start TTS during ${activeMicPhase}`);
    assert.equal(cancelCalls, 0);
    assert.equal(startHookCalls, 0);
  }

  // 3) During transcribing and post_processing -> Read Aloud starts cleanly WITHOUT cancelling voice session
  for (const bgVoicePhase of ['transcribing', 'post_processing']) {
    voicePhase = bgVoicePhase;
    await controller.speak('msg-' + bgVoicePhase, '这是一段正常朗读内容。');
    assert.equal(controller.getSnapshot().phase, 'playing', `must allow Read Aloud during ${bgVoicePhase}`);
    assert.equal(cancelCalls, 0, `must never cancel voice input during ${bgVoicePhase}`);
  }

  // 4) Pause, enter recording, attempt resume -> stays paused with error, does NOT call TTS or cancel voice
  controller.pause();
  assert.equal(controller.getSnapshot().phase, 'paused');
  const speaksBefore = tts.calls.filter((c) => c.op === 'speak').length;
  voicePhase = 'recording';
  await controller.resume();
  assert.equal(controller.getSnapshot().phase, 'paused');
  assert.match(controller.getSnapshot().error, /正在语音输入/);
  assert.equal(tts.calls.filter((c) => c.op === 'speak').length, speaksBefore);

  // Once recording finishes -> enters transcribing -> resume succeeds cleanly
  voicePhase = 'transcribing';
  await controller.resume();
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(controller.getSnapshot().error, '');
  assert.equal(tts.calls.filter((c) => c.op === 'speak').length, speaksBefore + 1);
  controller.dispose();

  // 5) Static wiring check on Index.ets: uses setCanStartHook + isVoiceMicrophoneActive, never cancels voiceSession on readAloud start
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.match(indexSrc, /readAloudController\.setCanStartHook\([\s\S]{0,220}isVoiceMicrophoneActive\(/);
  assert.ok(indexSrc.includes('readAloudController.setCanStartHook(undefined);'));
  assert.doesNotMatch(indexSrc, /readAloudController\.setOnStartHook\([\s\S]{0,160}voiceSession\.cancel/);
});

test('B1 regression: OpenRouter resolves default model from catalog (never sends empty model) and xAI avoids double speed', async () => {
  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  const downloadedUrls = [];
  const downloader = {
    async downloadStream(req) {
      downloadedUrls.push(req.url);
      req.onChunk(new Uint8Array([0x49, 0x44, 0x33, 0x10]).buffer);
      return 200;
    }
  };

  let orModelsFetches = 0;
  let xaiModelsFetches = 0;
  let localModelsFetches = 0;
  const httpEnv1 = createFakeHttpClient({
    base: 'https://env1.example.com',
    environmentId: 'env-1',
    handler: async (path, method, body) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        assert.equal(method, 'GET');
        orModelsFetches += 1;
        return {
          defaultModel: 'openai/gpt-audio-mini',
          apiKeyProvider: 'openrouter',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: false,
          models: [
            { id: 'openai/gpt-audio-mini', name: 'GPT Audio Mini', voices: ['alloy', 'nova'] }
          ]
        };
      }
      if (path === '/api/voice/synthesis/openrouter/stream') {
        assert.equal(method, 'POST');
        assert.equal(body.model, 'openai/gpt-audio-mini', 'OpenRouter MUST send non-empty resolved model');
        return { token: 'or-tok-1' };
      }
      if (path === '/api/voice/synthesis/xai/models') {
        assert.equal(method, 'GET');
        xaiModelsFetches += 1;
        return {
          defaultModel: 'grok-tts',
          apiKeyProvider: 'xai',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: true,
          models: [
            { id: 'grok-tts', name: 'Grok TTS', voices: ['eve', 'rex'] }
          ]
        };
      }
      if (path === '/api/voice/synthesis/xai/stream') {
        assert.equal(method, 'POST');
        assert.equal(body.model, 'grok-tts');
        assert.equal(body.speed, 1.5);
        return { token: 'xai-tok-1' };
      }
      if (path === '/api/voice/synthesis/local/models') {
        assert.equal(method, 'GET');
        localModelsFetches += 1;
        return {
          defaultModel: 'kokoro-fast',
          apiKeyProvider: null,
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: true,
          models: [
            { id: 'kokoro-fast', name: 'Kokoro Fast', voices: ['af'], speedAppliedByProvider: false }
          ]
        };
      }
      if (path === '/api/voice/synthesis/local/stream') {
        assert.equal(body.model, 'kokoro-fast');
        return { token: 'local-tok-1' };
      }
      if (path === '/api/voice/synthesis/timings') {
        return { words: [], done: true, durationSeconds: 1.0 };
      }
      throw new Error('unexpected ' + path);
    }
  });

  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    downloader,
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });

  // 1) OpenRouter with default empty model -> fetches catalog, resolves defaultModel, sends non-empty model
  controller.setSettings({
    provider: 'openrouter',
    environmentId: 'env-1',
    model: '',
    voice: '',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller.speak('msg-or-1', 'Hello from OpenRouter.', { client: httpEnv1.client });
  await sleep(20);
  assert.equal(orModelsFetches, 1);
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(controller.getSnapshot().tier, 'stream');

  // Second speak on same env+provider reuses cached catalog (still 1 /models fetch)
  await controller.speak('msg-or-2', 'Second OpenRouter call.', { client: httpEnv1.client });
  await sleep(20);
  assert.equal(orModelsFetches, 1);
  controller.stop();
  await settle();

  // 2) xAI at 1.5x speed -> fetches xAI catalog (speedAppliedByProvider: true), plays at 1.0x Tier 2A (NO double speed!)
  controller.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: '',
    voice: 'alloy', // stale voice from OpenRouter -> must be cleared cleanly against xAI catalog
    speed: 1.5,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller.speak('msg-xai-1', 'Hello from xAI at 1.5x.', { client: httpEnv1.client });
  await sleep(20);
  assert.equal(xaiModelsFetches, 1);
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(controller.getSnapshot().tier, 'stream', 'xAI server-applied speed must NOT force client file speed-up');
  const xaiStreamCall = httpEnv1.calls.find((c) => c.path === '/api/voice/synthesis/xai/stream');
  assert.equal(xaiStreamCall.body.model, 'grok-tts');
  assert.equal(xaiStreamCall.body.voice, '', 'incompatible voice from previous provider must be cleared');
  assert.equal(xaiStreamCall.body.speed, 1.5);
  assert.deepEqual(av.instances[av.instances.length - 1].speeds, [], 'AVPlayer must NOT apply a second 1.5x speed multiplier');
  controller.stop();
  await settle();

  // 3) Local model with per-model speedAppliedByProvider: false overrides catalog default true -> client applies 1.5x via Tier 2B
  controller.setSettings({
    provider: 'local',
    environmentId: 'env-1',
    model: '',
    voice: '',
    speed: 1.5,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller.speak('msg-local-1', 'Local per-model speed override.', { client: httpEnv1.client });
  await sleep(20);
  assert.equal(localModelsFetches, 1);
  assert.equal(controller.getSnapshot().tier, 'file');
  assert.deepEqual(av.instances[av.instances.length - 1].speeds, [1.5]);
  controller.stop();
  await settle();

  // 4) OpenRouter on a second environment whose catalog has error / no models -> fails cleanly with ZERO /stream POSTs
  const httpEnv2 = createFakeHttpClient({
    base: 'https://env2.example.com',
    environmentId: 'env-2',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        return {
          defaultModel: '',
          apiKeyProvider: 'openrouter',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: false,
          error: 'Add your OpenRouter API key in Settings → Voice.',
          models: []
        };
      }
      throw new Error('must not reach ' + path);
    }
  });
  controller.setSettings({
    provider: 'openrouter',
    environmentId: 'env-2',
    model: '',
    voice: '',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller.speak('msg-or-empty', 'Should fail before stream.', { client: httpEnv2.client });
  assert.equal(controller.getSnapshot().phase, 'error');
  assert.match(controller.getSnapshot().error, /OpenRouter API key/);
  assert.equal(
    httpEnv2.calls.filter((c) => c.path.endsWith('/stream')).length,
    0,
    'must NEVER POST /stream with empty model on OpenRouter'
  );
  controller.dispose();
});

test('B1 production settings wiring: VoiceSettingsPanel loads synthesis catalog, clears stale model across providers, and updates controller', async () => {
  const panelSrc = await readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8');
  assert.ok(panelSrc.includes('selectReadAloudProvider('));
  assert.ok(panelSrc.includes('selectReadAloudModel('));
  assert.ok(panelSrc.includes('selectReadAloudVoice('));
  assert.ok(panelSrc.includes('readAloudController.fetchCatalog('));

  const start = panelSrc.indexOf('  private defaultReadAloudEnvironment(');
  const end = panelSrc.indexOf('  @Builder\n  GrantedEnvironmentSection');
  assert.ok(start > 0 && end > start, 'locate VoiceSettingsPanel Read Aloud methods slice');
  const methodsSlice = panelSrc.slice(start, end);

  const controller = new RC.ReadAloudController({
    avPlayer: createFakeAvPlayerAdapter().adapter,
    fileStore: createFakeFileStore().adapter,
    cacheDir: '/data/cache'
  });
  controller.setSettings({
    provider: 'xai',
    environmentId: 'env-1',
    model: 'grok-tts',
    voice: 'eve',
    speed: 1.5,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  const PanelKlass = new Function(
    'readAloudController',
    'asSpeechSynthesisProvider',
    'isSpeechSynthesisProvider',
    'resolveSynthesisModel',
    'resolveSynthesisVoice',
    'VoiceAbortController',
    'VoiceCancelledError',
    compile('return class { ' + methodsSlice + ' }')
  )(
    controller,
    RA.asSpeechSynthesisProvider,
    RA.isSpeechSynthesisProvider,
    RA.resolveSynthesisModel,
    RA.resolveSynthesisVoice,
    VP.VoiceAbortController,
    VP.VoiceCancelledError
  );

  const env1 = { localId: 'loc-1', environmentId: 'env-1', label: 'Mac Studio', enabled: true };
  const conn1 = createFakeHttpClient({
    base: 'https://env1.example.com',
    environmentId: 'env-1',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        return {
          defaultModel: 'openai/gpt-audio-mini',
          apiKeyProvider: 'openrouter',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: false,
          models: [
            { id: 'openai/gpt-audio-mini', name: 'GPT Audio Mini', voices: ['alloy', 'nova'] },
            { id: 'google/gemini-tts', name: 'Gemini TTS', voices: ['kore'] }
          ]
        };
      }
      throw new Error('unexpected ' + path);
    }
  });

  const panel = Object.assign(new PanelKlass(), {
    alive: true,
    activeLocalId: 'loc-1',
    readAloudSettings: controller.getSettings(),
    readAloudModelExpanded: false,
    readAloudVoiceExpanded: false,
    readAloudCatalogLoading: false,
    readAloudCatalog: null,
    readAloudCatalogError: '',
    readAloudCatalogRev: 0,
    readAloudCatalogAbort: undefined,
    readAloudCatalogKey: '',
    visibleEnvironments: () => [env1],
    entryByLocalId: (id) => (id === 'loc-1' ? env1 : undefined),
    grantedEntry: () => undefined,
    clientForEntry: (entry) => (entry && entry.localId === 'loc-1' ? conn1.client : undefined)
  });

  panel.selectReadAloudProvider('openrouter');
  assert.equal(controller.getSettings().model, '', 'switching provider clears stale xAI model immediately');
  assert.equal(controller.getSettings().voice, '', 'switching provider clears stale xAI voice immediately');
  await settle();
  await settle();

  assert.equal(panel.readAloudCatalogLoading, false);
  assert.equal(panel.readAloudCatalogError, '');
  assert.equal(controller.getSettings().model, 'openai/gpt-audio-mini');
  assert.ok(controller.getCatalogFor('env-1', 'https://env1.example.com', 'openrouter'));

  panel.selectReadAloudModel('google/gemini-tts');
  assert.equal(controller.getSettings().model, 'google/gemini-tts');
  panel.selectReadAloudVoice('kore');
  assert.equal(controller.getSettings().voice, 'kore');
  controller.dispose();
});

test('R3 High 1 (B1): bound ReadAloud environment never silently drifts to another host when offline, and non-empty models + error blocks synthesis', async () => {
  const panelSrc = await readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8');
  const start = panelSrc.indexOf('  private defaultReadAloudEnvironment(');
  const end = panelSrc.indexOf('  @Builder\n  GrantedEnvironmentSection');
  const methodsSlice = panelSrc.slice(start, end);

  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  const controller = new RC.ReadAloudController({ avPlayer: av.adapter, fileStore: fs.adapter, cacheDir: '/data/cache' });

  const PanelKlass = new Function(
    'readAloudController',
    'asSpeechSynthesisProvider',
    'isSpeechSynthesisProvider',
    'resolveSynthesisModel',
    'resolveSynthesisVoice',
    'VoiceAbortController',
    'VoiceCancelledError',
    compile('return class { ' + methodsSlice + ' }')
  )(
    controller,
    RA.asSpeechSynthesisProvider,
    RA.isSpeechSynthesisProvider,
    RA.resolveSynthesisModel,
    RA.resolveSynthesisVoice,
    VP.VoiceAbortController,
    VP.VoiceCancelledError
  );

  const envA = { localId: 'loc-a', environmentId: 'env-a', label: 'Host A', enabled: true };
  const envB = { localId: 'loc-b', environmentId: 'env-b', label: 'Host B', enabled: true };
  const connA = createFakeHttpClient({
    base: 'https://host-a.example.com',
    environmentId: 'env-a',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        return {
          defaultModel: 'openai/gpt-audio-mini',
          apiKeyProvider: 'openrouter',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: false,
          models: [{ id: 'openai/gpt-audio-mini', name: 'GPT Audio Mini', voices: ['alloy'] }]
        };
      }
      if (path === '/api/voice/synthesis/openrouter/stream') return { token: 'tok-a' };
      if (path === '/api/voice/synthesis/timings') return { words: [], done: true, durationSeconds: 1 };
      throw new Error('unexpected A ' + path);
    }
  });
  const connB = createFakeHttpClient({
    base: 'https://host-b.example.com',
    environmentId: 'env-b',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        return {
          defaultModel: 'b/model',
          apiKeyProvider: 'openrouter',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: false,
          models: [{ id: 'b/model', name: 'B Model', voices: ['v'] }]
        };
      }
      if (path === '/api/voice/synthesis/openrouter/stream') return { token: 'tok-b' };
      if (path === '/api/voice/synthesis/timings') return { words: [], done: true, durationSeconds: 1 };
      throw new Error('unexpected B ' + path);
    }
  });

  const panel = Object.assign(new PanelKlass(), {
    alive: true,
    activeLocalId: 'loc-a',
    readAloudSettings: controller.getSettings(),
    readAloudEnvExpanded: false,
    readAloudModelExpanded: false,
    readAloudVoiceExpanded: false,
    readAloudCatalogLoading: false,
    readAloudCatalog: null,
    readAloudCatalogError: '',
    readAloudCatalogRev: 0,
    readAloudCatalogAbort: undefined,
    readAloudCatalogKey: '',
    visibleEnvironments: () => [envA, envB],
    entryByLocalId: (id) => (id === 'loc-a' ? envA : (id === 'loc-b' ? envB : undefined)),
    grantedEntry: () => undefined,
    clientForEntry: (entry) => {
      if (!entry) return undefined;
      const c = entry.localId === 'loc-a' ? connA.client : connB.client;
      return c.ready ? c : undefined;
    }
  });

  // 1) Select OpenRouter while Host A is active -> binds strictly to env-a
  panel.selectReadAloudProvider('openrouter');
  await settle();
  await settle();
  assert.equal(controller.getSettings().environmentId, 'env-a');
  assert.equal(controller.getSettings().model, 'openai/gpt-audio-mini');

  // 2) Host A goes offline while Host B stays connected (and even becomes activeLocalId)
  connA.client.ready = false;
  panel.activeLocalId = 'loc-b';
  panel.syncReadAloudCatalogOnStateChange();
  await settle();
  await settle();
  assert.equal(controller.getSettings().environmentId, 'env-a', 'offline bound env must NEVER drift to Host B');
  assert.equal(connB.calls.length, 0, 'Host B must receive 0 catalog requests while bound to Host A');
  assert.match(panel.readAloudCatalogError, /Host A.*未连接/);

  // 3) Verify real Index.resolveReadAloudClient method returns undefined (never Host B) when bound env-a is offline
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  const idxStart = indexSrc.indexOf('  private resolveReadAloudClient(');
  const idxEnd = indexSrc.indexOf('  private readMessageAloud(');
  assert.ok(idxStart > 0 && idxEnd > idxStart);
  const ResolveHost = new Function('client', compile('return class { ' + indexSrc.slice(idxStart, idxEnd) + ' }'))(connB.client);
  const host = Object.assign(new ResolveHost(), {
    ready: true,
    registry: () => ({
      directory: { entries: [envA, envB] },
      clients: new Map([['loc-a', connA.client], ['loc-b', connB.client]])
    })
  });
  assert.equal(host.resolveReadAloudClient('env-a'), undefined, 'Index must NEVER silently fall back to Host B');

  // 4) Host A reconnects -> still bound to env-a; speak goes to A (1) and B (0)
  connA.client.ready = true;
  panel.syncReadAloudCatalogOnStateChange();
  await settle();
  const resolvedAfterReconnect = host.resolveReadAloudClient('env-a');
  assert.equal(resolvedAfterReconnect, connA.client);
  await controller.speak('msg-env-a', 'Private message for A.', { client: resolvedAfterReconnect });
  await sleep(20);
  assert.equal(connA.calls.filter((c) => c.path.endsWith('/stream')).length, 1);
  assert.equal(connB.calls.filter((c) => c.path.endsWith('/stream')).length, 0);
  controller.stop();
  await settle();

  // 5) Explicit user selection of Host B updates binding cleanly
  panel.selectReadAloudEnvironment('env-b');
  await settle();
  await settle();
  assert.equal(controller.getSettings().environmentId, 'env-b');
  assert.equal(controller.getSettings().model, 'b/model');

  // 6) Local catalog returning BOTH non-empty models AND non-empty error must refuse synthesis with 0 /stream calls
  const localErrHttp = createFakeHttpClient({
    base: 'https://host-local.example.com',
    environmentId: 'env-local',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/local/models') {
        return {
          defaultModel: 'kokoro',
          apiKeyProvider: null,
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: true,
          error: 'Local synthesis runtime unavailable on this host.',
          models: [{ id: 'kokoro', name: 'Kokoro', voices: ['af'] }]
        };
      }
      throw new Error('must not reach ' + path);
    }
  });
  controller.setSettings({
    provider: 'local',
    environmentId: 'env-local',
    model: 'kokoro',
    voice: '',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  await controller.speak('msg-local-err', 'Should fail on catalog error.', { client: localErrHttp.client });
  assert.equal(controller.getSnapshot().phase, 'error');
  assert.match(controller.getSnapshot().error, /Local synthesis runtime unavailable/);
  assert.equal(localErrHttp.calls.filter((c) => c.path.endsWith('/stream')).length, 0);
  controller.dispose();
});

test('R4 High 1: explicit selectReadAloudEnvironment stops in-flight catalog load and multi-span playback on old host with 0 further /stream sends', async () => {
  const panelSrc = await readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8');
  const start = panelSrc.indexOf('  private defaultReadAloudEnvironment(');
  const end = panelSrc.indexOf('  @Builder\n  GrantedEnvironmentSection');
  const methodsSlice = panelSrc.slice(start, end);

  const av = createFakeAvPlayerAdapter();
  const fs = createFakeFileStore();
  const controller = new RC.ReadAloudController({
    avPlayer: av.adapter,
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });

  const PanelKlass = new Function(
    'readAloudController',
    'asSpeechSynthesisProvider',
    'isSpeechSynthesisProvider',
    'resolveSynthesisModel',
    'resolveSynthesisVoice',
    'VoiceAbortController',
    'VoiceCancelledError',
    compile('return class { ' + methodsSlice + ' }')
  )(
    controller,
    RA.asSpeechSynthesisProvider,
    RA.isSpeechSynthesisProvider,
    RA.resolveSynthesisModel,
    RA.resolveSynthesisVoice,
    VP.VoiceAbortController,
    VP.VoiceCancelledError
  );

  let resolveCatalogA;
  const catalogPayloadA = {
    defaultModel: 'a/tts-model',
    apiKeyProvider: 'openrouter',
    supportsModelSelection: true,
    supportsVoiceSelection: true,
    speedAppliedByProvider: false,
    models: [{ id: 'a/tts-model', name: 'A TTS', voices: ['v1'] }]
  };
  let deferCatalogA = true;

  const envAOffline = { localId: 'loc-a-direct', environmentId: 'env-a', label: 'Host A Direct', enabled: true };
  const envAOnline = { localId: 'loc-a-cloud', environmentId: 'env-a', label: 'Host A Cloud', enabled: true };
  const envB = { localId: 'loc-b', environmentId: 'env-b', label: 'Host B', enabled: true };

  const connA = createFakeHttpClient({
    base: 'https://host-a.example.com',
    environmentId: 'env-a',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        if (deferCatalogA) {
          return await new Promise((resolve) => { resolveCatalogA = () => resolve(catalogPayloadA); });
        }
        return catalogPayloadA;
      }
      if (path === '/api/voice/synthesis/openrouter/stream') return { token: 'tok-a-' + String(connA.calls.length) };
      if (path === '/api/voice/synthesis/timings') return { words: [], done: true, durationSeconds: 1 };
      throw new Error('unexpected A ' + path);
    }
  });
  const connB = createFakeHttpClient({
    base: 'https://host-b.example.com',
    environmentId: 'env-b',
    handler: async (path) => {
      if (path === '/api/voice/synthesis/openrouter/models') {
        return {
          defaultModel: 'b/tts-model',
          apiKeyProvider: 'openrouter',
          supportsModelSelection: true,
          supportsVoiceSelection: true,
          speedAppliedByProvider: false,
          models: [{ id: 'b/tts-model', name: 'B TTS', voices: ['v2'] }]
        };
      }
      if (path === '/api/voice/synthesis/openrouter/stream') return { token: 'tok-b-' + String(connB.calls.length) };
      if (path === '/api/voice/synthesis/timings') return { words: [], done: true, durationSeconds: 1 };
      throw new Error('unexpected B ' + path);
    }
  });

  const panel = Object.assign(new PanelKlass(), {
    alive: true,
    activeLocalId: 'loc-a-cloud',
    readAloudSettings: controller.getSettings(),
    readAloudEnvExpanded: false,
    readAloudModelExpanded: false,
    readAloudVoiceExpanded: false,
    readAloudCatalogLoading: false,
    readAloudCatalog: null,
    readAloudCatalogError: '',
    readAloudCatalogRev: 0,
    readAloudCatalogAbort: undefined,
    readAloudCatalogKey: '',
    // envAOffline precedes envAOnline for the same environmentId='env-a'
    visibleEnvironments: () => [envAOffline, envAOnline, envB],
    entryByLocalId: (id) => [envAOffline, envAOnline, envB].find((e) => e.localId === id),
    grantedEntry: () => undefined,
    clientForEntry: (entry) => {
      if (!entry) return undefined;
      if (entry.localId === 'loc-a-direct') return undefined; // offline route
      if (entry.localId === 'loc-a-cloud') return connA.client;
      if (entry.localId === 'loc-b') return connB.client;
      return undefined;
    }
  });

  // Bonus: dual-route same environmentId prefers online route in settings label & target resolution
  controller.setSettings({
    provider: 'openrouter',
    environmentId: 'env-a',
    model: '',
    voice: '',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });
  panel.readAloudSettings = controller.getSettings();
  assert.equal(panel.readAloudTargetEntry().localId, 'loc-a-cloud');
  assert.equal(panel.readAloudEnvironmentLabel(), 'Host A Cloud');

  // Scenario 1: Host A is loading catalog -> switch to Host B WITHOUT calling controller.stop() manually
  const pendingSpeakA = controller.speak('msg-loading-a', 'Secret text on A.', { client: connA.client });
  await settle();
  assert.equal(controller.getSnapshot().phase, 'loading');
  assert.ok(resolveCatalogA, 'Host A catalog request is in flight');

  panel.selectReadAloudEnvironment('env-b');
  assert.equal(controller.getSnapshot().phase, 'idle', 'switching environment stops active loading immediately');
  resolveCatalogA();
  await pendingSpeakA;
  await settle();
  assert.equal(
    connA.calls.filter((c) => c.path.endsWith('/stream')).length,
    0,
    'late catalog return on Host A MUST send 0 /stream requests after switching to Host B'
  );

  // Scenario 2: Multi-span (>32,000 chars) playback on Host A -> switch to Host B during span 0 -> span 1 MUST NOT be sent to A
  deferCatalogA = false;
  panel.selectReadAloudEnvironment('env-a');
  await settle();
  await settle();
  const longText = ('Hello world sentence. '.repeat(1600)) + '\n' + ('Second segment body. '.repeat(200));
  assert.ok(longText.length > RA.SPEECH_SYNTHESIS_MAX_TEXT);
  await controller.speak('msg-multispan-a', longText, { client: connA.client });
  await sleep(25);
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(controller.getSnapshot().sentenceCount >= 2, true);
  const aStreamBeforeSwitch = connA.calls.filter((c) => c.path.endsWith('/stream')).length;
  assert.equal(aStreamBeforeSwitch, 1);

  const playerSpan0 = av.instances[av.instances.length - 1];
  // User explicitly switches Read Aloud environment to Host B (NO manual controller.stop())
  panel.selectReadAloudEnvironment('env-b');
  assert.equal(controller.getSnapshot().phase, 'idle');
  assert.equal(playerSpan0.released, 1);

  // Even if span 0 emits a late completed event, Host A MUST receive 0 additional /stream requests
  playerSpan0.callbacks.onStateChange('completed');
  await sleep(25);
  assert.equal(
    connA.calls.filter((c) => c.path.endsWith('/stream')).length,
    aStreamBeforeSwitch,
    'Host A MUST receive 0 second-span /stream requests after switching to Host B'
  );

  // Subsequent speak runs cleanly on Host B
  await controller.speak('msg-on-b', 'Now reading on Host B.', { client: connB.client });
  await sleep(25);
  assert.equal(controller.getSnapshot().phase, 'playing');
  assert.equal(connB.calls.filter((c) => c.path.endsWith('/stream')).length, 1);
  assert.equal(connA.calls.filter((c) => c.path.endsWith('/stream')).length, aStreamBeforeSwitch);

  controller.dispose();
});

test('D2 regression: delayed AVPlayer release never closes or unlinks temp file owned by newer playback', async () => {
  let resolveFirstRelease;
  const instances = [];
  const avAdapter = {
    async create(callbacks) {
      const idx = instances.length;
      const inst = {
        idx,
        callbacks,
        fdSrc: null,
        setUrl() {},
        setFdSrc(fd, offset, length) {
          this.fdSrc = { fd, offset, length };
          queueMicrotask(() => callbacks.onStateChange('initialized'));
        },
        async prepare() {
          queueMicrotask(() => callbacks.onStateChange('prepared'));
        },
        async play() {
          queueMicrotask(() => callbacks.onStateChange('playing'));
        },
        async pause() {},
        async stop() {},
        setSpeed() {},
        release() {
          if (idx === 0) {
            return new Promise((resolve) => { resolveFirstRelease = resolve; });
          }
          return Promise.resolve();
        }
      };
      instances.push(inst);
      return inst;
    }
  };

  const fs = createFakeFileStore();
  const downloader = {
    async downloadStream(req) {
      req.onChunk(new Uint8Array([1, 2, 3, 4]).buffer);
      return 200;
    }
  };
  const httpMock = createFakeHttpClient({ token: 'tok-fd-race' });
  const controller = new RC.ReadAloudController({
    avPlayer: avAdapter,
    downloader,
    fileStore: fs.adapter,
    cacheDir: '/data/cache',
    timingsPollDelayMs: 5
  });
  controller.setSettings({
    provider: 'openrouter',
    environmentId: 'env-1',
    model: 'or-tts',
    voice: 'alloy',
    speed: 1.25,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  });

  await controller.speak('msg-race-1', 'First playback.', { client: httpMock.client, speedAppliedByProvider: false });
  await sleep(20);
  const firstFd = instances[0].fdSrc.fd;
  assert.equal(fs.openFds.has(firstFd), true);

  // Trigger completion of playback 1 (starts async release of player 0), then immediately start playback 2 before release 0 resolves
  instances[0].callbacks.onStateChange('completed');
  await settle();
  await controller.speak('msg-race-2', 'Second playback.', { client: httpMock.client, speedAppliedByProvider: false });
  await sleep(20);
  const secondFd = instances[1].fdSrc.fd;
  assert.equal(fs.openFds.has(secondFd), true);

  // Now delayed release of player 0 completes -> must close ONLY firstFd, NEVER secondFd!
  resolveFirstRelease();
  await settle();
  await settle();
  assert.equal(fs.openFds.has(firstFd), false, 'old fd must be closed');
  assert.equal(fs.openFds.has(secondFd), true, 'new playback fd must remain open');
  assert.equal(fs.files.size, 1, 'new playback temp file must remain intact');

  controller.dispose();
  await settle();
  assert.equal(fs.openFds.size, 0);
  assert.equal(fs.files.size, 0);
});
