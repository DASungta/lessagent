import { common, Want, wantAgent, bundleManager } from '@kit.AbilityKit';
import { notificationManager } from '@kit.NotificationKit';
import { preferences } from '@kit.ArkData';
import { BusinessError } from '@kit.BasicServicesKit';
import {
  LOCAL_COMPLETION_CONFIRM_DELAY_MS,
  NotificationTarget,
  NOTIFICATION_ACTION,
  NOTIFICATION_PAYLOAD_VERSION,
  NOTIFICATION_TARGET_TTL_MS,
  ShellNotificationInput,
  ShellNotificationAlert,
  ShellNotificationTracker,
  computeNotifyId,
  notificationEventKey,
  notificationTarget,
  parseNotificationWantParameters,
  sameNotificationTarget
} from '../protocol/LocalNotifications';

export type DeliveryOutcome = 'published' | 'viewing';

export interface PendingNotificationEntry {
  target: NotificationTarget;
  revision: number;
}

const MAX_DELIVERED_EVENTS = 512;

const shellTracker = new ShellNotificationTracker(LOCAL_COMPLETION_CONFIRM_DELAY_MS);
const deliveredEvents: Map<string, DeliveryOutcome> = new Map();
const ownedLocalNotifyIds: Set<number> = new Set();
let confirmTimer: number = 0;
let context: common.UIAbilityContext | undefined = undefined;
let enabled: boolean = false;
let generation: number = 0;
let visible: NotificationTarget | undefined = undefined;
let pendingTarget: NotificationTarget | undefined = undefined;
let pendingTargetReceivedAt: number = 0;
let pendingTargetRevision: number = 0;
let validTarget: (target: NotificationTarget) => boolean = () => false;

function notificationStatus(message: string): void {
  AppStorage.setOrCreate('t3LocalNotificationStatus', new Date().toLocaleTimeString() + ' · ' + message);
}

function recordDeliveredEvent(target: NotificationTarget, outcome: DeliveryOutcome): void {
  const exactKey = notificationEventKey(target.environmentId, target.threadId, target.kind, target.eventId);
  if (deliveredEvents.size >= MAX_DELIVERED_EVENTS && !deliveredEvents.has(exactKey)) {
    const first = deliveredEvents.keys().next();
    if (!first.done) deliveredEvents.delete(first.value);
  }
  deliveredEvents.set(exactKey, outcome);
}

export function getDeliveredNotificationOutcome(target: NotificationTarget): DeliveryOutcome | undefined {
  const exactKey = notificationEventKey(target.environmentId, target.threadId, target.kind, target.eventId);
  const direct = deliveredEvents.get(exactKey);
  if (direct !== undefined) return direct;
  // Backward compatibility when a payload omits eventId (e.g. legacy test-push): match only when eventId is absent.
  if (!target.eventId) {
    const prefix = target.environmentId + '|' + target.threadId + '|' + (target.kind || '') + '|';
    let found: DeliveryOutcome | undefined = undefined;
    deliveredEvents.forEach((outcome: DeliveryOutcome, key: string) => {
      if (found === undefined && key.startsWith(prefix)) found = outcome;
    });
    return found;
  }
  return undefined;
}

function scheduleConfirmFlush(nextAtMs: number): void {
  if (confirmTimer) {
    clearTimeout(confirmTimer);
    confirmTimer = 0;
  }
  if (nextAtMs <= 0) return;
  const delay = Math.max(10, nextAtMs - Date.now());
  confirmTimer = setTimeout(() => {
    confirmTimer = 0;
    void flushPendingLocalCompletions().catch(() => {});
  }, delay) as number;
}

async function flushPendingLocalCompletions(): Promise<void> {
  const result = shellTracker.flushConfirmedCompletions(Date.now());
  scheduleConfirmFlush(result.nextConfirmAtMs);
  for (let i = 0; i < result.alerts.length; i += 1) {
    const alert: ShellNotificationAlert = result.alerts[i];
    await publishLocalNotification(alert.target, alert.copy.title, alert.copy.body, true);
  }
}

export async function localNotificationPermission(): Promise<boolean> {
  return notificationManager.isNotificationEnabled();
}

export async function requestSystemNotificationPermission(): Promise<boolean> {
  if (!context) throw new Error('通知尚未初始化');
  await notificationManager.requestEnableNotification(context);
  return notificationManager.isNotificationEnabled();
}

export async function prepareLocalNotifications(abilityContext: common.UIAbilityContext): Promise<void> {
  context = abilityContext;
  const store = await preferences.getPreferences(abilityContext, 'local-notifications');
  enabled = (await store.get('enabled', false)) === true;
  AppStorage.setOrCreate('t3LocalNotificationsEnabled', enabled);
}

export function configureNotificationTargets(validate: (target: NotificationTarget) => boolean): void {
  validTarget = validate;
}

export function setVisibleNotificationThread(target: NotificationTarget | undefined): void {
  visible = target;
}

export function isViewingNotificationThread(target: NotificationTarget): boolean {
  return AppStorage.get<boolean>('t3Foreground') !== false &&
    visible !== undefined &&
    sameNotificationTarget(target, visible);
}

export function pruneObservedNotificationEnvironment(localId: string): void {
  shellTracker.pruneEnvironment(localId);
}

export function pauseObservedNotificationEnvironment(localId: string): void {
  shellTracker.pauseEnvironment(localId);
}

export function lastObservedNotificationChangeSeq(
  localId: string,
  environmentId: string,
  connectionGeneration: number,
  liveSyncEpoch: number
): number {
  return shellTracker.lastObservedChangeSeq(localId, environmentId, connectionGeneration, liveSyncEpoch);
}

export function localNotificationsEnabled(): boolean {
  return enabled;
}

export async function setLocalNotificationsEnabled(value: boolean): Promise<void> {
  if (!context) throw new Error('通知尚未初始化');
  if (value) {
    await notificationManager.requestEnableNotification(context);
    if (!await notificationManager.isNotificationEnabled()) throw new Error('系统尚未允许通知');
  }
  const store = await preferences.getPreferences(context, 'local-notifications');
  await store.put('enabled', value);
  try { await store.flush(); }
  catch (_) { await store.put('enabled', enabled); await store.flush(); throw new Error('通知设置保存失败'); }
  enabled = value;
  generation++;
  AppStorage.setOrCreate('t3LocalNotificationsEnabled', enabled);
  notificationStatus(value ? '在线任务通知已启用，等待新的会话状态变化' : '在线任务通知已关闭');
  if (!value) {
    if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = 0; }
    shellTracker.clear();
    // P1 #10: Cancel ONLY notifications owned by local online notifications, never system Push Kit alerts.
    const toCancel = Array.from(ownedLocalNotifyIds);
    ownedLocalNotifyIds.clear();
    for (let i = 0; i < toCancel.length; i += 1) {
      try { await notificationManager.cancel(toCancel[i]); } catch (_) {}
    }
  }
}

function buildWantParameters(target: NotificationTarget): Record<string, Object> {
  const params: Record<string, Object> = {};
  params['t3v'] = NOTIFICATION_PAYLOAD_VERSION;
  params['environmentId'] = target.environmentId;
  params['threadId'] = target.threadId;
  if (target.localId) params['localId'] = target.localId;
  if (target.kind) params['kind'] = target.kind;
  if (target.eventId) params['eventId'] = target.eventId;
  return params;
}

async function publishLocalNotification(
  target: NotificationTarget,
  title: string,
  text: string,
  requireOptIn: boolean
): Promise<boolean> {
  if (!context) return false;
  if (getDeliveredNotificationOutcome(target) !== undefined) {
    return false;
  }
  if (isViewingNotificationThread(target)) {
    recordDeliveredEvent(target, 'viewing');
    notificationStatus('已观察到状态变化；当前会话正在前台显示，已抑制通知');
    return false;
  }
  if (requireOptIn && !enabled) {
    // Do NOT record deliveredEvents here so foreground Push Kit fallback is not swallowed when local toggle is OFF.
    notificationStatus('已观察到状态变化；在线任务通知未启用');
    return false;
  }
  if (requireOptIn && !validTarget(target)) {
    notificationStatus('已观察到状态变化；目标不在当前可用环境会话中');
    return false;
  }
  const version = generation;
  let stage = '检查系统权限';
  try {
    if (!await notificationManager.isNotificationEnabled()) {
      notificationStatus('系统通知权限未开启，未发布');
      return false;
    }
    stage = '创建点击操作';
    const id = computeNotifyId(target.environmentId, target.threadId);
    const app = bundleManager.getBundleInfoForSelfSync(0);
    const agent = await wantAgent.getWantAgent({
      wants: [{
        bundleName: app.name,
        abilityName: 'EntryAbility',
        action: NOTIFICATION_ACTION,
        parameters: buildWantParameters(target)
      }],
      operationType: wantAgent.OperationType.START_ABILITY,
      requestCode: id,
      wantAgentFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG]
    });
    if (getDeliveredNotificationOutcome(target) !== undefined) return false;
    if (requireOptIn && (!enabled || version !== generation || !validTarget(target))) {
      notificationStatus('设置或目标已变化，取消发布');
      return false;
    }
    if (isViewingNotificationThread(target)) {
      recordDeliveredEvent(target, 'viewing');
      notificationStatus('当前会话正在前台显示，取消发布');
      return false;
    }
    stage = '提交系统通知';
    await notificationManager.publish({
      id,
      notificationSlotType: notificationManager.SlotType.SERVICE_INFORMATION,
      content: {
        notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: { title, text }
      },
      wantAgent: agent,
      tapDismissed: true,
      autoDeletedTime: Date.now() + 24 * 60 * 60 * 1000
    });
    if (requireOptIn && (!enabled || version !== generation || !validTarget(target))) {
      await notificationManager.cancel(id);
      notificationStatus('发布后目标或设置变化，已撤销通知');
      return false;
    }
    if (requireOptIn) ownedLocalNotifyIds.add(id);
    recordDeliveredEvent(target, 'published');
    notificationStatus(requireOptIn ? '系统已接受通知；是否展示由系统通知设置决定' : '前台推送兜底通知已提交');
    AppStorage.setOrCreate('t3LocalNotificationPublishedAt', new Date().toLocaleTimeString());
    AppStorage.setOrCreate('t3LocalNotificationError', '');
    return true;
  } catch (error) {
    const code = (error as BusinessError).code;
    const detail = stage + '失败' + (typeof code === 'number' ? '（代码 ' + String(code) + '）' : '');
    notificationStatus(detail);
    AppStorage.setOrCreate('t3LocalNotificationError', detail);
    return false;
  }
}

export async function observeShellNotifications(input: ShellNotificationInput): Promise<void> {
  const result = shellTracker.observeEnvironment(input, Date.now());
  scheduleConfirmFlush(result.nextConfirmAtMs);
  if (result.baselined) {
    if (enabled) notificationStatus('连接基线已更新，不补发历史状态');
    return;
  }
  for (let i = 0; i < result.alerts.length; i += 1) {
    const alert: ShellNotificationAlert = result.alerts[i];
    await publishLocalNotification(alert.target, alert.copy.title, alert.copy.body, true);
  }
}

export async function publishForegroundPushFallback(
  target: NotificationTarget,
  title: string,
  body: string
): Promise<boolean> {
  const checked = notificationTarget(target);
  return publishLocalNotification(checked, title, body, false);
}

// Returns true when this Want was a notification tap or thread deep link (valid or invalid), so URI routing does not misclassify it.
export function acceptNotificationWant(want: Want): boolean {
  try {
    const parsed = parseNotificationWantParameters(want.action, want.parameters, want.uri);
    if (parsed === null) return false;
    pendingTarget = parsed;
    pendingTargetReceivedAt = Date.now();
    pendingTargetRevision += 1;
    AppStorage.setOrCreate('t3NotificationTapStatus', new Date().toLocaleTimeString() + ' · 已收到有效通知点击，等待会话定位');
    AppStorage.setOrCreate('t3NotificationTargetError', '');
    AppStorage.setOrCreate('t3NotificationTargetRevision', pendingTargetRevision);
    return true;
  } catch (_) {
    pendingTarget = undefined;
    pendingTargetReceivedAt = 0;
    pendingTargetRevision += 1;
    AppStorage.setOrCreate('t3NotificationTapStatus', new Date().toLocaleTimeString() + ' · 通知点击目标无效');
    AppStorage.setOrCreate('t3NotificationTargetError', '通知目标无效');
    AppStorage.setOrCreate('t3NotificationTargetRevision', pendingTargetRevision);
    return true;
  }
}

export function peekNotificationEntry(nowMs: number = Date.now()): PendingNotificationEntry | undefined {
  if (!pendingTarget) return undefined;
  const elapsed = nowMs - pendingTargetReceivedAt;
  if (elapsed < 0 || elapsed >= NOTIFICATION_TARGET_TTL_MS) {
    pendingTarget = undefined;
    pendingTargetReceivedAt = 0;
    AppStorage.setOrCreate('t3NotificationTapStatus', new Date().toLocaleTimeString() + ' · 通知跳转已超时，已自动取消');
    return undefined;
  }
  return {
    target: notificationTarget(pendingTarget),
    revision: pendingTargetRevision
  };
}

export function peekNotificationTarget(nowMs: number = Date.now()): NotificationTarget | undefined {
  const entry = peekNotificationEntry(nowMs);
  return entry ? entry.target : undefined;
}

export function clearNotificationTarget(expectedRevision?: number): void {
  if (expectedRevision !== undefined && expectedRevision !== pendingTargetRevision) return;
  pendingTarget = undefined;
  pendingTargetReceivedAt = 0;
}
