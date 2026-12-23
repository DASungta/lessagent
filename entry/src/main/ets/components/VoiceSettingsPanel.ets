import { common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { FontSize, LineHeight, Radius, Space } from '../common/Theme';
import { EnvironmentEntry } from '../protocol/Environment';
import { T3Client } from '../services/T3Client';
import { voicePrefsStore } from '../storage/VoicePrefsStore';
import {
  CLOUD_SPEECH_TRANSCRIPTION_PROVIDERS,
  CloudSpeechKeys,
  CloudSpeechModel,
  CloudSpeechProvider,
  cloudSpeechDisclosureText,
  cloudSpeechLabel,
  cloudSpeechProviderName,
  defaultVoicePrefs,
  EnvironmentHttpError,
  EnvironmentSpeechModel,
  EnvironmentSpeechStatus,
  formatOpenRouterSignInError,
  formatSpeechModelSize,
  getSpeechModelDownloadOutcome,
  isValidCloudSpeechApiKey,
  isValidCloudSpeechModelId,
  OpenRouterSignInStatusValue,
  SPEECH_MODEL_UNLOAD_TIMEOUTS,
  speechModelLoadStateLabel,
  SpeechModelUnloadTimeout,
  speechModelUnloadTimeoutLabel,
  VoiceAbortController,
  VoiceCancelledError,
  VoiceCloudDestination,
  VoiceEnvironmentDestination,
  VoiceGrant,
  VoicePrefs
} from '../protocol/VoiceProtocol';
import {
  cancelVoiceModelDownload,
  downloadVoiceModel,
  fetchCloudSpeechKeys,
  fetchCloudSpeechModels,
  fetchVoiceModels,
  fetchVoiceStatus,
  pollOpenRouterSignInStatus,
  selectVoiceModel,
  setCloudSpeechKey,
  setVoiceModelUnloadTimeout,
  startOpenRouterSignIn,
  submitOpenRouterSignInCode,
  unloadVoiceModel
} from '../services/VoiceTransporters';
import {
  asSpeechSynthesisProvider,
  formatReadAloudSpeed,
  isSpeechSynthesisProvider,
  READ_ALOUD_SPEEDS,
  ReadAloudProvider,
  ReadAloudSettings,
  readAloudProviderLabel,
  resolveSynthesisModel,
  resolveSynthesisVoice,
  SpeechSynthesisCatalog,
  SpeechSynthesisCatalogModel,
  SpeechSynthesisProvider
} from '../protocol/ReadAloud';
import { readAloudController } from '../services/ReadAloudController';

const READ_ALOUD_PROVIDERS: ReadAloudProvider[] = ['off', 'system', 'local', 'xai', 'openrouter', 'elevenlabs'];

const MODEL_POLL_INTERVAL_MS: number = 1500;
const OPENROUTER_MODEL_PREVIEW_COUNT: number = 8;
const OPENROUTER_SIGNIN_POLL_INTERVAL_MS: number = 2000;
const OPENROUTER_CODE_MAX_LENGTH: number = 4096;

@Component
export struct VoiceSettingsPanel {
  @Prop environments: EnvironmentEntry[] = [];
  @Prop activeLocalId: string = '';
  @Prop @Watch('onEnvStateChanged') envStateKey: string = '';
  @StorageLink('t3Foreground') @Watch('onForegroundChanged') appForeground: boolean = true;
  connectionFor: (localId: string) => T3Client | undefined = () => undefined;
  onBack: () => void = () => {};

  @State private subPage: string = '';
  @State private audioGrant: VoiceGrant | null = null;
  @State private cleanupGrant: string | null = null;
  @State private cleanupSwitchOn: boolean = false;
  @State private prefs: VoicePrefs = defaultVoicePrefs();
  @State private accessRevision: number = 0;
  @State private notice: string = '';
  @State private error: string = '';

  // Host voice status & model management (Phase 2a / 2b / 4)
  @State private hostLoading: boolean = false;
  @State private hostStatus: EnvironmentSpeechStatus | null = null;
  @State private hostModels: EnvironmentSpeechModel[] = [];
  @State private hostError: string = '';
  @State private busyModelId: string = '';
  @State private downloadingModelId: string = '';
  @State private unloadingModel: boolean = false;
  @State private updatingUnloadTimeout: boolean = false;
  @State private unloadTimeoutExpanded: boolean = false;

  // Cloud voice configuration (Phase 3 / 4)
  @State private cloudTargetLocalId: string = '';
  @State private cloudKeysLoading: boolean = false;
  @State private cloudKeys: CloudSpeechKeys | null = null;
  @State private cloudError: string = '';
  @State private editingProvider: CloudSpeechProvider = 'openai';
  @State private apiKeyDraft: string = '';
  @State private cloudSaving: boolean = false;
  @State private openRouterModelsLoading: boolean = false;
  @State private openRouterModels: CloudSpeechModel[] = [];
  @State private openRouterQuery: string = '';
  @State private openRouterSelectedModel: string = '';
  @State private openRouterShowAll: boolean = false;
  @State private orSignInStarting: boolean = false;
  @State private orSignInState: string = '';
  @State private orSignInUrl: string = '';
  @State private orSignInStatus: OpenRouterSignInStatusValue | '' = '';
  @State private orSignInCodeDraft: string = '';
  @State private orSignInSubmitting: boolean = false;
  @State private orSignInPolling: boolean = false;
  @State private orSignInError: string = '';
  @State private orSignInNotice: string = '';
  @State private readAloudSettings: ReadAloudSettings = readAloudController.getSettings();
  @State private readAloudProviderExpanded: boolean = false;
  @State private readAloudEnvExpanded: boolean = false;
  @State private readAloudSpeedExpanded: boolean = false;
  @State private readAloudModelExpanded: boolean = false;
  @State private readAloudVoiceExpanded: boolean = false;
  @State private readAloudCatalogLoading: boolean = false;
  @State private readAloudCatalog: SpeechSynthesisCatalog | null = null;
  @State private readAloudCatalogError: string = '';

  private unsubscribePrefs: (() => void) | undefined = undefined;
  private readAloudCatalogRev: number = 0;
  private readAloudCatalogAbort: VoiceAbortController | undefined = undefined;
  private readAloudCatalogKey: string = '';
  private hostTargetRev: number = 0;
  private hostTargetKey: string = '';
  private hostRequestRev: number = 0;
  private cloudRequestRev: number = 0;
  private openRouterRequestRev: number = 0;
  private orSignInRev: number = 0;
  private orSignInAbort: VoiceAbortController | undefined = undefined;
  private orSignInPollTimer: number = -1;
  private orSignInPollInFlight: boolean = false;
  private orSignInTargetLocalId: string = '';
  private orSignInTargetEnvId: string = '';
  private pollTimer: number = -1;
  private pollingInFlight: boolean = false;
  private downloadAbort: VoiceAbortController | undefined = undefined;
  private cleanupPromptOpen: boolean = false;
  private alive: boolean = false;

  aboutToAppear(): void {
    this.alive = true;
    this.readAloudSettings = readAloudController.getSettings();
    this.syncFromStore();
    if (voicePrefsStore) {
      this.unsubscribePrefs = voicePrefsStore.subscribe(() => {
        if (!this.alive) return;
        this.syncFromStore();
      });
    }
    this.refreshSelectedHostData();
    this.refreshReadAloudCatalog(false);
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.invalidateHostTarget();
    this.resetOpenRouterSignIn(true);
    this.stopReadAloudCatalogFetch();
    if (this.unsubscribePrefs) {
      this.unsubscribePrefs();
      this.unsubscribePrefs = undefined;
    }
  }

  private grantTargetKey(grant: VoiceGrant | null): string {
    if (!grant) return '';
    return grant.destination.kind + ':' + grant.destination.localId + ':' + grant.destination.environmentId;
  }

  private invalidateHostTarget(): void {
    ++this.hostTargetRev;
    ++this.hostRequestRev;
    this.stopPolling();
    if (this.downloadAbort) {
      this.downloadAbort.abort();
      this.downloadAbort = undefined;
    }
    this.busyModelId = '';
    this.downloadingModelId = '';
    this.unloadingModel = false;
    this.updatingUnloadTimeout = false;
    this.unloadTimeoutExpanded = false;
  }

  private isHostTargetCurrent(targetRev: number, localId: string, environmentId: string): boolean {
    if (!this.alive || targetRev !== this.hostTargetRev) return false;
    const current = this.grantedEntry();
    return !!current && current.localId === localId && current.environmentId === environmentId &&
      this.audioGrant !== null && this.audioGrant.destination.kind === 'environment';
  }

  private syncFromStore(): void {
    const prevKey = this.hostTargetKey;
    if (!voicePrefsStore) {
      this.audioGrant = null;
      this.cleanupGrant = null;
      this.prefs = defaultVoicePrefs();
    } else {
      this.audioGrant = voicePrefsStore.getAudioGrant();
      this.cleanupGrant = voicePrefsStore.getCleanupGrant();
      this.prefs = voicePrefsStore.getPrefs();
    }
    this.cleanupSwitchOn = this.cleanupGrant !== null || this.cleanupPromptOpen;
    const nextKey = this.grantTargetKey(this.audioGrant);
    if (nextKey !== prevKey) {
      this.hostTargetKey = nextKey;
      this.invalidateHostTarget();
      this.hostStatus = null;
      this.hostModels = [];
      this.hostError = '';
      this.hostLoading = false;
    }
  }

  private envReactiveStamp(): string {
    return this.envStateKey + ':' + String(this.accessRevision);
  }

  private refreshSessionAccessFor(conn: T3Client | undefined): void {
    if (!conn || !conn.ready || typeof conn.refreshSessionAccess !== 'function') return;
    void conn.refreshSessionAccess().then(() => {
      if (this.alive) this.accessRevision += 1;
    }).catch(() => {});
  }

  private onEnvStateChanged(): void {
    if (!this.alive) return;
    if (this.orSignInState.length > 0 || this.orSignInStarting) {
      const cloudTarget = this.cloudTargetEntry();
      if (!cloudTarget ||
        cloudTarget.localId !== this.orSignInTargetLocalId ||
        cloudTarget.environmentId !== this.orSignInTargetEnvId ||
        !this.canManageSettings(cloudTarget)) {
        this.resetOpenRouterSignIn(true);
      }
    }
    const entry = this.grantedEntry();
    if (!entry || !this.supportsHostLocal(entry)) {
      if (this.hostStatus !== null || this.hostModels.length > 0) {
        this.stopPolling();
        this.hostStatus = null;
        this.hostModels = [];
        this.hostError = '';
        this.hostLoading = false;
        this.unloadTimeoutExpanded = false;
      }
      this.syncReadAloudCatalogOnStateChange();
      return;
    }
    if (this.subPage === '' && this.audioGrant !== null && this.audioGrant.destination.kind === 'environment' &&
      this.hostStatus === null && !this.hostLoading && this.hostError.length === 0) {
      this.refreshSelectedHostData();
    }
    this.syncReadAloudCatalogOnStateChange();
  }

  private onForegroundChanged(): void {
    if (!this.alive) return;
    if (!this.appForeground) {
      this.stopPolling();
      this.stopOpenRouterSignInPolling();
      this.stopReadAloudCatalogFetch();
      return;
    }
    const granted = this.grantedEntry();
    if (granted) this.refreshSessionAccessFor(this.clientForEntry(granted));
    if (this.subPage === 'cloud' || this.subPage === 'cloud-detail') {
      const target = this.cloudTargetEntry();
      if (target) {
        this.refreshSessionAccessFor(this.clientForEntry(target));
        if (this.subPage === 'cloud-detail' && this.editingProvider === 'openrouter' &&
          this.orSignInState.length > 0 &&
          target.localId === this.orSignInTargetLocalId &&
          target.environmentId === this.orSignInTargetEnvId) {
          this.startOpenRouterSignInPolling(this.orSignInRev, target.localId, target.environmentId, this.orSignInState);
          void this.pollOpenRouterSignInOnce(target, false);
        }
      }
    } else if (this.audioGrant !== null && this.audioGrant.destination.kind === 'environment') {
      this.refreshSelectedHostData();
    }
    this.syncReadAloudCatalogOnStateChange();
  }

  private visibleEnvironments(): EnvironmentEntry[] {
    return this.environments.filter((entry: EnvironmentEntry) => !entry.deleting && !entry.pendingBase);
  }

  private entryByLocalId(localId: string): EnvironmentEntry | undefined {
    if (!localId) return undefined;
    return this.visibleEnvironments().find((entry: EnvironmentEntry) => entry.localId === localId);
  }

  private grantedEntry(): EnvironmentEntry | undefined {
    if (!this.audioGrant) return undefined;
    const dest = this.audioGrant.destination;
    return this.visibleEnvironments().find(
      (entry: EnvironmentEntry) => entry.localId === dest.localId && entry.environmentId === dest.environmentId
    );
  }

  private clientForEntry(entry: EnvironmentEntry | undefined): T3Client | undefined {
    const _stamp = this.envReactiveStamp();
    if (_stamp.length < 0) return undefined;
    if (!entry || !entry.enabled) return undefined;
    const conn = this.connectionFor(entry.localId);
    if (!conn || !conn.ready) return undefined;
    if (conn.activeEnvironmentId() !== entry.environmentId) return undefined;
    return conn;
  }

  private supportsHostLocal(entry: EnvironmentEntry): boolean {
    const conn = this.clientForEntry(entry);
    return !!conn && conn.canScope('orchestration:operate') !== false && conn.supports('voiceTranscription');
  }

  private supportsHostCloud(entry: EnvironmentEntry): boolean {
    const conn = this.clientForEntry(entry);
    return !!conn && conn.canScope('orchestration:operate') !== false && conn.supports('cloudVoiceTranscription');
  }

  private canManageSettings(entry: EnvironmentEntry | undefined): boolean {
    const conn = this.clientForEntry(entry);
    if (!conn) return false;
    // Fail closed until settings:write is explicitly granted.
    return conn.canScope('settings:write') === true;
  }

  private environmentSubtitle(entry: EnvironmentEntry): string {
    const _stamp = this.envReactiveStamp();
    if (_stamp.length < 0) return '';
    if (!entry.enabled) return '环境已禁用';
    const conn = this.connectionFor(entry.localId);
    if (!conn || !conn.ready) return '未连接';
    if (conn.activeEnvironmentId() !== entry.environmentId) return '环境身份校验中';
    if (conn.canScope('orchestration:operate') === false) return '缺少操作权限（orchestration:operate）';
    const localOk = conn.supports('voiceTranscription');
    const cloudOk = conn.supports('cloudVoiceTranscription');
    if (localOk && cloudOk) return '已连接 · 支持宿主机本地模型与云端转写';
    if (localOk) return '已连接 · 支持宿主机本地模型';
    if (cloudOk) return '已连接 · 仅支持云端转写';
    return '当前服务端版本暂不支持语音转写';
  }

  private isEntryGranted(entry: EnvironmentEntry): boolean {
    if (!this.audioGrant) return false;
    return this.audioGrant.destination.localId === entry.localId &&
      this.audioGrant.destination.environmentId === entry.environmentId;
  }

  private async chooseOnDevice(): Promise<void> {
    if (!voicePrefsStore) return;
    this.error = '';
    this.notice = '';
    this.hostTargetKey = '';
    this.invalidateHostTarget();
    try {
      await voicePrefsStore.setAudioDestination(null);
      this.hostStatus = null;
      this.hostModels = [];
      this.hostError = '';
      this.notice = '已切回本机（端侧离线）';
    } catch (err) {
      this.error = err instanceof Error ? err.message : '保存转写位置失败';
    }
  }

  private confirmAndSelectHost(entry: EnvironmentEntry): void {
    const dest = this.audioGrant ? this.audioGrant.destination : null;
    if (dest && dest.kind === 'environment' && dest.localId === entry.localId &&
      dest.environmentId === entry.environmentId) {
      return;
    }
    const alreadyAuthorizedHost = dest !== null &&
      dest.localId === entry.localId &&
      dest.environmentId === entry.environmentId;
    if (alreadyAuthorizedHost) {
      void this.applyEnvironmentDestination(entry);
      return;
    }
    AlertDialog.show({
      title: '将语音发送至「' + entry.label + '」？',
      message: '录音将通过加密通道发送至已配对宿主机「' + entry.label + '」进行语音转写，不经开发者后台，结果仅写入草稿、永不自动发送。您可随时切回「本机（端侧离线）」。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '使用此环境',
        action: () => { void this.applyEnvironmentDestination(entry); }
      }
    });
  }

  private async applyEnvironmentDestination(entry: EnvironmentEntry): Promise<void> {
    if (!voicePrefsStore) return;
    const currentDest = this.audioGrant ? this.audioGrant.destination : null;
    if (currentDest && currentDest.kind === 'environment' &&
      currentDest.localId === entry.localId &&
      currentDest.environmentId === entry.environmentId) {
      this.refreshSelectedHostData();
      return;
    }
    this.error = '';
    this.notice = '';
    this.invalidateHostTarget();
    try {
      const dest: VoiceEnvironmentDestination = {
        kind: 'environment',
        localId: entry.localId,
        environmentId: entry.environmentId
      };
      await voicePrefsStore.setAudioDestination(dest);
      this.notice = '已切换至宿主机「' + entry.label + '」';
      this.refreshSelectedHostData();
    } catch (err) {
      this.error = err instanceof Error ? err.message : '保存转写目标失败';
    }
  }

  private refreshSelectedHostData(): void {
    this.stopPolling();
    const nextKey = this.grantTargetKey(this.audioGrant);
    if (nextKey !== this.hostTargetKey) {
      this.hostTargetKey = nextKey;
      this.invalidateHostTarget();
    }
    const targetRev = this.hostTargetRev;
    const rev = ++this.hostRequestRev;
    const entry = this.grantedEntry();
    const conn = this.clientForEntry(entry);
    if (!entry || !conn || !conn.supports('voiceTranscription') ||
      !this.audioGrant || this.audioGrant.destination.kind !== 'environment') {
      this.hostStatus = null;
      this.hostModels = [];
      this.hostError = '';
      this.hostLoading = false;
      return;
    }
    this.refreshSessionAccessFor(conn);
    this.hostLoading = true;
    this.hostError = '';
    void this.loadHostData(conn, targetRev, rev, entry.localId, entry.environmentId);
  }

  private async loadHostData(
    conn: T3Client,
    targetRev: number,
    rev: number,
    localId: string,
    environmentId: string
  ): Promise<void> {
    const statusPromise = fetchVoiceStatus(conn);
    const modelsPromise = fetchVoiceModels(conn, false);
    void modelsPromise.catch(() => {});
    try {
      const status = await statusPromise;
      const models = await modelsPromise;
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId) || rev !== this.hostRequestRev) return;
      this.hostStatus = status;
      this.hostModels = models.models;
      this.hostLoading = false;
      this.hostError = '';
      this.syncPollingFromModels(models.models);
    } catch (err) {
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId) || rev !== this.hostRequestRev) return;
      this.hostLoading = false;
      this.hostError = err instanceof EnvironmentHttpError
        ? err.message
        : (err instanceof Error && err.message ? err.message : '无法读取宿主机语音状态');
    }
  }

  private syncPollingFromModels(models: EnvironmentSpeechModel[]): void {
    const activeDownload = models.find(
      (item: EnvironmentSpeechModel) => item.state === 'downloading' || item.state === 'verifying'
    );
    if (activeDownload) {
      this.downloadingModelId = activeDownload.id;
      this.startPolling();
    } else if (!this.downloadAbort) {
      this.downloadingModelId = '';
      this.stopPolling();
    }
  }

  private startPolling(): void {
    if (this.pollTimer >= 0) return;
    this.pollTimer = setInterval(() => {
      if (!this.alive || this.pollingInFlight) return;
      const entry = this.grantedEntry();
      const conn = this.clientForEntry(entry);
      if (!entry || !conn || !this.audioGrant || this.audioGrant.destination.kind !== 'environment') {
        this.stopPolling();
        return;
      }
      const targetRev = this.hostTargetRev;
      const pollRev = this.hostRequestRev;
      const localId = entry.localId;
      const environmentId = entry.environmentId;
      this.pollingInFlight = true;
      void fetchVoiceModels(conn, false).then((res) => {
        if (!this.isHostTargetCurrent(targetRev, localId, environmentId) || pollRev !== this.hostRequestRev) return;
        this.hostModels = res.models;
        const stillDownloading = res.models.some(
          (item: EnvironmentSpeechModel) => item.state === 'downloading' || item.state === 'verifying'
        );
        if (!stillDownloading && !this.downloadAbort) {
          this.downloadingModelId = '';
          this.stopPolling();
          this.refreshSelectedHostData();
        }
      }).catch(() => {}).finally(() => {
        if (targetRev === this.hostTargetRev && pollRev === this.hostRequestRev) {
          this.pollingInFlight = false;
        }
      });
    }, MODEL_POLL_INTERVAL_MS) as number;
  }

  private stopPolling(): void {
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer);
      this.pollTimer = -1;
    }
    this.pollingInFlight = false;
  }

  private async selectHostModel(model: EnvironmentSpeechModel): Promise<void> {
    const entry = this.grantedEntry();
    const conn = this.clientForEntry(entry);
    if (!entry || !conn || !this.canManageSettings(entry) || this.busyModelId.length > 0) return;
    const targetRev = this.hostTargetRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    this.busyModelId = model.id;
    this.hostError = '';
    this.notice = '';
    try {
      const result = await selectVoiceModel(conn, model.id);
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostModels = result.models;
      this.notice = '已切换宿主机模型：' + model.name;
      this.refreshSelectedHostData();
    } catch (err) {
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostError = err instanceof Error ? err.message : '切换模型失败';
    } finally {
      if (this.alive && targetRev === this.hostTargetRev) this.busyModelId = '';
    }
  }

  private async startHostModelDownload(model: EnvironmentSpeechModel): Promise<void> {
    const entry = this.grantedEntry();
    const conn = this.clientForEntry(entry);
    if (!entry || !conn || !this.canManageSettings(entry) || this.downloadingModelId.length > 0) return;
    if (this.downloadAbort) {
      this.downloadAbort.abort();
      this.downloadAbort = undefined;
    }
    const targetRev = this.hostTargetRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    const abort = new VoiceAbortController();
    this.downloadAbort = abort;
    this.downloadingModelId = model.id;
    this.hostError = '';
    this.notice = '正在宿主机下载模型「' + model.name + '」…';
    this.startPolling();
    try {
      const downloaded = await downloadVoiceModel(conn, model.id, abort.signal);
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      if (this.downloadAbort === abort) this.downloadAbort = undefined;
      this.hostModels = downloaded.models;
      const outcome = getSpeechModelDownloadOutcome(downloaded, model.id);
      if (outcome === 'needs-selection') {
        const selected = await selectVoiceModel(conn, model.id);
        if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
        this.hostModels = selected.models;
        this.notice = '模型下载并启用完成：' + model.name;
      } else if (outcome === 'already-selected') {
        this.notice = '模型已安装并启用：' + model.name;
      } else {
        this.notice = '模型下载未完成或已取消';
      }
      this.downloadingModelId = '';
      this.stopPolling();
      this.refreshSelectedHostData();
    } catch (err) {
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      if (this.downloadAbort === abort) this.downloadAbort = undefined;
      this.downloadingModelId = '';
      this.stopPolling();
      if (err instanceof VoiceCancelledError) {
        this.notice = '已取消模型下载';
        return;
      }
      this.hostError = err instanceof Error ? err.message : '模型下载失败，请检查宿主机网络与空间';
      this.refreshSelectedHostData();
    }
  }

  private async cancelHostModelDownload(modelId: string): Promise<void> {
    const entry = this.grantedEntry();
    const conn = this.clientForEntry(entry);
    if (!entry || !conn || !this.canManageSettings(entry)) return;
    const targetRev = this.hostTargetRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    if (this.downloadAbort) {
      this.downloadAbort.abort();
      this.downloadAbort = undefined;
    }
    this.stopPolling();
    this.hostError = '';
    try {
      const res = await cancelVoiceModelDownload(conn, modelId);
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostModels = res.models;
      this.downloadingModelId = '';
      this.notice = '已取消模型下载';
    } catch (err) {
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostError = err instanceof Error ? err.message : '取消下载失败';
    }
  }

  private canUnloadHostModel(entry: EnvironmentEntry): boolean {
    return this.hostStatus !== null &&
      this.hostStatus.supported &&
      this.hostStatus.modelLoadState === 'loaded' &&
      this.canManageSettings(entry) &&
      !this.unloadingModel &&
      !this.updatingUnloadTimeout;
  }

  private async executeUnloadHostModel(entry: EnvironmentEntry): Promise<void> {
    const conn = this.clientForEntry(entry);
    if (!conn || !this.canUnloadHostModel(entry)) return;
    const targetRev = this.hostTargetRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    this.unloadingModel = true;
    this.hostError = '';
    this.notice = '';
    try {
      const updated = await unloadVoiceModel(conn);
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostStatus = updated;
      this.notice = '已卸载宿主机语音模型';
    } catch (err) {
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostError = err instanceof EnvironmentHttpError
        ? err.message
        : (err instanceof Error && err.message ? err.message : '卸载语音模型失败');
    } finally {
      if (this.alive && targetRev === this.hostTargetRev) this.unloadingModel = false;
    }
  }

  private async executeSetUnloadTimeout(entry: EnvironmentEntry, timeout: SpeechModelUnloadTimeout): Promise<void> {
    const conn = this.clientForEntry(entry);
    if (!conn || !this.canManageSettings(entry) || this.updatingUnloadTimeout) return;
    if (this.hostStatus && this.hostStatus.modelUnloadTimeout === timeout) {
      this.unloadTimeoutExpanded = false;
      return;
    }
    const targetRev = this.hostTargetRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    this.updatingUnloadTimeout = true;
    this.hostError = '';
    this.notice = '';
    try {
      const updated = await setVoiceModelUnloadTimeout(conn, timeout);
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostStatus = updated;
      this.unloadTimeoutExpanded = false;
      this.notice = '已更新模型自动卸载策略：' + speechModelUnloadTimeoutLabel(updated.modelUnloadTimeout);
    } catch (err) {
      if (!this.isHostTargetCurrent(targetRev, localId, environmentId)) return;
      this.hostError = err instanceof EnvironmentHttpError
        ? err.message
        : (err instanceof Error && err.message ? err.message : '更新自动卸载策略失败');
    } finally {
      if (this.alive && targetRev === this.hostTargetRev) this.updatingUnloadTimeout = false;
    }
  }

  private modelSubtitle(model: EnvironmentSpeechModel): string {
    const parts: string[] = [];
    const sizeText = formatSpeechModelSize(model.size);
    if (sizeText) parts.push(sizeText);
    if (model.recommended) parts.push('推荐');
    if (model.supportsStreaming) parts.push('流式');
    if (model.state === 'installed') {
      parts.push(model.active ? '当前使用中' : '已安装');
    } else if (model.state === 'downloading') {
      const pct = model.size > 0 && model.downloaded !== undefined
        ? Math.min(100, Math.round((model.downloaded / model.size) * 100))
        : 0;
      parts.push('下载中 ' + String(pct) + '%');
    } else if (model.state === 'verifying') {
      parts.push('校验中…');
    } else {
      parts.push('未安装');
    }
    return parts.join(' · ');
  }

  private async toggleStreaming(nextValue: boolean): Promise<void> {
    if (!voicePrefsStore) return;
    this.error = '';
    try {
      await voicePrefsStore.updatePrefs({ streamingEnabled: nextValue });
    } catch (err) {
      this.error = err instanceof Error ? err.message : '保存流式设置失败';
    }
  }

  private toggleCleanup(nextValue: boolean): void {
    if (!voicePrefsStore) return;
    if (!nextValue) {
      this.cleanupPromptOpen = false;
      this.cleanupSwitchOn = false;
      void voicePrefsStore.setCleanupEnabled(false).then(() => {
        if (this.alive) this.notice = '已关闭文本润色';
      }).catch((err: Error) => {
        if (this.alive) {
          this.cleanupSwitchOn = this.cleanupGrant !== null;
          this.error = err.message || '关闭润色失败';
        }
      });
      return;
    }
    if (this.cleanupGrant !== null) {
      this.cleanupSwitchOn = true;
      return;
    }
    if (this.cleanupPromptOpen) return;
    this.cleanupPromptOpen = true;
    this.cleanupSwitchOn = true;
    const dismissCancel = (): void => {
      this.cleanupPromptOpen = false;
      if (this.alive) this.cleanupSwitchOn = this.cleanupGrant !== null;
    };
    AlertDialog.show({
      title: '开启语音文本润色？',
      message: '语音转写完成后，将把转写文本及光标前后最多 1024 字符的草稿上下文发往「当前草稿所属的已配对环境」配置的文本生成模型进行标点与口语整理。每次润色可跳过，失败自动回退原文，永不自动发送。',
      cancel: dismissCancel,
      primaryButton: { value: '取消', action: dismissCancel },
      secondaryButton: {
        value: '开启润色',
        action: () => {
          this.cleanupPromptOpen = false;
          void voicePrefsStore?.setCleanupEnabled(true).then(() => {
            if (this.alive) {
              this.cleanupSwitchOn = true;
              this.notice = '已开启文本润色（独立授权已生效）';
            }
          }).catch((err: Error) => {
            if (this.alive) {
              this.cleanupSwitchOn = this.cleanupGrant !== null;
              this.error = err.message || '开启润色失败';
            }
          });
        }
      }
    });
  }

  private cleanupReadinessHint(): string {
    const activeEntry = this.entryByLocalId(this.activeLocalId);
    const activeClient = this.clientForEntry(activeEntry);
    if (!activeEntry || !activeClient) {
      return '润色在草稿所属的已配对环境执行；当前未连接活跃环境，将在草稿环境可用时生效。';
    }
    const voiceCap = activeClient.supports('voiceTranscription') || activeClient.supports('cloudVoiceTranscription');
    if (!voiceCap) {
      return '当前环境「' + activeEntry.label + '」版本暂不支持文本润色接口，转写时将自动跳过润色。';
    }
    if (!activeClient.hasConfiguredTextGenerationModel()) {
      return '当前环境「' + activeEntry.label + '」尚未配置可用的文本生成模型，转写时将自动跳过润色。';
    }
    return '当前环境「' + activeEntry.label + '」已具备文本生成模型，转写后将自动整理标点与口语停顿。';
  }

  private openCloudProviders(entry: EnvironmentEntry): void {
    this.resetOpenRouterSignIn(true);
    this.cloudTargetLocalId = entry.localId;
    this.subPage = 'cloud';
    this.cloudError = '';
    this.notice = '';
    this.loadCloudKeys(entry);
  }

  private cloudTargetEntry(): EnvironmentEntry | undefined {
    return this.entryByLocalId(this.cloudTargetLocalId);
  }

  private loadCloudKeys(entry: EnvironmentEntry): void {
    const conn = this.clientForEntry(entry);
    if (!conn || !conn.supports('cloudVoiceTranscription')) {
      this.cloudKeys = null;
      this.cloudKeysLoading = false;
      this.cloudError = '目标环境未连接或不支持云端转写';
      return;
    }
    this.refreshSessionAccessFor(conn);
    const rev = ++this.cloudRequestRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    this.cloudKeysLoading = true;
    this.cloudError = '';
    void fetchCloudSpeechKeys(conn).then((keys: CloudSpeechKeys) => {
      const current = this.cloudTargetEntry();
      if (!this.alive || rev !== this.cloudRequestRev ||
        !current || current.localId !== localId || current.environmentId !== environmentId) {
        return;
      }
      this.cloudKeys = keys;
      this.cloudKeysLoading = false;
    }).catch((err: Error) => {
      const current = this.cloudTargetEntry();
      if (!this.alive || rev !== this.cloudRequestRev ||
        !current || current.localId !== localId || current.environmentId !== environmentId) {
        return;
      }
      this.cloudKeysLoading = false;
      this.cloudError = err instanceof Error ? err.message : '无法加载云端 API Key 状态';
    });
  }

  private cloudKeyPresent(provider: CloudSpeechProvider): boolean | undefined {
    if (!this.cloudKeys) return undefined;
    if (provider === 'openai') return this.cloudKeys.openai;
    if (provider === 'xai') return this.cloudKeys.xai;
    if (provider === 'openrouter') return this.cloudKeys.openrouter;
    return this.cloudKeys.elevenlabs;
  }

  private stopOpenRouterSignInPolling(): void {
    if (this.orSignInPollTimer >= 0) {
      clearInterval(this.orSignInPollTimer);
      this.orSignInPollTimer = -1;
    }
    this.orSignInPollInFlight = false;
  }

  private resetOpenRouterSignIn(clearNotice: boolean = true): void {
    ++this.orSignInRev;
    this.stopOpenRouterSignInPolling();
    if (this.orSignInAbort) {
      this.orSignInAbort.abort();
      this.orSignInAbort = undefined;
    }
    this.orSignInStarting = false;
    this.orSignInState = '';
    this.orSignInUrl = '';
    this.orSignInStatus = '';
    this.orSignInCodeDraft = '';
    this.orSignInSubmitting = false;
    this.orSignInPolling = false;
    this.orSignInError = '';
    this.orSignInTargetLocalId = '';
    this.orSignInTargetEnvId = '';
    if (clearNotice) {
      this.orSignInNotice = '';
    }
  }

  private isOpenRouterSignInCurrent(rev: number, localId: string, environmentId: string): boolean {
    if (!this.alive || rev !== this.orSignInRev) return false;
    if (this.subPage !== 'cloud-detail' || this.editingProvider !== 'openrouter') return false;
    const current = this.cloudTargetEntry();
    return !!current && current.localId === localId && current.environmentId === environmentId;
  }

  private async startOpenRouterOAuth(entry: EnvironmentEntry): Promise<void> {
    const conn = this.clientForEntry(entry);
    if (!conn || !this.canManageSettings(entry) || this.orSignInStarting || this.cloudSaving) return;
    this.resetOpenRouterSignIn(true);
    const rev = ++this.orSignInRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    const abort = new VoiceAbortController();
    this.orSignInAbort = abort;
    this.orSignInTargetLocalId = localId;
    this.orSignInTargetEnvId = environmentId;
    this.orSignInStarting = true;
    this.orSignInError = '';
    this.orSignInNotice = '';
    try {
      const signIn = await startOpenRouterSignIn(conn, null, abort.signal);
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      this.orSignInState = signIn.state;
      this.orSignInUrl = signIn.authorizationUrl;
      this.orSignInStatus = 'pending';
      this.orSignInNotice = '已生成 OpenRouter 授权链接，请打开或复制链接完成登录，并将页面显示的授权码粘贴到下方。';
      this.startOpenRouterSignInPolling(rev, localId, environmentId, signIn.state);
    } catch (err) {
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      if (err instanceof VoiceCancelledError) return;
      this.orSignInError = err instanceof EnvironmentHttpError
        ? err.message
        : (err instanceof Error && err.message ? err.message : '发起 OpenRouter 登录失败');
    } finally {
      if (this.alive && rev === this.orSignInRev) {
        this.orSignInStarting = false;
      }
    }
  }

  private startOpenRouterSignInPolling(
    rev: number,
    localId: string,
    environmentId: string,
    state: string
  ): void {
    this.stopOpenRouterSignInPolling();
    if (!this.appForeground || !state) return;
    this.orSignInPollTimer = setInterval(() => {
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId) || this.orSignInPollInFlight) {
        if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) {
          this.stopOpenRouterSignInPolling();
        }
        return;
      }
      const target = this.cloudTargetEntry();
      if (!target) {
        this.stopOpenRouterSignInPolling();
        return;
      }
      void this.pollOpenRouterSignInOnce(target, false);
    }, OPENROUTER_SIGNIN_POLL_INTERVAL_MS) as number;
  }

  private async pollOpenRouterSignInOnce(entry: EnvironmentEntry, manual: boolean): Promise<void> {
    const conn = this.clientForEntry(entry);
    if (!conn || !this.orSignInState || this.orSignInPollInFlight) return;
    const rev = this.orSignInRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    const state = this.orSignInState;
    const signal = this.orSignInAbort ? this.orSignInAbort.signal : undefined;
    this.orSignInPollInFlight = true;
    if (manual) {
      this.orSignInPolling = true;
      this.orSignInError = '';
    }
    try {
      const status = await pollOpenRouterSignInStatus(conn, state, signal);
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      this.orSignInStatus = status.status;
      if (status.status === 'signed-in') {
        this.resetOpenRouterSignIn(false);
        this.orSignInNotice = 'OpenRouter 登录已完成，API Key 已保存到宿主机。';
        this.loadCloudKeys(entry);
        this.loadOpenRouterModels(entry);
      } else if (status.status === 'expired' || status.status === 'rejected') {
        const msg = formatOpenRouterSignInError(status.status);
        this.resetOpenRouterSignIn(true);
        this.orSignInError = msg;
      } else if (status.status === 'unavailable') {
        this.stopOpenRouterSignInPolling();
        this.orSignInError = formatOpenRouterSignInError('unavailable');
      } else if (manual) {
        this.orSignInNotice = '仍在等待 OpenRouter 授权完成，完成后可粘贴授权码或再次检查状态。';
      }
    } catch (err) {
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      if (err instanceof VoiceCancelledError) return;
      if (manual) {
        this.orSignInError = err instanceof EnvironmentHttpError
          ? err.message
          : (err instanceof Error && err.message ? err.message : '检查 OpenRouter 登录状态失败');
      }
    } finally {
      this.orSignInPollInFlight = false;
      if (this.alive && rev === this.orSignInRev) {
        this.orSignInPolling = false;
      }
    }
  }

  private async openOpenRouterAuthUrl(): Promise<void> {
    if (!this.orSignInUrl || !/^https?:\/\//i.test(this.orSignInUrl)) return;
    try {
      await (this.getUIContext().getHostContext() as common.UIAbilityContext).openLink(this.orSignInUrl);
    } catch (_) {
      if (this.alive) {
        this.orSignInError = '无法直接打开浏览器，请复制授权链接后手动访问。';
      }
    }
  }

  private async copyOpenRouterAuthUrl(): Promise<void> {
    if (!this.orSignInUrl) return;
    try {
      const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, this.orSignInUrl);
      await pasteboard.getSystemPasteboard().setData(data);
      if (this.alive) {
        this.orSignInError = '';
        this.orSignInNotice = '已复制 OpenRouter 授权链接';
      }
    } catch (_) {
      if (this.alive) {
        this.orSignInError = '复制授权链接失败，请手动长按复制';
      }
    }
  }

  private async pasteOpenRouterCode(): Promise<void> {
    if (!this.orSignInState || this.orSignInSubmitting) return;
    const rev = this.orSignInRev;
    const localId = this.orSignInTargetLocalId;
    const environmentId = this.orSignInTargetEnvId;
    try {
      const data = await pasteboard.getSystemPasteboard().getData();
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      const plain = await data.getPrimaryText();
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      const trimmed = (plain || '').trim();
      if (!trimmed) {
        this.orSignInError = '剪贴板暂无可粘贴的授权码';
        return;
      }
      if (trimmed.length > OPENROUTER_CODE_MAX_LENGTH) {
        this.orSignInError = '剪贴板内容超过授权码长度上限（4096 字符）';
        return;
      }
      this.orSignInError = '';
      this.orSignInCodeDraft = trimmed;
    } catch (_) {
      if (this.isOpenRouterSignInCurrent(rev, localId, environmentId)) {
        this.orSignInError = '无法读取剪贴板，请手动粘贴授权码';
      }
    }
  }

  private async submitOpenRouterCode(entry: EnvironmentEntry): Promise<void> {
    const conn = this.clientForEntry(entry);
    const trimmedCode = this.orSignInCodeDraft.trim();
    if (!conn || !this.canManageSettings(entry) || !this.orSignInState || this.orSignInSubmitting) return;
    if (trimmedCode.length === 0 || trimmedCode.length > OPENROUTER_CODE_MAX_LENGTH) {
      this.orSignInError = '请输入有效的 OpenRouter 授权码';
      return;
    }
    const rev = this.orSignInRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    const state = this.orSignInState;
    const signal = this.orSignInAbort ? this.orSignInAbort.signal : undefined;
    this.orSignInSubmitting = true;
    this.orSignInError = '';
    try {
      await submitOpenRouterSignInCode(conn, state, trimmedCode, signal);
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      this.resetOpenRouterSignIn(false);
      this.orSignInNotice = 'OpenRouter 登录成功，API Key 已保存到宿主机。';
      this.loadCloudKeys(entry);
      this.loadOpenRouterModels(entry);
    } catch (err) {
      if (!this.isOpenRouterSignInCurrent(rev, localId, environmentId)) return;
      if (err instanceof VoiceCancelledError) return;
      if (err instanceof EnvironmentHttpError && err.tag === 'OpenRouterSignInError' &&
        (err.reason === 'expired' || err.reason === 'rejected')) {
        const msg = err.message;
        this.resetOpenRouterSignIn(true);
        this.orSignInError = msg;
        return;
      }
      this.orSignInError = err instanceof EnvironmentHttpError
        ? err.message
        : (err instanceof Error && err.message ? err.message : '提交 OpenRouter 授权码失败');
    } finally {
      if (this.alive && rev === this.orSignInRev) {
        this.orSignInSubmitting = false;
      }
    }
  }

  private openCloudProviderDetail(provider: CloudSpeechProvider): void {
    const entry = this.cloudTargetEntry();
    if (!entry) return;
    this.resetOpenRouterSignIn(true);
    this.editingProvider = provider;
    this.apiKeyDraft = '';
    this.cloudError = '';
    this.openRouterQuery = '';
    this.openRouterShowAll = false;
    const existingDest = this.audioGrant ? this.audioGrant.destination : null;
    this.openRouterSelectedModel = existingDest && existingDest.kind === 'cloud' &&
      existingDest.localId === entry.localId &&
      existingDest.environmentId === entry.environmentId &&
      existingDest.provider === provider &&
      existingDest.model
      ? existingDest.model
      : '';
    this.subPage = 'cloud-detail';
    if (provider === 'openrouter') {
      this.loadOpenRouterModels(entry);
    }
  }

  private loadOpenRouterModels(entry: EnvironmentEntry): void {
    const conn = this.clientForEntry(entry);
    if (!conn) return;
    const rev = ++this.openRouterRequestRev;
    const localId = entry.localId;
    const environmentId = entry.environmentId;
    this.openRouterModelsLoading = true;
    this.cloudError = '';
    void fetchCloudSpeechModels(conn).then((models: CloudSpeechModel[]) => {
      const current = this.cloudTargetEntry();
      if (!this.alive || rev !== this.openRouterRequestRev ||
        !current || current.localId !== localId || current.environmentId !== environmentId) {
        return;
      }
      this.openRouterModels = models;
      this.openRouterModelsLoading = false;
    }).catch((err: Error) => {
      const current = this.cloudTargetEntry();
      if (!this.alive || rev !== this.openRouterRequestRev ||
        !current || current.localId !== localId || current.environmentId !== environmentId) {
        return;
      }
      this.openRouterModelsLoading = false;
      this.cloudError = err instanceof Error ? err.message : '无法加载 OpenRouter 转写模型列表';
    });
  }

  private filteredOpenRouterModels(): CloudSpeechModel[] {
    const needle = this.openRouterQuery.trim().toLowerCase();
    if (!needle) return this.openRouterModels;
    return this.openRouterModels.filter((item: CloudSpeechModel) =>
      item.name.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle)
    );
  }

  private isCloudProviderActive(entry: EnvironmentEntry, provider: CloudSpeechProvider): boolean {
    const dest = this.audioGrant ? this.audioGrant.destination : null;
    if (!dest || dest.kind !== 'cloud') return false;
    return dest.localId === entry.localId &&
      dest.environmentId === entry.environmentId &&
      dest.provider === provider;
  }

  private canSubmitCloudConfig(entry: EnvironmentEntry): boolean {
    if (this.cloudSaving) return false;
    const provider = this.editingProvider;
    const canManage = this.canManageSettings(entry);
    const trimmedKey = this.apiKeyDraft.trim();
    const hasNewValidKey = trimmedKey.length > 0 && isValidCloudSpeechApiKey(trimmedKey);
    if (provider === 'elevenlabs') {
      return canManage && hasNewValidKey;
    }
    const keySaved = this.cloudKeyPresent(provider) === true;
    if (trimmedKey.length > 0 && (!canManage || !hasNewValidKey)) return false;
    if (!keySaved && !hasNewValidKey) return false;
    if (provider === 'openrouter') {
      const modelId = this.openRouterSelectedModel.trim();
      if (!isValidCloudSpeechModelId(modelId)) return false;
      if (this.openRouterModels.length > 0 &&
        !this.openRouterModels.some((item: CloudSpeechModel) => item.id === modelId)) {
        return false;
      }
    }
    return true;
  }

  private confirmAndSaveCloudConfig(entry: EnvironmentEntry): void {
    if (!this.canSubmitCloudConfig(entry)) return;
    const provider = this.editingProvider;
    if (provider === 'elevenlabs') {
      void this.executeSaveCloudConfig(entry);
      return;
    }
    const label = cloudSpeechLabel(provider);
    AlertDialog.show({
      title: '使用 ' + label + ' 进行语音转写？',
      message: cloudSpeechDisclosureText(provider, entry.label),
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '确认使用',
        action: () => { void this.executeSaveCloudConfig(entry); }
      }
    });
  }

  private async executeSaveCloudConfig(entry: EnvironmentEntry): Promise<void> {
    const conn = this.clientForEntry(entry);
    if (!conn || this.cloudSaving) return;
    const provider = this.editingProvider;
    if (provider !== 'elevenlabs' && !voicePrefsStore) return;
    const trimmedKey = this.apiKeyDraft.trim();
    const canManage = this.canManageSettings(entry);
    this.cloudSaving = true;
    this.cloudError = '';
    try {
      if (trimmedKey.length > 0) {
        if (!canManage) throw new Error('当前连接缺少 settings:write 权限，无法保存 API Key');
        if (!isValidCloudSpeechApiKey(trimmedKey)) throw new Error('API Key 格式无效');
        await setCloudSpeechKey(conn, provider, trimmedKey);
        if (!this.alive) return;
      }
      if (provider === 'elevenlabs') {
        this.apiKeyDraft = '';
        this.notice = '已保存 ElevenLabs 朗读（TTS）API Key';
        this.loadCloudKeys(entry);
        this.subPage = 'cloud';
        return;
      }
      let dest: VoiceCloudDestination;
      if (provider === 'openrouter') {
        dest = {
          kind: 'cloud',
          localId: entry.localId,
          environmentId: entry.environmentId,
          provider,
          model: this.openRouterSelectedModel.trim()
        };
      } else {
        dest = {
          kind: 'cloud',
          localId: entry.localId,
          environmentId: entry.environmentId,
          provider
        };
      }
      await voicePrefsStore!.setAudioDestination(dest);
      if (!this.alive) return;
      this.apiKeyDraft = '';
      this.resetOpenRouterSignIn(true);
      this.notice = '已启用云端转写：' + cloudSpeechLabel(provider);
      this.subPage = '';
    } catch (err) {
      if (!this.alive) return;
      this.cloudError = err instanceof Error ? err.message : '保存云端语音配置失败';
    } finally {
      if (this.alive) this.cloudSaving = false;
    }
  }

  private confirmRemoveCloudKey(entry: EnvironmentEntry): void {
    const provider = this.editingProvider;
    const providerName = cloudSpeechProviderName(provider);
    const removeMessage = provider === 'elevenlabs'
      ? '将从宿主机「' + entry.label + '」移除 ElevenLabs API Key，使用 ElevenLabs 的朗读（TTS）功能将失效。'
      : '将从宿主机「' + entry.label + '」移除该 API Key，所有使用它的语音转写都将失效。';
    AlertDialog.show({
      title: '移除 ' + providerName + ' API Key？',
      message: removeMessage,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '移除 Key',
        fontColor: $r('app.color.danger'),
        action: () => { void this.executeRemoveCloudKey(entry, provider); }
      }
    });
  }

  private async executeRemoveCloudKey(entry: EnvironmentEntry, provider: CloudSpeechProvider): Promise<void> {
    const conn = this.clientForEntry(entry);
    if (!conn || !this.canManageSettings(entry) || this.cloudSaving) return;
    this.cloudSaving = true;
    this.cloudError = '';
    try {
      await setCloudSpeechKey(conn, provider, null);
      if (!this.alive) return;
      this.apiKeyDraft = '';
      this.notice = '已从「' + entry.label + '」移除 ' + cloudSpeechProviderName(provider) + ' API Key';
      this.loadCloudKeys(entry);
      this.subPage = 'cloud';
    } catch (err) {
      if (!this.alive) return;
      this.cloudError = err instanceof Error ? err.message : '移除 API Key 失败';
    } finally {
      if (this.alive) this.cloudSaving = false;
    }
  }

  private activeCloudSummary(entry: EnvironmentEntry): string {
    const dest = this.audioGrant ? this.audioGrant.destination : null;
    if (dest && dest.kind === 'cloud' &&
      dest.localId === entry.localId &&
      dest.environmentId === entry.environmentId) {
      const label = cloudSpeechLabel(dest.provider);
      return dest.provider === 'openrouter' && dest.model
        ? label + ' · ' + dest.model
        : label;
    }
    return '配置 API Key';
  }

  private hostStatusSubtitle(): string {
    if (this.hostLoading) return '正在读取宿主机语音状态…';
    if (this.hostError) return this.hostError;
    if (!this.hostStatus) return '点击查看或配置宿主机本地语音模型';
    if (!this.hostStatus.supported) return this.hostStatus.reason;
    if (this.hostStatus.state === 'missing-model') return '尚未安装语音模型，请在下方列表下载';
    return '已就绪 · ' + (this.hostStatus.model || this.hostStatus.modelId);
  }

  private handleBack(): void {
    if (this.subPage === 'cloud-detail') {
      this.resetOpenRouterSignIn(true);
      this.subPage = 'cloud';
      this.cloudError = '';
      return;
    }
    if (this.subPage === 'cloud') {
      this.resetOpenRouterSignIn(true);
      this.subPage = '';
      this.cloudError = '';
      if (isSpeechSynthesisProvider(this.readAloudSettings.provider) &&
        (this.readAloudCatalog === null || this.readAloudCatalogError.length > 0)) {
        this.refreshReadAloudCatalog(true);
      }
      return;
    }
    this.onBack();
  }

  private topBarTitle(): string {
    if (this.subPage === 'cloud-detail') {
      return this.editingProvider === 'elevenlabs' ? 'ElevenLabs（朗读 TTS）' : cloudSpeechLabel(this.editingProvider);
    }
    if (this.subPage === 'cloud') return '云端语音与 API Key';
    return '语音输入';
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: this.topBarTitle(),
        showBack: true,
        backLabel: this.subPage ? '返回' : '返回设置',
        onBack: () => this.handleBack()
      })
      Scroll() {
        Column({ space: 0 }) {
          if (this.notice.length > 0) {
            Text(this.notice)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs, bottom: Space.xxs })
              .width('100%')
          }
          if (this.error.length > 0) {
            Text(this.error)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs, bottom: Space.xxs })
              .width('100%')
          }

          if (this.subPage === 'cloud') {
            this.CloudProviderListView()
          } else if (this.subPage === 'cloud-detail') {
            this.CloudProviderDetailView()
          } else {
            this.MainVoiceView()
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: 28 })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }
    .width('100%')
    .height('100%')
    .foregroundColor($r('app.color.ink'))
    .backgroundColor($r('app.color.group'))
  }

  @Builder
  MainVoiceView() {
    GroupCard({
      title: '转写位置',
      footnote: '默认在本机离线识别，音频不离开本机。选择宿主机后若环境离线，不会静默切回端侧，避免与您的预期不符。'
    }) {
      FormRow({
        kind: 'choice',
        label: '本机（端侧离线）',
        subtitle: '使用系统离线中文识别（单次最长 60 秒），音频不离开本机',
        checked: this.audioGrant === null,
        isFirst: true,
        onTap: () => { void this.chooseOnDevice(); }
      })
      ForEach(this.visibleEnvironments(), (entry: EnvironmentEntry) => {
        FormRow({
          kind: 'choice',
          label: entry.label,
          subtitle: this.environmentSubtitle(entry),
          checked: this.isEntryGranted(entry),
          disabled: !this.supportsHostLocal(entry) && !this.supportsHostCloud(entry),
          onTap: () => {
            if (this.supportsHostLocal(entry)) {
              this.confirmAndSelectHost(entry);
            } else if (this.supportsHostCloud(entry)) {
              this.openCloudProviders(entry);
            }
          }
        })
      }, (entry: EnvironmentEntry) => entry.localId + ':' + entry.environmentId + ':' + entry.label + ':' +
        String(this.isEntryGranted(entry)) + ':' + this.environmentSubtitle(entry) + ':' + this.envReactiveStamp())
      if (this.audioGrant !== null && this.grantedEntry() === undefined) {
        FormRow({
          kind: 'choice',
          label: '先前选择的环境',
          subtitle: '已取消配对或已移除，请切回本机或重选环境',
          checked: true,
          disabled: true
        })
      }
    }

    if (this.grantedEntry() !== undefined) {
      this.GrantedEnvironmentSection(this.grantedEntry()!)
    }

    GroupCard({
      title: '文本润色（可选）',
      footnote: this.cleanupReadinessHint()
    }) {
      FormRow({
        kind: 'switch',
        label: '转写后自动润色',
        subtitle: '调用当前草稿所属环境的文本生成模型整理标点与口语停顿；支持跳过，失败自动回退原文',
        checked: this.cleanupSwitchOn,
        isFirst: true,
        onToggle: (on: boolean) => this.toggleCleanup(on)
      })
    }

    GroupCard({
      title: '朗读回复（Read Aloud）',
      footnote: '系统朗读完全本地运行；本地/云端合成支持后台与倍速播放（需要倍速或直连时自动采用临时文件播放）。'
    }) {
      FormRow({
        kind: 'value',
        label: '朗读引擎',
        subtitle: '在消息长按菜单中点击「朗读消息」即可启动',
        value: readAloudProviderLabel(this.readAloudSettings.provider),
        valueMuted: true,
        isFirst: true,
        onTap: () => { this.readAloudProviderExpanded = !this.readAloudProviderExpanded; }
      })
      if (this.readAloudProviderExpanded) {
        ForEach(READ_ALOUD_PROVIDERS, (provider: ReadAloudProvider) => {
          FormRow({
            kind: 'choice',
            label: readAloudProviderLabel(provider),
            checked: this.readAloudSettings.provider === provider,
            onTap: () => {
              this.selectReadAloudProvider(provider);
              this.readAloudProviderExpanded = false;
            }
          })
        }, (provider: ReadAloudProvider) => provider + ':' + String(this.readAloudSettings.provider === provider))
      }
      if (isSpeechSynthesisProvider(this.readAloudSettings.provider)) {
        FormRow({
          kind: 'value',
          label: '朗读环境',
          subtitle: '指定执行服务端/云端朗读合成的环境；该环境离线时不会自动切换到其他环境',
          value: this.readAloudEnvironmentLabel(),
          valueMuted: true,
          onTap: () => { this.readAloudEnvExpanded = !this.readAloudEnvExpanded; }
        })
        if (this.readAloudEnvExpanded) {
          ForEach(this.visibleEnvironments(), (entry: EnvironmentEntry) => {
            FormRow({
              kind: 'choice',
              label: entry.label,
              subtitle: this.clientForEntry(entry) !== undefined ? '已连接' : '未连接',
              checked: this.readAloudSettings.environmentId === entry.environmentId,
              onTap: () => {
                this.selectReadAloudEnvironment(entry.environmentId);
                this.readAloudEnvExpanded = false;
              }
            })
          }, (entry: EnvironmentEntry) => entry.localId + ':' + entry.environmentId + ':' +
            String(this.readAloudSettings.environmentId === entry.environmentId) + ':' +
            String(this.clientForEntry(entry) !== undefined) + ':' + this.envReactiveStamp())
        }
        FormRow({
          kind: 'value',
          label: '朗读模型',
          subtitle: this.readAloudModelSubtitle(),
          value: this.readAloudModelLabel(),
          valueMuted: true,
          onTap: () => {
            if (this.readAloudCatalog !== null && this.readAloudCatalog.models.length > 0) {
              this.readAloudModelExpanded = !this.readAloudModelExpanded;
            } else {
              this.refreshReadAloudCatalog(true);
            }
          }
        })
        if (this.readAloudModelExpanded && this.readAloudCatalog !== null && this.readAloudCatalog.models.length > 0) {
          ForEach(this.readAloudCatalog.models, (item: SpeechSynthesisCatalogModel) => {
            FormRow({
              kind: 'choice',
              label: item.name,
              subtitle: item.description || item.id,
              checked: this.resolvedReadAloudModelId() === item.id,
              onTap: () => {
                this.selectReadAloudModel(item.id);
                this.readAloudModelExpanded = false;
              }
            })
          }, (item: SpeechSynthesisCatalogModel) => item.id + ':' + String(this.resolvedReadAloudModelId() === item.id))
        }
        if (this.readAloudCatalog !== null && this.readAloudCatalog.supportsVoiceSelection &&
          this.activeReadAloudVoices().length > 0) {
          FormRow({
            kind: 'value',
            label: '朗读音色',
            value: this.readAloudVoiceLabel(),
            valueMuted: true,
            onTap: () => { this.readAloudVoiceExpanded = !this.readAloudVoiceExpanded; }
          })
          if (this.readAloudVoiceExpanded) {
            ForEach(this.activeReadAloudVoices(), (voiceId: string) => {
              FormRow({
                kind: 'choice',
                label: this.readAloudVoiceDisplayName(voiceId),
                checked: this.readAloudSettings.voice === voiceId,
                onTap: () => {
                  this.selectReadAloudVoice(voiceId);
                  this.readAloudVoiceExpanded = false;
                }
              })
            }, (voiceId: string) => voiceId + ':' + String(this.readAloudSettings.voice === voiceId))
          }
        }
        if (this.readAloudCatalogError.length > 0) {
          Text(this.readAloudCatalogError)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .padding({ left: 14, right: 14, top: Space.xxs, bottom: Space.xs })
            .width('100%')
        }
      }
      FormRow({
        kind: 'value',
        label: '朗读倍速',
        value: formatReadAloudSpeed(this.readAloudSettings.speed),
        valueMuted: true,
        onTap: () => { this.readAloudSpeedExpanded = !this.readAloudSpeedExpanded; }
      })
      if (this.readAloudSpeedExpanded) {
        ForEach(READ_ALOUD_SPEEDS, (speed: number) => {
          FormRow({
            kind: 'choice',
            label: formatReadAloudSpeed(speed),
            checked: Math.abs(this.readAloudSettings.speed - speed) < 0.01,
            onTap: () => {
              this.updateReadAloudSettings(
                this.readAloudSettings.provider,
                speed,
                this.readAloudSettings.skipCodeBlocks,
                this.readAloudSettings.backgroundPlayback
              );
              this.readAloudSpeedExpanded = false;
            }
          })
        }, (speed: number) => String(speed) + ':' + String(Math.abs(this.readAloudSettings.speed - speed) < 0.01))
      }
      FormRow({
        kind: 'switch',
        label: '跳过代码块',
        subtitle: '朗读 Markdown 回复时自动跳过围栏代码块与 Mermaid 图表源码',
        checked: this.readAloudSettings.skipCodeBlocks,
        onToggle: (on: boolean) => {
          this.updateReadAloudSettings(
            this.readAloudSettings.provider,
            this.readAloudSettings.speed,
            on,
            this.readAloudSettings.backgroundPlayback
          );
        }
      })
      FormRow({
        kind: 'switch',
        label: '允许后台继续朗读',
        subtitle: '关闭后切到后台将自动暂停朗读并释放临时音频缓存',
        checked: this.readAloudSettings.backgroundPlayback,
        onToggle: (on: boolean) => {
          this.updateReadAloudSettings(
            this.readAloudSettings.provider,
            this.readAloudSettings.speed,
            this.readAloudSettings.skipCodeBlocks,
            on
          );
        }
      })
    }
  }

  private defaultReadAloudEnvironment(): EnvironmentEntry | undefined {
    const visible = this.visibleEnvironments();
    const active = this.entryByLocalId(this.activeLocalId);
    if (active && this.clientForEntry(active) !== undefined) {
      return active;
    }
    const granted = this.grantedEntry();
    if (granted && this.clientForEntry(granted) !== undefined) {
      return granted;
    }
    for (let i = 0; i < visible.length; i++) {
      if (this.clientForEntry(visible[i]) !== undefined) {
        return visible[i];
      }
    }
    if (active) return active;
    if (granted) return granted;
    return visible.length > 0 ? visible[0] : undefined;
  }

  private findEntryForEnvironmentId(environmentId: string): EnvironmentEntry | undefined {
    const visible = this.visibleEnvironments();
    let offlineMatch: EnvironmentEntry | undefined = undefined;
    for (let i = 0; i < visible.length; i++) {
      if (visible[i].environmentId !== environmentId) continue;
      if (this.clientForEntry(visible[i]) !== undefined) {
        return visible[i];
      }
      if (offlineMatch === undefined) {
        offlineMatch = visible[i];
      }
    }
    return offlineMatch;
  }

  private readAloudTargetEntry(): EnvironmentEntry | undefined {
    const preferredEnvId = this.readAloudSettings.environmentId;
    if (preferredEnvId) {
      return this.findEntryForEnvironmentId(preferredEnvId);
    }
    return this.defaultReadAloudEnvironment();
  }

  private readAloudEnvironmentLabel(): string {
    const preferredEnvId = this.readAloudSettings.environmentId;
    if (preferredEnvId) {
      const matched = this.findEntryForEnvironmentId(preferredEnvId);
      if (matched) {
        const online = this.clientForEntry(matched) !== undefined;
        return online ? matched.label : (matched.label + '（未连接）');
      }
      return '原绑定环境（已移除）';
    }
    const fallback = this.defaultReadAloudEnvironment();
    return fallback ? fallback.label : '未选择';
  }

  private stopReadAloudCatalogFetch(): void {
    ++this.readAloudCatalogRev;
    if (this.readAloudCatalogAbort) {
      this.readAloudCatalogAbort.abort();
      this.readAloudCatalogAbort = undefined;
    }
    this.readAloudCatalogLoading = false;
  }

  private syncReadAloudCatalogOnStateChange(): void {
    if (!isSpeechSynthesisProvider(this.readAloudSettings.provider)) return;
    const entry = this.readAloudTargetEntry();
    const conn = this.clientForEntry(entry);
    const nextKey = entry && conn
      ? entry.environmentId + '\n' + conn.activeBase() + '\n' + this.readAloudSettings.provider
      : '';
    if (nextKey !== this.readAloudCatalogKey || (this.readAloudCatalog === null && !this.readAloudCatalogLoading)) {
      this.refreshReadAloudCatalog(false);
    }
  }

  private applyReadAloudCatalog(
    provider: SpeechSynthesisProvider,
    envId: string,
    catalog: SpeechSynthesisCatalog
  ): void {
    const current = readAloudController.getSettings();
    if (current.provider !== provider) return;
    // Never silently rewrite an explicit user-bound environment to another environment.
    if (current.environmentId !== null && current.environmentId !== envId) return;
    this.readAloudCatalog = catalog;
    this.readAloudCatalogError = catalog.error ? catalog.error : '';
    const nextModel = resolveSynthesisModel(provider, current.model, catalog);
    const nextVoice = resolveSynthesisVoice(current.voice, nextModel, catalog);
    const nextEnvId = current.environmentId !== null ? current.environmentId : envId;
    if (nextModel !== current.model || nextVoice !== current.voice || nextEnvId !== current.environmentId) {
      const reconciled: ReadAloudSettings = {
        provider: current.provider,
        environmentId: nextEnvId,
        model: nextModel,
        voice: nextVoice,
        speed: current.speed,
        language: current.language,
        skipCodeBlocks: current.skipCodeBlocks,
        backgroundPlayback: current.backgroundPlayback
      };
      readAloudController.setSettings(reconciled);
      this.readAloudSettings = readAloudController.getSettings();
    }
  }

  private refreshReadAloudCatalog(force: boolean): void {
    const provider = asSpeechSynthesisProvider(this.readAloudSettings.provider);
    if (provider === undefined) {
      this.stopReadAloudCatalogFetch();
      this.readAloudCatalog = null;
      this.readAloudCatalogError = '';
      this.readAloudCatalogKey = '';
      return;
    }
    const preferredEnvId = this.readAloudSettings.environmentId;
    const entry = this.readAloudTargetEntry();
    const conn = this.clientForEntry(entry);
    if (!entry || !conn) {
      this.stopReadAloudCatalogFetch();
      this.readAloudCatalog = null;
      if (preferredEnvId) {
        this.readAloudCatalogError = entry
          ? ('所选朗读环境「' + entry.label + '」未连接，未自动切换到其他环境')
          : '先前绑定的朗读环境不可用，请重新选择朗读环境';
      } else {
        this.readAloudCatalogError = '当前无已连接环境，无法加载朗读模型目录';
      }
      this.readAloudCatalogKey = '';
      return;
    }
    const envId = entry.environmentId;
    const base = conn.activeBase();
    const scopeKey = envId + '\n' + base + '\n' + provider;
    this.readAloudCatalogKey = scopeKey;
    if (!force) {
      const cached = readAloudController.getCatalogFor(envId, base, provider);
      if (cached !== undefined) {
        this.stopReadAloudCatalogFetch();
        this.applyReadAloudCatalog(provider, envId, cached);
        return;
      }
    }
    this.stopReadAloudCatalogFetch();
    const rev = this.readAloudCatalogRev;
    const clientGen = conn.generationValue();
    const abort = new VoiceAbortController();
    this.readAloudCatalogAbort = abort;
    this.readAloudCatalogLoading = true;
    this.readAloudCatalogError = '';
    void readAloudController.fetchCatalog(conn, provider, abort.signal).then((catalog: SpeechSynthesisCatalog) => {
      if (!this.alive || rev !== this.readAloudCatalogRev || this.readAloudSettings.provider !== provider) return;
      if (!conn.ready || conn.generationValue() !== clientGen || conn.activeEnvironmentId() !== envId) return;
      this.readAloudCatalogLoading = false;
      if (this.readAloudCatalogAbort === abort) this.readAloudCatalogAbort = undefined;
      this.applyReadAloudCatalog(provider, envId, catalog);
    }).catch((err: Object) => {
      if (!this.alive || rev !== this.readAloudCatalogRev || err instanceof VoiceCancelledError) return;
      this.readAloudCatalogLoading = false;
      if (this.readAloudCatalogAbort === abort) this.readAloudCatalogAbort = undefined;
      this.readAloudCatalog = null;
      this.readAloudCatalogError = err instanceof Error && err.message ? err.message : '加载朗读模型目录失败';
    });
  }

  private selectReadAloudProvider(provider: ReadAloudProvider): void {
    const current = readAloudController.getSettings();
    const providerChanged = provider !== current.provider;
    if (providerChanged) {
      readAloudController.stop();
    }
    const boundEnvId = isSpeechSynthesisProvider(provider)
      ? (current.environmentId !== null
        ? current.environmentId
        : (this.defaultReadAloudEnvironment()?.environmentId || null))
      : null;
    const next: ReadAloudSettings = {
      provider,
      environmentId: boundEnvId,
      model: providerChanged ? '' : current.model,
      voice: providerChanged ? '' : current.voice,
      speed: current.speed,
      language: current.language,
      skipCodeBlocks: current.skipCodeBlocks,
      backgroundPlayback: current.backgroundPlayback
    };
    readAloudController.setSettings(next);
    this.readAloudSettings = readAloudController.getSettings();
    if (providerChanged) {
      this.readAloudEnvExpanded = false;
      this.readAloudModelExpanded = false;
      this.readAloudVoiceExpanded = false;
      this.readAloudCatalog = null;
      this.readAloudCatalogError = '';
      this.readAloudCatalogKey = '';
    }
    this.refreshReadAloudCatalog(false);
  }

  private selectReadAloudEnvironment(environmentId: string): void {
    const current = readAloudController.getSettings();
    if (current.environmentId === environmentId) return;
    readAloudController.stop();
    const next: ReadAloudSettings = {
      provider: current.provider,
      environmentId,
      model: '',
      voice: '',
      speed: current.speed,
      language: current.language,
      skipCodeBlocks: current.skipCodeBlocks,
      backgroundPlayback: current.backgroundPlayback
    };
    readAloudController.setSettings(next);
    this.readAloudSettings = readAloudController.getSettings();
    this.readAloudModelExpanded = false;
    this.readAloudVoiceExpanded = false;
    this.readAloudCatalog = null;
    this.readAloudCatalogError = '';
    this.readAloudCatalogKey = '';
    this.refreshReadAloudCatalog(false);
  }

  private selectReadAloudModel(modelId: string): void {
    const current = readAloudController.getSettings();
    const nextVoice = this.readAloudCatalog !== null
      ? resolveSynthesisVoice(current.voice, modelId, this.readAloudCatalog)
      : '';
    const next: ReadAloudSettings = {
      provider: current.provider,
      environmentId: current.environmentId,
      model: modelId,
      voice: nextVoice,
      speed: current.speed,
      language: current.language,
      skipCodeBlocks: current.skipCodeBlocks,
      backgroundPlayback: current.backgroundPlayback
    };
    readAloudController.setSettings(next);
    this.readAloudSettings = readAloudController.getSettings();
    this.readAloudVoiceExpanded = false;
  }

  private selectReadAloudVoice(voiceId: string): void {
    const current = readAloudController.getSettings();
    const next: ReadAloudSettings = {
      provider: current.provider,
      environmentId: current.environmentId,
      model: current.model,
      voice: voiceId,
      speed: current.speed,
      language: current.language,
      skipCodeBlocks: current.skipCodeBlocks,
      backgroundPlayback: current.backgroundPlayback
    };
    readAloudController.setSettings(next);
    this.readAloudSettings = readAloudController.getSettings();
  }

  private resolvedReadAloudModelId(): string {
    const provider = asSpeechSynthesisProvider(this.readAloudSettings.provider);
    if (provider === undefined) return '';
    if (this.readAloudCatalog !== null) {
      return resolveSynthesisModel(
        provider,
        this.readAloudSettings.model,
        this.readAloudCatalog
      );
    }
    return this.readAloudSettings.model;
  }

  private readAloudModelLabel(): string {
    if (this.readAloudCatalogLoading) return '加载中…';
    const modelId = this.resolvedReadAloudModelId();
    if (this.readAloudCatalog !== null) {
      for (let i = 0; i < this.readAloudCatalog.models.length; i++) {
        if (this.readAloudCatalog.models[i].id === modelId) {
          return this.readAloudCatalog.models[i].name;
        }
      }
      if (this.readAloudCatalog.models.length === 0) return '暂无可用模型';
    }
    return modelId || '点击加载';
  }

  private readAloudModelSubtitle(): string {
    const entry = this.readAloudTargetEntry();
    if (!entry) return '需要已连接的环境提供朗读合成目录';
    return '来自环境「' + entry.label + '」的合成模型目录';
  }

  private activeReadAloudModelEntry(): SpeechSynthesisCatalogModel | undefined {
    if (this.readAloudCatalog === null) return undefined;
    const modelId = this.resolvedReadAloudModelId();
    for (let i = 0; i < this.readAloudCatalog.models.length; i++) {
      if (this.readAloudCatalog.models[i].id === modelId) {
        return this.readAloudCatalog.models[i];
      }
    }
    return undefined;
  }

  private activeReadAloudVoices(): string[] {
    const entry = this.activeReadAloudModelEntry();
    return entry ? entry.voices : [];
  }

  private readAloudVoiceDisplayName(voiceId: string): string {
    const entry = this.activeReadAloudModelEntry();
    if (entry && entry.voiceNames && typeof entry.voiceNames[voiceId] === 'string' && entry.voiceNames[voiceId].length > 0) {
      return entry.voiceNames[voiceId];
    }
    return voiceId;
  }

  private readAloudVoiceLabel(): string {
    if (this.readAloudSettings.voice.length > 0) {
      return this.readAloudVoiceDisplayName(this.readAloudSettings.voice);
    }
    const voices = this.activeReadAloudVoices();
    return voices.length > 0 ? this.readAloudVoiceDisplayName(voices[0]) : '默认';
  }

  private updateReadAloudSettings(
    provider: ReadAloudProvider,
    speed: number,
    skipCodeBlocks: boolean,
    backgroundPlayback: boolean
  ): void {
    const current = readAloudController.getSettings();
    const next: ReadAloudSettings = {
      provider,
      environmentId: current.environmentId,
      model: current.model,
      voice: current.voice,
      speed,
      language: current.language,
      skipCodeBlocks,
      backgroundPlayback
    };
    readAloudController.setSettings(next);
    this.readAloudSettings = readAloudController.getSettings();
  }

  @Builder
  GrantedEnvironmentSection(entry: EnvironmentEntry) {
    GroupCard({ title: '「' + entry.label + '」的转写方式' }) {
      if (this.supportsHostLocal(entry)) {
        FormRow({
          kind: 'choice',
          label: '宿主机本地模型',
          subtitle: this.hostStatusSubtitle(),
          checked: this.audioGrant !== null && this.audioGrant.destination.kind === 'environment',
          isFirst: true,
          onTap: () => { void this.applyEnvironmentDestination(entry); }
        })
      }
      if (this.supportsHostCloud(entry)) {
        FormRow({
          kind: 'value',
          label: '云端语音与 API Key',
          subtitle: '管理该环境保存的 OpenAI / xAI / OpenRouter（转写）及 ElevenLabs（朗读 TTS）Key',
          value: this.activeCloudSummary(entry),
          valueMuted: true,
          isFirst: !this.supportsHostLocal(entry),
          onTap: () => this.openCloudProviders(entry)
        })
      }
    }

    if (this.audioGrant !== null && this.audioGrant.destination.kind === 'environment' && this.supportsHostLocal(entry)) {
      if (this.hostStatus !== null && !this.hostStatus.supported) {
        GroupCard({ title: '宿主机本地语音不可用' }) {
          Text(this.hostStatus.reason)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.danger'))
            .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            .width('100%')
        }
      }

      GroupCard({
        title: '宿主机流式与模型',
        footnote: this.canManageSettings(entry)
          ? '下载模型最长可能需要 30 分钟，期间请尽量保持前台；切出后返回可自动恢复进度轮询。'
          : '当前连接缺少 settings:write 权限，仅可查看宿主机模型状态。'
      }) {
        FormRow({
          kind: 'switch',
          label: '实时流式转写',
          subtitle: '控制原生流式实时字幕；缓冲流式模型仍会边录边传，断连回退整段转写',
          checked: this.prefs.streamingEnabled,
          isFirst: true,
          onToggle: (on: boolean) => { void this.toggleStreaming(on); }
        })
        if (this.hostStatus !== null && this.hostStatus.supported) {
          FormRow({
            kind: 'value',
            label: '模型加载状态',
            subtitle: this.hostStatus.model || this.hostStatus.modelId || '未选择模型',
            value: speechModelLoadStateLabel(this.hostStatus.modelLoadState),
            valueMuted: true,
            chevron: false
          })
          FormRow({
            kind: 'value',
            label: '自动卸载模型',
            subtitle: '闲置后自动释放宿主机语音模型占用内存',
            value: speechModelUnloadTimeoutLabel(this.hostStatus.modelUnloadTimeout),
            valueMuted: true,
            disabled: !this.canManageSettings(entry) || this.updatingUnloadTimeout,
            onTap: () => { this.unloadTimeoutExpanded = !this.unloadTimeoutExpanded; }
          })
          if (this.unloadTimeoutExpanded) {
            ForEach(SPEECH_MODEL_UNLOAD_TIMEOUTS, (timeout: SpeechModelUnloadTimeout) => {
              FormRow({
                kind: 'choice',
                label: speechModelUnloadTimeoutLabel(timeout),
                checked: this.hostStatus !== null && this.hostStatus.modelUnloadTimeout === timeout,
                disabled: !this.canManageSettings(entry) || this.updatingUnloadTimeout,
                onTap: () => { void this.executeSetUnloadTimeout(entry, timeout); }
              })
            }, (timeout: SpeechModelUnloadTimeout) => timeout + ':' +
              String(this.hostStatus !== null && this.hostStatus.modelUnloadTimeout === timeout) + ':' +
              String(this.canManageSettings(entry)) + ':' +
              String(this.updatingUnloadTimeout))
          }
          Row() {
            AppButton({
              label: '卸载已加载模型',
              kind: 'secondary',
              fill: true,
              compact: true,
              loading: this.unloadingModel,
              disabled: !this.canUnloadHostModel(entry),
              onTap: () => { void this.executeUnloadHostModel(entry); }
            })
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
        }
        FormRow({
          kind: 'value',
          label: '刷新宿主机语音状态',
          value: this.hostLoading ? '加载中…' : '刷新',
          valueMuted: true,
          chevron: false,
          disabled: this.hostLoading,
          onTap: () => this.refreshSelectedHostData()
        })
      }

      if (this.hostError.length > 0) {
        Text(this.hostError)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.danger'))
          .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
          .width('100%')
      }

      if (this.hostModels.length > 0) {
        GroupCard({ title: '可用模型列表' }) {
          ForEach(this.hostModels, (model: EnvironmentSpeechModel, index: number) => {
            Column({ space: 0 }) {
              FormRow({
                kind: 'choice',
                label: model.name,
                subtitle: this.modelSubtitle(model),
                checked: model.active,
                isFirst: index === 0,
                disabled: !this.canManageSettings(entry) ||
                  this.busyModelId.length > 0 ||
                  (this.downloadingModelId.length > 0 && this.downloadingModelId !== model.id) ||
                  model.state === 'downloading' ||
                  model.state === 'verifying',
                onTap: () => {
                  if (model.state === 'installed' && !model.active) {
                    void this.selectHostModel(model);
                  } else if (model.state === 'downloadable') {
                    void this.startHostModelDownload(model);
                  }
                }
              })
              if ((model.state === 'downloading' || model.state === 'verifying') && this.canManageSettings(entry)) {
                Row() {
                  AppButton({
                    label: '取消下载',
                    kind: 'danger',
                    compact: true,
                    onTap: () => { void this.cancelHostModelDownload(model.id); }
                  })
                }
                .width('100%')
                .padding({ left: 14, right: 14, bottom: Space.xs })
                .justifyContent(FlexAlign.End)
              }
            }
            .width('100%')
          }, (model: EnvironmentSpeechModel) => model.id + ':' + model.state + ':' + String(model.active) + ':' +
            String(model.downloaded || 0) + ':' + String(this.canManageSettings(entry)) + ':' +
            this.busyModelId + ':' + this.downloadingModelId)
        }
      }
    }
  }

  @Builder
  CloudProviderListView() {
    if (this.cloudError.length > 0) {
      Text(this.cloudError)
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontColor($r('app.color.danger'))
        .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
        .width('100%')
    }
    if (this.cloudTargetEntry() === undefined) {
      GroupCard() {
        Text('目标环境不可用，请返回重新选择。')
          .fontSize(FontSize.body)
          .fontColor($r('app.color.muted'))
          .padding({ left: 14, right: 14, top: Space.md, bottom: Space.md })
          .width('100%')
      }
    } else if (this.cloudKeysLoading) {
      GroupCard() {
        Row({ space: Space.xs }) {
          LoadingProgress().width(16).height(16).color($r('app.color.muted'))
          Text('正在检查宿主机 API Key 状态…')
            .fontSize(FontSize.body)
            .fontColor($r('app.color.muted'))
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: Space.md, bottom: Space.md })
      }
    } else if (this.cloudKeys === null) {
      GroupCard() {
        FormRow({
          kind: 'value',
          label: '无法读取 API Key 状态',
          value: '重试',
          chevron: false,
          isFirst: true,
          onTap: () => {
            const target = this.cloudTargetEntry();
            if (target) this.loadCloudKeys(target);
          }
        })
      }
    } else {
      GroupCard({
        title: '选择云端转写提供方',
        footnote: '音频通过「' + this.cloudTargetEntry()!.label + '」转发至所选云端服务，使用该环境保存的 API Key。'
      }) {
        ForEach(CLOUD_SPEECH_TRANSCRIPTION_PROVIDERS, (provider: CloudSpeechProvider, index: number) => {
          FormRow({
            kind: 'value',
            label: cloudSpeechLabel(provider),
            subtitle: this.cloudProviderRowSubtitle(provider, this.cloudTargetEntry()!),
            value: this.isCloudProviderActive(this.cloudTargetEntry()!, provider) ? '使用中' : '',
            valueMuted: true,
            isFirst: index === 0,
            disabled: this.cloudKeyPresent(provider) === undefined ||
              (this.cloudKeyPresent(provider) === false && !this.canManageSettings(this.cloudTargetEntry())),
            onTap: () => this.openCloudProviderDetail(provider)
          })
        }, (provider: CloudSpeechProvider) => provider + ':' + String(this.cloudKeyPresent(provider)) + ':' +
          String(this.canManageSettings(this.cloudTargetEntry())) + ':' +
          String(this.cloudTargetEntry() !== undefined && this.isCloudProviderActive(this.cloudTargetEntry()!, provider)))
      }

      GroupCard({
        title: '云端朗读（TTS）API Key',
        footnote: 'ElevenLabs API Key 用于宿主机云端朗读（Read Aloud / TTS），不作为语音转写输入源。'
      }) {
        FormRow({
          kind: 'value',
          label: cloudSpeechLabel('elevenlabs'),
          subtitle: this.cloudProviderRowSubtitle('elevenlabs', this.cloudTargetEntry()!),
          value: this.cloudKeyPresent('elevenlabs') === true ? '已配置' : '',
          valueMuted: true,
          isFirst: true,
          disabled: this.cloudKeyPresent('elevenlabs') === undefined ||
            (this.cloudKeyPresent('elevenlabs') === false && !this.canManageSettings(this.cloudTargetEntry())),
          onTap: () => this.openCloudProviderDetail('elevenlabs')
        })
      }
    }
  }

  private cloudProviderRowSubtitle(provider: CloudSpeechProvider, entry: EnvironmentEntry): string {
    const keyState = this.cloudKeyPresent(provider);
    if (keyState === undefined) return '请更新宿主机服务端以支持此提供方';
    if (provider === 'elevenlabs') {
      if (keyState) {
        return this.canManageSettings(entry) ? '朗读（TTS）API Key 已保存 · 点击管理' : '朗读（TTS）API Key 已保存';
      }
      return this.canManageSettings(entry) ? '未配置朗读（TTS）API Key · 点击添加' : '缺少 settings:write 权限，请联系管理员添加 Key';
    }
    if (keyState) {
      if (provider === 'openrouter') return 'API Key 已保存 · 点击选择模型或更新 Key';
      return this.canManageSettings(entry) ? 'API Key 已保存 · 点击启用或管理 Key' : 'API Key 已保存 · 点击启用';
    }
    return this.canManageSettings(entry) ? '未配置 API Key · 点击添加' : '缺少 settings:write 权限，请联系管理员添加 Key';
  }

  @Builder
  CloudProviderDetailView() {
    if (this.cloudTargetEntry() !== undefined) {
      GroupCard({ title: '隐私与数据流向披露' }) {
        Text(cloudSpeechDisclosureText(this.editingProvider, this.cloudTargetEntry()!.label))
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted'))
          .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
          .width('100%')
      }

      if (this.cloudError.length > 0) {
        Text(this.cloudError)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.danger'))
          .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
          .width('100%')
      }

      if (this.editingProvider === 'openrouter') {
        this.OpenRouterModelPicker(this.cloudTargetEntry()!)
        if (this.canManageSettings(this.cloudTargetEntry())) {
          this.OpenRouterSignInSection(this.cloudTargetEntry()!)
        }
      }

      if (this.canManageSettings(this.cloudTargetEntry())) {
        GroupCard({
          title: this.editingProvider === 'elevenlabs' ? 'ElevenLabs 朗读（TTS）API Key' : 'API Key',
          footnote: this.apiKeyDraft.trim().length > 0 && !isValidCloudSpeechApiKey(this.apiKeyDraft.trim())
            ? 'API Key 格式无效（仅允许可见 ASCII 字符，不可填 URL）。'
            : 'API Key 仅保存在宿主机「' + this.cloudTargetEntry()!.label + '」，客户端不落盘明文密钥。'
        }) {
          Column({ space: Space.xs }) {
            TextInput({
              placeholder: this.cloudKeyPresent(this.editingProvider) === true
                ? '已保存 Key · 输入新 Key 替换（留空沿用）'
                : '输入 ' + cloudSpeechProviderName(this.editingProvider) + ' API Key',
              text: this.apiKeyDraft
            })
              .type(InputType.Password)
              .fontSize(FontSize.body)
              .fontColor($r('app.color.ink'))
              .placeholderColor($r('app.color.placeholder'))
              .backgroundColor($r('app.color.control'))
              .borderRadius(Radius.button)
              .padding({ left: Space.sm, right: Space.sm })
              .height(42)
              .maxLength(4096)
              .enabled(!this.cloudSaving)
              .onChange((val: string) => { this.apiKeyDraft = val; })
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
        }
      } else {
        GroupCard() {
          Text(this.editingProvider === 'elevenlabs'
            ? '当前连接缺少 settings:write 权限，无法新增或移除 ElevenLabs 朗读（TTS）API Key。'
            : '当前连接缺少 settings:write 权限，无法新增或移除 API Key；如宿主机已保存 Key，仍可选择启用。')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            .width('100%')
        }
      }

      Column({ space: Space.xs }) {
        if (this.editingProvider === 'elevenlabs') {
          if (this.canManageSettings(this.cloudTargetEntry())) {
            AppButton({
              label: this.cloudKeyPresent('elevenlabs') === true ? '更新朗读 API Key' : '保存朗读 API Key',
              kind: 'primary',
              fill: true,
              loading: this.cloudSaving,
              disabled: !this.canSubmitCloudConfig(this.cloudTargetEntry()!),
              onTap: () => this.confirmAndSaveCloudConfig(this.cloudTargetEntry()!)
            })
          }
        } else {
          AppButton({
            label: this.isCloudProviderActive(this.cloudTargetEntry()!, this.editingProvider) ? '保存配置' : '保存并启用',
            kind: 'primary',
            fill: true,
            loading: this.cloudSaving,
            disabled: !this.canSubmitCloudConfig(this.cloudTargetEntry()!),
            onTap: () => this.confirmAndSaveCloudConfig(this.cloudTargetEntry()!)
          })
        }
        if (this.cloudKeyPresent(this.editingProvider) === true && this.canManageSettings(this.cloudTargetEntry())) {
          AppButton({
            label: '移除此环境的 API Key',
            kind: 'danger',
            fill: true,
            disabled: this.cloudSaving,
            onTap: () => this.confirmRemoveCloudKey(this.cloudTargetEntry()!)
          })
        }
      }
      .width('100%')
      .padding({ top: Space.md })
    }
  }

  @Builder
  OpenRouterSignInSection(entry: EnvironmentEntry) {
    GroupCard({
      title: '通过 OpenRouter 快捷登录',
      footnote: '登录成功后宿主机将自动创建并保存 OpenRouter API Key，无需手动复制密钥。'
    }) {
      Column({ space: Space.xs }) {
        if (this.orSignInNotice.length > 0) {
          Text(this.orSignInNotice)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.primary_text'))
            .width('100%')
        }
        if (this.orSignInError.length > 0) {
          Text(this.orSignInError)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .width('100%')
        }

        if (this.orSignInState.length === 0) {
          AppButton({
            label: '使用 OpenRouter 账号登录',
            kind: 'secondary',
            fill: true,
            compact: true,
            loading: this.orSignInStarting,
            disabled: this.cloudSaving || this.orSignInStarting,
            onTap: () => { void this.startOpenRouterOAuth(entry); }
          })
        } else {
          if (this.orSignInStatus === 'pending') {
            Text('当前状态：等待 OpenRouter 授权完成（自动检查中）')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }
          Text(this.orSignInUrl)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .maxLines(3)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .copyOption(CopyOptions.LocalDevice)
            .width('100%')

          Row({ space: Space.xs }) {
            AppButton({
              label: '打开授权页',
              kind: 'secondary',
              compact: true,
              onTap: () => { void this.openOpenRouterAuthUrl(); }
            })
            AppButton({
              label: '复制链接',
              kind: 'secondary',
              compact: true,
              onTap: () => { void this.copyOpenRouterAuthUrl(); }
            })
          }
          .width('100%')

          TextInput({
            placeholder: '粘贴 OpenRouter 返回的授权码',
            text: this.orSignInCodeDraft
          })
            .fontSize(FontSize.body)
            .fontColor($r('app.color.ink'))
            .placeholderColor($r('app.color.placeholder'))
            .backgroundColor($r('app.color.group'))
            .borderRadius(Radius.button)
            .padding({ left: Space.sm, right: Space.sm })
            .height(42)
            .maxLength(OPENROUTER_CODE_MAX_LENGTH)
            .enabled(!this.orSignInSubmitting)
            .onChange((val: string) => { this.orSignInCodeDraft = val; })

          Row({ space: Space.xs }) {
            AppButton({
              label: '提交授权码',
              kind: 'confirm',
              compact: true,
              loading: this.orSignInSubmitting,
              disabled: this.orSignInSubmitting || this.orSignInCodeDraft.trim().length === 0,
              onTap: () => { void this.submitOpenRouterCode(entry); }
            })
            AppButton({
              label: '粘贴',
              kind: 'secondary',
              compact: true,
              disabled: this.orSignInSubmitting,
              onTap: () => { void this.pasteOpenRouterCode(); }
            })
          }
          .width('100%')

          Row({ space: Space.xs }) {
            AppButton({
              label: '检查登录状态',
              kind: 'secondary',
              compact: true,
              loading: this.orSignInPolling,
              disabled: this.orSignInSubmitting || this.orSignInPolling,
              onTap: () => { void this.pollOpenRouterSignInOnce(entry, true); }
            })
            AppButton({
              label: '取消登录',
              kind: 'text',
              compact: true,
              disabled: this.orSignInSubmitting,
              onTap: () => { this.resetOpenRouterSignIn(true); }
            })
          }
          .width('100%')
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
    }
  }

  @Builder
  OpenRouterModelPicker(entry: EnvironmentEntry) {
    GroupCard({ title: 'OpenRouter 转写模型' }) {
      if (this.openRouterModelsLoading) {
        Row({ space: Space.xs }) {
          LoadingProgress().width(16).height(16).color($r('app.color.muted'))
          Text('正在加载模型目录…')
            .fontSize(FontSize.body)
            .fontColor($r('app.color.muted'))
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
      } else if (this.openRouterModels.length === 0) {
        FormRow({
          kind: 'value',
          label: '未能加载 OpenRouter 模型',
          value: '重试',
          chevron: false,
          isFirst: true,
          onTap: () => this.loadOpenRouterModels(entry)
        })
      } else {
        Column({ space: 0 }) {
          Row() {
            TextInput({ placeholder: '搜索 OpenRouter 转写模型', text: this.openRouterQuery })
              .layoutWeight(1)
              .height(38)
              .fontSize(FontSize.body)
              .fontColor($r('app.color.ink'))
              .placeholderColor($r('app.color.placeholder'))
              .backgroundColor($r('app.color.control'))
              .borderRadius(Radius.button)
              .padding({ left: Space.sm, right: Space.sm })
              .enabled(!this.cloudSaving)
              .onChange((val: string) => { this.openRouterQuery = val; })
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.xs })

          ForEach(
            this.openRouterShowAll
              ? this.filteredOpenRouterModels()
              : this.filteredOpenRouterModels().slice(0, OPENROUTER_MODEL_PREVIEW_COUNT),
            (model: CloudSpeechModel) => {
              FormRow({
                kind: 'choice',
                label: model.name,
                subtitle: model.id,
                checked: this.openRouterSelectedModel === model.id,
                disabled: this.cloudSaving,
                onTap: () => { this.openRouterSelectedModel = model.id; }
              })
            },
            (model: CloudSpeechModel) => model.id + ':' + String(this.openRouterSelectedModel === model.id)
          )

          if (!this.openRouterShowAll && this.filteredOpenRouterModels().length > OPENROUTER_MODEL_PREVIEW_COUNT) {
            FormRow({
              kind: 'value',
              label: '显示全部 ' + String(this.filteredOpenRouterModels().length) + ' 个模型',
              chevron: false,
              onTap: () => { this.openRouterShowAll = true; }
            })
          }
        }
        .width('100%')
      }
    }
  }
}
