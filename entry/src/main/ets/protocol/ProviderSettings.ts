import { compactArray, record, objects } from './Wire';

export interface ProviderModelView { id: string; name: string; hidden?: boolean; legacy?: boolean; isCustom?: boolean; }
export interface ProviderView {
  id: string; name: string; driver: string; status: string; authStatus: string;
  enabled: boolean; installed: boolean; allowed: boolean; canAuthenticate: boolean; models: ProviderModelView[];
}
export interface ProviderAuthView {
  instanceId: string; phase: string; flowId: string; interactionId: string; type: string;
  url: string; code: string; requiresConsent: boolean; acceptsCallback: boolean; callbackKind: string; expiresAt: number;
}
export const PROVIDER_CALLBACK_MAX_LENGTH: number = 4096;
function optionalObj(value: Object | undefined): Record<string, Object> {
  return value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)
    ? {} as Record<string, Object> : value as Record<string, Object>;
}
function isProviderModelCustom(
  settings: Record<string, Object>,
  instanceId: string,
  slug: string,
  model: Record<string, Object>
): boolean {
  if (model.isCustom === true) return true;
  const customModels = optionalObj(optionalObj(optionalObj(settings.providerInstances)[instanceId]).config).customModels;
  if (!Array.isArray(customModels)) return false;
  for (const item of customModels as Object[]) {
    if (typeof item === 'string' && item === slug) return true;
    if (item !== null && typeof item === 'object' && !Array.isArray(item) && optionalObj(item).slug === slug) return true;
  }
  return false;
}
function isProviderModelHidden(
  settings: Record<string, Object>,
  instanceId: string,
  slug: string,
  model: Record<string, Object>
): boolean {
  if (model.hidden === true) return true;
  if (isProviderModelCustom(settings, instanceId, slug, model)) return false;
  const prefs = optionalObj(optionalObj(settings.providerModelPreferences)[instanceId]);
  return Array.isArray(prefs.hiddenModels) && (prefs.hiddenModels as Object[]).includes(slug);
}
function safeText(value: Object | undefined, fallback: string = ''): string {
  return typeof value === 'string' ? value.slice(0, 256) : fallback;
}
function identity(value: Object | undefined, optional: boolean = false): string {
  if (optional && (value === null || value === undefined)) return '';
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > 256 || /[\u0000-\u001f]/.test(value)) throw new Error('身份字段无效');
  return value;
}
export function providerCatalog(config: Object, expectedEnvironment: string): ProviderView[] {
  const root = record(config);
  if (record(root.environment).environmentId !== expectedEnvironment || !expectedEnvironment) throw new Error('环境身份不一致');
  const settings = optionalObj(root.settings);
  const policy = root.managedPolicy ? record(root.managedPolicy) : {} as Record<string, Object>;
  const limits = policy.limits ? record(policy.limits) : {} as Record<string, Object>;
  const providerLimits = limits.providers ? record(limits.providers) : {} as Record<string, Object>;
  const allowed = providerLimits.allowedDrivers;
  const seen: string[] = [];
  return objects(root.providers).map((item: Object): ProviderView => {
    const row = record(item); const id = identity(row.instanceId);
    if (!id || seen.includes(id)) throw new Error('Provider 身份无效');
    seen.push(id);
    const setup = row.setup ? record(row.setup) : {} as Record<string, Object>;
    const auth = row.auth ? record(row.auth) : {} as Record<string, Object>;
    const parsedModels = compactArray(row.models, (value: Object): ProviderModelView => {
      const model = record(value);
      const slug = safeText(model.slug);
      if (!slug) throw new Error('模型标识无效');
      const entry: ProviderModelView = { id: slug, name: safeText(model.name, slug) };
      if (isProviderModelCustom(settings, id, slug, model)) entry.isCustom = true;
      if (model.isLegacy === true || model.legacy === true) entry.legacy = true;
      if (isProviderModelHidden(settings, id, slug, model)) entry.hidden = true;
      return entry;
    });
    const orderRaw = optionalObj(optionalObj(settings.providerModelPreferences)[id]).modelOrder;
    if (Array.isArray(orderRaw) && (orderRaw as Object[]).length > 0) {
      const order = new Map<string, number>();
      for (let i = 0; i < (orderRaw as Object[]).length; i += 1) {
        const slug = (orderRaw as Object[])[i];
        if (typeof slug === 'string' && slug && !order.has(slug)) order.set(slug, i);
      }
      parsedModels.sort((a: ProviderModelView, b: ProviderModelView) => {
        const ra = order.has(a.id) ? order.get(a.id)! : Number.MAX_SAFE_INTEGER;
        const rb = order.has(b.id) ? order.get(b.id)! : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    }
    return { id, name: safeText(row.displayName, id), driver: safeText(row.driver),
      status: safeText(row.status, 'unknown'), authStatus: safeText(auth.status, 'unknown'),
      enabled: row.enabled === true, installed: row.installed === true,
      allowed: !Array.isArray(allowed) || allowed.includes(row.driver), canAuthenticate: setup.canAuthenticate === true,
      models: parsedModels };
  });
}
export function providerStatus(provider: ProviderView): string {
  if (!provider.allowed) return '组织策略不可用';
  if (!provider.enabled) return '已停用';
  if (!provider.installed) return '尚未安装';
  if (provider.authStatus === 'unauthenticated') return '尚未登录';
  if (provider.status === 'error') return '连接异常';
  if (provider.status === 'warning') return '需要检查';
  if (provider.authStatus === 'authenticated') return '已登录';
  return provider.status === 'ready' ? '就绪 · 登录状态未知' : '状态未知';
}
export function providerSignInUrl(value: Object | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > 16384 || /[\s\\\u0000-\u001f]/.test(value) ||
    !/^https?:\/\/[^/?#@]+(?:[/?#].*)?$/i.test(value)) throw new Error('登录地址无效');
  return value;
}
export function providerAuthView(value: Object, instanceId: string): ProviderAuthView {
  const row = record(value);
  if (row.instanceId !== instanceId) throw new Error('登录状态身份不匹配');
  const phases = ['idle', 'starting', 'waiting', 'verifying', 'succeeded', 'failed', 'cancelled'];
  if (!phases.includes(String(row.phase))) throw new Error('登录状态不受支持');
  const interaction = row.interaction ? record(row.interaction) : {} as Record<string, Object>;
  const type = safeText(interaction.type);
  const expiresAt = row.expiresAt === null || row.expiresAt === undefined ? 0 : Date.parse(String(row.expiresAt));
  if (!Number.isFinite(expiresAt)) throw new Error('登录期限无效');
  const acceptsCallback = type === 'browser' && interaction.acceptsCallback === true;
  const rawCallbackKind = type === 'browser' ? interaction.callbackKind : undefined;
  const callbackKind: string = rawCallbackKind === 'code' ? 'code' : (rawCallbackKind === 'url' ? 'url' : '');
  return { instanceId, phase: row.phase as string, flowId: identity(row.flowId, true),
    interactionId: identity(interaction.id, true), type,
    url: providerSignInUrl(type === 'browser' || type === 'deviceCode' ? interaction.url : type ? undefined : row.authorizationUrl),
    code: type === 'deviceCode' ? safeText(interaction.userCode) : '',
    requiresConsent: type === 'browser' && interaction.requiresConsent === true,
    acceptsCallback, callbackKind, expiresAt };
}
export function validateProviderCallbackInput(raw: string, callbackKind: string): string {
  const isCode = callbackKind === 'code';
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    throw new Error(isCode ? '请粘贴一次性验证码' : '请粘贴回调链接');
  }
  if (trimmed.length > PROVIDER_CALLBACK_MAX_LENGTH) {
    throw new Error(isCode ? '一次性验证码超过长度上限，请重新复制' : '回调链接超过长度上限，请重新复制');
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error(isCode ? '一次性验证码包含无效字符，请重新粘贴' : '回调链接包含无效字符，请重新粘贴');
  }
  if (isCode) {
    if (/\s/.test(trimmed)) {
      throw new Error('一次性验证码不能包含空白字符，请重新粘贴');
    }
    return trimmed;
  }
  if (/[\s\\]/.test(trimmed) || !/^https?:\/\/[^/?#@\s]+(?:[/?#].*)?$/i.test(trimmed)) {
    throw new Error('回调链接格式无效，请粘贴完整的 http(s) 回调地址');
  }
  return trimmed;
}
export function providerAuthCompletePayload(
  instanceId: string,
  flowId: string,
  interactionId: string,
  callbackValue: string,
  callbackKind: string
): Record<string, Object> {
  const cleanInstanceId = identity(instanceId);
  const cleanFlowId = identity(flowId);
  identity(interactionId, true);
  const callbackUrl = validateProviderCallbackInput(callbackValue, callbackKind);
  const payload: Record<string, Object> = {
    instanceId: cleanInstanceId,
    flowId: cleanFlowId,
    callbackUrl
  };
  return payload;
}
export function providerAuthActive(state: ProviderAuthView): boolean {
  return ['starting', 'waiting', 'verifying'].includes(state.phase) && (!state.expiresAt || state.expiresAt > Date.now());
}
export function providerAuthLabel(state: ProviderAuthView): string {
  if (state.expiresAt && state.expiresAt <= Date.now() && ['starting', 'waiting', 'verifying'].includes(state.phase)) return '登录已过期，请取消后重试';
  switch (state.phase) {
    case 'idle': return '尚未开始登录';
    case 'starting': return '正在准备登录';
    case 'waiting': return '等待你完成验证';
    case 'verifying': return '服务端正在验证';
    case 'succeeded': return '服务端确认登录成功，请刷新模型目录';
    case 'failed': return '登录失败，请检查服务端后重试';
    case 'cancelled': return '服务端确认已取消';
    default: return '状态未知';
  }
}

export type UsageLimitSourceKind = 'http' | 'cliproxy';

export interface UsageLimitSourceEntry {
  id: string;
  kind: UsageLimitSourceKind;
  label: string;
  url: string;
  enabled: boolean;
}

export interface ValidatedUsageLimitSourceInput {
  kind: UsageLimitSourceKind;
  url: string;
  managementKey: string;
  label: string;
}

function extractHttpEndpointHost(url: string): string {
  const match = /^https?:\/\/(\[[\da-fA-F:.]+\]|[^/?#@\s:]+(?::\d+)?)(?:[/?#].*)?$/i.exec(url);
  return match ? match[1] : '';
}

export function parseUsageLimitSources(config: Object): UsageLimitSourceEntry[] {
  const root = optionalObj(config);
  const settings = optionalObj(root.settings);
  const rawSources = optionalObj(settings.usageLimitSources);
  const entries: UsageLimitSourceEntry[] = [];
  for (const id of Object.keys(rawSources)) {
    const raw = rawSources[id];
    if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const row = raw as Record<string, Object>;
    const kind = row.kind === 'http' ? 'http' : (row.kind === 'cliproxy' ? 'cliproxy' : '');
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    if (!kind || !url) continue;
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    entries.push({
      id,
      kind,
      label,
      url,
      enabled: row.enabled !== false
    });
  }
  return entries;
}

export function validateUsageLimitSourceInput(
  kind: UsageLimitSourceKind,
  rawUrl: string,
  rawManagementKey: string,
  rawLabel: string
): ValidatedUsageLimitSourceInput {
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const managementKey = typeof rawManagementKey === 'string' ? rawManagementKey.trim() : '';
  const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';
  if (!url) {
    throw new Error(kind === 'http' ? '请填写 HTTP 配额源网址' : '请填写 CLI Proxy 地址');
  }
  if (url.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(url)) {
    throw new Error('网址格式无效，请检查是否包含空白或非法字符');
  }
  if (/^https?:\/\/[^/?#]*@/i.test(url)) {
    throw new Error('网址不能包含内嵌用户名或密码');
  }
  const host = extractHttpEndpointHost(url);
  if (!host) {
    throw new Error('请填写完整的 http:// 或 https:// 网址');
  }
  if (kind === 'cliproxy' && !managementKey) {
    throw new Error('CLI Proxy 需要填写管理密钥');
  }
  if (managementKey.length > 4096 || /[\u0000-\u001f\u007f]/.test(managementKey)) {
    throw new Error('密钥或 Token 包含无效字符或超过长度上限');
  }
  if (label.length > 128 || /[\u0000-\u001f\u007f]/.test(label)) {
    throw new Error('名称不能超过 128 个字符且不能包含控制字符');
  }
  return { kind, url, managementKey, label };
}

export function usageLimitSourceIdFromUrl(
  url: string,
  existing: UsageLimitSourceEntry[],
  kind: UsageLimitSourceKind = 'http'
): string {
  const saved = existing.find((entry: UsageLimitSourceEntry) => entry.kind === kind && entry.url === url);
  if (saved) return saved.id;
  const host = extractHttpEndpointHost(url) || url;
  const slug = host
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = kind + '-' + (slug || 'source');
  const existingIds = new Set<string>(existing.map((entry: UsageLimitSourceEntry) => entry.id));
  let id = base;
  for (let suffix = 2; existingIds.has(id); suffix += 1) {
    id = base + '-' + String(suffix);
  }
  return id;
}

export function buildAddUsageLimitSourcePatch(
  kind: UsageLimitSourceKind,
  rawUrl: string,
  rawManagementKey: string,
  rawLabel: string,
  existing: UsageLimitSourceEntry[]
): Record<string, Object> {
  const validated = validateUsageLimitSourceInput(kind, rawUrl, rawManagementKey, rawLabel);
  const id = usageLimitSourceIdFromUrl(validated.url, existing, validated.kind);
  const config: Record<string, Object> = {
    kind: validated.kind,
    url: validated.url,
    managementKey: validated.managementKey,
    enabled: true
  };
  if (validated.label) {
    config.label = validated.label;
  }
  const sourcesPatch: Record<string, Object> = {};
  sourcesPatch[id] = config;
  return { usageLimitSources: sourcesPatch };
}

export function buildRemoveUsageLimitSourcePatch(id: string): Record<string, Object> {
  const cleanId = identity(id);
  const sourcesPatch: Record<string, Object> = {};
  sourcesPatch[cleanId] = null as Object;
  return { usageLimitSources: sourcesPatch };
}
