import { optionalRecord, record } from './Wire';

// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/secretRequest.ts
// - packages/contracts/src/secretReference.ts
// - packages/client-runtime/src/secretRequest.ts

export const PASTED_SECRET_MAX_CHARS: number = 4096;
export const SECRET_PROVIDER_SLUG_MAX_CHARS: number = 64;
export const SECRET_REFERENCE_PATH_MAX_CHARS: number = 1024;
export const SECRET_PROVIDER_SLUG_PATTERN: RegExp = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
export const SECRET_REFERENCE_PATH_PATTERN: RegExp = /^[^\r\n]+$/;

const CONTROL_CHAR_PATTERN: RegExp = /[\u0000-\u001f\u007f]/;
const PROMPT_SECRET_NAME_PATTERN: RegExp = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const DEFAULT_PROMPT_SECRET_NAME: string = 'SECRET';
const MAX_DETECT_INPUT_CHARS: number = 16384;

const PUBLIC_ENV_PREFIXES: string[] = [
  'NEXT_PUBLIC_',
  'NUXT_PUBLIC_',
  'EXPO_PUBLIC_',
  'PUBLIC_',
  'VITE_',
  'REACT_APP_',
  'VUE_APP_',
  'GATSBY_',
  'STORYBOOK_'
];

const ENV_ASSIGNMENT_PATTERN: RegExp =
  /^(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]{0,63})[ \t]*=[ \t]*(["']?)([^\s"'#]+)\2(?:[ \t]*#.*)?$/;

const PEM_PRIVATE_KEY_PATTERN: RegExp =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----[\s\S]{16,}-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----/;

const BEARER_TOKEN_PATTERN: RegExp = /^(?:Authorization:[ \t]*)?Bearer[ \t]+([A-Za-z0-9._~+/=-]{24,})$/i;

export interface StorePastedResult {
  file: string;
}

export interface SecretPasteScopeSnapshot {
  localId: string;
  environmentId: string;
  generation: number;
  threadId: string;
}

export function secretPasteScopeKey(scope: SecretPasteScopeSnapshot): string {
  return scope.localId + '|' + scope.environmentId + '|' + String(scope.generation) + '|' + scope.threadId;
}

export function secretPasteScopeMatches(
  pinned: SecretPasteScopeSnapshot | undefined,
  current: SecretPasteScopeSnapshot
): boolean {
  if (pinned === undefined) return false;
  return (
    pinned.localId.length > 0 &&
    pinned.environmentId.length > 0 &&
    pinned.threadId.length > 0 &&
    pinned.localId === current.localId &&
    pinned.environmentId === current.environmentId &&
    pinned.generation === current.generation &&
    pinned.threadId === current.threadId
  );
}

export const SECRET_REQUEST_FAILURE_REASONS: string[] = [
  'load_failed',
  'not_found',
  'already_answered',
  'fields_mismatch',
  'agent_stopped',
  'store_failed',
  'reference_unreadable',
  'record_failed',
  'invalid_ref',
  'read_failed',
  'ref_unavailable',
  'ref_expired',
  'consume_failed',
  'not_a_file_request'
];

const SECRET_FAILURE_MESSAGES: Record<string, string> = {
  'load_failed': '无法加载密钥请求',
  'not_found': '该密钥请求已不存在',
  'already_answered': '该密钥请求已被回答',
  'fields_mismatch': '此请求需要的字段与当前版本不一致，请更新应用后重试',
  'agent_stopped': '发起请求的智能体已停止，无法再使用该密钥',
  'store_failed': '无法保存密钥，请重试',
  'reference_unreadable': '无法从密钥提供方读取该密钥，请解锁后重试或直接输入密钥值',
  'record_failed': '密钥已保存，但未能更新请求状态',
  'invalid_ref': '该密钥引用无效',
  'read_failed': '无法读取该密钥',
  'ref_unavailable': '该密钥引用已被使用或不存在，请重新请求并提供密钥',
  'ref_expired': '该密钥引用已过期，请重新请求并提供密钥',
  'consume_failed': '无法使用该密钥引用，请重试',
  'not_a_file_request': '该密钥未以文件模式保存，无法供终端命令读取'
};

/**
 * Pure ArkTS-safe equivalent of upstream `secretRequestPageUrl`.
 * Accepts only `http://` or `https://` URLs with a valid non-empty host.
 */
export function secretRequestPageUrl(value: string): string | null {
  if (typeof value !== 'string') return null;
  if (CONTROL_CHAR_PATTERN.test(value)) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) return null;

  const schemeMatch = /^(https?):\/\//i.exec(trimmed);
  if (schemeMatch === null) return null;
  const scheme = schemeMatch[1].toLowerCase();
  const rest = trimmed.slice(schemeMatch[0].length);

  let authorityEnd = rest.length;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest.charAt(i);
    if (ch === '/' || ch === '?' || ch === '#') {
      authorityEnd = i;
      break;
    }
    if (ch === '\\') {
      return null;
    }
  }
  const authority = rest.slice(0, authorityEnd);
  if (authority.length === 0) return null;

  const firstAt = authority.indexOf('@');
  const lastAt = authority.lastIndexOf('@');
  if (firstAt !== lastAt) return null;
  const hostPort = lastAt >= 0 ? authority.slice(lastAt + 1) : authority;
  if (hostPort.length === 0) return null;

  if (hostPort.startsWith('[')) {
    const closeIdx = hostPort.indexOf(']');
    if (closeIdx <= 1) return null;
    const ipv6 = hostPort.slice(1, closeIdx);
    if (!ipv6.includes(':') || !/^[0-9a-fA-F:.]+$/.test(ipv6)) return null;
    const suffix = hostPort.slice(closeIdx + 1);
    if (suffix.length > 0) {
      const portMatch = /^:(\d{1,5})$/.exec(suffix);
      if (portMatch === null) return null;
      const port = Number.parseInt(portMatch[1], 10);
      if (!Number.isFinite(port) || port < 1 || port > 65535) return null;
    }
  } else {
    if (hostPort.includes('[') || hostPort.includes(']')) return null;
    const colonIdx = hostPort.indexOf(':');
    let host = hostPort;
    if (colonIdx >= 0) {
      host = hostPort.slice(0, colonIdx);
      const portStr = hostPort.slice(colonIdx + 1);
      if (!/^\d{1,5}$/.test(portStr)) return null;
      const port = Number.parseInt(portStr, 10);
      if (!Number.isFinite(port) || port < 1 || port > 65535) return null;
    }
    if (host.length === 0 || host.length > 253) return null;
    if (host.startsWith('.') || host.includes('..')) return null;
    if (/[\u0000-\u0020#%/:<>?@[\\\]^|"'`\u007f]/.test(host)) return null;
    const normalizedHost = host.endsWith('.') ? host.slice(0, host.length - 1) : host;
    if (normalizedHost.length === 0) return null;
    const labels = normalizedHost.split('.');
    for (const label of labels) {
      if (label.length === 0 || label.length > 63) return null;
      if (label.startsWith('-') || label.endsWith('-')) return null;
      if (!/^[a-zA-Z0-9_\u0080-\uffff-]+$/.test(label)) return null;
    }
  }

  return scheme + '://' + rest;
}

function readCapabilityFlag(configOrCapabilities: Object | undefined, key: string): boolean {
  const root = optionalRecord(configOrCapabilities);
  if (root === undefined) return false;
  if (typeof root[key] === 'boolean') {
    return root[key] === true;
  }
  const directCaps = optionalRecord(root.capabilities);
  if (directCaps !== undefined && typeof directCaps[key] === 'boolean') {
    return directCaps[key] === true;
  }
  const environment = optionalRecord(root.environment);
  const envCaps = optionalRecord(environment !== undefined ? environment.capabilities : undefined);
  if (envCaps !== undefined && typeof envCaps[key] === 'boolean') {
    return envCaps[key] === true;
  }
  const descriptor = optionalRecord(root.descriptor);
  const descCaps = optionalRecord(descriptor !== undefined ? descriptor.capabilities : undefined);
  if (descCaps !== undefined && typeof descCaps[key] === 'boolean') {
    return descCaps[key] === true;
  }
  return false;
}

export function supportsPastedSecretFiles(configOrCapabilities: Object | undefined): boolean {
  return readCapabilityFlag(configOrCapabilities, 'pastedSecretFiles');
}

export function supportsPastedSecretReferences(configOrCapabilities: Object | undefined): boolean {
  return readCapabilityFlag(configOrCapabilities, 'pastedSecretReferences');
}

export function supportsSecretRequestReferences(configOrCapabilities: Object | undefined): boolean {
  return readCapabilityFlag(configOrCapabilities, 'secretRequestReferences');
}

function uniqueCharCount(text: string): number {
  const seen = new Set<string>();
  for (let i = 0; i < text.length; i++) {
    seen.add(text.charAt(i));
  }
  return seen.size;
}

function hasHighEntropyBody(body: string): boolean {
  if (body.length < 12) return false;
  if (uniqueCharCount(body) < 6) return false;
  const hasLower = /[a-z]/.test(body);
  const hasUpper = /[A-Z]/.test(body);
  const hasDigit = /\d/.test(body);
  const classCount = (hasLower ? 1 : 0) + (hasUpper ? 1 : 0) + (hasDigit ? 1 : 0);
  if (classCount < 2) return false;

  const hyphenMatches = body.match(/-/g);
  const hyphenCount = hyphenMatches !== null ? hyphenMatches.length : 0;
  if (hyphenCount >= 4 && !hasDigit) return false;
  if (hyphenCount >= 5 && hyphenCount / body.length > 0.08) {
    if (/(?:^|-)[a-z]{3,}(?:-|$)/.test(body) && /(?:^|-)[A-Z][a-z]{2,}(?:-|$)/.test(body)) {
      return false;
    }
  }
  return true;
}

function isPublicEnvName(name: string): boolean {
  const upper = name.toUpperCase();
  for (const prefix of PUBLIC_ENV_PREFIXES) {
    if (upper.startsWith(prefix)) return true;
  }
  return false;
}

/**
 * Classifies high-confidence pasted credentials while avoiding false positives on prose/code.
 * Returns an empty string when not detected; NEVER includes or echoes any matched secret text.
 */
export function detectSecretPasteKind(text: string): string {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_DETECT_INPUT_CHARS) return '';

  if (PEM_PRIVATE_KEY_PATTERN.test(trimmed)) {
    return 'PEM 私钥';
  }

  // Remaining credential shapes are single-line values (or single-line env assignments / Bearer headers).
  if (/[\r\n]/.test(trimmed)) return '';

  const bearerMatch = BEARER_TOKEN_PATTERN.exec(trimmed);
  if (bearerMatch !== null) {
    const bearerToken = bearerMatch[1];
    if (
      /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}$/.test(bearerToken) ||
      hasHighEntropyBody(bearerToken)
    ) {
      return 'Bearer 令牌';
    }
    return '';
  }

  let candidate = trimmed;
  const assignMatch = ENV_ASSIGNMENT_PATTERN.exec(trimmed);
  if (assignMatch !== null) {
    if (isPublicEnvName(assignMatch[1])) return '';
    candidate = assignMatch[3];
  }

  if (/\s/.test(candidate) || candidate.length < 16) return '';

  if (/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(7)) ? 'Anthropic API 密钥' : '';
  }
  if (/^sk-or-v1-[0-9a-f]{64}$/.test(candidate)) {
    return uniqueCharCount(candidate.slice(9)) >= 6 ? 'OpenRouter API 密钥' : '';
  }
  if (/^sk-(?:(?:proj|svcacct|admin)-)?[A-Za-z0-9_-]{20,}$/.test(candidate)) {
    const body = candidate.replace(/^sk-(?:(?:proj|svcacct|admin)-)?/, '');
    return hasHighEntropyBody(body) ? 'OpenAI API 密钥' : '';
  }
  if (/^(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}$/.test(candidate)) {
    const body = candidate.replace(/^(?:sk|rk)_(?:live|test)_/, '');
    return hasHighEntropyBody(body) ? 'Stripe 密钥' : '';
  }
  if (/^gsk_[A-Za-z0-9]{20,}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(4)) ? 'Groq API 密钥' : '';
  }
  if (/^github_pat_[A-Za-z0-9_]{30,}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(11)) ? 'GitHub 访问令牌' : '';
  }
  if (/^gh[pousr]_[A-Za-z0-9]{28,}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(4)) ? 'GitHub 访问令牌' : '';
  }
  if (/^glpat-[A-Za-z0-9_-]{16,}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(6)) ? 'GitLab 访问令牌' : '';
  }
  if (/^xox[bpa]-[A-Za-z0-9-]{20,}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(5)) ? 'Slack 令牌' : '';
  }
  if (/^AKIA[0-9A-Z]{16}$/.test(candidate)) {
    return uniqueCharCount(candidate.slice(4)) >= 5 ? 'AWS 访问密钥' : '';
  }
  if (/^AIza[0-9A-Za-z_-]{35}$/.test(candidate)) {
    return hasHighEntropyBody(candidate.slice(4)) ? 'Google API 密钥' : '';
  }
  if (/^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}$/.test(candidate)) {
    return 'JWT 令牌';
  }

  return '';
}

export function looksLikeSecretPaste(text: string): boolean {
  return detectSecretPasteKind(text).length > 0;
}

export function buildStorePastedValuePayload(threadId: string, value: string): Record<string, Object> {
  const trimmedThreadId = typeof threadId === 'string' ? threadId.trim() : '';
  if (trimmedThreadId.length === 0) {
    throw new Error('缺少有效的会话标识');
  }
  const trimmedValue = typeof value === 'string' ? value.trim() : '';
  if (trimmedValue.length === 0) {
    throw new Error('密钥值不能为空');
  }
  if (trimmedValue.length > PASTED_SECRET_MAX_CHARS) {
    throw new Error('密钥内容超过 4096 个字符上限');
  }
  const payload: Record<string, Object> = {
    'threadId': trimmedThreadId,
    'value': trimmedValue
  };
  return payload;
}

export function buildStorePastedReferencePayload(
  threadId: string,
  provider: string,
  reference: string,
  supportsReferences: boolean
): Record<string, Object> {
  if (!supportsReferences) {
    throw new Error('当前服务端不支持密钥提供方引用，请直接输入密钥值');
  }
  const trimmedThreadId = typeof threadId === 'string' ? threadId.trim() : '';
  if (trimmedThreadId.length === 0) {
    throw new Error('缺少有效的会话标识');
  }
  const trimmedProvider = typeof provider === 'string' ? provider.trim() : '';
  if (
    trimmedProvider.length === 0 ||
    trimmedProvider.length > SECRET_PROVIDER_SLUG_MAX_CHARS ||
    !SECRET_PROVIDER_SLUG_PATTERN.test(trimmedProvider)
  ) {
    throw new Error('密钥提供方标识无效');
  }
  const trimmedReference = typeof reference === 'string' ? reference.trim() : '';
  if (
    trimmedReference.length === 0 ||
    trimmedReference.length > SECRET_REFERENCE_PATH_MAX_CHARS ||
    !SECRET_REFERENCE_PATH_PATTERN.test(trimmedReference)
  ) {
    throw new Error('密钥引用路径无效');
  }
  const refObj: Record<string, Object> = {
    'provider': trimmedProvider,
    'reference': trimmedReference
  };
  const payload: Record<string, Object> = {
    'threadId': trimmedThreadId,
    'reference': refObj
  };
  return payload;
}

export function parseStorePastedResult(raw: Object): StorePastedResult {
  const row = record(raw);
  if (typeof row.file !== 'string') {
    throw new Error('服务端返回的密钥文件路径无效');
  }
  const trimmedFile = row.file.trim();
  if (trimmedFile.length === 0 || CONTROL_CHAR_PATTERN.test(trimmedFile)) {
    throw new Error('服务端返回的密钥文件路径无效');
  }
  return { file: trimmedFile };
}

/**
 * Formats the prompt reference matching upstream `pastedSecretReference(name, file)`:
 * `${name} (saved in \`${file}\`; read it inside commands and never print it)`
 * Contains ONLY a safe identifier name and the stored file path, NEVER any raw secret value.
 */
export function formatStoredSecretPromptReference(filePath: string, name?: string): string {
  const trimmedPath = typeof filePath === 'string' ? filePath.trim() : '';
  if (
    trimmedPath.length === 0 ||
    trimmedPath.includes('`') ||
    CONTROL_CHAR_PATTERN.test(trimmedPath)
  ) {
    throw new Error('密钥文件路径无效');
  }
  let safeName = DEFAULT_PROMPT_SECRET_NAME;
  if (typeof name === 'string') {
    const candidate = name.trim();
    if (
      candidate.length > 0 &&
      PROMPT_SECRET_NAME_PATTERN.test(candidate) &&
      !looksLikeSecretPaste(candidate)
    ) {
      safeName = candidate;
    }
  }
  return safeName + ' (saved in `' + trimmedPath + '`; read it inside commands and never print it)';
}

export function pastedSecretErrorMessage(reason: string, provider?: string): string {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason === 'reference_unreadable') {
    const rawProvider = typeof provider === 'string' ? provider.trim() : '';
    const safeProvider =
      rawProvider.length > 0 &&
      rawProvider.length <= SECRET_PROVIDER_SLUG_MAX_CHARS &&
      !CONTROL_CHAR_PATTERN.test(rawProvider)
        ? rawProvider
        : '';
    if (safeProvider.length > 0) {
      return '无法从密钥提供方「' + safeProvider + '」读取该密钥，请解锁后重试或直接输入密钥值';
    }
    return SECRET_FAILURE_MESSAGES.reference_unreadable;
  }
  if (Object.prototype.hasOwnProperty.call(SECRET_FAILURE_MESSAGES, trimmedReason)) {
    return SECRET_FAILURE_MESSAGES[trimmedReason];
  }
  return '密钥操作失败，请重试';
}

/**
 * Maps an RPC or runtime error during pasted-secret submission to a safe Chinese message.
 * Never surfaces raw transport/encoding messages that could echo a pasted secret value.
 */
export function safePastedSecretSubmitError(error: Object | undefined, provider?: string): string {
  const row = optionalRecord(error);
  if (row !== undefined) {
    const tag = typeof row.errorTag === 'string'
      ? row.errorTag
      : (typeof row._tag === 'string' ? row._tag : '');
    const reason = typeof row.errorReason === 'string'
      ? row.errorReason
      : (typeof row.reason === 'string' ? row.reason : '');
    const errProvider = typeof row.provider === 'string' && row.provider.trim().length > 0
      ? row.provider.trim()
      : provider;
    if (tag === 'EnvironmentAuthorizationError') {
      return '当前连接没有保存密钥或读取密钥引用的权限';
    }
    if (reason.length > 0 && Object.prototype.hasOwnProperty.call(SECRET_FAILURE_MESSAGES, reason)) {
      return pastedSecretErrorMessage(reason, errProvider);
    }
  }
  return SECRET_FAILURE_MESSAGES.store_failed;
}
