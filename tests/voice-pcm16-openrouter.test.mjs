import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, voiceProtocolUrl } from './load-core.mjs';

const VP = await import(voiceProtocolUrl);
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;

async function loadTransporters(mockKey) {
  globalThis[mockKey] = {
    webSocket: { createWebSocket: () => { throw new Error('inject createSocket'); } }
  };
  const transSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceTransporters.ets', import.meta.url), 'utf8'))
    .replace("import { webSocket } from '@kit.NetworkKit';", `const { webSocket } = globalThis[${JSON.stringify(mockKey)}];`)
    .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
    .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
    .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl));
  return import(data(compile(transSource) + '\n//' + Math.random()));
}

test('VoiceProtocol PCM16 batch framing sets PCM16_FLAG, halves audio bytes, round-trips through decodeSpeechPcmRequestRaw, and raises max options to 300000', () => {
  assert.equal(VP.VOICE_SPEECH_MAX_OPTIONS_BYTES, 300000);
  assert.equal(VP.VOICE_PCM16_FLAG, 0x80000000);
  assert.equal(VP.VOICE_STREAM_PCM16_MAX_CHUNK_BYTES, 32000);

  const options = {
    speechLanguage: 'zh',
    speechTranslateToEnglish: false,
    speechCustomWords: [{ term: 'Antigravity', aliases: ['反重力'] }],
    speechHints: ['🧪PCM16'],
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true
  };
  const metaBytes = VP.encodeUtf8(JSON.stringify(options));
  assert.notEqual((4 + metaBytes.byteLength) % 4, 0, 'exercise unaligned metadata length');

  // 6 S16LE samples split across odd-sized chunks (3 + 5 + 4 = 12 bytes, even total)
  const samples = [-32768, -12345, -1, 0, 12345, 32767];
  const rawBuf = new ArrayBuffer(samples.length * 2);
  const rawView = new DataView(rawBuf);
  samples.forEach((s, idx) => rawView.setInt16(idx * 2, s, true));
  const full = new Uint8Array(rawBuf);
  const chunks = [full.slice(0, 3), full.slice(3, 8), full.slice(8)];

  // PCM16 mode
  const pcm16Buf = VP.encodeS16ChunksToSpeechPcmRequest(chunks, options, true);
  assert.equal(pcm16Buf.byteLength, 4 + metaBytes.byteLength + full.byteLength);
  const pcm16Header = new DataView(pcm16Buf).getUint32(0, true);
  assert.equal(pcm16Header, metaBytes.byteLength + 0x80000000);
  assert.ok(pcm16Header >= 0x80000000);

  // Round-trip through decodeSpeechPcmRequestRaw
  const decodedPcm16 = VP.decodeSpeechPcmRequestRaw(new Uint8Array(pcm16Buf));
  assert.equal(decodedPcm16.encoding, 'pcm16');
  assert.deepEqual(JSON.parse(decodedPcm16.optionsJson), options);
  assert.equal(decodedPcm16.audio.byteLength, full.byteLength);
  assert.deepEqual([...decodedPcm16.audio], [...full]);

  // Float32 mode (default = false) stays 100% backward compatible and is 2x audio payload size
  const float32DefaultBuf = VP.encodeS16ChunksToSpeechPcmRequest(chunks, options);
  const float32ExplicitBuf = VP.encodeS16ChunksToSpeechPcmRequest(chunks, options, false);
  assert.equal(float32DefaultBuf.byteLength, 4 + metaBytes.byteLength + samples.length * 4);
  assert.deepEqual([...new Uint8Array(float32DefaultBuf)], [...new Uint8Array(float32ExplicitBuf)]);
  assert.equal(
    (pcm16Buf.byteLength - 4 - metaBytes.byteLength) * 2,
    float32DefaultBuf.byteLength - 4 - metaBytes.byteLength
  );

  const decodedFloat32 = VP.decodeSpeechPcmRequestRaw(new Uint8Array(float32DefaultBuf));
  assert.equal(decodedFloat32.encoding, 'float32');
  assert.deepEqual(JSON.parse(decodedFloat32.optionsJson), options);
  assert.equal(decodedFloat32.audio.byteLength, samples.length * 4);

  // Large options (> 128000 and <= 300000) succeed under new 300000 cap
  const largeOptions = {
    ...VP.defaultSpeechTranscriptionOptions(),
    speechCustomWords: Array.from({ length: 100 }, (_, i) => ({
      term: `term-${i}-` + 'x'.repeat(1400),
      aliases: []
    }))
  };
  const largeMetaLen = VP.encodeUtf8(JSON.stringify(largeOptions)).byteLength;
  assert.ok(largeMetaLen > 128000 && largeMetaLen <= 300000, `expected 128k < ${largeMetaLen} <= 300k`);
  const largeFramed = VP.encodeS16ChunksToSpeechPcmRequest([new Uint8Array([0, 0, 1, 0])], largeOptions, true);
  const decodedLarge = VP.decodeSpeechPcmRequestRaw(new Uint8Array(largeFramed));
  assert.equal(decodedLarge.encoding, 'pcm16');
  assert.equal(JSON.parse(decodedLarge.optionsJson).speechCustomWords.length, 100);
});

test('encodeS16ChunksToSpeechPcmRequest and decodeSpeechPcmRequestRaw validate invalid inputs cleanly', () => {
  const opts = VP.defaultSpeechTranscriptionOptions();

  // Odd total byte length rejected in PCM16 mode
  assert.throws(
    () => VP.encodeS16ChunksToSpeechPcmRequest([new Uint8Array([1, 2, 3])], opts, true),
    /偶数/
  );
  // Empty audio rejected
  assert.throws(
    () => VP.encodeS16ChunksToSpeechPcmRequest([], opts, true),
    /为空/
  );
  // Audio exceeding 300s (VOICE_MAX_S16_BYTES) rejected in PCM16 mode
  assert.throws(
    () => VP.encodeS16ChunksToSpeechPcmRequest([new Uint8Array(VP.VOICE_MAX_S16_BYTES + 2)], opts, true),
    /上限/
  );
  // Options > 300000 bytes rejected
  const hugeOpts = {
    ...opts,
    speechHints: ['a'.repeat(300001)]
  };
  assert.throws(
    () => VP.encodeS16ChunksToSpeechPcmRequest([new Uint8Array([0, 0])], hugeOpts, true),
    /超出上限/
  );

  // decodeSpeechPcmRequestRaw error cases
  assert.throws(() => VP.decodeSpeechPcmRequestRaw(new Uint8Array(3)), /Missing speech options/);

  // Length exceeding 300000
  const overMax = new Uint8Array(12);
  new DataView(overMax.buffer).setUint32(0, 300001 + 0x80000000, true);
  assert.throws(() => VP.decodeSpeechPcmRequestRaw(overMax), /Invalid speech options length/);

  // 4 + length >= body.byteLength (zero audio bytes)
  const noAudio = new Uint8Array(6);
  new DataView(noAudio.buffer).setUint32(0, 2 + 0x80000000, true);
  noAudio.set(VP.encodeUtf8('{}'), 4);
  assert.throws(() => VP.decodeSpeechPcmRequestRaw(noAudio), /Invalid speech options length/);

  // PCM16 with odd audio byteLength
  const oddAudio = new Uint8Array(9);
  new DataView(oddAudio.buffer).setUint32(0, 2 + 0x80000000, true);
  oddAudio.set(VP.encodeUtf8('{}'), 4);
  oddAudio.set([1, 2, 3], 6);
  assert.throws(() => VP.decodeSpeechPcmRequestRaw(oddAudio), /Invalid 16-bit PCM audio length/);

  // Invalid UTF-8 metadata rejected strictly
  const badUtf8 = new Uint8Array(8);
  new DataView(badUtf8.buffer).setUint32(0, 2 + 0x80000000, true);
  badUtf8.set([0xc0, 0xaf], 4); // overlong '/'
  badUtf8.set([0, 0], 6);
  assert.throws(() => VP.decodeSpeechPcmRequestRaw(badUtf8), /Invalid UTF-8/);
});

test('transcribeHostBatch and transcribeCloudBatch negotiate PCM16 when client.supports("voicePcm16") is true and Float32 when false', async () => {
  const mockKey = '__mockVoiceTransBatch';
  try {
    const T = await loadTransporters(mockKey);
    const options = VP.defaultSpeechTranscriptionOptions();
    const s16 = new Uint8Array([0x00, 0x40, 0x00, 0xc0, 0xff, 0x7f, 0x00, 0x80]); // 4 samples = 8 bytes

    const recordUpload = (supportsPcm16) => {
      const seen = [];
      const client = {
        supports(cap) { return cap === 'voicePcm16' ? supportsPcm16 : false; },
        async httpBinary(path, body, contentType) {
          // Copy body before finally zeroes it!
          seen.push({ path, contentType, copy: new Uint8Array(body.slice(0)), liveRef: body });
          return { text: supportsPcm16 ? 'pcm16-ok' : 'float32-ok' };
        }
      };
      return { client, seen };
    };

    // Host batch: voicePcm16 = true
    const hostPcm16 = recordUpload(true);
    assert.equal(await T.transcribeHostBatch(hostPcm16.client, [s16], options, () => true), 'pcm16-ok');
    assert.equal(hostPcm16.seen[0].path, '/api/voice/transcribe');
    const decodedHostPcm16 = VP.decodeSpeechPcmRequestRaw(hostPcm16.seen[0].copy);
    assert.equal(decodedHostPcm16.encoding, 'pcm16');
    assert.deepEqual([...decodedHostPcm16.audio], [...s16]);
    assert.ok(new Uint8Array(hostPcm16.seen[0].liveRef).every((b) => b === 0), 'body zeroed in finally');

    // Host batch: voicePcm16 = false
    const hostFloat32 = recordUpload(false);
    assert.equal(await T.transcribeHostBatch(hostFloat32.client, [s16], options, () => true), 'float32-ok');
    const decodedHostF32 = VP.decodeSpeechPcmRequestRaw(hostFloat32.seen[0].copy);
    assert.equal(decodedHostF32.encoding, 'float32');
    assert.equal(decodedHostF32.audio.byteLength, 16);

    // Cloud batch: voicePcm16 = true
    const cloudPcm16 = recordUpload(true);
    assert.equal(
      await T.transcribeCloudBatch(cloudPcm16.client, 'openrouter', 'openai/whisper-large-v3-turbo', [s16], options, () => true),
      'pcm16-ok'
    );
    assert.equal(
      cloudPcm16.seen[0].path,
      '/api/voice/cloud/openrouter/transcribe?model=openai%2Fwhisper-large-v3-turbo'
    );
    const decodedCloudPcm16 = VP.decodeSpeechPcmRequestRaw(cloudPcm16.seen[0].copy);
    assert.equal(decodedCloudPcm16.encoding, 'pcm16');
    assert.deepEqual([...decodedCloudPcm16.audio], [...s16]);

    // Cloud batch: voicePcm16 = false
    const cloudFloat32 = recordUpload(false);
    assert.equal(
      await T.transcribeCloudBatch(cloudFloat32.client, 'openai', undefined, [s16], options, () => true),
      'float32-ok'
    );
    const decodedCloudF32 = VP.decodeSpeechPcmRequestRaw(cloudFloat32.seen[0].copy);
    assert.equal(decodedCloudF32.encoding, 'float32');
    assert.equal(decodedCloudF32.audio.byteLength, 16);
  } finally {
    delete globalThis[mockKey];
  }
});

test('EnvironmentStreamTranscriber with audioEncoding="pcm16" sends start encoding, streams raw s16le with odd carry handling, halves wire bytes, and enforces 300s & queue caps', async () => {
  const mockKey = '__mockVoiceStreamPcm16';
  try {
    const T = await loadTransporters(mockKey);

    const sentFrames = [];
    const listeners = {};
    const errors = [];
    const fakeSocket = {
      on(ev, cb) { listeners[ev] = cb; },
      async connect() { return true; },
      async send(payload) { sentFrames.push(payload); return true; },
      async close() { return true; }
    };

    const abort = new VP.VoiceAbortController();
    const stream = new T.EnvironmentStreamTranscriber({
      url: 'ws://127.0.0.1:3773/ws/voice?wsTicket=pcm16',
      options: VP.defaultSpeechTranscriptionOptions(),
      audioEncoding: 'pcm16',
      partialText: false,
      signal: abort.signal,
      canSend: () => true,
      onText: () => {},
      onError: (e) => errors.push(e),
      createSocket: () => fakeSocket
    });

    listeners.open({ code: 0 });
    await new Promise((r) => setImmediate(r));
    const startMsg = JSON.parse(sentFrames[0]);
    assert.equal(startMsg.type, 'start');
    assert.equal(startMsg.audioEncoding, 'pcm16');
    assert.equal(startMsg.partialText, false);

    // Feed odd-sized fragments: 1 byte, 3 bytes, 2 bytes -> 3 exact S16LE samples [0x11,0x22, 0x33,0x44, 0x55,0x66]
    assert.equal(stream.feedS16(new Uint8Array([0x11])), true);
    assert.equal(stream.capturedSamples(), 0);
    assert.equal(stream.feedS16(new Uint8Array([0x22, 0x33, 0x44])), true);
    assert.equal(stream.capturedSamples(), 2);
    assert.equal(stream.feedS16(new Uint8Array([0x55, 0x66])), true);
    assert.equal(stream.capturedSamples(), 3);

    // Also test 1s PCM16 chunk size cap (32,000 bytes per frame)
    const oneSecPlus = new Uint8Array(32000).fill(0x2a);
    assert.equal(stream.feedS16(oneSecPlus), true);
    assert.equal(stream.capturedSamples(), 3 + 16000);
    assert.equal(stream.queuedByteLength(), 6 + 32000);

    listeners.message({ code: 0 }, JSON.stringify({ type: 'ready' }));
    await new Promise((r) => setImmediate(r));

    // Two binary frames pumped (2-in-flight): first is exact 32000 bytes starting with our 6 carry-reassembled bytes, second is 6 trailing bytes!
    assert.equal(sentFrames.length, 3);
    assert.ok(sentFrames[1] instanceof ArrayBuffer);
    assert.ok(sentFrames[2] instanceof ArrayBuffer);
    assert.equal(sentFrames[1].byteLength, 32000);
    assert.equal(sentFrames[2].byteLength, 6);
    assert.deepEqual([...new Uint8Array(sentFrames[1]).subarray(0, 6)], [0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
    assert.equal(stream.queuedByteLength(), 0);

    const done = stream.finish();
    listeners.message({ code: 0 }, JSON.stringify({ type: 'update', revision: 1, text: null }));
    listeners.message({ code: 0 }, JSON.stringify({ type: 'update', revision: 2, text: null }));
    await new Promise((r) => setImmediate(r));
    assert.equal(JSON.parse(sentFrames[3]).type, 'finish');
    listeners.message({ code: 0 }, JSON.stringify({ type: 'finished', text: 'PCM16流式完成' }));
    assert.equal(await done, 'PCM16流式完成');
    assert.equal(errors.length, 0);

    // 300s cap in PCM16 mode
    const capAbort = new VP.VoiceAbortController();
    const capStream = new T.EnvironmentStreamTranscriber({
      url: 'wss://relay.example.test/ws/voice?wsTicket=cap',
      options: VP.defaultSpeechTranscriptionOptions(),
      audioEncoding: 'pcm16',
      signal: capAbort.signal,
      canSend: () => true,
      onText: () => {},
      onError: () => {},
      createSocket: () => ({ on() {}, async connect() { return true; }, async send() { return true; }, async close() { return true; } })
    });
    const twoHundredSec = new Uint8Array(16000 * 2 * 200);
    assert.equal(capStream.feedS16(twoHundredSec), true);
    assert.equal(capStream.feedS16(twoHundredSec), false);
    assert.equal(capStream.capturedSamples(), VP.VOICE_MAX_S16_SAMPLES);
    capStream.cancel();

    // Backpressure queue byte cap fails cleanly when exceeded
    const bpErrors = [];
    const bpAbort = new VP.VoiceAbortController();
    const bpStream = new T.EnvironmentStreamTranscriber({
      url: 'wss://relay.example.test/ws/voice?wsTicket=bp',
      options: VP.defaultSpeechTranscriptionOptions(),
      audioEncoding: 'pcm16',
      maxQueueBytes: 4000,
      signal: bpAbort.signal,
      canSend: () => true,
      onText: () => {},
      onError: (e) => bpErrors.push(e),
      createSocket: () => ({ on() {}, async connect() { return true; }, async send() { return true; }, async close() { return true; } })
    });
    assert.equal(bpStream.feedS16(new Uint8Array(3000)), true);
    assert.equal(bpStream.feedS16(new Uint8Array(2000)), false);
    assert.equal(bpErrors.length, 1);
    assert.match(bpErrors[0].message, /缓冲区已满/);
    await assert.rejects(bpStream.finish(), /缓冲区已满/);
  } finally {
    delete globalThis[mockKey];
  }
});

test('ElevenLabs CloudSpeechProvider, CloudSpeechKeys, OpenRouter Sign-In, SpeechSynthesisError, and Model Unload protocol & HTTP helpers', async () => {
  // 1. ElevenLabs provider & keys
  assert.deepEqual(VP.CLOUD_SPEECH_PROVIDERS, ['openai', 'xai', 'openrouter', 'elevenlabs']);
  assert.deepEqual(VP.CLOUD_SPEECH_TRANSCRIPTION_PROVIDERS, ['openai', 'xai', 'openrouter']);
  assert.equal(VP.isCloudSpeechProvider('elevenlabs'), true);
  assert.equal(VP.isCloudSpeechTranscriptionProvider('elevenlabs'), false);
  assert.equal(VP.cloudSpeechLabel('elevenlabs'), 'ElevenLabs');
  assert.equal(VP.cloudSpeechProviderName('elevenlabs'), 'ElevenLabs');
  assert.match(VP.cloudSpeechDisclosureText('elevenlabs', 'Studio Mac'), /ElevenLabs.*TTS/);

  assert.deepEqual(
    VP.parseCloudSpeechKeys({ openai: true, xai: false, openrouter: true, elevenlabs: true }),
    { openai: true, xai: false, openrouter: true, elevenlabs: true }
  );
  // Older servers omitting openrouter/elevenlabs preserve undefined
  const legacyKeys = VP.parseCloudSpeechKeys({ openai: false, xai: true });
  assert.equal(legacyKeys.openai, false);
  assert.equal(legacyKeys.xai, true);
  assert.equal(legacyKeys.openrouter, undefined);
  assert.equal(legacyKeys.elevenlabs, undefined);

  // VoiceDestination rejects elevenlabs (not a dictation destination)
  assert.equal(
    VP.parseVoiceDestination({ kind: 'cloud', localId: 'loc-1', environmentId: 'env-1', provider: 'elevenlabs' }),
    null
  );

  // 2. OpenRouter Sign-In parsers & errors
  assert.deepEqual(
    VP.parseOpenRouterSignIn({ authorizationUrl: 'https://openrouter.ai/auth?code_challenge=abc', state: 'st_123' }),
    { authorizationUrl: 'https://openrouter.ai/auth?code_challenge=abc', state: 'st_123' }
  );
  assert.throws(() => VP.parseOpenRouterSignIn({ authorizationUrl: 'javascript:alert(1)', state: 'st' }));
  assert.throws(() => VP.parseOpenRouterSignIn({ authorizationUrl: 'https://openrouter.ai/auth', state: '' }));

  for (const status of ['pending', 'signed-in', 'rejected', 'unavailable', 'expired']) {
    assert.deepEqual(VP.parseOpenRouterSignInStatus({ status }), { status });
  }
  assert.throws(() => VP.parseOpenRouterSignInStatus({ status: 'unknown' }));

  assert.match(VP.formatOpenRouterSignInError('expired'), /过期/);
  assert.match(VP.formatOpenRouterSignInError('rejected'), /未接受/);
  assert.match(VP.formatOpenRouterSignInError('unavailable'), /无法连接/);

  // 3. HTTP 422 OpenRouterSignInError & SpeechSynthesisError parsing
  for (const reason of ['expired', 'rejected', 'unavailable']) {
    const err = VP.parseEnvironmentHttpError(422, JSON.stringify({ _tag: 'OpenRouterSignInError', reason }));
    assert.equal(err.status, 422);
    assert.equal(err.tag, 'OpenRouterSignInError');
    assert.equal(err.reason, reason);
    assert.equal(VP.formatVoiceHttpError(err).action, 'voice-settings');
  }

  const synthKeyErr = VP.parseEnvironmentHttpError(422, JSON.stringify({
    _tag: 'SpeechSynthesisError',
    provider: 'elevenlabs',
    reason: 'missing-key'
  }));
  assert.equal(synthKeyErr.tag, 'SpeechSynthesisError');
  assert.equal(synthKeyErr.provider, 'elevenlabs');
  assert.equal(synthKeyErr.reason, 'missing-key');
  assert.match(synthKeyErr.message, /ElevenLabs/);
  assert.equal(VP.formatVoiceHttpError(synthKeyErr).action, 'voice-settings');

  const synthModelErr = VP.parseEnvironmentHttpError(422, JSON.stringify({
    _tag: 'SpeechSynthesisError',
    provider: 'local',
    reason: 'missing-model'
  }));
  assert.equal(synthModelErr.tag, 'SpeechSynthesisError');
  assert.equal(VP.formatVoiceHttpError(synthModelErr).code, 'model-missing');

  // 4. Model Unload Timeout, Load State, and Extended EnvironmentSpeechStatus
  assert.deepEqual(VP.SPEECH_MODEL_UNLOAD_TIMEOUTS, [
    'never', 'immediately', 'min_2', 'min_5', 'min_10', 'min_15', 'hour_1'
  ]);
  for (const timeout of VP.SPEECH_MODEL_UNLOAD_TIMEOUTS) {
    assert.ok(VP.speechModelUnloadTimeoutLabel(timeout).length > 0);
  }
  assert.match(VP.speechModelLoadStateLabel('loaded'), /已加载/);
  assert.match(VP.speechModelLoadStateLabel('busy'), /处理中/);
  assert.match(VP.speechModelLoadStateLabel('unloaded'), /未加载/);

  const modernStatus = VP.parseEnvironmentSpeechStatus({
    supported: true,
    state: 'ready',
    modelId: 'whisper-large-v3-turbo',
    model: 'Whisper Large v3 Turbo',
    size: 809_000_000,
    supportsStreaming: true,
    supportsBufferedStreaming: false,
    supportsStreamPcm16: true,
    supportsConcurrentPreparation: true,
    supportsModelLinking: true,
    supportsTranslation: true,
    languages: ['zh', 'en'],
    supportsLanguageDetection: true,
    modelUnloadTimeout: 'min_10',
    modelLoadState: 'loaded'
  });
  assert.equal(modernStatus.supportsStreamPcm16, true);
  assert.equal(modernStatus.supportsConcurrentPreparation, true);
  assert.equal(modernStatus.supportsModelLinking, true);
  assert.equal(modernStatus.modelUnloadTimeout, 'min_10');
  assert.equal(modernStatus.modelLoadState, 'loaded');

  // Legacy server defaults
  const legacyStatus = VP.parseEnvironmentSpeechStatus({
    supported: true,
    state: 'ready',
    modelId: 'm1',
    model: 'M1',
    size: 100,
    supportsStreaming: false,
    supportsTranslation: false
  });
  assert.equal(legacyStatus.supportsStreamPcm16, false);
  assert.equal(legacyStatus.supportsConcurrentPreparation, false);
  assert.equal(legacyStatus.supportsModelLinking, false);
  assert.equal(legacyStatus.modelUnloadTimeout, 'never');
  assert.equal(legacyStatus.modelLoadState, 'unloaded');

  // Unsupported failure reason preserved
  const unsupportedStatus = VP.parseEnvironmentSpeechStatus({
    supported: false,
    reason: 'Local speech binary requires macOS 14+ or x86_64/arm64 Linux.'
  });
  assert.equal(unsupportedStatus.supported, false);
  assert.equal(unsupportedStatus.reason, 'Local speech binary requires macOS 14+ or x86_64/arm64 Linux.');
  assert.equal(unsupportedStatus.modelLoadState, 'unloaded');
  assert.equal(unsupportedStatus.modelUnloadTimeout, 'never');

  // 5. HTTP helpers in VoiceTransporters.ets
  const mockKey = '__mockVoiceTransHelpers';
  try {
    const T = await loadTransporters(mockKey);
    const calls = [];
    const client = {
      async voiceHttpJson(path, method, body) {
        calls.push({ path, method, body });
        if (path === '/api/voice/cloud/openrouter/sign-in') {
          return { authorizationUrl: 'https://openrouter.ai/auth?state=s1', state: 's1' };
        }
        if (path === '/api/voice/cloud/openrouter/sign-in/code') {
          return {};
        }
        if (path === '/api/voice/cloud/openrouter/sign-in/status') {
          return { status: 'signed-in' };
        }
        if (path === '/api/voice/models/unload') {
          return {
            supported: true, state: 'ready', modelId: 'm1', model: 'M1', size: 10,
            supportsStreaming: false, supportsTranslation: false,
            modelUnloadTimeout: 'min_5', modelLoadState: 'unloaded'
          };
        }
        if (path === '/api/voice/model-unload-timeout') {
          const parsed = JSON.parse(body);
          return {
            supported: true, state: 'ready', modelId: 'm1', model: 'M1', size: 10,
            supportsStreaming: false, supportsTranslation: false,
            modelUnloadTimeout: parsed.timeout, modelLoadState: 'loaded'
          };
        }
        throw new Error('unexpected path: ' + path);
      }
    };

    const signIn = await T.startOpenRouterSignIn(client, null);
    assert.deepEqual(signIn, { authorizationUrl: 'https://openrouter.ai/auth?state=s1', state: 's1' });
    assert.deepEqual(calls[0], {
      path: '/api/voice/cloud/openrouter/sign-in',
      method: 'POST',
      body: JSON.stringify({ callbackUrl: null })
    });

    await T.submitOpenRouterSignInCode(client, 's1', '  auth-code-99  ');
    assert.deepEqual(calls[1], {
      path: '/api/voice/cloud/openrouter/sign-in/code',
      method: 'POST',
      body: JSON.stringify({ state: 's1', code: 'auth-code-99' })
    });

    const pollRes = await T.pollOpenRouterSignInStatus(client, 's1');
    assert.deepEqual(pollRes, { status: 'signed-in' });
    assert.deepEqual(calls[2], {
      path: '/api/voice/cloud/openrouter/sign-in/status',
      method: 'POST',
      body: JSON.stringify({ state: 's1' })
    });

    const unloaded = await T.unloadVoiceModel(client);
    assert.equal(unloaded.modelLoadState, 'unloaded');
    assert.equal(calls[3].path, '/api/voice/models/unload');
    assert.equal(calls[3].method, 'POST');

    const updatedTimeout = await T.setVoiceModelUnloadTimeout(client, 'hour_1');
    assert.equal(updatedTimeout.modelUnloadTimeout, 'hour_1');
    assert.deepEqual(calls[4], {
      path: '/api/voice/model-unload-timeout',
      method: 'POST',
      body: JSON.stringify({ timeout: 'hour_1' })
    });

    // Reject invalid timeout / empty code before hitting network
    await assert.rejects(T.setVoiceModelUnloadTimeout(client, 'invalid_timeout'), /无效/);
    await assert.rejects(T.submitOpenRouterSignInCode(client, 's1', '   '), /授权码无效/);
  } finally {
    delete globalThis[mockKey];
  }
});

test('Owned ArkTS files satisfy strict ArkTS constraints and VoiceSettingsPanel wires ElevenLabs, OpenRouter Sign-In, and Model Unload UI', async () => {
  const [protoSrc, transSrc, panelSrc] = await Promise.all([
    readFile(new URL('../entry/src/main/ets/protocol/VoiceProtocol.ts', import.meta.url), 'utf8'),
    readFile(new URL('../entry/src/main/ets/services/VoiceTransporters.ets', import.meta.url), 'utf8'),
    readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8')
  ]);

  for (const [name, src] of [['VoiceProtocol.ts', protoSrc], ['VoiceTransporters.ets', transSrc], ['VoiceSettingsPanel.ets', panelSrc]]) {
    assert.doesNotMatch(src, /\bObject\.assign\b/, `${name} must not use Object.assign`);
    assert.doesNotMatch(src, /\bdelete\s+[a-zA-Z_$]/, `${name} must not use delete operator`);
    assert.doesNotMatch(src, /:\s*any\b|\bas\s+any\b/, `${name} must not use any`);
    assert.doesNotMatch(src, /@Builder\s+private\b|private\s+@Builder\b/, `${name} must not put private on @Builder`);
  }

  // Verify VoiceSettingsPanel wires all 3 new UI sections cleanly
  assert.match(panelSrc, /cloudSpeechLabel\('elevenlabs'\)/);
  assert.match(panelSrc, /OpenRouterSignInSection/);
  assert.match(panelSrc, /startOpenRouterSignIn/);
  assert.match(panelSrc, /submitOpenRouterSignInCode/);
  assert.match(panelSrc, /pollOpenRouterSignInStatus/);
  assert.match(panelSrc, /SPEECH_MODEL_UNLOAD_TIMEOUTS/);
  assert.match(panelSrc, /unloadVoiceModel/);
  assert.match(panelSrc, /setVoiceModelUnloadTimeout/);
  assert.match(panelSrc, /hostStatus\.modelLoadState === 'loaded'/);
  assert.match(panelSrc, /宿主机本地语音不可用/);
});
