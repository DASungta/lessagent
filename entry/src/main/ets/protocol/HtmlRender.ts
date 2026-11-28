import { record } from './Wire';

export const HTML_RENDER_TOOL_NAME = 'html_render';
export const HTML_RENDER_MIN_HEIGHT = 80;
export const HTML_RENDER_MAX_HEIGHT = 2000;
export const HTML_RENDER_MAX_FIT_HEIGHT = 20000;
export const HTML_RENDER_MAX_TITLE_LENGTH = 200;
export const HTML_RENDER_COLUMN_WIDTH = 728;
export const HTML_RENDER_HIT_TEST_TYPE_IMG = 4;
export const HTML_RENDER_IMAGE_TAP_MAX_TRAVEL_VP = 16;
export const HTML_RENDER_IMAGE_TAP_MAX_DURATION_MS = 450;
export const HTML_RENDER_MAX_GALLERY_IMAGES = 64;
export const HTML_RENDER_MAX_IMAGE_DATA_URI_CHARS = 8 * 1024 * 1024;
export const HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS = 12 * 1024 * 1024;
export const HTML_RENDER_MAX_IMAGE_TITLE_LENGTH = 200;

const MAX_MEASURED_HEIGHTS = 24;
const MAX_PARSED_BYTES = 16384;
const MAX_ENVELOPE_DEPTH = 4;
const MAX_ENVELOPE_NODES = 128;
const MAX_CONTENT_BLOCKS = 32;
const OPENCODE_CODE_MODE_TOOL_NAME = 'execute';
const TERMINAL_OUTPUT_MARKER = '\nCommand output:\n';
const HOST_CONTEXT_CHANGED_METHOD = 'ui/notifications/host-context-changed';
const THEME_FRAGMENT_KEY = 't3-theme';

const T3_MCP_SERVER_ALIASES: string[] = [
  't3-code',
  't3_code',
  't3code',
  't3-code-direct',
  't3_code_direct'
];

export interface HtmlRenderMeasuredHeight {
  width: number;
  height: number;
}

export interface HtmlRenderReference {
  attachmentId: string;
  title: string;
  height: number;
  heights: HtmlRenderMeasuredHeight[];
}

export interface HtmlRenderEntry {
  id: string;
  itemId: string;
  runId: string;
  render: HtmlRenderReference;
}

export interface HtmlRenderTheme {
  appearance: 'dark' | 'light';
  variables: Record<string, string>;
}

interface ResultReadBudget {
  remainingBytes: number;
  remainingNodes: number;
  exceeded: boolean;
}

interface ResultEnvelope {
  data?: Record<string, Object>;
  failed: boolean;
}

export function clampHtmlRenderHeight(height: number): number {
  return Math.min(HTML_RENDER_MAX_HEIGHT, Math.max(HTML_RENDER_MIN_HEIGHT, Math.round(height)));
}

function readMeasuredHeights(value: Object | undefined): HtmlRenderMeasuredHeight[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MEASURED_HEIGHTS) {
    return [];
  }
  const heights: HtmlRenderMeasuredHeight[] = [];
  for (const entry of value as Object[]) {
    if (!Array.isArray(entry) || entry.length !== 2) return [];
    const widthVal = (entry as Object[])[0];
    const heightVal = (entry as Object[])[1];
    if (typeof widthVal !== 'number' || !Number.isInteger(widthVal) || widthVal < 1 || widthVal > 10000) {
      return [];
    }
    if (typeof heightVal !== 'number' || !Number.isFinite(heightVal)) {
      return [];
    }
    heights.push({ width: widthVal, height: clampHtmlRenderHeight(heightVal) });
  }
  heights.sort((left: HtmlRenderMeasuredHeight, right: HtmlRenderMeasuredHeight) => left.width - right.width);
  return heights;
}

export function readHtmlRenderReference(value: Object | undefined): HtmlRenderReference | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  const attachmentId = row.attachmentId;
  const title = row.title;
  const height = row.height;
  if (
    typeof attachmentId !== 'string' ||
    attachmentId.length === 0 ||
    attachmentId.length > 256 ||
    typeof title !== 'string' ||
    typeof height !== 'number' ||
    !Number.isFinite(height)
  ) {
    return undefined;
  }
  const trimmedTitle = title.trim().slice(0, HTML_RENDER_MAX_TITLE_LENGTH) || 'HTML';
  return {
    attachmentId,
    title: trimmedTitle,
    height: clampHtmlRenderHeight(height),
    heights: readMeasuredHeights(row.heights)
  };
}

function measuredHeightForWidth(heights: HtmlRenderMeasuredHeight[], width: number): number {
  let above = -1;
  for (let index = 0; index < heights.length; index += 1) {
    if (heights[index].width >= width) {
      above = index;
      break;
    }
  }
  const high = above === -1 ? heights.length - 1 : above;
  const low = heights[high].width === width ? high : Math.max(0, high - 1);
  return Math.max(heights[low].height, heights[high].height);
}

export function htmlRenderFrameHeight(
  reference: HtmlRenderReference,
  width: number,
  contentHeight?: number
): number {
  if (contentHeight !== undefined && Number.isFinite(contentHeight) && contentHeight > 0) {
    return Math.min(
      HTML_RENDER_MAX_FIT_HEIGHT,
      Math.max(HTML_RENDER_MIN_HEIGHT, Math.ceil(contentHeight))
    );
  }
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 360;
  if (!reference.heights || reference.heights.length === 0) {
    return clampHtmlRenderHeight(reference.height);
  }
  const cap = measuredHeightForWidth(reference.heights, HTML_RENDER_COLUMN_WIDTH) > reference.height
    ? reference.height
    : HTML_RENDER_MAX_HEIGHT;
  return clampHtmlRenderHeight(Math.min(cap, measuredHeightForWidth(reference.heights, safeWidth)));
}

export function htmlRenderFileName(title: string): string {
  const name = (title || '')
    .replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim();
  return (name || 'Page') + '.html';
}

function resolveT3McpToolName(rawName: string): string {
  const label = rawName.replace(/\s+(?:complete|completed)\s*$/i, '').trim();
  if (!label) return '';
  const mcpMatch = /^mcp__(.+?)__(.+)$/i.exec(label);
  if (mcpMatch) {
    const server = mcpMatch[1].toLowerCase();
    const tool = mcpMatch[2];
    return T3_MCP_SERVER_ALIASES.includes(server) ? tool : '';
  }
  const namespaceMatch = /^(?:@)?(t3[-_]code[-_]direct|t3-code|t3_code|t3code)(?:::|[.:/]|\s*·\s*)(.+)$/i.exec(label);
  if (namespaceMatch) {
    return namespaceMatch[2];
  }
  const prefixed = /^(?:mcp[-_]{1,2})?t3[-_ ]?code(?:__|[-_.:/ ])(.+)$/i.exec(label);
  const candidate = prefixed ? prefixed[1] : label;
  if (candidate === HTML_RENDER_TOOL_NAME) {
    return HTML_RENDER_TOOL_NAME;
  }
  if (/^t3-code-/i.test(label) && label.endsWith('_' + HTML_RENDER_TOOL_NAME)) {
    return HTML_RENDER_TOOL_NAME;
  }
  return candidate;
}

export function isHtmlRenderToolName(toolName: string): boolean {
  const trimmed = (toolName || '').trim();
  if (!trimmed) return false;
  if (trimmed === OPENCODE_CODE_MODE_TOOL_NAME) return true;
  return resolveT3McpToolName(trimmed) === HTML_RENDER_TOOL_NAME;
}

function estimateUtf8Length(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function readResultEnvelope(value: Object | undefined, budget: ResultReadBudget, depth: number = 0): ResultEnvelope {
  if (depth > MAX_ENVELOPE_DEPTH || budget.remainingNodes <= 0) {
    budget.exceeded = true;
    return { failed: false };
  }
  budget.remainingNodes -= 1;
  if (value === undefined || value === null) return { failed: false };
  if (typeof value === 'string') {
    if (value.length > budget.remainingBytes) {
      budget.exceeded = true;
      return { failed: false };
    }
    const bytes = estimateUtf8Length(value);
    if (bytes > budget.remainingBytes) {
      budget.exceeded = true;
      return { failed: false };
    }
    budget.remainingBytes -= bytes;
    try {
      const parsed: Object = JSON.parse(value) as Object;
      return readResultEnvelope(parsed, budget, depth + 1);
    } catch (_) {
      return { failed: false };
    }
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_CONTENT_BLOCKS) {
      budget.exceeded = true;
      return { failed: false };
    }
    let data: Record<string, Object> | undefined = undefined;
    let failed = false;
    for (const block of value as Object[]) {
      let textField: Object | undefined = undefined;
      if (block !== null && block !== undefined && typeof block === 'object' && !Array.isArray(block)) {
        const blockRec = block as Record<string, Object>;
        const rawText = blockRec.text;
        if (rawText !== null && rawText !== undefined && typeof rawText === 'object' && !Array.isArray(rawText)) {
          const inner = rawText as Record<string, Object>;
          textField = inner.text !== undefined ? inner.text : rawText;
        } else {
          textField = rawText;
        }
      }
      const nested = readResultEnvelope(textField, budget, depth + 1);
      if (data === undefined && nested.data !== undefined) data = nested.data;
      if (nested.failed) failed = true;
      if (budget.exceeded) break;
    }
    return { data, failed };
  }
  if (typeof value !== 'object') return { failed: false };
  const row = value as Record<string, Object>;
  const failed =
    row.isError === true ||
    row.is_error === true ||
    row._tag === 'OrchestratorMcpFailure' ||
    (row.error !== undefined && row.error !== null);
  const terminal = typeof row.output === 'string' ? row.output : '';
  const marker = terminal.indexOf(TERMINAL_OUTPUT_MARKER);
  const content: Object | undefined =
    row.structuredContent !== undefined
      ? row.structuredContent
      : row.content !== undefined
        ? row.content
        : marker >= 0
          ? terminal.slice(marker + TERMINAL_OUTPUT_MARKER.length)
          : undefined;
  if (content !== undefined) {
    const nested = readResultEnvelope(content, budget, depth + 1);
    return { data: nested.data, failed: failed || nested.failed };
  }
  return { data: row, failed };
}

export function htmlRenderFromToolItem(item: Record<string, Object>): HtmlRenderReference | undefined {
  const type = typeof item.type === 'string' ? item.type : '';
  if (type && type !== 'dynamic_tool') return undefined;
  const status = typeof item.status === 'string' ? item.status : '';
  if (status && status !== 'completed') return undefined;
  const toolName = typeof item.toolName === 'string' ? item.toolName : '';
  const titleName = typeof item.title === 'string' ? item.title : '';
  if (!isHtmlRenderToolName(toolName) && !isHtmlRenderToolName(titleName)) {
    return undefined;
  }
  const budget: ResultReadBudget = {
    remainingBytes: MAX_PARSED_BYTES,
    remainingNodes: MAX_ENVELOPE_NODES,
    exceeded: false
  };
  const envelope = readResultEnvelope(item.output, budget);
  if (envelope.failed || budget.exceeded || !envelope.data) return undefined;
  return readHtmlRenderReference(envelope.data.htmlRender);
}

export function harmonyHtmlRenderTheme(dark: boolean): HtmlRenderTheme {
  const sans = '-apple-system, BlinkMacSystemFont, "HarmonyOS Sans", "Segoe UI", system-ui, sans-serif';
  const mono = '"SF Mono", "HarmonyOS Sans", Menlo, Consolas, "Liberation Mono", monospace';
  if (dark) {
    const vars: Record<string, string> = {};
    vars['--background'] = '#0a0a0a';
    vars['--foreground'] = '#f5f5f5';
    vars['--muted'] = '#1a1b1b';
    vars['--muted-foreground'] = '#838383';
    vars['--card'] = '#111111';
    vars['--card-foreground'] = '#f5f5f5';
    vars['--popover'] = '#161616';
    vars['--popover-foreground'] = '#f5f5f5';
    vars['--secondary'] = '#1a1b1b';
    vars['--secondary-foreground'] = '#f5f5f5';
    vars['--border'] = '#262626';
    vars['--input'] = '#1e1e1e';
    vars['--ring'] = '#346bf1';
    vars['--primary'] = '#f5f5f5';
    vars['--primary-foreground'] = '#0a0a0a';
    vars['--accent'] = '#5585f5';
    vars['--accent-foreground'] = '#ffffff';
    vars['--accent-surface'] = '#121b34';
    vars['--accent-surface-foreground'] = '#5585f5';
    vars['--destructive'] = '#ff6467';
    vars['--destructive-foreground'] = '#ffffff';
    vars['--destructive-surface'] = '#301214';
    vars['--warning'] = '#ffb900';
    vars['--warning-foreground'] = '#0a0a0a';
    vars['--warning-surface'] = '#312108';
    vars['--success'] = '#10b981';
    vars['--success-foreground'] = '#34d399';
    vars['--info'] = '#3b82f6';
    vars['--info-foreground'] = '#60a5fa';
    vars['--code-background'] = '#161616';
    vars['--code-foreground'] = '#f5f5f5';
    vars['--chart-1'] = '#5585f5';
    vars['--chart-2'] = '#2dd4bf';
    vars['--chart-3'] = '#fbbf24';
    vars['--chart-4'] = '#c084fc';
    vars['--chart-5'] = '#fb7185';
    vars['--chart-6'] = '#a3e635';
    vars['--radius'] = '0.625rem';
    vars['--font-sans'] = sans;
    vars['--font-mono'] = mono;
    return { appearance: 'dark', variables: vars };
  }
  const vars: Record<string, string> = {};
  vars['--background'] = '#fcfcfc';
  vars['--foreground'] = '#27272a';
  vars['--muted'] = '#f4f4f5';
  vars['--muted-foreground'] = '#6f6f79';
  vars['--card'] = '#ffffff';
  vars['--card-foreground'] = '#27272a';
  vars['--popover'] = '#ffffff';
  vars['--popover-foreground'] = '#27272a';
  vars['--secondary'] = '#efeff1';
  vars['--secondary-foreground'] = '#27272a';
  vars['--border'] = '#e4e4e7';
  vars['--input'] = '#d4d4d8';
  vars['--ring'] = '#1b4ed8';
  vars['--primary'] = '#27272a';
  vars['--primary-foreground'] = '#fcfcfc';
  vars['--accent'] = '#1b4ed8';
  vars['--accent-foreground'] = '#ffffff';
  vars['--accent-surface'] = '#e0e6f7';
  vars['--accent-surface-foreground'] = '#1b4ed8';
  vars['--destructive'] = '#c10007';
  vars['--destructive-foreground'] = '#ffffff';
  vars['--destructive-surface'] = '#fcebec';
  vars['--warning'] = '#bb4d00';
  vars['--warning-foreground'] = '#ffffff';
  vars['--warning-surface'] = '#fcf4e8';
  vars['--success'] = '#10b981';
  vars['--success-foreground'] = '#047857';
  vars['--info'] = '#3b82f6';
  vars['--info-foreground'] = '#1d4ed8';
  vars['--code-background'] = '#f4f4f5';
  vars['--code-foreground'] = '#27272a';
  vars['--chart-1'] = '#1b4ed8';
  vars['--chart-2'] = '#0d9488';
  vars['--chart-3'] = '#d97706';
  vars['--chart-4'] = '#9333ea';
  vars['--chart-5'] = '#e11d48';
  vars['--chart-6'] = '#65a30d';
  vars['--radius'] = '0.625rem';
  vars['--font-sans'] = sans;
  vars['--font-mono'] = mono;
  return { appearance: 'light', variables: vars };
}

export function htmlRenderThemeFragment(theme: HtmlRenderTheme): string {
  return '#' + THEME_FRAGMENT_KEY + '=' + encodeURIComponent(JSON.stringify(theme));
}

export function htmlRenderThemeMessageJson(theme: HtmlRenderTheme): string {
  const styles: Record<string, Object> = {};
  styles.variables = theme.variables;
  const params: Record<string, Object> = {};
  params.theme = theme.appearance;
  params.styles = styles;
  const payload: Record<string, Object> = {};
  payload.jsonrpc = '2.0';
  payload.method = HOST_CONTEXT_CHANGED_METHOD;
  payload.params = params;
  return JSON.stringify(payload);
}

export function htmlRenderFallbackCssScript(theme: HtmlRenderTheme): string {
  const keys = Object.keys(theme.variables);
  const parts: string[] = [];
  for (const key of keys) {
    parts.push(key + ':' + theme.variables[key]);
  }
  const varsCss = ':root{' + parts.join(';') + ';color-scheme:' + theme.appearance + ';}';
  const baseCss = 'html,body{background:var(--background);color:var(--foreground);font-family:var(--font-sans);}';
  return '(function(){' +
    'var d=document.documentElement,h=document.head||d;if(!h)return;' +
    'var el=document.getElementById("t3-fallback-theme");' +
    'if(!el){' +
    'if(getComputedStyle(d).getPropertyValue("--foreground").trim())return;' +
    'el=document.createElement("style");el.id="t3-fallback-theme";' +
    'if(h.firstChild)h.insertBefore(el,h.firstChild);else h.appendChild(el);' +
    '}' +
    'var usesT3=false;' +
    'var styles=document.querySelectorAll("style");' +
    'for(var i=0;i<styles.length;i++){' +
    'if(styles[i]===el)continue;' +
    'var txt=styles[i].textContent||"";' +
    'if(txt.indexOf("--foreground")>=0||txt.indexOf("--card")>=0||txt.indexOf("--chart-1")>=0){usesT3=true;break;}' +
    '}' +
    'el.textContent=' + JSON.stringify(varsCss) + '+(usesT3?' + JSON.stringify(baseCss) + ':"");' +
    '})()';
}

export function stripUrlFragment(url: string): string {
  const hash = url.indexOf('#');
  return hash >= 0 ? url.slice(0, hash) : url;
}

export function isSafeExternalHttpUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  if (/[\u0000-\u001f\u007f]/.test(url)) return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return false;
  const schemeEnd = trimmed.indexOf('://');
  const rest = trimmed.slice(schemeEnd + 3);
  let authorityEnd = rest.length;
  for (const sep of ['/', '?', '#']) {
    const idx = rest.indexOf(sep);
    if (idx >= 0 && idx < authorityEnd) authorityEnd = idx;
  }
  const authority = rest.slice(0, authorityEnd);
  if (!authority || authority.includes('\\')) return false;
  const at = authority.lastIndexOf('@');
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  if (!hostPort) return false;
  if (hostPort.startsWith('[')) {
    const close = hostPort.indexOf(']');
    if (close <= 1) return false;
    const host = hostPort.slice(1, close);
    if (!/^[a-fA-F0-9:]+$/.test(host)) return false;
    const after = hostPort.slice(close + 1);
    if (after) {
      if (!/^:\d{1,5}$/.test(after)) return false;
      const port = Number(after.slice(1));
      if (port < 1 || port > 65535) return false;
    }
    return true;
  }
  const colon = hostPort.indexOf(':');
  if (colon >= 0 && hostPort.indexOf(':', colon + 1) >= 0) return false;
  const host = colon >= 0 ? hostPort.slice(0, colon) : hostPort;
  if (!host || host === '.' || host === '..' || /[\\/@?#<>"{}|^`\[\]\s]/.test(host)) return false;
  if (colon >= 0) {
    const portStr = hostPort.slice(colon + 1);
    if (!/^\d{1,5}$/.test(portStr)) return false;
    const port = Number(portStr);
    if (port < 1 || port > 65535) return false;
  }
  return true;
}

export function shouldOpenHtmlExternalLink(
  url: string,
  isUserGesture: boolean,
  isMainFrame: boolean = true
): boolean {
  return isUserGesture === true && isMainFrame === true && isSafeExternalHttpUrl(url);
}

export function shouldAllowHtmlRenderNavigation(
  requestUrl: string,
  currentUri: string,
  isMainFrame: boolean
): boolean {
  if (typeof requestUrl !== 'string' || !requestUrl) return false;
  if (/[\u0000-\u001f\u007f]/.test(requestUrl)) return false;
  if (!isMainFrame) {
    const trimmed = requestUrl.trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    if (stripUrlFragment(lower) === 'about:blank') return true;
    if (lower.startsWith('data:') || lower.startsWith('blob:')) return true;
    return isSafeExternalHttpUrl(trimmed);
  }
  if (typeof currentUri !== 'string' || !currentUri) return false;
  return stripUrlFragment(requestUrl) === stripUrlFragment(currentUri);
}

export function readHtmlRenderOverflow(raw: string): { x: boolean; y: boolean; contentHeight: number } | undefined {
  try {
    const parsed = record(JSON.parse(raw) as Object);
    if (typeof parsed.x !== 'boolean' || typeof parsed.y !== 'boolean') return undefined;
    const height = typeof parsed.height === 'number' && Number.isFinite(parsed.height) && parsed.height > 0
      ? Math.ceil(parsed.height)
      : 0;
    return { x: parsed.x, y: parsed.y, contentHeight: height };
  } catch (_) {
    return undefined;
  }
}

export type HtmlRenderNestedScrollPolicy = 'self-only' | 'self-first' | 'parent-first';
export type HtmlRenderOverScrollPolicy = 'always' | 'never';

export function htmlRenderNestedScrollPolicy(nested: boolean, overflowY: boolean): HtmlRenderNestedScrollPolicy {
  if (!nested) return 'self-only';
  return overflowY ? 'self-first' : 'parent-first';
}

export function htmlRenderOverScrollPolicy(nested: boolean): HtmlRenderOverScrollPolicy {
  return nested ? 'never' : 'always';
}

export interface HtmlRenderImageItem {
  src: string;
  name: string;
}

export interface HtmlRenderImageRequest {
  images: HtmlRenderImageItem[];
  index: number;
}

const DATA_IMAGE_HEADER_RE =
  /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|heic|heif|svg\+xml)(?:;charset=[a-z0-9._-]+)?;base64$/i;

function isBase64Body(value: string, startIndex: number): boolean {
  if (startIndex >= value.length) return false;
  for (let i = startIndex; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const ok =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 43 ||
      code === 47 ||
      code === 61;
    if (!ok) return false;
  }
  return true;
}

export function isSafeHtmlRenderImageSrc(src: string): boolean {
  if (typeof src !== 'string' || !src) return false;
  if (/[\u0000-\u001f\u007f]/.test(src)) return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) {
    return isSafeExternalHttpUrl(trimmed);
  }
  if (/^data:/i.test(trimmed)) {
    if (trimmed.length > HTML_RENDER_MAX_IMAGE_DATA_URI_CHARS) return false;
    const comma = trimmed.indexOf(',');
    if (comma <= 0 || comma > 96 || comma === trimmed.length - 1) return false;
    const header = trimmed.slice(0, comma);
    if (!DATA_IMAGE_HEADER_RE.test(header)) return false;
    return isBase64Body(trimmed, comma + 1);
  }
  return false;
}

export function clampHtmlRenderImageTitle(raw: Object | undefined): string {
  if (typeof raw !== 'string') return '图片';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (!cleaned) return '图片';
  if (cleaned.length <= HTML_RENDER_MAX_IMAGE_TITLE_LENGTH) return cleaned;
  const last = cleaned.charCodeAt(HTML_RENDER_MAX_IMAGE_TITLE_LENGTH - 1);
  const end = HTML_RENDER_MAX_IMAGE_TITLE_LENGTH - (last >= 0xd800 && last <= 0xdbff ? 1 : 0);
  const sliced = cleaned.slice(0, end).trim();
  return sliced || '图片';
}

interface NativeSrcFingerprint {
  len: number;
  head: string;
  tail: string;
  h1: number;
  h2: number;
}

const NATIVE_EXACT_MATCH_LIMIT = 2048;
const NATIVE_SAMPLE_CHUNKS = 128;
const NATIVE_SAMPLE_SPAN = 16;
const GALLERY_BUDGET_HEADROOM = 65536;
const PAYLOAD_ESCAPE_HEADROOM = 4096;

function fingerprintNativeSrc(value: string): NativeSrcFingerprint {
  const len = value.length;
  let h1 = 2166136261;
  let h2 = 5381;
  for (let k = 0; k < NATIVE_SAMPLE_CHUNKS; k += 1) {
    const start = Math.floor((k * (len - NATIVE_SAMPLE_SPAN)) / (NATIVE_SAMPLE_CHUNKS - 1));
    for (let j = 0; j < NATIVE_SAMPLE_SPAN; j += 1) {
      const c = value.charCodeAt(start + j);
      h1 ^= c;
      h1 = (h1 + (h1 << 1) + (h1 << 4) + (h1 << 7) + (h1 << 8) + (h1 << 24)) >>> 0;
      h2 = (((h2 << 5) + h2) ^ c) >>> 0;
    }
  }
  return {
    len,
    head: value.slice(0, 64),
    tail: value.slice(-64),
    h1,
    h2
  };
}

export function parseHtmlRenderJsStringResult(raw: string): string {
  if (typeof raw !== 'string') return '';
  if (raw.length === 0 || raw.length > HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS) return '';
  let text = raw.trim();
  if (!text || text === 'null' || text === 'undefined') return '';
  if (text.startsWith('"')) {
    try {
      const unquoted: Object = JSON.parse(text) as Object;
      if (typeof unquoted === 'string') {
        text = unquoted;
      } else {
        return '';
      }
    } catch (_) {
      return '';
    }
  }
  if (text.length === 0 || text.length > HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS) return '';
  return text;
}

function nativeFallbackRequest(pinnedSrc: string): HtmlRenderImageRequest {
  return {
    images: [{ src: pinnedSrc, name: clampHtmlRenderImageTitle('') }],
    index: 0
  };
}

export function resolveNativeHtmlRenderImageTap(
  hitType: number,
  nativeExtra: string,
  rawJsResult: string
): HtmlRenderImageRequest | undefined {
  if (hitType !== HTML_RENDER_HIT_TEST_TYPE_IMG) {
    return undefined;
  }
  const pinnedSrc = typeof nativeExtra === 'string' ? nativeExtra.trim() : '';
  if (!pinnedSrc || !isSafeHtmlRenderImageSrc(pinnedSrc)) {
    return undefined;
  }

  const jsonText = parseHtmlRenderJsStringResult(rawJsResult);
  if (!jsonText) {
    return nativeFallbackRequest(pinnedSrc);
  }

  let parsed: Object;
  try {
    parsed = JSON.parse(jsonText) as Object;
  } catch (_) {
    return nativeFallbackRequest(pinnedSrc);
  }
  if (parsed === null || parsed === undefined || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return nativeFallbackRequest(pinnedSrc);
  }

  const msg = parsed as Record<string, Object>;
  if (msg.blocked === true) {
    return undefined;
  }
  if (msg.found === false) {
    return nativeFallbackRequest(pinnedSrc);
  }

  const rawSrc = typeof msg.src === 'string' ? msg.src.trim() : '';
  const matchedNativeFlag = msg.matchedNative === true;
  const rawIndex = typeof msg.index === 'number' && Number.isSafeInteger(msg.index) ? msg.index : -1;
  const hasRawImages = Array.isArray(msg.images);
  let clickedNameRaw: Object | undefined = msg.name;

  if (rawSrc.length > 0 && rawSrc !== pinnedSrc) {
    return nativeFallbackRequest(pinnedSrc);
  }
  let jsAgrees = matchedNativeFlag || rawSrc === pinnedSrc;
  if (hasRawImages && rawIndex >= 0) {
    const rawImages = msg.images as Object[];
    if (rawIndex < rawImages.length) {
      const entry = rawImages[rawIndex];
      if (entry !== null && entry !== undefined && typeof entry === 'object' && !Array.isArray(entry)) {
        const row = entry as Record<string, Object>;
        const rowSrc = typeof row.src === 'string' ? row.src.trim() : '';
        if (rowSrc.length > 0 && rowSrc !== pinnedSrc) {
          return nativeFallbackRequest(pinnedSrc);
        }
        if (row.native === true || rowSrc === pinnedSrc) {
          jsAgrees = true;
          if (clickedNameRaw === undefined) {
            clickedNameRaw = row.name;
          }
        }
      }
    }
  }
  if (!jsAgrees) {
    return nativeFallbackRequest(pinnedSrc);
  }

  const clicked: HtmlRenderImageItem = {
    src: pinnedSrc,
    name: clampHtmlRenderImageTitle(clickedNameRaw)
  };

  if (!hasRawImages) {
    return { images: [clicked], index: 0 };
  }

  const rawImages = msg.images as Object[];
  const gallery: HtmlRenderImageItem[] = [];
  let at = -1;
  let totalChars = 0;
  const scanLimit = Math.min(rawImages.length, HTML_RENDER_MAX_GALLERY_IMAGES * 4);
  for (let pos = 0; pos < scanLimit && gallery.length < HTML_RENDER_MAX_GALLERY_IMAGES; pos += 1) {
    const entry = rawImages[pos];
    if (entry === null || entry === undefined || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, Object>;
    let entrySrc = '';
    if (row.native === true && pos === rawIndex) {
      entrySrc = pinnedSrc;
    } else if (typeof row.src === 'string') {
      const trimmed = row.src.trim();
      if (!isSafeHtmlRenderImageSrc(trimmed)) continue;
      entrySrc = trimmed;
    } else {
      continue;
    }
    if (totalChars + entrySrc.length > HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS) continue;
    totalChars += entrySrc.length;
    if (pos === rawIndex) at = gallery.length;
    gallery.push({
      src: entrySrc,
      name: clampHtmlRenderImageTitle(row.name)
    });
  }

  if (at >= 0 && at < gallery.length && gallery[at].src === clicked.src) {
    return { images: gallery, index: at };
  }
  return { images: [clicked], index: 0 };
}

export function htmlRenderInspectTappedImageScript(
  tapX: number,
  tapY: number,
  nativeExtra: string = ''
): string {
  const safeX = Number.isFinite(tapX) ? tapX : -1;
  const safeY = Number.isFinite(tapY) ? tapY : -1;
  const cleanNative = typeof nativeExtra === 'string' ? nativeExtra.trim() : '';
  const hasNative = cleanNative.length > 0;
  const useExact = hasNative && cleanNative.length <= NATIVE_EXACT_MATCH_LIMIT;
  const fp = hasNative && !useExact ? fingerprintNativeSrc(cleanNative) : undefined;
  const nativeExactJson = useExact ? JSON.stringify(cleanNative) : 'null';
  const fpLen = fp ? fp.len : 0;
  const fpHeadJson = fp ? JSON.stringify(fp.head) : '""';
  const fpTailJson = fp ? JSON.stringify(fp.tail) : '""';
  const fpH1 = fp ? fp.h1 : 0;
  const fpH2 = fp ? fp.h2 : 0;
  const galleryBudget = HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS - GALLERY_BUDGET_HEADROOM;
  const maxSerialized = HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS - PAYLOAD_ESCAPE_HEADROOM;
  const titleCap = HTML_RENDER_MAX_IMAGE_TITLE_LENGTH + 16;

  return '(function(){' +
    'var X=' + safeX + ',Y=' + safeY + ';' +
    'var HAS_NATIVE=' + (hasNative ? 'true' : 'false') + ';' +
    'var NATIVE_EXACT=' + nativeExactJson + ';' +
    'var NATIVE_LEN=' + fpLen + ',NATIVE_HEAD=' + fpHeadJson + ',NATIVE_TAIL=' + fpTailJson + ',NATIVE_H1=' + fpH1 + ',NATIVE_H2=' + fpH2 + ';' +
    'var MAX_IMAGES=' + HTML_RENDER_MAX_GALLERY_IMAGES + ';' +
    'var MAX_DATA=' + HTML_RENDER_MAX_IMAGE_DATA_URI_CHARS + ';' +
    'var GALLERY_BUDGET=' + galleryBudget + ';' +
    'var MAX_OUT=' + maxSerialized + ';' +
    'var TITLE_CAP=' + titleCap + ';' +
    'var BLOCKED="a[href],button,[role=\\"button\\"],[role=\\"link\\"]";' +
    'function matchesNative(v){' +
    'if(!HAS_NATIVE||typeof v!=="string")return false;' +
    'var s=v.trim();' +
    'if(NATIVE_EXACT!==null)return s===NATIVE_EXACT;' +
    'if(s.length!==NATIVE_LEN)return false;' +
    'if(s.slice(0,64)!==NATIVE_HEAD||s.slice(-64)!==NATIVE_TAIL)return false;' +
    'var h1=2166136261,h2=5381;' +
    'for(var k=0;k<' + NATIVE_SAMPLE_CHUNKS + ';k++){' +
    'var st=Math.floor((k*(s.length-' + NATIVE_SAMPLE_SPAN + '))/' + (NATIVE_SAMPLE_CHUNKS - 1) + ');' +
    'for(var j=0;j<' + NATIVE_SAMPLE_SPAN + ';j++){' +
    'var c=s.charCodeAt(st+j);' +
    'h1^=c;' +
    'h1=(h1+(h1<<1)+(h1<<4)+(h1<<7)+(h1<<8)+(h1<<24))>>>0;' +
    'h2=(((h2<<5)+h2)^c)>>>0;' +
    '}' +
    '}' +
    'return h1===NATIVE_H1&&h2===NATIVE_H2;' +
    '}' +
    'function deepAt(x,y){' +
    'if(typeof document.elementFromPoint!=="function")return null;' +
    'var el=document.elementFromPoint(x,y),d=0;' +
    'while(el&&el.shadowRoot&&typeof el.shadowRoot.elementFromPoint==="function"&&d<8){' +
    'var nx=el.shadowRoot.elementFromPoint(x,y);' +
    'if(!nx||nx===el)break;el=nx;d++;' +
    '}' +
    'return el;' +
    '}' +
    'function isBlocked(el){' +
    'var cur=el,d=0;' +
    'while(cur&&d<8){' +
    'if(typeof cur.closest==="function"&&cur.closest(BLOCKED))return true;' +
    'var root=typeof cur.getRootNode==="function"?cur.getRootNode():null;' +
    'cur=root&&root.host?root.host:null;d++;' +
    '}' +
    'return false;' +
    '}' +
    'function isVisible(el){' +
    'if(typeof getComputedStyle==="function"){' +
    'var cs=getComputedStyle(el);' +
    'if(cs&&(cs.display==="none"||cs.visibility==="hidden"||parseFloat(cs.opacity)===0))return false;' +
    '}' +
    'if(typeof el.getBoundingClientRect==="function"){' +
    'var r=el.getBoundingClientRect();' +
    'if(r&&(r.width<=0||r.height<=0))return false;' +
    '}' +
    'return true;' +
    '}' +
    'function readName(el){' +
    'var n="";' +
    'if(typeof el.alt==="string"&&el.alt.trim())n=el.alt.trim();' +
    'else if(typeof el.title==="string"&&el.title.trim())n=el.title.trim();' +
    'return n.length>TITLE_CAP?n.slice(0,TITLE_CAP):n;' +
    '}' +
    'var hit=null,vv=typeof window!=="undefined"?window.visualViewport:null;' +
    'if(vv&&typeof vv.scale==="number"&&vv.scale>0&&(vv.scale!==1||vv.offsetLeft||vv.offsetTop)){' +
    'hit=deepAt((vv.offsetLeft||0)+X/vv.scale,(vv.offsetTop||0)+Y/vv.scale);' +
    '}' +
    'if(!hit||hit.tagName!=="IMG"){' +
    'var direct=deepAt(X,Y);' +
    'if(direct&&(direct.tagName==="IMG"||!hit))hit=direct;' +
    '}' +
    'if(!hit)return JSON.stringify({found:false});' +
    'var img=hit.tagName==="IMG"?hit:(typeof hit.closest==="function"?hit.closest("img"):null);' +
    'if(img){if(isBlocked(img))return JSON.stringify({blocked:true});}' +
    'else{if(isBlocked(hit))return JSON.stringify({blocked:true});return JSON.stringify({found:false});}' +
    'if(!isVisible(img))return JSON.stringify({found:false});' +
    'var u=img.currentSrc||img.src||"";' +
    'if(typeof u!=="string")return JSON.stringify({found:false});' +
    'u=u.trim();' +
    'if(!u)return JSON.stringify({found:false});' +
    'var matched=matchesNative(u);' +
    'if(!matched&&u.length>MAX_DATA)return JSON.stringify({found:false});' +
    'var name=readName(img);' +
    'var single=matched?JSON.stringify({found:true,matchedNative:true,name:name}):JSON.stringify({found:true,src:u,name:name});' +
    'var otherBudget=GALLERY_BUDGET-u.length;' +
    'var g=[],idx=-1,otherUsed=0,imgs=document.images||[];' +
    'for(var k=0;k<imgs.length&&g.length<MAX_IMAGES;k++){' +
    'var m=imgs[k];' +
    'if(!m||isBlocked(m))continue;' +
    'if(m!==img&&!isVisible(m))continue;' +
    'var v=m.currentSrc||m.src||"";' +
    'if(typeof v!=="string")continue;' +
    'v=v.trim();' +
    'if(!v||v.length>MAX_DATA)continue;' +
    'if(m===img){' +
    'idx=g.length;' +
    'g.push(matched?{native:true,name:name}:{src:u,name:name});' +
    'continue;' +
    '}' +
    'if(otherUsed+v.length>otherBudget)continue;' +
    'otherUsed+=v.length;' +
    'g.push({src:v,name:readName(m)});' +
    '}' +
    'if(g.length>1&&idx>=0){' +
    'var multi=matched?JSON.stringify({found:true,matchedNative:true,images:g,index:idx}):JSON.stringify({found:true,images:g,index:idx});' +
    'if(multi.length<=MAX_OUT)return multi;' +
    '}' +
    'return single.length<=MAX_OUT?single:JSON.stringify({found:false});' +
    '})()';
}
