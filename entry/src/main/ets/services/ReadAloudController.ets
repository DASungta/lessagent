import { textToSpeech } from '@kit.CoreSpeechKit';
import { media } from '@kit.MediaKit';
import { fileIo } from '@kit.CoreFileKit';
import { http } from '@kit.NetworkKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { optionalRecord, record, text } from '../protocol/Wire';
import {
  EnvironmentHttpError,
  ReadAloudHttpClient,
  VoiceAbortController,
  VoiceAbortSignal,
  VoiceCancelledError,
  VoiceHttpMethod
} from '../protocol/VoiceProtocol';
import {
  buildSynthesisAudioUrl,
  buildSynthesisCatalogCacheKey,
  clampReadAloudSpeed,
  CORE_SPEECH_MAX_CHUNK_CHARS,
  defaultReadAloudSettings,
  EMPTY_SPEECH_SYNTHESIS_CATALOG,
  extractReadAloudSpeech,
  findActiveWordIndex,
  formatSpeechSynthesisError,
  IDLE_CLEANUP_TIMEOUT_MS,
  isOwnedReadAloudTempName,
  isSpeechSynthesisErrorReason,
  needsClientSpeedAdjustment,
  nextReadAloudSpeed,
  parseSpeechSynthesisCatalog,
  parseSpeechSynthesisTimings,
  READ_ALOUD_TEMP_DIR_NAME,
  ReadAloudProvider,
  ReadAloudSentenceSpan,
  ReadAloudSettings,
  ReadAloudTextSpan,
  resolveEffectivePlaybackRate,
  resolveSynthesisModel,
  resolveSynthesisVoice,
  SPEECH_SYNTHESIS_MAX_TEXT,
  SpeechSynthesisCatalog,
  SpeechSynthesisLevel,
  SpeechSynthesisProvider,
  SpeechSynthesisWord,
  speechSpeedAppliedByProvider,
  splitReadAloudSpans,
  SYNTHESIS_START_TIMEOUT_MS,
  TIMINGS_POLL_TIMEOUT_MS
} from '../protocol/ReadAloud';
import { withDirectProxyPolicy } from './DirectHttpPolicy';

export type { ReadAloudHttpClient };

const ERRNO_ENOENT: number = 13900002;
const MAX_AUDIO_TEMP_BYTES: number = 64 * 1024 * 1024;
const DEFAULT_TIMINGS_POLL_DELAY_MS: number = 150;
const MAX_CONSECUTIVE_TIMINGS_ERRORS: number = 3;

export type ReadAloudPhase = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
export type ReadAloudTier = 'none' | 'system' | 'stream' | 'file';

export interface ReadAloudSnapshot {
  phase: ReadAloudPhase;
  tier: ReadAloudTier;
  messageId: string;
  provider: ReadAloudProvider;
  speed: number;
  sentenceIndex: number;
  sentenceCount: number;
  activeText: string;
  activeWordIndex: number;
  elapsedSeconds: number;
  durationSeconds: number;
  error: string;
}

export interface SystemTtsCallbacks {
  onStart: (requestId: string) => void;
  onComplete: (requestId: string, type: number) => void;
  onStop: (requestId: string) => void;
  onError: (requestId: string, code: number, message: string) => void;
}

export interface SystemTtsSpeakOptions {
  requestId: string;
  speed: number;
  language: string;
  backgroundPlayback: boolean;
}

export interface SystemTtsAdapter {
  init(language: string, backgroundPlayback: boolean, callbacks: SystemTtsCallbacks): Promise<void>;
  speak(utterance: string, options: SystemTtsSpeakOptions): void;
  stop(): void;
  shutdown(): void;
}

export interface ReadAloudAvPlayerCallbacks {
  onStateChange: (state: string) => void;
  onTimeUpdate: (timeMs: number) => void;
  onDurationUpdate: (durationMs: number) => void;
  onError: (code: number, message: string) => void;
}

export interface ReadAloudAvPlayerInstance {
  setUrl(url: string): void;
  setFdSrc(fd: number, offset: number, length: number): void;
  prepare(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  setSpeed(speed: number): void;
  release(): Promise<void>;
}

export interface AvPlayerAdapter {
  create(callbacks: ReadAloudAvPlayerCallbacks): Promise<ReadAloudAvPlayerInstance>;
}

export interface OpenedReadAloudTempFile {
  path: string;
  fd: number;
  size: number;
}

export interface ReadAloudFileStoreAdapter {
  ensureDir(dirPath: string): void;
  openForWrite(filePath: string): number;
  writeSync(fd: number, chunk: ArrayBuffer): number;
  openForRead(filePath: string): OpenedReadAloudTempFile;
  closeFd(fd: number): void;
  unlink(filePath: string): void;
  listOwnedFiles(dirPath: string): string[];
}

export interface AudioDownloadRequest {
  url: string;
  signal: VoiceAbortSignal;
  onChunk: (chunk: ArrayBuffer) => void;
}

export interface AudioDownloaderAdapter {
  downloadStream(request: AudioDownloadRequest): Promise<number>;
}

export interface ReadAloudControllerOptions {
  systemTts?: SystemTtsAdapter;
  avPlayer?: AvPlayerAdapter;
  downloader?: AudioDownloaderAdapter;
  fileStore?: ReadAloudFileStoreAdapter;
  cacheDir?: string;
  idleCleanupTimeoutMs?: number;
  timingsPollDelayMs?: number;
}

export interface ReadAloudSpeakOptions {
  client?: ReadAloudHttpClient;
  catalog?: SpeechSynthesisCatalog;
  speedAppliedByProvider?: boolean;
  from?: number;
  settingsOverride?: ReadAloudSettings;
}

interface SynthesisStreamPayload {
  text: string;
  model: string;
  voice: string;
  speed: number;
  language: string;
  from?: number;
}

interface SynthesisTimingsPayload {
  token: string;
  after: number;
  levelsAfter: number;
}

export function createIdleReadAloudSnapshot(
  provider: ReadAloudProvider = 'off',
  speed: number = 1
): ReadAloudSnapshot {
  return {
    phase: 'idle',
    tier: 'none',
    messageId: '',
    provider,
    speed: clampReadAloudSpeed(speed),
    sentenceIndex: 0,
    sentenceCount: 0,
    activeText: '',
    activeWordIndex: -1,
    elapsedSeconds: 0,
    durationSeconds: 0,
    error: ''
  };
}

function cloneSnapshot(source: ReadAloudSnapshot): ReadAloudSnapshot {
  return {
    phase: source.phase,
    tier: source.tier,
    messageId: source.messageId,
    provider: source.provider,
    speed: source.speed,
    sentenceIndex: source.sentenceIndex,
    sentenceCount: source.sentenceCount,
    activeText: source.activeText,
    activeWordIndex: source.activeWordIndex,
    elapsedSeconds: source.elapsedSeconds,
    durationSeconds: source.durationSeconds,
    error: source.error
  };
}

function cloneSettings(source: ReadAloudSettings): ReadAloudSettings {
  return {
    provider: source.provider,
    environmentId: source.environmentId,
    model: source.model,
    voice: source.voice,
    speed: clampReadAloudSpeed(source.speed),
    language: source.language,
    skipCodeBlocks: source.skipCodeBlocks,
    backgroundPlayback: source.backgroundPlayback
  };
}

function normalizeCacheDir(cacheDir: string): string {
  if (typeof cacheDir !== 'string') return '';
  const trimmed = cacheDir.trim().replace(/\/+$/, '');
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return '';
  return trimmed;
}

function readAloudTempDirPath(cacheDir: string): string {
  const root = normalizeCacheDir(cacheDir);
  if (!root) return '';
  return root + '/' + READ_ALOUD_TEMP_DIR_NAME;
}

let tempNameSeq: number = 0;

function generateTempFileName(): string {
  tempNameSeq += 1;
  const randA = Math.floor(Math.random() * 0x100000000).toString(36);
  const randB = Math.floor(Math.random() * 0x100000000).toString(36);
  const token = (randA + randB).replace(/[^a-z0-9]/g, '').slice(0, 12);
  return 'ra-' + String(Date.now()) + '-' + String(tempNameSeq) + '-' + token + '.mp3';
}

function isNotFoundErrno(error: Object): boolean {
  return (error as BusinessError).code === ERRNO_ENOENT;
}

export function mapPlaybackSpeedToEnum(speed: number): media.PlaybackSpeed {
  if (speed <= 0.875) return media.PlaybackSpeed.SPEED_FORWARD_0_75_X;
  if (speed <= 1.125) return media.PlaybackSpeed.SPEED_FORWARD_1_00_X;
  if (speed <= 1.375) return media.PlaybackSpeed.SPEED_FORWARD_1_25_X;
  return media.PlaybackSpeed.SPEED_FORWARD_1_50_X;
}

function resolveCoreSpeechLanguage(language: string): string {
  const lower = language.trim().toLowerCase();
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) {
    return 'en-US';
  }
  return 'zh-CN';
}

function resolveCoreSpeechPerson(coreLanguage: string): number {
  return coreLanguage === 'en-US' ? 8 : 0;
}

function toReadAloudError(err: Object | undefined, fallback: string): Error {
  if (err instanceof Error && err.message) return err;
  const biz = err as BusinessError;
  if (biz && typeof biz.message === 'string' && biz.message.length > 0) {
    return new Error(biz.message);
  }
  return new Error(fallback);
}

class CoreSpeechSystemTtsAdapter implements SystemTtsAdapter {
  private engine: textToSpeech.TextToSpeechEngine | undefined = undefined;
  private activeLanguage: string = 'zh-CN';

  async init(language: string, backgroundPlayback: boolean, callbacks: SystemTtsCallbacks): Promise<void> {
    this.shutdown();
    const targetLang = resolveCoreSpeechLanguage(language);
    const extra: Record<string, Object> = {};
    extra['style'] = 'interaction-broadcast';
    extra['locate'] = 'CN';
    extra['name'] = 'ReadAloudEngine';
    if (backgroundPlayback) {
      extra['isBackStage'] = true;
    }

    let created: textToSpeech.TextToSpeechEngine;
    try {
      const params: textToSpeech.CreateEngineParams = {
        language: targetLang,
        person: resolveCoreSpeechPerson(targetLang),
        online: 1,
        extraParams: extra
      };
      created = await textToSpeech.createEngine(params);
      this.activeLanguage = targetLang;
    } catch (firstErr) {
      if (targetLang === 'zh-CN') {
        throw toReadAloudError(firstErr as Object, '系统朗读引擎初始化失败');
      }
      // Fallback to built-in zh-CN timbre if optional en-US timbre is not downloaded on device.
      try {
        const fallbackParams: textToSpeech.CreateEngineParams = {
          language: 'zh-CN',
          person: 0,
          online: 1,
          extraParams: extra
        };
        created = await textToSpeech.createEngine(fallbackParams);
        this.activeLanguage = 'zh-CN';
      } catch (fallbackErr) {
        throw toReadAloudError(fallbackErr as Object, '系统朗读引擎初始化失败');
      }
    }

    const listener: textToSpeech.SpeakListener = {
      onStart: (requestId: string, _response: textToSpeech.StartResponse): void => {
        callbacks.onStart(requestId);
      },
      onComplete: (requestId: string, response: textToSpeech.CompleteResponse): void => {
        const completeType = response && typeof response.type === 'number' ? response.type : 1;
        callbacks.onComplete(requestId, completeType);
      },
      onStop: (requestId: string, _response: textToSpeech.StopResponse): void => {
        callbacks.onStop(requestId);
      },
      onError: (requestId: string, errorCode: number, errorMessage: string): void => {
        callbacks.onError(requestId, errorCode, errorMessage);
      }
    };
    created.setListener(listener);
    this.engine = created;
  }

  speak(utterance: string, options: SystemTtsSpeakOptions): void {
    if (!this.engine) {
      throw new Error('系统朗读引擎未初始化');
    }
    const extra: Record<string, Object> = {};
    extra['speed'] = clampReadAloudSpeed(options.speed);
    extra['volume'] = 1;
    extra['pitch'] = 1;
    extra['languageContext'] = this.activeLanguage;
    extra['audioType'] = 'pcm';
    extra['soundChannel'] = 3;
    extra['playType'] = 1;
    const speakParams: textToSpeech.SpeakParams = {
      requestId: options.requestId,
      extraParams: extra
    };
    try {
      this.engine.speak(utterance, speakParams);
    } catch (err) {
      throw toReadAloudError(err as Object, '系统朗读播放失败');
    }
  }

  stop(): void {
    if (!this.engine) return;
    try {
      this.engine.stop();
    } catch (_) {}
  }

  shutdown(): void {
    const active = this.engine;
    this.engine = undefined;
    if (!active) return;
    try { active.stop(); } catch (_) {}
    try { active.shutdown(); } catch (_) {}
  }
}

class MediaKitAvPlayerInstance implements ReadAloudAvPlayerInstance {
  private player: media.AVPlayer;
  private released: boolean = false;

  constructor(player: media.AVPlayer, callbacks: ReadAloudAvPlayerCallbacks) {
    this.player = player;
    player.on('stateChange', (state: string) => {
      if (!this.released) callbacks.onStateChange(state);
    });
    player.on('timeUpdate', (time: number) => {
      if (!this.released) callbacks.onTimeUpdate(time);
    });
    player.on('durationUpdate', (dur: number) => {
      if (!this.released) callbacks.onDurationUpdate(dur);
    });
    player.on('error', (err: BusinessError) => {
      if (!this.released) {
        const code = err && typeof err.code === 'number' ? err.code : -1;
        const msg = err && typeof err.message === 'string' ? err.message : '音频播放失败';
        callbacks.onError(code, msg);
      }
    });
  }

  setUrl(url: string): void {
    if (this.released) return;
    this.player.url = url;
  }

  setFdSrc(fd: number, offset: number, length: number): void {
    if (this.released) return;
    const descriptor: media.AVFileDescriptor = { fd, offset, length };
    this.player.fdSrc = descriptor;
  }

  async prepare(): Promise<void> {
    if (this.released) return;
    try {
      await this.player.prepare();
    } catch (err) {
      throw toReadAloudError(err as Object, '音频准备失败');
    }
  }

  async play(): Promise<void> {
    if (this.released) return;
    try {
      await this.player.play();
    } catch (err) {
      throw toReadAloudError(err as Object, '音频播放失败');
    }
  }

  async pause(): Promise<void> {
    if (this.released) return;
    try {
      await this.player.pause();
    } catch (err) {
      throw toReadAloudError(err as Object, '音频暂停失败');
    }
  }

  async stop(): Promise<void> {
    if (this.released) return;
    try {
      await this.player.stop();
    } catch (err) {
      throw toReadAloudError(err as Object, '音频停止失败');
    }
  }

  setSpeed(speed: number): void {
    if (this.released) return;
    this.player.setSpeed(mapPlaybackSpeedToEnum(speed));
  }

  async release(): Promise<void> {
    if (this.released) return;
    this.released = true;
    try { this.player.off('stateChange'); } catch (_) {}
    try { this.player.off('timeUpdate'); } catch (_) {}
    try { this.player.off('durationUpdate'); } catch (_) {}
    try { this.player.off('error'); } catch (_) {}
    try { await this.player.release(); } catch (_) {}
  }
}

class MediaKitAvPlayerAdapter implements AvPlayerAdapter {
  async create(callbacks: ReadAloudAvPlayerCallbacks): Promise<ReadAloudAvPlayerInstance> {
    try {
      const player = await media.createAVPlayer();
      return new MediaKitAvPlayerInstance(player, callbacks);
    } catch (err) {
      throw toReadAloudError(err as Object, '音频播放器初始化失败');
    }
  }
}

class DownloadErrorBox {
  cancelled: boolean = false;
  value: Error | undefined = undefined;
}

class MediaHttpAudioDownloader implements AudioDownloaderAdapter {
  async downloadStream(req: AudioDownloadRequest): Promise<number> {
    if (req.signal.aborted) {
      throw new VoiceCancelledError('已取消朗读音频下载');
    }
    const httpRequest = http.createHttp();
    const chunkError = new DownloadErrorBox();
    const unsubscribeAbort = req.signal.onAbort(() => {
      try { httpRequest.destroy(); } catch (_) {}
    });
    try {
      httpRequest.on('dataReceive', (data: ArrayBuffer) => {
        if (chunkError.cancelled || chunkError.value !== undefined) return;
        if (req.signal.aborted) {
          chunkError.cancelled = true;
          try { httpRequest.destroy(); } catch (_) {}
          return;
        }
        if (data.byteLength <= 0) return;
        try {
          req.onChunk(data);
        } catch (err) {
          if (err instanceof VoiceCancelledError) {
            chunkError.cancelled = true;
          } else {
            chunkError.value = err instanceof Error ? err : new Error(String(err || '写入朗读临时文件失败'));
          }
          try { httpRequest.destroy(); } catch (_) {}
        }
      });
      const headers: Record<string, string> = {};
      headers['Accept'] = 'audio/mpeg, */*';
      const baseOptions: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        header: headers,
        usingCache: false,
        connectTimeout: 15000,
        readTimeout: 120000,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      };
      const options: http.HttpRequestOptions = withDirectProxyPolicy(req.url, baseOptions);
      const statusCode = await httpRequest.requestInStream(req.url, options);
      if (chunkError.cancelled) throw new VoiceCancelledError('已取消朗读音频下载');
      if (chunkError.value !== undefined) throw chunkError.value;
      if (req.signal.aborted) throw new VoiceCancelledError('已取消朗读音频下载');
      return statusCode;
    } catch (err) {
      if (chunkError.cancelled) throw new VoiceCancelledError('已取消朗读音频下载');
      if (chunkError.value !== undefined) throw chunkError.value;
      if (req.signal.aborted) throw new VoiceCancelledError('已取消朗读音频下载');
      throw err instanceof Error ? err : new Error('下载朗读音频失败');
    } finally {
      unsubscribeAbort();
      try { httpRequest.off('dataReceive'); } catch (_) {}
      try { httpRequest.destroy(); } catch (_) {}
    }
  }
}

class CoreFileReadAloudFileStore implements ReadAloudFileStoreAdapter {
  ensureDir(dirPath: string): void {
    try {
      const stat = fileIo.lstatSync(dirPath);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error('朗读缓存目录类型无效');
      }
      return;
    } catch (err) {
      if (!isNotFoundErrno(err as Object)) {
        throw toReadAloudError(err as Object, '校验朗读缓存目录失败');
      }
    }
    try {
      fileIo.mkdirSync(dirPath);
    } catch (err) {
      throw toReadAloudError(err as Object, '创建朗读缓存目录失败');
    }
  }

  openForWrite(filePath: string): number {
    try {
      const noFollowFlag: number = typeof fileIo.OpenMode.NOFOLLOW === 'number' ? fileIo.OpenMode.NOFOLLOW : 0;
      const mode: number = fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | noFollowFlag;
      const file = fileIo.openSync(filePath, mode);
      return file.fd;
    } catch (err) {
      throw toReadAloudError(err as Object, '创建朗读临时文件失败');
    }
  }

  writeSync(fd: number, chunk: ArrayBuffer): number {
    try {
      return fileIo.writeSync(fd, chunk);
    } catch (err) {
      throw toReadAloudError(err as Object, '写入朗读临时文件失败');
    }
  }

  openForRead(filePath: string): OpenedReadAloudTempFile {
    try {
      const pathStat = fileIo.lstatSync(filePath);
      if (!pathStat.isFile() || pathStat.isSymbolicLink()) {
        throw new Error('朗读临时文件类型无效');
      }
    } catch (err) {
      throw toReadAloudError(err as Object, '读取朗读临时文件状态失败');
    }
    let file: fileIo.File;
    try {
      const noFollowFlag: number = typeof fileIo.OpenMode.NOFOLLOW === 'number' ? fileIo.OpenMode.NOFOLLOW : 0;
      const mode: number = fileIo.OpenMode.READ_ONLY | noFollowFlag;
      file = fileIo.openSync(filePath, mode);
    } catch (err) {
      throw toReadAloudError(err as Object, '打开朗读临时文件失败');
    }
    try {
      const fdStat = fileIo.statSync(file.fd);
      if (!fdStat.isFile() || fdStat.isSymbolicLink()) {
        throw new Error('朗读临时文件句柄无效');
      }
      return { path: filePath, fd: file.fd, size: fdStat.size };
    } catch (err) {
      try { fileIo.closeSync(file.fd); } catch (_) {}
      throw toReadAloudError(err as Object, '校验朗读临时文件失败');
    }
  }

  closeFd(fd: number): void {
    if (fd < 0) return;
    try { fileIo.closeSync(fd); } catch (_) {}
  }

  unlink(filePath: string): void {
    if (!filePath) return;
    try {
      const stat = fileIo.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) return;
      fileIo.unlinkSync(filePath);
    } catch (_) {}
  }

  listOwnedFiles(dirPath: string): string[] {
    try {
      const dirStat = fileIo.lstatSync(dirPath);
      if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return [];
      const names = fileIo.listFileSync(dirPath);
      const out: string[] = [];
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (isOwnedReadAloudTempName(name)) {
          out.push(dirPath + '/' + name);
        }
      }
      return out;
    } catch (_) {
      return [];
    }
  }
}

export function sweepOrphanTempFiles(
  cacheDir: string,
  fileStore?: ReadAloudFileStoreAdapter
): number {
  const dirPath = readAloudTempDirPath(cacheDir);
  if (!dirPath) return 0;
  const store: ReadAloudFileStoreAdapter = fileStore ? fileStore : new CoreFileReadAloudFileStore();
  const files = store.listOwnedFiles(dirPath);
  let removed = 0;
  for (let i = 0; i < files.length; i++) {
    try {
      store.unlink(files[i]);
      removed += 1;
    } catch (_) {}
  }
  return removed;
}

function extractSynthesisErrorMessage(err: Object | undefined, provider: SpeechSynthesisProvider): string {
  if (err instanceof EnvironmentHttpError) {
    if (err.reason && isSpeechSynthesisErrorReason(err.reason)) {
      return formatSpeechSynthesisError(provider, err.reason);
    }
    if (err.rawBody) {
      try {
        const parsed = optionalRecord(JSON.parse(err.rawBody) as Object);
        if (parsed && typeof parsed.reason === 'string' && isSpeechSynthesisErrorReason(parsed.reason)) {
          return formatSpeechSynthesisError(provider, parsed.reason);
        }
      } catch (_) {}
    }
    if (err.message) return err.message;
  }
  const asRecord = optionalRecord(err);
  if (asRecord && typeof asRecord.reason === 'string' && isSpeechSynthesisErrorReason(asRecord.reason)) {
    return formatSpeechSynthesisError(provider, asRecord.reason);
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return formatSpeechSynthesisError(provider, 'unavailable');
}

export class ReadAloudController {
  private systemTts: SystemTtsAdapter;
  private avPlayerAdapter: AvPlayerAdapter;
  private downloader: AudioDownloaderAdapter;
  private fileStore: ReadAloudFileStoreAdapter;
  private cacheDir: string = '';
  private idleCleanupTimeoutMs: number;
  private timingsPollDelayMs: number;

  private settings: ReadAloudSettings = defaultReadAloudSettings();
  private catalog: SpeechSynthesisCatalog = EMPTY_SPEECH_SYNTHESIS_CATALOG;
  private hasExplicitCatalog: boolean = false;
  private catalogCache: Map<string, SpeechSynthesisCatalog> = new Map();
  private state: ReadAloudSnapshot = createIdleReadAloudSnapshot();
  private listeners: Set<(snapshot: ReadAloudSnapshot) => void> = new Set();
  private onStartHook: (() => void) | undefined = undefined;
  private canStartHook: (() => string) | undefined = undefined;

  private generation: number = 0;
  private utteranceSeq: number = 0;
  private foreground: boolean = true;

  // Tier 1 (System CoreSpeechKit) state
  private sentences: ReadAloudSentenceSpan[] = [];
  private activeSystemSettings: ReadAloudSettings = defaultReadAloudSettings();
  private systemTtsInitialized: boolean = false;
  private systemTtsLanguage: string = '';
  private systemTtsBackground: boolean = true;
  private activeUtteranceRequestId: string = '';
  private idleCleanupTimer: number = -1;

  // Tier 2 (Stream / Temp-file) state
  private avPlayer: ReadAloudAvPlayerInstance | undefined = undefined;
  private activeTempFile: OpenedReadAloudTempFile | undefined = undefined;
  private activeAbort: VoiceAbortController | undefined = undefined;
  private timingsTimer: number = -1;
  private words: SpeechSynthesisWord[] = [];
  private levels: SpeechSynthesisLevel[] = [];
  private tier2Spans: ReadAloudTextSpan[] = [];
  private tier2SpanIndex: number = 0;
  private tier2FallbackUsed: boolean = false;
  private tier2EffectiveRate: number = 1;
  private tier2SpeedAppliedByProvider: boolean = false;
  private tier2ActiveText: string = '';
  private tier2Client: ReadAloudHttpClient | undefined = undefined;
  private tier2ClientGen: number = 0;
  private tier2ClientEnvId: string = '';
  private tier2Provider: SpeechSynthesisProvider = 'local';
  private tier2Settings: ReadAloudSettings = defaultReadAloudSettings();
  private tier2Catalog: SpeechSynthesisCatalog = EMPTY_SPEECH_SYNTHESIS_CATALOG;
  private tier2SpeedOverride: boolean | undefined = undefined;

  constructor(options?: ReadAloudControllerOptions) {
    this.systemTts = options && options.systemTts ? options.systemTts : new CoreSpeechSystemTtsAdapter();
    this.avPlayerAdapter = options && options.avPlayer ? options.avPlayer : new MediaKitAvPlayerAdapter();
    this.downloader = options && options.downloader ? options.downloader : new MediaHttpAudioDownloader();
    this.fileStore = options && options.fileStore ? options.fileStore : new CoreFileReadAloudFileStore();
    this.cacheDir = options && options.cacheDir ? normalizeCacheDir(options.cacheDir) : '';
    this.idleCleanupTimeoutMs = options && typeof options.idleCleanupTimeoutMs === 'number' &&
      options.idleCleanupTimeoutMs >= 0
      ? options.idleCleanupTimeoutMs
      : IDLE_CLEANUP_TIMEOUT_MS;
    this.timingsPollDelayMs = options && typeof options.timingsPollDelayMs === 'number' &&
      options.timingsPollDelayMs >= 0
      ? options.timingsPollDelayMs
      : DEFAULT_TIMINGS_POLL_DELAY_MS;
  }

  setCacheDir(cacheDir: string): void {
    this.cacheDir = normalizeCacheDir(cacheDir);
  }

  sweepOrphanTempFiles(): number {
    if (!this.cacheDir) return 0;
    return sweepOrphanTempFiles(this.cacheDir, this.fileStore);
  }

  setOnStartHook(fn: (() => void) | undefined): void {
    this.onStartHook = fn;
  }

  setCanStartHook(fn: (() => string) | undefined): void {
    this.canStartHook = fn;
  }

  setSettings(settings: ReadAloudSettings): void {
    const prev = this.settings;
    const next = cloneSettings(settings);
    const targetChanged = next.provider !== prev.provider || next.environmentId !== prev.environmentId;
    if (targetChanged && (this.state.phase === 'loading' || this.state.phase === 'playing' || this.state.phase === 'paused')) {
      this.stop();
    }
    this.settings = next;
    this.activeSystemSettings.backgroundPlayback = this.settings.backgroundPlayback;
    this.tier2Settings.backgroundPlayback = this.settings.backgroundPlayback;
    if (this.state.phase === 'idle') {
      this.state.provider = this.settings.provider;
      this.state.speed = this.settings.speed;
      this.emit();
    }
  }

  getSettings(): ReadAloudSettings {
    return cloneSettings(this.settings);
  }

  setCatalog(catalog: SpeechSynthesisCatalog): void {
    this.catalog = catalog;
    this.hasExplicitCatalog = true;
  }

  setCatalogFor(
    environmentId: string,
    base: string,
    provider: SpeechSynthesisProvider,
    catalog: SpeechSynthesisCatalog
  ): void {
    const key = buildSynthesisCatalogCacheKey(environmentId, base, provider);
    if (!catalog.error && (catalog.models.length > 0 || catalog.defaultModel.length > 0)) {
      this.catalogCache.set(key, catalog);
    } else {
      this.catalogCache.delete(key);
    }
  }

  getCatalogFor(
    environmentId: string,
    base: string,
    provider: SpeechSynthesisProvider
  ): SpeechSynthesisCatalog | undefined {
    const key = buildSynthesisCatalogCacheKey(environmentId, base, provider);
    return this.catalogCache.get(key);
  }

  clearCatalogCache(): void {
    this.catalogCache.clear();
  }

  async fetchCatalog(
    client: ReadAloudHttpClient,
    provider: SpeechSynthesisProvider,
    signal?: VoiceAbortSignal
  ): Promise<SpeechSynthesisCatalog> {
    if (!client.ready) {
      throw new Error('当前环境未连接，无法获取朗读模型目录');
    }
    const clientGen = client.generationValue();
    const clientEnvId = client.activeEnvironmentId();
    const httpBase = client.activeBase();
    const raw = await client.voiceHttpJson(
      '/api/voice/synthesis/' + provider + '/models',
      'GET',
      '',
      SYNTHESIS_START_TIMEOUT_MS,
      signal
    );
    const parsed = parseSpeechSynthesisCatalog(raw);
    if (client.ready && client.generationValue() === clientGen &&
      client.activeEnvironmentId() === clientEnvId && client.activeBase() === httpBase) {
      this.setCatalogFor(clientEnvId, httpBase, provider, parsed);
    }
    return parsed;
  }

  getSnapshot(): ReadAloudSnapshot {
    return cloneSnapshot(this.state);
  }

  getWords(): SpeechSynthesisWord[] {
    return this.words.slice();
  }

  subscribe(listener: (snapshot: ReadAloudSnapshot) => void): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = cloneSnapshot(this.state);
    const currentListeners = Array.from(this.listeners);
    for (let i = 0; i < currentListeners.length; i++) {
      try {
        currentListeners[i](snap);
      } catch (_) {}
    }
  }

  private checkCanStart(): string {
    const hook = this.canStartHook;
    if (!hook) return '';
    try {
      const reason = hook();
      return typeof reason === 'string' ? reason.trim() : '';
    } catch (_) {
      return '';
    }
  }

  private invokeOnStartHook(): void {
    const hook = this.onStartHook;
    if (!hook) return;
    try {
      hook();
    } catch (_) {}
  }

  private clearIdleCleanupTimer(): void {
    if (this.idleCleanupTimer >= 0) {
      clearTimeout(this.idleCleanupTimer);
      this.idleCleanupTimer = -1;
    }
  }

  private armIdleCleanupTimer(): void {
    this.clearIdleCleanupTimer();
    if (!this.systemTtsInitialized) return;
    this.idleCleanupTimer = setTimeout(() => {
      this.idleCleanupTimer = -1;
      if (this.state.phase !== 'playing' && this.state.phase !== 'loading') {
        this.shutdownSystemTts();
      }
    }, this.idleCleanupTimeoutMs) as number;
  }

  private shutdownSystemTts(): void {
    this.clearIdleCleanupTimer();
    this.activeUtteranceRequestId = '';
    if (!this.systemTtsInitialized) return;
    this.systemTtsInitialized = false;
    this.systemTtsLanguage = '';
    try {
      this.systemTts.shutdown();
    } catch (_) {}
  }

  private clearTimingsTimer(): void {
    if (this.timingsTimer >= 0) {
      clearTimeout(this.timingsTimer);
      this.timingsTimer = -1;
    }
  }

  private abortInFlight(): void {
    this.clearTimingsTimer();
    const abort = this.activeAbort;
    this.activeAbort = undefined;
    if (abort) {
      abort.abort();
    }
  }

  private cleanupActiveTempFile(): void {
    const active = this.activeTempFile;
    this.activeTempFile = undefined;
    if (!active) return;
    this.fileStore.closeFd(active.fd);
    this.fileStore.unlink(active.path);
  }

  private async releaseAvPlayerAndTempFile(releaseTempFile: boolean): Promise<void> {
    const player = this.avPlayer;
    this.avPlayer = undefined;
    const tempFile = releaseTempFile ? this.activeTempFile : undefined;
    if (releaseTempFile) {
      this.activeTempFile = undefined;
    }
    if (player) {
      try { await player.release(); } catch (_) {}
    }
    if (tempFile) {
      this.fileStore.closeFd(tempFile.fd);
      this.fileStore.unlink(tempFile.path);
    }
  }

  private resetRuntimeResources(keepSystemTtsWarm: boolean): void {
    this.abortInFlight();
    this.activeUtteranceRequestId = '';
    if (this.systemTtsInitialized) {
      try { this.systemTts.stop(); } catch (_) {}
      if (!keepSystemTtsWarm) {
        this.shutdownSystemTts();
      }
    }
    const player = this.avPlayer;
    this.avPlayer = undefined;
    const tempFile = this.activeTempFile;
    this.activeTempFile = undefined;
    if (player) {
      void player.release().catch(() => {}).finally(() => {
        if (tempFile) {
          this.fileStore.closeFd(tempFile.fd);
          this.fileStore.unlink(tempFile.path);
        }
      });
    } else if (tempFile) {
      this.fileStore.closeFd(tempFile.fd);
      this.fileStore.unlink(tempFile.path);
    }
    this.words = [];
    this.levels = [];
    this.tier2Spans = [];
    this.tier2SpanIndex = 0;
    this.tier2FallbackUsed = false;
    this.tier2ActiveText = '';
  }

  stop(): void {
    this.generation += 1;
    this.sentences = [];
    this.resetRuntimeResources(true);
    this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
    this.emit();
    this.armIdleCleanupTimer();
  }

  stopForVoiceInput(): void {
    this.stop();
  }

  dispose(): void {
    this.generation += 1;
    this.sentences = [];
    this.resetRuntimeResources(false);
    this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
    this.listeners.clear();
  }

  setForeground(fg: boolean): void {
    this.foreground = fg;
    if (fg) return;
    const allowBackground = this.state.tier === 'system'
      ? this.activeSystemSettings.backgroundPlayback
      : (this.state.tier === 'stream' || this.state.tier === 'file'
        ? this.tier2Settings.backgroundPlayback
        : this.settings.backgroundPlayback);
    if (allowBackground) return;
    if (this.state.phase === 'idle' || this.state.phase === 'paused' || this.state.phase === 'error') {
      return;
    }
    if (this.state.tier === 'system' && this.state.phase === 'playing') {
      this.pause();
      return;
    }
    if (this.state.tier === 'stream' && this.state.phase === 'playing') {
      this.pause();
      return;
    }
    // For Tier 2B temp-file playback or loading state, stop cleanly so temp files and downloads are cleaned up immediately.
    this.stop();
  }

  async speak(messageId: string, markdown: string, options?: ReadAloudSpeakOptions): Promise<void> {
    const activeSettings = options && options.settingsOverride
      ? cloneSettings(options.settingsOverride)
      : cloneSettings(this.settings);
    const provider = activeSettings.provider;
    if (provider === 'off') {
      return;
    }

    const extracted = extractReadAloudSpeech(markdown, activeSettings.skipCodeBlocks);
    if (extracted.sentences.length === 0 || !extracted.text.trim()) {
      ++this.generation;
      this.sentences = [];
      this.resetRuntimeResources(provider === 'system');
      this.state = {
        phase: 'error',
        tier: 'none',
        messageId,
        provider,
        speed: activeSettings.speed,
        sentenceIndex: 0,
        sentenceCount: 0,
        activeText: '',
        activeWordIndex: -1,
        elapsedSeconds: 0,
        durationSeconds: 0,
        error: '没有可朗读的文本内容'
      };
      this.emit();
      this.armIdleCleanupTimer();
      return;
    }

    const blockedReason = this.checkCanStart();
    if (blockedReason.length > 0) {
      if (this.state.phase === 'idle' || this.state.phase === 'error') {
        this.state = {
          phase: 'error',
          tier: 'none',
          messageId,
          provider,
          speed: activeSettings.speed,
          sentenceIndex: 0,
          sentenceCount: 0,
          activeText: '',
          activeWordIndex: -1,
          elapsedSeconds: 0,
          durationSeconds: 0,
          error: blockedReason
        };
      } else {
        this.state.error = blockedReason;
      }
      this.emit();
      return;
    }

    const client = options ? options.client : undefined;
    if (provider !== 'system' && (!client || !client.ready)) {
      ++this.generation;
      this.sentences = [];
      this.resetRuntimeResources(false);
      this.state = {
        phase: 'error',
        tier: 'none',
        messageId,
        provider,
        speed: activeSettings.speed,
        sentenceIndex: 0,
        sentenceCount: 0,
        activeText: '',
        activeWordIndex: -1,
        elapsedSeconds: 0,
        durationSeconds: 0,
        error: '当前环境未连接，无法使用服务端朗读'
      };
      this.emit();
      return;
    }

    this.invokeOnStartHook();
    const gen = ++this.generation;
    this.sentences = [];
    this.resetRuntimeResources(provider === 'system');
    this.clearIdleCleanupTimer();

    if (provider === 'system') {
      await this.startTier1System(gen, messageId, extracted.sentences, activeSettings);
      return;
    }

    const explicitCatalog = options ? options.catalog : undefined;
    const speedOverride = options ? options.speedAppliedByProvider : undefined;
    const fromOffset = options ? options.from : undefined;
    await this.startTier2Synthesis(
      gen,
      messageId,
      provider,
      extracted.text,
      activeSettings,
      client,
      explicitCatalog,
      speedOverride,
      fromOffset
    );
  }

  private async ensureSystemTtsEngine(gen: number, language: string, backgroundPlayback: boolean): Promise<boolean> {
    const coreLang = resolveCoreSpeechLanguage(language);
    if (this.systemTtsInitialized &&
      this.systemTtsLanguage === coreLang &&
      this.systemTtsBackground === backgroundPlayback) {
      return true;
    }
    this.shutdownSystemTts();
    const callbacks: SystemTtsCallbacks = {
      onStart: (requestId: string): void => {
        if (this.activeUtteranceRequestId !== requestId || this.state.phase !== 'playing') return;
      },
      onComplete: (requestId: string, completeType: number): void => {
        this.handleSystemTtsComplete(requestId, completeType);
      },
      onStop: (_requestId: string): void => {},
      onError: (requestId: string, code: number, message: string): void => {
        this.handleSystemTtsError(requestId, code, message);
      }
    };
    await this.systemTts.init(language, backgroundPlayback, callbacks);
    if (gen !== this.generation) {
      try { this.systemTts.shutdown(); } catch (_) {}
      return false;
    }
    this.systemTtsInitialized = true;
    this.systemTtsLanguage = coreLang;
    this.systemTtsBackground = backgroundPlayback;
    return true;
  }

  private async startTier1System(
    gen: number,
    messageId: string,
    sentences: ReadAloudSentenceSpan[],
    activeSettings: ReadAloudSettings
  ): Promise<void> {
    this.sentences = sentences;
    this.activeSystemSettings = cloneSettings(activeSettings);
    this.state = {
      phase: 'loading',
      tier: 'system',
      messageId,
      provider: 'system',
      speed: activeSettings.speed,
      sentenceIndex: 0,
      sentenceCount: sentences.length,
      activeText: sentences[0].text,
      activeWordIndex: -1,
      elapsedSeconds: 0,
      durationSeconds: 0,
      error: ''
    };
    this.emit();

    try {
      const ready = await this.ensureSystemTtsEngine(gen, activeSettings.language, activeSettings.backgroundPlayback);
      if (!ready || gen !== this.generation) return;
      this.speakSystemSentence(gen, 0, activeSettings);
    } catch (err) {
      if (gen !== this.generation) return;
      const message = err instanceof Error && err.message ? err.message : '系统朗读初始化失败';
      this.state.phase = 'error';
      this.state.error = message;
      this.emit();
      this.armIdleCleanupTimer();
    }
  }

  private speakSystemSentence(gen: number, index: number, activeSettings: ReadAloudSettings): void {
    if (gen !== this.generation) return;
    if (index < 0 || index >= this.sentences.length) {
      this.sentences = [];
      this.activeUtteranceRequestId = '';
      this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
      this.emit();
      this.armIdleCleanupTimer();
      return;
    }
    const span = this.sentences[index];
    const utterance = span.text.length > CORE_SPEECH_MAX_CHUNK_CHARS
      ? span.text.slice(0, CORE_SPEECH_MAX_CHUNK_CHARS)
      : span.text;
    const requestId = 'ra' + String(gen) + 's' + String(index) + 'r' + String(++this.utteranceSeq);
    this.activeUtteranceRequestId = requestId;
    this.state.phase = 'playing';
    this.state.tier = 'system';
    this.state.sentenceIndex = index;
    this.state.sentenceCount = this.sentences.length;
    this.state.activeText = span.text;
    this.state.error = '';
    this.emit();

    try {
      const speakOptions: SystemTtsSpeakOptions = {
        requestId,
        speed: activeSettings.speed,
        language: activeSettings.language,
        backgroundPlayback: activeSettings.backgroundPlayback
      };
      this.systemTts.speak(utterance, speakOptions);
    } catch (err) {
      if (gen !== this.generation || this.activeUtteranceRequestId !== requestId) return;
      this.activeUtteranceRequestId = '';
      this.state.phase = 'error';
      this.state.error = err instanceof Error && err.message ? err.message : '系统朗读播放失败';
      this.emit();
      this.armIdleCleanupTimer();
    }
  }

  private handleSystemTtsComplete(requestId: string, completeType: number): void {
    // CoreSpeechKit emits type === 0 when synthesis finishes and type === 1 when playback finishes.
    if (completeType === 0) return;
    if (!this.activeUtteranceRequestId || requestId !== this.activeUtteranceRequestId) return;
    if (this.state.phase !== 'playing' || this.state.tier !== 'system') return;
    const gen = this.generation;
    this.activeUtteranceRequestId = '';
    const nextIndex = this.state.sentenceIndex + 1;
    if (nextIndex < this.sentences.length) {
      this.speakSystemSentence(gen, nextIndex, this.activeSystemSettings);
    } else {
      this.sentences = [];
      this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
      this.emit();
      this.armIdleCleanupTimer();
    }
  }

  private handleSystemTtsError(requestId: string, code: number, message: string): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'loading') return;
    if (this.activeUtteranceRequestId && requestId && requestId !== this.activeUtteranceRequestId) return;
    this.activeUtteranceRequestId = '';
    this.state.phase = 'error';
    this.state.error = message ? message : ('系统朗读失败（' + String(code) + '）');
    this.emit();
    this.armIdleCleanupTimer();
  }

  private async startTier2Synthesis(
    gen: number,
    messageId: string,
    provider: SpeechSynthesisProvider,
    spokenText: string,
    activeSettings: ReadAloudSettings,
    client: ReadAloudHttpClient | undefined,
    explicitCatalog: SpeechSynthesisCatalog | undefined,
    speedOverride: boolean | undefined,
    fromOffset: number | undefined
  ): Promise<void> {
    if (!client || !client.ready) {
      this.state = {
        phase: 'error',
        tier: 'none',
        messageId,
        provider,
        speed: activeSettings.speed,
        sentenceIndex: 0,
        sentenceCount: 0,
        activeText: '',
        activeWordIndex: -1,
        elapsedSeconds: 0,
        durationSeconds: 0,
        error: '当前环境未连接，无法使用服务端朗读'
      };
      this.emit();
      return;
    }

    const spans = splitReadAloudSpans(spokenText, SPEECH_SYNTHESIS_MAX_TEXT);
    if (spans.length === 0) {
      this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
      this.emit();
      return;
    }

    const clientGen = client.generationValue();
    const clientEnvId = client.activeEnvironmentId();
    const httpBase = client.activeBase();

    this.tier2Spans = spans;
    this.tier2SpanIndex = 0;
    this.tier2Client = client;
    this.tier2ClientGen = clientGen;
    this.tier2ClientEnvId = clientEnvId;
    this.tier2Provider = provider;
    this.tier2Settings = activeSettings;
    this.tier2Catalog = EMPTY_SPEECH_SYNTHESIS_CATALOG;
    this.tier2SpeedOverride = speedOverride;

    this.state = {
      phase: 'loading',
      tier: 'none',
      messageId,
      provider,
      speed: activeSettings.speed,
      sentenceIndex: 0,
      sentenceCount: spans.length,
      activeText: spans[0].text,
      activeWordIndex: -1,
      elapsedSeconds: 0,
      durationSeconds: 0,
      error: ''
    };
    this.emit();

    let resolvedCatalog: SpeechSynthesisCatalog | undefined = explicitCatalog;
    if (resolvedCatalog === undefined) {
      resolvedCatalog = this.getCatalogFor(clientEnvId, httpBase, provider);
    }
    if (resolvedCatalog === undefined && this.hasExplicitCatalog) {
      resolvedCatalog = this.catalog;
    }
    const needsCatalogFetch = resolvedCatalog === undefined &&
      (speedOverride === undefined || activeSettings.model.trim().length === 0);
    if (needsCatalogFetch) {
      const catalogAbort = new VoiceAbortController();
      this.activeAbort = catalogAbort;
      try {
        resolvedCatalog = await this.fetchCatalog(client, provider, catalogAbort.signal);
        if (gen !== this.generation || catalogAbort.signal.aborted) return;
        if (!client.ready || client.generationValue() !== clientGen || client.activeEnvironmentId() !== clientEnvId) {
          this.failTier2(gen, '环境连接已变化，请重新开始朗读');
          return;
        }
      } catch (err) {
        if (gen !== this.generation || catalogAbort.signal.aborted || err instanceof VoiceCancelledError) return;
        this.failTier2(gen, extractSynthesisErrorMessage(err as Object, provider));
        return;
      } finally {
        if (this.activeAbort === catalogAbort) {
          this.activeAbort = undefined;
        }
      }
    }

    const finalCatalog = resolvedCatalog !== undefined ? resolvedCatalog : EMPTY_SPEECH_SYNTHESIS_CATALOG;
    this.tier2Catalog = finalCatalog;

    await this.synthesizeAndPlaySpan(gen, 0, fromOffset);
  }

  private async synthesizeAndPlaySpan(gen: number, spanIndex: number, fromOffset?: number): Promise<void> {
    if (gen !== this.generation) return;
    if (spanIndex >= this.tier2Spans.length) {
      this.resetRuntimeResources(true);
      this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
      this.emit();
      return;
    }
    const client = this.tier2Client;
    if (!client || !client.ready ||
      client.generationValue() !== this.tier2ClientGen ||
      client.activeEnvironmentId() !== this.tier2ClientEnvId) {
      this.failTier2(gen, '当前环境连接已断开，朗读已停止');
      return;
    }

    const span = this.tier2Spans[spanIndex];
    const provider = this.tier2Provider;
    const activeSettings = this.tier2Settings;
    if (this.tier2Catalog.error && this.tier2Catalog.error.length > 0) {
      this.failTier2(gen, this.tier2Catalog.error);
      return;
    }
    const model = resolveSynthesisModel(provider, activeSettings.model, this.tier2Catalog);
    if (provider === 'openrouter' && !model) {
      const msg = this.tier2Catalog.error && this.tier2Catalog.error.length > 0
        ? this.tier2Catalog.error
        : formatSpeechSynthesisError('openrouter', 'model-unavailable');
      this.failTier2(gen, msg);
      return;
    }
    const voice = resolveSynthesisVoice(activeSettings.voice, model, this.tier2Catalog);
    const speedApplied = this.tier2SpeedOverride !== undefined
      ? this.tier2SpeedOverride
      : speechSpeedAppliedByProvider(this.tier2Catalog, model);
    const effectiveRate = resolveEffectivePlaybackRate(activeSettings.speed, speedApplied);
    const needsSpeed = needsClientSpeedAdjustment(activeSettings.speed, speedApplied);

    this.tier2SpanIndex = spanIndex;
    this.tier2FallbackUsed = false;
    this.tier2EffectiveRate = effectiveRate;
    this.tier2SpeedAppliedByProvider = speedApplied;
    this.tier2ActiveText = span.text;
    this.words = [];
    this.levels = [];
    const firstNewline = span.text.indexOf('\n');
    const initialLine = (firstNewline >= 0 ? span.text.slice(0, firstNewline) : span.text).trim();
    this.state.phase = 'loading';
    this.state.sentenceIndex = spanIndex;
    this.state.sentenceCount = this.tier2Spans.length;
    this.state.activeText = initialLine || span.text;
    this.state.activeWordIndex = -1;
    this.state.elapsedSeconds = 0;
    this.state.durationSeconds = 0;
    this.state.error = '';
    this.emit();

    const abort = new VoiceAbortController();
    this.activeAbort = abort;
    const clientGen = this.tier2ClientGen;
    const clientEnvId = this.tier2ClientEnvId;
    const httpBase = client.activeBase();

    const payload: SynthesisStreamPayload = {
      text: span.text,
      model,
      voice,
      speed: activeSettings.speed,
      language: activeSettings.language
    };
    if (spanIndex === 0 && fromOffset !== undefined && Number.isInteger(fromOffset) && fromOffset > 0) {
      payload.from = fromOffset;
    }

    let audioUrl: string;
    let token: string;
    try {
      const response = await client.voiceHttpJson(
        '/api/voice/synthesis/' + provider + '/stream',
        'POST',
        JSON.stringify(payload),
        SYNTHESIS_START_TIMEOUT_MS,
        abort.signal
      );
      if (gen !== this.generation || abort.signal.aborted) return;
      if (!client.ready || client.generationValue() !== clientGen || client.activeEnvironmentId() !== clientEnvId) {
        this.failTier2(gen, '环境连接已变化，请重新开始朗读');
        return;
      }
      const row = record(response);
      token = text(row.token);
      audioUrl = buildSynthesisAudioUrl(httpBase, token);
    } catch (err) {
      if (gen !== this.generation || abort.signal.aborted || err instanceof VoiceCancelledError) return;
      this.failTier2(gen, extractSynthesisErrorMessage(err as Object, provider));
      return;
    }

    // Start polling timings for the issued token (in parallel with Tier 2A or Tier 2B playback).
    this.startTimingsPolling(gen, client, clientGen, clientEnvId, token, abort.signal);

    if (needsSpeed) {
      // Tier 2B directly when client playback speed adjustment is needed (AVPlayer.setSpeed not supported on live streams).
      await this.playTier2File(gen, audioUrl, effectiveRate, abort);
    } else {
      // Tier 2A foreground AVPlayer stream first; falls back to Tier 2B reusing the SAME audioUrl/token on any stream error.
      await this.playTier2Stream(gen, audioUrl, effectiveRate, abort);
    }
  }

  private startTimingsPolling(
    gen: number,
    client: ReadAloudHttpClient,
    clientGen: number,
    clientEnvId: string,
    token: string,
    signal: VoiceAbortSignal
  ): void {
    this.clearTimingsTimer();
    let consecutiveErrors = 0;

    const pollOnce = async (): Promise<void> => {
      if (gen !== this.generation || signal.aborted) return;
      if (!client.ready || client.generationValue() !== clientGen || client.activeEnvironmentId() !== clientEnvId) {
        return;
      }
      const reqPayload: SynthesisTimingsPayload = {
        token,
        after: this.words.length,
        levelsAfter: this.levels.length
      };
      try {
        const res = await client.voiceHttpJson(
          '/api/voice/synthesis/timings',
          'POST',
          JSON.stringify(reqPayload),
          TIMINGS_POLL_TIMEOUT_MS,
          signal
        );
        if (gen !== this.generation || signal.aborted) return;
        consecutiveErrors = 0;
        const parsed = parseSpeechSynthesisTimings(res);
        let changed = false;
        if (parsed.words.length > 0) {
          for (let i = 0; i < parsed.words.length; i++) {
            this.words.push(parsed.words[i]);
          }
          changed = true;
        }
        if (parsed.levels && parsed.levels.length > 0) {
          for (let i = 0; i < parsed.levels.length; i++) {
            this.levels.push(parsed.levels[i]);
          }
        }
        if (parsed.durationSeconds !== undefined && parsed.durationSeconds > 0 &&
          parsed.durationSeconds !== this.state.durationSeconds) {
          this.state.durationSeconds = parsed.durationSeconds;
          changed = true;
        }
        const nextWordIndex = findActiveWordIndex(this.words, this.state.elapsedSeconds);
        if (nextWordIndex !== this.state.activeWordIndex) {
          this.state.activeWordIndex = nextWordIndex;
          changed = true;
        }
        if (changed) {
          this.emit();
        }
        if (parsed.done) return;
      } catch (_) {
        if (gen !== this.generation || signal.aborted) return;
        consecutiveErrors += 1;
        if (consecutiveErrors >= MAX_CONSECUTIVE_TIMINGS_ERRORS) return;
      }
      if (gen !== this.generation || signal.aborted) return;
      this.timingsTimer = setTimeout(() => {
        this.timingsTimer = -1;
        void pollOnce();
      }, this.timingsPollDelayMs) as number;
    };

    void pollOnce();
  }

  private async playTier2Stream(
    gen: number,
    audioUrl: string,
    effectiveRate: number,
    abort: VoiceAbortController
  ): Promise<void> {
    if (gen !== this.generation || abort.signal.aborted) return;
    this.state.tier = 'stream';
    this.state.phase = 'loading';
    this.emit();

    let handledFailure = false;
    const triggerFallback = (reason: string): void => {
      if (handledFailure || gen !== this.generation || abort.signal.aborted) return;
      handledFailure = true;
      if (!this.tier2FallbackUsed) {
        this.tier2FallbackUsed = true;
        // Reuse the ALREADY-ISSUED audioUrl/token — NEVER re-POST /stream!
        void this.releaseAvPlayerAndTempFile(false).then(() => {
          if (gen !== this.generation || abort.signal.aborted) return;
          void this.playTier2File(gen, audioUrl, effectiveRate, abort);
        });
      } else {
        this.failTier2(gen, reason);
      }
    };

    try {
      const callbacks: ReadAloudAvPlayerCallbacks = {
        onStateChange: (state: string): void => {
          if (gen !== this.generation || handledFailure) return;
          if (state === 'initialized') {
            if (this.avPlayer) {
              void this.avPlayer.prepare().catch(() => triggerFallback('音频流准备失败'));
            }
          } else if (state === 'prepared') {
            if (this.avPlayer) {
              void this.avPlayer.play().catch(() => triggerFallback('音频流播放启动失败'));
            }
          } else if (state === 'playing') {
            this.state.phase = 'playing';
            this.emit();
          } else if (state === 'paused') {
            if (this.state.phase !== 'idle') {
              this.state.phase = 'paused';
              this.emit();
            }
          } else if (state === 'completed') {
            void this.handleTier2SpanCompleted(gen);
          } else if (state === 'error') {
            triggerFallback('音频流播放失败');
          }
        },
        onTimeUpdate: (timeMs: number): void => {
          this.handleAvTimeUpdate(gen, timeMs);
        },
        onDurationUpdate: (durationMs: number): void => {
          this.handleAvDurationUpdate(gen, durationMs);
        },
        onError: (_code: number, message: string): void => {
          triggerFallback(message || '音频流播放出错');
        }
      };

      const player = await this.avPlayerAdapter.create(callbacks);
      if (gen !== this.generation || abort.signal.aborted) {
        await player.release().catch(() => {});
        return;
      }
      this.avPlayer = player;
      player.setUrl(audioUrl);
    } catch (_) {
      triggerFallback('音频流播放器初始化失败');
    }
  }

  private async playTier2File(
    gen: number,
    audioUrl: string,
    effectiveRate: number,
    abort: VoiceAbortController
  ): Promise<void> {
    if (gen !== this.generation || abort.signal.aborted) return;
    this.state.tier = 'file';
    this.state.phase = 'loading';
    this.emit();

    const dirPath = readAloudTempDirPath(this.cacheDir);
    if (!dirPath) {
      this.failTier2(gen, '缺少缓存目录，无法缓存朗读音频');
      return;
    }

    let tempPath = '';
    let writeFd = -1;
    let totalWritten = 0;

    try {
      this.fileStore.ensureDir(dirPath);
      tempPath = dirPath + '/' + generateTempFileName();
      writeFd = this.fileStore.openForWrite(tempPath);

      const downloadReq: AudioDownloadRequest = {
        url: audioUrl,
        signal: abort.signal,
        onChunk: (chunk: ArrayBuffer): void => {
          if (gen !== this.generation || abort.signal.aborted) {
            throw new VoiceCancelledError('已取消朗读音频下载');
          }
          if (chunk.byteLength <= 0) return;
          if (totalWritten + chunk.byteLength > MAX_AUDIO_TEMP_BYTES) {
            throw new Error('朗读音频体积超出安全上限');
          }
          let offset = 0;
          while (offset < chunk.byteLength) {
            const slice = offset === 0 ? chunk : chunk.slice(offset);
            const written = this.fileStore.writeSync(writeFd, slice);
            if (written <= 0) {
              throw new Error('写入朗读临时音频失败');
            }
            offset += written;
          }
          totalWritten += chunk.byteLength;
        }
      };

      const statusCode = await this.downloader.downloadStream(downloadReq);
      this.fileStore.closeFd(writeFd);
      writeFd = -1;

      if (gen !== this.generation || abort.signal.aborted) {
        this.fileStore.unlink(tempPath);
        return;
      }
      if (statusCode !== 200 || totalWritten <= 0) {
        this.fileStore.unlink(tempPath);
        this.failTier2(gen, statusCode !== 200 ? ('朗读音频下载失败（' + String(statusCode) + '）') : '朗读音频内容为空');
        return;
      }
    } catch (err) {
      if (writeFd >= 0) {
        this.fileStore.closeFd(writeFd);
        writeFd = -1;
      }
      if (tempPath) {
        this.fileStore.unlink(tempPath);
      }
      if (gen !== this.generation || abort.signal.aborted || err instanceof VoiceCancelledError) {
        return;
      }
      const msg = err instanceof Error && err.message ? err.message : '下载朗读音频失败';
      this.failTier2(gen, msg);
      return;
    }

    let opened: OpenedReadAloudTempFile;
    try {
      opened = this.fileStore.openForRead(tempPath);
    } catch (err) {
      this.fileStore.unlink(tempPath);
      if (gen !== this.generation || abort.signal.aborted) return;
      this.failTier2(gen, err instanceof Error && err.message ? err.message : '打开朗读缓存文件失败');
      return;
    }

    if (gen !== this.generation || abort.signal.aborted) {
      this.fileStore.closeFd(opened.fd);
      this.fileStore.unlink(opened.path);
      return;
    }

    // Track opened fd & path BEFORE creating player so every stop/error/completion is guaranteed to close & unlink.
    this.activeTempFile = opened;

    let handledError = false;
    const handleFileError = (msg: string): void => {
      if (handledError || gen !== this.generation) return;
      handledError = true;
      this.failTier2(gen, msg);
    };

    try {
      const callbacks: ReadAloudAvPlayerCallbacks = {
        onStateChange: (state: string): void => {
          if (gen !== this.generation || handledError) return;
          if (state === 'initialized') {
            if (this.avPlayer) {
              void this.avPlayer.prepare().catch(() => handleFileError('朗读缓存音频准备失败'));
            }
          } else if (state === 'prepared') {
            if (this.avPlayer) {
              try {
                if (Math.abs(effectiveRate - 1) > 0.001) {
                  this.avPlayer.setSpeed(effectiveRate);
                }
              } catch (_) {}
              void this.avPlayer.play().catch(() => handleFileError('朗读缓存音频播放启动失败'));
            }
          } else if (state === 'playing') {
            this.state.phase = 'playing';
            this.emit();
          } else if (state === 'paused') {
            if (this.state.phase !== 'idle') {
              this.state.phase = 'paused';
              this.emit();
            }
          } else if (state === 'completed') {
            void this.handleTier2SpanCompleted(gen);
          } else if (state === 'error') {
            handleFileError('朗读缓存音频播放失败');
          }
        },
        onTimeUpdate: (timeMs: number): void => {
          this.handleAvTimeUpdate(gen, timeMs);
        },
        onDurationUpdate: (durationMs: number): void => {
          this.handleAvDurationUpdate(gen, durationMs);
        },
        onError: (_code: number, message: string): void => {
          handleFileError(message || '朗读缓存音频播放出错');
        }
      };

      const player = await this.avPlayerAdapter.create(callbacks);
      if (gen !== this.generation || abort.signal.aborted) {
        await player.release().catch(() => {});
        if (this.activeTempFile === opened) {
          this.cleanupActiveTempFile();
        }
        return;
      }
      this.avPlayer = player;
      player.setFdSrc(opened.fd, 0, opened.size);
    } catch (_) {
      this.failTier2(gen, '朗读播放器初始化失败');
    }
  }

  private handleAvTimeUpdate(gen: number, timeMs: number): void {
    if (gen !== this.generation || timeMs < 0) return;
    const seconds = timeMs / 1000;
    const nextWordIndex = findActiveWordIndex(this.words, seconds);
    this.state.elapsedSeconds = seconds;
    this.state.activeWordIndex = nextWordIndex;
    if (nextWordIndex >= 0 && nextWordIndex < this.words.length && this.tier2ActiveText.length > 0) {
      const word = this.words[nextWordIndex];
      if (word.start >= 0 && word.start < this.tier2ActiveText.length) {
        const lineStart = this.tier2ActiveText.lastIndexOf('\n', word.start) + 1;
        const nextNl = this.tier2ActiveText.indexOf('\n', word.start);
        const lineEnd = nextNl >= 0 ? nextNl : this.tier2ActiveText.length;
        const lineText = this.tier2ActiveText.slice(lineStart, lineEnd).trim();
        if (lineText) {
          this.state.activeText = lineText;
        }
      }
    }
    this.emit();
  }

  private handleAvDurationUpdate(gen: number, durationMs: number): void {
    if (gen !== this.generation || durationMs <= 0) return;
    this.state.durationSeconds = durationMs / 1000;
    this.emit();
  }

  private async handleTier2SpanCompleted(gen: number): Promise<void> {
    if (gen !== this.generation) return;
    this.clearTimingsTimer();
    await this.releaseAvPlayerAndTempFile(true);
    if (gen !== this.generation) return;
    const nextSpan = this.tier2SpanIndex + 1;
    if (nextSpan < this.tier2Spans.length) {
      await this.synthesizeAndPlaySpan(gen, nextSpan);
      return;
    }
    this.abortInFlight();
    this.words = [];
    this.levels = [];
    this.tier2Spans = [];
    this.state = createIdleReadAloudSnapshot(this.settings.provider, this.settings.speed);
    this.emit();
  }

  private failTier2(gen: number, message: string): void {
    if (gen !== this.generation) return;
    this.abortInFlight();
    const player = this.avPlayer;
    this.avPlayer = undefined;
    const tempFile = this.activeTempFile;
    this.activeTempFile = undefined;
    if (player) {
      void player.release().catch(() => {}).finally(() => {
        if (tempFile) {
          this.fileStore.closeFd(tempFile.fd);
          this.fileStore.unlink(tempFile.path);
        }
      });
    } else if (tempFile) {
      this.fileStore.closeFd(tempFile.fd);
      this.fileStore.unlink(tempFile.path);
    }
    this.state.phase = 'error';
    this.state.error = message;
    this.emit();
  }

  pause(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'loading') return;
    if (this.state.tier === 'system') {
      // API 20 safe: NEVER call pause(); call stop() and preserve sentenceIndex.
      this.activeUtteranceRequestId = '';
      this.state.phase = 'paused';
      try { this.systemTts.stop(); } catch (_) {}
      this.emit();
      this.armIdleCleanupTimer();
      return;
    }
    if ((this.state.tier === 'stream' || this.state.tier === 'file') && this.avPlayer && this.state.phase === 'playing') {
      this.state.phase = 'paused';
      this.emit();
      void this.avPlayer.pause().catch(() => {});
    }
  }

  async resume(): Promise<void> {
    if (this.state.phase !== 'paused') return;
    const blockedReason = this.checkCanStart();
    if (blockedReason.length > 0) {
      this.state.error = blockedReason;
      this.emit();
      return;
    }
    this.state.error = '';
    this.invokeOnStartHook();
    if (this.state.tier === 'system') {
      // API 20 safe: NEVER call resume(); re-speak from remembered sentenceIndex.
      const gen = this.generation;
      const resumeIndex = this.state.sentenceIndex;
      this.clearIdleCleanupTimer();
      try {
        const ready = await this.ensureSystemTtsEngine(
          gen,
          this.activeSystemSettings.language,
          this.activeSystemSettings.backgroundPlayback
        );
        if (!ready || gen !== this.generation) return;
        this.speakSystemSentence(gen, resumeIndex, this.activeSystemSettings);
      } catch (err) {
        if (gen !== this.generation) return;
        this.state.phase = 'error';
        this.state.error = err instanceof Error && err.message ? err.message : '恢复系统朗读失败';
        this.emit();
        this.armIdleCleanupTimer();
      }
      return;
    }
    if ((this.state.tier === 'stream' || this.state.tier === 'file') && this.avPlayer) {
      this.state.phase = 'playing';
      this.emit();
      try {
        await this.avPlayer.play();
      } catch (_) {
        this.failTier2(this.generation, '恢复朗读播放失败');
      }
    }
  }

  togglePlayPause(): void {
    if (this.state.phase === 'playing') {
      this.pause();
    } else if (this.state.phase === 'paused') {
      void this.resume();
    }
  }

  nextSentence(): boolean {
    if (this.state.tier !== 'system' || this.sentences.length === 0) return false;
    if (this.state.phase !== 'playing' && this.state.phase !== 'paused') return false;
    const nextIndex = this.state.sentenceIndex + 1;
    if (nextIndex >= this.sentences.length) return false;
    return this.jumpSystemSentence(nextIndex);
  }

  prevSentence(): boolean {
    if (this.state.tier !== 'system' || this.sentences.length === 0) return false;
    if (this.state.phase !== 'playing' && this.state.phase !== 'paused') return false;
    const prevIndex = this.state.sentenceIndex > 0 ? this.state.sentenceIndex - 1 : 0;
    return this.jumpSystemSentence(prevIndex);
  }

  private jumpSystemSentence(targetIndex: number): boolean {
    if (targetIndex < 0 || targetIndex >= this.sentences.length) return false;
    const gen = this.generation;
    const wasPlaying = this.state.phase === 'playing';
    this.activeUtteranceRequestId = '';
    if (wasPlaying) {
      try { this.systemTts.stop(); } catch (_) {}
      this.speakSystemSentence(gen, targetIndex, this.activeSystemSettings);
    } else {
      this.state.sentenceIndex = targetIndex;
      this.state.activeText = this.sentences[targetIndex].text;
      this.emit();
    }
    return true;
  }

  setSpeed(speed: number): number {
    const clamped = clampReadAloudSpeed(speed);
    this.settings.speed = clamped;
    this.activeSystemSettings.speed = clamped;
    this.tier2Settings.speed = clamped;
    this.state.speed = clamped;
    if (this.state.tier === 'system' && this.state.phase === 'playing') {
      const gen = this.generation;
      const idx = this.state.sentenceIndex;
      this.activeUtteranceRequestId = '';
      try { this.systemTts.stop(); } catch (_) {}
      this.speakSystemSentence(gen, idx, this.activeSystemSettings);
      return clamped;
    }
    if (this.state.tier === 'file' && this.avPlayer &&
      (this.state.phase === 'playing' || this.state.phase === 'paused') &&
      !this.tier2SpeedAppliedByProvider) {
      const nextRate = resolveEffectivePlaybackRate(clamped, false);
      this.tier2EffectiveRate = nextRate;
      try { this.avPlayer.setSpeed(nextRate); } catch (_) {}
    }
    this.emit();
    return clamped;
  }

  cycleSpeed(): number {
    const next = nextReadAloudSpeed(this.settings.speed);
    return this.setSpeed(next);
  }
}

export const readAloudController: ReadAloudController = new ReadAloudController();
