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
  EnvironmentSpeechStatus,
  parseCloudSpeechKeys,
  parseCloudSpeechModels,
  parseEnvironmentSpeechModels,
  parseEnvironmentSpeechStatus,
  parseSpeechStreamEvent,
  parseTranscriptionResult,
  s16ChunkToFloat32Bytes,
  SpeechPostProcessingOptions,
  SpeechStreamText,
  SpeechTranscriptionOptions,
  VOICE_CLOUD_TRANSCRIBE_TIMEOUT_MS,
  VOICE_CONTROL_TIMEOUT_MS,
  VOICE_ENV_INFERENCE_TIMEOUT_MS,
  VOICE_MAX_S16_SAMPLES,
  VOICE_MODEL_DOWNLOAD_TIMEOUT_MS,
  VOICE_STREAM_MAX_CHUNK_BYTES,
  VOICE_STREAM_RESPONSE_TIMEOUT_MS,
  VoiceAbortSignal,
  VoiceCancelledError,
  VoiceHttpClient,
  VoicePostProcessDraftContext
} from '../protocol/VoiceProtocol';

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
  const res = await client.voiceHttpJson(
    '/api/voice/models/download',
    'POST',
    JSON.stringify({ modelId }),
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
  const res = await client.voiceHttpJson(
    '/api/voice/models/select',
    'POST',
    JSON.stringify({ modelId }),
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
  const res = await client.voiceHttpJson(
    '/api/voice/models/cancel',
    'POST',
    JSON.stringify({ modelId }),
    VOICE_CONTROL_TIMEOUT_MS,
    signal
  );
  return parseEnvironmentSpeechModels(res);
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
  await client.voiceHttpJson(
    '/api/voice/cloud/' + provider + '/key',
    'POST',
    JSON.stringify({ key }),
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

export async function transcribeHostBatch(
  client: VoiceHttpClient,
  s16Chunks: Uint8Array[],
  options: SpeechTranscriptionOptions,
  canSend: () => boolean,
  signal?: VoiceAbortSignal
): Promise<string> {
  if (signal && signal.aborted) throw new VoiceCancelledError();
  if (!canSend()) throw new Error('语音授权或目标环境已变化，已中止发送');
  const body = encodeS16ChunksToSpeechPcmRequest(s16Chunks, options);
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
  const body = encodeS16ChunksToSpeechPcmRequest(s16Chunks, options);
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
  const payload = JSON.stringify({
    options,
    transcript,
    draft: boundedDraft
  });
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
  createSocket?: () => webSocket.WebSocket;
}

// Phase 2b: /ws/voice 2-in-flight async-pumped streaming transcriber.
// Never awaits inside AudioCapturer.readData; slices exact ArrayBuffer before socket.send;
// marks settled on 'finished' so subsequent close events are ignored; enforces 300s cap by captured samples.
export class EnvironmentStreamTranscriber {
  private socket: webSocket.WebSocket | undefined = undefined;
  private options: SpeechTranscriptionOptions;
  private signal: VoiceAbortSignal;
  private canSend: () => boolean;
  private onText: (text: SpeechStreamText) => void;
  private onError: (error: Error) => void;
  private unsubscribeAbort: (() => void) | undefined = undefined;
  private queue: Uint8Array[] = [];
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
      const startFrame = JSON.stringify({ type: 'start', options: this.options });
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

  // Synchronous: safe to invoke directly from AudioCapturer.readData callback.
  // Returns false when the 300-second sample ceiling has been reached.
  feedS16(s16Chunk: Uint8Array): boolean {
    if (this.settled || this.closed || this.finishing) return false;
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
    this.totalCapturedSamples += acceptedSamples;
    const bytes = acceptedSamples === converted.samples
      ? converted.bytes
      : converted.bytes.subarray(0, acceptedSamples * 4);

    let offset = 0;
    while (offset < bytes.byteLength) {
      const tailIndex = this.queue.length - 1;
      const tail = tailIndex >= 0 ? this.queue[tailIndex] : undefined;
      const available = tail ? VOICE_STREAM_MAX_CHUNK_BYTES - tail.byteLength : 0;
      if (tail && available > 0) {
        const take = Math.min(available, bytes.byteLength - offset);
        const merged = new Uint8Array(tail.byteLength + take);
        merged.set(tail);
        merged.set(bytes.subarray(offset, offset + take), tail.byteLength);
        this.queue[tailIndex] = merged;
        offset += take;
      } else {
        const take = Math.min(VOICE_STREAM_MAX_CHUNK_BYTES, bytes.byteLength - offset);
        this.queue.push(bytes.slice(offset, offset + take));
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
          const sent = await this.sendFrame(socket, JSON.stringify({ type: 'finish' }), '发送实时转写结束指令失败');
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
