import { compactObjects, optionalRecord, parseModelSelection, record, text } from './Wire';

export const VOICE_CONTROL_TIMEOUT_MS: number = 30000;
export const VOICE_CLOUD_TRANSCRIBE_TIMEOUT_MS: number = 130000;
export const VOICE_ENV_INFERENCE_TIMEOUT_MS: number = 1800000;
export const VOICE_MODEL_DOWNLOAD_TIMEOUT_MS: number = 1800000;
export const VOICE_STREAM_RESPONSE_TIMEOUT_MS: number = 120000;
export const VOICE_RETRY_BUFFER_TTL_MS: number = 600000;
export const VOICE_PCM_SAMPLE_RATE: number = 16000;
export const VOICE_REMOTE_MAX_SECONDS: number = 300;
export const VOICE_MAX_S16_SAMPLES: number = VOICE_PCM_SAMPLE_RATE * VOICE_REMOTE_MAX_SECONDS;
export const VOICE_MAX_S16_BYTES: number = VOICE_MAX_S16_SAMPLES * 2;
export const VOICE_STREAM_MAX_CHUNK_BYTES: number = VOICE_PCM_SAMPLE_RATE * 4;
export const VOICE_SPEECH_MAX_OPTIONS_BYTES: number = 128000;

export type CloudSpeechProvider = 'openai' | 'xai' | 'openrouter';

export const CLOUD_SPEECH_PROVIDERS: CloudSpeechProvider[] = ['openai', 'xai', 'openrouter'];

export const CLOUD_SPEECH_LANGUAGES: string[] = [
  'ar', 'bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'fa', 'fi', 'fr',
  'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'mk', 'ms', 'nl', 'pl', 'pt',
  'ro', 'ru', 'sk', 'sv', 'th', 'tr', 'uk', 'ur', 'vi', 'zh'
];

export function cloudSpeechLabel(provider: CloudSpeechProvider): string {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'xai') return 'Grok Voice Transcribe';
  return 'OpenRouter';
}

export function cloudSpeechProviderName(provider: CloudSpeechProvider): string {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'xai') return 'xAI';
  return 'OpenRouter';
}

export function isCloudSpeechProvider(value: string): boolean {
  return value === 'openai' || value === 'xai' || value === 'openrouter';
}

const CLOUD_API_KEY_PATTERN: RegExp = /^(?![a-z][a-z\d+.-]*:\/\/)[!-~]+$/i;
const CLOUD_MODEL_ID_PATTERN: RegExp = /^(?!openrouter\/)[a-z\d][a-z\d.-]*\/[a-z\d][a-z\d._-]*$/i;

export function isValidCloudSpeechApiKey(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 4096 && CLOUD_API_KEY_PATTERN.test(trimmed);
}

export function isValidCloudSpeechModelId(value: string): boolean {
  return value.length >= 3 && value.length <= 160 && CLOUD_MODEL_ID_PATTERN.test(value);
}

export function cloudSpeechDisclosureText(provider: CloudSpeechProvider, environmentLabel: string): string {
  const env = environmentLabel.trim() || '所选环境';
  if (provider === 'openai') {
    return '录音将通过「' + env + '」使用该环境保存的 OpenAI API Key 发往 OpenAI（gpt-transcribe）进行转写，数据受 OpenAI 隐私条款约束。可随时在「设置 → 语音」切回本机。';
  }
  if (provider === 'xai') {
    return '录音将通过「' + env + '」使用该环境保存的 xAI API Key 发往 xAI（Grok Voice Transcribe）进行转写，数据受 xAI 隐私条款约束。可随时在「设置 → 语音」切回本机。';
  }
  return '录音将通过「' + env + '」使用该环境保存的 OpenRouter API Key 发往 OpenRouter 所选模型（启用 ZDR 路由）进行转写，数据受 OpenRouter 及底层模型提供方条款约束。可随时在「设置 → 语音」切回本机。';
}

export class VoiceCancelledError extends Error {
  readonly cancelled: boolean = true;
  constructor(message: string = '语音操作已取消') {
    super(message);
    this.name = 'VoiceCancelledError';
  }
}

export class VoiceAbortSignal {
  private isAborted: boolean = false;
  private listeners: Set<() => void> = new Set();

  get aborted(): boolean {
    return this.isAborted;
  }

  onAbort(listener: () => void): () => void {
    if (this.isAborted) {
      try { listener(); } catch (_) {}
      return (): void => {};
    }
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  trigger(): void {
    if (this.isAborted) return;
    this.isAborted = true;
    const snapshot = Array.from(this.listeners);
    this.listeners.clear();
    for (const listener of snapshot) {
      try { listener(); } catch (_) {}
    }
  }
}

export class VoiceAbortController {
  readonly signal: VoiceAbortSignal = new VoiceAbortSignal();

  abort(): void {
    this.signal.trigger();
  }
}

export type VoiceHttpMethod = 'GET' | 'POST';

export interface VoiceHttpClient {
  ready: boolean;
  generationValue(): number;
  activeEnvironmentId(): string;
  supports(name: string): boolean;
  canScope(scope: string): boolean | undefined;
  hasConfiguredTextGenerationModel(): boolean;
  voiceHttpJson(
    path: string,
    method: VoiceHttpMethod,
    body?: string,
    timeoutMs?: number,
    signal?: VoiceAbortSignal
  ): Promise<Object>;
  httpBinary(
    path: string,
    body: ArrayBuffer,
    contentType?: string,
    timeoutMs?: number,
    signal?: VoiceAbortSignal
  ): Promise<Object>;
  voiceStreamUrl(signal?: VoiceAbortSignal): Promise<string>;
}

export interface VoiceGrantProvider {
  getAudioGrant(): VoiceGrant | null;
  getCleanupGrant(): string | null;
  getPrefs(): VoicePrefs;
}

// Pure TS UTF-8 encoder (ArkTS-safe; never uses TextEncoder).
export function encodeUtf8(value: string): Uint8Array {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 < value.length) {
        const low = value.charCodeAt(index + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          index++;
          const point = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
          bytes.push(
            0xf0 | (point >> 18),
            0x80 | ((point >> 12) & 0x3f),
            0x80 | ((point >> 6) & 0x3f),
            0x80 | (point & 0x3f)
          );
          continue;
        }
      }
      // Unpaired high surrogate -> U+FFFD replacement bytes
      bytes.push(0xef, 0xbf, 0xbd);
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Unpaired low surrogate -> U+FFFD replacement bytes
      bytes.push(0xef, 0xbf, 0xbd);
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return Uint8Array.from(bytes);
}

export interface SpeechCustomWordEntry {
  term: string;
  aliases: string[];
}

export interface SpeechTranscriptionOptions {
  speechLanguage: string;
  speechTranslateToEnglish: boolean;
  speechCustomWords: SpeechCustomWordEntry[];
  speechHints?: string[];
  speechRemoveFillerWords: boolean;
  speechCorrectionWord?: string;
  speechSilenceFiltering: boolean;
}

export function defaultSpeechTranscriptionOptions(): SpeechTranscriptionOptions {
  return {
    speechLanguage: 'auto',
    speechTranslateToEnglish: false,
    speechCustomWords: [],
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true
  };
}

export interface SpeechPostProcessingPromptSettings {
  mode: 'default' | 'custom';
  customInstructions: string;
}

export interface SpeechPostProcessingOptions {
  speechCustomWords: SpeechCustomWordEntry[];
  speechPostProcessingPrompt: SpeechPostProcessingPromptSettings;
  speechCorrectionWord?: string;
}

export interface VoicePostProcessDraftSelection {
  start: number;
  end: number;
}

export interface VoicePostProcessDraftContext {
  text: string;
  selection: VoicePostProcessDraftSelection;
}

export interface EnvironmentSpeechPostProcessingRequest {
  options: SpeechPostProcessingOptions;
  transcript: string;
  draft: VoicePostProcessDraftContext;
}

export function defaultSpeechPostProcessingOptions(): SpeechPostProcessingOptions {
  return {
    speechCustomWords: [],
    speechPostProcessingPrompt: {
      mode: 'default',
      customInstructions: ''
    }
  };
}

export function buildPostProcessingDraftContext(
  draftText: string,
  selection: VoicePostProcessDraftSelection
): VoicePostProcessDraftContext {
  const limit = 1024;
  const start = Math.max(0, Math.min(selection.start, draftText.length));
  const end = Math.max(start, Math.min(selection.end, draftText.length));
  const before = draftText.slice(Math.max(0, start - limit), start);
  const selected = draftText.slice(start, Math.min(end, start + limit));
  const after = draftText.slice(end, end + limit);
  return {
    text: before + selected + after,
    selection: {
      start: before.length,
      end: before.length + selected.length
    }
  };
}

function clampUnitFloat(sample: number): number {
  if (sample < -1) return -1;
  if (sample > 1) return 1;
  return sample;
}

// Single-allocation binary framing: [uint32LE metaLen][UTF-8 JSON meta][Float32LE PCM].
// DataView.setFloat32 avoids alignment traps when (4 + metaLen) % 4 !== 0 and eliminates intermediate Float32Array copies.
export function encodeS16ChunksToSpeechPcmRequest(
  chunks: Uint8Array[],
  options: SpeechTranscriptionOptions
): ArrayBuffer {
  const metaBytes = encodeUtf8(JSON.stringify(options));
  if (metaBytes.byteLength > VOICE_SPEECH_MAX_OPTIONS_BYTES) {
    throw new Error('语音转写参数超出上限');
  }
  let totalBytes = 0;
  for (let i = 0; i < chunks.length; i++) {
    totalBytes += chunks[i].byteLength;
  }
  const totalSamples = Math.min(VOICE_MAX_S16_SAMPLES, Math.floor(totalBytes / 2));
  if (totalSamples <= 0) {
    throw new Error('录音音频为空');
  }
  const metaLen = metaBytes.byteLength;
  const buffer = new ArrayBuffer(4 + metaLen + totalSamples * 4);
  const view = new DataView(buffer);
  view.setUint32(0, metaLen, true);
  new Uint8Array(buffer, 4, metaLen).set(metaBytes);

  let outOffset = 4 + metaLen;
  let writtenSamples = 0;
  let hasCarry = false;
  let carryLow = 0;
  for (let c = 0; c < chunks.length && writtenSamples < totalSamples; c++) {
    const chunk = chunks[c];
    const len = chunk.byteLength;
    let i = 0;
    if (hasCarry && len > 0) {
      const combined = carryLow | (chunk[0] << 8);
      const signed = combined >= 0x8000 ? combined - 0x10000 : combined;
      view.setFloat32(outOffset, clampUnitFloat(signed / 32768), true);
      outOffset += 4;
      writtenSamples++;
      hasCarry = false;
      i = 1;
    }
    const chunkView = new DataView(chunk.buffer, chunk.byteOffset, len);
    while (i + 1 < len && writtenSamples < totalSamples) {
      const sample = chunkView.getInt16(i, true);
      view.setFloat32(outOffset, clampUnitFloat(sample / 32768), true);
      outOffset += 4;
      writtenSamples++;
      i += 2;
    }
    if (i < len && writtenSamples < totalSamples) {
      carryLow = chunk[i];
      hasCarry = true;
    }
  }
  return buffer;
}

export interface S16ToFloat32Result {
  bytes: Uint8Array;
  carryByte: number;
  samples: number;
}

export function s16ChunkToFloat32Bytes(chunk: Uint8Array, carryByte: number = -1): S16ToFloat32Result {
  const hasCarry = carryByte >= 0;
  const totalBytes = chunk.byteLength + (hasCarry ? 1 : 0);
  const samples = Math.floor(totalBytes / 2);
  if (samples <= 0) {
    const nextCarry = hasCarry ? carryByte : (chunk.byteLength === 1 ? chunk[0] : -1);
    return { bytes: new Uint8Array(0), carryByte: nextCarry, samples: 0 };
  }
  const out = new Uint8Array(samples * 4);
  const outView = new DataView(out.buffer);
  let outOffset = 0;
  let index = 0;
  if (hasCarry) {
    const combined = (carryByte & 0xff) | (chunk[0] << 8);
    const signed = combined >= 0x8000 ? combined - 0x10000 : combined;
    outView.setFloat32(outOffset, clampUnitFloat(signed / 32768), true);
    outOffset += 4;
    index = 1;
  }
  const inView = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  while (index + 1 < chunk.byteLength) {
    const sample = inView.getInt16(index, true);
    outView.setFloat32(outOffset, clampUnitFloat(sample / 32768), true);
    outOffset += 4;
    index += 2;
  }
  const nextCarry = index < chunk.byteLength ? chunk[index] : -1;
  return { bytes: out, carryByte: nextCarry, samples };
}

export class EnvironmentHttpError extends Error {
  readonly status: number;
  readonly tag: string;
  readonly reason: string;
  readonly provider?: string;
  readonly detail?: string;
  readonly requiredScope?: string;
  readonly rawBody: string;

  constructor(
    status: number,
    tag: string,
    reason: string,
    message: string,
    rawBody: string,
    provider?: string,
    detail?: string,
    requiredScope?: string
  ) {
    super(message);
    this.name = 'EnvironmentHttpError';
    this.status = status;
    this.tag = tag;
    this.reason = reason;
    this.rawBody = rawBody;
    this.provider = provider;
    this.detail = detail;
    this.requiredScope = requiredScope;
  }
}

export interface FormattedVoiceHttpError {
  message: string;
  action: 'retry' | 'voice-settings' | null;
  code: 'host-offline' | 'scope-missing' | 'cloud-error' | 'unavailable' | 'transcription-failed' | 'model-missing';
}

function optionalStringField(row: Record<string, Object>, key: string): string | undefined {
  const val = row[key];
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

export function formatCloudSpeechReason(provider: string | undefined, reason: string): string {
  const name = provider === 'openai' ? 'OpenAI' : provider === 'xai' ? 'xAI' : provider === 'openrouter' ? 'OpenRouter' : '云端服务';
  if (reason === 'missing-key') return '请先在「设置 → 语音」添加 ' + name + ' API Key。';
  if (reason === 'key-changed') return name + ' API Key 在录音发送前已变更，请重试。';
  if (reason === 'unreadable-key') return '无法读取 ' + name + ' API Key，请在宿主机解锁凭据或在「设置 → 语音」更新（未发送音频）。';
  if (reason === 'rejected-key') return name + ' 拒绝了当前 API Key，请在「设置 → 语音」检查权限与额度。';
  if (reason === 'rate-limit') return name + ' 触发频率或额度限制，请稍后重试。';
  if (reason === 'model-unavailable') return '所选模型在 ' + name + ' 当前不可用，请在「设置 → 语音」更换模型。';
  return name + ' 暂无法完成转写，请稍后重试。';
}

export function parseEnvironmentHttpError(status: number, rawBody: string): EnvironmentHttpError {
  const trimmed = (rawBody || '').trim();
  let row: Record<string, Object> | undefined = undefined;
  if (trimmed.length > 0) {
    try {
      const parsed = JSON.parse(trimmed) as Object;
      row = optionalRecord(parsed);
    } catch (_) {}
  }

  const rawTag = row ? optionalStringField(row, '_tag') : undefined;
  const rawCode = row ? optionalStringField(row, 'code') : undefined;
  const rawReason = row ? optionalStringField(row, 'reason') : undefined;
  const rawProvider = row ? optionalStringField(row, 'provider') : undefined;
  const rawDetail = row ? (optionalStringField(row, 'detail') || optionalStringField(row, 'message')) : undefined;
  const rawRequiredScope = row
    ? (optionalStringField(row, 'requiredPermission') || optionalStringField(row, 'requiredScope'))
    : undefined;

  if (rawTag === 'CloudSpeechError' || (status === 422 && rawProvider && rawReason)) {
    const reason = rawReason || 'unavailable';
    return new EnvironmentHttpError(
      status,
      'CloudSpeechError',
      reason,
      formatCloudSpeechReason(rawProvider, reason),
      rawBody,
      rawProvider,
      rawDetail,
      undefined
    );
  }

  if (rawTag === 'EnvironmentScopeRequiredError' || rawCode === 'insufficient_scope' || (status === 403 && rawRequiredScope)) {
    const scope = rawRequiredScope || 'orchestration:operate';
    return new EnvironmentHttpError(
      status,
      'EnvironmentScopeRequiredError',
      'insufficient_scope',
      '当前连接缺少所需权限（' + scope + '）',
      rawBody,
      undefined,
      rawDetail,
      scope
    );
  }

  if (rawTag === 'EnvironmentConnectApprovalPendingError' || rawCode === 'connect_approval_pending') {
    return new EnvironmentHttpError(
      status,
      'EnvironmentConnectApprovalPendingError',
      'connect_approval_pending',
      '此设备尚待宿主机审批通过',
      rawBody,
      undefined,
      rawDetail,
      undefined
    );
  }

  if (rawTag === 'EnvironmentRequestInvalidError' || rawCode === 'invalid_request' || status === 400) {
    const reason = rawReason || 'invalid_request';
    let message = '服务端拒绝了请求（' + reason + '）';
    if (reason === 'invalid_audio') message = '音频格式无效或超过时长上限，请重试';
    else if (reason === 'speech_unavailable') message = '宿主机当前平台不支持本地语音转写';
    else if (reason === 'speech_busy') message = '宿主机正在处理另一段语音或模型任务，请稍后重试';
    else if (reason === 'invalid_command') message = '所选语音模型不存在或参数无效';
    return new EnvironmentHttpError(
      status,
      'EnvironmentRequestInvalidError',
      reason,
      message,
      rawBody,
      undefined,
      rawDetail,
      undefined
    );
  }

  if (status === 413) {
    return new EnvironmentHttpError(
      status,
      'PayloadTooLarge',
      'invalid_audio',
      '录音超过 5 分钟上限，服务端已拒绝接收',
      rawBody
    );
  }

  if (rawTag === 'EnvironmentAuthInvalidError' || rawCode === 'auth_invalid' || status === 401) {
    return new EnvironmentHttpError(
      status,
      'EnvironmentAuthInvalidError',
      rawReason || 'invalid_credential',
      '宿主机鉴权已失效，请重新连接环境后再试',
      rawBody
    );
  }

  if (status === 524 || status === 504) {
    return new EnvironmentHttpError(
      status,
      'GatewayTimeout',
      'gateway_timeout',
      '中继网关等待宿主机转写超时，建议重试或开启流式转写',
      rawBody,
      undefined,
      rawDetail
    );
  }

  if (rawTag === 'EnvironmentInternalError' || rawCode === 'internal_error' || status >= 500) {
    const reason = rawReason || 'internal_error';
    const message = rawDetail
      ? ('宿主机处理失败：' + rawDetail)
      : ('宿主机内部错误（' + status + '），请稍后重试');
    return new EnvironmentHttpError(
      status,
      'EnvironmentInternalError',
      reason,
      message,
      rawBody,
      undefined,
      rawDetail
    );
  }

  const fallbackTag = rawTag || 'HttpError';
  const fallbackReason = rawReason || rawCode || ('http_' + String(status));
  const fallbackMessage = rawDetail || ('语音服务请求失败（HTTP ' + String(status) + '）');
  return new EnvironmentHttpError(
    status,
    fallbackTag,
    fallbackReason,
    fallbackMessage,
    rawBody,
    rawProvider,
    rawDetail,
    rawRequiredScope
  );
}

export function formatVoiceHttpError(error: EnvironmentHttpError): FormattedVoiceHttpError {
  if (error.tag === 'CloudSpeechError') {
    const needsSettings = error.reason === 'missing-key' ||
      error.reason === 'rejected-key' ||
      error.reason === 'unreadable-key' ||
      error.reason === 'model-unavailable';
    return {
      message: error.message,
      action: needsSettings ? 'voice-settings' : 'retry',
      code: 'cloud-error'
    };
  }
  if (error.tag === 'EnvironmentScopeRequiredError') {
    return {
      message: error.message,
      action: 'voice-settings',
      code: 'scope-missing'
    };
  }
  if (error.tag === 'EnvironmentAuthInvalidError' || error.tag === 'EnvironmentConnectApprovalPendingError') {
    return {
      message: error.message,
      action: 'retry',
      code: 'host-offline'
    };
  }
  if (error.tag === 'EnvironmentRequestInvalidError') {
    if (error.reason === 'speech_unavailable') {
      return { message: error.message, action: 'voice-settings', code: 'unavailable' };
    }
    if (error.reason === 'invalid_command') {
      return { message: error.message, action: 'voice-settings', code: 'model-missing' };
    }
    return { message: error.message, action: 'retry', code: 'transcription-failed' };
  }
  return {
    message: error.message,
    action: 'retry',
    code: 'transcription-failed'
  };
}

export interface VoiceEnvironmentDestination {
  kind: 'environment';
  localId: string;
  environmentId: string;
}

export interface VoiceCloudDestination {
  kind: 'cloud';
  localId: string;
  environmentId: string;
  provider: CloudSpeechProvider;
  model?: string;
}

export type VoiceDestination = VoiceEnvironmentDestination | VoiceCloudDestination;

export interface VoiceGrant {
  id: string;
  destination: VoiceDestination;
}

export interface VoiceGrantFile {
  schemaVersion: number;
  audioGrant: VoiceGrant | null;
  cleanupGrant: string | null;
}

export interface VoicePrefs {
  schemaVersion: number;
  streamingEnabled: boolean;
  speechLanguage: string;
  speechRemoveFillerWords: boolean;
  speechSilenceFiltering: boolean;
}

export interface VoicePrefsPatch {
  streamingEnabled?: boolean;
  speechLanguage?: string;
  speechRemoveFillerWords?: boolean;
  speechSilenceFiltering?: boolean;
}

export function defaultVoiceGrantFile(): VoiceGrantFile {
  return {
    schemaVersion: 1,
    audioGrant: null,
    cleanupGrant: null
  };
}

export function defaultVoicePrefs(): VoicePrefs {
  return {
    schemaVersion: 1,
    streamingEnabled: true,
    speechLanguage: 'auto',
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true
  };
}

function validIdString(value: Object | undefined, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

export function parseVoiceDestination(value: Object | undefined): VoiceDestination | null {
  const row = optionalRecord(value);
  if (!row) return null;
  const kind = row.kind;
  const localId = validIdString(row.localId, 64);
  const environmentId = validIdString(row.environmentId, 256);
  if (!localId || !environmentId) return null;
  if (kind === 'environment') {
    return { kind: 'environment', localId, environmentId };
  }
  if (kind === 'cloud') {
    const provider = typeof row.provider === 'string' ? row.provider : '';
    if (!isCloudSpeechProvider(provider)) return null;
    const typedProvider = provider as CloudSpeechProvider;
    const model = typeof row.model === 'string' ? row.model.trim() : undefined;
    if (typedProvider === 'openrouter') {
      if (!model || !isValidCloudSpeechModelId(model)) return null;
      return { kind: 'cloud', localId, environmentId, provider: typedProvider, model };
    }
    if (model && !isValidCloudSpeechModelId(model)) return null;
    return model
      ? { kind: 'cloud', localId, environmentId, provider: typedProvider, model }
      : { kind: 'cloud', localId, environmentId, provider: typedProvider };
  }
  return null;
}

export function parseVoiceGrant(value: Object | undefined): VoiceGrant | null {
  const row = optionalRecord(value);
  if (!row) return null;
  const id = validIdString(row.id, 128);
  const destination = parseVoiceDestination(row.destination);
  if (!id || !destination) return null;
  return { id, destination };
}

export function parseVoiceGrantFile(value: Object): VoiceGrantFile {
  const row = record(value);
  if (row.schemaVersion !== 1) throw new Error('语音授权文件版本无效');
  const audioGrant = row.audioGrant === null || row.audioGrant === undefined
    ? null
    : parseVoiceGrant(row.audioGrant);
  if (row.audioGrant !== null && row.audioGrant !== undefined && audioGrant === null) {
    throw new Error('语音目标授权记录无效');
  }
  let cleanupGrant: string | null = null;
  if (row.cleanupGrant !== null && row.cleanupGrant !== undefined) {
    const valid = validIdString(row.cleanupGrant, 128);
    if (!valid) throw new Error('语音润色授权记录无效');
    cleanupGrant = valid;
  }
  return {
    schemaVersion: 1,
    audioGrant,
    cleanupGrant
  };
}

export function parseVoicePrefs(value: Object): VoicePrefs {
  const row = record(value);
  if (row.schemaVersion !== 1) throw new Error('语音偏好版本无效');
  const defaults = defaultVoicePrefs();
  const languageRaw = typeof row.speechLanguage === 'string' ? row.speechLanguage.trim() : defaults.speechLanguage;
  const speechLanguage = (languageRaw.length >= 2 && languageRaw.length <= 16 && !/[\u0000-\u001f\u007f]/.test(languageRaw))
    ? languageRaw
    : defaults.speechLanguage;
  return {
    schemaVersion: 1,
    streamingEnabled: typeof row.streamingEnabled === 'boolean' ? row.streamingEnabled : defaults.streamingEnabled,
    speechLanguage,
    speechRemoveFillerWords: typeof row.speechRemoveFillerWords === 'boolean'
      ? row.speechRemoveFillerWords
      : defaults.speechRemoveFillerWords,
    speechSilenceFiltering: typeof row.speechSilenceFiltering === 'boolean'
      ? row.speechSilenceFiltering
      : defaults.speechSilenceFiltering
  };
}

export function sameVoiceDestination(a: VoiceDestination | null, b: VoiceDestination | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind || a.localId !== b.localId || a.environmentId !== b.environmentId) return false;
  if (a.kind === 'cloud' && b.kind === 'cloud') {
    return a.provider === b.provider && (a.model || '') === (b.model || '');
  }
  return true;
}

export interface VoiceSendEntrySnapshot {
  localId: string;
  environmentId: string;
  enabled: boolean;
  deleting?: boolean;
  pendingBase?: string;
}

export interface VoiceSendBinding {
  grantId: string;
  destination: VoiceDestination;
  clientRef: Object;
  clientGeneration: number;
}

export interface VoiceSendCurrentState {
  grant: VoiceGrant | null;
  entry: VoiceSendEntrySnapshot | undefined;
  clientRef: Object | undefined;
  clientGeneration: number;
  clientReady: boolean;
  activeEnvironmentId: string;
}

// Synchronous 5-condition send authorization check (plan section 3.5).
export function evaluateVoiceSendAuthorization(
  binding: VoiceSendBinding,
  current: VoiceSendCurrentState
): boolean {
  // 1. grant.id unchanged and destination unchanged
  if (!current.grant || current.grant.id !== binding.grantId) return false;
  if (!sameVoiceDestination(current.grant.destination, binding.destination)) return false;
  // 2. directory entry exists, enabled, not deleting / pending edit
  if (!current.entry || current.entry.localId !== binding.destination.localId) return false;
  if (!current.entry.enabled || current.entry.deleting === true || !!current.entry.pendingBase) return false;
  if (current.entry.environmentId !== binding.destination.environmentId) return false;
  // 3. registry.clients.get(localId) is the exact same T3Client instance captured at start
  if (!current.clientRef || current.clientRef !== binding.clientRef) return false;
  // 4. client generation unchanged and client ready
  if (current.clientGeneration !== binding.clientGeneration || !current.clientReady) return false;
  // 5. activeEnvironmentId matches authorized destination.environmentId
  if (current.activeEnvironmentId !== binding.destination.environmentId) return false;
  return true;
}

export interface EnvironmentSpeechStatus {
  supported: boolean;
  reason: string;
  state: 'missing-model' | 'ready' | 'transcribing';
  modelId: string;
  model: string;
  size: number;
  supportsStreaming: boolean;
  supportsBufferedStreaming: boolean;
  supportsTranslation: boolean;
  languages: string[];
  supportsLanguageDetection: boolean;
}

export type EnvironmentSpeechModelState = 'downloadable' | 'downloading' | 'verifying' | 'installed';

export interface EnvironmentSpeechModel {
  id: string;
  name: string;
  description: string;
  size: number;
  languages: string[];
  recommended: boolean;
  supportsStreaming: boolean;
  supportsLanguageDetection: boolean;
  supportsTranslation: boolean;
  active: boolean;
  state: EnvironmentSpeechModelState;
  downloaded?: number;
}

export interface EnvironmentSpeechModelDownload {
  models: EnvironmentSpeechModel[];
  cancelled?: boolean;
}

export interface CloudSpeechKeys {
  openai: boolean;
  xai: boolean;
  openrouter?: boolean;
}

export interface CloudSpeechModel {
  id: string;
  name: string;
}

export interface SpeechStreamText {
  committed: string;
  tentative: string;
}

export interface SpeechStreamEventReady {
  type: 'ready';
}

export interface SpeechStreamEventUpdate {
  type: 'update';
  revision: number;
  text: SpeechStreamText | null;
}

export interface SpeechStreamEventFinished {
  type: 'finished';
  text: string;
}

export interface SpeechStreamEventError {
  type: 'error';
  message: string;
}

export type SpeechStreamEvent =
  | SpeechStreamEventReady
  | SpeechStreamEventUpdate
  | SpeechStreamEventFinished
  | SpeechStreamEventError;

function parseStringArray(value: Object | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value as Object[]) {
    if (typeof entry === 'string' && entry.length > 0) items.push(entry);
  }
  return items;
}

export function parseEnvironmentSpeechStatus(value: Object): EnvironmentSpeechStatus {
  const row = record(value);
  if (row.supported === false) {
    return {
      supported: false,
      reason: typeof row.reason === 'string' && row.reason.trim().length > 0
        ? row.reason.trim()
        : '宿主机当前不支持本地语音转写',
      state: 'missing-model',
      modelId: '',
      model: '',
      size: 0,
      supportsStreaming: false,
      supportsBufferedStreaming: false,
      supportsTranslation: false,
      languages: [],
      supportsLanguageDetection: false
    };
  }
  if (row.supported !== true) {
    throw new Error('语音状态响应无效');
  }
  const rawState = typeof row.state === 'string' ? row.state : '';
  const state: 'missing-model' | 'ready' | 'transcribing' =
    rawState === 'ready' || rawState === 'transcribing' ? rawState : 'missing-model';
  return {
    supported: true,
    reason: '',
    state,
    modelId: typeof row.modelId === 'string' ? row.modelId : '',
    model: typeof row.model === 'string' ? row.model : '',
    size: typeof row.size === 'number' && Number.isFinite(row.size) ? row.size : 0,
    supportsStreaming: row.supportsStreaming === true,
    supportsBufferedStreaming: row.supportsBufferedStreaming === true,
    supportsTranslation: row.supportsTranslation === true,
    languages: parseStringArray(row.languages),
    supportsLanguageDetection: row.supportsLanguageDetection === true
  };
}

function parseSpeechModelState(value: Object | undefined): EnvironmentSpeechModelState {
  if (value === 'downloading') return 'downloading';
  if (value === 'verifying') return 'verifying';
  if (value === 'installed') return 'installed';
  return 'downloadable';
}

export function parseEnvironmentSpeechModels(value: Object): EnvironmentSpeechModelDownload {
  const row = record(value);
  const rawList = compactObjects(row.models);
  const models: EnvironmentSpeechModel[] = [];
  for (const item of rawList) {
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id) continue;
    const model: EnvironmentSpeechModel = {
      id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id,
      description: typeof item.description === 'string' ? item.description : '',
      size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
      languages: parseStringArray(item.languages),
      recommended: item.recommended === true,
      supportsStreaming: item.supportsStreaming === true,
      supportsLanguageDetection: item.supportsLanguageDetection === true,
      supportsTranslation: item.supportsTranslation === true,
      active: item.active === true,
      state: parseSpeechModelState(item.state)
    };
    if (typeof item.downloaded === 'number' && Number.isFinite(item.downloaded) && item.downloaded >= 0) {
      model.downloaded = item.downloaded;
    }
    models.push(model);
  }
  const result: EnvironmentSpeechModelDownload = { models };
  if (typeof row.cancelled === 'boolean') result.cancelled = row.cancelled;
  return result;
}

export function getSpeechModelDownloadOutcome(
  download: EnvironmentSpeechModelDownload,
  modelId: string
): 'already-selected' | 'needs-selection' | 'incomplete' {
  if (download.cancelled === true) return 'incomplete';
  const model = download.models.find((item: EnvironmentSpeechModel) => item.id === modelId);
  if (!model || model.state !== 'installed') return 'incomplete';
  return model.active ? 'already-selected' : 'needs-selection';
}

export function parseCloudSpeechKeys(value: Object): CloudSpeechKeys {
  const row = record(value);
  const keys: CloudSpeechKeys = {
    openai: row.openai === true,
    xai: row.xai === true
  };
  if (typeof row.openrouter === 'boolean') {
    keys.openrouter = row.openrouter;
  }
  return keys;
}

export function parseCloudSpeechModels(value: Object): CloudSpeechModel[] {
  const row = record(value);
  const raw = compactObjects(row.models);
  const result: CloudSpeechModel[] = [];
  for (const item of raw) {
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || !isValidCloudSpeechModelId(id)) continue;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id;
    result.push({ id, name });
  }
  return result;
}

export function parseTranscriptionResult(value: Object): string {
  const row = record(value);
  return text(row.text);
}

export function parseSpeechStreamEvent(raw: string): SpeechStreamEvent {
  const row = record(JSON.parse(raw) as Object);
  const type = text(row.type);
  if (type === 'ready') return { type: 'ready' };
  if (type === 'finished') return { type: 'finished', text: text(row.text) };
  if (type === 'error') return { type: 'error', message: text(row.message) };
  if (type === 'update') {
    const rev = row.revision;
    if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0) {
      throw new Error('流式转写修订号无效');
    }
    let parsedText: SpeechStreamText | null = null;
    if (row.text !== null && row.text !== undefined) {
      const textRow = record(row.text);
      parsedText = {
        committed: text(textRow.committed),
        tentative: text(textRow.tentative)
      };
    }
    return { type: 'update', revision: rev, text: parsedText };
  }
  throw new Error('未知流式转写事件类型');
}

export function effectiveSpeechLanguage(
  languages: string[],
  supportsLanguageDetection: boolean,
  intent: string
): string {
  if (languages.length === 1) return languages[0];
  if (intent !== 'auto' && languages.includes(intent)) return intent;
  if (supportsLanguageDetection) return 'auto';
  if (languages.includes('en')) return 'en';
  return languages.length > 0 ? languages[0] : 'auto';
}

export interface VoiceStreamDecision {
  useStream: boolean;
  locale: string;
}

// Strictly mirrors upstream browserVoiceInput.ts streaming applicability and locale derivation.
export function shouldUseVoiceStreaming(
  status: EnvironmentSpeechStatus,
  streamingEnabled: boolean,
  speechLanguage: string,
  translateToEnglish: boolean = false
): VoiceStreamDecision {
  const language = status.languages.length > 0
    ? effectiveSpeechLanguage(status.languages, status.supportsLanguageDetection, speechLanguage)
    : 'auto';
  const nativeStreaming = status.supportsStreaming && streamingEnabled;
  const batchLocale = status.supportsTranslation && translateToEnglish ? 'en' : language;
  const useStream = status.supportsStreaming ? nativeStreaming : status.supportsBufferedStreaming;
  return {
    useStream,
    locale: nativeStreaming ? language : batchLocale
  };
}

export function buildVoiceStreamUrl(
  httpBase: string,
  wsBase: string | undefined,
  ticket: string
): string {
  const cleanTicket = ticket.trim();
  if (!cleanTicket || cleanTicket.length > 8192) {
    throw new Error('语音流式票据无效');
  }
  let origin = '';
  if (wsBase && wsBase.trim().length > 0) {
    const wsMatch = /^(wss?:\/\/[^/?#]+)/i.exec(wsBase.trim());
    if (wsMatch) origin = wsMatch[1];
  }
  if (!origin) {
    const httpMatch = /^(https?):\/\/([^/?#]+)/i.exec(httpBase.trim());
    if (!httpMatch) throw new Error('语音流式服务地址无效');
    const wsScheme = httpMatch[1].toLowerCase() === 'https' ? 'wss' : 'ws';
    origin = wsScheme + '://' + httpMatch[2];
  }
  return origin + '/ws/voice?wsTicket=' + encodeURIComponent(cleanTicket);
}

// Precondition check: draft's own environment must have a configured & usable text generation model.
export function environmentHasTextGenerationModel(
  config: Record<string, Object> | undefined,
  serverSettings: Record<string, Object> | undefined
): boolean {
  if (!serverSettings) return false;
  const dedicated = parseModelSelection(serverSettings.speechPostProcessingModelSelection);
  const fallback = parseModelSelection(serverSettings.textGenerationModelSelection);
  if (!dedicated && !fallback) return false;

  const textGenerators = optionalRecord(serverSettings.textGenerators);
  const providers = config ? compactObjects(config.providers) : [];

  const isSelectionUsable = (instanceId: string): boolean => {
    if (textGenerators && textGenerators[instanceId] !== undefined) {
      const gen = optionalRecord(textGenerators[instanceId]);
      return gen !== undefined && gen.enabled !== false;
    }
    if (providers.length === 0) return true;
    const provider = providers.find((item: Record<string, Object>) => item.instanceId === instanceId);
    if (!provider) return false;
    if (provider.enabled === false) return false;
    if (provider.availability === 'unavailable') return false;
    if (provider.supportsTextGeneration === false) return false;
    return true;
  };

  if (dedicated && isSelectionUsable(dedicated.instanceId)) return true;
  if (fallback && isSelectionUsable(fallback.instanceId)) return true;
  return false;
}

export function formatSpeechModelSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024 * 1024) {
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  }
  return String(Math.max(1, Math.round(bytes / (1024 * 1024)))) + ' MB';
}
