import { prepareLocalNotifications, acceptNotificationWant, peekNotificationTarget } from '../services/LocalNotifications';
import { preparePushRegistration, disposePushRegistration } from '../services/PushRegistration';
import { acceptIncomingShare } from '../services/ShareInbox';
import { acceptShortcutWant } from '../services/ShortcutInbox';
import { currentAppearance, prepareAppearance } from '../services/Appearance';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { acceptPairingLink } from '../services/PairingInbox';
import { acceptCloudCallback } from '../services/CloudCallbackInbox';
import { cloud, prepareCloud } from '../services/CloudManager';
import { Configuration, UIAbility, Want } from '@kit.AbilityKit';
import { client, T3Client } from '../services/T3Client';
import { environments, prepareEnvironments } from '../services/EnvironmentRegistry';
import { startNetworkMonitor, stopNetworkMonitor } from '../services/NetworkMonitor';
import { preparePrivacyConsent, isPrivacyConsentAccepted } from '../services/PrivacyConsent';
import { prepareWorkspacePreferences, workspacePrefs } from '../services/WorkspacePrefs';
import { attachMainWindow, detachMainWindow, initializeWindowLayoutStorage, syncWindowAppearance, syncWindowLayoutMetrics } from '../services/WindowLayout';
import { parseDisplayOrientation } from '../protocol/Layout';
import { prepareDrafts } from '../storage/DraftStore';
import { prepareVoicePrefs } from '../storage/VoicePrefsStore';
import { sweepPdfPreviewCache } from '../services/PdfPreviewCache';
import { setMathResourceManager } from '../services/MathRenderer';
import { projectFaviconStore } from '../services/ProjectFaviconStore';
import { lucideIconStore } from '../services/LucideIconStore';
import { voiceSession } from '../services/VoiceSession';
import { window, KeyboardAvoidMode } from '@kit.ArkUI';

const keepAwakeTags: Set<string> = new Set<string>();
let activeEntryAbility: EntryAbility | undefined = undefined;

export function acquireKeepAwake(tag: string): void {
  const clean = tag.trim();
  if (!clean) return;
  keepAwakeTags.add(clean);
  activeEntryAbility?.syncKeepAwake();
}

export function releaseKeepAwake(tag: string): void {
  const clean = tag.trim();
  if (!clean) return;
  if (keepAwakeTags.delete(clean)) {
    activeEntryAbility?.syncKeepAwake();
  }
}

function summarizeNotificationWant(want: Want): string {
  const action = want.action || '';
  const hasUri = Boolean(want.uri && want.uri.trim());
  const params = want.parameters;
  if (!params || typeof params !== 'object') {
    return 'action=' + action + ' hasUri=' + String(hasUri) + ' paramKeys=[]';
  }
  const keys = Object.keys(params);
  const safeFields: string[] = [];
  const safeKeys: string[] = ['t3v', 'environmentId', 'threadId', 'kind', 'eventId', 'localId'];
  for (let i = 0; i < safeKeys.length; i += 1) {
    const k = safeKeys[i];
    const v = params[k];
    if (v !== undefined && v !== null) {
      safeFields.push(k + '=' + String(v));
    }
  }
  const nestedSummary: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (safeKeys.includes(k)) continue;
    const v = params[k];
    if (k === 'data' || k === 'params' || k.toLowerCase().includes('push') || k.toLowerCase().includes('notif')) {
      if (typeof v === 'string') {
        try {
          const parsed = JSON.parse(v) as Object;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            nestedSummary.push(k + ':json{' + Object.keys(parsed as Record<string, Object>).join(',') + '}');
          } else {
            nestedSummary.push(k + ':str(' + String(v.length) + ')');
          }
        } catch (_) {
          nestedSummary.push(k + ':str(' + String(v.length) + ')');
        }
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        nestedSummary.push(k + ':obj{' + Object.keys(v as Record<string, Object>).join(',') + '}');
      } else {
        nestedSummary.push(k + ':' + typeof v);
      }
    }
  }
  return 'action=' + action + ' hasUri=' + String(hasUri) + ' paramKeys=[' + keys.join(',') + ']' +
    (safeFields.length > 0 ? ' fields={' + safeFields.join(',') + '}' : '') +
    (nestedSummary.length > 0 ? ' nested=[' + nestedSummary.join(';') + ']' : '');
}

export default class EntryAbility extends UIAbility {
  private mainWindow: window.Window | undefined = undefined;
  private keepAwake: boolean = false;
  onCreate(want: Want): void {
    if (acceptShortcutWant(want)) return;
    setMathResourceManager(this.context.resourceManager);
    activeEntryAbility = this;
    voiceSession.setKeepAwakeHandlers(acquireKeepAwake, releaseKeepAwake);
    this.keepAwake = want.parameters?.['r1KeepAwake'] === true;
    const handledNotification = acceptNotificationWant(want);
    hilog.info(0x0000, 'PushWant', 'onCreate handled=%{public}s %{public}s', String(handledNotification), summarizeNotificationWant(want));
    void acceptIncomingShare(want);
    const incomingUri = want.uri || '';
    if (!handledNotification && !acceptCloudCallback(incomingUri)) acceptPairingLink(incomingUri);
  }
  onNewWant(want: Want): void {
    if (acceptShortcutWant(want)) return;
    if (want.parameters?.['r1KeepAwake'] !== undefined) this.keepAwake = want.parameters['r1KeepAwake'] === true;
    const handledNotification = acceptNotificationWant(want);
    hilog.info(0x0000, 'PushWant', 'onNewWant handled=%{public}s %{public}s', String(handledNotification), summarizeNotificationWant(want));
    if (handledNotification) {
      environments?.prioritizeNotificationTarget(peekNotificationTarget());
    }
    void acceptIncomingShare(want);
    this.applyKeepAwake();
    const incomingUri = want.uri || '';
    if (!handledNotification && !acceptCloudCallback(incomingUri)) acceptPairingLink(incomingUri);
  }
  onWindowStageCreate(stage: window.WindowStage): void {
    activeEntryAbility = this;
    setMathResourceManager(this.context.resourceManager);
    voiceSession.setKeepAwakeHandlers(acquireKeepAwake, releaseKeepAwake);
    try { sweepPdfPreviewCache(this.context.cacheDir); } catch (_) {}
    try { projectFaviconStore.configure(this.context.cacheDir); } catch (_) {}
    try { lucideIconStore.configure(this.context.resourceManager, this.context.cacheDir); } catch (_) {}
    preparePrivacyConsent(this.context.filesDir);
    const privacyAccepted = isPrivacyConsentAccepted();
    AppStorage.setOrCreate('t3PrivacyAccepted', privacyAccepted);
    prepareEnvironments(this.context.filesDir);
    projectFaviconStore.setClientLookup((localId: string): T3Client | undefined => environments?.clients.get(localId));
    if (environments) {
      environments.onEnvironmentShellUpdated = (localId: string, generation: number): void => {
        projectFaviconStore.onEnvironmentReady(localId, generation);
      };
      environments.onEnvironmentRemoved = (environmentId: string): void => {
        projectFaviconStore.clearEnvironment(environmentId);
      };
    }
    const pendingNotification = peekNotificationTarget();
    if (pendingNotification) {
      environments?.prioritizeNotificationTarget(pendingNotification);
    }
    const prefsReady = prepareWorkspacePreferences(this.context.filesDir).catch(() => {});
    if (privacyAccepted) {
      startNetworkMonitor({
        onOffline: () => { environments?.handleNetworkStatus(true); },
        onOnline: () => { environments?.handleNetworkStatus(false); },
        onPathChanged: () => { environments?.handleNetworkPathChange(); }
      });
    }
    void prepareLocalNotifications(this.context).catch(() => {
      AppStorage.setOrCreate('t3LocalNotificationError', '通知设置读取失败');
    });
    void preparePushRegistration(this).catch(() => {});
    void prepareDrafts(this.context.filesDir);
    try {
      const store = prepareVoicePrefs(this.context.filesDir);
      voiceSession.setGrantProvider(store);
      store.subscribe(() => { voiceSession.onVoicePrefsChanged(); });
    } catch (_) {}
    if (privacyAccepted) {
      void prepareCloud(this.context, this.context.filesDir).catch((error: Error) => {
        AppStorage.setOrCreate('t3CloudError', error.message || 'T3 Connect 初始化失败');
      });
    }
    void prepareAppearance(this.context).catch(() => {
      hilog.warn(0x0000, 'Appearance', 'Unable to restore appearance');
    }).then(() => prefsReady).then(() => {
      const savedOrientation = parseDisplayOrientation(workspacePrefs.displayOrientation);
      initializeWindowLayoutStorage(savedOrientation);
      AppStorage.setOrCreate('t3AppearanceMode', currentAppearance);
      AppStorage.setOrCreate('t3SystemColorMode', this.context.config?.colorMode ?? -1);
      stage.loadContent('pages/Index').then(() => {
        this.mainWindow = stage.getMainWindowSync(); this.applyKeepAwake();
        this.mainWindow.getUIContext().setKeyboardAvoidMode(KeyboardAvoidMode.RESIZE);
        attachMainWindow(this.mainWindow, savedOrientation);
      }).catch(() => {
        client.disconnect('页面加载失败');
      });
    });
  }
  syncKeepAwake(): void {
    this.applyKeepAwake();
  }
  private applyKeepAwake(): void {
    const main = this.mainWindow;
    if (!main) return;
    const enabled = (this.keepAwake || keepAwakeTags.size > 0) && AppStorage.get<boolean>('t3Foreground') !== false;
    void main.setWindowKeepScreenOn(enabled).then(() => {
      if (this.keepAwake || keepAwakeTags.size > 0) hilog.info(0x0000, 'R1KeepAwake', 'windowKeepScreenOn=%{public}s', String(main.getWindowProperties().isKeepScreenOn));
    }).catch(() => { hilog.warn(0x0000, 'R1KeepAwake', 'Unable to change window keep-screen-on'); });
  }
  onForeground(): void {
    AppStorage.setOrCreate('t3Foreground', true);
    voiceSession.appMovedToForeground();
    this.applyKeepAwake();
    syncWindowLayoutMetrics(undefined, true);
    syncWindowAppearance(undefined, true);
    if (!isPrivacyConsentAccepted()) return;
    void cloud?.onForeground().catch(() => {});
    void environments?.resume(true).catch(() => { client.status = '请解锁后安全重连'; client.onUpdate(); });
  }
  onBackground(): void {
    AppStorage.setOrCreate('t3Foreground', false);
    voiceSession.appMovedToBackground();
    this.applyKeepAwake();
    cloud?.onBackground();
    environments?.suspend();
  }
  onConfigurationUpdate(newConfig: Configuration): void {
    const colorMode = newConfig.colorMode ?? -1;
    AppStorage.setOrCreate('t3SystemColorMode', colorMode);
    syncWindowLayoutMetrics();
    syncWindowAppearance(colorMode, true);
  }
  onWindowStageDestroy(): void {
    detachMainWindow();
  }
  onDestroy(): void {
    detachMainWindow();
    disposePushRegistration();
    voiceSession.dispose();
    if (activeEntryAbility === this) activeEntryAbility = undefined;
    keepAwakeTags.clear();
    stopNetworkMonitor();
    environments?.shutdown();
  }
}
