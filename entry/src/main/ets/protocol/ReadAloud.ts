import { compactObjects, optionalRecord } from './Wire';

export type CloudSpeechSynthesisProvider = 'xai' | 'openrouter' | 'elevenlabs';
export type SpeechSynthesisProvider = CloudSpeechSynthesisProvider | 'local';
export type ReadAloudProvider = 'off' | 'system' | SpeechSynthesisProvider;
export type ReadAloudApiKeyProvider = 'openai' | 'xai' | 'openrouter' | 'elevenlabs';
export type ReadAloudWordTimings = 'provider' | 'boundary' | 'estimated';
export type SpeechSynthesisModelInstallState = 'downloadable' | 'downloading' | 'verifying' | 'installed';
export type SpeechSynthesisErrorReason =
  | 'missing-key'
  | 'key-changed'
  | 'unreadable-key'
  | 'rejected-key'
  | 'rate-limit'
  | 'unavailable'
  | 'model-unavailable'
  | 'missing-model';

export const READ_ALOUD_SPEEDS: number[] = [0.75, 1, 1.25, 1.5];
export const READ_ALOUD_MIN_SPEED: number = 0.7;
export const READ_ALOUD_MAX_SPEED: number = 1.5;
export const SPEECH_SYNTHESIS_MAX_TEXT: number = 32000;
export const CORE_SPEECH_MAX_CHUNK_CHARS: number = 10000;
export const SPEECH_SYNTHESIS_AUDIO_PATH: string = '/api/voice/synthesis/audio';
export const WORD_TIMING_MODEL_ID: string = 'word-timing';
export const SYNTHESIS_START_TIMEOUT_MS: number = 30000;
export const TIMINGS_POLL_TIMEOUT_MS: number = 5000;
export const IDLE_CLEANUP_TIMEOUT_MS: number = 120000;
export const READ_ALOUD_TEMP_DIR_NAME: string = 'read-aloud';

export interface ReadAloudLabels {
  off: string;
  system: string;
  local: string;
  xai: string;
  openrouter: string;
  elevenlabs: string;
}

export const READ_ALOUD_LABELS: ReadAloudLabels = {
  off: '关闭',
  system: '系统语音',
  local: '本地语音模型',
  xai: 'Grok TTS',
  openrouter: 'OpenRouter',
  elevenlabs: 'ElevenLabs'
};

export interface ReadAloudSettings {
  provider: ReadAloudProvider;
  environmentId: string | null;
  model: string;
  voice: string;
  speed: number;
  language: string;
  skipCodeBlocks: boolean;
  backgroundPlayback: boolean;
}

export interface SpeechSynthesisModelInstall {
  state: SpeechSynthesisModelInstallState;
  size: number;
  downloaded?: number;
  linkedFrom?: string;
}

export interface SpeechSynthesisCatalogModel {
  id: string;
  name: string;
  description?: string;
  voices: string[];
  voiceNames?: Record<string, string>;
  languages?: string[];
  recommended?: boolean;
  install?: SpeechSynthesisModelInstall;
  speedAppliedByProvider?: boolean;
}

export interface SpeechSynthesisCatalog {
  defaultModel: string;
  apiKeyProvider: ReadAloudApiKeyProvider | null;
  supportsModelSelection: boolean;
  supportsVoiceSelection: boolean;
  speedAppliedByProvider: boolean;
  wordTimings?: ReadAloudWordTimings;
  wordTimingModel?: SpeechSynthesisModelInstall;
  error?: string;
  models: SpeechSynthesisCatalogModel[];
}

export interface SpeechSynthesisWord {
  start: number;
  end: number;
  startSeconds: number;
  endSeconds: number;
}

export interface SpeechSynthesisLevel {
  seconds: number;
  level: number;
}

export interface SpeechSynthesisTimings {
  words: SpeechSynthesisWord[];
  levels?: SpeechSynthesisLevel[];
  done: boolean;
  durationSeconds?: number;
}

export interface ReadAloudSentenceSpan {
  index: number;
  start: number;
  end: number;
  text: string;
}

export interface ReadAloudExtractedSpeech {
  text: string;
  sentences: ReadAloudSentenceSpan[];
}

export interface ReadAloudTextSpan {
  start: number;
  text: string;
}

export const EMPTY_SPEECH_SYNTHESIS_CATALOG: SpeechSynthesisCatalog = {
  defaultModel: '',
  apiKeyProvider: null,
  supportsModelSelection: false,
  supportsVoiceSelection: false,
  speedAppliedByProvider: false,
  models: []
};

export function defaultReadAloudSettings(): ReadAloudSettings {
  return {
    provider: 'off',
    environmentId: null,
    model: '',
    voice: '',
    speed: 1,
    language: 'auto',
    skipCodeBlocks: true,
    backgroundPlayback: true
  };
}

export function isCloudSpeechSynthesisProvider(value: string): boolean {
  return value === 'xai' || value === 'openrouter' || value === 'elevenlabs';
}

export function isSpeechSynthesisProvider(value: string): boolean {
  return value === 'local' || isCloudSpeechSynthesisProvider(value);
}

export function asSpeechSynthesisProvider(value: string): SpeechSynthesisProvider | undefined {
  if (value === 'local') return 'local';
  if (value === 'xai') return 'xai';
  if (value === 'openrouter') return 'openrouter';
  if (value === 'elevenlabs') return 'elevenlabs';
  return undefined;
}

export function isReadAloudProvider(value: string): boolean {
  return value === 'off' || value === 'system' || isSpeechSynthesisProvider(value);
}

export function isSpeechSynthesisErrorReason(value: string): boolean {
  return value === 'missing-key' ||
    value === 'key-changed' ||
    value === 'unreadable-key' ||
    value === 'rejected-key' ||
    value === 'rate-limit' ||
    value === 'unavailable' ||
    value === 'model-unavailable' ||
    value === 'missing-model';
}

export function readAloudProviderLabel(provider: ReadAloudProvider): string {
  if (provider === 'off') return READ_ALOUD_LABELS.off;
  if (provider === 'system') return READ_ALOUD_LABELS.system;
  if (provider === 'local') return READ_ALOUD_LABELS.local;
  if (provider === 'xai') return READ_ALOUD_LABELS.xai;
  if (provider === 'openrouter') return READ_ALOUD_LABELS.openrouter;
  return READ_ALOUD_LABELS.elevenlabs;
}

export function clampReadAloudSpeed(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  if (value < READ_ALOUD_MIN_SPEED) return READ_ALOUD_MIN_SPEED;
  if (value > READ_ALOUD_MAX_SPEED) return READ_ALOUD_MAX_SPEED;
  return value;
}

export function nextReadAloudSpeed(current: number): number {
  const clamped = clampReadAloudSpeed(current);
  for (let i = 0; i < READ_ALOUD_SPEEDS.length; i++) {
    if (Math.abs(READ_ALOUD_SPEEDS[i] - clamped) < 0.01) {
      return READ_ALOUD_SPEEDS[(i + 1) % READ_ALOUD_SPEEDS.length];
    }
  }
  for (let i = 0; i < READ_ALOUD_SPEEDS.length; i++) {
    if (READ_ALOUD_SPEEDS[i] > clamped) {
      return READ_ALOUD_SPEEDS[i];
    }
  }
  return READ_ALOUD_SPEEDS[0];
}

export function formatReadAloudSpeed(speed: number): string {
  const rounded = Math.round(clampReadAloudSpeed(speed) * 100) / 100;
  return String(rounded) + 'x';
}

export function parseReadAloudSettings(value: Object | undefined | null): ReadAloudSettings {
  const defaults = defaultReadAloudSettings();
  const row = optionalRecord(value);
  if (!row) return defaults;

  let provider: ReadAloudProvider = defaults.provider;
  if (typeof row.provider === 'string') {
    const rawProvider = row.provider.trim();
    if (rawProvider === 'openai' || rawProvider === 'chatgpt') {
      provider = 'off';
    } else if (rawProvider === 'off' || rawProvider === 'system' || rawProvider === 'local' ||
      rawProvider === 'xai' || rawProvider === 'openrouter' || rawProvider === 'elevenlabs') {
      provider = rawProvider;
    }
  }

  let environmentId: string | null = null;
  if (typeof row.environmentId === 'string') {
    const trimmedEnv = row.environmentId.trim();
    if (trimmedEnv.length > 0 && trimmedEnv.length <= 160 && !/[\u0000-\u001f\u007f]/.test(trimmedEnv)) {
      environmentId = trimmedEnv;
    }
  }

  const model = typeof row.model === 'string' ? row.model.trim().slice(0, 160) : defaults.model;
  const voice = typeof row.voice === 'string' ? row.voice.trim().slice(0, 160) : defaults.voice;
  const speed = typeof row.speed === 'number' && Number.isFinite(row.speed)
    ? clampReadAloudSpeed(row.speed)
    : defaults.speed;

  let language = defaults.language;
  if (typeof row.language === 'string') {
    const trimmedLang = row.language.trim();
    if (trimmedLang.length >= 2 && trimmedLang.length <= 16 && !/[\u0000-\u001f\u007f]/.test(trimmedLang)) {
      language = trimmedLang;
    }
  }

  const skipCodeBlocks = typeof row.skipCodeBlocks === 'boolean'
    ? row.skipCodeBlocks
    : defaults.skipCodeBlocks;
  const backgroundPlayback = typeof row.backgroundPlayback === 'boolean'
    ? row.backgroundPlayback
    : defaults.backgroundPlayback;

  return {
    provider,
    environmentId,
    model,
    voice,
    speed,
    language,
    skipCodeBlocks,
    backgroundPlayback
  };
}

function parseModelInstallState(value: Object | undefined): SpeechSynthesisModelInstallState | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'downloadable') return 'downloadable';
  if (value === 'downloading') return 'downloading';
  if (value === 'verifying') return 'verifying';
  if (value === 'installed') return 'installed';
  return undefined;
}

function parseModelInstall(value: Object | undefined | null): SpeechSynthesisModelInstall | undefined {
  const row = optionalRecord(value);
  if (!row) return undefined;
  const state = parseModelInstallState(row.state);
  if (state === undefined) {
    return undefined;
  }
  const size = typeof row.size === 'number' && Number.isFinite(row.size) && row.size >= 0 ? row.size : 0;
  const install: SpeechSynthesisModelInstall = { state, size };
  if (typeof row.downloaded === 'number' && Number.isFinite(row.downloaded) && row.downloaded >= 0) {
    install.downloaded = row.downloaded;
  }
  if (typeof row.linkedFrom === 'string' && row.linkedFrom.length > 0) {
    install.linkedFrom = row.linkedFrom;
  }
  return install;
}

function parseStringArray(value: Object | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value as Object[]) {
    if (typeof entry === 'string' && entry.length > 0) {
      items.push(entry);
    }
  }
  return items;
}

function parseStringRecord(value: Object | undefined): Record<string, string> | undefined {
  const row = optionalRecord(value);
  if (!row) return undefined;
  const out: Record<string, string> = {};
  let hasAny = false;
  for (const key of Object.keys(row)) {
    const entry = row[key];
    if (typeof entry === 'string') {
      out[key] = entry;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function parseApiKeyProvider(value: Object | undefined): ReadAloudApiKeyProvider | null {
  if (typeof value !== 'string') return null;
  if (value === 'openai') return 'openai';
  if (value === 'xai') return 'xai';
  if (value === 'openrouter') return 'openrouter';
  if (value === 'elevenlabs') return 'elevenlabs';
  return null;
}

function parseWordTimings(value: Object | undefined): ReadAloudWordTimings | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'provider') return 'provider';
  if (value === 'boundary') return 'boundary';
  if (value === 'estimated') return 'estimated';
  return undefined;
}

export function parseSpeechSynthesisCatalog(value: Object | undefined | null): SpeechSynthesisCatalog {
  const row = optionalRecord(value);
  if (!row) {
    return {
      defaultModel: '',
      apiKeyProvider: null,
      supportsModelSelection: false,
      supportsVoiceSelection: false,
      speedAppliedByProvider: false,
      models: []
    };
  }
  const models: SpeechSynthesisCatalogModel[] = [];
  for (const item of compactObjects(row.models)) {
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!id || !name) continue;
    const entry: SpeechSynthesisCatalogModel = {
      id,
      name,
      voices: parseStringArray(item.voices)
    };
    if (typeof item.description === 'string' && item.description.length > 0) {
      entry.description = item.description;
    }
    const voiceNames = parseStringRecord(item.voiceNames);
    if (voiceNames !== undefined) {
      entry.voiceNames = voiceNames;
    }
    if (Array.isArray(item.languages)) {
      entry.languages = parseStringArray(item.languages);
    }
    if (typeof item.recommended === 'boolean') {
      entry.recommended = item.recommended;
    }
    const install = parseModelInstall(item.install);
    if (install !== undefined) {
      entry.install = install;
    }
    if (typeof item.speedAppliedByProvider === 'boolean') {
      entry.speedAppliedByProvider = item.speedAppliedByProvider;
    }
    models.push(entry);
  }
  const catalog: SpeechSynthesisCatalog = {
    defaultModel: typeof row.defaultModel === 'string' ? row.defaultModel.trim() : '',
    apiKeyProvider: parseApiKeyProvider(row.apiKeyProvider),
    supportsModelSelection: row.supportsModelSelection === true,
    supportsVoiceSelection: row.supportsVoiceSelection === true,
    speedAppliedByProvider: row.speedAppliedByProvider === true,
    models
  };
  const wordTimings = parseWordTimings(row.wordTimings);
  if (wordTimings !== undefined) {
    catalog.wordTimings = wordTimings;
  }
  const wordTimingModel = parseModelInstall(row.wordTimingModel);
  if (wordTimingModel !== undefined) {
    catalog.wordTimingModel = wordTimingModel;
  }
  if (typeof row.error === 'string' && row.error.length > 0) {
    catalog.error = row.error;
  }
  return catalog;
}

/** Whether synthesis already honors the speed setting; otherwise players speed up playback. */
export function speechSpeedAppliedByProvider(catalog: SpeechSynthesisCatalog, model: string): boolean {
  for (let i = 0; i < catalog.models.length; i++) {
    const entry = catalog.models[i];
    if (entry.id === model) {
      if (entry.speedAppliedByProvider !== undefined) {
        return entry.speedAppliedByProvider;
      }
      break;
    }
  }
  return catalog.speedAppliedByProvider;
}

/** Builds a scoped cache key binding a synthesis catalog to a specific environment, base URL, and provider. */
export function buildSynthesisCatalogCacheKey(
  environmentId: string,
  base: string,
  provider: SpeechSynthesisProvider
): string {
  const normEnv = typeof environmentId === 'string' ? environmentId.trim() : '';
  const normBase = typeof base === 'string' ? base.trim().replace(/\/+$/, '') : '';
  return normEnv + '\n' + normBase + '\n' + provider;
}

/** Resolves a synthesis model ID against the provider's catalog without leaking models across providers. */
export function resolveSynthesisModel(
  _provider: SpeechSynthesisProvider,
  requestedModel: string,
  catalog: SpeechSynthesisCatalog
): string {
  const trimmed = typeof requestedModel === 'string' ? requestedModel.trim() : '';
  if (trimmed.length > 0) {
    if (catalog.models.length === 0) {
      return trimmed;
    }
    for (let i = 0; i < catalog.models.length; i++) {
      if (catalog.models[i].id === trimmed) {
        return trimmed;
      }
    }
  }
  if (catalog.defaultModel.length > 0) {
    return catalog.defaultModel;
  }
  if (catalog.models.length > 0) {
    return catalog.models[0].id;
  }
  return '';
}

/** Resolves a synthesis voice ID against the chosen model in the catalog so incompatible voices are cleared. */
export function resolveSynthesisVoice(
  requestedVoice: string,
  resolvedModel: string,
  catalog: SpeechSynthesisCatalog
): string {
  const trimmed = typeof requestedVoice === 'string' ? requestedVoice.trim() : '';
  if (trimmed.length === 0) return '';
  if (catalog.models.length === 0) return trimmed;
  for (let i = 0; i < catalog.models.length; i++) {
    const entry = catalog.models[i];
    if (entry.id === resolvedModel) {
      if (entry.voices.length === 0) return trimmed;
      for (let j = 0; j < entry.voices.length; j++) {
        if (entry.voices[j] === trimmed) return trimmed;
      }
      return '';
    }
  }
  return '';
}

export function parseSpeechSynthesisTimings(value: Object | undefined | null): SpeechSynthesisTimings {
  const row = optionalRecord(value);
  if (!row) {
    return { words: [], done: false };
  }
  const words: SpeechSynthesisWord[] = [];
  for (const item of compactObjects(row.words)) {
    const start = typeof item.start === 'number' && Number.isInteger(item.start) ? item.start : -1;
    const end = typeof item.end === 'number' && Number.isInteger(item.end) ? item.end : -1;
    const startSeconds = typeof item.startSeconds === 'number' && Number.isFinite(item.startSeconds)
      ? item.startSeconds : NaN;
    const endSeconds = typeof item.endSeconds === 'number' && Number.isFinite(item.endSeconds)
      ? item.endSeconds : NaN;
    if (start < 0 || end < start || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
      continue;
    }
    words.push({ start, end, startSeconds, endSeconds });
  }
  const timings: SpeechSynthesisTimings = {
    words,
    done: row.done === true
  };
  if (Array.isArray(row.levels)) {
    const levels: SpeechSynthesisLevel[] = [];
    for (const item of compactObjects(row.levels)) {
      const seconds = typeof item.seconds === 'number' && Number.isFinite(item.seconds) ? item.seconds : NaN;
      const level = typeof item.level === 'number' && Number.isFinite(item.level) ? item.level : NaN;
      if (!Number.isFinite(seconds) || !Number.isFinite(level)) continue;
      levels.push({ seconds, level });
    }
    timings.levels = levels;
  }
  if (typeof row.durationSeconds === 'number' && Number.isFinite(row.durationSeconds) && row.durationSeconds >= 0) {
    timings.durationSeconds = row.durationSeconds;
  }
  return timings;
}

export function formatSpeechSynthesisError(provider: SpeechSynthesisProvider, reason: string): string {
  const name = readAloudProviderLabel(provider);
  if (reason === 'missing-key') {
    return '请在「设置 → 语音」中配置 ' + name + ' 的 API Key。';
  }
  if (reason === 'unreadable-key') {
    return '请先解锁所选环境上的 API Key 凭据库，未向 ' + name + ' 发送任何文本。';
  }
  if (reason === 'key-changed') {
    return name + ' 的 API Key 已变更，请重新开始朗读。';
  }
  if (reason === 'rejected-key') {
    return name + ' 拒绝了当前 API Key，请检查权限与账单状态。';
  }
  if (reason === 'rate-limit') {
    return name + ' 已达到使用额度或频率限制，请稍后再试。';
  }
  if (reason === 'model-unavailable') {
    return '请在「设置 → 语音」中选择可用的 ' + name + ' 语音模型。';
  }
  if (reason === 'missing-model') {
    return '请先在「设置 → 语音」中下载本地语音模型。';
  }
  if (reason === 'unavailable') {
    return name + ' 暂时无法生成语音，请稍后再试。';
  }
  return name + ' 语音合成失败，请稍后再试。';
}

export function resolveEffectivePlaybackRate(targetSpeed: number, speedAppliedByProvider: boolean): number {
  if (speedAppliedByProvider) return 1;
  return clampReadAloudSpeed(targetSpeed);
}

export function needsClientSpeedAdjustment(targetSpeed: number, speedAppliedByProvider: boolean): boolean {
  const effectiveRate = resolveEffectivePlaybackRate(targetSpeed, speedAppliedByProvider);
  return Math.abs(effectiveRate - 1) > 0.001;
}

export function buildSynthesisAudioUrl(httpBase: string, token: string): string {
  if (typeof httpBase !== 'string') {
    throw new Error('朗读音频服务地址无效');
  }
  const base = httpBase.trim().replace(/\/+$/, '');
  if (!base || /[\u0000-\u001f\u007f]/.test(base) || !/^https?:\/\/[^/\s]+/i.test(base)) {
    throw new Error('朗读音频服务地址无效');
  }
  if (typeof token !== 'string' || token.length === 0 || token.trim().length === 0 ||
    /[\u0000-\u001f\u007f]/.test(token)) {
    throw new Error('朗读音频令牌无效');
  }
  return base + SPEECH_SYNTHESIS_AUDIO_PATH + '?token=' + encodeURIComponent(token);
}

export function isOwnedReadAloudTempName(name: string): boolean {
  return /^ra-[a-zA-Z0-9_-]+\.mp3$/.test(name);
}

export function findActiveWordIndex(words: SpeechSynthesisWord[], elapsedSeconds: number): number {
  if (words.length === 0 || !Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    return -1;
  }
  if (elapsedSeconds < words[0].startSeconds) {
    return -1;
  }
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (words[mid].startSeconds <= elapsedSeconds) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

// --- Markdown -> Spoken Text & Sentence Extraction ---

const SENTENCE_END_RE: RegExp = /[.!?؟۔।॥…:;。！？：；]["'”’)\]）」』]*$/u;
const HORIZONTAL_RULE_RE: RegExp = /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const REF_DEF_RE: RegExp = /^\s{0,3}\[[^\]]+\]:\s*\S+/;
const TABLE_SEP_RE: RegExp = /^\s*\|?[\s:-]+(?:\|[\s:-]+)+\|?\s*$/;
const FENCE_OPEN_RE: RegExp = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE: RegExp = /^\s{0,3}#{1,6}\s+(.*)$/;
const LIST_ITEM_RE: RegExp = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const BLOCKQUOTE_RE: RegExp = /^\s{0,3}>+\s?(.*)$/;
const GITHUB_ALERT_RE: RegExp = /^\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripMarkdownImagesAndLinks(input: string): string {
  let out = '';
  let i = 0;
  const len = input.length;
  while (i < len) {
    const isImage = input.charAt(i) === '!' && i + 1 < len && input.charAt(i + 1) === '[';
    const isLinkStart = input.charAt(i) === '[';
    if (!isImage && !isLinkStart) {
      out += input.charAt(i);
      i += 1;
      continue;
    }
    const labelStart = isImage ? i + 2 : i + 1;
    let depth = 1;
    let j = labelStart;
    while (j < len && depth > 0) {
      const ch = input.charAt(j);
      if (ch === '\\' && j + 1 < len) {
        j += 2;
        continue;
      }
      if (ch === '[') depth += 1;
      else if (ch === ']') depth -= 1;
      if (depth > 0) j += 1;
    }
    if (depth !== 0) {
      out += input.charAt(i);
      i += 1;
      continue;
    }
    const label = input.slice(labelStart, j);
    const afterBracket = j + 1;
    // Inline link/image: [label](url) or ![alt](url)
    if (afterBracket < len && input.charAt(afterBracket) === '(') {
      let pDepth = 1;
      let k = afterBracket + 1;
      while (k < len && pDepth > 0) {
        const ch = input.charAt(k);
        if (ch === '\\' && k + 1 < len) {
          k += 2;
          continue;
        }
        if (ch === '(') pDepth += 1;
        else if (ch === ')') pDepth -= 1;
        if (pDepth > 0) k += 1;
      }
      if (pDepth === 0) {
        if (!isImage) {
          out += stripMarkdownImagesAndLinks(label);
        }
        i = k + 1;
        continue;
      }
    }
    // Reference link/image: [label][ref] or ![alt][ref]
    if (afterBracket < len && input.charAt(afterBracket) === '[') {
      const closeRef = input.indexOf(']', afterBracket + 1);
      if (closeRef >= 0) {
        if (!isImage) {
          out += stripMarkdownImagesAndLinks(label);
        }
        i = closeRef + 1;
        continue;
      }
    }
    out += input.charAt(i);
    i += 1;
  }
  return out;
}

function stripInlineCodeSpans(input: string): string {
  let out = '';
  let i = 0;
  const len = input.length;
  while (i < len) {
    if (input.charAt(i) !== '`') {
      out += input.charAt(i);
      i += 1;
      continue;
    }
    let tickLen = 0;
    while (i + tickLen < len && input.charAt(i + tickLen) === '`') {
      tickLen += 1;
    }
    const fence = input.slice(i, i + tickLen);
    const closeIdx = input.indexOf(fence, i + tickLen);
    if (closeIdx < 0) {
      out += fence;
      i += tickLen;
      continue;
    }
    const inner = input.slice(i + tickLen, closeIdx);
    const trimmed = inner.length >= 2 && inner.startsWith(' ') && inner.endsWith(' ') && inner.trim().length > 0
      ? inner.slice(1, inner.length - 1)
      : inner;
    out += trimmed;
    i = closeIdx + tickLen;
  }
  return out;
}

function stripInlineMarkdown(raw: string): string {
  let s = raw;
  // Convert HTML <br> breaks into newlines before stripping other tags.
  s = s.replace(/<\/?br\s*\/?>/gi, '\n');
  // Strip HTML comments.
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  // Autolinks <https://...> or <mailto:...>
  s = s.replace(/<(https?:\/\/[^>\s]+)>/gi, '$1');
  s = s.replace(/<([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})>/g, '$1');
  // Strip remaining HTML tags.
  s = s.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  // Strip images completely, unwrap links [label](url) -> label.
  s = stripMarkdownImagesAndLinks(s);
  // Strip inline code backticks.
  s = stripInlineCodeSpans(s);
  // Strip emphasis, bold, strikethrough.
  s = s.replace(/\*\*\*([^*\n]+?)\*\*\*/g, '$1');
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '$1');
  s = s.replace(/___([^_\n]+?)___/g, '$1');
  s = s.replace(/__([^_\n]+?)__/g, '$1');
  s = s.replace(/~~([^~\n]+?)~~/g, '$1');
  s = s.replace(/\*([^*\n]+?)\*/g, '$1');
  s = s.replace(/(^|[\s([{"'“‘（【])_([^_\n]+?)_(?=$|[\s.,!?;:)\]}"'”’）】。！？，；：])/g, '$1$2');
  // Unescape markdown backslash escapes.
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1');
  s = decodeBasicHtmlEntities(s);
  return s;
}

function splitTableRowCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, trimmed.length - 1);
  }
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed.charAt(i);
    if (ch === '\\' && i + 1 < trimmed.length && trimmed.charAt(i + 1) === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function splitBlockIntoSentences(blockText: string): string[] {
  const sentences: string[] = [];
  const subLines = blockText.split('\n');
  for (let i = 0; i < subLines.length; i++) {
    let clean = subLines[i].replace(/[ \t]+/g, ' ').trim();
    if (!clean) continue;
    if (!SENTENCE_END_RE.test(clean)) {
      clean = clean + '.';
    }
    const splitRe = /[.!?…]["'”’)\]]*(?=\s+|$)|[؟۔।॥](?=\s+|$)|[。！？]["'”’）」』]*/gu;
    let lastEnd = 0;
    let match: RegExpExecArray | null = splitRe.exec(clean);
    while (match !== null) {
      const end = match.index + match[0].length;
      const piece = clean.slice(lastEnd, end).trim();
      if (piece) {
        appendBoundedSentences(sentences, piece);
      }
      lastEnd = end;
      match = splitRe.exec(clean);
    }
    if (lastEnd < clean.length) {
      const tail = clean.slice(lastEnd).trim();
      if (tail) {
        appendBoundedSentences(sentences, tail);
      }
    }
  }
  return sentences;
}

function appendBoundedSentences(out: string[], piece: string): void {
  if (piece.length <= CORE_SPEECH_MAX_CHUNK_CHARS) {
    out.push(piece);
    return;
  }
  const chunks = splitReadAloudSpans(piece, CORE_SPEECH_MAX_CHUNK_CHARS);
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].text.length > 0) {
      out.push(chunks[i].text);
    }
  }
}

export function extractReadAloudSpeech(markdown: string, skipCodeBlocks: boolean): ReadAloudExtractedSpeech {
  if (!markdown || !markdown.trim()) {
    return { text: '', sentences: [] };
  }
  const normalized = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const rawBlocks: string[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return;
    const joined = stripInlineMarkdown(paragraphLines.join(' '));
    if (joined.trim()) {
      rawBlocks.push(joined);
    }
    paragraphLines = [];
  };

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let fenceLang = '';
  let codeLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (inFence) {
      const trimmedEnd = line.trim();
      let isClosing = false;
      if (trimmedEnd.length >= fenceLen) {
        let allFence = true;
        for (let c = 0; c < trimmedEnd.length; c++) {
          if (trimmedEnd.charAt(c) !== fenceChar) {
            allFence = false;
            break;
          }
        }
        isClosing = allFence;
      }
      if (isClosing) {
        if (!skipCodeBlocks && fenceLang !== 'mermaid' && codeLines.length > 0) {
          for (let k = 0; k < codeLines.length; k++) {
            const codeLine = codeLines[k].trim();
            if (codeLine) rawBlocks.push(codeLine);
          }
        }
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        fenceLang = '';
        codeLines = [];
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const info = fenceMatch[2].trim();
      // Backtick info strings cannot contain backticks per CommonMark.
      if (marker.charAt(0) !== '`' || info.indexOf('`') < 0) {
        flushParagraph();
        inFence = true;
        fenceChar = marker.charAt(0);
        fenceLen = marker.length;
        const spaceIdx = info.search(/\s/);
        fenceLang = (spaceIdx >= 0 ? info.slice(0, spaceIdx) : info).toLowerCase();
        codeLines = [];
        continue;
      }
    }

    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    if (HORIZONTAL_RULE_RE.test(line) || REF_DEF_RE.test(line)) {
      flushParagraph();
      continue;
    }

    // Check markdown table (current line has '|' and either next line is separator or we're on a separator).
    if (TABLE_SEP_RE.test(line)) {
      flushParagraph();
      continue;
    }
    if (line.indexOf('|') >= 0 && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      flushParagraph();
      // Consume table header, separator, and consecutive pipe rows.
      let rowIdx = i;
      while (rowIdx < lines.length && lines[rowIdx].trim().length > 0 && lines[rowIdx].indexOf('|') >= 0) {
        if (!TABLE_SEP_RE.test(lines[rowIdx])) {
          const cells = splitTableRowCells(lines[rowIdx]);
          const cleanedCells: string[] = [];
          for (let c = 0; c < cells.length; c++) {
            const cleaned = stripInlineMarkdown(cells[c]).replace(/\s+/g, ' ').trim();
            if (cleaned) cleanedCells.push(cleaned);
          }
          if (cleanedCells.length > 0) {
            rawBlocks.push(cleanedCells.join(', '));
          }
        }
        rowIdx += 1;
      }
      i = rowIdx - 1;
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      flushParagraph();
      const headingText = headingMatch[1].replace(/\s+#+\s*$/, '');
      const cleaned = stripInlineMarkdown(headingText);
      if (cleaned.trim()) rawBlocks.push(cleaned);
      continue;
    }

    const quoteMatch = BLOCKQUOTE_RE.exec(line);
    if (quoteMatch) {
      flushParagraph();
      const inner = quoteMatch[1].trim();
      if (inner && !GITHUB_ALERT_RE.test(inner)) {
        const cleaned = stripInlineMarkdown(inner);
        if (cleaned.trim()) rawBlocks.push(cleaned);
      }
      continue;
    }

    const listMatch = LIST_ITEM_RE.exec(line);
    if (listMatch) {
      flushParagraph();
      const cleaned = stripInlineMarkdown(listMatch[1]);
      if (cleaned.trim()) rawBlocks.push(cleaned);
      continue;
    }

    paragraphLines.push(line.trim());
  }

  // Handle unclosed code fence at EOF.
  if (inFence && !skipCodeBlocks && fenceLang !== 'mermaid' && codeLines.length > 0) {
    for (let k = 0; k < codeLines.length; k++) {
      const codeLine = codeLines[k].trim();
      if (codeLine) rawBlocks.push(codeLine);
    }
  } else {
    flushParagraph();
  }

  const allSentenceStrings: string[] = [];
  for (let b = 0; b < rawBlocks.length; b++) {
    const pieces = splitBlockIntoSentences(rawBlocks[b]);
    for (let p = 0; p < pieces.length; p++) {
      allSentenceStrings.push(pieces[p]);
    }
  }

  let fullText = '';
  const sentences: ReadAloudSentenceSpan[] = [];
  for (let idx = 0; idx < allSentenceStrings.length; idx++) {
    const sentenceText = allSentenceStrings[idx];
    if (fullText.length > 0) {
      fullText += '\n';
    }
    const start = fullText.length;
    fullText += sentenceText;
    const end = fullText.length;
    sentences.push({
      index: idx,
      start,
      end,
      text: sentenceText
    });
  }

  return {
    text: fullText,
    sentences
  };
}

/** Splits text at sentence boundaries below `limit` while respecting UTF-16 surrogate pairs. */
export function splitReadAloudSpans(input: string, limit: number = 3500): ReadAloudTextSpan[] {
  const safeLimit = Math.max(2, Math.floor(Number.isFinite(limit) ? limit : 3500));
  const spans: ReadAloudTextSpan[] = [];
  let rest = input.trim();
  let offset = input.length - input.trimStart().length;

  while (rest.length > safeLimit) {
    const windowStr = rest.slice(0, safeLimit + 1);
    const sentenceRe = /[.!?]["'”’)\]]*(?=\s)|[؟۔।॥](?=\s)|[。！？]["'”’）」』]?[”’）」』]*/gu;
    let bestSentenceEnd = -1;
    let match: RegExpExecArray | null = sentenceRe.exec(windowStr);
    while (match !== null) {
      const endPos = match.index + match[0].length;
      if (endPos <= safeLimit) {
        bestSentenceEnd = endPos;
      }
      match = sentenceRe.exec(windowStr);
    }

    const part = rest.slice(0, safeLimit);
    let at = bestSentenceEnd > 0 ? bestSentenceEnd : part.lastIndexOf(' ');
    if (at <= 0) {
      at = part.lastIndexOf('\n');
    }
    if (at <= 0) {
      at = safeLimit;
    }
    if (at > 1 && isHighSurrogate(rest.charCodeAt(at - 1))) {
      at -= 1;
    }

    const piece = rest.slice(0, at).trim();
    if (piece.length > 0) {
      spans.push({ start: offset, text: piece });
    }
    const next = rest.slice(at);
    const trimmedNext = next.trim();
    const leadingSkipped = next.length - next.trimStart().length;
    offset += at + leadingSkipped;
    rest = trimmedNext;
  }

  if (rest.length > 0) {
    spans.push({ start: offset, text: rest });
  }
  return spans;
}

export function splitReadAloudText(input: string, limit: number = 3500): string[] {
  const spans = splitReadAloudSpans(input, limit);
  const result: string[] = [];
  for (let i = 0; i < spans.length; i++) {
    result.push(spans[i].text);
  }
  return result;
}
