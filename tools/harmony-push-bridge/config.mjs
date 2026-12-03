import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { DEFAULT_CONTENT_MODE, normalizeContentMode } from './notification-format.mjs';

export const DEFAULT_ACTION = 'com.dasungta.lessagent.OPEN_THREAD_NOTIFICATION';
export const DEFAULT_CATEGORY = 'WORK';
export const DEFAULT_TOKEN_URI = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
export const DEFAULT_PUSH_BASE_URL = 'https://push-api.cloud.huawei.com/v3';
export const EXPIRY_WARN_DAYS = 5;

export function expandHome(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  if (filePath === '~') return os.homedir();
  if (filePath.startsWith('~/')) return path.join(os.homedir(), filePath.slice(2));
  return filePath;
}

export function resolvePathFromConfig(configPath, targetPath) {
  const expanded = expandHome(targetPath);
  if (!expanded) return '';
  if (path.isAbsolute(expanded)) return expanded;
  return path.resolve(path.dirname(path.resolve(configPath)), expanded);
}

export function maskSecret(value) {
  if (!value || typeof value !== 'string') return '(empty)';
  const trimmed = value.trim();
  if (trimmed.length <= 10) return trimmed.slice(0, 2) + '…' + trimmed.slice(-2);
  return trimmed.slice(0, 6) + '…' + trimmed.slice(-6) + ` (${trimmed.length} chars)`;
}

export function normalizeServerBase(raw) {
  if (typeof raw !== 'string') throw new Error('Invalid server base URL');
  const trimmed = raw.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Server base URL must use http:// or https://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Server base URL must not contain credentials');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export function parsePairingInput(rawUrl, explicitCode = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('Pairing URL or base URL is required');
  let targetUrl = trimmed;
  if (/^(?:lessagent|t3code):\/\/pair(?:[/?]|$)/i.test(trimmed)) {
    const wrapper = new URL(trimmed);
    const embedded = wrapper.searchParams.get('pairingUrl') || '';
    if (!embedded) throw new Error('Wrapper link is missing pairingUrl parameter');
    targetUrl = embedded;
  }
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(targetUrl)
    ? targetUrl
    : (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#]|$)/.test(targetUrl) || targetUrl.startsWith('[')
      ? 'http://' + targetUrl
      : 'https://' + targetUrl);
  const parsed = new URL(withScheme);
  const hashParams = new URLSearchParams(parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash);
  const embeddedCode = (hashParams.get('token') || parsed.searchParams.get('token') || '').trim();
  const hostOverride = (parsed.searchParams.get('host') || '').trim();
  const effectiveOrigin = hostOverride && embeddedCode ? normalizeServerBase(hostOverride) : normalizeServerBase(`${parsed.protocol}//${parsed.host}`);
  const code = String(explicitCode || '').trim() || embeddedCode;
  if (!code) throw new Error('Pairing code/token is required (pass --code or include #token=... in URL)');
  return { baseUrl: effectiveOrigin, code };
}

export function writeFileAtomicSync(targetPath, content, mode = 0o600) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const fd = fs.openSync(tmpPath, 'wx', mode);
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.chmodSync(tmpPath, mode);
  } catch (_) {}
  fs.renameSync(tmpPath, targetPath);
}

export function checkFilePermissions(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const mode = stat.mode & 0o777;
    const tooOpen = (mode & 0o077) !== 0;
    return { exists: true, mode, modeOctal: mode.toString(8).padStart(3, '0'), tooOpen };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { exists: false, mode: 0, modeOctal: '', tooOpen: false };
    throw err;
  }
}

export function loadServiceAccount(serviceAccountPath) {
  const resolved = expandHome(serviceAccountPath);
  if (!resolved) throw new Error('serviceAccountPath is required');
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  const required = ['project_id', 'key_id', 'sub_account', 'private_key'];
  for (const field of required) {
    if (typeof raw[field] !== 'string' || !raw[field].trim()) {
      throw new Error(`Service Account JSON missing required field: ${field}`);
    }
  }
  if (!raw.private_key.includes('BEGIN') || !raw.private_key.includes('PRIVATE KEY')) {
    throw new Error('Service Account JSON private_key is not a valid PEM private key');
  }
  return {
    path: resolved,
    projectId: raw.project_id.trim(),
    keyId: raw.key_id.trim(),
    subAccount: raw.sub_account.trim(),
    privateKey: raw.private_key,
    tokenUri: typeof raw.token_uri === 'string' && raw.token_uri.trim()
      ? raw.token_uri.trim()
      : DEFAULT_TOKEN_URI
  };
}

export function normalizeConfig(raw, configPath) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Config must be a JSON object');
  }
  const serviceAccountPath = resolvePathFromConfig(configPath, raw.serviceAccountPath || '');
  const statePath = resolvePathFromConfig(configPath, raw.statePath || './state.json');
  const lockPath = resolvePathFromConfig(configPath, raw.lockPath || './bridge.lock');
  const tokens = Array.isArray(raw.tokens)
    ? [...new Set(raw.tokens.filter((t) => typeof t === 'string' && t.trim() && !t.includes('<PASTE_')).map((t) => t.trim()))]
    : [];
  const pushRaw = raw.push && typeof raw.push === 'object' ? raw.push : {};
  const ttlRaw = pushRaw.ttlSeconds && typeof pushRaw.ttlSeconds === 'object' ? pushRaw.ttlSeconds : {};
  const rawBadgeAddNum = Number(pushRaw.badgeAddNum);
  const badgeAddNum = Number.isInteger(rawBadgeAddNum) && rawBadgeAddNum >= 1 && rawBadgeAddNum <= 99
    ? rawBadgeAddNum
    : 0;
  const push = {
    actionType: pushRaw.actionType === 0 ? 0 : 1,
    action: typeof pushRaw.action === 'string' && pushRaw.action.trim() ? pushRaw.action.trim() : DEFAULT_ACTION,
    category: typeof pushRaw.category === 'string' && pushRaw.category.trim() ? pushRaw.category.trim() : DEFAULT_CATEGORY,
    contentMode: normalizeContentMode(pushRaw.contentMode),
    badgeAddNum,
    testMessage: pushRaw.testMessage === true,
    pushBaseUrl: typeof pushRaw.pushBaseUrl === 'string' && pushRaw.pushBaseUrl.trim()
      ? pushRaw.pushBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_PUSH_BASE_URL,
    ttlSeconds: {
      approval: Number.isFinite(ttlRaw.approval) && ttlRaw.approval > 0 ? Math.floor(ttlRaw.approval) : 600,
      input: Number.isFinite(ttlRaw.input) && ttlRaw.input > 0 ? Math.floor(ttlRaw.input) : 600,
      completed: Number.isFinite(ttlRaw.completed) && ttlRaw.completed > 0 ? Math.floor(ttlRaw.completed) : 3600,
      failed: Number.isFinite(ttlRaw.failed) && ttlRaw.failed > 0 ? Math.floor(ttlRaw.failed) : 3600
    }
  };
  const eventsRaw = raw.events && typeof raw.events === 'object' ? raw.events : {};
  const events = {
    approval: eventsRaw.approval !== false,
    input: eventsRaw.input !== false,
    completed: eventsRaw.completed !== false,
    failed: eventsRaw.failed !== false
  };
  const environments = [];
  if (Array.isArray(raw.environments)) {
    for (const item of raw.environments) {
      if (!item || typeof item !== 'object') continue;
      if (!item.environmentId || !item.baseUrl) continue;
      environments.push({
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : String(item.environmentId),
        environmentId: String(item.environmentId).trim(),
        baseUrl: normalizeServerBase(String(item.baseUrl)),
        token: typeof item.token === 'string' ? item.token.trim() : '',
        expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt.trim() : '',
        enabled: item.enabled !== false
      });
    }
  }
  return {
    configPath: path.resolve(configPath),
    serviceAccountPath,
    projectId: typeof raw.projectId === 'string' ? raw.projectId.trim() : '',
    statePath,
    lockPath,
    tokens,
    push,
    events,
    environments
  };
}

export function loadConfig(configPath) {
  const resolved = path.resolve(expandHome(configPath));
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return normalizeConfig(raw, resolved);
}

export function loadRawConfigOrDefault(configPath) {
  const resolved = path.resolve(expandHome(configPath));
  if (!fs.existsSync(resolved)) {
    return {
      serviceAccountPath: '~/.ohos/release/com.dasungta.lessagent/push-service-account.json',
      projectId: '101653523865844375',
      statePath: './state.json',
      lockPath: './bridge.lock',
      tokens: [],
      push: {
        actionType: 1,
        action: DEFAULT_ACTION,
        category: 'WORK',
        contentMode: DEFAULT_CONTENT_MODE,
        badgeAddNum: 0,
        testMessage: false,
        ttlSeconds: { approval: 600, input: 600, completed: 3600, failed: 3600 }
      },
      events: { approval: true, input: true, completed: true, failed: true },
      environments: []
    };
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

export function saveRawConfig(configPath, rawObj) {
  const resolved = path.resolve(expandHome(configPath));
  writeFileAtomicSync(resolved, JSON.stringify(rawObj, null, 2) + '\n', 0o600);
}
