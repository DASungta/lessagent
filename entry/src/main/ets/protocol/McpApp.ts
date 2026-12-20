import { optionalRecord, record } from './Wire';

export const MCP_APP_PROTOCOL_VERSION = '2026-01-26';
export const MCP_APP_INLINE_MIN_HEIGHT = 120;
export const MCP_APP_INLINE_MAX_HEIGHT = 560;
export const MCP_APP_DOCUMENT_MESSAGE = 't3-mcp-app-document';
export const MCP_APP_MAX_MESSAGE_BYTES = 256 * 1024;
export const MCP_APP_MAX_PENDING_PROBES = 256;
export const MCP_APP_MAX_PENDING_REQUESTS = 16;
export const MCP_APP_MAX_MESSAGE_TEXT_CHARS = 32768;

export interface McpSignInNoticeView {
  id: string;
  threadId: string;
  providerThreadId: string;
  server: string;
  message: string;
  level: string;
  noticeAt?: number;
  requested?: boolean;
}

export type McpSignInNotice = McpSignInNoticeView;

export interface McpSignInStartResult {
  authorizationUrl: string;
  signedInAt: string;
}

export interface McpSignInCompleteResult {
  signedInAt: string;
}

export interface McpAppPermissions {
  camera?: boolean;
  microphone?: boolean;
  geolocation?: boolean;
  clipboardWrite?: boolean;
}

export const HOST_ALLOWED_MCP_PERMISSIONS: McpAppPermissions = {
  clipboardWrite: true
};

export interface McpAppReference {
  attachmentId: string;
  server: string;
  tool: string;
  resourceUri: string;
  title: string;
  permissions?: McpAppPermissions;
  prefersBorder?: boolean;
}

export interface McpAppEntry {
  id: string;
  itemId: string;
  runId: string;
  revision: string;
  app: McpAppReference;
}

export interface McpAppToolInfoResult {
  callable: boolean;
  readOnly: boolean;
  title: string;
  tool: Object | undefined;
}

export interface McpAppCallToolResult {
  content: Object[];
  structuredContent?: Object;
  isError?: boolean;
  _meta?: Object;
}

export interface McpAppDocumentAsset {
  url: string;
  documentProof?: string;
}

export interface McpAppThreadLinkInput {
  environmentId: string;
  threadId: string;
  decodedThreadId: string;
}

export interface McpAppOpenLinkDecision {
  kind: 'thread' | 'loopback_preview' | 'external' | 'blocked';
  url: string;
  environmentId?: string;
  threadId?: string;
}

export type McpAppControlType = 'linked' | 'frame_loaded' | 'unlinked' | 'navigated';

export interface ParsedMcpAppEnvelope {
  kind: 'control' | 'rpc';
  control?: McpAppControlType;
  linked?: boolean;
  receivedProof?: string;
  active: boolean;
  message?: Record<string, Object>;
}

export interface McpAppActionPin {
  environmentId: string;
  threadId: string;
  itemId: string;
  generation: number;
}

export function claudeMcpToolName(server: string, tool: string): string {
  return 'mcp__' + server.replace(/[^a-zA-Z0-9_-]/g, '_') + '__' + tool.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function isPermissionEnabled(value: Object | undefined): boolean {
  if (value === true) return true;
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readMcpAppPermissions(value: Object | undefined): McpAppPermissions | undefined {
  const row = optionalRecord(value);
  if (!row) return undefined;
  const perms: McpAppPermissions = {};
  let anyEnabled = false;
  if (isPermissionEnabled(row.camera)) {
    perms.camera = true;
    anyEnabled = true;
  }
  if (isPermissionEnabled(row.microphone)) {
    perms.microphone = true;
    anyEnabled = true;
  }
  if (isPermissionEnabled(row.geolocation)) {
    perms.geolocation = true;
    anyEnabled = true;
  }
  if (isPermissionEnabled(row.clipboardWrite)) {
    perms.clipboardWrite = true;
    anyEnabled = true;
  }
  return anyEnabled ? perms : undefined;
}

function readMcpAppRef(value: Object | undefined): McpAppReference | undefined {
  const row = optionalRecord(value);
  if (!row) return undefined;
  const attachmentId = typeof row.attachmentId === 'string' ? row.attachmentId.trim() : '';
  const server = typeof row.server === 'string' ? row.server.trim() : '';
  const tool = typeof row.tool === 'string' ? row.tool.trim() : '';
  const resourceUri = typeof row.resourceUri === 'string' ? row.resourceUri.trim() : '';
  if (!attachmentId || !server || !tool || !resourceUri.startsWith('ui://')) return undefined;
  const title = typeof row.title === 'string' && row.title.trim() ? row.title.trim() : (server + ' · ' + tool);
  const ui = optionalRecord(row.ui);
  const permissions = readMcpAppPermissions(row.permissions !== undefined ? row.permissions : (ui ? ui.permissions : undefined));
  let prefersBorder: boolean | undefined = undefined;
  if (typeof row.prefersBorder === 'boolean') {
    prefersBorder = row.prefersBorder as boolean;
  } else if (ui && typeof ui.prefersBorder === 'boolean') {
    prefersBorder = ui.prefersBorder as boolean;
  }
  const ref: McpAppReference = { attachmentId, server, tool, resourceUri, title };
  if (permissions !== undefined) ref.permissions = permissions;
  if (prefersBorder !== undefined) ref.prefersBorder = prefersBorder;
  return ref;
}

export function mcpAppAllowAttribute(
  permissions?: McpAppPermissions,
  hostAllowed: McpAppPermissions = HOST_ALLOWED_MCP_PERMISSIONS
): string {
  if (!permissions || !hostAllowed) return '';
  const features: string[] = [];
  if (permissions.camera === true && hostAllowed.camera === true) features.push('camera');
  if (permissions.microphone === true && hostAllowed.microphone === true) features.push('microphone');
  if (permissions.geolocation === true && hostAllowed.geolocation === true) features.push('geolocation');
  if (permissions.clipboardWrite === true && hostAllowed.clipboardWrite === true) features.push('clipboard-write');
  return features.join('; ');
}

export function mcpAppReferencesEqual(
  left: McpAppReference | undefined,
  right: McpAppReference | undefined
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.attachmentId === right.attachmentId &&
    left.server === right.server &&
    left.tool === right.tool &&
    left.resourceUri === right.resourceUri;
}

/**
 * Extracts a verified MCP App reference from a `dynamic_tool` item, rejecting outputs whose
 * declared `server`/`tool` do not match the item's actual `toolName`.
 */
export function mcpAppFromToolItem(item: Record<string, Object>): McpAppReference | undefined {
  if (item.type !== 'dynamic_tool') return undefined;
  const toolName = typeof item.toolName === 'string' ? item.toolName.trim() : '';
  if (!toolName) return undefined;
  const output = optionalRecord(item.output);
  if (!output) return undefined;
  const ref = readMcpAppRef(output.t3McpApp);
  if (!ref) return undefined;
  if (toolName !== ref.server + '.' + ref.tool && toolName !== claudeMcpToolName(ref.server, ref.tool)) {
    return undefined;
  }
  return ref;
}

export function extractMcpAppEntries(items: Record<string, Object>[]): McpAppEntry[] {
  const result: McpAppEntry[] = [];
  const seen: Set<string> = new Set();
  for (const item of items) {
    const app = mcpAppFromToolItem(item);
    if (!app) continue;
    const itemId = typeof item.id === 'string' ? item.id.trim() : '';
    if (!itemId || seen.has(itemId)) continue;
    seen.add(itemId);
    const runId = typeof item.runId === 'string' ? item.runId : '';
    const revision = typeof item.updatedAt === 'string' ? item.updatedAt : (typeof item.status === 'string' ? item.status : '');
    result.push({ id: itemId, itemId, runId, revision, app });
  }
  return result;
}

export function mcpAppFileName(app: McpAppReference): string {
  const safe = (app.server + '-' + app.tool).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'mcp-app';
  return safe + '.html';
}

export function mcpAppAssetResource(app: McpAppReference, documentId?: string): Record<string, Object> {
  const resource: Record<string, Object> = {
    _tag: 'attachment',
    attachmentId: app.attachmentId,
    fileName: mcpAppFileName(app),
    mimeType: 'text/html',
    disposition: 'inline',
    renderIntent: 'mcp-app'
  };
  const trimmedDocId = typeof documentId === 'string' ? documentId.trim() : '';
  if (trimmedDocId) {
    resource['mcpAppDocumentId'] = trimmedDocId;
  }
  return resource;
}

export function clampMcpAppInlineHeight(height: number): number {
  if (!Number.isFinite(height) || height <= 0) return MCP_APP_INLINE_MAX_HEIGHT;
  return Math.min(MCP_APP_INLINE_MAX_HEIGHT, Math.max(MCP_APP_INLINE_MIN_HEIGHT, Math.round(height)));
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeScriptJson(value: Object): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function mcpAppRelayDocument(src: string, allow: string, secret: string): string {
  const script = '(function(){' +
    'var frame=document.getElementById("app");' +
    'var secret=' + escapeScriptJson(secret) + ';' +
    'var docMsg=' + escapeScriptJson(MCP_APP_DOCUMENT_MESSAGE) + ';' +
    'var maxPending=' + MCP_APP_MAX_PENDING_PROBES + ';' +
    'var port=null;' +
    'var live=true;' +
    'var loads=0;' +
    'var probe=0;' +
    'var unconfirmed=Object.create(null);' +
    'var waiting=0;' +
    'var sendControl=function(ctrl,extra,receivedProof){' +
    'if(window.__t3McpHost&&typeof window.__t3McpHost.post==="function"){' +
    'var payload={secret:secret,active:false,control:ctrl,linked:extra===true};' +
    'if(ctrl==="linked"){' +
    'payload.receivedProof=typeof receivedProof==="string"?receivedProof:"";' +
    '}' +
    'window.__t3McpHost.post(JSON.stringify(payload));' +
    '}};' +
    'var send=function(m){' +
    'var u=navigator&&navigator.userActivation;' +
    'var active=!!(u&&u.isActive)&&document.activeElement===frame;' +
    'if(window.__t3McpHost&&typeof window.__t3McpHost.post==="function"){' +
    'window.__t3McpHost.post(JSON.stringify({secret:secret,active:active,message:m}));' +
    '}};' +
    'var dispose=function(){' +
    'live=false;' +
    'if(port){' +
    'port.onmessage=null;' +
    'try{if(typeof port.close==="function")port.close();}catch(_){}' +
    'port=null;' +
    '}' +
    'unconfirmed=Object.create(null);' +
    'waiting=0;' +
    '};' +
    'var stop=function(reason){' +
    'if(!live)return;' +
    'dispose();' +
    'sendControl(reason,false);' +
    '};' +
    'window.addEventListener("pagehide",function(e){' +
    'if(e&&e.isTrusted&&live)stop(port?"navigated":"unlinked");' +
    '});' +
    'frame.addEventListener("load",function(){' +
    'loads+=1;' +
    'if(!live)return;' +
    'if(loads>1){' +
    'stop(port?"navigated":"unlinked");' +
    '}else if(loads===1){' +
    'sendControl("frame_loaded",!!port);' +
    '}});' +
    'window.addEventListener("message",function(e){' +
    'if(!live||e.source!==frame.contentWindow)return;' +
    'if(!port){' +
    'if(e.data&&typeof e.data==="object"&&e.data.t3===docMsg&&e.ports&&e.ports.length===1&&e.ports[0]){' +
    'port=e.ports[0];' +
    'port.onmessage=function(r){' +
    'if(!live||!r||!r.data)return;' +
    'if(r.data.closed===true){stop("navigated");return;}' +
    'var k=r.data.alive;' +
    'if(typeof k==="number"&&k in unconfirmed){' +
    'var m=unconfirmed[k];delete unconfirmed[k];waiting-=1;send(m);' +
    '}};' +
    'sendControl("linked",true,typeof e.data.proof==="string"?e.data.proof:"");' +
    '}else{' +
    'if(e.ports){' +
    'for(var i=0;i<e.ports.length;i+=1){' +
    'if(e.ports[i]&&typeof e.ports[i].close==="function"){' +
    'try{e.ports[i].close();}catch(_){}' +
    '}}}' +
    'stop("unlinked");' +
    '}' +
    'return;' +
    '}' +
    'if(waiting<maxPending){' +
    'var id=probe++;unconfirmed[id]=e.data;waiting+=1;' +
    'port.postMessage({alive:id});' +
    '}});' +
    'window.__t3McpAppReceive=function(m){' +
    'if(live&&port)port.postMessage({message:m,origin:location.origin});' +
    '};' +
    'frame.src=' + escapeScriptJson(src) + ';' +
    '})();';

  return '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}' +
    'iframe{border:0;display:block;width:100%;height:100%}</style></head>' +
    '<body><iframe id="app" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" allow="' + escapeHtmlAttr(allow) + '"></iframe>' +
    '<script>' + script + '</script></body></html>';
}

function estimateUtf8Bytes(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function verifyMcpAppDocumentProof(
  receivedProof: string | undefined,
  expectedProof: string | undefined
): boolean {
  if (typeof receivedProof !== 'string' || typeof expectedProof !== 'string') return false;
  if (receivedProof.trim().length === 0 || expectedProof.trim().length === 0) return false;
  return constantTimeEqual(receivedProof, expectedProof);
}

export function parseMcpAppRelayEnvelope(
  raw: string,
  expectedSecret: string,
  expectedGeneration: number,
  actualGeneration: number
): ParsedMcpAppEnvelope | undefined {
  if (!raw || !expectedSecret || expectedGeneration !== actualGeneration || expectedGeneration < 0) {
    return undefined;
  }
  if (raw.length > MCP_APP_MAX_MESSAGE_BYTES || estimateUtf8Bytes(raw) > MCP_APP_MAX_MESSAGE_BYTES) {
    return undefined;
  }
  let parsed: Object | undefined = undefined;
  try {
    parsed = JSON.parse(raw) as Object;
  } catch (_) {
    return undefined;
  }
  const envelope = optionalRecord(parsed);
  if (!envelope) return undefined;
  if (typeof envelope.secret !== 'string' || !constantTimeEqual(envelope.secret, expectedSecret)) {
    return undefined;
  }

  if (typeof envelope.control === 'string') {
    const rawControl: string = envelope.control as string;
    let control: McpAppControlType | undefined = undefined;
    if (rawControl === 'unlinked') control = 'unlinked';
    else if (rawControl === 'navigated') control = 'navigated';
    else if (rawControl === 'linked') control = 'linked';
    else if (rawControl === 'frame_loaded') control = 'frame_loaded';
    if (control === undefined) return undefined;
    const out: ParsedMcpAppEnvelope = {
      kind: 'control',
      control,
      linked: envelope.linked === true,
      active: false
    };
    if (control === 'linked' && typeof envelope.receivedProof === 'string') {
      out.receivedProof = envelope.receivedProof as string;
    }
    return out;
  }

  const msg = optionalRecord(envelope.message);
  if (!msg) return undefined;

  if (msg.jsonrpc !== '2.0') return undefined;
  const hasMethod = typeof msg.method === 'string' && msg.method.length > 0;
  const hasId = msg.id !== undefined;
  if (!hasMethod && !hasId) return undefined;

  return {
    kind: 'rpc',
    active: envelope.active === true,
    message: msg
  };
}

export function mcpAppPinMatches(pin: McpAppActionPin, current: McpAppActionPin): boolean {
  if (!pin.itemId || !current.itemId) return false;
  if (pin.generation < 0 || current.generation < 0) return false;
  return pin.environmentId === current.environmentId &&
    pin.threadId === current.threadId &&
    pin.itemId === current.itemId &&
    pin.generation === current.generation;
}

export function validateMcpAppLinkUrl(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4096) return '';
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return '';
  if (!/^https?:\/\/(?:[^/?#@\\]*@)?(?:\[[a-fA-F0-9:]+\](?::\d{1,5})?|[^/?#\\]*[a-zA-Z0-9][^/?#\\]*)(?:[/?#].*)?$/i.test(trimmed)) {
    return '';
  }
  const portMatch = /^https?:\/\/(?:[^/?#@\\]*@)?(?:\[[a-fA-F0-9:]+\]|[^/:?#@\\]+):(\d+)(?:[/?#]|$)/i.exec(trimmed);
  if (portMatch) {
    const portNum = Number.parseInt(portMatch[1], 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return '';
  }
  return trimmed;
}

const LOOPBACK_URL_RE = /^(https?:\/\/)([^/?#@\\]*@)?(\[[a-fA-F0-9:]+\]|[^/:?#@\\]+)((?::\d{1,5})?)([/?#].*)?$/i;
const EXPANDED_IPV6_LOOPBACK_RE = /^\[(?:0{1,4}:){7}0{0,3}1\]$/;
const EXPANDED_IPV6_UNSPECIFIED_RE = /^\[(?:0{1,4}:){7}0{1,4}\]$/;
const THREAD_V1_PREFIX = 't3-thread://v1/';
const THREAD_V2_PREFIX = 't3-thread://v2/';
const THREAD_HOSTED_PREFIX = 'https://app.t3.codes/threads/';
const THREAD_HOSTED_PATH_RE = /^([A-Za-z0-9_%-]+)\/([A-Za-z0-9_%-]+)$/;
const THREAD_LINK_ID_MAX_LENGTH = 2048;

function safeDecodeUriPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
}

function parseFallbackThreadLinkHref(rawHref: string): McpAppThreadLinkInput | undefined {
  const trimmed = (rawHref || '').trim();
  const href = trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1) : trimmed;
  if (!href || /[\x00-\x1f\s]/.test(href)) return undefined;
  if (href.startsWith(THREAD_HOSTED_PREFIX)) {
    const match = THREAD_HOSTED_PATH_RE.exec(href.slice(THREAD_HOSTED_PREFIX.length));
    if (!match) return undefined;
    const environmentId = safeDecodeUriPart(match[1]).trim();
    const threadId = safeDecodeUriPart(match[2]).trim();
    if (!environmentId || !threadId || environmentId.length > 256 || threadId.length > THREAD_LINK_ID_MAX_LENGTH) {
      return undefined;
    }
    return { environmentId, threadId, decodedThreadId: threadId };
  }
  if (href.startsWith(THREAD_V1_PREFIX)) {
    const threadId = href.slice(THREAD_V1_PREFIX.length).trim();
    if (!threadId || threadId.length > THREAD_LINK_ID_MAX_LENGTH) return undefined;
    const decoded = safeDecodeUriPart(threadId).trim();
    return { environmentId: '', threadId, decodedThreadId: decoded || threadId };
  }
  if (href.startsWith(THREAD_V2_PREFIX)) {
    const rest = href.slice(THREAD_V2_PREFIX.length);
    const slash = rest.indexOf('/');
    if (slash <= 0 || slash === rest.length - 1) return undefined;
    const environmentId = rest.slice(0, slash).trim();
    const threadId = rest.slice(slash + 1).trim();
    if (!environmentId || !threadId || environmentId.length > 256 || threadId.length > THREAD_LINK_ID_MAX_LENGTH) {
      return undefined;
    }
    const decoded = safeDecodeUriPart(threadId).trim();
    return { environmentId, threadId, decodedThreadId: decoded || threadId };
  }
  return undefined;
}

export function normalizeLoopbackPreviewUrl(rawUrl: string): string {
  const valid = validateMcpAppLinkUrl(rawUrl);
  if (!valid) return '';
  const match = LOOPBACK_URL_RE.exec(valid);
  if (!match) return '';
  const scheme = match[1];
  const userInfo = match[2] || '';
  const rawHost = match[3];
  const portPart = match[4] || '';
  const rest = match[5] || '';
  const hostLower = rawHost.toLowerCase();
  let effectiveHost = '';
  if (hostLower === 'localhost' || hostLower === '127.0.0.1' || hostLower === '[::1]') {
    effectiveHost = hostLower;
  } else if (EXPANDED_IPV6_LOOPBACK_RE.test(hostLower)) {
    effectiveHost = '[::1]';
  } else if (hostLower === '0.0.0.0' || hostLower === '[::]' || EXPANDED_IPV6_UNSPECIFIED_RE.test(hostLower)) {
    effectiveHost = 'localhost';
  } else {
    return '';
  }
  return scheme.toLowerCase() + userInfo + effectiveHost + portPart + rest;
}

export function isLoopbackPreviewUrl(rawUrl: string): boolean {
  return normalizeLoopbackPreviewUrl(rawUrl).length > 0;
}

export function resolveMcpAppOpenLinkTarget(
  rawUrl: string,
  currentEnvironmentId: string,
  enablePreviewTunnel: boolean,
  parsedThreadLink?: McpAppThreadLinkInput
): McpAppOpenLinkDecision {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return { kind: 'blocked', url: '' };
  }
  const envId = (currentEnvironmentId || '').trim();
  const threadLink = parsedThreadLink !== undefined ? parsedThreadLink : parseFallbackThreadLinkHref(trimmed);
  if (threadLink !== undefined) {
    const linkEnvId = (threadLink.environmentId || '').trim();
    const targetEnvId = linkEnvId || envId;
    if (targetEnvId === envId) {
      const targetThreadId = (threadLink.decodedThreadId || threadLink.threadId || '').trim();
      if (targetThreadId) {
        return {
          kind: 'thread',
          url: trimmed,
          environmentId: envId,
          threadId: targetThreadId
        };
      }
    }
  }
  const validUrl = validateMcpAppLinkUrl(trimmed);
  if (!validUrl) {
    return { kind: 'blocked', url: '' };
  }
  const normalizedLoopback = normalizeLoopbackPreviewUrl(validUrl);
  if (normalizedLoopback) {
    if (enablePreviewTunnel) {
      return { kind: 'loopback_preview', url: normalizedLoopback };
    }
    return { kind: 'blocked', url: validUrl };
  }
  return { kind: 'external', url: validUrl };
}

export function validateMcpAppMessageText(params: Record<string, Object>): string {
  if (params.role !== 'user') return '';
  const blocks: Object[] = Array.isArray(params.content)
    ? (params.content as Object[])
    : (params.content !== undefined && params.content !== null ? [params.content] : []);
  if (blocks.length === 0) return '';
  const parts: string[] = [];
  for (const block of blocks) {
    const rec = optionalRecord(block);
    if (!rec || rec.type !== 'text' || typeof rec.text !== 'string') {
      return '';
    }
    parts.push(rec.text as string);
  }
  const joined = parts.join('\n').trim();
  if (!joined || joined.length > MCP_APP_MAX_MESSAGE_TEXT_CHARS) return '';
  return joined;
}

export function buildMcpAppReceiveScript(payload: Object): string {
  return 'window.__t3McpAppReceive && window.__t3McpAppReceive(' + escapeScriptJson(payload) + ');';
}

export function mcpAppStyleVariables(themeVars: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const keys = Object.keys(themeVars);
  for (const key of keys) {
    out[key] = themeVars[key];
  }
  const setIf = (target: string, source: string | undefined): void => {
    if (source && !out[target]) out[target] = source;
  };
  setIf('--color-background-primary', themeVars['--background']);
  setIf('--color-background-secondary', themeVars['--card'] || themeVars['--secondary']);
  setIf('--color-background-tertiary', themeVars['--muted'] || themeVars['--secondary']);
  setIf('--color-background-inverse', themeVars['--foreground']);
  setIf('--color-background-ghost', 'transparent');
  setIf('--color-background-info', themeVars['--accent-surface'] || themeVars['--info']);
  setIf('--color-background-danger', themeVars['--destructive-surface'] || themeVars['--destructive']);
  setIf('--color-background-success', themeVars['--success']);
  setIf('--color-background-warning', themeVars['--warning-surface'] || themeVars['--warning']);
  setIf('--color-text-primary', themeVars['--foreground']);
  setIf('--color-text-secondary', themeVars['--muted-foreground']);
  setIf('--color-text-tertiary', themeVars['--muted-foreground']);
  setIf('--color-text-inverse', themeVars['--background']);
  setIf('--color-text-info', themeVars['--info-foreground'] || themeVars['--info']);
  setIf('--color-text-danger', themeVars['--destructive']);
  setIf('--color-text-success', themeVars['--success-foreground'] || themeVars['--success']);
  setIf('--color-text-warning', themeVars['--warning']);
  setIf('--color-border-primary', themeVars['--border']);
  setIf('--color-border-secondary', themeVars['--input'] || themeVars['--border']);
  setIf('--color-border-tertiary', themeVars['--border']);
  setIf('--color-border-inverse', themeVars['--foreground']);
  setIf('--color-ring-primary', themeVars['--ring']);
  setIf('--border-radius-md', themeVars['--radius']);
  return out;
}

function resolveProviderThreadId(
  item: Record<string, Object>,
  details: Record<string, Object>,
  providerThreads: Record<string, Object>[]
): string {
  if (typeof item.providerThreadId === 'string' && item.providerThreadId.trim()) {
    return item.providerThreadId.trim();
  }
  if (typeof details.activeProviderThreadId === 'string' && details.activeProviderThreadId.trim()) {
    return details.activeProviderThreadId.trim();
  }
  for (let i = providerThreads.length - 1; i >= 0; i -= 1) {
    const row = providerThreads[i];
    if (typeof row.id === 'string' && row.id.trim()) return row.id.trim();
  }
  return '';
}

function normalizeMcpServerKey(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeMcpServerSlug(value: string): string {
  return value.trim().toLowerCase().replace(/-/g, '_');
}

function addMcpServerMatchKeys(target: Set<string>, server: string): void {
  const exact = normalizeMcpServerKey(server);
  if (!exact) return;
  target.add(exact);
  const slug = normalizeMcpServerSlug(server);
  if (slug) target.add(slug);
}

function matchesMcpServerSet(server: string, set: Set<string>): boolean {
  const exact = normalizeMcpServerKey(server);
  if (exact && set.has(exact)) return true;
  const slug = normalizeMcpServerSlug(server);
  return !!slug && set.has(slug);
}

function mcpNoticeTimestampMs(item: Record<string, Object>): number {
  const candidates: (Object | undefined)[] = [item.completedAt, item.updatedAt, item.startedAt, item.createdAt];
  for (const raw of candidates) {
    if (typeof raw === 'string' && raw.trim()) {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

function isSuccessfulMcpToolItem(item: Record<string, Object>): boolean {
  const type = typeof item.type === 'string' ? item.type : '';
  if (type !== 'dynamic_tool' && type !== 'tool_call') return false;
  const status = typeof item.status === 'string' ? item.status.trim().toLowerCase() : '';
  if (status !== 'completed') return false;
  const output = optionalRecord(item.output);
  if (output && (output.isError === true || output.is_error === true || output.error != null)) {
    return false;
  }
  return true;
}

/** Extracts normalized MCP server identifiers from a completed tool item. */
export function extractMcpToolItemServerKeys(item: Record<string, Object>): string[] {
  if (!isSuccessfulMcpToolItem(item)) return [];
  const keys: Set<string> = new Set();
  const rawToolName = typeof item.toolName === 'string' ? item.toolName.trim() : '';
  if (rawToolName) {
    const clean = rawToolName.replace(/^default_api:/i, '');
    if (clean.toLowerCase().startsWith('mcp__')) {
      const rest = clean.slice(5);
      const sep = rest.indexOf('__');
      if (sep > 0) {
        const prefix = rest.slice(0, sep);
        addMcpServerMatchKeys(keys, prefix);
        if (prefix.toLowerCase().startsWith('claude_ai_') && prefix.length > 10) {
          addMcpServerMatchKeys(keys, prefix.slice(10));
        }
        // Claude may flatten servers containing `__` as `mcp__a__b__tool`.
        const nextSep = rest.indexOf('__', sep + 2);
        if (nextSep > sep + 2) {
          const compound = rest.slice(0, nextSep);
          addMcpServerMatchKeys(keys, compound);
          if (compound.toLowerCase().startsWith('claude_ai_') && compound.length > 10) {
            addMcpServerMatchKeys(keys, compound.slice(10));
          }
        }
      }
    } else {
      const dot = clean.indexOf('.');
      if (dot > 0) {
        addMcpServerMatchKeys(keys, clean.slice(0, dot));
      }
    }
  }
  const toolSource = optionalRecord(item.toolSource);
  if (toolSource) {
    if (typeof toolSource.name === 'string' && toolSource.name.trim()) {
      addMcpServerMatchKeys(keys, toolSource.name);
    }
    if (typeof toolSource.key === 'string' && toolSource.key.trim()) {
      const srcKey = toolSource.key.trim().replace(/^mcp[:_]+/i, '');
      if (srcKey) addMcpServerMatchKeys(keys, srcKey);
    }
  }
  const output = optionalRecord(item.output);
  const mcpApp = output ? optionalRecord(output.mcpApp) : undefined;
  if (mcpApp && typeof mcpApp.server === 'string' && mcpApp.server.trim()) {
    addMcpServerMatchKeys(keys, mcpApp.server);
  }
  const out: string[] = [];
  keys.forEach((entry: string) => { out.push(entry); });
  return out;
}

export function parseMcpGatewaySignedInServers(value: Object): string[] {
  const row = optionalRecord(value);
  if (!row || row.enabled !== true || !Array.isArray(row.servers)) return [];
  const result: string[] = [];
  const seen: Set<string> = new Set();
  for (const raw of row.servers as Object[]) {
    const entry = optionalRecord(raw);
    if (!entry) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    const signIn = typeof entry.signIn === 'string' ? entry.signIn.trim().toLowerCase() : '';
    if (!name || signIn !== 'signed-in') continue;
    const key = normalizeMcpServerKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

export function parseMcpSignInNotices(
  items: Record<string, Object>[],
  threadId: string,
  details: Record<string, Object> = {},
  providerThreads: Record<string, Object>[] = [],
  signedInAtByServer: Record<string, number> = {},
  gatewaySignedInServers: string[] = []
): McpSignInNoticeView[] {
  const result: McpSignInNoticeView[] = [];
  const seenServers: Set<string> = new Set();
  const succeededServersAfter: Set<string> = new Set();
  const gatewaySignedInSet: Set<string> = new Set();
  for (const name of gatewaySignedInServers) {
    addMcpServerMatchKeys(gatewaySignedInSet, name);
  }
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.type !== 'system_notice') {
      const serverKeys = extractMcpToolItemServerKeys(item);
      for (const k of serverKeys) succeededServersAfter.add(k);
      continue;
    }
    const mcpSignIn = optionalRecord(item.mcpSignIn);
    if (!mcpSignIn) continue;
    const server = typeof mcpSignIn.server === 'string' ? mcpSignIn.server.trim() : '';
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!server || !id) continue;
    const key = normalizeMcpServerKey(server);
    if (seenServers.has(key)) continue;
    seenServers.add(key);
    if (matchesMcpServerSet(server, succeededServersAfter)) continue;
    if (matchesMcpServerSet(server, gatewaySignedInSet)) continue;
    const noticeAt = mcpNoticeTimestampMs(item);
    const localSignedInAt = signedInAtByServer[key] !== undefined
      ? signedInAtByServer[key]
      : signedInAtByServer[normalizeMcpServerSlug(server)];
    if (typeof localSignedInAt === 'number' && Number.isFinite(localSignedInAt) && localSignedInAt > 0 &&
      (noticeAt === 0 || noticeAt <= localSignedInAt)) {
      continue;
    }
    const providerThreadId = resolveProviderThreadId(item, details, providerThreads);
    result.push({
      id,
      threadId: typeof item.threadId === 'string' && item.threadId.trim() ? item.threadId.trim() : threadId,
      providerThreadId,
      server,
      message: typeof item.message === 'string' ? item.message : ('需要登录到 ' + server),
      level: typeof item.level === 'string' ? item.level : 'warning',
      noticeAt,
      requested: mcpSignIn.requested === true
    });
  }
  result.reverse();
  return result;
}

export function mcpSignInStartPayload(threadId: string, providerThreadId: string, server: string): Record<string, Object> {
  const tid = threadId.trim();
  const ptid = providerThreadId.trim();
  const srv = server.trim();
  if (!tid || !ptid || !srv || srv.length > 256) throw new Error('MCP 登录参数无效');
  return { threadId: tid, providerThreadId: ptid, server: srv };
}

export function parseMcpSignInStartResult(value: Object): McpSignInStartResult {
  const row = record(value);
  const authUrl = typeof row.authorizationUrl === 'string' ? row.authorizationUrl.trim() : '';
  if (authUrl && !/^https?:\/\//i.test(authUrl)) {
    throw new Error('MCP 授权地址无效');
  }
  return {
    authorizationUrl: authUrl,
    signedInAt: typeof row.signedInAt === 'string' ? row.signedInAt : ''
  };
}

export function mcpSignInCompletePayload(
  threadId: string,
  providerThreadId: string,
  server: string,
  callbackUrl: string
): Record<string, Object> {
  const tid = threadId.trim();
  const ptid = providerThreadId.trim();
  const srv = server.trim();
  const cb = callbackUrl.trim();
  if (!tid || !ptid || !srv || srv.length > 256) throw new Error('MCP 登录参数无效');
  if (!cb || cb.length > 16384 || !/^https?:\/\//i.test(cb)) {
    throw new Error('请粘贴以 http:// 或 https:// 开头的完整回调地址');
  }
  return { threadId: tid, providerThreadId: ptid, server: srv, callbackUrl: cb };
}

export function parseMcpSignInCompleteResult(value: Object): McpSignInCompleteResult {
  const row = record(value);
  return { signedInAt: typeof row.signedInAt === 'string' ? row.signedInAt : '' };
}

export function parseMcpAppToolInfo(value: Object): McpAppToolInfoResult {
  const row = record(value);
  return {
    callable: row.callable === true,
    readOnly: row.readOnly === true,
    title: typeof row.title === 'string' ? row.title : '',
    tool: row.tool
  };
}

export interface ValidatedMcpAppModelContext {
  valid: boolean;
  content?: Object[];
  structuredContent?: Record<string, Object>;
}

export function validateMcpAppModelContextParams(params: Record<string, Object>): ValidatedMcpAppModelContext {
  const rawContent = params.content;
  const rawStructured = params.structuredContent;
  if (rawContent !== undefined && !Array.isArray(rawContent)) {
    return { valid: false };
  }
  let structured: Record<string, Object> | undefined = undefined;
  if (rawStructured !== undefined) {
    structured = optionalRecord(rawStructured);
    if (!structured) {
      return { valid: false };
    }
  }
  return {
    valid: true,
    content: rawContent !== undefined ? (rawContent as Object[]) : undefined,
    structuredContent: structured
  };
}

function isMcpContentBlock(block: Object): boolean {
  const row = optionalRecord(block);
  if (!row || typeof row.type !== 'string') return false;
  const kind = row.type;
  if (kind === 'text') return typeof row.text === 'string';
  if (kind === 'image' || kind === 'audio') {
    return typeof row.data === 'string' && typeof row.mimeType === 'string';
  }
  if (kind === 'resource_link') {
    return typeof row.uri === 'string' && typeof row.name === 'string';
  }
  if (kind === 'resource') {
    const res = optionalRecord(row.resource);
    return res !== undefined && typeof res.uri === 'string' &&
      (typeof res.text === 'string' || typeof res.blob === 'string');
  }
  return false;
}

export function normalizeMcpAppToolResult(value: Object | undefined): McpAppCallToolResult | undefined {
  const row = optionalRecord(value);
  if (!row) return undefined;
  const rawContent = Array.isArray(row.content) ? (row.content as Object[]) : [];
  const filtered: Object[] = [];
  for (let i = 0; i < rawContent.length; i += 1) {
    if (isMcpContentBlock(rawContent[i])) {
      filtered.push(rawContent[i]);
    }
  }
  const res: McpAppCallToolResult = { content: filtered };
  const structured = optionalRecord(row.structuredContent);
  if (structured) res.structuredContent = structured;
  if (row.isError === true) res.isError = true;
  const meta = optionalRecord(row._meta);
  if (meta) res._meta = meta;
  return res;
}

export function parseMcpAppCallToolResult(value: Object): McpAppCallToolResult {
  const normalized = normalizeMcpAppToolResult(value);
  return normalized || { content: [] };
}

export function mcpAppJsonRpcResultObject(id: string | number, result: Object): Record<string, Object> {
  const envelope: Record<string, Object> = {};
  envelope['jsonrpc'] = '2.0';
  envelope['id'] = id;
  envelope['result'] = result;
  return envelope;
}

export function mcpAppJsonRpcErrorObject(id: string | number, code: number, message: string): Record<string, Object> {
  const errObj: Record<string, Object> = {};
  errObj['code'] = code;
  errObj['message'] = message;
  const envelope: Record<string, Object> = {};
  envelope['jsonrpc'] = '2.0';
  envelope['id'] = id;
  envelope['error'] = errObj;
  return envelope;
}

export function mcpAppJsonRpcNotificationObject(method: string, params: Object): Record<string, Object> {
  const envelope: Record<string, Object> = {};
  envelope['jsonrpc'] = '2.0';
  envelope['method'] = method;
  envelope['params'] = params;
  return envelope;
}

export function buildMcpAppJsonRpcResult(id: string | number, result: Object): string {
  return JSON.stringify(mcpAppJsonRpcResultObject(id, result));
}

export function buildMcpAppJsonRpcError(id: string | number, code: number, message: string): string {
  return JSON.stringify(mcpAppJsonRpcErrorObject(id, code, message));
}

export function buildMcpAppJsonRpcNotification(method: string, params: Object): string {
  return JSON.stringify(mcpAppJsonRpcNotificationObject(method, params));
}

export function buildMcpAppHostContext(
  appearance: 'dark' | 'light',
  variables: Record<string, string>,
  displayMode: 'inline' | 'fullscreen',
  width: number,
  height: number,
  toolDefinition?: Object
): Record<string, Object> {
  const styles: Record<string, Object> = { variables };
  const dims: Record<string, Object> = displayMode === 'fullscreen'
    ? { width: Math.max(240, Math.round(width)), height: Math.max(240, Math.round(height)) }
    : { width: Math.max(240, Math.round(width)), maxHeight: MCP_APP_INLINE_MAX_HEIGHT };
  const caps: Record<string, Object> = { touch: true, hover: false };
  const ctx: Record<string, Object> = {
    theme: appearance,
    styles,
    displayMode,
    availableDisplayModes: ['inline', 'fullscreen'],
    containerDimensions: dims,
    platform: 'mobile',
    deviceCapabilities: caps
  };
  if (toolDefinition !== undefined) {
    const info: Record<string, Object> = { tool: toolDefinition };
    ctx.toolInfo = info;
  }
  return ctx;
}
