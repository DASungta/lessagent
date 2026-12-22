export interface VoiceState {
  phase: string;
  text: string;
  message: string;
  autoStopped?: boolean;
  errorCode?: VoiceInputErrorCode;
}

export interface VoiceEngineAdapter {
  start: (update: (state: VoiceState) => void, onAudioLevel?: (decibels: number) => void) => Promise<void>;
  finish: (forBackground?: boolean) => Promise<void>;
  cancel: () => Promise<void>;
  latestDecibels: () => number;
}

export type VoiceInputPhase =
  | 'idle'
  | 'preparing'
  | 'recording'
  | 'transcribing'
  | 'post_processing'
  | 'error';

export type VoiceInputErrorAction = 'retry' | 'settings' | 'voice-settings' | 'copy' | null;

export type VoiceInputErrorCode =
  | 'microphone-blocked'
  | 'draft-unavailable'
  | 'already-recording'
  | 'unavailable'
  | 'still-transcribing'
  | 'start-failed'
  | 'interrupted'
  | 'finish-failed'
  | 'transcription-failed'
  | 'draft-changed'
  | 'over-limit'
  | 'no-speech'
  | 'microphone-failed'
  | 'consent-revoked'
  | 'host-offline'
  | 'model-missing'
  | 'scope-missing'
  | 'cloud-error'
  | 'background-paused';

export interface VoiceInputState {
  phase: VoiceInputPhase;
  error: string | null;
  errorAction: VoiceInputErrorAction;
  errorCode?: VoiceInputErrorCode;
  preservedTranscript?: string;
}

export interface VoiceTextSelection {
  start: number;
  end: number;
}

export interface VoiceDraftSnapshot {
  ownerKey: string;
  text: string;
  selection: VoiceTextSelection;
}

export type VoiceDraftCommitStatus = 'committed' | 'draft-unavailable' | 'busy' | 'over-limit';

export interface ParsedVoiceOwnerKey {
  localId: string;
  kind: 'draft' | 'thread';
  id: string;
}

export interface VoiceSessionSnapshot {
  state: VoiceInputState;
  ownerKey: string | null;
  label: string | null;
  elapsedSeconds: number;
  recordingStartedAtMs: number;
  liveTranscript: string;
  notice: string | null;
  focusedOwnerKey: string | null;
  autoStopped: boolean;
  hasRetryBuffer: boolean;
  transcribingElapsedSeconds: number;
  maxRecordingSeconds: number;
}

export interface TranscriptCommitSuccess {
  kind: 'commit';
  text: string;
  selection: VoiceTextSelection;
}

export interface TranscriptCommitStale {
  kind: 'stale';
}

export interface TranscriptCommitEmpty {
  kind: 'empty';
}

export type TranscriptCommitResult =
  | TranscriptCommitSuccess
  | TranscriptCommitStale
  | TranscriptCommitEmpty;

export type VoiceComposerLeadingAction = 'cancel' | null;
export type VoiceComposerTrailingAction = 'mic' | 'confirm';
export type VoiceComposerStatusKind = 'active' | 'error' | null;

export interface VoiceComposerPresentation {
  leadingAction: VoiceComposerLeadingAction;
  trailingAction: VoiceComposerTrailingAction;
  showsSend: boolean;
  statusKind: VoiceComposerStatusKind;
  statusLabel: string | null;
  confirmationEnabled: boolean;
}

export interface ComposerVoiceSlotInput {
  prompt: string;
  attachmentCount: number;
  contextCount: number;
  draftMode: boolean;
  threadRunning: boolean;
  composerExpanded: boolean;
  busy: boolean;
  unknown: boolean;
  voiceActiveOnCurrentDraft: boolean;
}

export interface ComposerVoiceSlotLayout {
  isEmptyDraft: boolean;
  showVoiceBar: boolean;
  showStopButton: boolean;
  showSendButton: boolean;
  showMicButton: boolean;
  micReplacesSend: boolean;
  hasExtraRightAction: boolean;
}

export const VOICE_RECORDING_MAX_SECONDS: number = 60;
export const VOICE_REMOTE_RECORDING_MAX_SECONDS: number = 300;
export const VOICE_WAVEFORM_SAMPLE_COUNT: number = 64;
export const VOICE_NOISE_FLOOR_DECIBELS: number = -60;
export const VOICE_METERING_INTERVAL_MS: number = 80;

const VOICE_NOISE_FLOOR_AMPLITUDE: number = Math.pow(10, VOICE_NOISE_FLOOR_DECIBELS / 20);
const WORD_SPACELESS_LANGUAGES: string[] = ['ja', 'zh', 'yue', 'th', 'lo', 'km', 'my'];

// Explicit BMP code-point ranges (avoiding Unicode property escapes) for ArkCompiler stability.
const LATIN_DIGIT_START: RegExp = /^[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]/;
const LATIN_DIGIT_END: RegExp = /[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]$/;
const AUTO_LEFT_EDGE: RegExp = /[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF.!?,:;)\]}'"]$/;
const AUTO_RIGHT_EDGE: RegExp = /^[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF([{'"]/;
const WORD_LEFT_EDGE: RegExp = /[A-Za-z0-9\u00C0-\u024F\u0300-\u036F\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0900-\u097F\u1100-\u11FF\u1E00-\u1EFF\u3130-\u318F\uAC00-\uD7AF.!?,:;)\]}'"]$/;
const WORD_RIGHT_EDGE: RegExp = /^[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0900-\u097F\u1100-\u11FF\u1E00-\u1EFF\u3130-\u318F\uAC00-\uD7AF([{'"]/;

// Each write must contain a full 20 ms PCM frame; only the final frame is zero-padded.
export class VoiceFrames {
  private pending: Uint8Array = new Uint8Array(0);
  push(bytes: Uint8Array): Uint8Array[] {
    const data = new Uint8Array(this.pending.length + bytes.length);
    data.set(this.pending); data.set(bytes, this.pending.length);
    const frames: Uint8Array[] = [];
    let offset = 0;
    while (offset + 640 <= data.length) {
      frames.push(data.slice(offset, offset + 640)); offset += 640;
    }
    this.pending = data.slice(offset);
    return frames;
  }
  finish(): Uint8Array | undefined {
    if (!this.pending.length) return undefined;
    const result = new Uint8Array(640);
    result.set(this.pending); this.clear();
    return result;
  }
  clear(): void { this.pending = new Uint8Array(0); }
}

export class VoiceTranscript {
  private complete: string = '';
  text: string = '';
  accept(value: string, isFinal: boolean): string {
    this.text = this.complete + value;
    if (isFinal) this.complete = this.text;
    return this.text;
  }
  reset(): void {
    this.complete = '';
    this.text = '';
  }
}

export function createIdleVoiceState(): VoiceInputState {
  return {
    phase: 'idle',
    error: null,
    errorAction: null
  };
}

export function createInitialVoiceSessionSnapshot(): VoiceSessionSnapshot {
  return {
    state: createIdleVoiceState(),
    ownerKey: null,
    label: null,
    elapsedSeconds: 0,
    recordingStartedAtMs: 0,
    liveTranscript: '',
    notice: null,
    focusedOwnerKey: null,
    autoStopped: false,
    hasRetryBuffer: false,
    transcribingElapsedSeconds: 0,
    maxRecordingSeconds: VOICE_RECORDING_MAX_SECONDS
  };
}

export function isVoiceSessionActive(phase: VoiceInputPhase): boolean {
  return phase === 'preparing' || phase === 'recording' || phase === 'transcribing' || phase === 'post_processing';
}

/** True only while the microphone capture path is actively acquiring or recording audio. */
export function isVoiceMicrophoneActive(phase: VoiceInputPhase): boolean {
  return phase === 'preparing' || phase === 'recording';
}

export function voiceInputBlocksSubmission(state: VoiceInputState): boolean {
  return isVoiceSessionActive(state.phase);
}

export function shouldShowFloatingVoicePill(snapshot: VoiceSessionSnapshot): boolean {
  if (!snapshot.ownerKey) return false;
  if (snapshot.focusedOwnerKey === snapshot.ownerKey) return false;
  if (isVoiceSessionActive(snapshot.state.phase)) return true;
  return snapshot.state.phase === 'error' && snapshot.state.error !== null && snapshot.state.error.length > 0;
}

export function parseVoiceOwnerKey(ownerKey: string): ParsedVoiceOwnerKey | null {
  if (!ownerKey) return null;
  const sep = ownerKey.indexOf('\n');
  if (sep <= 0) return null;
  const localId = ownerKey.slice(0, sep);
  const tail = ownerKey.slice(sep + 1);
  if (tail.startsWith('D:') && tail.length > 2) {
    return { localId, kind: 'draft', id: tail.slice(2) };
  }
  if (tail.startsWith('T:') && tail.length > 2) {
    return { localId, kind: 'thread', id: tail.slice(2) };
  }
  return null;
}

export function createSilentWaveform(): number[] {
  const levels: number[] = [];
  for (let i = 0; i < VOICE_WAVEFORM_SAMPLE_COUNT; i += 1) {
    levels.push(0);
  }
  return levels;
}

export function pushWaveformLevel(levels: number[], level: number): number[] {
  const clamped = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
  const next: number[] = [];
  const start = Math.max(0, levels.length - (VOICE_WAVEFORM_SAMPLE_COUNT - 1));
  const padCount = (VOICE_WAVEFORM_SAMPLE_COUNT - 1) - (levels.length - start);
  for (let i = 0; i < padCount; i += 1) {
    next.push(0);
  }
  for (let i = start; i < levels.length; i += 1) {
    next.push(levels[i]);
  }
  next.push(clamped);
  return next;
}

export function computePcm16Decibels(bytes: Uint8Array): number {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount <= 0) return VOICE_NOISE_FLOOR_DECIBELS;
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / sampleCount);
  if (!Number.isFinite(rms) || rms <= 0) return VOICE_NOISE_FLOOR_DECIBELS;
  const db = 20 * Math.log10(rms);
  if (!Number.isFinite(db) || db <= VOICE_NOISE_FLOOR_DECIBELS) return VOICE_NOISE_FLOOR_DECIBELS;
  if (db >= 0) return 0;
  return db;
}

export function normalizeVoiceInputDecibels(decibels: number | undefined): number {
  if (decibels === undefined || !Number.isFinite(decibels)) return 0;
  if (decibels <= VOICE_NOISE_FLOOR_DECIBELS) return 0;
  if (decibels >= 0) return 1;
  const amplitude = Math.pow(10, decibels / 20);
  const ratio = (amplitude - VOICE_NOISE_FLOOR_AMPLITUDE) / (1 - VOICE_NOISE_FLOOR_AMPLITUDE);
  if (ratio <= 0) return 0;
  return Math.sqrt(Math.min(1, ratio));
}

export function formatVoiceElapsed(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return String(mins) + ':' + (secs < 10 ? '0' + String(secs) : String(secs));
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function safeSurrogateBoundary(text: string, index: number, snapEnd: boolean): number {
  const raw = Number.isFinite(index) ? Math.floor(index) : text.length;
  const clamped = Math.max(0, Math.min(text.length, raw));
  if (clamped > 0 && clamped < text.length &&
    isHighSurrogate(text.charCodeAt(clamped - 1)) &&
    isLowSurrogate(text.charCodeAt(clamped))) {
    return snapEnd ? clamped + 1 : clamped - 1;
  }
  return clamped;
}

// Where `position` in `before` lands in `text`, placed after anything inserted at it.
function mapPosition(before: string, text: string, position: number, suffixFirst: boolean): number {
  const shared = Math.min(before.length, text.length);
  let prefix = 0;
  let suffix = 0;
  const scanSuffix = (limit: number): void => {
    while (suffix < limit &&
      before.charCodeAt(before.length - 1 - suffix) === text.charCodeAt(text.length - 1 - suffix)) {
      suffix += 1;
    }
    if (suffix > 0 && isLowSurrogate(before.charCodeAt(before.length - suffix))) {
      suffix -= 1;
    }
  };
  if (suffixFirst) scanSuffix(shared);
  while (prefix < shared - suffix && before.charCodeAt(prefix) === text.charCodeAt(prefix)) {
    prefix += 1;
  }
  if (prefix > 0 && isHighSurrogate(before.charCodeAt(prefix - 1))) {
    prefix -= 1;
  }
  if (!suffixFirst) scanSuffix(shared - prefix);
  if (position < prefix) return position;
  if (position >= before.length - suffix) return position + text.length - before.length;
  return text.length - suffix;
}

export function resolveTranscriptCommit(
  captured: VoiceDraftSnapshot,
  current: VoiceDraftSnapshot | null,
  transcript: string,
  locale: string = 'auto'
): TranscriptCommitResult {
  if (!current || current.ownerKey !== captured.ownerKey) {
    return { kind: 'stale' };
  }

  const replacement = transcript.trim();
  if (replacement.length === 0) {
    return { kind: 'empty' };
  }

  const text = current.text;
  const rawMin = Math.min(captured.selection.start, captured.selection.end);
  const rawMax = Math.max(captured.selection.start, captured.selection.end);
  const capturedCaret = rawMin === rawMax;
  const rawCapStart = safeSurrogateBoundary(captured.text, rawMin, capturedCaret);
  const rawCapEnd = safeSurrogateBoundary(captured.text, rawMax, true);
  const unchanged = text === captured.text;
  // A select-all is usually left over from copying the draft, not a request to replace it (#60867).
  const capturedCoversDraft =
    captured.text.length > 0 && rawCapStart === 0 && rawCapEnd === captured.text.length;

  let safeStart: number;
  let safeEnd: number;
  if (capturedCoversDraft) {
    safeStart = text.length;
    safeEnd = text.length;
  } else {
    // An edit made while recording is never replaced; map past the captured end under both extreme alignments.
    const mappedEnd = unchanged
      ? rawCapEnd
      : Math.max(
          mapPosition(captured.text, text, rawCapEnd, false),
          mapPosition(captured.text, text, rawCapEnd, true)
        );
    const end = safeSurrogateBoundary(text, mappedEnd, true);
    const start = unchanged ? safeSurrogateBoundary(text, rawCapStart, false) : end;
    safeStart = Math.min(start, end);
    safeEnd = Math.max(start, end);
  }
  const isEmptySelection = safeStart === safeEnd;

  const language = (locale || 'auto').split(/[-_]/)[0].toLowerCase();
  const latinOnly = language === 'auto' || WORD_SPACELESS_LANGUAGES.includes(language);
  let insertion = replacement;
  if (isEmptySelection) {
    const left = text.slice(Math.max(0, safeStart - 2), safeStart);
    const right = text.slice(safeStart, safeStart + 2);
    const leftEdge = latinOnly ? AUTO_LEFT_EDGE : WORD_LEFT_EDGE;
    const rightEdge = latinOnly ? AUTO_RIGHT_EDGE : WORD_RIGHT_EDGE;
    const leftNeedsBoundary =
      (!latinOnly || LATIN_DIGIT_START.test(replacement)) &&
      leftEdge.test(left) &&
      (!right || /^\s/.test(right));
    const rightNeedsBoundary =
      (!latinOnly || LATIN_DIGIT_END.test(replacement)) &&
      rightEdge.test(right) &&
      (!left || /\s$/.test(left));
    insertion = (leftNeedsBoundary ? ' ' : '') + replacement + (rightNeedsBoundary ? ' ' : '');
  }

  const nextText = text.slice(0, safeStart) + insertion + text.slice(safeEnd);
  const cursor = safeStart + insertion.length;
  return {
    kind: 'commit',
    text: nextText,
    selection: { start: cursor, end: cursor }
  };
}

export function resolveVoiceComposerPresentation(
  state: VoiceInputState,
  elapsedSeconds: number,
  transcribingElapsedSeconds: number = 0
): VoiceComposerPresentation {
  if (state.phase === 'idle') {
    return {
      leadingAction: null,
      trailingAction: 'mic',
      showsSend: true,
      statusKind: null,
      statusLabel: null,
      confirmationEnabled: false
    };
  }
  if (state.phase === 'error') {
    return {
      leadingAction: null,
      trailingAction: 'mic',
      showsSend: true,
      statusKind: 'error',
      statusLabel: state.error,
      confirmationEnabled: false
    };
  }
  if (state.phase === 'preparing') {
    return {
      leadingAction: 'cancel',
      trailingAction: 'confirm',
      showsSend: false,
      statusKind: 'active',
      statusLabel: '正在准备…',
      confirmationEnabled: false
    };
  }
  if (state.phase === 'recording') {
    return {
      leadingAction: 'cancel',
      trailingAction: 'confirm',
      showsSend: false,
      statusKind: 'active',
      statusLabel: '正在聆听 ' + formatVoiceElapsed(elapsedSeconds),
      confirmationEnabled: true
    };
  }
  if (state.phase === 'post_processing') {
    return {
      leadingAction: 'cancel',
      trailingAction: 'confirm',
      showsSend: false,
      statusKind: 'active',
      statusLabel: '正在润色文字…',
      confirmationEnabled: false
    };
  }
  const transcribingLabel = transcribingElapsedSeconds > 0
    ? ('转写中 ' + String(Math.floor(transcribingElapsedSeconds)) + 's')
    : '正在整理文字…';
  return {
    leadingAction: 'cancel',
    trailingAction: 'confirm',
    showsSend: false,
    statusKind: 'active',
    statusLabel: transcribingLabel,
    confirmationEnabled: false
  };
}

export function isComposerDraftEmpty(
  prompt: string,
  attachmentCount: number,
  contextCount: number
): boolean {
  return prompt.trim().length === 0 && attachmentCount === 0 && contextCount === 0;
}

export function resolveComposerVoiceSlotLayout(input: ComposerVoiceSlotInput): ComposerVoiceSlotLayout {
  const isEmptyDraft = isComposerDraftEmpty(input.prompt, input.attachmentCount, input.contextCount);
  if (input.voiceActiveOnCurrentDraft) {
    return {
      isEmptyDraft,
      showVoiceBar: true,
      showStopButton: false,
      showSendButton: false,
      showMicButton: false,
      micReplacesSend: false,
      hasExtraRightAction: false
    };
  }
  const showStopButton = !input.draftMode && input.threadRunning && !input.busy && !input.unknown && isEmptyDraft;
  if (showStopButton) {
    return {
      isEmptyDraft,
      showVoiceBar: false,
      showStopButton: true,
      showSendButton: false,
      showMicButton: true,
      micReplacesSend: false,
      hasExtraRightAction: true
    };
  }
  const micReplacesSend = isEmptyDraft && !input.threadRunning && !input.composerExpanded && !input.busy && !input.unknown;
  if (micReplacesSend) {
    return {
      isEmptyDraft,
      showVoiceBar: false,
      showStopButton: false,
      showSendButton: false,
      showMicButton: true,
      micReplacesSend: true,
      hasExtraRightAction: false
    };
  }
  return {
    isEmptyDraft,
    showVoiceBar: false,
    showStopButton: false,
    showSendButton: true,
    showMicButton: true,
    micReplacesSend: false,
    hasExtraRightAction: true
  };
}
