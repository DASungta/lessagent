// Pure TS helpers for HarmonyOS Push Kit token masking, error diagnosis, and foreground ALERT payload parsing.

import { NotificationTarget, parseNotificationWantParameters } from './LocalNotifications';

export interface ForegroundPushAlert {
  target: NotificationTarget;
  title: string;
  body: string;
  notifyId: number;
}

export function maskPushToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  if (clean.length <= 12) {
    return clean.slice(0, 3) + '…' + clean.slice(-3) + '（' + String(clean.length) + ' 字符）';
  }
  return clean.slice(0, 8) + '…' + clean.slice(-8) + '（' + String(clean.length) + ' 字符）';
}

export function diagnosePushKitError(code: number | undefined, fallbackMessage: string = ''): string {
  if (code === 1000900010) {
    return '应用身份校验失败（1000900010）：请确认 module.json5 的 client_id、AGC 证书指纹与含 Push 能力的手动签名 Profile（.p7b）一致，首次切换手动签名调试前请先卸载自动签名旧包。';
  }
  if (code === 1000900011) {
    return '当前网络不可用（1000900011），请检查网络后点击“刷新推送令牌”重试。';
  }
  if (code === 1000900012) {
    return 'AGC 推送服务权限未开通或签名 Profile 未包含 Push 能力（1000900012），请确认已使用含 push.base_service 的 .p7b 重新打包。';
  }
  if (code === 1000900013) {
    return '当前地区不支持跨区获取推送令牌（1000900013）。';
  }
  if (code === 1000900014) {
    return '当前设备或模拟器不支持获取 Push Kit 令牌（1000900014），请在鸿蒙真机上验证。';
  }
  if (code === 1000900008 || code === 1000900009 || code === 1000900001) {
    return '华为推送服务连接异常（代码 ' + String(code) + '），已静默降级，可稍后重试。';
  }
  if (code === 1000900005) {
    return '推送消息监听器已注册（1000900005）。';
  }
  if (typeof code === 'number' && Number.isFinite(code)) {
    return '获取推送令牌失败（代码 ' + String(code) + '），已静默降级。';
  }
  return fallbackMessage.trim() || '推送服务初始化失败，已静默降级。';
}

function asObject(value: Object | undefined | null): Record<string, Object> | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, Object>;
}

function parseJsonObject(raw: string): Record<string, Object> | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 65536) return undefined;
  try {
    return asObject(JSON.parse(trimmed) as Object);
  } catch (_) {
    return undefined;
  }
}

function cleanText(value: Object | undefined, maxLen: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function parseForegroundPushPayload(
  payloadType: string,
  payloadData: string
): ForegroundPushAlert | null {
  if (payloadType !== 'ALERT' && payloadType !== 'DEFAULT') return null;
  const parsed = parseJsonObject(payloadData);
  if (!parsed) return null;
  const notification = asObject(parsed.notification);
  const clickAction = notification ? asObject(notification.clickAction) : undefined;
  const candidateParams: Object[] = [];
  if (clickAction && clickAction.data !== undefined && clickAction.data !== null) {
    candidateParams.push(clickAction.data);
  }
  if (parsed.data !== undefined && parsed.data !== null && parsed.data !== '') {
    candidateParams.push(parsed.data);
  }
  let target: NotificationTarget | null = null;
  for (let i = 0; i < candidateParams.length; i += 1) {
    const candidate = candidateParams[i];
    const paramsObj = typeof candidate === 'string' ? parseJsonObject(candidate) : asObject(candidate);
    if (!paramsObj) continue;
    try {
      const resolved = parseNotificationWantParameters(undefined, paramsObj, undefined);
      if (resolved) {
        target = resolved;
        break;
      }
    } catch (_) {}
  }
  if (!target) return null;
  const title = cleanText(notification ? notification.title : undefined, 128) || '简码';
  const body = cleanText(notification ? notification.body : undefined, 256) || '有一个任务状态更新，点击查看会话。';
  const rawNotifyId = notification ? notification.notifyId : undefined;
  const notifyId = typeof rawNotifyId === 'number' && Number.isSafeInteger(rawNotifyId) && rawNotifyId > 0
    ? rawNotifyId : 0;
  return { target, title, body, notifyId };
}
