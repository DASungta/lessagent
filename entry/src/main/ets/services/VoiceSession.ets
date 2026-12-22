import {
  createIdleVoiceState,
  createInitialVoiceSessionSnapshot,
  createSilentWaveform,
  normalizeVoiceInputDecibels,
  parseVoiceOwnerKey,
  pushWaveformLevel,
  resolveTranscriptCommit,
  VOICE_METERING_INTERVAL_MS,
  VOICE_NOISE_FLOOR_DECIBELS,
  VOICE_RECORDING_MAX_SECONDS,
  VOICE_REMOTE_RECORDING_MAX_SECONDS,
  VoiceDraftCommitStatus,
  VoiceDraftSnapshot,
  VoiceEngineAdapter,
  VoiceInputErrorAction,
  VoiceInputErrorCode,
  VoiceInputState,
  VoiceSessionSnapshot,
  VoiceState,
  VoiceTextSelection,
  voiceInputBlocksSubmission
} from '../protocol/Voice';
import {
  CLOUD_SPEECH_LANGUAGES,
  CloudSpeechKeys,
  CloudSpeechProvider,
  defaultSpeechPostProcessingOptions,
  defaultSpeechTranscriptionOptions,
  defaultVoicePrefs,
  effectiveSpeechLanguage,
  EnvironmentHttpError,
  EnvironmentSpeechStatus,
  evaluateVoiceSendAuthorization,
  formatCloudSpeechReason,
  formatVoiceHttpError,
  isValidCloudSpeechModelId,
  sameVoiceDestination,
  shouldUseVoiceStreaming,
  SpeechPostProcessingOptions,
  SpeechStreamText,
  SpeechTranscriptionOptions,
  VOICE_MAX_S16_BYTES,
  VOICE_RETRY_BUFFER_TTL_MS,
  VoiceAbortController,
  VoiceAbortSignal,
  VoiceCancelledError,
  VoiceDestination,
  VoiceGrant,
  VoiceGrantProvider,
  VoiceHttpClient,
  VoicePostProcessDraftContext,
  VoicePrefs,
  VoiceSendBinding,
  VoiceSendCurrentState,
  VoiceSendEntrySnapshot
} from '../protocol/VoiceProtocol';
import { VoiceCapture, VoiceCaptureAdapter, VoiceCaptureCallbacks } from './VoiceCapture';
import { VoiceInput } from './VoiceInput';
import {
  EnvironmentStreamTranscriber,
  fetchCloudSpeechKeys,
  fetchVoiceStatus,
  postProcessVoiceTranscript,
  transcribeCloudBatch,
  transcribeHostBatch,
  VoiceStreamStartOptions
} from './VoiceTransporters';

const KEEP_AWAKE_TAG: string = 'voice-recording';
const NOTICE_AUTO_DISMISS_MS: number = 5000;

export interface VoiceDraftHost {
  readDraft: (ownerKey: string) => VoiceDraftSnapshot | null;
  commitDraft: (ownerKey: string, text: string, selection: VoiceTextSelection) => VoiceDraftCommitStatus;
  prepareStart?: (ownerKey: string) => Promise<void> | void;
  draftExists?: (ownerKey: string) => boolean;
}

export interface VoicePermissionResult {
  granted: boolean;
  canAskAgain: boolean;
}

export interface VoicePermissionRequester {
  requestMicrophone: () => Promise<VoicePermissionResult>;
  openMicrophoneSettings: () => Promise<boolean>;
}

export interface VoiceEnvironmentLookup {
  getEntry: (localId: string) => VoiceSendEntrySnapshot | undefined;
  getClient: (localId: string) => VoiceHttpClient | undefined;
}

export interface VoiceSessionTransports {
  fetchStatus?: (client: VoiceHttpClient, signal?: VoiceAbortSignal) => Promise<EnvironmentSpeechStatus>;
  fetchCloudKeys?: (client: VoiceHttpClient, signal?: VoiceAbortSignal) => Promise<CloudSpeechKeys>;
  transcribeHost?: (
    client: VoiceHttpClient,
    chunks: Uint8Array[],
    options: SpeechTranscriptionOptions,
    canSend: () => boolean,
    signal?: VoiceAbortSignal
  ) => Promise<string>;
  transcribeCloud?: (
    client: VoiceHttpClient,
    provider: CloudSpeechProvider,
    model: string | undefined,
    chunks: Uint8Array[],
    options: SpeechTranscriptionOptions,
    canSend: () => boolean,
    signal?: VoiceAbortSignal
  ) => Promise<string>;
  postProcess?: (
    client: VoiceHttpClient,
    transcript: string,
    draft: VoicePostProcessDraftContext,
    options: SpeechPostProcessingOptions,
    canSend: () => boolean,
    signal?: VoiceAbortSignal
  ) => Promise<string>;
  openStream?: (config: VoiceStreamStartOptions) => EnvironmentStreamTranscriber;
}

interface RetainedVoiceRetryBuffer {
  ownerKey: string;
  label: string;
  capturedDraft: VoiceDraftSnapshot;
  grantId: string;
  destination: VoiceDestination;
  options: SpeechTranscriptionOptions;
  locale: string;
  chunks: Uint8Array[];
  expiresAtMs: number;
}

interface PendingPostProcessState {
  generation: number;
  ownerKey: string;
  label: string;
  capturedDraft: VoiceDraftSnapshot;
  rawText: string;
  locale: string;
  autoStopped: boolean;
  engineMessage: string;
  wasBackgroundEnd: boolean;
  canSend: () => boolean;
}

function zeroAndClearChunks(chunks: Uint8Array[]): void {
  for (let i = 0; i < chunks.length; i++) {
    chunks[i].fill(0);
  }
  chunks.length = 0;
}

export class VoiceSession {
  private engine: VoiceEngineAdapter;
  private remoteCapture: VoiceCaptureAdapter;
  private transports: VoiceSessionTransports;
  private draftHost: VoiceDraftHost | undefined = undefined;
  private permissionRequester: VoicePermissionRequester | undefined = undefined;
  private environmentLookup: VoiceEnvironmentLookup | undefined = undefined;
  private grantProvider: VoiceGrantProvider | undefined = undefined;
  private onBeforeStartHook: (() => void) | undefined = undefined;
  private acquireKeepAwakeFn: (tag: string) => void = () => {};
  private releaseKeepAwakeFn: (tag: string) => void = () => {};
  private nowFn: () => number = (): number => Date.now();
  private snapshot: VoiceSessionSnapshot = createInitialVoiceSessionSnapshot();
  private waveformLevels: number[] = createSilentWaveform();
  private listeners: Set<(snapshot: VoiceSessionSnapshot) => void> = new Set();
  private waveformListeners: Set<(levels: number[]) => void> = new Set();
  private elapsedListeners: Set<(seconds: number) => void> = new Set();
  private transcribingElapsedListeners: Set<(seconds: number) => void> = new Set();
  private liveTranscriptListeners: Set<(text: string) => void> = new Set();
  private generation: number = 0;
  private foreground: boolean = true;
  private capturedDraft: VoiceDraftSnapshot | null = null;
  private keepAwakeHeld: boolean = false;
  private meteringTimer: number = -1;
  private transcribingTimer: number = -1;
  private noticeTimer: number = -1;
  private retryTtlTimer: number = -1;
  private pendingPeakDecibels: number = VOICE_NOISE_FLOOR_DECIBELS;
  private hasPendingAudioLevel: boolean = false;
  private backgroundEndingGeneration: number = 0;

  private activeMode: 'none' | 'local' | 'host-batch' | 'host-stream' | 'cloud-batch' = 'none';
  private activeLocale: string = 'zh-CN';
  private activeMaxSeconds: number = VOICE_RECORDING_MAX_SECONDS;
  private activeBinding: VoiceSendBinding | undefined = undefined;
  private activeClient: VoiceHttpClient | undefined = undefined;
  private activeOptions: SpeechTranscriptionOptions | undefined = undefined;
  private remoteAbort: VoiceAbortController | undefined = undefined;
  private activeCaptureToken: number | undefined = undefined;
  private activeStream: EnvironmentStreamTranscriber | undefined = undefined;
  private streamFallbackToBatch: boolean = false;
  private liveS16Chunks: Uint8Array[] = [];
  private liveS16Bytes: number = 0;
  private retainedRetry: RetainedVoiceRetryBuffer | undefined = undefined;
  private postProcessAbort: VoiceAbortController | undefined = undefined;
  private pendingPostProcess: PendingPostProcessState | undefined = undefined;

  constructor(
    engine?: VoiceEngineAdapter,
    remoteCapture?: VoiceCaptureAdapter,
    transports?: VoiceSessionTransports
  ) {
    this.engine = engine || new VoiceInput();
    this.remoteCapture = remoteCapture || new VoiceCapture();
    this.transports = transports || {};
  }

  setDraftHost(host: VoiceDraftHost | undefined): void {
    this.draftHost = host;
  }

  setPermissionRequester(requester: VoicePermissionRequester | undefined): void {
    this.permissionRequester = requester;
  }

  setEnvironmentLookup(lookup: VoiceEnvironmentLookup | undefined): void {
    this.environmentLookup = lookup;
  }

  setGrantProvider(provider: VoiceGrantProvider | undefined): void {
    this.grantProvider = provider;
  }

  setOnBeforeStartHook(hook: (() => void) | undefined): void {
    this.onBeforeStartHook = hook;
  }

  setKeepAwakeHandlers(acquire: (tag: string) => void, release: (tag: string) => void): void {
    this.acquireKeepAwakeFn = acquire;
    this.releaseKeepAwakeFn = release;
  }

  setClock(nowFn: () => number): void {
    this.nowFn = nowFn;
  }

  getSnapshot(): VoiceSessionSnapshot {
    return this.snapshot;
  }

  getWaveformLevels(): number[] {
    return this.waveformLevels;
  }

  getLiveTranscript(): string {
    return this.snapshot.liveTranscript;
  }

  hasPreservedTranscript(): boolean {
    return this.snapshot.state.phase === 'error' &&
      !!this.snapshot.state.preservedTranscript &&
      this.snapshot.state.preservedTranscript.length > 0;
  }

  hasRetainedRetryBuffer(): boolean {
    if (!this.retainedRetry) return false;
    if (this.nowFn() >= this.retainedRetry.expiresAtMs) {
      this.clearRetainedRetryBuffer();
      return false;
    }
    return this.retainedRetry.chunks.length > 0;
  }

  subscribe(listener: (snapshot: VoiceSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  subscribeWaveform(listener: (levels: number[]) => void): () => void {
    this.waveformListeners.add(listener);
    return (): void => {
      this.waveformListeners.delete(listener);
    };
  }

  subscribeElapsed(listener: (seconds: number) => void): () => void {
    this.elapsedListeners.add(listener);
    return (): void => {
      this.elapsedListeners.delete(listener);
    };
  }

  subscribeTranscribingElapsed(listener: (seconds: number) => void): () => void {
    this.transcribingElapsedListeners.add(listener);
    return (): void => {
      this.transcribingElapsedListeners.delete(listener);
    };
  }

  subscribeLiveTranscript(listener: (text: string) => void): () => void {
    this.liveTranscriptListeners.add(listener);
    return (): void => {
      this.liveTranscriptListeners.delete(listener);
    };
  }

  setFocusedOwner(ownerKey: string | null): void {
    const normalized = ownerKey && ownerKey.length > 0 ? ownerKey : null;
    if (this.snapshot.focusedOwnerKey === normalized) return;
    this.publish({
      state: this.snapshot.state,
      ownerKey: this.snapshot.ownerKey,
      label: this.snapshot.label,
      elapsedSeconds: this.snapshot.elapsedSeconds,
      recordingStartedAtMs: this.snapshot.recordingStartedAtMs,
      liveTranscript: this.snapshot.liveTranscript,
      notice: this.snapshot.notice,
      focusedOwnerKey: normalized,
      autoStopped: this.snapshot.autoStopped,
      hasRetryBuffer: this.snapshot.hasRetryBuffer,
      transcribingElapsedSeconds: this.snapshot.transcribingElapsedSeconds,
      maxRecordingSeconds: this.snapshot.maxRecordingSeconds
    });
  }

  blocksSubmission(ownerKey: string): boolean {
    if (!ownerKey) return false;
    return this.snapshot.ownerKey === ownerKey && voiceInputBlocksSubmission(this.snapshot.state);
  }

  isActive(): boolean {
    return voiceInputBlocksSubmission(this.snapshot.state);
  }

  isActiveForOwner(ownerKey: string): boolean {
    return !!ownerKey && this.snapshot.ownerKey === ownerKey && voiceInputBlocksSubmission(this.snapshot.state);
  }

  private currentAudioGrant(): VoiceGrant | null {
    return this.grantProvider ? this.grantProvider.getAudioGrant() : null;
  }

  private currentCleanupGrant(): string | null {
    return this.grantProvider ? this.grantProvider.getCleanupGrant() : null;
  }

  private currentPrefs(): VoicePrefs {
    return this.grantProvider ? this.grantProvider.getPrefs() : defaultVoicePrefs();
  }

  private canSendFor(binding: VoiceSendBinding | undefined): boolean {
    if (!binding || !this.environmentLookup) return false;
    const localId = binding.destination.localId;
    const entry = this.environmentLookup.getEntry(localId);
    const client = this.environmentLookup.getClient(localId);
    const current: VoiceSendCurrentState = {
      grant: this.currentAudioGrant(),
      entry,
      clientRef: client as Object | undefined,
      clientGeneration: client ? client.generationValue() : -1,
      clientReady: client ? client.ready : false,
      activeEnvironmentId: client ? client.activeEnvironmentId() : ''
    };
    return evaluateVoiceSendAuthorization(binding, current);
  }

  private isGrantAndEntryAuthorized(grantId: string, destination: VoiceDestination): boolean {
    const grant = this.currentAudioGrant();
    if (!grant || grant.id !== grantId) return false;
    if (!sameVoiceDestination(grant.destination, destination)) return false;
    if (!this.environmentLookup) return false;
    const entry = this.environmentLookup.getEntry(destination.localId);
    if (!entry || entry.localId !== destination.localId) return false;
    if (!entry.enabled || entry.deleting === true || !!entry.pendingBase) return false;
    if (entry.environmentId !== destination.environmentId) return false;
    return true;
  }

  async start(ownerKey: string, label: string = ''): Promise<void> {
    if (voiceInputBlocksSubmission(this.snapshot.state)) return;
    if (this.hasPreservedTranscript()) return;
    if (this.hasRetainedRetryBuffer()) return;
    if (!this.foreground) return;
    if (!ownerKey || !this.draftHost) {
      this.publishError(ownerKey || null, label || null, '当前草稿不可用，请重试', null, 'draft-unavailable');
      return;
    }

    // Clear any expired retry buffer before fresh recording.
    this.clearRetainedRetryBuffer();

    // Yield / stop competing playback (e.g., Read Aloud) before claiming microphone audio focus.
    if (this.onBeforeStartHook) {
      try { this.onBeforeStartHook(); } catch (_) {}
    }

    const audioGrant = this.currentAudioGrant();
    if (audioGrant !== null) {
      await this.startRemote(ownerKey, label, audioGrant);
      return;
    }

    const generation = ++this.generation;
    this.activeMode = 'local';
    this.activeLocale = 'zh-CN';
    this.activeMaxSeconds = VOICE_RECORDING_MAX_SECONDS;
    this.activeBinding = undefined;
    this.activeClient = undefined;
    this.activeOptions = undefined;
    this.clearNoticeTimer();
    this.stopTranscribingTimer();
    this.backgroundEndingGeneration = 0;
    this.capturedDraft = null;
    this.resetWaveform();
    const displayLabel = label.trim() || '草稿';
    this.publish({
      state: { phase: 'preparing', error: null, errorAction: null },
      ownerKey,
      label: displayLabel,
      elapsedSeconds: 0,
      recordingStartedAtMs: 0,
      liveTranscript: '',
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer: false,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: VOICE_RECORDING_MAX_SECONDS
    });
    try {
      if (this.draftHost.prepareStart) {
        await this.draftHost.prepareStart(ownerKey);
      }
      if (generation !== this.generation || !this.foreground) return;
      const captured = this.draftHost ? this.draftHost.readDraft(ownerKey) : null;
      if (generation !== this.generation || !this.foreground) return;
      if (!captured) {
        this.publishError(ownerKey, displayLabel, '当前草稿不可用，请重新打开后再试', null, 'draft-unavailable');
        return;
      }
      this.capturedDraft = captured;
      if (this.permissionRequester) {
        const permission = await this.permissionRequester.requestMicrophone();
        if (generation !== this.generation || !this.foreground) return;
        if (!permission.granted) {
          const action: VoiceInputErrorAction = permission.canAskAgain ? 'retry' : 'settings';
          const message = permission.canAskAgain
            ? '未获得麦克风权限。可以继续键盘输入，或重新点击允许麦克风权限。'
            : '麦克风权限已被拒绝。可继续键盘输入，或点击「打开权限设置」开启麦克风权限。';
          this.publishError(ownerKey, displayLabel, message, action, 'microphone-blocked');
          return;
        }
      }
      await this.engine.start(
        (engineState: VoiceState): void => {
          this.handleEngineState(generation, engineState);
        },
        (decibels: number): void => {
          this.handleAudioLevel(generation, decibels);
        }
      );
    } catch (_) {
      if (generation === this.generation && this.foreground) {
        this.stopRecordingSideEffects();
        this.publishError(ownerKey, displayLabel, '无法启动语音输入，请使用键盘或重试', 'retry', 'start-failed');
      }
    }
  }

  private async startRemote(ownerKey: string, label: string, grant: VoiceGrant): Promise<void> {
    const displayLabel = label.trim() || '草稿';
    const destination = grant.destination;
    const entry = this.environmentLookup ? this.environmentLookup.getEntry(destination.localId) : undefined;
    const client = this.environmentLookup ? this.environmentLookup.getClient(destination.localId) : undefined;

    // Never silently fall back to on-device when host/cloud destination is offline or unauthorized.
    if (!entry || !entry.enabled || entry.deleting === true || !!entry.pendingBase ||
      !client || !client.ready || client.activeEnvironmentId() !== destination.environmentId) {
      this.publishError(
        ownerKey,
        displayLabel,
        '所选转写环境当前未连接或不可用，请在「设置 → 语音」检查连接或切回本机',
        'voice-settings',
        'host-offline'
      );
      return;
    }

    const requiredCap = destination.kind === 'cloud' ? 'cloudVoiceTranscription' : 'voiceTranscription';
    if (!client.supports(requiredCap)) {
      this.publishError(
        ownerKey,
        displayLabel,
        '所选环境暂不支持此语音转写方式，请在「设置 → 语音」调整',
        'voice-settings',
        'unavailable'
      );
      return;
    }
    if (client.canScope('orchestration:operate') === false) {
      this.publishError(
        ownerKey,
        displayLabel,
        '此连接缺少语音转写所需的操作权限（orchestration:operate）',
        'voice-settings',
        'scope-missing'
      );
      return;
    }
    if (destination.kind === 'cloud' && destination.provider === 'openrouter' &&
      (!destination.model || !isValidCloudSpeechModelId(destination.model))) {
      this.publishError(
        ownerKey,
        displayLabel,
        '请先在「设置 → 语音」选择 OpenRouter 转写模型',
        'voice-settings',
        'model-missing'
      );
      return;
    }

    const binding: VoiceSendBinding = {
      grantId: grant.id,
      destination,
      clientRef: client as Object,
      clientGeneration: client.generationValue()
    };
    if (!this.canSendFor(binding)) {
      this.publishError(
        ownerKey,
        displayLabel,
        '语音授权校验未通过，请在「设置 → 语音」重新确认目标环境',
        'voice-settings',
        'consent-revoked'
      );
      return;
    }

    const generation = ++this.generation;
    this.clearNoticeTimer();
    this.stopTranscribingTimer();
    this.resetRemoteRuntime();
    this.backgroundEndingGeneration = 0;
    this.capturedDraft = null;
    this.activeMode = destination.kind === 'cloud' ? 'cloud-batch' : 'host-batch';
    this.activeBinding = binding;
    this.activeClient = client;
    this.activeMaxSeconds = VOICE_REMOTE_RECORDING_MAX_SECONDS;
    this.resetWaveform();
    this.publish({
      state: { phase: 'preparing', error: null, errorAction: null },
      ownerKey,
      label: displayLabel,
      elapsedSeconds: 0,
      recordingStartedAtMs: 0,
      liveTranscript: '',
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer: false,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: VOICE_REMOTE_RECORDING_MAX_SECONDS
    });

    const abortController = new VoiceAbortController();
    this.remoteAbort = abortController;
    const signal = abortController.signal;
    let localStream: EnvironmentStreamTranscriber | undefined = undefined;
    let captureToken: number | undefined = undefined;

    const cleanupLocalStale = async (): Promise<void> => {
      abortController.abort();
      if (localStream) {
        try { localStream.cancel(); } catch (_) {}
      }
      if (captureToken !== undefined) {
        await this.remoteCapture.release(captureToken).catch(() => {});
      }
    };

    try {
      if (this.draftHost && this.draftHost.prepareStart) {
        await this.draftHost.prepareStart(ownerKey);
      }
      if (generation !== this.generation) {
        await cleanupLocalStale();
        return;
      }
      if (!this.foreground) {
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
      const captured = this.draftHost ? this.draftHost.readDraft(ownerKey) : null;
      if (generation !== this.generation) {
        await cleanupLocalStale();
        return;
      }
      if (!this.foreground) {
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
      if (!captured) {
        this.abortRemoteRuntime();
        this.publishError(ownerKey, displayLabel, '当前草稿不可用，请重新打开后再试', null, 'draft-unavailable');
        return;
      }
      this.capturedDraft = captured;

      if (this.permissionRequester) {
        const permission = await this.permissionRequester.requestMicrophone();
        if (generation !== this.generation) {
          await cleanupLocalStale();
          return;
        }
        if (!this.foreground) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishIdle(null, null);
          return;
        }
        if (!permission.granted) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          const action: VoiceInputErrorAction = permission.canAskAgain ? 'retry' : 'settings';
          const message = permission.canAskAgain
            ? '未获得麦克风权限。可以继续键盘输入，或重新点击允许麦克风权限。'
            : '麦克风权限已被拒绝。可继续键盘输入，或点击「打开权限设置」开启麦克风权限。';
          this.publishError(ownerKey, displayLabel, message, action, 'microphone-blocked');
          return;
        }
      }

      if (!this.canSendFor(binding)) {
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
        return;
      }

      const prefs = this.currentPrefs();
      const options: SpeechTranscriptionOptions = defaultSpeechTranscriptionOptions();
      options.speechLanguage = prefs.speechLanguage;
      options.speechRemoveFillerWords = prefs.speechRemoveFillerWords;
      options.speechSilenceFiltering = prefs.speechSilenceFiltering;
      this.activeOptions = options;

      if (destination.kind === 'cloud') {
        const fetchKeys = this.transports.fetchCloudKeys || fetchCloudSpeechKeys;
        const keys = await fetchKeys(client, signal);
        if (generation !== this.generation) {
          await cleanupLocalStale();
          return;
        }
        if (!this.foreground) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishIdle(null, null);
          return;
        }
        if (!this.canSendFor(binding)) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
          return;
        }
        const keyPresent = destination.provider === 'openai'
          ? keys.openai
          : destination.provider === 'xai'
            ? keys.xai
            : keys.openrouter === true;
        if (!keyPresent) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishError(
            ownerKey,
            displayLabel,
            formatCloudSpeechReason(destination.provider, 'missing-key'),
            'voice-settings',
            'cloud-error'
          );
          return;
        }
        this.activeMode = 'cloud-batch';
        this.activeLocale = effectiveSpeechLanguage(CLOUD_SPEECH_LANGUAGES, true, options.speechLanguage);
      } else {
        const getStatus = this.transports.fetchStatus || fetchVoiceStatus;
        const status = await getStatus(client, signal);
        if (generation !== this.generation) {
          await cleanupLocalStale();
          return;
        }
        if (!this.foreground) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishIdle(null, null);
          return;
        }
        if (!this.canSendFor(binding)) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
          return;
        }
        if (!status.supported) {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishError(ownerKey, displayLabel, status.reason, 'voice-settings', 'unavailable');
          return;
        }
        if (status.state === 'missing-model') {
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          this.publishError(
            ownerKey,
            displayLabel,
            '宿主机尚未安装语音模型，请前往「设置 → 语音」下载模型后再试',
            'voice-settings',
            'model-missing'
          );
          return;
        }
        const decision = shouldUseVoiceStreaming(status, prefs.streamingEnabled, options.speechLanguage, false);
        this.activeLocale = decision.locale;
        if (decision.useStream) {
          try {
            const wsUrl = await client.voiceStreamUrl(signal);
            if (generation !== this.generation) {
              await cleanupLocalStale();
              return;
            }
            if (!this.foreground) {
              this.abortRemoteRuntime();
              this.capturedDraft = null;
              this.publishIdle(null, null);
              return;
            }
            if (!this.canSendFor(binding)) {
              this.abortRemoteRuntime();
              this.capturedDraft = null;
              this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
              return;
            }
            const openStream = this.transports.openStream ||
              ((cfg: VoiceStreamStartOptions): EnvironmentStreamTranscriber => new EnvironmentStreamTranscriber(cfg));
            this.activeMode = 'host-stream';
            this.streamFallbackToBatch = false;
            localStream = openStream({
              url: wsUrl,
              options,
              audioEncoding: status.supportsStreamPcm16 ? 'pcm16' : 'float32',
              signal,
              canSend: (): boolean => generation === this.generation && this.canSendFor(binding),
              onText: (streamText: SpeechStreamText): void => {
                if (generation !== this.generation) return;
                const combined = (streamText.committed || '') + (streamText.tentative || '');
                this.updateLiveTranscriptOnly(combined);
              },
              onError: (_streamErr: Error): void => {
                this.handleLiveStreamDrop(generation, binding);
              }
            });
            this.activeStream = localStream;
          } catch (streamInitErr) {
            if (generation !== this.generation) {
              await cleanupLocalStale();
              return;
            }
            if (streamInitErr instanceof VoiceCancelledError) return;
            if (!this.foreground) {
              this.abortRemoteRuntime();
              this.capturedDraft = null;
              this.publishIdle(null, null);
              return;
            }
            if (!this.canSendFor(binding)) {
              this.abortRemoteRuntime();
              this.capturedDraft = null;
              this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
              return;
            }
            // Fall back to host batch cleanly (never on-device).
            this.activeMode = 'host-batch';
            this.activeStream = undefined;
            localStream = undefined;
          }
        } else {
          this.activeMode = 'host-batch';
        }
      }

      if (generation !== this.generation) {
        await cleanupLocalStale();
        return;
      }
      if (!this.foreground) {
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
      if (!this.canSendFor(binding)) {
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
        return;
      }

      const preparedToken = await this.remoteCapture.prepare({
        onData: (chunk: Uint8Array, decibels: number): void => {
          if (generation !== this.generation || this.snapshot.state.phase !== 'recording') return;
          this.handleAudioLevel(generation, decibels);
          if (!this.canSendFor(binding)) {
            void this.handleRemoteAuthLostMidRecording(generation, binding);
            return;
          }
          const remaining = VOICE_MAX_S16_BYTES - this.liveS16Bytes;
          if (remaining <= 0) return;
          const acceptedLen = Math.min(remaining, chunk.byteLength);
          // Copy out of AudioCapturer's buffer so retained S16 chunks are immutable.
          const copied = chunk.slice(0, acceptedLen);
          this.liveS16Chunks.push(copied);
          this.liveS16Bytes += copied.byteLength;
          let streamWithinCap = true;
          if (this.activeStream && this.activeStream.isAlive() && !this.streamFallbackToBatch) {
            streamWithinCap = this.activeStream.feedS16(copied);
          }
          if (this.liveS16Bytes >= VOICE_MAX_S16_BYTES || !streamWithinCap) {
            void this.finishRemoteRecording(generation, true, '已达到 5 分钟录音上限，已自动结束');
          }
        },
        onInterrupt: (): void => {
          if (generation !== this.generation || this.snapshot.state.phase !== 'recording') return;
          void this.handleRemoteInterrupt(generation, binding);
        }
      });
      if (typeof preparedToken === 'number') {
        captureToken = preparedToken;
      }

      if (generation !== this.generation) {
        await cleanupLocalStale();
        return;
      }
      if (!this.foreground) {
        await cleanupLocalStale();
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
      if (!this.canSendFor(binding)) {
        await cleanupLocalStale();
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishError(ownerKey, displayLabel, '语音授权或环境已变化，请重新开始', 'voice-settings', 'consent-revoked');
        return;
      }

      this.activeCaptureToken = captureToken;
      const startedAt = this.nowFn();
      this.publish({
        state: { phase: 'recording', error: null, errorAction: null },
        ownerKey,
        label: displayLabel,
        elapsedSeconds: 0,
        recordingStartedAtMs: startedAt,
        liveTranscript: '',
        notice: null,
        focusedOwnerKey: this.snapshot.focusedOwnerKey,
        autoStopped: false,
        hasRetryBuffer: false,
        transcribingElapsedSeconds: 0,
        maxRecordingSeconds: VOICE_REMOTE_RECORDING_MAX_SECONDS
      });
      this.startRecordingSideEffects(generation, startedAt);
      await this.remoteCapture.start(captureToken);
      if (generation !== this.generation) {
        await cleanupLocalStale();
        return;
      }
      if (!this.foreground) {
        await cleanupLocalStale();
        this.stopRecordingSideEffects();
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
    } catch (error) {
      if (generation !== this.generation) {
        await cleanupLocalStale();
        return;
      }
      if (error instanceof VoiceCancelledError) return;
      if (!this.foreground) {
        await cleanupLocalStale();
        this.stopRecordingSideEffects();
        this.abortRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
      if (captureToken !== undefined) {
        await this.remoteCapture.release(captureToken).catch(() => {});
      } else {
        await this.remoteCapture.release().catch(() => {});
      }
      if (generation !== this.generation) return;
      this.stopRecordingSideEffects();
      this.abortRemoteRuntime();
      this.capturedDraft = null;
      if (error instanceof EnvironmentHttpError) {
        const mapped = formatVoiceHttpError(error);
        this.publishError(ownerKey, displayLabel, mapped.message, mapped.action, mapped.code);
        return;
      }
      const message = error instanceof Error && error.message ? error.message : '无法启动语音输入，请重试';
      this.publishError(ownerKey, displayLabel, message, 'retry', 'start-failed');
    }
  }

  private handleLiveStreamDrop(generation: number, binding: VoiceSendBinding): void {
    if (generation !== this.generation) return;
    if (this.snapshot.state.phase !== 'recording') return;
    this.activeStream = undefined;
    if (this.canSendFor(binding)) {
      // Keep recording smoothly into S16 shadow buffer; finish will automatically upload via host batch.
      this.streamFallbackToBatch = true;
      this.updateLiveTranscriptOnly('实时连接已中断，结束录音后将自动改用整段转写…');
      return;
    }
    void this.handleRemoteAuthLostMidRecording(generation, binding);
  }

  private async handleRemoteAuthLostMidRecording(generation: number, binding: VoiceSendBinding): Promise<void> {
    if (generation !== this.generation || this.snapshot.state.phase !== 'recording') return;
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label || '草稿';
    const captured = this.capturedDraft;
    const options = this.activeOptions || defaultSpeechTranscriptionOptions();
    const locale = this.activeLocale;
    const captureToken = this.activeCaptureToken;
    const closingGeneration = ++this.generation;
    this.stopRecordingSideEffects();
    this.abortStreamOnly();
    await this.remoteCapture.release(captureToken).catch(() => {});
    if (closingGeneration !== this.generation) return;

    if (ownerKey && captured && this.liveS16Chunks.length > 0 &&
      this.isGrantAndEntryAuthorized(binding.grantId, binding.destination)) {
      this.retainLiveChunksForRetry(ownerKey, label, captured, binding.grantId, binding.destination, options, locale);
      this.resetRemoteRuntimeKeepNothing();
      this.publishError(
        ownerKey,
        label,
        '目标环境连接已断开，录音已暂存；环境重连后可点击「重试转写」',
        'retry',
        'host-offline',
        undefined,
        true
      );
      return;
    }

    this.resetRemoteRuntime();
    this.capturedDraft = null;
    this.publishError(
      ownerKey,
      label,
      '语音授权或目标环境已变化，录音已中止',
      'voice-settings',
      'consent-revoked'
    );
  }

  private async handleRemoteInterrupt(generation: number, binding: VoiceSendBinding): Promise<void> {
    if (generation !== this.generation || this.snapshot.state.phase !== 'recording') return;
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label || '草稿';
    const captured = this.capturedDraft;
    const options = this.activeOptions || defaultSpeechTranscriptionOptions();
    const locale = this.activeLocale;
    const captureToken = this.activeCaptureToken;
    const closingGeneration = ++this.generation;
    this.stopRecordingSideEffects();
    this.abortStreamOnly();
    await this.remoteCapture.release(captureToken).catch(() => {});
    if (closingGeneration !== this.generation) return;

    if (ownerKey && captured && this.liveS16Chunks.length > 0 &&
      this.isGrantAndEntryAuthorized(binding.grantId, binding.destination)) {
      this.retainLiveChunksForRetry(ownerKey, label, captured, binding.grantId, binding.destination, options, locale);
      this.resetRemoteRuntimeKeepNothing();
      this.publishError(
        ownerKey,
        label,
        '麦克风被其他应用中断，已暂存已录音频；可点击「重试转写」或取消',
        'retry',
        'interrupted',
        undefined,
        true
      );
      return;
    }

    this.resetRemoteRuntime();
    this.capturedDraft = null;
    this.publishError(ownerKey, label, '麦克风被其他应用中断，请重新录入', 'retry', 'interrupted');
  }

  private async finishRemoteRecording(
    generation: number,
    autoStopped: boolean,
    autoStopMessage: string
  ): Promise<void> {
    if (generation !== this.generation || this.snapshot.state.phase !== 'recording') return;
    const binding = this.activeBinding;
    const client = this.activeClient;
    const options = this.activeOptions || defaultSpeechTranscriptionOptions();
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label || '草稿';
    const captured = this.capturedDraft;
    const locale = this.activeLocale;
    const captureToken = this.activeCaptureToken;
    const signal = this.remoteAbort ? this.remoteAbort.signal : undefined;

    // Keep screen awake across remote transcribing & post-processing so long CPU inference won't trigger backgrounding.
    this.stopRecordingSideEffects(true);
    this.ensureKeepAwake();
    this.publish({
      state: { phase: 'transcribing', error: null, errorAction: null },
      ownerKey,
      label,
      elapsedSeconds: this.snapshot.elapsedSeconds,
      recordingStartedAtMs: 0,
      liveTranscript: this.snapshot.liveTranscript,
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer: false,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: this.activeMaxSeconds
    });
    this.startTranscribingTimer(generation);

    await this.remoteCapture.release(captureToken).catch(() => {});
    if (generation !== this.generation) return;

    if (!binding || !client || this.liveS16Chunks.length === 0) {
      this.stopTranscribingTimer();
      this.resetRemoteRuntime();
      this.capturedDraft = null;
      this.publishError(ownerKey, label, '没有录到有效语音，请重试', 'retry', 'no-speech');
      return;
    }

    const canSend = (): boolean => generation === this.generation && this.canSendFor(binding);
    let transcript = '';

    try {
      const stream = this.activeStream;
      if (this.activeMode === 'host-stream' && stream && stream.isAlive() && !this.streamFallbackToBatch) {
        try {
          transcript = await stream.finish();
        } catch (streamErr) {
          if (streamErr instanceof VoiceCancelledError) return;
          if (generation !== this.generation) return;
          if (canSend() && this.liveS16Chunks.length > 0) {
            // Automatic fallback to host batch using the complete S16LE shadow buffer.
            this.activeStream = undefined;
            this.streamFallbackToBatch = true;
            this.updateLiveTranscriptOnly('实时通道中断，正在自动切换整段转写…');
            const hostBatch = this.transports.transcribeHost || transcribeHostBatch;
            transcript = await hostBatch(client, this.liveS16Chunks, options, canSend, signal);
          } else {
            throw (streamErr instanceof Error ? streamErr : new Error('实时语音转写失败'));
          }
        }
      } else if (binding.destination.kind === 'cloud') {
        const cloudBatch = this.transports.transcribeCloud || transcribeCloudBatch;
        transcript = await cloudBatch(
          client,
          binding.destination.provider,
          binding.destination.model,
          this.liveS16Chunks,
          options,
          canSend,
          signal
        );
      } else {
        const hostBatch = this.transports.transcribeHost || transcribeHostBatch;
        transcript = await hostBatch(client, this.liveS16Chunks, options, canSend, signal);
      }

      if (generation !== this.generation) return;
      this.stopTranscribingTimer();
      this.resetRemoteRuntime();
      await this.handleTranscribedText(generation, transcript, autoStopped, autoStopMessage, locale, false);
    } catch (error) {
      if (error instanceof VoiceCancelledError) return;
      if (generation !== this.generation) return;
      this.stopTranscribingTimer();
      this.abortStreamOnly();
      const canRetain = !!ownerKey && !!captured && this.liveS16Chunks.length > 0 &&
        this.isGrantAndEntryAuthorized(binding.grantId, binding.destination);
      if (canRetain && ownerKey && captured) {
        this.retainLiveChunksForRetry(ownerKey, label, captured, binding.grantId, binding.destination, options, locale);
        this.resetRemoteRuntimeKeepNothing();
      } else {
        this.resetRemoteRuntime();
        this.capturedDraft = null;
      }
      ++this.generation;
      if (error instanceof EnvironmentHttpError) {
        const mapped = formatVoiceHttpError(error);
        const action: VoiceInputErrorAction = canRetain && mapped.action === 'retry' ? 'retry' : mapped.action;
        this.publishError(ownerKey, label, mapped.message, action, mapped.code, undefined, canRetain);
        return;
      }
      const message = error instanceof Error && error.message
        ? error.message
        : '语音转写失败，可点击重试';
      this.publishError(
        ownerKey,
        label,
        message,
        canRetain ? 'retry' : 'voice-settings',
        canRetain ? 'transcription-failed' : 'consent-revoked',
        undefined,
        canRetain
      );
    }
  }

  async retry(): Promise<void> {
    if (voiceInputBlocksSubmission(this.snapshot.state)) return;
    if (this.retainedRetry) {
      if (this.nowFn() >= this.retainedRetry.expiresAtMs) {
        this.clearRetainedRetryBuffer();
      } else {
        await this.retryRetainedUpload();
        return;
      }
    }
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label || '';
    if (!ownerKey) return;
    await this.start(ownerKey, label);
  }

  private async retryRetainedUpload(): Promise<void> {
    const retained = this.retainedRetry;
    if (!retained || !this.foreground) return;
    if (this.nowFn() >= retained.expiresAtMs) {
      this.clearRetainedRetryBuffer();
      this.publishError(retained.ownerKey, retained.label, '暂存录音已超过 10 分钟并已清理，请重新录音', 'retry', 'transcription-failed');
      return;
    }
    if (!this.draftHost || this.draftHost.readDraft(retained.ownerKey) === null) {
      this.clearRetainedRetryBuffer();
      this.publishError(retained.ownerKey, retained.label, '目标草稿已不存在，已清理暂存录音', null, 'draft-unavailable');
      return;
    }
    if (!this.isGrantAndEntryAuthorized(retained.grantId, retained.destination)) {
      this.clearRetainedRetryBuffer();
      this.publishError(retained.ownerKey, retained.label, '语音授权或环境设置已变更，已清理暂存录音', 'voice-settings', 'consent-revoked');
      return;
    }

    const client = this.environmentLookup ? this.environmentLookup.getClient(retained.destination.localId) : undefined;
    if (!client || !client.ready || client.activeEnvironmentId() !== retained.destination.environmentId) {
      // Keep retained retry buffer (within TTL) so user can retry once host reconnects; never fall back on-device.
      this.publishError(
        retained.ownerKey,
        retained.label,
        '所选转写环境尚未重连，请稍候重连后再点击「重试转写」',
        'retry',
        'host-offline',
        undefined,
        true
      );
      return;
    }

    const binding: VoiceSendBinding = {
      grantId: retained.grantId,
      destination: retained.destination,
      clientRef: client as Object,
      clientGeneration: client.generationValue()
    };
    if (!this.canSendFor(binding)) {
      this.clearRetainedRetryBuffer();
      this.publishError(retained.ownerKey, retained.label, '语音授权校验未通过，已清理暂存录音', 'voice-settings', 'consent-revoked');
      return;
    }

    const generation = ++this.generation;
    this.clearNoticeTimer();
    this.stopTranscribingTimer();
    this.capturedDraft = retained.capturedDraft;
    this.activeMode = retained.destination.kind === 'cloud' ? 'cloud-batch' : 'host-batch';
    this.activeLocale = retained.locale;
    this.activeMaxSeconds = VOICE_REMOTE_RECORDING_MAX_SECONDS;
    this.activeBinding = binding;
    this.activeClient = client;
    this.activeOptions = retained.options;
    const abortController = new VoiceAbortController();
    this.remoteAbort = abortController;
    const signal = abortController.signal;

    // Skip microphone: transition directly to transcribing with retained S16 buffer.
    this.ensureKeepAwake();
    this.publish({
      state: { phase: 'transcribing', error: null, errorAction: null },
      ownerKey: retained.ownerKey,
      label: retained.label,
      elapsedSeconds: 0,
      recordingStartedAtMs: 0,
      liveTranscript: '',
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer: true,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: VOICE_REMOTE_RECORDING_MAX_SECONDS
    });
    this.startTranscribingTimer(generation);

    const canSend = (): boolean => generation === this.generation && this.canSendFor(binding);
    try {
      let transcript = '';
      if (retained.destination.kind === 'cloud') {
        const cloudBatch = this.transports.transcribeCloud || transcribeCloudBatch;
        transcript = await cloudBatch(
          client,
          retained.destination.provider,
          retained.destination.model,
          retained.chunks,
          retained.options,
          canSend,
          signal
        );
      } else {
        const hostBatch = this.transports.transcribeHost || transcribeHostBatch;
        transcript = await hostBatch(client, retained.chunks, retained.options, canSend, signal);
      }
      if (generation !== this.generation) return;
      this.stopTranscribingTimer();
      this.clearRetainedRetryBuffer();
      this.remoteAbort = undefined;
      this.activeBinding = undefined;
      this.activeClient = undefined;
      await this.handleTranscribedText(generation, transcript, false, '', retained.locale, false);
    } catch (error) {
      if (error instanceof VoiceCancelledError) return;
      if (generation !== this.generation) return;
      this.stopTranscribingTimer();
      this.remoteAbort = undefined;
      this.activeBinding = undefined;
      this.activeClient = undefined;
      ++this.generation;

      const stillRetained = this.hasRetainedRetryBuffer() &&
        this.isGrantAndEntryAuthorized(retained.grantId, retained.destination);
      if (!stillRetained) {
        this.clearRetainedRetryBuffer();
        this.capturedDraft = null;
      }
      if (error instanceof EnvironmentHttpError) {
        const mapped = formatVoiceHttpError(error);
        this.publishError(retained.ownerKey, retained.label, mapped.message, mapped.action, mapped.code, undefined, stillRetained);
        return;
      }
      const message = error instanceof Error && error.message ? error.message : '语音转写失败，请重试';
      this.publishError(
        retained.ownerKey,
        retained.label,
        message,
        stillRetained ? 'retry' : 'voice-settings',
        stillRetained ? 'transcription-failed' : 'consent-revoked',
        undefined,
        stillRetained
      );
    }
  }

  async openPermissionSettingsAndRetry(): Promise<void> {
    if (!this.permissionRequester) return;
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label || '';
    const generation = this.generation;
    try {
      const granted = await this.permissionRequester.openMicrophoneSettings();
      if (generation !== this.generation || !this.foreground) return;
      if (granted && ownerKey) {
        await this.start(ownerKey, label);
      } else if (!granted && ownerKey) {
        this.publishError(
          ownerKey,
          label || '草稿',
          '仍未获得麦克风权限，请在系统设置中开启后重试。',
          'settings',
          'microphone-blocked'
        );
      }
    } catch (_) {
      if (generation === this.generation && ownerKey) {
        this.publishError(
          ownerKey,
          label || '草稿',
          '无法打开权限设置，请前往系统设置检查麦克风权限。',
          'settings',
          'microphone-blocked'
        );
      }
    }
  }

  async confirm(): Promise<void> {
    if (this.snapshot.state.phase !== 'recording') return;
    const generation = this.generation;
    if (this.activeMode !== 'local') {
      await this.finishRemoteRecording(generation, false, '');
      return;
    }
    this.stopRecordingSideEffects();
    this.publish({
      state: { phase: 'transcribing', error: null, errorAction: null },
      ownerKey: this.snapshot.ownerKey,
      label: this.snapshot.label,
      elapsedSeconds: this.snapshot.elapsedSeconds,
      recordingStartedAtMs: 0,
      liveTranscript: this.snapshot.liveTranscript,
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer: false,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: this.activeMaxSeconds
    });
    try {
      await this.engine.finish(false);
    } catch (_) {
      if (generation === this.generation && this.getSnapshot().state.phase === 'transcribing') {
        this.publishError(
          this.snapshot.ownerKey,
          this.snapshot.label,
          '完成识别失败，请重试',
          'retry',
          'finish-failed'
        );
      }
    }
  }

  skipPostProcessing(): void {
    if (this.snapshot.state.phase !== 'post_processing' || !this.pendingPostProcess) return;
    const pending = this.pendingPostProcess;
    this.pendingPostProcess = undefined;
    if (this.postProcessAbort) {
      this.postProcessAbort.abort();
      this.postProcessAbort = undefined;
    }
    this.commitRecognizedText(
      pending.generation,
      pending.rawText,
      pending.locale,
      true,
      '已跳过润色，已填入原文',
      pending.wasBackgroundEnd
    );
  }

  async cancel(): Promise<void> {
    const prevMode = this.activeMode;
    const prevCaptureToken = this.activeCaptureToken;
    ++this.generation;
    this.backgroundEndingGeneration = 0;
    this.capturedDraft = null;
    this.pendingPostProcess = undefined;
    if (this.postProcessAbort) {
      this.postProcessAbort.abort();
      this.postProcessAbort = undefined;
    }
    this.clearNoticeTimer();
    this.stopRecordingSideEffects();
    this.stopTranscribingTimer();
    this.abortRemoteRuntime();
    this.clearRetainedRetryBuffer();
    this.activeMode = 'none';
    this.resetWaveform();
    this.publishIdle(null, null);
    const releasePromise: Promise<void> = prevMode === 'local'
      ? Promise.resolve()
      : (prevCaptureToken !== undefined
        ? this.remoteCapture.release(prevCaptureToken)
        : this.remoteCapture.release()).catch(() => {});
    const cancelEnginePromise: Promise<void> = (prevMode === 'local' || prevMode === 'none')
      ? this.engine.cancel().catch(() => {})
      : Promise.resolve();
    await releasePromise;
    await cancelEnginePromise;
  }

  dismissError(): void {
    if (this.snapshot.state.phase !== 'error') return;
    this.capturedDraft = null;
    this.clearRetainedRetryBuffer();
    this.publishIdle(null, null);
  }

  dismissNotice(): void {
    if (!this.snapshot.notice) return;
    this.clearNoticeTimer();
    if (this.snapshot.state.phase === 'idle') {
      this.publishIdle(null, null);
      return;
    }
    this.publish({
      state: this.snapshot.state,
      ownerKey: this.snapshot.ownerKey,
      label: this.snapshot.label,
      elapsedSeconds: this.snapshot.elapsedSeconds,
      recordingStartedAtMs: this.snapshot.recordingStartedAtMs,
      liveTranscript: this.snapshot.liveTranscript,
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer: this.snapshot.hasRetryBuffer,
      transcribingElapsedSeconds: this.snapshot.transcribingElapsedSeconds,
      maxRecordingSeconds: this.snapshot.maxRecordingSeconds
    });
  }

  appMovedToForeground(): void {
    this.foreground = true;
    if (this.retainedRetry && this.nowFn() >= this.retainedRetry.expiresAtMs) {
      this.clearRetainedRetryBuffer();
      if (this.snapshot.state.phase === 'error' && this.snapshot.hasRetryBuffer) {
        this.publishError(
          this.snapshot.ownerKey,
          this.snapshot.label,
          '暂存录音已超过 10 分钟并已清理，请重新录音',
          'retry',
          'transcription-failed',
          undefined,
          false
        );
      }
    }
    if (this.shouldKeepAwakeForCurrentState()) {
      this.ensureKeepAwake();
    }
  }

  appMovedToBackground(): void {
    this.foreground = false;
    const phase = this.snapshot.state.phase;
    if (phase === 'preparing') {
      const prevMode = this.activeMode;
      const captureToken = this.activeCaptureToken;
      ++this.generation;
      this.capturedDraft = null;
      this.stopRecordingSideEffects();
      this.stopTranscribingTimer();
      this.abortRemoteRuntime();
      this.activeMode = 'none';
      this.resetWaveform();
      this.publishIdle(null, null);
      if (prevMode !== 'local') {
        void (captureToken !== undefined
          ? this.remoteCapture.release(captureToken)
          : this.remoteCapture.release()).catch(() => {});
      }
      if (prevMode === 'local' || prevMode === 'none') {
        void this.engine.cancel();
      }
      return;
    }
    if (phase === 'recording') {
      if (this.activeMode !== 'local') {
        const ownerKey = this.snapshot.ownerKey;
        const label = this.snapshot.label || '草稿';
        const captured = this.capturedDraft;
        const binding = this.activeBinding;
        const options = this.activeOptions || defaultSpeechTranscriptionOptions();
        const locale = this.activeLocale;
        const captureToken = this.activeCaptureToken;
        ++this.generation;
        this.stopRecordingSideEffects();
        this.stopTranscribingTimer();
        this.abortStreamOnly();
        void this.remoteCapture.release(captureToken).catch(() => {});

        if (ownerKey && captured && binding && this.liveS16Chunks.length > 0 &&
          this.isGrantAndEntryAuthorized(binding.grantId, binding.destination)) {
          this.retainLiveChunksForRetry(ownerKey, label, captured, binding.grantId, binding.destination, options, locale);
          this.resetRemoteRuntimeKeepNothing();
          this.publishError(
            ownerKey,
            label,
            '已切至后台并停止录音，返回后可继续转写或取消',
            'retry',
            'background-paused',
            undefined,
            true
          );
          return;
        }
        this.resetRemoteRuntime();
        this.capturedDraft = null;
        this.publishIdle(null, null);
        return;
      }
      this.backgroundEndingGeneration = this.generation;
      this.stopRecordingSideEffects();
      this.publish({
        state: { phase: 'transcribing', error: null, errorAction: null },
        ownerKey: this.snapshot.ownerKey,
        label: this.snapshot.label,
        elapsedSeconds: this.snapshot.elapsedSeconds,
        recordingStartedAtMs: 0,
        liveTranscript: this.snapshot.liveTranscript,
        notice: null,
        focusedOwnerKey: this.snapshot.focusedOwnerKey,
        autoStopped: false,
        hasRetryBuffer: false,
        transcribingElapsedSeconds: 0,
        maxRecordingSeconds: this.activeMaxSeconds
      });
      // Release mic immediately and finish engine so recognized words are rescued to draft.
      void this.engine.finish(true);
      return;
    }
    // During transcribing / post_processing / retry-waiting, retain in-memory S16 buffer (10-min TTL).
    this.stopRecordingSideEffects();
  }

  onVoicePrefsChanged(): void {
    this.reconcileAuthorizationAndDraftState();
  }

  onEnvironmentsChanged(): void {
    this.reconcileAuthorizationAndDraftState();
  }

  private reconcileAuthorizationAndDraftState(): void {
    if (this.snapshot.state.phase === 'idle' && this.snapshot.notice && this.snapshot.ownerKey &&
      this.draftHost?.draftExists && !this.draftHost.draftExists(this.snapshot.ownerKey)) {
      this.dismissNotice();
    }

    // 1. Validate retained retry buffer against TTL, grant, environment entry, and draft existence.
    if (this.retainedRetry) {
      const retained = this.retainedRetry;
      const expired = this.nowFn() >= retained.expiresAtMs;
      const grantValid = this.isGrantAndEntryAuthorized(retained.grantId, retained.destination);
      const draftGone = !!this.draftHost?.draftExists && !this.draftHost.draftExists(retained.ownerKey);
      if (expired || !grantValid || draftGone) {
        this.clearRetainedRetryBuffer();
        if (this.snapshot.state.phase === 'error' && this.snapshot.hasRetryBuffer) {
          if (draftGone) {
            this.publishIdle(null, null);
          } else {
            this.publishError(
              this.snapshot.ownerKey,
              this.snapshot.label,
              expired ? '暂存录音已超过 10 分钟并已清理，请重新录音' : '语音授权或环境已变更，已清理暂存录音',
              expired ? 'retry' : 'voice-settings',
              expired ? 'transcription-failed' : 'consent-revoked',
              undefined,
              false
            );
          }
        }
      }
    }

    // 2. Validate active remote recording or transcribing against 5-condition canSend.
    if (this.activeMode !== 'none' && this.activeMode !== 'local' && this.activeBinding) {
      const phase = this.snapshot.state.phase;
      if ((phase === 'preparing' || phase === 'recording' || phase === 'transcribing') &&
        !this.canSendFor(this.activeBinding)) {
        const binding = this.activeBinding;
        const grantStillValid = this.isGrantAndEntryAuthorized(binding.grantId, binding.destination);
        if (phase === 'recording') {
          void this.handleRemoteAuthLostMidRecording(this.generation, binding);
        } else if (phase === 'preparing') {
          const captureToken = this.activeCaptureToken;
          ++this.generation;
          this.stopRecordingSideEffects();
          this.abortRemoteRuntime();
          this.capturedDraft = null;
          void (captureToken !== undefined
            ? this.remoteCapture.release(captureToken)
            : this.remoteCapture.release()).catch(() => {});
          this.publishError(
            this.snapshot.ownerKey,
            this.snapshot.label,
            grantStillValid ? '目标环境连接已断开，请重连后再试' : '语音授权或目标环境已变更，已中止操作',
            grantStillValid ? 'retry' : 'voice-settings',
            grantStillValid ? 'host-offline' : 'consent-revoked'
          );
        } else if (phase === 'transcribing') {
          const ownerKey = this.snapshot.ownerKey;
          const label = this.snapshot.label || '草稿';
          const captured = this.capturedDraft;
          const options = this.activeOptions || defaultSpeechTranscriptionOptions();
          const locale = this.activeLocale;
          ++this.generation;
          this.stopTranscribingTimer();
          if (this.remoteAbort) {
            this.remoteAbort.abort();
            this.remoteAbort = undefined;
          }
          this.abortStreamOnly();
          if (grantStillValid && ownerKey && captured && this.liveS16Chunks.length > 0) {
            this.retainLiveChunksForRetry(ownerKey, label, captured, binding.grantId, binding.destination, options, locale);
            this.resetRemoteRuntimeKeepNothing();
            this.publishError(
              ownerKey,
              label,
              '目标环境连接已断开，录音已暂存；环境重连后可点击「重试转写」',
              'retry',
              'host-offline',
              undefined,
              true
            );
          } else if (grantStillValid && this.hasRetainedRetryBuffer()) {
            this.activeBinding = undefined;
            this.activeClient = undefined;
            this.activeMode = 'none';
            this.publishError(
              ownerKey,
              label,
              '目标环境连接已断开，录音已暂存；环境重连后可点击「重试转写」',
              'retry',
              'host-offline',
              undefined,
              true
            );
          } else {
            this.resetRemoteRuntime();
            this.clearRetainedRetryBuffer();
            this.capturedDraft = null;
            this.publishError(
              ownerKey,
              label,
              '语音授权或目标环境已变更，转写已中止',
              'voice-settings',
              'consent-revoked'
            );
          }
        }
      }
    }

    // 3. Validate active post-processing against CleanupGrant and draft environment connection.
    if (this.snapshot.state.phase === 'post_processing' && this.pendingPostProcess) {
      if (!this.pendingPostProcess.canSend()) {
        const pending = this.pendingPostProcess;
        this.pendingPostProcess = undefined;
        if (this.postProcessAbort) {
          this.postProcessAbort.abort();
          this.postProcessAbort = undefined;
        }
        this.commitRecognizedText(
          pending.generation,
          pending.rawText,
          pending.locale,
          true,
          '润色授权或环境已变化，已填入原文',
          pending.wasBackgroundEnd
        );
      }
    }
  }

  dispose(): void {
    ++this.generation;
    this.foreground = true;
    this.backgroundEndingGeneration = 0;
    this.capturedDraft = null;
    this.pendingPostProcess = undefined;
    if (this.postProcessAbort) {
      this.postProcessAbort.abort();
      this.postProcessAbort = undefined;
    }
    this.clearNoticeTimer();
    this.stopRecordingSideEffects();
    this.stopTranscribingTimer();
    this.abortRemoteRuntime();
    this.clearRetainedRetryBuffer();
    this.activeMode = 'none';
    this.resetWaveform();
    this.publishIdle(null, null);
    this.listeners.clear();
    this.waveformListeners.clear();
    this.elapsedListeners.clear();
    this.transcribingElapsedListeners.clear();
    this.liveTranscriptListeners.clear();
    void this.remoteCapture.release().catch(() => {});
    void this.engine.cancel();
  }

  private retainLiveChunksForRetry(
    ownerKey: string,
    label: string,
    capturedDraft: VoiceDraftSnapshot,
    grantId: string,
    destination: VoiceDestination,
    options: SpeechTranscriptionOptions,
    locale: string
  ): void {
    this.clearRetainedRetryBuffer();
    const chunks = this.liveS16Chunks.slice();
    this.liveS16Chunks = [];
    this.liveS16Bytes = 0;
    const expiresAtMs = this.nowFn() + VOICE_RETRY_BUFFER_TTL_MS;
    this.retainedRetry = {
      ownerKey,
      label,
      capturedDraft,
      grantId,
      destination,
      options,
      locale,
      chunks,
      expiresAtMs
    };
    this.retryTtlTimer = setTimeout(() => {
      this.retryTtlTimer = -1;
      if (!this.retainedRetry) return;
      this.clearRetainedRetryBuffer();
      if (this.snapshot.state.phase === 'error' && this.snapshot.hasRetryBuffer) {
        this.publishError(
          this.snapshot.ownerKey,
          this.snapshot.label,
          '暂存录音已超过 10 分钟并已清理，请重新录音',
          'retry',
          'transcription-failed',
          undefined,
          false
        );
      }
    }, VOICE_RETRY_BUFFER_TTL_MS) as number;
  }

  private clearRetainedRetryBuffer(): void {
    if (this.retryTtlTimer >= 0) {
      clearTimeout(this.retryTtlTimer);
      this.retryTtlTimer = -1;
    }
    if (this.retainedRetry) {
      zeroAndClearChunks(this.retainedRetry.chunks);
      this.retainedRetry = undefined;
    }
  }

  private abortStreamOnly(): void {
    const stream = this.activeStream;
    this.activeStream = undefined;
    this.streamFallbackToBatch = false;
    if (stream) {
      try { stream.cancel(); } catch (_) {}
    }
  }

  private abortRemoteRuntime(): void {
    if (this.remoteAbort) {
      this.remoteAbort.abort();
      this.remoteAbort = undefined;
    }
    this.abortStreamOnly();
    this.resetRemoteRuntime();
  }

  private resetRemoteRuntime(): void {
    zeroAndClearChunks(this.liveS16Chunks);
    this.liveS16Bytes = 0;
    this.resetRemoteRuntimeKeepNothing();
  }

  private resetRemoteRuntimeKeepNothing(): void {
    this.remoteAbort = undefined;
    this.activeCaptureToken = undefined;
    this.activeStream = undefined;
    this.streamFallbackToBatch = false;
    this.activeBinding = undefined;
    this.activeClient = undefined;
    this.activeOptions = undefined;
    this.activeMode = 'none';
  }

  private handleAudioLevel(generation: number, decibels: number): void {
    if (generation !== this.generation || this.snapshot.state.phase !== 'recording') return;
    if (!this.hasPendingAudioLevel || decibels > this.pendingPeakDecibels) {
      this.pendingPeakDecibels = decibels;
      this.hasPendingAudioLevel = true;
    }
  }

  private handleEngineState(generation: number, engineState: VoiceState): void {
    if (generation !== this.generation || !voiceInputBlocksSubmission(this.snapshot.state)) return;
    if (engineState.phase === 'idle') {
      ++this.generation;
      this.stopRecordingSideEffects();
      this.capturedDraft = null;
      this.activeMode = 'none';
      this.resetWaveform();
      this.publishIdle(null, null);
      return;
    }
    if (engineState.phase === 'preparing') {
      return;
    }
    if (engineState.phase === 'recording') {
      const entering = this.snapshot.state.phase !== 'recording';
      if (!entering) {
        this.updateLiveTranscriptOnly(engineState.text);
        return;
      }
      const startedAt = this.nowFn();
      this.publish({
        state: { phase: 'recording', error: null, errorAction: null },
        ownerKey: this.snapshot.ownerKey,
        label: this.snapshot.label,
        elapsedSeconds: 0,
        recordingStartedAtMs: startedAt,
        liveTranscript: engineState.text,
        notice: null,
        focusedOwnerKey: this.snapshot.focusedOwnerKey,
        autoStopped: false,
        hasRetryBuffer: false,
        transcribingElapsedSeconds: 0,
        maxRecordingSeconds: VOICE_RECORDING_MAX_SECONDS
      });
      this.startRecordingSideEffects(generation, startedAt);
      return;
    }
    if (engineState.phase === 'finishing') {
      this.stopRecordingSideEffects();
      if (this.snapshot.state.phase === 'transcribing') {
        this.updateLiveTranscriptOnly(engineState.text);
        return;
      }
      this.publish({
        state: { phase: 'transcribing', error: null, errorAction: null },
        ownerKey: this.snapshot.ownerKey,
        label: this.snapshot.label,
        elapsedSeconds: this.snapshot.elapsedSeconds,
        recordingStartedAtMs: 0,
        liveTranscript: engineState.text,
        notice: null,
        focusedOwnerKey: this.snapshot.focusedOwnerKey,
        autoStopped: false,
        hasRetryBuffer: false,
        transcribingElapsedSeconds: 0,
        maxRecordingSeconds: this.activeMaxSeconds
      });
      return;
    }
    if (engineState.phase === 'ready') {
      this.stopRecordingSideEffects();
      this.activeMode = 'none';
      const wasBackgroundEnd = this.backgroundEndingGeneration === generation;
      void this.handleTranscribedText(
        generation,
        engineState.text,
        engineState.autoStopped === true,
        engineState.message,
        'zh-CN',
        wasBackgroundEnd
      );
      return;
    }
    if (engineState.phase === 'error') {
      ++this.generation;
      this.stopRecordingSideEffects();
      this.capturedDraft = null;
      this.activeMode = 'none';
      this.backgroundEndingGeneration = 0;
      const errorCode: VoiceInputErrorCode = engineState.errorCode || 'transcription-failed';
      this.publishError(
        this.snapshot.ownerKey,
        this.snapshot.label,
        engineState.message || '设备端语音识别失败，请重试',
        'retry',
        errorCode
      );
    }
  }

  private async handleTranscribedText(
    generation: number,
    rawText: string,
    autoStopped: boolean,
    engineMessage: string,
    locale: string,
    wasBackgroundEnd: boolean
  ): Promise<void> {
    if (generation !== this.generation) return;
    const trimmed = rawText.trim();
    if (!trimmed) {
      this.commitRecognizedText(generation, rawText, locale, autoStopped, engineMessage, wasBackgroundEnd);
      return;
    }

    const cleanupGrant = this.currentCleanupGrant();
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label || '草稿';
    const captured = this.capturedDraft;

    // Optional Phase 3 text post-processing runs on the DRAFT's own environment, never the audio destination.
    if (cleanupGrant && ownerKey && captured && this.environmentLookup && this.draftHost) {
      const parsedOwner = parseVoiceOwnerKey(ownerKey);
      const draftLocalId = parsedOwner ? parsedOwner.localId : '';
      const cleanupEntry = draftLocalId ? this.environmentLookup.getEntry(draftLocalId) : undefined;
      const cleanupClient = draftLocalId ? this.environmentLookup.getClient(draftLocalId) : undefined;
      const currentDraft = this.draftHost.readDraft(ownerKey);
      const cleanupEnvAvailable = !!cleanupClient &&
        cleanupClient.ready &&
        !!cleanupEntry &&
        cleanupEntry.enabled &&
        cleanupEntry.deleting !== true &&
        !cleanupEntry.pendingBase &&
        cleanupClient.activeEnvironmentId() === cleanupEntry.environmentId &&
        cleanupClient.canScope('orchestration:operate') !== false &&
        (cleanupClient.supports('voiceTranscription') || cleanupClient.supports('cloudVoiceTranscription'));
      const supportsCleanup = cleanupEnvAvailable && cleanupClient!.hasConfiguredTextGenerationModel();

      if (supportsCleanup && cleanupClient && cleanupEntry && currentDraft) {
        const boundGrant = cleanupGrant;
        const boundClient = cleanupClient;
        const boundGen = cleanupClient.generationValue();
        const boundEnvId = cleanupEntry.environmentId;
        const canCleanupSend = (): boolean => {
          if (generation !== this.generation) return false;
          if (this.currentCleanupGrant() !== boundGrant) return false;
          if (!this.environmentLookup) return false;
          const curEntry = this.environmentLookup.getEntry(draftLocalId);
          if (!curEntry || !curEntry.enabled || curEntry.deleting === true || !!curEntry.pendingBase) return false;
          if (curEntry.environmentId !== boundEnvId) return false;
          const curClient = this.environmentLookup.getClient(draftLocalId);
          if (!curClient || curClient !== boundClient) return false;
          if (curClient.generationValue() !== boundGen || !curClient.ready) return false;
          return curClient.activeEnvironmentId() === boundEnvId;
        };

        const abortController = new VoiceAbortController();
        this.postProcessAbort = abortController;
        this.pendingPostProcess = {
          generation,
          ownerKey,
          label,
          capturedDraft: captured,
          rawText,
          locale,
          autoStopped,
          engineMessage,
          wasBackgroundEnd,
          canSend: canCleanupSend
        };

        this.ensureKeepAwake();
        this.publish({
          state: { phase: 'post_processing', error: null, errorAction: null },
          ownerKey,
          label,
          elapsedSeconds: this.snapshot.elapsedSeconds,
          recordingStartedAtMs: 0,
          liveTranscript: trimmed,
          notice: null,
          focusedOwnerKey: this.snapshot.focusedOwnerKey,
          autoStopped: false,
          hasRetryBuffer: false,
          transcribingElapsedSeconds: 0,
          maxRecordingSeconds: this.activeMaxSeconds
        });

        try {
          const runPostProcess = this.transports.postProcess || postProcessVoiceTranscript;
          const cleaned = await runPostProcess(
            boundClient,
            trimmed,
            { text: currentDraft.text, selection: currentDraft.selection },
            defaultSpeechPostProcessingOptions(),
            canCleanupSend,
            abortController.signal
          );
          if (generation !== this.generation || !this.pendingPostProcess) return;
          this.pendingPostProcess = undefined;
          this.postProcessAbort = undefined;
          if (!canCleanupSend()) {
            this.commitRecognizedText(generation, rawText, locale, true, '润色授权已变更，已填入原文', wasBackgroundEnd);
            return;
          }
          const finalText = cleaned.trim().length > 0 ? cleaned : rawText;
          this.commitRecognizedText(generation, finalText, locale, autoStopped, engineMessage, wasBackgroundEnd);
          return;
        } catch (error) {
          if (generation !== this.generation || !this.pendingPostProcess) return;
          this.pendingPostProcess = undefined;
          this.postProcessAbort = undefined;
          if (error instanceof VoiceCancelledError) return;
          const detail = error instanceof EnvironmentHttpError && error.detail ? error.detail : '';
          const fallbackNotice = detail
            ? ('润色失败（' + detail + '），已填入原文')
            : '润色失败，已填入原文';
          this.commitRecognizedText(generation, rawText, locale, true, fallbackNotice, wasBackgroundEnd);
          return;
        }
      }
      if (cleanupEnvAvailable && cleanupClient && !cleanupClient.hasConfiguredTextGenerationModel()) {
        const skipNotice = autoStopped && engineMessage
          ? (engineMessage + '；当前环境未配置文本生成模型，已保留原文')
          : '当前环境未配置文本生成模型，已保留原文';
        this.commitRecognizedText(generation, rawText, locale, true, skipNotice, wasBackgroundEnd);
        return;
      }
    }

    this.commitRecognizedText(generation, rawText, locale, autoStopped, engineMessage, wasBackgroundEnd);
  }

  private commitRecognizedText(
    generation: number,
    rawText: string,
    locale: string,
    autoStopped: boolean,
    engineMessage: string,
    wasBackgroundEnd: boolean
  ): void {
    if (generation !== this.generation) return;
    const ownerKey = this.snapshot.ownerKey;
    const label = this.snapshot.label;
    const captured = this.capturedDraft;
    // Invalidate current generation before entering terminal idle/error state so late events are ignored.
    ++this.generation;
    this.capturedDraft = null;
    this.backgroundEndingGeneration = 0;
    this.pendingPostProcess = undefined;
    this.postProcessAbort = undefined;
    this.activeMode = 'none';

    const trimmed = rawText.trim();
    if (!trimmed) {
      if (wasBackgroundEnd) {
        this.publishIdle(null, null);
      } else {
        this.publishError(ownerKey, label, '没有识别到语音，请重试', 'retry', 'no-speech');
      }
      return;
    }

    if (!ownerKey || !captured || !this.draftHost) {
      this.publishError(
        ownerKey,
        label,
        '目标草稿已不可用，可复制已识别文本',
        'copy',
        'draft-unavailable',
        trimmed
      );
      return;
    }

    const current = this.draftHost.readDraft(ownerKey);
    const resolved = resolveTranscriptCommit(captured, current, rawText, locale || 'auto');
    if (resolved.kind === 'empty') {
      if (wasBackgroundEnd) {
        this.publishIdle(null, null);
      } else {
        this.publishError(ownerKey, label, '没有识别到语音，请重试', 'retry', 'no-speech');
      }
      return;
    }
    if (resolved.kind === 'stale') {
      this.publishError(
        ownerKey,
        label,
        '目标草稿已不存在或已切换，可复制已识别文本',
        'copy',
        'draft-unavailable',
        trimmed
      );
      return;
    }

    const commitStatus = this.draftHost.commitDraft(ownerKey, resolved.text, resolved.selection);
    if (commitStatus === 'committed') {
      const notice = autoStopped ? (engineMessage || '系统检测停顿已自动结束录音') : null;
      this.publishIdle(notice ? ownerKey : null, notice, autoStopped);
      if (notice) {
        this.scheduleNoticeClear(notice);
      }
      return;
    }
    if (commitStatus === 'over-limit') {
      this.publishError(
        ownerKey,
        label,
        '文字超过输入上限，可先复制已识别文本后精简',
        'copy',
        'over-limit',
        trimmed
      );
      return;
    }
    if (commitStatus === 'busy') {
      this.publishError(
        ownerKey,
        label,
        '当前会话正在提交，暂无法写入草稿，可先复制文本',
        'copy',
        'draft-unavailable',
        trimmed
      );
      return;
    }
    this.publishError(
      ownerKey,
      label,
      '目标草稿已不存在，可复制已识别文本',
      'copy',
      'draft-unavailable',
      trimmed
    );
  }

  private shouldKeepAwakeForCurrentState(): boolean {
    const phase = this.snapshot.state.phase;
    if (phase === 'recording' || phase === 'post_processing') return true;
    return phase === 'transcribing' && this.activeMode !== 'local';
  }

  private ensureKeepAwake(): void {
    if (!this.keepAwakeHeld && this.foreground) {
      this.keepAwakeHeld = true;
      this.acquireKeepAwakeFn(KEEP_AWAKE_TAG);
    }
  }

  private releaseKeepAwake(): void {
    if (this.keepAwakeHeld) {
      this.keepAwakeHeld = false;
      this.releaseKeepAwakeFn(KEEP_AWAKE_TAG);
    }
  }

  private startRecordingSideEffects(generation: number, startedAtMs: number): void {
    this.stopRecordingSideEffects(true);
    this.ensureKeepAwake();
    this.pendingPeakDecibels = VOICE_NOISE_FLOOR_DECIBELS;
    this.hasPendingAudioLevel = false;
    this.resetWaveform();
    this.notifyElapsed(0);
    const maxSec = this.activeMaxSeconds;
    this.meteringTimer = setInterval(() => {
      if (generation !== this.generation || this.snapshot.state.phase !== 'recording') {
        this.stopRecordingSideEffects(this.shouldKeepAwakeForCurrentState());
        return;
      }
      const fallbackDb = this.activeMode === 'local'
        ? this.engine.latestDecibels()
        : this.remoteCapture.latestDecibels();
      const db = this.hasPendingAudioLevel ? this.pendingPeakDecibels : fallbackDb;
      this.hasPendingAudioLevel = false;
      this.pendingPeakDecibels = VOICE_NOISE_FLOOR_DECIBELS;
      const level = normalizeVoiceInputDecibels(db);
      this.waveformLevels = pushWaveformLevel(this.waveformLevels, level);
      this.notifyWaveform();
      const elapsed = Math.min(
        maxSec,
        Math.max(0, Math.floor((this.nowFn() - startedAtMs) / 1000))
      );
      if (elapsed !== this.snapshot.elapsedSeconds) {
        this.snapshot = {
          state: this.snapshot.state,
          ownerKey: this.snapshot.ownerKey,
          label: this.snapshot.label,
          elapsedSeconds: elapsed,
          recordingStartedAtMs: this.snapshot.recordingStartedAtMs,
          liveTranscript: this.snapshot.liveTranscript,
          notice: this.snapshot.notice,
          focusedOwnerKey: this.snapshot.focusedOwnerKey,
          autoStopped: this.snapshot.autoStopped,
          hasRetryBuffer: this.snapshot.hasRetryBuffer,
          transcribingElapsedSeconds: this.snapshot.transcribingElapsedSeconds,
          maxRecordingSeconds: this.snapshot.maxRecordingSeconds
        };
        this.notifyElapsed(elapsed);
      }
    }, VOICE_METERING_INTERVAL_MS) as number;
  }

  private stopRecordingSideEffects(keepScreenAwake: boolean = false): void {
    if (this.meteringTimer >= 0) {
      clearInterval(this.meteringTimer);
      this.meteringTimer = -1;
    }
    this.hasPendingAudioLevel = false;
    this.pendingPeakDecibels = VOICE_NOISE_FLOOR_DECIBELS;
    if (!keepScreenAwake) {
      this.releaseKeepAwake();
    }
  }

  private startTranscribingTimer(generation: number): void {
    this.stopTranscribingTimer();
    const startedAt = this.nowFn();
    this.notifyTranscribingElapsed(0);
    this.transcribingTimer = setInterval(() => {
      if (generation !== this.generation || this.snapshot.state.phase !== 'transcribing') {
        this.stopTranscribingTimer();
        return;
      }
      const elapsed = Math.max(0, Math.floor((this.nowFn() - startedAt) / 1000));
      if (elapsed !== this.snapshot.transcribingElapsedSeconds) {
        this.snapshot = {
          state: this.snapshot.state,
          ownerKey: this.snapshot.ownerKey,
          label: this.snapshot.label,
          elapsedSeconds: this.snapshot.elapsedSeconds,
          recordingStartedAtMs: this.snapshot.recordingStartedAtMs,
          liveTranscript: this.snapshot.liveTranscript,
          notice: this.snapshot.notice,
          focusedOwnerKey: this.snapshot.focusedOwnerKey,
          autoStopped: this.snapshot.autoStopped,
          hasRetryBuffer: this.snapshot.hasRetryBuffer,
          transcribingElapsedSeconds: elapsed,
          maxRecordingSeconds: this.snapshot.maxRecordingSeconds
        };
        this.notifyTranscribingElapsed(elapsed);
      }
    }, 1000) as number;
  }

  private stopTranscribingTimer(): void {
    if (this.transcribingTimer >= 0) {
      clearInterval(this.transcribingTimer);
      this.transcribingTimer = -1;
    }
  }

  private clearNoticeTimer(): void {
    if (this.noticeTimer >= 0) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = -1;
    }
  }

  private scheduleNoticeClear(notice: string): void {
    this.clearNoticeTimer();
    this.noticeTimer = setTimeout(() => {
      this.noticeTimer = -1;
      if (this.snapshot.state.phase === 'idle' && this.snapshot.notice === notice) {
        this.publishIdle(null, null);
      }
    }, NOTICE_AUTO_DISMISS_MS) as number;
  }

  private resetWaveform(): void {
    this.waveformLevels = createSilentWaveform();
    this.notifyWaveform();
  }

  private publishIdle(noticeOwnerKey: string | null, notice: string | null, autoStopped: boolean = false): void {
    this.releaseKeepAwake();
    this.publish({
      state: createIdleVoiceState(),
      ownerKey: noticeOwnerKey,
      label: null,
      elapsedSeconds: 0,
      recordingStartedAtMs: 0,
      liveTranscript: '',
      notice,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped,
      hasRetryBuffer: false,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: VOICE_RECORDING_MAX_SECONDS
    });
  }

  private publishError(
    ownerKey: string | null,
    label: string | null,
    message: string,
    errorAction: VoiceInputErrorAction,
    errorCode: VoiceInputErrorCode,
    preservedTranscript?: string,
    hasRetryBuffer: boolean = false
  ): void {
    this.releaseKeepAwake();
    const errorState: VoiceInputState = preservedTranscript
      ? { phase: 'error', error: message, errorAction, errorCode, preservedTranscript }
      : { phase: 'error', error: message, errorAction, errorCode };
    this.publish({
      state: errorState,
      ownerKey,
      label,
      elapsedSeconds: 0,
      recordingStartedAtMs: 0,
      liveTranscript: '',
      notice: null,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: false,
      hasRetryBuffer,
      transcribingElapsedSeconds: 0,
      maxRecordingSeconds: this.activeMaxSeconds
    });
  }

  private updateLiveTranscriptOnly(text: string): void {
    if (this.snapshot.liveTranscript === text) return;
    this.snapshot = {
      state: this.snapshot.state,
      ownerKey: this.snapshot.ownerKey,
      label: this.snapshot.label,
      elapsedSeconds: this.snapshot.elapsedSeconds,
      recordingStartedAtMs: this.snapshot.recordingStartedAtMs,
      liveTranscript: text,
      notice: this.snapshot.notice,
      focusedOwnerKey: this.snapshot.focusedOwnerKey,
      autoStopped: this.snapshot.autoStopped,
      hasRetryBuffer: this.snapshot.hasRetryBuffer,
      transcribingElapsedSeconds: this.snapshot.transcribingElapsedSeconds,
      maxRecordingSeconds: this.snapshot.maxRecordingSeconds
    };
    this.notifyLiveTranscript(text);
  }

  private publish(next: VoiceSessionSnapshot): void {
    const prevTranscript = this.snapshot.liveTranscript;
    const prevTransElapsed = this.snapshot.transcribingElapsedSeconds;
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener(next);
    }
    if (next.liveTranscript !== prevTranscript) {
      this.notifyLiveTranscript(next.liveTranscript);
    }
    if (next.transcribingElapsedSeconds !== prevTransElapsed) {
      this.notifyTranscribingElapsed(next.transcribingElapsedSeconds);
    }
  }

  private notifyWaveform(): void {
    const levels = this.waveformLevels;
    for (const listener of this.waveformListeners) {
      listener(levels);
    }
  }

  private notifyElapsed(seconds: number): void {
    for (const listener of this.elapsedListeners) {
      listener(seconds);
    }
  }

  private notifyTranscribingElapsed(seconds: number): void {
    for (const listener of this.transcribingElapsedListeners) {
      listener(seconds);
    }
  }

  private notifyLiveTranscript(text: string): void {
    for (const listener of this.liveTranscriptListeners) {
      listener(text);
    }
  }
}

export const voiceSession: VoiceSession = new VoiceSession();
