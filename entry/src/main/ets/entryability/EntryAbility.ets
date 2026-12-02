import { prepareLocalNotifications, acceptNotificationWant } from '../services/LocalNotifications';
import { acceptIncomingShare } from '../services/ShareInbox';
import { acceptShortcutWant } from '../services/ShortcutInbox';
import { prepareAppearance } from '../services/Appearance';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { acceptPairingLink } from '../services/PairingInbox';
import { acceptCloudCallback } from '../services/CloudCallbackInbox';
import { cloud, prepareCloud } from '../services/CloudManager';
import { Configuration, UIAbility, Want } from '@kit.AbilityKit';
import { client } from '../services/T3Client';
import { environments, prepareEnvironments } from '../services/EnvironmentRegistry';
import { startNetworkMonitor, stopNetworkMonitor } from '../services/NetworkMonitor';
import { preparePrivacyConsent, isPrivacyConsentAccepted } from '../services/PrivacyConsent';
import { prepareWorkspacePreferences } from '../services/WorkspacePrefs';
import { prepareDrafts } from '../storage/DraftStore';
import { prepareVoicePrefs } from '../storage/VoicePrefsStore';
import { sweepPdfPreviewCache } from '../services/PdfPreviewCache';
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

export default class EntryAbility extends UIAbility {
  private mainWindow: window.Window | undefined = undefined;
  private keepAwake: boolean = false;
  onCreate(want: Want): void {
    if (acceptShortcutWant(want)) return;
    activeEntryAbility = this;
    voiceSession.setKeepAwakeHandlers(acquireKeepAwake, releaseKeepAwake);
    this.keepAwake = want.parameters?.['r1KeepAwake'] === true;
    acceptNotificationWant(want);
    void acceptIncomingShare(want);
    const incomingUri = want.uri || '';
    if (!acceptCloudCallback(incomingUri)) acceptPairingLink(incomingUri);
  }
  onNewWant(want: Want): void {
    if (acceptShortcutWant(want)) return;
    if (want.parameters?.['r1KeepAwake'] !== undefined) this.keepAwake = want.parameters['r1KeepAwake'] === true;
    acceptNotificationWant(want);
    void acceptIncomingShare(want);
    this.applyKeepAwake();
    const incomingUri = want.uri || '';
    if (!acceptCloudCallback(incomingUri)) acceptPairingLink(incomingUri);
  }
  onWindowStageCreate(stage: window.WindowStage): void {
    activeEntryAbility = this;
    voiceSession.setKeepAwakeHandlers(acquireKeepAwake, releaseKeepAwake);
    try { sweepPdfPreviewCache(this.context.cacheDir); } catch (_) {}
    preparePrivacyConsent(this.context.filesDir);
    const privacyAccepted = isPrivacyConsentAccepted();
    AppStorage.setOrCreate('t3PrivacyAccepted', privacyAccepted);
    prepareEnvironments(this.context.filesDir);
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
      AppStorage.setOrCreate('t3SystemColorMode', this.context.config?.colorMode ?? -1);
      stage.loadContent('pages/Index').then(() => {
        this.mainWindow = stage.getMainWindowSync(); this.applyKeepAwake();
        this.mainWindow.getUIContext().setKeyboardAvoidMode(KeyboardAvoidMode.RESIZE);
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
    AppStorage.setOrCreate('t3SystemColorMode', newConfig.colorMode ?? -1);
  }
  onDestroy(): void {
    voiceSession.dispose();
    if (activeEntryAbility === this) activeEntryAbility = undefined;
    keepAwakeTags.clear();
    stopNetworkMonitor();
    environments?.shutdown();
  }
}
