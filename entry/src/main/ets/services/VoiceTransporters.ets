import { webSocket } from '@kit.NetworkKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { shouldBypassSystemProxy } from '../protocol/Hosts';
import {
  buildPostProcessingDraftContext,
  CloudSpeechKeys,
  CloudSpeechModel,
  CloudSpeechProvider,
  encodeS16ChunksToSpeechPcmRequest,
  EnvironmentSpeechModelDownload,
  EnvironmentSpeechPostProcessingRequest,
  EnvironmentSpeechStatus,
  isSpeechModelUnloadTimeout,
  OpenRouterSignIn,
  OpenRouterSignInStatus,
  parseCloudSpeechKeys,
  parseCloudSpeechModels,
  parseEnvironmentSpeechModels,
  parseEnvironmentSpeechStatus,
  parseOpenRouterSignIn,
  parseOpenRouterSignInStatus,
  parseSpeechStreamEvent,
  parseTranscriptionResult,
  s16ChunkToFloat32Bytes,
  SpeechAudioEncoding,
  SpeechModelUnloadTimeout,
  SpeechPostProcessingOptions,
  SpeechStreamText,
  SpeechTranscriptionOptions,
  VOICE_CLOUD_TRANSCRIBE_TIMEOUT_MS,
  VOICE_CONTROL_TIMEOUT_MS,
  VOICE_ENV_INFERENCE_TIMEOUT_MS,
  VOICE_MAX_S16_BYTES,
  VOICE_MAX_S16_SAMPLES,
  VOICE_MODEL_DOWNLOAD_TIMEOUT_MS,
  VOICE_STREAM_MAX_CHUNK_BYTES,
  VOICE_STREAM_PCM16_MAX_CHUNK_BYTES,
  VOICE_STREAM_RESPONSE_TIMEOUT_MS,
  VoiceAbortSignal,
  VoiceCancelledError,
  VoiceHttpClient,
  VoicePostProcessDraftContext
} from '../protocol/VoiceProtocol';

interface VoiceModelIdBody {
  modelId: string;
}

interface CloudSpeechKeyBody {
  key: string | null;
}

interface OpenRouterSignInBody {
  callbackUrl: string | null;
}

interface OpenRouterSignInCodeBody {
  state: string;
  code: string;
}

interface OpenRouterSignInStatusBody {
  state: string;
}

interface VoiceModelUnloadTimeoutBody {
  timeout: SpeechModelUnloadTimeout;
}

interface SpeechStreamStartLegacyCommand {
  type: 'start';
  options: SpeechTranscriptionOptions;
}

interface SpeechStreamStartPartialOnlyCommand {
  type: 'start';
  options: SpeechTranscriptionOptions;
  partialText: boolean;
}

interface SpeechStreamStartEncodedCommand {
  type: 'start';
  options: SpeechTranscriptionOptions;
  audioEncoding: SpeechAudioEncoding;
  partialText?: boolean;
}

interface SpeechStreamFinishCommand {
  type: 'finish';
}

function clientSupportsVoicePcm16(client: VoiceHttpClient): boolean {
  return typeof client.supports === 'function' && client.supports('voicePcm16');
}

export async function fetchVoiceStatus(
  client: VoiceHttpClient,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechStatus> {
  const res = await client.voiceHttpJson(
    '/api/voice/status',
    'GET',
    '',
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechStatus(res);
}

export async function fetchVoiceModels(
  client: VoiceHttpClient,
  includeBenchmarks: boolean = false,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechModelDownload> {
  const path = includeBenchmarks ? '/api/voice/models?benchmarks=1' : '/api/voice/models';
  const res = await client.voiceHttpJson(
    path,
    'GET',
    '',
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechModels(res);
}

export async function downloadVoiceModel(
  client: VoiceHttpClient,
  modelId: string,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechModelDownload> {
  const payload: VoiceModelIdBody = { modelId };
  const res = await client.voiceHttpJson(
    '/api/voice/models/download',
    'POST',
    JSON.stringify(payload),
    VOICE_MODEL_DOWNLOAD_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechModels(res);
}

export async function selectVoiceModel(
  client: VoiceHttpClient,
  modelId: string,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechModelDownload> {
  const payload: VoiceModelIdBody = { modelId };
  const res = await client.voiceHttpJson(
    '/api/voice/models/select',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechModels(res);
}

export async function cancelVoiceModelDownload(
  client: VoiceHttpClient,
  modelId: string,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechModelDownload> {
  const payload: VoiceModelIdBody = { modelId };
  const res = await client.voiceHttpJson(
    '/api/voice/models/cancel',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechModels(res);
}

export async function unloadVoiceModel(
  client: VoiceHttpClient,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechStatus> {
  const res = await client.voiceHttpJson(
    '/api/voice/models/unload',
    'POST',
    '',
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechStatus(res);
}

export async function setVoiceModelUnloadTimeout(
  client: VoiceHttpClient,
  timeout: SpeechModelUnloadTimeout,
  signal?: VoiceAbortSignal
): Promise<EnvironmentSpeechStatus> {
  if (!isSpeechModelUnloadTimeout(timeout)) {
    throw new Error('模型自动卸载时间配置无效');
  }
  const payload: VoiceModelUnloadTimeoutBody = { timeout };
  const res = await client.voiceHttpJson(
    '/api/voice/model-unload-timeout',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechStatus(res);
}

export async function fetchCloudSpeechKeys(
  client: VoiceHttpClient,
  signal?: VoiceAbortSignal
): Promise<CloudSpeechKeys> {
  const res = await client.voiceHttpJson(
    '/api/voice/cloud/keys',
    'GET',
    '',
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseCloudSpeechKeys(res);
}

export async function setCloudSpeechKey(
  client: VoiceHttpClient,
  provider: CloudSpeechProvider,
  key: string | null,
  signal?: VoiceAbortSignal
): Promise<void> {
  const payload: CloudSpeechKeyBody = { key };
  await client.voiceHttpJson(
    '/api/voice/cloud/' + provider + '/key',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
}

export async function fetchCloudSpeechModels(
  client: VoiceHttpClient,
  signal?: VoiceAbortSignal
): Promise<CloudSpeechModel[]> {
  const res = await client.voiceHttpJson(
    '/api/voice/cloud/openrouter/models',
    'GET',
    '',
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseCloudSpeechModels(res);
}

export async function startOpenRouterSignIn(
  client: VoiceHttpClient,
  callbackUrl: string | null,
  signal?: VoiceAbortSignal
): Promise<OpenRouterSignIn> {
  if (callbackUrl !== null && callbackUrl.length > 2048) {
    throw new Error('OpenRouter 回调地址过长');
  }
  const payload: OpenRouterSignInBody = { callbackUrl };
  const res = await client.voiceHttpJson(
    '/api/voice/cloud/openrouter/sign-in',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseOpenRouterSignIn(res);
}

export async function submitOpenRouterSignInCode(
  client: VoiceHttpClient,
  state: string,
  code: string,
  signal?: VoiceAbortSignal
): Promise<void> {
  const trimmedState = state.trim();
  const trimmedCode = code.trim();
  if (trimmedState.length === 0 || trimmedState.length > 128) {
    throw new Error('OpenRouter 登录状态标识无效');
  }
  if (trimmedCode.length === 0 || trimmedCode.length > 4096) {
    throw new Error('OpenRouter 授权码无效');
  }
  const payload: OpenRouterSignInCodeBody = { state: trimmedState, code: trimmedCode };
  await client.voiceHttpJson(
    '/api/voice/cloud/openrouter/sign-in/code',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
}

export async function pollOpenRouterSignInStatus(
  client: VoiceHttpClient,
  state: string,
  signal?: VoiceAbortSignal
): Promise<OpenRouterSignInStatus> {
  const trimmedState = state.trim();
  if (trimmedState.length === 0 || trimmedState.length > 128) {
    throw new Error('OpenRouter 登录状态标识无效');
  }
  const payload: OpenRouterSignInStatusBody = { state: trimmedState };
  const res = await client.voiceHttpJson(
    '/api/voice/cloud/openrouter/sign-in/status',
    'POST',
    JSON.stringify(payload),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseOpenRouterSignInStatus(res);
}

export async function transcribeHostBatch(
  client: VoiceHttpClient,
  s16Chunks: Uint8Array[],
  options: SpeechTranscriptionOptions,
  canSend: () => boolean,
  signal?: VoiceAbortSignal
): Promise<string> {
  if (signal && signal.aborted) throw new VoiceCancelledError();
  if (!canSend()) throw new Error('语音授权或目标环境已变化，已中止发送');
  const body = encodeS16ChunksToSpeechPcmRequest(s16Chunks, options, clientSupportsVoicePcm16(client));
  try {
    if (signal && signal.aborted) throw new VoiceCancelledError();
    if (!canSend()) throw new Error('语音授权或目标环境已变化，已中止发送');
    const res = await client.httpBinary(
      '/api/voice/transcribe',
      body,
      'application/octet-stream',
      VOICE_ENV_INFERENCE_TIMEOUT_MS,
      signal
    );
    if (signal && signal.aborted) throw new VoiceCancelledError();
    if (!canSend()) throw new Error('语音授权或目标环境已变化，已放弃结果');
    return parseTranscriptionResult(res);
  } finally {
    new Uint8Array(body).fill(0);
  }
}

export async function transcribeCloudBatch(
  client: VoiceHttpClient,
  provider: CloudSpeechProvider,
  model: string | undefined,
  s16Chunks: Uint8Array[],
  options: SpeechTranscriptionOptions,
  canSend: () => boolean,
  signal?: VoiceAbortSignal
): Promise<string> {
  if (signal && signal.aborted) throw new VoiceCancelledError();
  if (!canSend()) throw new Error('语音授权或目标环境已变化，已中止发送');
  const body = encodeS16ChunksToSpeechPcmRequest(s16Chunks, options, clientSupportsVoicePcm16(client));
  try {
    if (signal && signal.aborted) throw new VoiceCancelledError();
    if (!canSend()) throw new Error('语音授权或目标环境已变化，已中止发送');
    const path = '/api/voice/cloud/' + provider + '/transcribe' +
      (provider === 'openrouter' && model ? ('?model=' + encodeURIComponent(model)) : '');
    const res = await client.httpBinary(
      path,
      body,
      'application/octet-stream',
      VOICE_CLOUD_TRANSCRIBE_TIMEOUT_MS,
      signal
    );
    if (signal && signal.aborted) throw new VoiceCancelledError();
    if (!canSend()) throw new Error('语音授权或目标环境已变化，已放弃结果');
    return parseTranscriptionResult(res);
  } finally {
    new Uint8Array(body).fill(0);
  }
}

export async function postProcessVoiceTranscript(
  client: VoiceHttpClient,
  transcript: string,
  draft: VoicePostProcessDraftContext,
  options: SpeechPostProcessingOptions,
  canSend: () => boolean,
  signal?: VoiceAbortSignal
): Promise<string> {
  if (signal && signal.aborted) throw new VoiceCancelledError();
  if (!canSend()) throw new Error('文本润色授权已变更或环境不可用');
  const boundedDraft = buildPostProcessingDraftContext(draft.text, draft.selection);
  const requestBody: EnvironmentSpeechPostProcessingRequest = {
    options,
    transcript,
    draft: boundedDraft
  };
  const payload = JSON.stringify(requestBody);
  const res = await client.voiceHttpJson(
    '/api/voice/post-process',
    'POST',
    payload,
    VOICE_ENV_INFERENCE_TIMEOUT_MS,
    signal
  );
  if (signal && signal.aborted) throw new VoiceCancelledError();
  if (!canSend()) throw new Error('文本润色授权已变更，已放弃润色结果');
  return parseTranscriptionResult(res);
}

export interface VoiceStreamStartOptions {
  url: string;
  options: SpeechTranscriptionOptions;
  signal: VoiceAbortSignal;
  canSend: () => boolean;
  onText: (text: SpeechStreamText) => void;
  onError: (error: Error) => void;
  audioEncoding?: SpeechAudioEncoding;
  partialText?: boolean;
  maxQueueBytes?: number;
  createSocket?: () => webSocket.WebSocket;
}

// Phase 2b / 4: /ws/voice 2-in-flight async-pumped streaming transcriber (Float32 or PCM16).
// Never awaits inside AudioCapturer.readData; slices exact ArrayBuffer before socket.send;
// marks settled on 'finished' so subsequent close events are ignored; enforces 300s cap & queue byte cap.
export class EnvironmentStreamTranscriber {
  private socket: webSocket.WebSocket | undefined = undefined;
  private options: SpeechTranscriptionOptions;
  private audioEncoding: SpeechAudioEncoding;
  private partialText: boolean;
  private maxChunkBytes: number;
  private maxQueueBytes: number;
  private signal: VoiceAbortSignal;
  private canSend: () => boolean;
  private onText: (text: SpeechStreamText) => void;
  private onError: (error: Error) => void;
  private unsubscribeAbort: (() => void) | undefined = undefined;
  private queue: Uint8Array[] = [];
  private queuedBytes: number = 0;
  private inFlight: number[] = [];
  private s16CarryByte: number = -1;
  private totalCapturedSamples: number = 0;
  private isReady: boolean = false;
  private finishing: boolean = false;
  private finishSent: boolean = false;
  private settled: boolean = false;
  private closed: boolean = false;
  private pumping: boolean = false;
  private revision: number = -1;
  private responseTimer: number = -1;
  private resolveFinal: (text: string) => void = () => {};
  private rejectFinal: (error: Error) => void = () => {};
  private finalPromise: Promise<string>;

  constructor(config: VoiceStreamStartOptions) {
    this.options = config.options;
    this.audioEncoding = config.audioEncoding === 'pcm16' ? 'pcm16' : 'float32';
    this.partialText = config.partialText !== false;
    this.maxChunkBytes = this.audioEncoding === 'pcm16'
      ? VOICE_STREAM_PCM16_MAX_CHUNK_BYTES
      : VOICE_STREAM_MAX_CHUNK_BYTES;
    const defaultMaxQueue = this.audioEncoding === 'pcm16'
      ? VOICE_MAX_S16_BYTES
      : VOICE_MAX_S16_SAMPLES * 4;
    this.maxQueueBytes = config.maxQueueBytes !== undefined && config.maxQueueBytes > 0
      ? Math.min(config.maxQueueBytes, defaultMaxQueue)
      : defaultMaxQueue;
    this.signal = config.signal;
    this.canSend = config.canSend;
    this.onText = config.onText;
    this.onError = config.onError;
    this.finalPromise = new Promise<string>((resolve, reject) => {
      this.resolveFinal = resolve;
      this.rejectFinal = reject;
    });
    // Prevent unhandled rejection if stream fails before caller awaits finish().
    void this.finalPromise.catch(() => {});

    if (this.signal.aborted) {
      this.cancel();
      return;
    }

    const factory = config.createSocket || ((): webSocket.WebSocket => webSocket.createWebSocket());
    const socket = factory();
    this.socket = socket;

    this.unsubscribeAbort = this.signal.onAbort(() => {
      this.cancel();
    });

    socket.on('open', (error: BusinessError) => {
      if (this.settled || this.closed) return;
      if (error && error.code !== 0) {
        this.fail(new Error('实时语音握手失败（' + error.code + '）'));
        return;
      }
      if (!this.canSend()) {
        this.fail(new Error('语音授权已变更或撤销'));
        return;
      }
      let startFrame: string;
      if (this.audioEncoding === 'pcm16') {
        const cmd: SpeechStreamStartEncodedCommand = this.partialText === false
          ? { type: 'start', options: this.options, audioEncoding: 'pcm16', partialText: false }
          : { type: 'start', options: this.options, audioEncoding: 'pcm16' };
        startFrame = JSON.stringify(cmd);
      } else if (this.partialText === false) {
        const cmd: SpeechStreamStartPartialOnlyCommand = {
          type: 'start',
          options: this.options,
          partialText: false
        };
        startFrame = JSON.stringify(cmd);
      } else {
        const cmd: SpeechStreamStartLegacyCommand = { type: 'start', options: this.options };
        startFrame = JSON.stringify(cmd);
      }
      void this.sendFrame(socket, startFrame, '发送实时语音启动指令失败');
    });

    socket.on('message', (error: BusinessError, data: string | ArrayBuffer) => {
      if (this.settled || this.closed) return;
      if ((error && error.code !== 0) || typeof data !== 'string') {
        this.fail(new Error('实时语音响应格式无效'));
        return;
      }
      if (!this.canSend()) {
        this.fail(new Error('语音授权已变更或撤销'));
        return;
      }
      try {
        const event = parseSpeechStreamEvent(data);
        if (event.type === 'ready') {
          if (this.isReady) throw new Error('实时语音响应状态异常');
          this.isReady = true;
          this.clearTimer();
          this.kickPump();
          return;
        }
        if (event.type === 'update') {
          if (this.inFlight.length === 0 || event.revision < this.revision) {
            throw new Error('实时语音响应序号异常');
          }
          this.revision = event.revision;
          this.inFlight.shift();
          this.clearTimer();
          if (event.text) {
            this.onText(event.text);
          }
          this.kickPump();
          if (this.inFlight.length > 0 && !this.settled && !this.closed) {
            this.armTimeout();
          }
          return;
        }
        if (event.type === 'finished') {
          if (!this.finishSent) throw new Error('实时语音提前结束');
          // Mark settled BEFORE closing socket so subsequent close event is ignored.
          this.settled = true;
          this.closed = true;
          this.cleanup();
          this.resolveFinal(event.text);
          this.closeSocketSafely();
          return;
        }
        this.fail(new Error(event.message || '宿主机实时转写失败'));
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : '实时语音消息解析失败';
        this.fail(new Error(msg));
      }
    });

    socket.on('error', (_error: BusinessError) => {
      if (this.settled || this.closed) return;
      this.fail(new Error('实时语音连接异常中断'));
    });

    socket.on('close', (_error: BusinessError, _result: webSocket.CloseResult) => {
      if (this.settled || this.closed) return;
      this.fail(new Error('实时语音连接已断开'));
    });

    this.armTimeout();
    const connectOptions: webSocket.WebSocketRequestOptions | undefined =
      shouldBypassSystemProxy(config.url) ? { proxy: 'no-proxy' } : undefined;
    const connectPromise = connectOptions
      ? socket.connect(config.url, connectOptions)
      : socket.connect(config.url);
    void connectPromise.then((ok: boolean) => {
      if (!ok && !this.settled && !this.closed) {
        this.fail(new Error('无法建立实时语音连接'));
      }
    }).catch(() => {
      if (!this.settled && !this.closed) {
        this.fail(new Error('无法建立实时语音连接'));
      }
    });
  }

  isAlive(): boolean {
    return !this.settled && !this.closed;
  }

  capturedSamples(): number {
    return this.totalCapturedSamples;
  }

  queuedByteLength(): number {
    return this.queuedBytes;
  }

  // Synchronous: safe to invoke directly from AudioCapturer.readData callback.
  // Returns false when the 300-second sample ceiling or queue backpressure cap has been reached.
  feedS16(s16Chunk: Uint8Array): boolean {
    if (this.settled || this.closed || this.finishing) return false;
    let bytes: Uint8Array;
    if (this.audioEncoding === 'pcm16') {
      const hasCarry = this.s16CarryByte >= 0;
      const totalBytes = s16Chunk.byteLength + (hasCarry ? 1 : 0);
      const samples = Math.floor(totalBytes / 2);
      if (samples <= 0) {
        this.s16CarryByte = hasCarry ? this.s16CarryByte : (s16Chunk.byteLength === 1 ? s16Chunk[0] : -1);
        return this.totalCapturedSamples < VOICE_MAX_S16_SAMPLES;
      }
      const remainingSamples = VOICE_MAX_S16_SAMPLES - this.totalCapturedSamples;
      if (remainingSamples <= 0) {
        return false;
      }
      const acceptedSamples = Math.min(remainingSamples, samples);
      const acceptedBytesLen = acceptedSamples * 2;
      if (this.queuedBytes + acceptedBytesLen > this.maxQueueBytes) {
        this.fail(new Error('实时语音发送缓冲区已满'));
        return false;
      }
      this.totalCapturedSamples += acceptedSamples;
      if (!hasCarry) {
        bytes = s16Chunk.subarray(0, acceptedBytesLen);
        this.s16CarryByte = (acceptedSamples === samples && acceptedBytesLen < s16Chunk.byteLength)
          ? s16Chunk[acceptedBytesLen]
          : -1;
      } else {
        const merged = new Uint8Array(acceptedBytesLen);
        merged[0] = this.s16CarryByte & 0xff;
        const consumedFromChunk = acceptedBytesLen - 1;
        if (consumedFromChunk > 0) {
          merged.set(s16Chunk.subarray(0, consumedFromChunk), 1);
        }
        bytes = merged;
        this.s16CarryByte = (acceptedSamples === samples && consumedFromChunk < s16Chunk.byteLength)
          ? s16Chunk[consumedFromChunk]
          : -1;
      }
    } else {
      const converted = s16ChunkToFloat32Bytes(s16Chunk, this.s16CarryByte);
      this.s16CarryByte = converted.carryByte;
      if (converted.samples <= 0) {
        return this.totalCapturedSamples < VOICE_MAX_S16_SAMPLES;
      }
      const remainingSamples = VOICE_MAX_S16_SAMPLES - this.totalCapturedSamples;
      if (remainingSamples <= 0) {
        return false;
      }
      const acceptedSamples = Math.min(remainingSamples, converted.samples);
      const acceptedBytesLen = acceptedSamples * 4;
      if (this.queuedBytes + acceptedBytesLen > this.maxQueueBytes) {
        this.fail(new Error('实时语音发送缓冲区已满'));
        return false;
      }
      this.totalCapturedSamples += acceptedSamples;
      bytes = acceptedSamples === converted.samples
        ? converted.bytes
        : converted.bytes.subarray(0, acceptedBytesLen);
    }

    let offset = 0;
    while (offset < bytes.byteLength) {
      const tailIndex = this.queue.length - 1;
      const tail = tailIndex >= 0 ? this.queue[tailIndex] : undefined;
      const available = tail ? this.maxChunkBytes - tail.byteLength : 0;
      if (tail && available > 0) {
        const take = Math.min(available, bytes.byteLength - offset);
        const merged = new Uint8Array(tail.byteLength + take);
        merged.set(tail);
        merged.set(bytes.subarray(offset, offset + take), tail.byteLength);
        this.queue[tailIndex] = merged;
        this.queuedBytes += take;
        offset += take;
      } else {
        const take = Math.min(this.maxChunkBytes, bytes.byteLength - offset);
        this.queue.push(bytes.slice(offset, offset + take));
        this.queuedBytes += take;
        offset += take;
      }
    }
    this.kickPump();
    return this.totalCapturedSamples < VOICE_MAX_S16_SAMPLES;
  }

  finish(): Promise<string> {
    if (!this.settled && !this.closed) {
      this.finishing = true;
      this.kickPump();
    }
    return this.finalPromise;
  }

  cancel(): void {
    if (this.settled || this.closed) return;
    this.settled = true;
    this.closed = true;
    this.cleanup();
    this.rejectFinal(new VoiceCancelledError() as Error);
    this.closeSocketSafely();
  }

  private async sendFrame(socket: webSocket.WebSocket, payload: string | ArrayBuffer, failMsg: string): Promise<boolean> {
    try {
      const ok = await socket.send(payload);
      if (!ok && !this.settled && !this.closed) {
        this.fail(new Error(failMsg));
        return false;
      }
      return true;
    } catch (_) {
      if (!this.settled && !this.closed) {
        this.fail(new Error(failMsg));
      }
      return false;
    }
  }

  private kickPump(): void {
    if (this.pumping || !this.isReady || this.closed || this.settled || this.finishSent) return;
    void this.pumpLoop();
  }

  private async pumpLoop(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.isReady && !this.closed && !this.settled && !this.finishSent) {
        const socket = this.socket;
        if (!socket) break;
        if (!this.canSend()) {
          this.fail(new Error('语音授权已变更或撤销'));
          return;
        }
        if (this.inFlight.length < 2 && this.queue.length > 0) {
          const chunk = this.queue.shift()!;
          this.queuedBytes = Math.max(0, this.queuedBytes - chunk.byteLength);
          this.inFlight.push(chunk.byteLength);
          this.armTimeout();
          // Always slice an exact ArrayBuffer for ArkTS WebSocket binary frames.
          const exactBuffer: ArrayBuffer = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength);
          const sent = await this.sendFrame(socket, exactBuffer, '发送实时音频分片失败');
          if (!sent) return;
          continue;
        }
        if (this.finishing && this.queue.length === 0 && this.inFlight.length === 0) {
          this.finishSent = true;
          this.armTimeout();
          const finishCmd: SpeechStreamFinishCommand = { type: 'finish' };
          const sent = await this.sendFrame(socket, JSON.stringify(finishCmd), '发送实时转写结束指令失败');
          if (!sent) return;
          break;
        }
        break;
      }
    } finally {
      this.pumping = false;
    }
    if (this.isReady && !this.closed && !this.settled && !this.finishSent) {
      if ((this.inFlight.length < 2 && this.queue.length > 0) ||
        (this.finishing && this.queue.length === 0 && this.inFlight.length === 0)) {
        this.kickPump();
      }
    }
  }

  private armTimeout(): void {
    this.clearTimer();
    this.responseTimer = setTimeout(() => {
      this.responseTimer = -1;
      this.fail(new Error('实时转写响应超时'));
    }, VOICE_STREAM_RESPONSE_TIMEOUT_MS) as number;
  }

  private clearTimer(): void {
    if (this.responseTimer >= 0) {
      clearTimeout(this.responseTimer);
      this.responseTimer = -1;
    }
  }

  private cleanup(): void {
    this.clearTimer();
    if (this.unsubscribeAbort) {
      this.unsubscribeAbort();
      this.unsubscribeAbort = undefined;
    }
    for (let i = 0; i < this.queue.length; i++) {
      this.queue[i].fill(0);
    }
    this.queue = [];
    this.queuedBytes = 0;
    this.inFlight = [];
  }

  private closeSocketSafely(): void {
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      void socket.close().catch(() => {});
    }
  }

  private fail(error: Error): void {
    if (this.settled || this.closed) return;
    this.settled = true;
    this.closed = true;
    this.cleanup();
    this.rejectFinal(error);
    this.closeSocketSafely();
    this.onError(error);
  }
}
