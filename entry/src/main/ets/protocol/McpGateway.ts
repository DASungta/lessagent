import { compactArray, optionalRecord, record } from './Wire';

// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/provider.ts (McpGatewayServer, McpGatewayServers, McpServerIcons, signIn/signOut inputs)
// - packages/contracts/src/rpc.ts (WS_METHODS.mcpGateway*)
// - packages/contracts/src/settings.ts (dismissedMcpSignIns)
// - apps/web/src/components/settings/ToolsSettingsPanel.tsx (projectId mismatch guard)

export const MCP_GATEWAY_SERVERS_METHOD: string = 'mcpGateway.servers';
export const MCP_SERVER_ICONS_METHOD: string = 'mcpGateway.serverIcons';
export const MCP_GATEWAY_SIGN_IN_START_METHOD: string = 'mcpGateway.signIn.start';
export const MCP_GATEWAY_SIGN_IN_COMPLETE_METHOD: string = 'mcpGateway.signIn.complete';
export const MCP_GATEWAY_SIGN_OUT_METHOD: string = 'mcpGateway.signOut';

export const MCP_GATEWAY_CALLBACK_URL_MAX_CHARS: number = 16384;
export const DISMISSED_MCP_SIGN_INS_SETTING_KEY: string = 'dismissedMcpSignIns';

const CONTROL_CHAR_PATTERN: RegExp = /[\u0000-\u001f\u007f]/;
const DATA_IMAGE_ICON_PATTERN: RegExp = /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9.+-]+(?:=[a-z0-9.+-]+)?)*,.+$/i;
const HTTPS_ICON_PATTERN: RegExp = /^https:\/\/[^\s/$.?#][^\s]*$/i;
const MAX_ICON_URL_CHARS: number = 256 * 1024;

export type McpGatewaySignInState = 'signed-in' | 'signed-out' | 'no-sign-in' | 'unreachable';
export type McpGatewayUnavailableReason = 'turned-off' | 'labs-off' | 'runs-locally' | 'insecure-address';

export interface McpGatewayServerView {
  name: string;
  summary?: string;
  signIn: McpGatewaySignInState;
  unavailable?: McpGatewayUnavailableReason;
  projectId?: string;
  icon?: string;
}

export interface McpGatewayServersResult {
  enabled: boolean;
  servers: McpGatewayServerView[];
  projectId?: string;
  projectScopeMatched: boolean;
}

export interface McpGatewaySignInStartResult {
  authorizationUrl: string;
}

function hasOwn(target: Object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function parseSignInState(value: Object | undefined): McpGatewaySignInState | undefined {
  if (
    value === 'signed-in' ||
    value === 'signed-out' ||
    value === 'no-sign-in' ||
    value === 'unreachable'
  ) {
    return value as McpGatewaySignInState;
  }
  return undefined;
}

function parseUnavailableReason(value: Object | undefined): McpGatewayUnavailableReason | undefined {
  if (
    value === 'turned-off' ||
    value === 'labs-off' ||
    value === 'runs-locally' ||
    value === 'insecure-address'
  ) {
    return value as McpGatewayUnavailableReason;
  }
  return undefined;
}

function requireTrimmedServer(server: string): string {
  const trimmed = server.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new Error('缺少有效的 MCP 服务名称');
  }
  return trimmed;
}

/** Only keeps safe `data:image/` or `https://` icon URLs without control characters. */
export function sanitizeMcpIconUrl(value: Object | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ICON_URL_CHARS) return undefined;
  if (CONTROL_CHAR_PATTERN.test(trimmed)) return undefined;
  if (DATA_IMAGE_ICON_PATTERN.test(trimmed)) return trimmed;
  if (HTTPS_ICON_PATTERN.test(trimmed)) return trimmed;
  return undefined;
}

/**
 * Parses `mcpGateway.servers` response with strict project-scope verification.
 *
 * When `requestedProjectId` is non-empty, servers are accepted ONLY when `raw.projectId`
 * equals `requestedProjectId`. Older servers that ignore `projectId` and return environment
 * servers without `raw.projectId` (or a different `projectId`) yield `servers: []` and
 * `projectScopeMatched: false` so environment servers are never misattributed to a project.
 */
export function parseMcpGatewayServers(
  raw: Object,
  requestedProjectId?: string
): McpGatewayServersResult {
  const root = record(raw);
  const enabled = root.enabled === true;
  const rawProjectId =
    typeof root.projectId === 'string' && root.projectId.trim().length > 0
      ? root.projectId.trim()
      : undefined;
  const requested =
    requestedProjectId !== undefined && requestedProjectId.trim().length > 0
      ? requestedProjectId.trim()
      : undefined;

  if (requested !== undefined && rawProjectId !== requested) {
    const mismatched: McpGatewayServersResult = {
      enabled,
      servers: [],
      projectScopeMatched: false
    };
    if (rawProjectId !== undefined) {
      mismatched.projectId = rawProjectId;
    }
    return mismatched;
  }

  const servers = compactArray(root.servers, (item: Object): McpGatewayServerView => {
    const row = record(item);
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (name.length === 0) {
      throw new Error('无效的 MCP 服务名称');
    }
    const signIn = parseSignInState(row.signIn);
    if (signIn === undefined) {
      throw new Error('无效的 MCP 登录状态');
    }
    const view: McpGatewayServerView = { name, signIn };
    if (typeof row.summary === 'string') {
      view.summary = row.summary;
    }
    const unavailable = parseUnavailableReason(row.unavailable);
    if (unavailable !== undefined) {
      view.unavailable = unavailable;
    }
    if (rawProjectId !== undefined) {
      view.projectId = rawProjectId;
    }
    const icon = sanitizeMcpIconUrl(row.icon);
    if (icon !== undefined) {
      view.icon = icon;
    }
    return view;
  });

  const result: McpGatewayServersResult = {
    enabled,
    servers,
    projectScopeMatched: true
  };
  if (rawProjectId !== undefined) {
    result.projectId = rawProjectId;
  }
  return result;
}

/** Parses `mcpGateway.serverIcons` response, keeping only safe `data:image/` or `https://` URLs. */
export function parseMcpServerIcons(raw: Object): Record<string, string> {
  const root = optionalRecord(raw);
  if (root === undefined) return {};
  let source: Record<string, Object> | undefined = undefined;
  if (hasOwn(root, 'icons')) {
    source = optionalRecord(root.icons);
  } else {
    source = root;
  }
  if (source === undefined) return {};
  const icons: Record<string, string> = {};
  const keys = Object.keys(source);
  for (const key of keys) {
    const serverName = key.trim();
    if (serverName.length === 0) continue;
    const safeUrl = sanitizeMcpIconUrl(source[key]);
    if (safeUrl !== undefined) {
      icons[serverName] = safeUrl;
    }
  }
  return icons;
}

export function parseMcpGatewaySignInStartResult(raw: Object): McpGatewaySignInStartResult {
  const root = record(raw);
  const url = typeof root.authorizationUrl === 'string' ? root.authorizationUrl.trim() : '';
  if (url.length === 0 || CONTROL_CHAR_PATTERN.test(url) || !/^https?:\/\//i.test(url)) {
    throw new Error('无效的 MCP 授权地址');
  }
  return { authorizationUrl: url };
}

export function buildMcpGatewayServersPayload(projectId?: string): Record<string, Object> {
  const payload: Record<string, Object> = {};
  if (projectId !== undefined) {
    const trimmed = projectId.trim();
    if (trimmed.length > 0) payload.projectId = trimmed;
  }
  return payload;
}

export function buildMcpGatewaySignInStartPayload(
  server: string,
  projectId?: string
): Record<string, Object> {
  const payload: Record<string, Object> = {
    'server': requireTrimmedServer(server)
  };
  if (projectId !== undefined) {
    const trimmed = projectId.trim();
    if (trimmed.length > 0) payload.projectId = trimmed;
  }
  return payload;
}

export function buildMcpGatewaySignInCompletePayload(
  server: string,
  callbackUrl: string,
  projectId?: string
): Record<string, Object> {
  const trimmedServer = requireTrimmedServer(server);
  const trimmedCallback = callbackUrl.trim();
  if (trimmedCallback.length === 0) {
    throw new Error('请输入回调地址');
  }
  if (trimmedCallback.length > MCP_GATEWAY_CALLBACK_URL_MAX_CHARS) {
    throw new Error('回调地址超出 16384 字符上限');
  }
  if (CONTROL_CHAR_PATTERN.test(trimmedCallback)) {
    throw new Error('回调地址包含无效控制字符');
  }
  const payload: Record<string, Object> = {
    'server': trimmedServer,
    'callbackUrl': trimmedCallback
  };
  if (projectId !== undefined) {
    const trimmedProjectId = projectId.trim();
    if (trimmedProjectId.length > 0) payload.projectId = trimmedProjectId;
  }
  return payload;
}

export function buildMcpGatewaySignOutPayload(
  server: string,
  projectId?: string,
  removingFrom?: string | null
): Record<string, Object | null> {
  const payload: Record<string, Object | null> = {
    'server': requireTrimmedServer(server)
  };
  if (projectId !== undefined) {
    const trimmedProjectId = projectId.trim();
    if (trimmedProjectId.length > 0) payload.projectId = trimmedProjectId;
  }
  if (removingFrom === null) {
    payload.removingFrom = null;
  } else if (removingFrom !== undefined) {
    const trimmedRemovingFrom = removingFrom.trim();
    if (trimmedRemovingFrom.length > 0) {
      payload.removingFrom = trimmedRemovingFrom;
    }
  }
  return payload;
}

/**
 * Builds a `server.updateSettings` patch permanently dismissing sign-in notices for `server`.
 * Matches upstream setting key `dismissedMcpSignIns`.
 */
export function buildDismissMcpSignInPatch(
  existingDismissed: string[],
  server: string
): Record<string, Object> {
  const trimmedServer = requireTrimmedServer(server);
  const next: string[] = [];
  for (const entry of existingDismissed) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (trimmed.length > 0 && !next.includes(trimmed)) {
      next.push(trimmed);
    }
  }
  if (!next.includes(trimmedServer)) {
    next.push(trimmedServer);
  }
  const patch: Record<string, Object> = {};
  patch[DISMISSED_MCP_SIGN_INS_SETTING_KEY] = next;
  return patch;
}
