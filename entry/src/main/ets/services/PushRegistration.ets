import { pushService, pushCommon } from '@kit.PushKit';
import { common, UIAbility } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { isPushConsentAccepted } from './PrivacyConsent';
import {
  getDeliveredNotificationOutcome,
  isViewingNotificationThread,
  publishForegroundPushFallback
} from './LocalNotifications';
import { notificationEventKey } from '../protocol/LocalNotifications';
import {
  ForegroundPushAlert,
  diagnosePushKitError,
  maskPushToken,
  parseForegroundPushPayload
} from '../protocol/PushKit';

const PUSH_PREFS_NAME = 'push-registration';
const FOREGROUND_FALLBACK_DELAY_MS = 3000;

let boundAbility: UIAbility | undefined = undefined;
let boundContext: common.UIAbilityContext | undefined = undefined;
let tokenUpdateRegistered: boolean = false;
let receiveMessageRegistered: boolean = false;
let currentToken: string = '';
let tokenChangedFlag: boolean = false;
let refreshInFlight: Promise<string> | undefined = undefined;
const fallbackTimers: Map<string, number> = new Map();

function pushLog(message: string): void {
  hilog.info(0x0000, 'PushRegistration', '%{public}s', message);
}

function setPushState(state: string, status: string, error: string = '', errorCode: number = 0): void {
  AppStorage.setOrCreate('t3PushState', state);
  AppStorage.setOrCreate('t3PushStatus', status);
  AppStorage.setOrCreate('t3PushError', error);
  AppStorage.setOrCreate('t3PushErrorCode', errorCode);
}

function syncTokenStorage(token: string, changed: boolean, updatedAt: string): void {
  AppStorage.setOrCreate('t3PushTokenMasked', maskPushToken(token));
  AppStorage.setOrCreate('t3PushTokenChanged', changed);
  AppStorage.setOrCreate('t3PushUpdatedAt', updatedAt);
}

async function loadPersistedPushState(): Promise<void> {
  if (!boundContext) return;
  try {
    const store = await preferences.getPreferences(boundContext, PUSH_PREFS_NAME);
    const saved = await store.get('lastToken', '');
    const changed = await store.get('tokenChanged', false);
    const updatedAt = await store.get('updatedAt', '');
    if (typeof saved === 'string' && saved.trim()) {
      currentToken = saved.trim();
      tokenChangedFlag = changed === true;
      syncTokenStorage(currentToken, tokenChangedFlag, typeof updatedAt === 'string' ? updatedAt : '');
    }
  } catch (_) {}
}

async function persistToken(token: string, changed: boolean, updatedAt: string): Promise<void> {
  if (!boundContext) return;
  try {
    const store = await preferences.getPreferences(boundContext, PUSH_PREFS_NAME);
    await store.put('lastToken', token);
    await store.put('tokenChanged', changed);
    await store.put('updatedAt', updatedAt);
    await store.flush();
  } catch (_) {}
}

async function handleTokenObtained(nextRaw: string, source: string): Promise<string> {
  const nextToken = nextRaw.trim();
  if (!nextToken) {
    setPushState('error', '推送令牌为空', '华为 Push Kit 返回空令牌，请稍后重试', 0);
    return '';
  }
  const previousToken = currentToken;
  const changed = previousToken !== '' && previousToken !== nextToken;
  if (changed) {
    tokenChangedFlag = true;
  }
  currentToken = nextToken;
  const updatedAt = new Date().toLocaleTimeString();
  await persistToken(currentToken, tokenChangedFlag, updatedAt);
  syncTokenStorage(currentToken, tokenChangedFlag, updatedAt);
  if (tokenChangedFlag) {
    setPushState('ready', '推送令牌已变更，请更新 harmony-push-bridge 配置', '', 0);
  } else {
    setPushState('ready', source === 'tokenUpdate' ? '推送令牌已自动刷新' : '已获取华为 Push Kit 推送令牌', '', 0);
  }
  pushLog('Push token ready (' + source + ', masked=' + maskPushToken(currentToken) + ')');
  return currentToken;
}

function scheduleForegroundFallback(alert: ForegroundPushAlert): void {
  // P1 #9: Key by stable eventId so two separate approvals on the same thread never cancel each other.
  const key = notificationEventKey(
    alert.target.environmentId,
    alert.target.threadId,
    alert.target.kind,
    alert.target.eventId
  );
  if (getDeliveredNotificationOutcome(alert.target) !== undefined) {
    pushLog('foregroundFallback skipped=alreadyDelivered env=' + alert.target.environmentId + ' thread=' + alert.target.threadId + ' notifyId=' + String(alert.notifyId));
    AppStorage.setOrCreate('t3PushLastForegroundFallback',
      new Date().toLocaleTimeString() + ' · 同一事件本地已处理，跳过兜底');
    return;
  }
  const existing = fallbackTimers.get(key);
  if (existing !== undefined) {
    clearTimeout(existing);
    fallbackTimers.delete(key);
  }
  pushLog('foregroundFallback scheduled env=' + alert.target.environmentId + ' thread=' + alert.target.threadId + ' kind=' + (alert.target.kind || '') + ' eventId=' + (alert.target.eventId || '') + ' notifyId=' + String(alert.notifyId));
  const timer = setTimeout(() => {
    fallbackTimers.delete(key);
    if (isViewingNotificationThread(alert.target)) {
      pushLog('foregroundFallback skipped=viewing env=' + alert.target.environmentId + ' thread=' + alert.target.threadId);
      AppStorage.setOrCreate('t3PushLastForegroundFallback',
        new Date().toLocaleTimeString() + ' · 前台已停留目标会话，跳过兜底');
      return;
    }
    const outcome = getDeliveredNotificationOutcome(alert.target);
    if (outcome !== undefined) {
      pushLog('foregroundFallback skipped=localHandled outcome=' + outcome + ' env=' + alert.target.environmentId + ' thread=' + alert.target.threadId);
      AppStorage.setOrCreate('t3PushLastForegroundFallback',
        new Date().toLocaleTimeString() + ' · 本地通知内核已处理，跳过兜底');
      return;
    }
    pushLog('foregroundFallback publishing env=' + alert.target.environmentId + ' thread=' + alert.target.threadId + ' notifyId=' + String(alert.notifyId));
    AppStorage.setOrCreate('t3PushLastForegroundFallback',
      new Date().toLocaleTimeString() + ' · 本地未投递该事件，已用本地通知兜底');
    void publishForegroundPushFallback(alert.target, alert.title, alert.body).catch(() => {});
  }, FOREGROUND_FALLBACK_DELAY_MS) as number;
  fallbackTimers.set(key, timer);
}

function summarizePushPayloadShape(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  try {
    const parsed = JSON.parse(trimmed) as Object;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'nonObject(' + typeof parsed + ')';
    }
    const root = parsed as Record<string, Object>;
    const rootKeys = Object.keys(root);
    const parts: string[] = ['root={' + rootKeys.join(',') + '}'];
    const notif = root['notification'];
    if (notif && typeof notif === 'object' && !Array.isArray(notif)) {
      const notifObj = notif as Record<string, Object>;
      parts.push('notification={' + Object.keys(notifObj).join(',') + '}');
      const ca = notifObj['clickAction'];
      if (ca && typeof ca === 'object' && !Array.isArray(ca)) {
        const caObj = ca as Record<string, Object>;
        parts.push('clickAction={' + Object.keys(caObj).join(',') + '}');
        const caData = caObj['data'];
        if (typeof caData === 'string') {
          try {
            const parsedCaData = JSON.parse(caData) as Object;
            if (parsedCaData && typeof parsedCaData === 'object' && !Array.isArray(parsedCaData)) {
              parts.push('clickAction.data:json{' + Object.keys(parsedCaData as Record<string, Object>).join(',') + '}');
            }
          } catch (_) {
            parts.push('clickAction.data:str(' + String(caData.length) + ')');
          }
        } else if (caData && typeof caData === 'object' && !Array.isArray(caData)) {
          parts.push('clickAction.data:obj{' + Object.keys(caData as Record<string, Object>).join(',') + '}');
        }
      }
    }
    const rootData = root['data'];
    if (typeof rootData === 'string') {
      try {
        const parsedRootData = JSON.parse(rootData) as Object;
        if (parsedRootData && typeof parsedRootData === 'object' && !Array.isArray(parsedRootData)) {
          parts.push('data:json{' + Object.keys(parsedRootData as Record<string, Object>).join(',') + '}');
        }
      } catch (_) {
        parts.push('data:str(' + String(rootData.length) + ')');
      }
    } else if (rootData && typeof rootData === 'object' && !Array.isArray(rootData)) {
      parts.push('data:obj{' + Object.keys(rootData as Record<string, Object>).join(',') + '}');
    }
    return parts.join(' ');
  } catch (_) {
    return 'rawLen=' + String(trimmed.length);
  }
}

function handleForegroundPushPayload(payload: pushCommon.PushPayload): void {
  const payloadType = payload ? String(payload.type ?? '') : '';
  const payloadData = payload && typeof payload.data === 'string' ? payload.data : '';
  const alert = parseForegroundPushPayload(payloadType, payloadData);
  pushLog('receiveMessage(DEFAULT) type=' + payloadType + ' parsed=' + String(alert !== null) + ' ' + summarizePushPayloadShape(payloadData));
  if (!alert) return;
  scheduleForegroundFallback(alert);
}

// P1 #16: Track each listener independently and retry only failed registrations.
function registerPushListeners(ability: UIAbility): void {
  if (!tokenUpdateRegistered) {
    try {
      pushService.on('tokenUpdate', ability, (nextToken: string): void => {
        void handleTokenObtained(nextToken, 'tokenUpdate').catch(() => {});
      });
      tokenUpdateRegistered = true;
    } catch (error) {
      const code = (error as BusinessError).code;
      pushLog('tokenUpdate listener retryable failure code=' + String(code ?? 'unknown'));
    }
  }
  if (!receiveMessageRegistered) {
    try {
      pushService.receiveMessage('DEFAULT', ability, (payload: pushCommon.PushPayload): void => {
        handleForegroundPushPayload(payload);
      });
      receiveMessageRegistered = true;
    } catch (error) {
      const code = (error as BusinessError).code;
      if (code === 1000900005) {
        receiveMessageRegistered = true;
      } else {
        pushLog('receiveMessage(DEFAULT) retryable failure code=' + String(code ?? 'unknown'));
      }
    }
  }
}

export function bindPushAbility(ability: UIAbility): void {
  boundAbility = ability;
  boundContext = ability.context;
  if (!isPushConsentAccepted()) {
    setPushState('pending_consent', '同意 Push Kit 隐私说明后获取推送令牌', '', 0);
  }
}

export async function preparePushRegistration(ability: UIAbility): Promise<void> {
  bindPushAbility(ability);
  await loadPersistedPushState();
  // P0 #4: Upgrading users with old v2 consent records (without pushKitDisclosed) must confirm before getToken().
  if (!isPushConsentAccepted()) {
    setPushState('pending_consent', '同意 Push Kit 隐私说明后获取推送令牌', '', 0);
    return;
  }
  registerPushListeners(ability);
  await refreshPushToken(false).catch(() => {});
}

export function onPrivacyConsentAcceptedForPush(): Promise<string> {
  if (!isPushConsentAccepted()) return Promise.resolve('');
  if (boundAbility) {
    registerPushListeners(boundAbility);
  }
  return refreshPushToken(false).catch(() => '');
}

export async function refreshPushToken(forceRecreate: boolean = false): Promise<string> {
  if (!isPushConsentAccepted()) {
    setPushState('pending_consent', '请先确认 Push Kit 隐私说明后再获取推送令牌', '', 0);
    throw new Error('请先确认 Push Kit 隐私说明后再获取推送令牌');
  }
  if (refreshInFlight) return refreshInFlight;
  const run = (async (): Promise<string> => {
    if (boundAbility) registerPushListeners(boundAbility);
    setPushState('loading', forceRecreate ? '正在重置并获取推送令牌…' : '正在获取推送令牌…', '', 0);
    try {
      if (forceRecreate) {
        try { await pushService.deleteToken(); } catch (_) {}
      }
      const token = await pushService.getToken();
      return await handleTokenObtained(token, forceRecreate ? 'recreate' : 'getToken');
    } catch (error) {
      const code = (error as BusinessError).code;
      const numericCode = typeof code === 'number' ? code : 0;
      const detail = diagnosePushKitError(typeof code === 'number' ? code : undefined, (error as Error).message || '');
      setPushState('error', '推送令牌获取失败（已静默降级）', detail, numericCode);
      pushLog('getToken failed code=' + String(numericCode));
      return '';
    }
  })();
  refreshInFlight = run;
  try {
    return await run;
  } finally {
    if (refreshInFlight === run) refreshInFlight = undefined;
  }
}

export function getCurrentPushToken(): string {
  return currentToken;
}

// P1 #16: Clear tokenChangedFlag ONLY if the copied token still matches the current token.
export async function acknowledgePushTokenChanged(copiedToken?: string): Promise<void> {
  if (!tokenChangedFlag) return;
  if (copiedToken !== undefined && copiedToken !== currentToken) return;
  tokenChangedFlag = false;
  const updatedAt = AppStorage.get<string>('t3PushUpdatedAt') || new Date().toLocaleTimeString();
  await persistToken(currentToken, false, updatedAt);
  syncTokenStorage(currentToken, false, updatedAt);
  if (currentToken) {
    setPushState('ready', '已获取华为 Push Kit 推送令牌', '', 0);
  }
}

export function disposePushRegistration(): void {
  fallbackTimers.forEach((timer: number) => {
    clearTimeout(timer);
  });
  fallbackTimers.clear();
  if (tokenUpdateRegistered) {
    try { pushService.off('tokenUpdate'); } catch (_) {}
    tokenUpdateRegistered = false;
  }
  receiveMessageRegistered = false;
  boundAbility = undefined;
  boundContext = undefined;
}
