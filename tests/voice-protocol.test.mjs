import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { compile, data, voiceProtocolUrl } from './load-core.mjs';
import {
  VOICE_METERING_INTERVAL_MS,
  VOICE_NOISE_FLOOR_DECIBELS,
  VOICE_RECORDING_MAX_SECONDS,
  VOICE_REMOTE_RECORDING_MAX_SECONDS,
  VOICE_WAVEFORM_SAMPLE_COUNT,
  computePcm16Decibels,
  createIdleVoiceState,
  createInitialVoiceSessionSnapshot,
  createSilentWaveform,
  formatVoiceElapsed,
  isComposerDraftEmpty,
  isVoiceSessionActive,
  normalizeVoiceInputDecibels,
  parseVoiceOwnerKey,
  pushWaveformLevel,
  resolveComposerVoiceSlotLayout,
  resolveTranscriptCommit,
  resolveVoiceComposerPresentation,
  shouldShowFloatingVoicePill,
  voiceInputBlocksSubmission
} from '../entry/src/main/ets/protocol/Voice.ts';

const VP = await import(voiceProtocolUrl);
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const voiceTsSource = await readFile(new URL('../entry/src/main/ets/protocol/Voice.ts', import.meta.url), 'utf8');
const voiceProtocolTsSource = await readFile(new URL('../entry/src/main/ets/protocol/VoiceProtocol.ts', import.meta.url), 'utf8');
const sessionSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceSession.ets', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?from '.*';\n/gm, '')
  .replace(/export const voiceSession[\s\S]*$/, '')
  .replace(/^export /gm, '');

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

function makeDraft(overrides = {}) {
  return {
    ownerKey: 'env1\nT:t1',
    text: 'hello world',
    selection: { start: 6, end: 11 },
    ...overrides
  };
}

test('Voice.ts stays dependency-free, enum-free, and avoids Unicode property regex escapes', () => {
  assert.doesNotMatch(voiceTsSource, /^\s*import\s/m);
  assert.doesNotMatch(voiceTsSource, /\b(?:enum|namespace)\b/);
  assert.doesNotMatch(voiceTsSource, /\\p\{/);
});

test('resolveTranscriptCommit handles empty draft, selection replacement, and CJK/Latin spacing boundaries', () => {
  const empty = makeDraft({ text: '', selection: { start: 0, end: 0 } });
  assert.deepEqual(resolveTranscriptCommit(empty, empty, '  你好世界  ', 'zh-CN'), {
    kind: 'commit',
    text: '你好世界',
    selection: { start: 4, end: 4 }
  });

  // Selection replacement
  const selected = makeDraft({ text: 'Fix 🧪 then $review please', selection: { start: 12, end: 19 } });
  assert.deepEqual(resolveTranscriptCommit(selected, selected, 'use mobile skill', 'en-US'), {
    kind: 'commit',
    text: 'Fix 🧪 then use mobile skill please',
    selection: { start: 28, end: 28 }
  });

  // Script boundary rules (explicit BMP ranges)
  const cases = [
    ['Hello', 'world', 'auto', 'Hello world'],
    ['Hello', '世界', 'auto', 'Hello世界'],
    ['你好', '世界', 'auto', '你好世界'],
    ['你好', 'world', 'auto', '你好world'],
    ['你好', '世界', 'zh-CN', '你好世界'],
    ['Hello', 'API', 'zh-CN', 'Hello API'],
    ['Hello', '接口', 'zh-CN', 'Hello接口'],
    ['查看', 'API', 'zh-CN', '查看API'],
    ['Hello ', 'world', 'en-US', 'Hello world'],
    ['Änderungen', 'Weitere', 'de_DE', 'Weitere Änderungen', 0],
    ['코드를', '검토해 주세요', 'ko_KR', '코드를 검토해 주세요'],
    ['修正キャッシュ', 'テストも', 'ja-JP', '修正キャッシュテストも']
  ];
  for (const [text, spoken, locale, expected, caret] of cases) {
    const pos = caret ?? text.length;
    const snap = makeDraft({ text, selection: { start: pos, end: pos } });
    const res = resolveTranscriptCommit(snap, snap, spoken, locale);
    assert.equal(res.kind, 'commit', `${text} + ${spoken} (${locale})`);
    assert.equal(res.text, expected, `${text} + ${spoken} (${locale})`);
  }

  // Blank or stale draft
  assert.deepEqual(resolveTranscriptCommit(empty, empty, '   ', 'zh-CN'), { kind: 'empty' });
  assert.deepEqual(resolveTranscriptCommit(empty, null, 'hi', 'zh-CN'), { kind: 'stale' });
  assert.deepEqual(resolveTranscriptCommit(empty, makeDraft({ ownerKey: 'other' }), 'hi', 'zh-CN'), { kind: 'stale' });
});

test('resolveTranscriptCommit maps concurrent edits and never splits UTF-16 surrogate pairs', () => {
  // Concurrent edits at/inside/before/repeating selection preserve user text
  const concurrentCases = [
    [{ start: 6, end: 11 }, 'hello [cite]world', 'hello [cite]world new text'],
    [{ start: 6, end: 11 }, 'hello wo[cite]rld', 'hello wo[cite]rld new text'],
    [{ start: 6, end: 6 }, 'hello [cite] world', 'hello [cite] new text world'],
    [{ start: 0, end: 5 }, 'hello there hello world', 'hello there hello new text world'],
    [{ start: 0, end: 5 }, 'hello hello world', 'hello hello new text world']
  ];
  for (const [selection, currentText, expected] of concurrentCases) {
    const captured = makeDraft({ text: 'hello world', selection });
    const result = resolveTranscriptCommit(captured, makeDraft({ text: currentText }), 'new text', 'en-US');
    assert.equal(result.kind, 'commit');
    assert.equal(result.text, expected);
  }

  // Emoji sharing high surrogate (🔔 U+1F514 = D83D DD14, 🤔 U+1F914 = D83E DD14; 😀 D83D DE00 vs 😁 D83D DE01)
  const bell = makeDraft({ text: '🔔', selection: { start: 0, end: 0 } });
  const thinkRes = resolveTranscriptCommit(bell, makeDraft({ text: '🤔', selection: { start: 0, end: 0 } }), 'hello', 'en-US');
  assert.equal(thinkRes.kind, 'commit');
  assert.equal(thinkRes.text, '🤔hello');

  const smile = makeDraft({ text: '前😀后', selection: { start: 3, end: 3 } });
  const grinRes = resolveTranscriptCommit(smile, makeDraft({ text: '前😁后', selection: { start: 0, end: 0 } }), '补充', 'zh-CN');
  assert.equal(grinRes.kind, 'commit');
  assert.equal(grinRes.text, '前😁补充后');

  // Mid-surrogate selection boundary snapped safely without splitting emoji
  const midEmoji = makeDraft({ text: '😀测试', selection: { start: 1, end: 1 } });
  const snapped = resolveTranscriptCommit(midEmoji, midEmoji, '好', 'zh-CN');
  assert.equal(snapped.kind, 'commit');
  assert.equal(snapped.text, '😀好测试');
});

test('computePcm16Decibels, normalizeVoiceInputDecibels, and 64-slot waveform behave accurately', () => {
  assert.equal(computePcm16Decibels(new Uint8Array(0)), VOICE_NOISE_FLOOR_DECIBELS);
  assert.equal(computePcm16Decibels(new Uint8Array(640)), VOICE_NOISE_FLOOR_DECIBELS);
  assert.equal(normalizeVoiceInputDecibels(undefined), 0);
  assert.equal(normalizeVoiceInputDecibels(VOICE_NOISE_FLOOR_DECIBELS), 0);
  assert.equal(normalizeVoiceInputDecibels(-80), 0);
  assert.equal(normalizeVoiceInputDecibels(0), 1);
  assert.equal(normalizeVoiceInputDecibels(5), 1);

  // Build full-scale S16LE signal with non-zero byteOffset to verify DataView offset handling
  const backing = new ArrayBuffer(128);
  const fullView = new DataView(backing, 6, 64);
  for (let i = 0; i < 32; i++) fullView.setInt16(i * 2, i % 2 === 0 ? 32767 : -32768, true);
  const fullBytes = new Uint8Array(backing, 6, 64);
  const fullDb = computePcm16Decibels(fullBytes);
  assert.ok(fullDb > -0.1 && fullDb <= 0, `expected ~0dB, got ${fullDb}`);
  assert.ok(normalizeVoiceInputDecibels(fullDb) > 0.99);

  // Mid-amplitude signal (-12dB ~ amplitude 0.25)
  const midBuf = new ArrayBuffer(64);
  const midView = new DataView(midBuf);
  for (let i = 0; i < 32; i++) midView.setInt16(i * 2, 8192, true);
  const midDb = computePcm16Decibels(new Uint8Array(midBuf));
  const midLevel = normalizeVoiceInputDecibels(midDb);
  assert.ok(midDb < -11 && midDb > -13, `expected ~-12dB, got ${midDb}`);
  assert.ok(midLevel > 0.4 && midLevel < 0.6, `expected mid level, got ${midLevel}`);

  // 64-slot waveform buffer
  const silent = createSilentWaveform();
  assert.equal(silent.length, VOICE_WAVEFORM_SAMPLE_COUNT);
  assert.ok(silent.every((v) => v === 0));
  const next = pushWaveformLevel(silent, 0.75);
  assert.equal(next.length, VOICE_WAVEFORM_SAMPLE_COUNT);
  assert.equal(next[VOICE_WAVEFORM_SAMPLE_COUNT - 1], 0.75);
  assert.equal(next[0], 0);
});

test('resolveVoiceComposerPresentation, composer slot layout, ownerKey parsing, and floating pill gating', () => {
  assert.equal(formatVoiceElapsed(0), '0:00');
  assert.equal(formatVoiceElapsed(5), '0:05');
  assert.equal(formatVoiceElapsed(65), '1:05');
  assert.equal(formatVoiceElapsed(-3), '0:00');

  assert.equal(resolveVoiceComposerPresentation(createIdleVoiceState(), 0).trailingAction, 'mic');
  assert.equal(resolveVoiceComposerPresentation({ phase: 'preparing', error: null, errorAction: null }, 0).confirmationEnabled, false);
  const rec = resolveVoiceComposerPresentation({ phase: 'recording', error: null, errorAction: null }, 12);
  assert.equal(rec.leadingAction, 'cancel');
  assert.equal(rec.trailingAction, 'confirm');
  assert.equal(rec.confirmationEnabled, true);
  assert.equal(rec.showsSend, false);
  assert.equal(rec.statusLabel, '正在聆听 0:12');
  const trans = resolveVoiceComposerPresentation({ phase: 'transcribing', error: null, errorAction: null }, 12);
  assert.equal(trans.confirmationEnabled, false);
  assert.equal(trans.showsSend, false);

  // Composer mic slot layout rules
  assert.equal(isComposerDraftEmpty('  ', 0, 0), true);
  assert.equal(isComposerDraftEmpty('', 1, 0), false);
  assert.equal(isComposerDraftEmpty('', 0, 1), false);

  const emptyIdle = resolveComposerVoiceSlotLayout({
    prompt: '', attachmentCount: 0, contextCount: 0, draftMode: false,
    threadRunning: false, composerExpanded: false, busy: false, unknown: false, voiceActiveOnCurrentDraft: false
  });
  assert.equal(emptyIdle.micReplacesSend, true);
  assert.equal(emptyIdle.showSendButton, false);
  assert.equal(emptyIdle.showStopButton, false);

  const emptyRunning = resolveComposerVoiceSlotLayout({
    prompt: '', attachmentCount: 0, contextCount: 0, draftMode: false,
    threadRunning: true, composerExpanded: false, busy: false, unknown: false, voiceActiveOnCurrentDraft: false
  });
  assert.equal(emptyRunning.showStopButton, true);
  assert.equal(emptyRunning.showMicButton, true);
  assert.equal(emptyRunning.micReplacesSend, false);

  const withAttachment = resolveComposerVoiceSlotLayout({
    prompt: '', attachmentCount: 1, contextCount: 0, draftMode: false,
    threadRunning: false, composerExpanded: false, busy: false, unknown: false, voiceActiveOnCurrentDraft: false
  });
  assert.equal(withAttachment.isEmptyDraft, false);
  assert.equal(withAttachment.showSendButton, true);
  assert.equal(withAttachment.showMicButton, true);
  assert.equal(withAttachment.micReplacesSend, false);

  const activeVoice = resolveComposerVoiceSlotLayout({
    prompt: 'hello', attachmentCount: 0, contextCount: 0, draftMode: false,
    threadRunning: false, composerExpanded: true, busy: false, unknown: false, voiceActiveOnCurrentDraft: true
  });
  assert.equal(activeVoice.showVoiceBar, true);
  assert.equal(activeVoice.showSendButton, false);

  const unknownEmpty = resolveComposerVoiceSlotLayout({
    prompt: '', attachmentCount: 0, contextCount: 0, draftMode: false,
    threadRunning: false, composerExpanded: false, busy: false, unknown: true, voiceActiveOnCurrentDraft: false
  });
  assert.equal(unknownEmpty.micReplacesSend, false);
  assert.equal(unknownEmpty.showSendButton, true);

  // Owner key parsing
  assert.deepEqual(parseVoiceOwnerKey('local-1\nT:thread-9'), { localId: 'local-1', kind: 'thread', id: 'thread-9' });
  assert.deepEqual(parseVoiceOwnerKey('local-1\nD:draft-2'), { localId: 'local-1', kind: 'draft', id: 'draft-2' });
  assert.equal(parseVoiceOwnerKey('local-1\nT:'), null);
  assert.equal(parseVoiceOwnerKey('invalid'), null);

  // FloatingVoicePill visibility
  const snap = createInitialVoiceSessionSnapshot();
  assert.equal(shouldShowFloatingVoicePill(snap), false);
  assert.equal(shouldShowFloatingVoicePill({
    ...snap,
    ownerKey: 'a\nT:1',
    focusedOwnerKey: 'a\nT:1',
    state: { phase: 'recording', error: null, errorAction: null }
  }), false);
  assert.equal(shouldShowFloatingVoicePill({
    ...snap,
    ownerKey: 'a\nT:1',
    focusedOwnerKey: null,
    state: { phase: 'recording', error: null, errorAction: null }
  }), true);
  assert.equal(shouldShowFloatingVoicePill({
    ...snap,
    ownerKey: 'a\nT:1',
    focusedOwnerKey: 'a\nT:2',
    state: { phase: 'error', error: '目标草稿已不存在', errorAction: 'copy', preservedTranscript: '保留内容' }
  }), true);
});

test('VoiceSession enforces single-mic mutex, keep-awake lifecycle, blocksSubmission, IME prepareStart, and preserves text on commit failure', async () => {
  const VoiceSession = createSessionClass();
  let engineUpdate;
  let finishArgs = [];
  let cancelCount = 0;
  const keepAwakeEvents = [];
  const engine = {
    async start(update) {
      engineUpdate = update;
      update({ phase: 'preparing', text: '', message: '' });
      update({ phase: 'recording', text: '', message: '' });
    },
    async finish(forBackground) {
      finishArgs.push(forBackground);
      engineUpdate({ phase: 'finishing', text: '口述内容', message: '' });
    },
    async cancel() { cancelCount++; },
    latestDecibels() { return -20; }
  };

  const session = new VoiceSession(engine);
  session.setKeepAwakeHandlers(
    (tag) => keepAwakeEvents.push('acquire:' + tag),
    (tag) => keepAwakeEvents.push('release:' + tag)
  );

  const steps = [];
  let draftText = '前面';
  let commitStatus = 'committed';
  const commits = [];
  session.setDraftHost({
    async prepareStart(ownerKey) { steps.push('prepare:' + ownerKey); },
    readDraft(ownerKey) {
      steps.push('read:' + ownerKey);
      return draftText === null ? null : { ownerKey, text: draftText, selection: { start: draftText.length, end: draftText.length } };
    },
    commitDraft(ownerKey, text, selection) {
      commits.push({ ownerKey, text, selection });
      return commitStatus;
    }
  });
  session.setPermissionRequester({
    async requestMicrophone() { return { granted: true, canAskAgain: true }; },
    async openMicrophoneSettings() { return true; }
  });

  await session.start('env\nT:1', '会话一');
  assert.deepEqual(steps, ['prepare:env\nT:1', 'read:env\nT:1']);
  assert.equal(session.getSnapshot().state.phase, 'recording');
  assert.equal(session.blocksSubmission('env\nT:1'), true);
  assert.equal(session.blocksSubmission('env\nT:2'), false);
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording']);

  // Single-mic mutex: starting another owner while recording is ignored
  await session.start('env\nT:2', '会话二');
  assert.equal(session.getSnapshot().ownerKey, 'env\nT:1');

  // Confirm -> transcribing releases keep-awake immediately
  await session.confirm();
  assert.deepEqual(finishArgs, [false]);
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording', 'release:voice-recording']);
  assert.equal(session.blocksSubmission('env\nT:1'), true);

  // Ready result commits cleanly with smart insertion
  engineUpdate({ phase: 'ready', text: '口述内容', message: '系统检测停顿已自动结束录音', autoStopped: true });
  assert.equal(commits.length, 1);
  assert.equal(commits[0].text, '前面口述内容');
  assert.equal(session.getSnapshot().state.phase, 'idle');
  assert.equal(session.getSnapshot().notice, '系统检测停顿已自动结束录音');
  assert.equal(session.blocksSubmission('env\nT:1'), false);

  // Backgrounding during recording releases keep-awake and calls finish(true)
  await session.start('env\nT:1', '会话一');
  assert.equal(session.getSnapshot().state.phase, 'recording');
  session.appMovedToBackground();
  assert.equal(finishArgs.at(-1), true);
  assert.equal(keepAwakeEvents.at(-1), 'release:voice-recording');
  assert.equal(session.getSnapshot().state.phase, 'transcribing');

  // If target draft disappeared before finish completes, transcript is preserved for copy
  draftText = null;
  engineUpdate({ phase: 'ready', text: '绝不能丢的话', message: '' });
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.errorAction, 'copy');
  assert.equal(session.getSnapshot().state.preservedTranscript, '绝不能丢的话');
  assert.equal(session.hasPreservedTranscript(), true);

  // Starting a new voice session must NOT overwrite uncopied preservedTranscript until dismissed
  session.appMovedToForeground();
  draftText = '已有内容';
  await session.start('env\nT:1', '会话一');
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.preservedTranscript, '绝不能丢的话');

  // After explicit dismiss, new recording can start and over-limit also preserves transcript for copy
  session.dismissError();
  assert.equal(session.hasPreservedTranscript(), false);
  commitStatus = 'over-limit';
  await session.start('env\nT:1', '会话一');
  engineUpdate({ phase: 'ready', text: '超长口述', message: '' });
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.errorAction, 'copy');
  assert.equal(session.getSnapshot().state.preservedTranscript, '超长口述');

  session.dispose();
  assert.ok(cancelCount >= 1);
  assert.equal(session.getSnapshot().state.phase, 'idle');
  assert.equal(session.isActive(), false);
});

test('VoiceSession isolates liveTranscript updates from top-level subscribers, preserves structured errorCode, and resets cleanly on dispose()', async () => {
  const VoiceSession = createSessionClass();
  let engineUpdate;
  const engine = {
    async start(update) {
      engineUpdate = update;
      update({ phase: 'preparing', text: '', message: '' });
      update({ phase: 'recording', text: '', message: '' });
    },
    async finish() {
      engineUpdate({ phase: 'finishing', text: '最终文本', message: '' });
    },
    async cancel() {},
    latestDecibels() { return -40; }
  };
  const session = new VoiceSession(engine);
  session.setDraftHost({
    readDraft: (ownerKey) => ({ ownerKey, text: '', selection: { start: 0, end: 0 } }),
    commitDraft: () => 'committed'
  });

  const snapshotEvents = [];
  const transcriptEvents = [];
  session.subscribe((snap) => snapshotEvents.push(snap));
  session.subscribeLiveTranscript((text) => transcriptEvents.push(text));

  await session.start('env\nT:1', '会话');
  const countAfterRecordingStart = snapshotEvents.length;

  // Partial speech updates must notify ONLY liveTranscriptListeners, never top-level Index subscribers
  engineUpdate({ phase: 'recording', text: '你', message: '' });
  engineUpdate({ phase: 'recording', text: '你好', message: '' });
  engineUpdate({ phase: 'recording', text: '你好世界', message: '' });
  assert.equal(snapshotEvents.length, countAfterRecordingStart);
  assert.deepEqual(transcriptEvents, ['你', '你好', '你好世界']);
  assert.equal(session.getLiveTranscript(), '你好世界');

  // Entering transcribing notifies top-level once; subsequent finishing text updates stay isolated
  await session.confirm();
  const countAfterConfirm = snapshotEvents.length;
  engineUpdate({ phase: 'finishing', text: '最终文本！', message: '' });
  assert.equal(snapshotEvents.length, countAfterConfirm);
  assert.equal(session.getLiveTranscript(), '最终文本！');

  // Structured errorCode flows through without depending on Chinese message substrings
  engineUpdate({ phase: 'error', text: '', message: 'audio focus lost', errorCode: 'interrupted' });
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.errorCode, 'interrupted');

  // dispose() after backgrounding while active resets snapshot to idle and restores foreground flag for next Ability lifecycle
  await session.start('env\nT:1', '会话');
  session.appMovedToBackground();
  assert.equal(session.getSnapshot().state.phase, 'transcribing');
  session.dispose();
  assert.equal(session.getSnapshot().state.phase, 'idle');
  assert.equal(session.isActive(), false);
  assert.equal(session.blocksSubmission('env\nT:1'), false);

  await session.start('env\nT:1', '重建后会话');
  assert.equal(session.getSnapshot().state.phase, 'recording');
  session.dispose();
});

// --- Phase 2a / 2b / 3 Tests ---

function upstreamDecodeSpeechPcmRequest(body) {
  // Exact byte-for-byte mirror of t3code packages/shared/src/speech.ts decodeSpeechPcmRequest
  if (body.byteLength < 4) throw new Error('Missing speech options.');
  const length = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0, true);
  if (length > 128_000 || 4 + length >= body.byteLength) {
    throw new Error('Invalid speech options length.');
  }
  const options = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(4, 4 + length)));
  return { pcm: body.subarray(4 + length), options };
}

test('VoiceProtocol avoids TextEncoder, enums, namespaces, and Unicode property escapes', () => {
  assert.doesNotMatch(voiceProtocolTsSource, /\bnew\s+TextEncoder\b/);
  assert.doesNotMatch(voiceProtocolTsSource, /\bnew\s+TextDecoder\b/);
  assert.doesNotMatch(voiceProtocolTsSource, /\b(?:enum|namespace)\b/);
  assert.doesNotMatch(voiceProtocolTsSource, /\\p\{/);
  assert.equal(VP.VOICE_CONTROL_TIMEOUT_MS, 30000);
  assert.equal(VP.VOICE_CLOUD_TRANSCRIBE_TIMEOUT_MS, 130000);
  assert.equal(VP.VOICE_ENV_INFERENCE_TIMEOUT_MS, 1800000);
  assert.equal(VP.VOICE_MODEL_DOWNLOAD_TIMEOUT_MS, 1800000);
  assert.equal(VP.VOICE_RETRY_BUFFER_TTL_MS, 600000);
  assert.equal(VP.VOICE_MAX_S16_BYTES, 9600000);
});

test('encodeUtf8 matches Buffer UTF-8 bytes across ASCII, CJK, emoji surrogate pairs, and unpaired surrogates', () => {
  for (const sample of ['', 'hello-world', '简码语音转写', '🧪代码🚀Test', 'Äöüß€日本語한국어']) {
    assert.deepEqual([...VP.encodeUtf8(sample)], [...Buffer.from(sample, 'utf8')], sample);
  }
  // Unpaired high & low surrogates encode cleanly to U+FFFD (EF BF BD)
  assert.deepEqual([...VP.encodeUtf8('\uD800')], [0xef, 0xbf, 0xbd]);
  assert.deepEqual([...VP.encodeUtf8('\uDC00')], [0xef, 0xbf, 0xbd]);
});

test('single-allocation DataView PCM framing interoperates byte-for-byte with upstream decodeSpeechPcmRequest even for non-4-byte-aligned metaLen', () => {
  const options = {
    speechLanguage: 'zh',
    speechTranslateToEnglish: false,
    speechCustomWords: [],
    speechHints: ['🧪项目'],
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true
  };
  const metaLen = VP.encodeUtf8(JSON.stringify(options)).byteLength;
  assert.notEqual((4 + metaLen) % 4, 0, 'test case specifically exercises non-4-byte-aligned PCM offset');

  // Split S16LE across multiple chunks including an odd-byte boundary
  const samples = [-32768, -16384, 0, 16384, 32767];
  const rawBuf = new ArrayBuffer(samples.length * 2);
  const rawView = new DataView(rawBuf);
  samples.forEach((s, idx) => rawView.setInt16(idx * 2, s, true));
  const full = new Uint8Array(rawBuf);
  const chunks = [full.slice(0, 3), full.slice(3, 7), full.slice(7)];

  const framed = VP.encodeS16ChunksToSpeechPcmRequest(chunks, options);
  assert.equal(framed.byteLength, 4 + metaLen + samples.length * 4);

  const decoded = upstreamDecodeSpeechPcmRequest(new Uint8Array(framed));
  assert.deepEqual(decoded.options, options);
  assert.equal(decoded.pcm.byteLength, samples.length * 4);
  const pcmView = new DataView(decoded.pcm.buffer, decoded.pcm.byteOffset, decoded.pcm.byteLength);
  const expectedFloats = samples.map((s) => Math.max(-1, Math.min(1, s / 32768)));
  for (let i = 0; i < samples.length; i++) {
    assert.ok(Math.abs(pcmView.getFloat32(i * 4, true) - expectedFloats[i]) < 1e-6);
  }
});

test('parseEnvironmentHttpError decodes 400, 403 requiredScope/requiredPermission, 413, 422 CloudSpeechError, 500 detail, and 524', () => {
  const invalidAudio = VP.parseEnvironmentHttpError(400, JSON.stringify({
    _tag: 'EnvironmentRequestInvalidError', code: 'invalid_request', reason: 'invalid_audio', traceId: 't1'
  }));
  assert.equal(invalidAudio.status, 400);
  assert.equal(invalidAudio.tag, 'EnvironmentRequestInvalidError');
  assert.equal(invalidAudio.reason, 'invalid_audio');

  const scopeErr = VP.parseEnvironmentHttpError(403, JSON.stringify({
    _tag: 'EnvironmentScopeRequiredError', code: 'insufficient_scope',
    requiredScope: 'settings:write', requiredPermission: 'providers:manage', traceId: 't2'
  }));
  assert.equal(scopeErr.status, 403);
  assert.equal(scopeErr.requiredScope, 'providers:manage');
  assert.equal(VP.formatVoiceHttpError(scopeErr).action, 'voice-settings');

  const scopeOnly = VP.parseEnvironmentHttpError(403, JSON.stringify({
    code: 'insufficient_scope', requiredScope: 'settings:write', traceId: 't3'
  }));
  assert.equal(scopeOnly.requiredScope, 'settings:write');

  for (const reason of ['missing-key', 'key-changed', 'unreadable-key', 'rejected-key', 'rate-limit', 'model-unavailable', 'unavailable']) {
    const cloudErr = VP.parseEnvironmentHttpError(422, JSON.stringify({
      _tag: 'CloudSpeechError', provider: 'openrouter', reason
    }));
    assert.equal(cloudErr.status, 422);
    assert.equal(cloudErr.tag, 'CloudSpeechError');
    assert.equal(cloudErr.provider, 'openrouter');
    assert.equal(cloudErr.reason, reason);
    assert.match(cloudErr.message, /OpenRouter/);
  }

  const internalDetail = VP.parseEnvironmentHttpError(500, JSON.stringify({
    _tag: 'EnvironmentInternalError', code: 'internal_error', reason: 'internal_error',
    detail: 'OpenCode returned invalid structured output.', traceId: 't4'
  }));
  assert.equal(internalDetail.status, 500);
  assert.equal(internalDetail.detail, 'OpenCode returned invalid structured output.');
  assert.match(internalDetail.message, /OpenCode returned invalid structured output/);

  const tooLarge = VP.parseEnvironmentHttpError(413, '');
  assert.equal(tooLarge.reason, 'invalid_audio');

  const gateway = VP.parseEnvironmentHttpError(524, 'error code: 524');
  assert.equal(gateway.tag, 'GatewayTimeout');
});

test('evaluateVoiceSendAuthorization enforces all 5 conditions synchronously and buildVoiceStreamUrl/shouldUseVoiceStreaming align with upstream', () => {
  const clientA = { id: 'a' };
  const clientB = { id: 'b' };
  const dest = { kind: 'environment', localId: 'loc-1', environmentId: 'env-1' };
  const grant = { id: 'grant-1', destination: dest };
  const binding = { grantId: 'grant-1', destination: dest, clientRef: clientA, clientGeneration: 7 };
  const validCurrent = {
    grant,
    entry: { localId: 'loc-1', environmentId: 'env-1', enabled: true, deleting: false },
    clientRef: clientA,
    clientGeneration: 7,
    clientReady: true,
    activeEnvironmentId: 'env-1'
  };
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, validCurrent), true);
  // 1. grant.id changed
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, grant: { ...grant, id: 'grant-2' } }), false);
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, grant: null }), false);
  // 2. entry missing / disabled / deleting
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, entry: undefined }), false);
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, entry: { ...validCurrent.entry, enabled: false } }), false);
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, entry: { ...validCurrent.entry, deleting: true } }), false);
  // 3. T3Client instance changed
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, clientRef: clientB }), false);
  // 4. generation changed or !ready
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, clientGeneration: 8 }), false);
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, clientReady: false }), false);
  // 5. activeEnvironmentId mismatch
  assert.equal(VP.evaluateVoiceSendAuthorization(binding, { ...validCurrent, activeEnvironmentId: 'env-other' }), false);

  // Streaming applicability & locale derivation
  const nativeModel = {
    supported: true, state: 'ready', modelId: 'm1', model: 'M1', size: 1,
    supportsStreaming: true, supportsBufferedStreaming: false, supportsTranslation: true,
    languages: ['zh', 'en'], supportsLanguageDetection: true
  };
  assert.deepEqual(VP.shouldUseVoiceStreaming(nativeModel, true, 'zh', true), { useStream: true, locale: 'zh' });
  assert.deepEqual(VP.shouldUseVoiceStreaming(nativeModel, false, 'zh', true), { useStream: false, locale: 'en' });

  const bufferedModel = {
    ...nativeModel, supportsStreaming: false, supportsBufferedStreaming: true
  };
  assert.deepEqual(VP.shouldUseVoiceStreaming(bufferedModel, false, 'zh', true), { useStream: true, locale: 'en' });
  assert.deepEqual(VP.shouldUseVoiceStreaming({ ...bufferedModel, supportsBufferedStreaming: false }, true, 'auto', false), { useStream: false, locale: 'auto' });

  // WS URL origin resolution: cloud prefers wsBaseUrl origin, direct converts http/https -> ws/wss
  assert.equal(
    VP.buildVoiceStreamUrl('https://http.example.test', 'wss://ws.relay.test/ws', 'tok+1'),
    'wss://ws.relay.test/ws/voice?wsTicket=tok%2B1'
  );
  assert.equal(
    VP.buildVoiceStreamUrl('http://192.168.1.9:3773', undefined, 'tok2'),
    'ws://192.168.1.9:3773/ws/voice?wsTicket=tok2'
  );

  // Text generation model precondition & draft context bounding
  assert.equal(VP.environmentHasTextGenerationModel({}, {}), false);
  assert.equal(VP.environmentHasTextGenerationModel(
    { providers: [{ instanceId: 'codex', enabled: true, availability: 'available', supportsTextGeneration: true }] },
    { textGenerationModelSelection: { instanceId: 'codex', model: 'gpt-5-mini' } }
  ), true);
  assert.equal(VP.environmentHasTextGenerationModel(
    { providers: [{ instanceId: 'codex', enabled: false, availability: 'available', supportsTextGeneration: true }] },
    { textGenerationModelSelection: { instanceId: 'codex', model: 'gpt-5-mini' } }
  ), false);
  assert.equal(VP.environmentHasTextGenerationModel(
    { providers: [] },
    {
      textGenerationModelSelection: { instanceId: 'tg-1', model: 'm' },
      textGenerators: { 'tg-1': { enabled: true } }
    }
  ), true);

  const big = 'a'.repeat(2000) + 'SELECT' + 'b'.repeat(2000);
  const ctx = VP.buildPostProcessingDraftContext(big, { start: 2000, end: 2006 });
  assert.equal(ctx.text.length, 1024 + 6 + 1024);
  assert.deepEqual(ctx.selection, { start: 1024, end: 1030 });
});

test('VoicePrefsStore atomically persists voice-grant.json and voice-prefs.json separately and fails closed on write error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-voice-prefs-'));
  let failWrite = false;
  let uuidSeq = 1;
  const fdMap = new Map();
  let fdSeq = 100;
  globalThis.__mockVoicePrefsKit = {
    fileIo: {
      OpenMode: { CREATE: 0o100, READ_WRITE: 0o2, TRUNC: 0o1000 },
      readTextSync(p) {
        try { return fs.readFileSync(p, 'utf8'); } catch (e) {
          if (e.code === 'ENOENT') { const err = new Error('ENOENT'); err.code = 13900002; throw err; }
          throw e;
        }
      },
      openSync(p) {
        if (failWrite) throw new Error('disk full');
        const fd = fdSeq++;
        fdMap.set(fd, fs.openSync(p, 'w+'));
        return { fd };
      },
      writeSync(fd, content) { return fs.writeSync(fdMap.get(fd), content); },
      fsyncSync(fd) { fs.fsyncSync(fdMap.get(fd)); },
      closeSync(f) { const real = fdMap.get(f.fd); if (real !== undefined) { fdMap.delete(f.fd); fs.closeSync(real); } },
      renameSync(a, b) { fs.renameSync(a, b); },
      unlinkSync(p) { fs.unlinkSync(p); }
    },
    util: { generateRandomUUID: () => `uuid-${uuidSeq++}` }
  };
  try {
    const storeSource = (await readFile(new URL('../entry/src/main/ets/storage/VoicePrefsStore.ets', import.meta.url), 'utf8'))
      .replace("import { fileIo } from '@kit.CoreFileKit';", 'const { fileIo } = globalThis.__mockVoicePrefsKit;')
      .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
      .replace("import { util } from '@kit.ArkTS';", 'const { util } = globalThis.__mockVoicePrefsKit;')
      .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl));
    const { VoicePrefsStore } = await import(data(compile(storeSource) + '\n//' + Math.random()));

    const store = new VoicePrefsStore(dir);
    store.load();
    assert.equal(store.getAudioGrant(), null);
    assert.equal(store.getCleanupGrant(), null);
    assert.equal(store.getPrefs().streamingEnabled, true);

    const grant = await store.setAudioDestination({ kind: 'environment', localId: 'loc-1', environmentId: 'env-1' });
    assert.equal(grant.id, 'uuid-1');
    const cleanupId = await store.setCleanupEnabled(true);
    assert.equal(cleanupId, 'uuid-2');
    await store.updatePrefs({ streamingEnabled: false });

    assert.ok(fs.existsSync(path.join(dir, 'voice-grant.json')));
    assert.ok(fs.existsSync(path.join(dir, 'voice-prefs.json')));

    const reloaded = new VoicePrefsStore(dir);
    reloaded.load();
    assert.deepEqual(reloaded.getAudioGrant(), grant);
    assert.equal(reloaded.getCleanupGrant(), 'uuid-2');
    assert.equal(reloaded.getPrefs().streamingEnabled, false);

    // Revoking grant + saving prefs never resurrects grant
    await reloaded.setAudioDestination(null);
    await reloaded.updatePrefs({ streamingEnabled: true });
    const afterRevoke = new VoicePrefsStore(dir);
    afterRevoke.load();
    assert.equal(afterRevoke.getAudioGrant(), null);
    assert.equal(afterRevoke.getPrefs().streamingEnabled, true);

    // Disk failure fails closed (disarms audioGrant AND clears stale disk grant so restart never resurrects it)
    await reloaded.setAudioDestination({ kind: 'environment', localId: 'loc-1', environmentId: 'env-1' });
    failWrite = true;
    await assert.rejects(reloaded.setAudioDestination({
      kind: 'cloud', localId: 'loc-1', environmentId: 'env-1', provider: 'openai'
    }));
    assert.equal(reloaded.getAudioGrant(), null);
    const afterFullDiskCrash = new VoicePrefsStore(dir);
    afterFullDiskCrash.load();
    assert.equal(afterFullDiskCrash.getAudioGrant(), null, 'P2-6: disk-full failure must unlink stale voice-grant.json');

    // Switching back to on-device (null) when disk is full also cleans disk so old host grant never returns after restart
    failWrite = false;
    await reloaded.setAudioDestination({ kind: 'environment', localId: 'loc-1', environmentId: 'env-1' });
    await reloaded.setCleanupEnabled(true);
    failWrite = true;
    await assert.rejects(reloaded.setAudioDestination(null));
    assert.equal(reloaded.getAudioGrant(), null);
    const afterRevokeDiskFull = new VoicePrefsStore(dir);
    afterRevokeDiskFull.load();
    assert.equal(afterRevokeDiskFull.getAudioGrant(), null, 'P2-6: failed switch-to-local must not resurrect host grant on restart');

    // Transient write failure (only first write fails, fallback rewrite succeeds) writes audioGrant: null while preserving cleanupGrant
    failWrite = false;
    await reloaded.setAudioDestination({ kind: 'environment', localId: 'loc-1', environmentId: 'env-1' });
    await reloaded.setCleanupEnabled(true);
    const originalOpen = globalThis.__mockVoicePrefsKit.fileIo.openSync;
    let failCount = 1;
    globalThis.__mockVoicePrefsKit.fileIo.openSync = (p) => {
      if (failCount > 0) { failCount--; throw new Error('transient EIO'); }
      return originalOpen(p);
    };
    await assert.rejects(reloaded.setAudioDestination(null), /transient EIO/);
    globalThis.__mockVoicePrefsKit.fileIo.openSync = originalOpen;
    const afterTransient = new VoicePrefsStore(dir);
    afterTransient.load();
    assert.equal(afterTransient.getAudioGrant(), null, 'P2-6: fallback rewrite persists audioGrant: null');
    assert.ok(afterTransient.getCleanupGrant(), 'P2-6: fallback rewrite preserves cleanupGrant');
  } finally {
    delete globalThis.__mockVoicePrefsKit;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EnvironmentStreamTranscriber enforces 2-in-flight async pump, exact ArrayBuffer slicing, no-proxy on LAN, settled-on-finished, and 300s sample cap', async () => {
  globalThis.__mockStreamNet = {
    http: { RequestMethod: { GET: 'GET', POST: 'POST' } },
    webSocket: { createWebSocket: () => { throw new Error('inject createSocket'); } }
  };
  try {
    const transSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceTransporters.ets', import.meta.url), 'utf8'))
      .replace("import { webSocket } from '@kit.NetworkKit';", 'const { webSocket } = globalThis.__mockStreamNet;')
      .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
      .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
      .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl));
    const { EnvironmentStreamTranscriber } = await import(data(compile(transSource) + '\n//' + Math.random()));

    const connectCalls = [];
    const sentFrames = [];
    const listeners = {};
    let closeCalled = 0;
    const fakeSocket = {
      on(ev, cb) { listeners[ev] = cb; },
      async connect(url, opts) { connectCalls.push({ url, opts }); return true; },
      async send(payload) { sentFrames.push(payload); return true; },
      async close() { closeCalled++; return true; }
    };

    const texts = [];
    const errors = [];
    const abort = new VP.VoiceAbortController();
    const stream = new EnvironmentStreamTranscriber({
      url: 'ws://192.168.1.12:3773/ws/voice?wsTicket=abc',
      options: VP.defaultSpeechTranscriptionOptions(),
      signal: abort.signal,
      canSend: () => true,
      onText: (t) => texts.push(t),
      onError: (e) => errors.push(e),
      createSocket: () => fakeSocket
    });

    await new Promise((r) => setImmediate(r));
    assert.deepEqual(connectCalls[0].opts, { proxy: 'no-proxy' });

    listeners.open({ code: 0 });
    await new Promise((r) => setImmediate(r));
    assert.equal(JSON.parse(sentFrames[0]).type, 'start');

    // Feed 3 full 1-second S16LE chunks (32,000 bytes each -> 64,000 bytes Float32LE each) before ready
    const s16OneSec = new Uint8Array(32000);
    // Use a sub-offset view to verify exact ArrayBuffer slicing
    const backing = new ArrayBuffer(32016);
    const subView = new Uint8Array(backing, 8, 32000);
    new DataView(backing, 8, 32000).setInt16(0, 16384, true);

    assert.equal(stream.feedS16(subView), true);
    assert.equal(stream.feedS16(s16OneSec), true);
    assert.equal(stream.feedS16(s16OneSec), true);
    assert.equal(sentFrames.length, 1, 'no binary frames before ready');

    listeners.message({ code: 0 }, JSON.stringify({ type: 'ready' }));
    await new Promise((r) => setImmediate(r));
    // 2-in-flight cap: only 2 binary chunks sent, 3rd stays queued
    assert.equal(sentFrames.length, 3);
    assert.ok(sentFrames[1] instanceof ArrayBuffer);
    assert.equal(sentFrames[1].byteLength, 64000);
    assert.ok(Math.abs(new DataView(sentFrames[1]).getFloat32(0, true) - 0.5) < 1e-6);

    // Calling finish() waits until queue & in-flight drain
    const finalPromise = stream.finish();
    await new Promise((r) => setImmediate(r));
    assert.equal(sentFrames.length, 3);

    // Ack chunk 1 -> chunk 3 is immediately pumped
    listeners.message({ code: 0 }, JSON.stringify({ type: 'update', revision: 1, text: { committed: '你好', tentative: '世界' } }));
    await new Promise((r) => setImmediate(r));
    assert.equal(sentFrames.length, 4);
    assert.deepEqual(texts, [{ committed: '你好', tentative: '世界' }]);

    // Ack chunk 2 & 3 -> finish frame sent
    listeners.message({ code: 0 }, JSON.stringify({ type: 'update', revision: 2, text: null }));
    listeners.message({ code: 0 }, JSON.stringify({ type: 'update', revision: 3, text: null }));
    await new Promise((r) => setImmediate(r));
    assert.equal(sentFrames.length, 5);
    assert.equal(JSON.parse(sentFrames[4]).type, 'finish');

    // Receive finished -> settled ignores subsequent close event!
    listeners.message({ code: 0 }, JSON.stringify({ type: 'finished', text: '你好世界' }));
    listeners.close({ code: 0 }, { code: 1000, reason: '' });
    assert.equal(await finalPromise, '你好世界');
    assert.equal(errors.length, 0);
    assert.equal(closeCalled, 1);

    // 300s cap verified by captured samples (even when queue was already drained)
    const capAbort = new VP.VoiceAbortController();
    const capStream = new EnvironmentStreamTranscriber({
      url: 'wss://relay.example.test/ws/voice?wsTicket=xyz',
      options: VP.defaultSpeechTranscriptionOptions(),
      signal: capAbort.signal,
      canSend: () => true,
      onText: () => {},
      onError: () => {},
      createSocket: () => ({ on() {}, async connect() { return true; }, async send() { return true; }, async close() { return true; } })
    });
    const twoHundredSec = new Uint8Array(16000 * 2 * 200);
    assert.equal(capStream.feedS16(twoHundredSec), true);
    assert.equal(capStream.feedS16(twoHundredSec), false, 'crossing 300s sample limit returns false');
    assert.equal(capStream.capturedSamples(), VP.VOICE_MAX_S16_SAMPLES);
    capStream.cancel();
  } finally {
    delete globalThis.__mockStreamNet;
  }
});

test('VoiceSession Phase 2a/2b/3: offline never falls back on-device, background/error S16 retry with 10m TTL, WS shadow fallback, cloud, and post_processing skip/detail fallback', async () => {
  const VoiceSession = createSessionClass();

  // Reusable fake capture & environment fixture
  function makeFixture() {
    let captureCallbacks = null;
    let captureStarts = 0;
    let captureReleases = 0;
    let localStarts = 0;
    const localEngine = {
      async start() { localStarts++; },
      async finish() {},
      async cancel() {},
      latestDecibels() { return -60; }
    };
    const remoteCapture = {
      async prepare(cb) { captureCallbacks = cb; },
      async start() { captureStarts++; },
      async stop() {},
      async release() { captureReleases++; },
      latestDecibels() { return -20; }
    };
    let nowMs = 1_000_000;
    let audioGrant = { id: 'g-1', destination: { kind: 'environment', localId: 'loc-host', environmentId: 'env-host' } };
    let cleanupGrant = null;
    let prefs = VP.defaultVoicePrefs();
    const entries = new Map([
      ['loc-host', { localId: 'loc-host', environmentId: 'env-host', enabled: true, deleting: false }],
      ['loc-draft', { localId: 'loc-draft', environmentId: 'env-draft', enabled: true, deleting: false }]
    ]);
    const makeClient = (envId, overrides = {}) => ({
      ready: true,
      gen: 1,
      generationValue() { return this.gen; },
      activeEnvironmentId() { return envId; },
      supports(cap) { return cap === 'voiceTranscription' || cap === 'cloudVoiceTranscription'; },
      canScope() { return true; },
      hasConfiguredTextGenerationModel() { return true; },
      async voiceHttpJson() { return {}; },
      async httpBinary() { return { text: '' }; },
      async voiceStreamUrl() { return 'ws://127.0.0.1:3773/ws/voice?wsTicket=t1'; },
      ...overrides
    });
    const clients = new Map([
      ['loc-host', makeClient('env-host')],
      ['loc-draft', makeClient('env-draft')]
    ]);
    const commits = [];
    let draftText = '前文';
    let draftAlive = true;
    const hostBatchCalls = [];
    const cloudBatchCalls = [];
    const postProcessCalls = [];
    let hostBatchImpl = async () => '宿主机转写文本';
    let cloudBatchImpl = async () => '云端转写文本';
    let postProcessImpl = async () => '润色后文本。';
    let statusImpl = async () => ({
      supported: true, state: 'ready', modelId: 'm1', model: 'Whisper', size: 100,
      supportsStreaming: false, supportsBufferedStreaming: false, supportsTranslation: false,
      languages: ['zh', 'en'], supportsLanguageDetection: true
    });
    let streamController = null;

    const session = new VoiceSession(localEngine, remoteCapture, {
      fetchStatus: (c, s) => statusImpl(c, s),
      fetchCloudKeys: async () => ({ openai: true, xai: true, openrouter: true }),
      transcribeHost: async (c, chunks, opts, canSend, sig) => {
        hostBatchCalls.push({ c, bytes: chunks.reduce((n, b) => n + b.byteLength, 0), opts, canSend: canSend() });
        return hostBatchImpl(c, chunks, opts, canSend, sig);
      },
      transcribeCloud: async (c, provider, model, chunks, opts, canSend, sig) => {
        cloudBatchCalls.push({ c, provider, model, bytes: chunks.reduce((n, b) => n + b.byteLength, 0) });
        return cloudBatchImpl(c, provider, model, chunks, opts, canSend, sig);
      },
      postProcess: async (c, transcript, draft, opts, canSend, sig) => {
        postProcessCalls.push({ c, envId: c.activeEnvironmentId(), transcript, draft, opts, canSend: canSend() });
        return postProcessImpl(c, transcript, draft, opts, canSend, sig);
      },
      openStream: (cfg) => {
        let alive = true;
        streamController = {
          cfg,
          isAlive: () => alive,
          feedS16: () => true,
          emitText: (t) => cfg.onText(t),
          drop: (err) => { alive = false; cfg.onError(err); },
          finishImpl: async () => '流式完成文本',
          finish: () => streamController.finishImpl(),
          cancel: () => { alive = false; }
        };
        return streamController;
      }
    });
    session.setClock(() => nowMs);
    session.setDraftHost({
      readDraft: (ownerKey) => draftAlive ? { ownerKey, text: draftText, selection: { start: draftText.length, end: draftText.length } } : null,
      commitDraft: (ownerKey, text, selection) => { commits.push({ ownerKey, text, selection }); draftText = text; return 'committed'; },
      draftExists: () => draftAlive
    });
    session.setPermissionRequester({
      async requestMicrophone() { return { granted: true, canAskAgain: true }; },
      async openMicrophoneSettings() { return true; }
    });
    session.setEnvironmentLookup({
      getEntry: (id) => entries.get(id),
      getClient: (id) => clients.get(id)
    });
    session.setGrantProvider({
      getAudioGrant: () => audioGrant,
      getCleanupGrant: () => cleanupGrant,
      getPrefs: () => prefs
    });

    return {
      session, clients, entries, commits, hostBatchCalls, cloudBatchCalls, postProcessCalls,
      get captureStarts() { return captureStarts; },
      get captureReleases() { return captureReleases; },
      get localStarts() { return localStarts; },
      get stream() { return streamController; },
      pushPcm(bytes = 3200) { captureCallbacks.onData(new Uint8Array(bytes).fill(7), -15); },
      advanceMs(delta) { nowMs += delta; },
      setAudioGrant(g) { audioGrant = g; session.onVoicePrefsChanged(); },
      setCleanupGrant(g) { cleanupGrant = g; session.onVoicePrefsChanged(); },
      setDraftAlive(v) { draftAlive = v; session.onEnvironmentsChanged(); },
      setHostBatchImpl(fn) { hostBatchImpl = fn; },
      setCloudBatchImpl(fn) { cloudBatchImpl = fn; },
      setPostProcessImpl(fn) { postProcessImpl = fn; },
      setStatusImpl(fn) { statusImpl = fn; }
    };
  }

  // 1. Host offline NEVER silently falls back to on-device
  {
    const fx = makeFixture();
    fx.clients.get('loc-host').ready = false;
    await fx.session.start('loc-draft\nT:1', '会话');
    assert.equal(fx.localStarts, 0);
    assert.equal(fx.captureStarts, 0);
    assert.equal(fx.session.getSnapshot().state.phase, 'error');
    assert.equal(fx.session.getSnapshot().state.errorCode, 'host-offline');
    assert.equal(fx.session.getSnapshot().state.errorAction, 'voice-settings');
    fx.session.dispose();
  }

  // 2. Host batch failure retains S16 buffer -> retry() skips mic -> commits -> clears buffer; background recording retains retry buffer; 10-min TTL wipes buffer
  {
    const fx = makeFixture();
    fx.setHostBatchImpl(async () => { throw new Error('临时网络超时'); });
    await fx.session.start('loc-draft\nT:1', '会话');
    assert.equal(fx.captureStarts, 1);
    fx.pushPcm(4000);
    await fx.session.confirm();
    assert.equal(fx.session.getSnapshot().state.phase, 'error');
    assert.equal(fx.session.getSnapshot().hasRetryBuffer, true);
    assert.equal(fx.session.hasRetainedRetryBuffer(), true);

    // Retry skips mic (captureStarts stays 1!) and succeeds
    fx.setHostBatchImpl(async () => '免重录成功');
    await fx.session.retry();
    assert.equal(fx.captureStarts, 1);
    assert.equal(fx.commits[0].text, '前文免重录成功');
    assert.equal(fx.session.hasRetainedRetryBuffer(), false);

    // Background during remote recording releases mic immediately and preserves S16 retry buffer
    await fx.session.start('loc-draft\nT:1', '会话');
    const relBeforeBg = fx.captureReleases;
    fx.pushPcm(3200);
    fx.session.appMovedToBackground();
    assert.equal(fx.captureReleases, relBeforeBg + 1);
    assert.equal(fx.session.getSnapshot().state.phase, 'error');
    assert.equal(fx.session.getSnapshot().state.errorCode, 'background-paused');
    assert.equal(fx.session.getSnapshot().hasRetryBuffer, true);

    // After 10-min TTL expires, returning to foreground wipes retry buffer
    fx.advanceMs(VP.VOICE_RETRY_BUFFER_TTL_MS + 1);
    fx.session.appMovedToForeground();
    assert.equal(fx.session.hasRetainedRetryBuffer(), false);
    assert.equal(fx.session.getSnapshot().hasRetryBuffer, false);

    // Revoking grant wipes retained retry buffer immediately
    fx.setHostBatchImpl(async () => { throw new Error('offline'); });
    await fx.session.start('loc-draft\nT:1', '会话');
    fx.pushPcm(3200);
    await fx.session.confirm();
    assert.equal(fx.session.hasRetainedRetryBuffer(), true);
    fx.setAudioGrant(null);
    assert.equal(fx.session.hasRetainedRetryBuffer(), false);
    fx.session.dispose();
  }

  // 3. Phase 2b streaming isolates liveTranscript & falls back to host batch with S16 shadow buffer on WS drop
  {
    const fx = makeFixture();
    fx.setStatusImpl(async () => ({
      supported: true, state: 'ready', modelId: 'm-stream', model: 'Stream', size: 100,
      supportsStreaming: true, supportsBufferedStreaming: false, supportsTranslation: false,
      languages: ['zh', 'en'], supportsLanguageDetection: true
    }));
    const snapEvents = [];
    const liveTexts = [];
    fx.session.subscribe((s) => snapEvents.push(s));
    fx.session.subscribeLiveTranscript((t) => liveTexts.push(t));

    await fx.session.start('loc-draft\nT:1', '会话');
    const snapsAtRec = snapEvents.length;
    fx.pushPcm(6400);
    fx.stream.emitText({ committed: '正在', tentative: '流式' });
    assert.equal(snapEvents.length, snapsAtRec, 'streaming partial updates never trigger top-level re-render');
    assert.equal(liveTexts.at(-1), '正在流式');

    // Simulate WS drop during finish() while canSend() is still valid -> auto fallback to host batch using S16 shadow buffer!
    fx.stream.finishImpl = async () => { throw new Error('WS dropped mid-finish'); };
    fx.setHostBatchImpl(async () => '影子缓冲回退成功');
    await fx.session.confirm();
    assert.equal(fx.hostBatchCalls.length, 1);
    assert.equal(fx.hostBatchCalls[0].bytes, 6400);
    assert.equal(fx.commits[0].text, '前文影子缓冲回退成功');
    fx.session.dispose();
  }

  // 4. Phase 3 Cloud transcription (OpenRouter with model) + post_processing on draft's OWN environment (skip & detail fallback)
  {
    const fx = makeFixture();
    fx.setAudioGrant({
      id: 'g-cloud',
      destination: {
        kind: 'cloud', localId: 'loc-host', environmentId: 'env-host',
        provider: 'openrouter', model: 'openai/whisper-large-v3'
      }
    });
    fx.setCleanupGrant('cleanup-uuid-1');

    // (a) Post-processing runs on draft's OWN environment (env-draft), NOT audio destination (env-host)!
    await fx.session.start('loc-draft\nT:1', '会话');
    fx.pushPcm(3200);
    await fx.session.confirm();
    assert.equal(fx.cloudBatchCalls.length, 1);
    assert.equal(fx.cloudBatchCalls[0].provider, 'openrouter');
    assert.equal(fx.cloudBatchCalls[0].model, 'openai/whisper-large-v3');
    assert.equal(fx.postProcessCalls.length, 1);
    assert.equal(fx.postProcessCalls[0].envId, 'env-draft');
    assert.equal(fx.commits[0].text, '前文润色后文本。');

    // (b) Skip post-processing aborts cleanup and immediately commits raw transcript; blocksSubmission is true during post_processing
    let releaseCleanup;
    fx.setCloudBatchImpl(async () => '原始口述文本');
    fx.setPostProcessImpl(async () => new Promise((r) => { releaseCleanup = r; }));
    await fx.session.start('loc-draft\nT:1', '会话');
    fx.pushPcm(3200);
    const confirmDone = fx.session.confirm();
    await new Promise((r) => setImmediate(r));
    assert.equal(fx.session.getSnapshot().state.phase, 'post_processing');
    assert.equal(fx.session.blocksSubmission('loc-draft\nT:1'), true);
    assert.equal(isVoiceSessionActive('post_processing'), true);
    fx.session.skipPostProcessing();
    releaseCleanup('太晚了');
    await confirmDone;
    assert.equal(fx.commits[1].text, '前文润色后文本。原始口述文本');
    assert.match(fx.session.getSnapshot().notice, /跳过润色/);

    // (c) Post-processing server 500 error with detail falls back to original transcript and surfaces detail
    fx.setCloudBatchImpl(async () => '回退原文内容');
    fx.setPostProcessImpl(async () => {
      throw VP.parseEnvironmentHttpError(500, JSON.stringify({
        _tag: 'EnvironmentInternalError', code: 'internal_error', reason: 'internal_error',
        detail: 'OpenCode returned invalid structured output.', traceId: 't5'
      }));
    });
    await fx.session.start('loc-draft\nT:1', '会话');
    fx.pushPcm(3200);
    await fx.session.confirm();
    assert.ok(fx.commits[2].text.endsWith('回退原文内容'));
    assert.match(fx.session.getSnapshot().notice, /OpenCode returned invalid structured output\./);

    // (d) Draft environment without configured text generation model skips post-processing cleanly with subtle notice (P2-7)
    const countBefore = fx.postProcessCalls.length;
    fx.clients.get('loc-draft').hasConfiguredTextGenerationModel = () => false;
    fx.setCloudBatchImpl(async () => '无润色模型直出');
    await fx.session.start('loc-draft\nT:1', '会话');
    fx.pushPcm(3200);
    await fx.session.confirm();
    assert.equal(fx.postProcessCalls.length, countBefore);
    assert.ok(fx.commits[3].text.endsWith('无润色模型直出'));
    assert.match(fx.session.getSnapshot().notice, /未配置文本生成模型.*已保留原文/);
    fx.session.dispose();
  }
});

test('P1-1: cancel -> immediate restart while old prepare() is pending lets new session reach recording cleanly', async () => {
  const VoiceSession = createSessionClass();
  let resolveFirstPrepare;
  let prepareCalls = 0;
  let nextToken = 0;
  const releasedTokens = [];
  const capture = {
    prepare() {
      prepareCalls++;
      const token = ++nextToken;
      if (prepareCalls === 1) return new Promise((r) => { resolveFirstPrepare = () => r(token); });
      return Promise.resolve(token);
    },
    async start() {},
    async stop() {},
    async release(token) { releasedTokens.push(token); },
    latestDecibels() { return -60; }
  };
  let statusCalls = 0;
  let resolveSecondStatus;
  const status = {
    supported: true, state: 'ready', modelId: 'm', model: 'm', size: 1,
    supportsStreaming: false, supportsBufferedStreaming: false, supportsTranslation: false,
    languages: ['zh'], supportsLanguageDetection: false
  };
  const session = new VoiceSession(
    { async start() {}, async finish() {}, async cancel() {}, latestDecibels() { return -60; } },
    capture,
    {
      fetchStatus: (_c, signal) => {
        statusCalls++;
        if (statusCalls === 1) return Promise.resolve(status);
        return new Promise((resolve, reject) => {
          resolveSecondStatus = () => resolve(status);
          signal.onAbort(() => reject(new VP.VoiceCancelledError()));
        });
      }
    }
  );
  const client = {
    ready: true, generationValue: () => 1, activeEnvironmentId: () => 'env', supports: () => true,
    canScope: () => true, hasConfiguredTextGenerationModel: () => false
  };
  session.setDraftHost({
    readDraft: (ownerKey) => ({ ownerKey, text: '', selection: { start: 0, end: 0 } }),
    commitDraft: () => 'committed'
  });
  session.setEnvironmentLookup({
    getEntry: () => ({ localId: 'loc', environmentId: 'env', enabled: true }),
    getClient: () => client
  });
  session.setGrantProvider({
    getAudioGrant: () => ({ id: 'g', destination: { kind: 'environment', localId: 'loc', environmentId: 'env' } }),
    getCleanupGrant: () => null,
    getPrefs: () => VP.defaultVoicePrefs()
  });

  const first = session.start('loc\nT:1', 'A');
  await new Promise((r) => setImmediate(r));
  assert.equal(prepareCalls, 1);
  await session.cancel();
  const second = session.start('loc\nT:1', 'B');
  await new Promise((r) => setImmediate(r));
  assert.equal(session.getSnapshot().state.phase, 'preparing');

  // Stale A resolves prepare() while B is awaiting fetchStatus -> must NOT abort B's signal or release B's capture
  resolveFirstPrepare();
  await first;
  await new Promise((r) => setImmediate(r));
  if (resolveSecondStatus) resolveSecondStatus();
  await second;
  await new Promise((r) => setImmediate(r));

  assert.equal(session.getSnapshot().state.phase, 'recording', 'B must reach recording cleanly');
  assert.equal(session.getSnapshot().label, 'B');
  assert.equal(releasedTokens.includes(2), false, 'stale A must never release B token');
  session.dispose();
});

test('P1-1: handleRemoteAuthLostMidRecording and handleRemoteInterrupt re-check generation after await release()', async () => {
  const VoiceSession = createSessionClass();

  async function runPostAwaitRace(triggerKind, actionDuringRelease) {
    let captureCb;
    let tokenSeq = 0;
    let holdRelease = false;
    let releaseDeferred;
    const capture = {
      async prepare(cb) { captureCb = cb; return ++tokenSeq; },
      async start() {},
      async stop() {},
      release() {
        if (holdRelease) {
          holdRelease = false;
          return new Promise((r) => { releaseDeferred = r; });
        }
        return Promise.resolve();
      },
      latestDecibels() { return -20; }
    };
    const client = {
      ready: true, generationValue: () => 1, activeEnvironmentId: () => 'env',
      supports: () => true, canScope: () => true, hasConfiguredTextGenerationModel: () => false
    };
    const session = new VoiceSession(
      { async start() {}, async finish() {}, async cancel() {}, latestDecibels() { return -60; } },
      capture,
      {
        fetchStatus: async () => ({
          supported: true, state: 'ready', modelId: 'm', model: 'm', size: 1,
          supportsStreaming: false, supportsBufferedStreaming: false, supportsTranslation: false,
          languages: ['zh'], supportsLanguageDetection: false
        })
      }
    );
    session.setDraftHost({
      readDraft: (ownerKey) => ({ ownerKey, text: '', selection: { start: 0, end: 0 } }),
      commitDraft: () => 'committed'
    });
    session.setEnvironmentLookup({
      getEntry: () => ({ localId: 'loc', environmentId: 'env', enabled: true }),
      getClient: () => client
    });
    session.setGrantProvider({
      getAudioGrant: () => ({ id: 'g', destination: { kind: 'environment', localId: 'loc', environmentId: 'env' } }),
      getCleanupGrant: () => null,
      getPrefs: () => VP.defaultVoicePrefs()
    });

    await session.start('loc\nT:1', 'Old');
    assert.equal(session.getSnapshot().state.phase, 'recording');
    captureCb.onData(new Uint8Array(1600).fill(5), -15);

    holdRelease = true;
    if (triggerKind === 'auth-lost') {
      client.ready = false;
      captureCb.onData(new Uint8Array(1600).fill(5), -15);
    } else {
      captureCb.onInterrupt();
    }
    await new Promise((r) => setImmediate(r));
    assert.ok(releaseDeferred, 'handler is suspended awaiting capture.release()');

    if (actionDuringRelease === 'cancel') {
      await session.cancel();
      assert.equal(session.getSnapshot().state.phase, 'idle');
    } else {
      await session.cancel();
      client.ready = true;
      await session.start('loc\nT:1', 'New');
      assert.equal(session.getSnapshot().state.phase, 'recording');
    }

    releaseDeferred();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    if (actionDuringRelease === 'cancel') {
      assert.equal(session.getSnapshot().state.phase, 'idle', `${triggerKind} + cancel must remain idle`);
      assert.equal(session.hasRetainedRetryBuffer(), false);
    } else {
      assert.equal(session.getSnapshot().state.phase, 'recording', `${triggerKind} + restart must preserve new recording`);
      assert.equal(session.getSnapshot().label, 'New');
    }
    session.dispose();
  }

  await runPostAwaitRace('auth-lost', 'cancel');
  await runPostAwaitRace('auth-lost', 'restart');
  await runPostAwaitRace('interrupt', 'cancel');
  await runPostAwaitRace('interrupt', 'restart');
});

test('P1-2 & P2-1 & mid-recording stream drop: remote keep-awake spans transcribing & post_processing, retryBuffer is protected on start(), and mid-recording WS drop falls back to host batch', async () => {
  const VoiceSession = createSessionClass();
  let captureCb;
  let tokenSeq = 0;
  let captureStarts = 0;
  const keepAwakeEvents = [];
  let activeStreamCtrl;
  const hostBatchCalls = [];
  let resolveBatch;
  let resolveCleanup;
  let batchMode = 'pending';
  let statusSupportsStreaming = true;
  let audioGrant = { id: 'g-1', destination: { kind: 'environment', localId: 'loc-1', environmentId: 'env-1' } };
  let cleanupGrant = 'cleanup-1';

  const capture = {
    async prepare(cb) { captureCb = cb; return ++tokenSeq; },
    async start() { captureStarts++; },
    async stop() {},
    async release() {},
    latestDecibels() { return -20; }
  };
  const client = {
    ready: true, generationValue: () => 1, activeEnvironmentId: () => 'env-1',
    supports: () => true, canScope: () => true, hasConfiguredTextGenerationModel: () => true,
    async voiceStreamUrl() { return 'ws://127.0.0.1:3773/ws/voice?wsTicket=t-drop'; }
  };
  const commits = [];
  const session = new VoiceSession(
    { async start() {}, async finish() {}, async cancel() {}, latestDecibels() { return -60; } },
    capture,
    {
      fetchStatus: async () => ({
        supported: true, state: 'ready', modelId: 'm1', model: 'Whisper', size: 100,
        supportsStreaming: statusSupportsStreaming, supportsBufferedStreaming: false, supportsTranslation: false,
        languages: ['zh'], supportsLanguageDetection: true
      }),
      transcribeHost: async (_c, chunks) => {
        hostBatchCalls.push(chunks.reduce((n, b) => n + b.byteLength, 0));
        if (batchMode === 'pending') {
          return new Promise((r) => { resolveBatch = r; });
        }
        if (batchMode === 'fail-model-missing') {
          throw VP.parseEnvironmentHttpError(400, JSON.stringify({
            _tag: 'EnvironmentRequestInvalidError', code: 'invalid_request', reason: 'invalid_command'
          }));
        }
        return '整段回退成功';
      },
      postProcess: async () => new Promise((r) => { resolveCleanup = r; }),
      openStream: (cfg) => {
        let alive = true;
        activeStreamCtrl = {
          isAlive: () => alive,
          feedS16: () => true,
          drop: (err) => { alive = false; cfg.onError(err); },
          finish: async () => 'should not finish dropped stream',
          cancel: () => { alive = false; }
        };
        return activeStreamCtrl;
      }
    }
  );
  session.setKeepAwakeHandlers(
    (tag) => keepAwakeEvents.push('acquire:' + tag),
    (tag) => keepAwakeEvents.push('release:' + tag)
  );
  session.setDraftHost({
    readDraft: (ownerKey) => ({ ownerKey, text: '', selection: { start: 0, end: 0 } }),
    commitDraft: (ownerKey, text, selection) => { commits.push({ ownerKey, text, selection }); return 'committed'; }
  });
  session.setEnvironmentLookup({
    getEntry: () => ({ localId: 'loc-1', environmentId: 'env-1', enabled: true }),
    getClient: () => client
  });
  session.setGrantProvider({
    getAudioGrant: () => audioGrant,
    getCleanupGrant: () => cleanupGrant,
    getPrefs: () => VP.defaultVoicePrefs()
  });

  // 1. Mid-recording handleLiveStreamDrop falls back to batch AND keep-awake stays held through recording -> transcribing -> post_processing -> idle
  await session.start('loc-1\nT:1', '会话');
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording']);
  captureCb.onData(new Uint8Array(3200).fill(1), -15);
  activeStreamCtrl.drop(new Error('ws dropped mid-recording'));
  assert.equal(session.getSnapshot().state.phase, 'recording', 'stays recording after live stream drop');
  assert.match(session.getLiveTranscript(), /自动改用整段转写/);
  captureCb.onData(new Uint8Array(4800).fill(2), -15);

  const confirmPromise = session.confirm();
  await new Promise((r) => setImmediate(r));
  assert.equal(session.getSnapshot().state.phase, 'transcribing');
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording'], 'P1-2: keep-awake stays held in remote transcribing');
  assert.deepEqual(hostBatchCalls, [8000], 'mid-recording drop uploads full pre+post S16 shadow buffer');

  resolveBatch('原始转写');
  await new Promise((r) => setImmediate(r));
  assert.equal(session.getSnapshot().state.phase, 'post_processing');
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording'], 'P1-2: keep-awake stays held in post_processing');

  resolveCleanup('润色完成。');
  await confirmPromise;
  assert.equal(session.getSnapshot().state.phase, 'idle');
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording', 'release:voice-recording'], 'P1-2: released on idle');
  assert.equal(commits[0].text, '润色完成。');

  // 2. P1-2 error release + P2-1 retryBuffer protection on start() + retryRetainedUpload keep-awake
  statusSupportsStreaming = false;
  cleanupGrant = null;
  batchMode = 'fail-model-missing';
  keepAwakeEvents.length = 0;
  await session.start('loc-1\nT:1', '会话');
  const startsAfterFirst = captureStarts;
  captureCb.onData(new Uint8Array(3200).fill(3), -15);
  await session.confirm();
  assert.equal(session.getSnapshot().state.phase, 'error');
  assert.equal(session.getSnapshot().state.errorAction, 'voice-settings');
  assert.equal(session.getSnapshot().hasRetryBuffer, true);
  assert.equal(session.hasRetainedRetryBuffer(), true);
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording', 'release:voice-recording'], 'P1-2: released on error');

  // Calling start() while retryBuffer exists must NOT clear buffer or start mic
  await session.start('loc-1\nT:1', '会话');
  assert.equal(captureStarts, startsAfterFirst, 'P2-1: start() blocked while retryBuffer exists');
  assert.equal(session.hasRetainedRetryBuffer(), true);
  assert.equal(session.getSnapshot().state.phase, 'error');

  // Retrying retained upload acquires keep-awake for transcribing and releases on idle
  keepAwakeEvents.length = 0;
  batchMode = 'pending';
  const retryPromise = session.retry();
  await new Promise((r) => setImmediate(r));
  assert.equal(session.getSnapshot().state.phase, 'transcribing');
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording'], 'P1-2: retryRetainedUpload acquires keep-awake');
  resolveBatch('重试成功');
  await retryPromise;
  assert.equal(session.getSnapshot().state.phase, 'idle');
  assert.deepEqual(keepAwakeEvents, ['acquire:voice-recording', 'release:voice-recording']);

  // After dismissError(), retryBuffer is cleared and fresh start() succeeds
  batchMode = 'fail-model-missing';
  await session.start('loc-1\nT:1', '会话');
  captureCb.onData(new Uint8Array(3200).fill(4), -15);
  await session.confirm();
  assert.equal(session.hasRetainedRetryBuffer(), true);
  session.dismissError();
  assert.equal(session.hasRetainedRetryBuffer(), false);
  await session.start('loc-1\nT:1', '会话');
  assert.equal(session.getSnapshot().state.phase, 'recording');
  session.dispose();
});

test('P2-9 & EnvironmentStreamTranscriber failure paths: Float32 body zeroed after batch upload, close-before-ready, error event, canSend false mid-send, 120s timeout, and cancel while send pending', async () => {
  globalThis.__mockStreamNet2 = {
    http: { RequestMethod: { GET: 'GET', POST: 'POST' } },
    webSocket: { createWebSocket: () => { throw new Error('inject createSocket'); } }
  };
  try {
    const transSource = (await readFile(new URL('../entry/src/main/ets/services/VoiceTransporters.ets', import.meta.url), 'utf8'))
      .replace("import { webSocket } from '@kit.NetworkKit';", 'const { webSocket } = globalThis.__mockStreamNet2;')
      .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
      .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
      .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl));
    const {
      EnvironmentStreamTranscriber,
      transcribeHostBatch,
      transcribeCloudBatch
    } = await import(data(compile(transSource) + '\n//' + Math.random()));

    // P2-9: transcribeHostBatch & transcribeCloudBatch zero out the temporary Float32 request body in finally (success & error)
    const capturedBodies = [];
    const hostClient = {
      async httpBinary(_path, body) {
        capturedBodies.push(body);
        assert.ok(new Uint8Array(body).some((b) => b !== 0), 'body is non-zero during upload');
        return { text: 'ok' };
      }
    };
    const sampleChunk = new Uint8Array([0x00, 0x40, 0x00, 0x40]);
    assert.equal(await transcribeHostBatch(hostClient, [sampleChunk], VP.defaultSpeechTranscriptionOptions(), () => true), 'ok');
    assert.ok(new Uint8Array(capturedBodies[0]).every((b) => b === 0), 'P2-9: host batch body zeroed after success');

    const failClient = {
      async httpBinary(_path, body) {
        capturedBodies.push(body);
        throw new Error('upload boom');
      }
    };
    await assert.rejects(
      transcribeCloudBatch(failClient, 'openai', undefined, [sampleChunk], VP.defaultSpeechTranscriptionOptions(), () => true),
      /upload boom/
    );
    assert.ok(new Uint8Array(capturedBodies[1]).every((b) => b === 0), 'P2-9: cloud batch body zeroed after error');

    // Helper for EnvironmentStreamTranscriber failure path tests
    function makeStreamCase(opts = {}) {
      const listeners = {};
      const sent = [];
      const errors = [];
      let closeCount = 0;
      const socket = {
        on(ev, cb) { listeners[ev] = cb; },
        async connect() { return true; },
        send(payload) {
          sent.push(payload);
          if (opts.sendImpl) return opts.sendImpl(payload, sent.length);
          return Promise.resolve(true);
        },
        async close() { closeCount++; return true; }
      };
      const abort = new VP.VoiceAbortController();
      const stream = new EnvironmentStreamTranscriber({
        url: 'ws://127.0.0.1:3773/ws/voice?wsTicket=t',
        options: VP.defaultSpeechTranscriptionOptions(),
        signal: abort.signal,
        canSend: opts.canSend || (() => true),
        onText: () => {},
        onError: (e) => errors.push(e),
        createSocket: () => socket
      });
      return { stream, listeners, sent, errors, abort, get closeCount() { return closeCount; } };
    }

    // 1. close before ready
    {
      const c = makeStreamCase();
      c.stream.feedS16(new Uint8Array(32000).fill(9));
      c.listeners.open({ code: 0 });
      await new Promise((r) => setImmediate(r));
      c.listeners.close({ code: 0 }, { code: 1006, reason: 'eof' });
      assert.equal(c.errors.length, 1);
      assert.match(c.errors[0].message, /已断开/);
      await assert.rejects(c.stream.finish(), /已断开/);
      assert.equal(c.stream.isAlive(), false);
    }

    // 2. socket error event (and subsequent close ignored without double onError)
    {
      const c = makeStreamCase();
      c.listeners.open({ code: 0 });
      await new Promise((r) => setImmediate(r));
      c.listeners.error({ code: 2300007 });
      c.listeners.close({ code: 0 }, { code: 1006, reason: '' });
      assert.equal(c.errors.length, 1);
      assert.match(c.errors[0].message, /异常中断/);
      await assert.rejects(c.stream.finish(), /异常中断/);
    }

    // 3. canSend turns false mid-send
    {
      let allowed = true;
      let resolveFirstBinSend;
      const c = makeStreamCase({
        canSend: () => allowed,
        sendImpl: (payload) => {
          if (payload instanceof ArrayBuffer && !resolveFirstBinSend) {
            return new Promise((r) => { resolveFirstBinSend = r; });
          }
          return Promise.resolve(true);
        }
      });
      c.listeners.open({ code: 0 });
      await new Promise((r) => setImmediate(r));
      c.stream.feedS16(new Uint8Array(32000));
      c.stream.feedS16(new Uint8Array(32000));
      c.listeners.message({ code: 0 }, JSON.stringify({ type: 'ready' }));
      await new Promise((r) => setImmediate(r));
      assert.equal(c.sent.length, 2, 'start + 1st binary chunk pending');
      allowed = false;
      resolveFirstBinSend(true);
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
      assert.equal(c.sent.length, 2, '2nd binary chunk must NOT be sent after canSend flips false');
      assert.equal(c.errors.length, 1);
      assert.match(c.errors[0].message, /授权/);
      await assert.rejects(c.stream.finish(), /授权/);
    }

    // 4. 120s response timeout
    {
      const realSetTimeout = globalThis.setTimeout;
      const realClearTimeout = globalThis.clearTimeout;
      const scheduled = [];
      let timerId = 1;
      globalThis.setTimeout = (fn, ms) => {
        const id = timerId++;
        scheduled.push({ id, fn, ms, cleared: false });
        return id;
      };
      globalThis.clearTimeout = (id) => {
        const entry = scheduled.find((item) => item.id === id);
        if (entry) entry.cleared = true;
      };
      try {
        const c = makeStreamCase();
        assert.ok(scheduled.some((item) => item.ms === VP.VOICE_STREAM_RESPONSE_TIMEOUT_MS && !item.cleared));
        const activeTimer = scheduled.find((item) => !item.cleared);
        activeTimer.fn();
        assert.equal(c.errors.length, 1);
        assert.match(c.errors[0].message, /超时/);
        await assert.rejects(c.stream.finish(), /超时/);
      } finally {
        globalThis.setTimeout = realSetTimeout;
        globalThis.clearTimeout = realClearTimeout;
      }
    }

    // 5. cancel while send() is pending
    {
      let rejectPendingSend;
      const c = makeStreamCase({
        sendImpl: (payload) => {
          if (payload instanceof ArrayBuffer) {
            return new Promise((_r, rej) => { rejectPendingSend = rej; });
          }
          return Promise.resolve(true);
        }
      });
      c.listeners.open({ code: 0 });
      await new Promise((r) => setImmediate(r));
      c.stream.feedS16(new Uint8Array(32000));
      c.listeners.message({ code: 0 }, JSON.stringify({ type: 'ready' }));
      await new Promise((r) => setImmediate(r));
      assert.ok(rejectPendingSend, 'binary send is pending');

      const fin = c.stream.finish();
      c.stream.cancel();
      rejectPendingSend(new Error('socket closed'));
      await new Promise((r) => setImmediate(r));
      await assert.rejects(fin, (err) => err instanceof VP.VoiceCancelledError);
      assert.equal(c.errors.length, 0, 'cancel must not fire onError');
      assert.equal(c.closeCount, 1);
    }
  } finally {
    delete globalThis.__mockStreamNet2;
  }
});
