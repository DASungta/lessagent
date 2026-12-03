import { fileIo } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';

export const PRIVACY_CONSENT_VERSION = 2;

export interface PrivacyConsentRecord {
  schemaVersion: number;
  acceptedVersion: number;
  acceptedAt: string;
  pushKitDisclosed?: boolean;
}

export const PRIVACY_POLICY_SUMMARY: string =
  '欢迎使用简码（LessAgent）。本应用是由独立开发者维护的非官方第三方远程研发工作区客户端（兼容 T3 Code 服务端协议），与 T3 Tools Inc.（Ping Labs）及华为技术有限公司无任何隶属、授权或背书关系，仅在您主动添加连接环境或点击使用具体功能时处理必要信息。语音输入默认在本机设备端离线识别，您也可在「设置 → 语音」中显式授权使用已配对宿主机环境、您自备 API Key 的第三方云端转写（OpenAI / xAI / OpenRouter）及已配对环境的文本润色，并可随时切回本机。';

export const PRIVACY_POLICY_DETAIL: string =
  '简码（LessAgent）隐私声明与独立说明\n\n' +
  '1. 独立非官方声明与数据流向\n' +
  '简码（LessAgent）是由独立开发者维护的非官方第三方远程研发工作区与 Coding Agent 操控客户端，与 T3 Tools Inc.（Ping Labs）及华为技术有限公司无任何隶属、授权或背书关系；本应用兼容 T3 Code 服务端协议，内置开源许可副本（MIT · T3 Tools Inc.）仅用于说明协议与代码参考来源。本应用作为移动端瘦客户端运行，不内置开发者自有业务后台，不接入任何第三方统计或广告 SDK。在您同意本隐私声明后，应用会调用系统华为 Push Kit 获取设备推送令牌（Push Token），仅用于您主动配置自建推送桥接服务（harmony-push-bridge）时接收任务状态提醒，应用不会自动向开发者服务器上传该令牌。您的项目文件、代码片段、会话内容及语音数据仅在您本地设备与您主动配对连接的目标服务端（或您主动登录的兼容中继服务，以及您在「设置 → 语音」中显式授权并配置 API Key 的第三方云端转写服务）之间传输。\n\n' +
  '2. 权限用途与最小必要原则\n' +
  '• 网络与网络状态（INTERNET / GET_NETWORK_INFO）：用于连接您手动添加或扫码配对的目标服务端，并在网络切换时自动重连。\n' +
  '• 相机（CAMERA，按需申请）：仅在您进入「扫码配对」页面并点击允许后开启，用于识别配对二维码；不拍照、不录像、不上传图像。\n' +
  '• 麦克风（MICROPHONE，按需申请）：仅在您点击语音输入按钮并开始录音后申请。默认使用本机设备端离线识别，音频不离开本机；您也可在「设置 → 语音」中显式二次授权，将录音发往您指定的已配对宿主机环境进行本地模型转写，或通过已配对环境使用您配置的 API Key 调用第三方云端转写服务（OpenAI / xAI / OpenRouter），并可按需开启已配对环境的文本润色模型整理口述文本。您可随时切回「本机（端侧离线）」或关闭润色；所有语音结果仅写入可编辑草稿，永不自动发送。\n' +
  '• 剪贴板：仅通过系统安全粘贴按钮（PasteButton）在您主动点击时读取剪贴板中的上下文片段，不做后台静默读取。\n' +
  '• 华为 Push Kit 推送令牌与通知（同意本声明后启用）：用于获取本机推送令牌并接收您自建桥接服务发出的后台任务状态提醒（等待审批、等待输入、完成或失败）。推送令牌仅保存在本机沙箱并在「设置 → 任务通知」中脱敏展示，供您手动复制到自建桥接配置；默认通知载荷不包含对话内容、错误详情或项目路径。\n\n' +
  '3. 本地存储与凭据安全\n' +
  '连接路径、草稿与偏好设置保存在应用沙箱目录；连接凭据及令牌使用系统安全资产存储（AssetStoreKit）加密保存在本机，移除环境或卸载应用时一并清理。\n\n' +
  '4. 您的选择与控制\n' +
  '您可以在应用内随时禁用或移除已连接环境、切换回本机端侧离线语音识别、关闭文本润色、清理本地缓存，或在系统设置中撤回相机、麦克风与通知权限。如不同意本隐私声明，可点击「不同意并退出」关闭应用。';

export function privacyConsentRecord(value: Object): PrivacyConsentRecord | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, Object>;
  if (row.schemaVersion !== 1 || typeof row.acceptedVersion !== 'number' ||
    !Number.isSafeInteger(row.acceptedVersion) || typeof row.acceptedAt !== 'string' || !row.acceptedAt) {
    return undefined;
  }
  const record: PrivacyConsentRecord = {
    schemaVersion: 1,
    acceptedVersion: row.acceptedVersion,
    acceptedAt: row.acceptedAt
  };
  if (row.pushKitDisclosed === true) {
    record.pushKitDisclosed = true;
  }
  return record;
}

export class PrivacyConsentStore {
  private path: string;
  constructor(filesDir: string) { this.path = filesDir + '/privacy-consent-v1.json'; }

  load(): PrivacyConsentRecord | undefined {
    try {
      const parsed = JSON.parse(fileIo.readTextSync(this.path)) as Object;
      const record = privacyConsentRecord(parsed);
      if (!record || record.acceptedVersion < PRIVACY_CONSENT_VERSION) return undefined;
      return record;
    } catch (error) {
      if ((error as BusinessError).code === 13900002) return undefined;
      return undefined;
    }
  }

  save(record: PrivacyConsentRecord): void {
    const valid = privacyConsentRecord(record);
    if (!valid) throw new Error('隐私同意记录无效');
    const content = JSON.stringify(valid);
    const temporary = this.path + '.tmp';
    const file = fileIo.openSync(temporary, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    try {
      fileIo.writeSync(file.fd, content);
      fileIo.fsyncSync(file.fd);
    } finally {
      fileIo.closeSync(file);
    }
    if (fileIo.readTextSync(temporary) !== content) throw new Error('隐私同意记录回读校验失败');
    fileIo.renameSync(temporary, this.path);
  }
}

let consentStore: PrivacyConsentStore | undefined = undefined;
let privacyAccepted: boolean = false;
let pushConsentAccepted: boolean = false;

export function preparePrivacyConsent(filesDir: string): boolean {
  consentStore = new PrivacyConsentStore(filesDir);
  const loaded = consentStore.load();
  privacyAccepted = loaded !== undefined;
  // Upgrading users with pre-Push-Kit v2 records must explicitly confirm Push Kit disclosure before getToken().
  pushConsentAccepted = loaded !== undefined && loaded.pushKitDisclosed === true;
  return privacyAccepted;
}

export function isPrivacyConsentAccepted(): boolean {
  return privacyAccepted;
}

export function isPushConsentAccepted(): boolean {
  return privacyAccepted && pushConsentAccepted;
}

export function acceptPrivacyConsent(): void {
  const next: PrivacyConsentRecord = {
    schemaVersion: 1,
    acceptedVersion: PRIVACY_CONSENT_VERSION,
    acceptedAt: new Date().toISOString(),
    pushKitDisclosed: true
  };
  if (consentStore) consentStore.save(next);
  privacyAccepted = true;
  pushConsentAccepted = true;
}

export function acceptPushKitConsent(): void {
  if (!privacyAccepted) {
    acceptPrivacyConsent();
    return;
  }
  const existing = consentStore?.load();
  const next: PrivacyConsentRecord = {
    schemaVersion: 1,
    acceptedVersion: PRIVACY_CONSENT_VERSION,
    acceptedAt: existing?.acceptedAt || new Date().toISOString(),
    pushKitDisclosed: true
  };
  if (consentStore) consentStore.save(next);
  pushConsentAccepted = true;
}
