export interface PreviewViewport { width: number; height: number; }
export interface PreviewPoint { x: number; y: number; }
export type PreviewDialogType = 'alert' | 'confirm' | 'prompt' | 'beforeunload' | 'auth';
export interface PreviewDialog {
  type: PreviewDialogType;
  message: string;
  defaultValue: string;
  authChallengeId?: string;
}
export interface PreviewDialogDraft {
  promptText: string;
  username: string;
  password: string;
}
export interface PreviewDialogReplyDraft {
  promptText?: string;
  username?: string;
  password?: string;
}
export interface PreviewSelectOption {
  label: string;
  disabled: boolean;
}
export interface PreviewSelectMenu {
  id: string;
  options: PreviewSelectOption[];
  selectedIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PreviewControl {
  canOperate: boolean;
  controller: string;
  generation: number;
  dialog: PreviewDialog | null;
}
export const PREVIEW_MAX_FRAME_BYTES = 2 * 1024 * 1024;
export const PREVIEW_MAX_MESSAGE_CHARS = 65536;
export const PREVIEW_MAX_SELECT_MESSAGE_CHARS = 512 * 1024;
export const PREVIEW_MAX_SELECT_OPTIONS = 2000;
export const PREVIEW_MAX_SELECT_LABEL_CHARS = 150;
export const PREVIEW_MAX_DIALOG_TEXT_CHARS = 4000;
export const PREVIEW_MAX_CONSECUTIVE_OVERSIZE_FRAMES = 3;
export const PREVIEW_SELECT_MENU_OVERSIZED_NOTICE = '下拉选项过多，暂不支持移动端展开，请在桌面端选择';

export interface PreviewSelectMenuParseResult {
  ok: boolean;
  menu?: PreviewSelectMenu;
  oversized: boolean;
  reason: string;
}

interface PreviewJsonStringToken {
  value: string;
  next: number;
}

const PREVIEW_DIALOG_TYPES: string[] = ['alert', 'confirm', 'prompt', 'beforeunload', 'auth'];
const PREVIEW_MAX_ID_CHARS = 256;

function clampPreviewText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  const last = value.charCodeAt(maxChars - 1);
  const end = maxChars - (last >= 0xd800 && last <= 0xdbff ? 1 : 0);
  return value.slice(0, end);
}

function isValidPreviewTokenId(value: Object | undefined): boolean {
  return typeof value === 'string' && value.length > 0 && value.trim().length > 0 &&
    value.length <= PREVIEW_MAX_ID_CHARS && !/[\u0000-\u001f\u007f]/.test(value);
}

const PREVIEW_SOURCE_EDGE = 4096;
const PREVIEW_SOURCE_PIXELS = 8294400;
const PREVIEW_OUTPUT_EDGE = 1920;
const PREVIEW_OUTPUT_PIXELS = 2073600;

function boundedImageSize(size: PreviewViewport, maxEdge: number, maxPixels: number): boolean {
  return Number.isSafeInteger(size.width) && Number.isSafeInteger(size.height) &&
    size.width > 0 && size.height > 0 && size.width <= maxEdge && size.height <= maxEdge &&
    size.width * size.height <= maxPixels;
}
export function previewSourceOversized(source: PreviewViewport): boolean {
  if (!Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height) || source.width < 1 || source.height < 1) {
    throw new Error('预览 JPEG 原图尺寸信息无效');
  }
  return !boundedImageSize(source, PREVIEW_SOURCE_EDGE, PREVIEW_SOURCE_PIXELS);
}
export function previewDecodeSize(source: PreviewViewport): PreviewViewport {
  if (previewSourceOversized(source)) throw new Error('预览 JPEG 原图尺寸超限');
  const scale = Math.min(1, PREVIEW_OUTPUT_EDGE / source.width, PREVIEW_OUTPUT_EDGE / source.height,
    Math.sqrt(PREVIEW_OUTPUT_PIXELS / (source.width * source.height)));
  return { width: Math.max(1, Math.floor(source.width * scale)), height: Math.max(1, Math.floor(source.height * scale)) };
}
export function previewOutputSize(output: PreviewViewport, source: PreviewViewport): boolean {
  return boundedImageSize(output, PREVIEW_OUTPUT_EDGE, PREVIEW_OUTPUT_PIXELS) &&
    previewFrameMatchesViewport(output, source);
}

export function previewViewport(width: Object, height: Object): PreviewViewport {
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isFinite(width) || !Number.isFinite(height) ||
    width < 1 || height < 1 || width > 3840 || height > 3840 || width * height > 3840 * 2160) {
    throw new Error('预览画面尺寸无效');
  }
  return { width, height };
}
// Streaming reports CSS coordinates after zoom; these dimensions never allocate a bitmap.
export function previewStreamViewport(width: Object, height: Object): PreviewViewport {
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isFinite(width) || !Number.isFinite(height) ||
    width < 1 || height < 1 || width > 15360 || height > 15360 || width * height > 3840 * 2160 * 16) {
    throw new Error('预览 CSS 视口尺寸无效');
  }
  return { width, height };
}
export function previewPoint(x: number, y: number, width: number, height: number,
  viewport: PreviewViewport): PreviewPoint | undefined {
  if (viewport.width <= 0 || viewport.height <= 0 || ![x, y, width, height, viewport.width, viewport.height].every((value: number): boolean => Number.isFinite(value)) || width <= 0 || height <= 0) return undefined;
  const scale = Math.min(width / viewport.width, height / viewport.height);
  const left = (width - viewport.width * scale) / 2;
  const top = (height - viewport.height * scale) / 2;
  const px = (x - left) / scale; const py = (y - top) / scale;
  if (px < 0 || py < 0 || px >= viewport.width || py >= viewport.height) return undefined;
  return { x: px, y: py };
}
export function previewDialog(value: Object | undefined | null): PreviewDialog | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('预览控制状态无效');
  const raw = value as Record<string, Object>;
  if (typeof raw.type !== 'string' || !PREVIEW_DIALOG_TYPES.includes(raw.type) ||
    typeof raw.message !== 'string' || typeof raw.defaultValue !== 'string') {
    throw new Error('预览控制状态无效');
  }
  const dialogType = raw.type as PreviewDialogType;
  let authChallengeId: string | undefined = undefined;
  if (raw.authChallengeId !== undefined) {
    if (!isValidPreviewTokenId(raw.authChallengeId)) throw new Error('预览控制状态无效');
    authChallengeId = raw.authChallengeId as string;
  }
  if (dialogType === 'auth' && !authChallengeId) {
    throw new Error('预览控制状态无效');
  }
  const dialog: PreviewDialog = {
    type: dialogType,
    message: clampPreviewText(raw.message, PREVIEW_MAX_DIALOG_TEXT_CHARS),
    defaultValue: clampPreviewText(raw.defaultValue, PREVIEW_MAX_DIALOG_TEXT_CHARS)
  };
  if (authChallengeId !== undefined) dialog.authChallengeId = authChallengeId;
  return dialog;
}
export function previewControl(value: Record<string, Object>): PreviewControl {
  if (typeof value.canOperate !== 'boolean' || typeof value.controller !== 'string' ||
    !['you', 'agent', 'another-viewer', 'unclaimed'].includes(value.controller) ||
    typeof value.generation !== 'number' || !Number.isSafeInteger(value.generation) || value.generation < 0) {
    throw new Error('预览控制状态无效');
  }
  return {
    canOperate: value.canOperate,
    controller: value.controller,
    generation: value.generation,
    dialog: previewDialog(value.dialog)
  };
}
export function previewDialogChanged(
  previous: PreviewDialog | null | undefined,
  next: PreviewDialog | null | undefined
): boolean {
  if (!previous && !next) return false;
  if (!previous || !next) return true;
  return previous.type !== next.type ||
    previous.authChallengeId !== next.authChallengeId ||
    previous.message !== next.message ||
    previous.defaultValue !== next.defaultValue;
}
export function previewDialogDraftReset(
  previous: PreviewDialog | null | undefined,
  next: PreviewDialog | null | undefined,
  draft: PreviewDialogDraft
): PreviewDialogDraft {
  if (!next) {
    return { promptText: '', username: '', password: '' };
  }
  if (previewDialogChanged(previous, next)) {
    return {
      promptText: next.type === 'prompt' ? next.defaultValue : '',
      username: next.type === 'auth' ? next.defaultValue : '',
      password: ''
    };
  }
  return {
    promptText: next.type === 'prompt' ? draft.promptText : '',
    username: next.type === 'auth' ? draft.username : '',
    password: next.type === 'auth' ? draft.password : ''
  };
}
export function previewDialogResponse(
  dialog: PreviewDialog,
  accept: boolean,
  draft?: PreviewDialogReplyDraft
): Record<string, Object> {
  if (!dialog || !PREVIEW_DIALOG_TYPES.includes(dialog.type)) {
    throw new Error('预览对话框状态无效');
  }
  const accepted = accept === true;
  if (dialog.type === 'auth') {
    if (!isValidPreviewTokenId(dialog.authChallengeId)) {
      throw new Error('登录对话框标识无效');
    }
    const payload: Record<string, Object> = {};
    payload['type'] = 'dialog';
    payload['accept'] = accepted;
    payload['authChallengeId'] = dialog.authChallengeId as string;
    if (accepted) {
      const username = draft && typeof draft.username === 'string' ? draft.username : '';
      const password = draft && typeof draft.password === 'string' ? draft.password : '';
      if (username.length > PREVIEW_MAX_DIALOG_TEXT_CHARS || password.length > PREVIEW_MAX_DIALOG_TEXT_CHARS) {
        throw new Error('登录凭据超过长度上限');
      }
      payload['username'] = username;
      payload['password'] = password;
    }
    return payload;
  }
  if (dialog.type === 'prompt') {
    const payload: Record<string, Object> = {};
    payload['type'] = 'dialog';
    payload['accept'] = accepted;
    if (accepted) {
      const promptText = draft && typeof draft.promptText === 'string' ? draft.promptText : '';
      if (promptText.length > PREVIEW_MAX_DIALOG_TEXT_CHARS) {
        throw new Error('输入内容超过长度上限');
      }
      payload['promptText'] = promptText;
    }
    return payload;
  }
  const payload: Record<string, Object> = {};
  payload['type'] = 'dialog';
  payload['accept'] = accepted;
  return payload;
}
export function previewSelectMenu(value: Record<string, Object>): PreviewSelectMenu {
  if (!isValidPreviewTokenId(value.id) || !Array.isArray(value.options) ||
    value.options.length > PREVIEW_MAX_SELECT_OPTIONS ||
    typeof value.selectedIndex !== 'number' || !Number.isSafeInteger(value.selectedIndex) ||
    typeof value.x !== 'number' || !Number.isFinite(value.x) ||
    typeof value.y !== 'number' || !Number.isFinite(value.y) ||
    typeof value.width !== 'number' || !Number.isFinite(value.width) || value.width < 0 ||
    typeof value.height !== 'number' || !Number.isFinite(value.height) || value.height < 0) {
    throw new Error('预览下拉菜单数据无效');
  }
  const options: PreviewSelectOption[] = [];
  for (const item of value.options as Object[]) {
    if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('预览下拉菜单数据无效');
    }
    const row = item as Record<string, Object>;
    if (typeof row.label !== 'string' || typeof row.disabled !== 'boolean') {
      throw new Error('预览下拉菜单数据无效');
    }
    options.push({
      label: clampPreviewText(row.label, PREVIEW_MAX_SELECT_LABEL_CHARS),
      disabled: row.disabled
    });
  }
  const selectedIndex = value.selectedIndex as number;
  if (selectedIndex < -1 || selectedIndex >= options.length) {
    throw new Error('预览下拉菜单数据无效');
  }
  return {
    id: value.id as string,
    options,
    selectedIndex,
    x: value.x as number,
    y: value.y as number,
    width: value.width as number,
    height: value.height as number
  };
}
export function parsePreviewSelectMenuSafe(raw: Object, rawChars?: number): PreviewSelectMenuParseResult {
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, oversized: false, reason: '预览下拉菜单数据无效' };
  }
  if (rawChars !== undefined && Number.isFinite(rawChars) && rawChars > PREVIEW_MAX_SELECT_MESSAGE_CHARS) {
    return { ok: false, oversized: true, reason: PREVIEW_SELECT_MENU_OVERSIZED_NOTICE };
  }
  const value = raw as Record<string, Object>;
  if (!isValidPreviewTokenId(value.id) || !Array.isArray(value.options) ||
    typeof value.selectedIndex !== 'number' || !Number.isSafeInteger(value.selectedIndex) ||
    typeof value.x !== 'number' || !Number.isFinite(value.x) ||
    typeof value.y !== 'number' || !Number.isFinite(value.y) ||
    typeof value.width !== 'number' || !Number.isFinite(value.width) || value.width < 0 ||
    typeof value.height !== 'number' || !Number.isFinite(value.height) || value.height < 0) {
    return { ok: false, oversized: false, reason: '预览下拉菜单数据无效' };
  }
  const selectedIndex = value.selectedIndex as number;
  if (selectedIndex < -1 || selectedIndex >= value.options.length) {
    return { ok: false, oversized: false, reason: '预览下拉菜单数据无效' };
  }
  if (value.options.length > PREVIEW_MAX_SELECT_OPTIONS) {
    return { ok: false, oversized: true, reason: PREVIEW_SELECT_MENU_OVERSIZED_NOTICE };
  }
  try {
    return { ok: true, menu: previewSelectMenu(value), oversized: false, reason: '' };
  } catch (reason) {
    return { ok: false, oversized: false, reason: (reason as Error).message || '预览下拉菜单数据无效' };
  }
}
function skipPreviewJsonWhitespace(data: string, start: number): number {
  let index = start;
  while (index < data.length) {
    const ch = data.charCodeAt(index);
    if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13) break;
    index += 1;
  }
  return index;
}
function readPreviewJsonString(data: string, start: number): PreviewJsonStringToken | undefined {
  if (start >= data.length || data.charCodeAt(start) !== 34) return undefined;
  let index = start + 1;
  let hasEscape = false;
  while (index < data.length) {
    const ch = data.charCodeAt(index);
    if (ch === 92) {
      hasEscape = true;
      index += 2;
      continue;
    }
    if (ch === 34) {
      if (!hasEscape) return { value: data.slice(start + 1, index), next: index + 1 };
      try {
        const parsed = JSON.parse(data.slice(start, index + 1)) as Object;
        return typeof parsed === 'string' ? { value: parsed, next: index + 1 } : undefined;
      } catch (_) {
        return undefined;
      }
    }
    if (ch < 32) return undefined;
    index += 1;
  }
  return undefined;
}
function skipPreviewJsonValue(data: string, start: number): number {
  const index = skipPreviewJsonWhitespace(data, start);
  if (index >= data.length) return -1;
  const ch = data.charCodeAt(index);
  if (ch === 34) {
    let pos = index + 1;
    while (pos < data.length) {
      const code = data.charCodeAt(pos);
      if (code === 92) { pos += 2; continue; }
      if (code === 34) return pos + 1;
      pos += 1;
    }
    return -1;
  }
  if (ch === 123 || ch === 91) {
    let depth = 1;
    let pos = index + 1;
    while (pos < data.length && depth > 0) {
      const code = data.charCodeAt(pos);
      if (code === 34) {
        pos += 1;
        while (pos < data.length) {
          const sc = data.charCodeAt(pos);
          if (sc === 92) { pos += 2; continue; }
          if (sc === 34) { pos += 1; break; }
          pos += 1;
        }
        continue;
      }
      if (code === 123 || code === 91) depth += 1;
      else if (code === 125 || code === 93) depth -= 1;
      pos += 1;
    }
    return depth === 0 ? pos : -1;
  }
  let pos = index;
  while (pos < data.length) {
    const code = data.charCodeAt(pos);
    if (code === 44 || code === 125 || code === 93 || code === 32 || code === 9 || code === 10 || code === 13) break;
    pos += 1;
  }
  return pos > index ? pos : -1;
}
export function previewJsonMessageType(data: string): string {
  let index = skipPreviewJsonWhitespace(data, 0);
  if (index >= data.length || data.charCodeAt(index) !== 123) return '';
  let end = data.length - 1;
  while (end >= index) {
    const ch = data.charCodeAt(end);
    if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13) break;
    end -= 1;
  }
  if (end <= index || data.charCodeAt(end) !== 125) return '';
  index += 1;
  while (index < end) {
    index = skipPreviewJsonWhitespace(data, index);
    if (index >= end || data.charCodeAt(index) === 125) break;
    const key = readPreviewJsonString(data, index);
    if (!key) return '';
    index = skipPreviewJsonWhitespace(data, key.next);
    if (index >= end || data.charCodeAt(index) !== 58) return '';
    index = skipPreviewJsonWhitespace(data, index + 1);
    if (key.value === 'type') {
      const val = readPreviewJsonString(data, index);
      return val ? val.value : '';
    }
    const next = skipPreviewJsonValue(data, index);
    if (next < 0) return '';
    index = skipPreviewJsonWhitespace(data, next);
    if (index < end && data.charCodeAt(index) === 44) index += 1;
    else if (index < end && data.charCodeAt(index) === 125) break;
    else return '';
  }
  return '';
}
export function previewSelectMenuClosedId(value: Record<string, Object>): string {
  return isValidPreviewTokenId(value.id) ? (value.id as string) : '';
}
export function previewSelectMenuResponse(menu: PreviewSelectMenu, index: number): Record<string, Object> {
  if (!menu || !isValidPreviewTokenId(menu.id) || !Array.isArray(menu.options) ||
    typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= menu.options.length) {
    throw new Error('预览下拉选项索引无效');
  }
  if (menu.options[index].disabled) {
    throw new Error('该下拉选项不可选择');
  }
  const payload: Record<string, Object> = {};
  payload['type'] = 'selectMenu';
  payload['id'] = menu.id;
  payload['index'] = index;
  return payload;
}
export function previewCanSend(control: PreviewControl | undefined, type: string): boolean {
  return !!control && control.canOperate && (control.controller === 'you' || (type === 'takeControl' && control.controller !== 'another-viewer'));
}
export function isPreviewLatencyProbe(data: ArrayBuffer | undefined | null): boolean {
  // Upstream #47794 sends 0-byte binary latency probes; HarmonyOS NetworkKit NAPI may deliver them as undefined.
  return data === undefined || data === null || (data instanceof ArrayBuffer && data.byteLength === 0);
}
export function previewJpeg(data: ArrayBuffer): void {
  if (!(data instanceof ArrayBuffer)) throw new Error('预览 JPEG 帧无效或超过 2 MiB');
  const bytes = new Uint8Array(data);
  if (bytes.length < 4 || bytes.length > PREVIEW_MAX_FRAME_BYTES || bytes[0] !== 255 || bytes[1] !== 216 ||
    bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) throw new Error('预览 JPEG 帧无效或超过 2 MiB');
}
export function previewMouse(point: PreviewPoint, down: boolean): Object {
  return { type: 'mouse', action: down ? 'down' : 'up', x: point.x, y: point.y,
    button: 'left', buttons: down ? 1 : 0, clickCount: 1, modifiers: 0 };
}
export function previewKey(key: string, down: boolean): Object {
  const code = key === 'Enter' ? 13 : key === 'Backspace' ? 8 : key === 'Tab' ? 9 : key === 'Escape' ? 27 : 0;
  if (!code) throw new Error('不支持的预览按键');
  const input: Record<string, Object> = { type: 'key', action: down ? 'down' : 'up', key, code: key, keyCode: code, modifiers: 0 };
  if (key === 'Enter' && down) input.text = '\r';
  return input;
}
export function previewNavigation(url: string): Object {
  const target = url.trim();
  if (target.length > 2048 || !/^https?:\/\/[^\s]+$/i.test(target) || /[\u0000-\u001f\u007f]/.test(target)) {
    throw new Error('请输入完整的 http(s) 网页地址');
  }
  return { type: 'navigate', url: target };
}

export const PREVIEW_ZOOM_LEVELS: number[] = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
export const DEFAULT_PREVIEW_ZOOM_FACTOR = 1;

export interface PreviewSnapshotViewport {
  _tag: string;
  width?: number;
  height?: number;
  presetId?: string;
}
export interface PreviewTab {
  tabId: string;
  url: string;
  title: string;
  zoomFactor?: number;
  viewport?: PreviewSnapshotViewport;
  updatedAt?: string;
}
export interface PreviewZoomResult {
  zoomFactor: number;
  viewport?: PreviewViewport;
  viewportTolerance?: number;
}

function previewSnapshotViewport(value: Object | undefined): PreviewSnapshotViewport | undefined {
  if (value === undefined) return { _tag: 'fill' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, Object>;
  if (raw._tag === 'fill') return { _tag: 'fill' };
  if (raw._tag !== 'freeform' && raw._tag !== 'preset') return undefined;
  if (raw._tag === 'preset' && (typeof raw.presetId !== 'string' || !raw.presetId)) return undefined;
  try {
    const size = previewViewport(raw.width, raw.height);
    if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width < 240 || size.height < 240) return undefined;
    return { _tag: raw._tag as string, width: size.width, height: size.height,
      presetId: raw._tag === 'preset' ? raw.presetId as string : undefined };
  } catch (_) { return undefined; }
}

function snapshotZoom(value: Object | undefined): number | undefined {
  if (value === undefined) return DEFAULT_PREVIEW_ZOOM_FACTOR;
  return typeof value === 'number' && PREVIEW_ZOOM_LEVELS.includes(value) ? value : undefined;
}
function cssViewport(width: number, height: number, zoom: number): PreviewViewport {
  return previewStreamViewport(Math.max(1, Math.round(width / zoom)), Math.max(1, Math.round(height / zoom)));
}
function previewTabIdentity(threadId: string, tabId: string): boolean {
  return !!threadId.trim() && !!tabId.trim() && tabId.length <= 128 && !/[\u0000-\u001f\u007f]/.test(threadId + tabId);
}
export function previewZoomInput(threadId: string, tabId: string, zoomFactor: number): Object {
  if (!previewTabIdentity(threadId, tabId) || !PREVIEW_ZOOM_LEVELS.includes(zoomFactor)) throw new Error('预览缩放或页面标识无效');
  return { threadId, tabId, zoomFactor };
}
export function previewZoomTarget(tab: PreviewTab, zoomFactor: number, measured?: PreviewViewport): PreviewZoomResult {
  const viewport = tab.viewport;
  if (!viewport || tab.zoomFactor === undefined || !PREVIEW_ZOOM_LEVELS.includes(zoomFactor)) throw new Error('当前预览尺寸或缩放比例不可用');
  if (viewport.width !== undefined && viewport.height !== undefined) {
    return { zoomFactor, viewport: cssViewport(viewport.width, viewport.height, zoomFactor) };
  }
  if (!measured) throw new Error('请等待当前预览画面后再缩放');
  const zoomRatio = tab.zoomFactor / zoomFactor;
  return { zoomFactor, viewport: cssViewport(measured.width, measured.height, 1 / zoomRatio),
    viewportTolerance: Math.ceil(zoomRatio / 2 + 0.5) };
}
export function verifyPreviewZoom(value: Object, threadId: string, tab: PreviewTab, expected: PreviewZoomResult): PreviewZoomResult {
  const result = value as Record<string, Object>;
  if (!result || result.threadId !== threadId || result.tabId !== tab.tabId ||
    (result.runtime !== undefined && result.runtime !== 'server')) throw new Error('预览缩放回读环境已变化');
  const viewport = previewSnapshotViewport(result.viewport);
  const before = tab.viewport;
  if (!before || !viewport || viewport._tag !== before._tag || viewport.width !== before.width ||
    viewport.height !== before.height || viewport.presetId !== before.presetId) throw new Error('远端预览尺寸已变化');
  if (result.zoomFactor !== expected.zoomFactor) throw new Error('远端预览缩放尚未确认');
  return expected;
}

export function previewTabs(value: Object, threadId: string): PreviewTab[] {
  const result = value as Record<string, Object>;
  if (!result || !Array.isArray(result.sessions)) throw new Error('预览标签列表无效');
  const tabs: PreviewTab[] = [];
  for (const item of result.sessions as Object[]) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('预览标签记录无效');
    const row = item as Record<string, Object>;
    if (row.threadId !== threadId || row.runtime !== 'server') continue;
    if (typeof row.tabId !== 'string' || !row.tabId.trim() || row.tabId.length > 128 ||
      /[\u0000-\u001f\u007f]/.test(row.tabId) || tabs.some((tab: PreviewTab): boolean => tab.tabId === row.tabId)) {
      throw new Error('预览标签标识无效或重复');
    }
    const nav = (row.navStatus || {}) as Record<string, Object>;
    const url = typeof nav.url === 'string' ? nav.url : '';
    const title = typeof nav.title === 'string' ? nav.title : '';
    tabs.push({ tabId: row.tabId, url, title: title || url || '未命名页面',
      zoomFactor: snapshotZoom(row.zoomFactor), viewport: previewSnapshotViewport(row.viewport),
      ...(typeof row.updatedAt === 'string' ? { updatedAt: row.updatedAt } : {}) });
  }
  return tabs;
}
export function previewNeedsZoomRepair(serverVersion: Object | undefined): boolean {
  return serverVersion === '0.1.10' || serverVersion === 'v0.1.10';
}

const REPAIR_PRESET_IDS: string[] = [
  'iphone-se', 'iphone-xr', 'iphone-12-pro', 'iphone-14-pro-max', 'pixel-7', 'samsung-galaxy-s8-plus',
  'samsung-galaxy-s20-ultra', 'ipad-mini', 'ipad-air', 'ipad-pro', 'surface-pro-7', 'surface-duo',
  'galaxy-z-fold-5', 'asus-zenbook-fold', 'samsung-galaxy-a51-71', 'nest-hub', 'nest-hub-max',
  'desktop-1920x1080', 'desktop-1440x900', 'laptop-1366x768', 'laptop-1280x800', 'ipad-pro-11',
  'iphone-15-pro', 'pixel-8', 'galaxy-s24'
];

function samePreviewViewport(left: PreviewSnapshotViewport | undefined, right: PreviewSnapshotViewport): boolean {
  return !!left && left._tag === right._tag && left.width === right.width && left.height === right.height && left.presetId === right.presetId;
}
function checkRepairState(tab: PreviewTab | undefined, previous: PreviewTab, viewport: PreviewSnapshotViewport): PreviewTab {
  if (!tab || tab.tabId !== previous.tabId || tab.url !== previous.url || tab.title !== previous.title || tab.zoomFactor !== 1 ||
    !samePreviewViewport(tab.viewport, viewport) || !tab.updatedAt || !previous.updatedAt ||
    !Number.isFinite(Date.parse(tab.updatedAt)) || Date.parse(tab.updatedAt) < Date.parse(previous.updatedAt)) {
    throw new Error('预览状态已变化，请选择固定尺寸并应用后核对');
  }
  return tab;
}

export async function repairPreviewZoom100(threadId: string, before: PreviewTab,
  rpc: (method: string, payload: Object) => Promise<Object>, stillControlled: () => boolean): Promise<PreviewZoomResult> {
  const original = before.viewport;
  if (!stillControlled()) throw new Error('请保持当前页面的控制权');
  if (!original || original.width === undefined || original.height === undefined ||
    (original._tag !== 'freeform' && (original._tag !== 'preset' || !original.presetId || !REPAIR_PRESET_IDS.includes(original.presetId)))) {
    throw new Error('请先选择固定尺寸并应用，再恢复 100%');
  }
  if (before.zoomFactor === undefined || !before.updatedAt || !Number.isFinite(Date.parse(before.updatedAt))) {
    throw new Error('无法核对预览版本，请重新连接');
  }
  const width = original.width;
  const height = original.height;
  const temporary: PreviewResizeViewport = { _tag: 'freeform',
    width: width < 3840 && (width + 1) * height <= 3840 * 2160 ? width + 1 : width - 1, height };
  const restore: PreviewResizeViewport = original._tag === 'preset'
    ? { _tag: 'preset', width, height, presetId: original.presetId }
    : { _tag: 'freeform', width, height };
  const apply = async (method: string, payload: Object, previous: PreviewTab, viewport: PreviewSnapshotViewport): Promise<PreviewTab> => {
    if (!stillControlled()) throw new Error('预览环境、页面或控制权已变化');
    const replied = await rpc(method, payload);
    if (!stillControlled()) throw new Error('预览环境、页面或控制权已变化');
    const ack = checkRepairState(previewTabs({ sessions: [replied] }, threadId)[0], previous, viewport);
    const listed = await rpc('preview.list', { threadId });
    if (!stillControlled()) throw new Error('预览环境、页面或控制权已变化');
    const observed = checkRepairState(previewTabs(listed, threadId).find(item => item.tabId === before.tabId), ack, viewport);
    if (observed.updatedAt !== ack.updatedAt) throw new Error('预览状态已变化，请选择固定尺寸并应用后核对');
    return observed;
  };
  const at100 = await apply('preview.adjust', previewZoomInput(threadId, before.tabId, 1), before, original);
  const small = await apply('preview.resize', previewResizeInput(threadId, before.tabId, temporary), at100, temporary);
  await apply('preview.resize', { threadId, tabId: before.tabId, viewport: restore }, small, restore);
  return { zoomFactor: 1, viewport: cssViewport(width, height, 1) };
}

export function previewHistory(delta: number): Object {
  if (delta !== -1 && delta !== 1) throw new Error('预览历史方向无效');
  return { type: 'history', delta };
}

export interface PreviewResizeViewport extends PreviewViewport {
  _tag: string;
  presetId?: string;
}
export interface PreviewResizeChoice {
  label: string;
  viewport: PreviewResizeViewport;
}
export const PREVIEW_RESIZE_CHOICES: PreviewResizeChoice[] = [
  { label: '手机 · 390 × 844', viewport: { _tag: 'preset', presetId: 'iphone-12-pro', width: 390, height: 844 } },
  { label: '平板 · 768 × 1024', viewport: { _tag: 'preset', presetId: 'ipad-mini', width: 768, height: 1024 } },
  { label: '桌面 · 1280 × 800', viewport: { _tag: 'freeform', width: 1280, height: 800 } }
];
export function previewResizeInput(threadId: string, tabId: string, viewport: PreviewResizeViewport): Object {
  const size = previewViewport(viewport.width, viewport.height);
  if (!previewTabIdentity(threadId, tabId) ||
    !Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width < 240 || size.height < 240 ||
    (viewport._tag === 'preset' ? !PREVIEW_RESIZE_CHOICES.some(item =>
      item.viewport.presetId === viewport.presetId && item.viewport._tag === 'preset' &&
      item.viewport.width === size.width && item.viewport.height === size.height)
      : viewport._tag !== 'freeform' || viewport.presetId !== undefined)) {
    throw new Error('预览尺寸或页面标识无效');
  }
  return { threadId, tabId, viewport };
}
export function verifyPreviewResize(value: Object, threadId: string, tabId: string,
  expected: PreviewResizeViewport): PreviewViewport {
  const result = value as Record<string, Object>;
  if (!result || result.threadId !== threadId || result.tabId !== tabId ||
    (result.runtime !== undefined && result.runtime !== 'server')) throw new Error('预览尺寸回读环境已变化');
  const viewport = result.viewport as Record<string, Object>;
  if (!viewport || viewport._tag !== expected._tag || viewport.width !== expected.width ||
    viewport.height !== expected.height || viewport.presetId !== expected.presetId) {
    throw new Error('远端预览尺寸尚未确认');
  }
  const zoom = snapshotZoom(result.zoomFactor);
  if (zoom === undefined) throw new Error('远端预览缩放比例无效');
  return cssViewport(expected.width, expected.height, zoom);
}
export function previewFrameMatchesViewport(frame: PreviewViewport, viewport: PreviewViewport): boolean {
  return Math.abs(frame.width * viewport.height - frame.height * viewport.width) <=
    Math.max(viewport.width, viewport.height) * 2;
}

const PREVIEW_MAX_REPLAY_EVENTS = 200;

export interface ThreadPreviewTabsState {
  serverEpoch: string;
  revision: number;
  listServerEpoch: string;
  listRevision: number;
  tabs: PreviewTab[];
  listed: boolean;
  pendingEvents: Record<string, Object>[];
}

export interface ThreadPreviewEventResult {
  state: ThreadPreviewTabsState;
  needsListRefresh: boolean;
}

export function emptyThreadPreviewTabsState(): ThreadPreviewTabsState {
  return {
    serverEpoch: '',
    revision: 0,
    listServerEpoch: '',
    listRevision: -1,
    tabs: [],
    listed: false,
    pendingEvents: []
  };
}

export function latestPreviewTab(tabs: PreviewTab[]): PreviewTab | undefined {
  let latest: PreviewTab | undefined = undefined;
  for (const tab of tabs) {
    if (!latest || (tab.updatedAt || '') > (latest.updatedAt || '')) latest = tab;
  }
  return latest;
}

function applySinglePreviewEvent(current: ThreadPreviewTabsState, row: Record<string, Object>, threadId: string): ThreadPreviewEventResult {
  const serverEpoch = typeof row.serverEpoch === 'string' ? row.serverEpoch : '';
  const revision = typeof row.revision === 'number' && Number.isSafeInteger(row.revision) ? row.revision : -1;
  if (!serverEpoch || revision <= 0) {
    return { state: current, needsListRefresh: true };
  }
  if (current.serverEpoch === serverEpoch && revision <= current.revision) {
    return { state: current, needsListRefresh: false };
  }
  const tabId = typeof row.tabId === 'string' ? row.tabId : '';
  const eventType = typeof row.type === 'string' ? row.type : '';
  const nextTabs = current.tabs.slice();
  const index = nextTabs.findIndex((tab: PreviewTab): boolean => tab.tabId === tabId);
  if (eventType === 'closed') {
    if (index >= 0) nextTabs.splice(index, 1);
  } else if (eventType === 'failed') {
    if (index >= 0) {
      const existing = nextTabs[index];
      const url = typeof row.url === 'string' ? row.url : existing.url;
      const title = typeof row.title === 'string' && row.title ? row.title : (url || existing.title);
      const updatedAt = typeof row.createdAt === 'string' ? row.createdAt : existing.updatedAt;
      nextTabs[index] = {
        tabId: existing.tabId,
        url,
        title,
        zoomFactor: existing.zoomFactor,
        viewport: existing.viewport,
        updatedAt
      };
    }
  } else if (eventType === 'opened' || eventType === 'navigated' || eventType === 'resized') {
    if (!row.snapshot || typeof row.snapshot !== 'object' || Array.isArray(row.snapshot)) {
      return { state: current, needsListRefresh: true };
    }
    let parsed: PreviewTab[];
    try {
      parsed = previewTabs({ sessions: [row.snapshot as Object] }, threadId);
    } catch (_) {
      return { state: current, needsListRefresh: true };
    }
    if (parsed.length === 1) {
      if (index >= 0) nextTabs[index] = parsed[0];
      else nextTabs.push(parsed[0]);
    } else if (index >= 0) {
      nextTabs.splice(index, 1);
    }
  } else {
    return { state: current, needsListRefresh: true };
  }
  return {
    state: {
      serverEpoch,
      revision,
      listServerEpoch: current.listServerEpoch,
      listRevision: current.listRevision,
      tabs: nextTabs,
      listed: current.listed,
      pendingEvents: current.pendingEvents
    },
    needsListRefresh: false
  };
}

export function applyPreviewListResult(current: ThreadPreviewTabsState, value: Object, threadId: string): ThreadPreviewTabsState {
  const result = value as Record<string, Object>;
  const tabs = previewTabs(value, threadId);
  const serverEpoch = typeof result.serverEpoch === 'string' ? result.serverEpoch : '';
  const revision = typeof result.revision === 'number' && Number.isSafeInteger(result.revision) && result.revision >= 0
    ? result.revision : 0;
  if (current.listed && serverEpoch && current.listServerEpoch === serverEpoch && revision < current.listRevision) {
    return current;
  }
  const replay = serverEpoch
    ? current.pendingEvents.filter((event: Record<string, Object>): boolean =>
        event.serverEpoch === serverEpoch && typeof event.revision === 'number' && event.revision > revision)
    : [];
  let next: ThreadPreviewTabsState = {
    serverEpoch,
    revision,
    listServerEpoch: serverEpoch,
    listRevision: serverEpoch ? revision : -1,
    tabs,
    listed: true,
    pendingEvents: replay
  };
  for (const event of replay) {
    next = applySinglePreviewEvent(next, event, threadId).state;
  }
  return next;
}

export function applyPreviewEvent(current: ThreadPreviewTabsState, value: Object, threadId: string): ThreadPreviewEventResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { state: current, needsListRefresh: false };
  }
  const row = value as Record<string, Object>;
  if (row.threadId !== threadId) {
    return { state: current, needsListRefresh: false };
  }
  const serverEpoch = typeof row.serverEpoch === 'string' ? row.serverEpoch : '';
  const revision = typeof row.revision === 'number' && Number.isSafeInteger(row.revision) ? row.revision : -1;
  if (!serverEpoch || revision <= 0) {
    return { state: current, needsListRefresh: true };
  }
  if (current.listServerEpoch && current.listServerEpoch === serverEpoch && revision <= current.listRevision) {
    return { state: current, needsListRefresh: false };
  }
  const buffered = current.pendingEvents.slice(Math.max(0, current.pendingEvents.length - (PREVIEW_MAX_REPLAY_EVENTS - 1)));
  buffered.push(row);
  if (current.serverEpoch && serverEpoch !== current.serverEpoch) {
    return {
      state: {
        serverEpoch: current.serverEpoch,
        revision: current.revision,
        listServerEpoch: current.listServerEpoch,
        listRevision: current.listRevision,
        tabs: current.tabs,
        listed: current.listed,
        pendingEvents: buffered
      },
      needsListRefresh: true
    };
  }
  const withBuffer: ThreadPreviewTabsState = {
    serverEpoch: current.serverEpoch,
    revision: current.revision,
    listServerEpoch: current.listServerEpoch,
    listRevision: current.listRevision,
    tabs: current.tabs,
    listed: current.listed,
    pendingEvents: buffered
  };
  return applySinglePreviewEvent(withBuffer, row, threadId);
}

export const PREVIEW_STREAM_UNAVAILABLE_CLOSE_CODE = 4500;
export const PREVIEW_STREAM_HOST_SETUP_CLOSE_CODE = 4503;
const PREVIEW_MAX_HOST_SETUP_COMMAND_CHARS = 1024;

export interface PreviewHostSetupInfo {
  need: string;
  command: string;
  message: string;
}

export function previewHostSetupMessage(need: string, command: string): string {
  const suffix = command.length > 0 ? '：' + command : '';
  if (need === 'sandbox') {
    return command.length > 0
      ? '服务器浏览器沙箱尚未配置，请在宿主机终端手动运行以下命令后重试' + suffix
      : '服务器浏览器沙箱尚未配置，请在宿主机完成 Chromium 沙箱配置后重试';
  }
  if (need === 'libraries') {
    return command.length > 0
      ? '服务器缺少 Chromium 运行所需的系统依赖库，请在宿主机终端手动运行以下命令后重试' + suffix
      : '服务器缺少 Chromium 运行所需的系统依赖库，请在宿主机安装依赖后重试';
  }
  return '服务器浏览器尚未就绪，请安装或配置 Chromium' + suffix;
}

export function parsePreviewHostSetup(
  value: Object | string | undefined | null
): PreviewHostSetupInfo | undefined {
  if (value === undefined || value === null) return undefined;
  let obj: Record<string, Object> | undefined = undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed.charCodeAt(0) !== 123) return undefined;
    try {
      const parsed = JSON.parse(trimmed) as Object;
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, Object>;
      }
    } catch (_) {
      return undefined;
    }
  } else if (typeof value === 'object' && !Array.isArray(value)) {
    obj = value as Record<string, Object>;
  }
  if (obj === undefined) return undefined;
  const rawNeed = typeof obj.need === 'string' ? obj.need.trim() : '';
  const rawCommand = typeof obj.command === 'string' ? obj.command.trim() : '';
  const rawMessage = typeof obj.message === 'string' ? obj.message.trim() : '';
  if (rawNeed.length > 64 || /[\u0000-\u001f\u007f]/.test(rawNeed)) return undefined;
  if (/[\u0000-\u001f\u007f]/.test(rawCommand)) return undefined;
  if (!rawNeed && !rawCommand && !rawMessage) return undefined;
  const need = rawNeed || 'sandbox';
  const command = clampPreviewText(rawCommand, PREVIEW_MAX_HOST_SETUP_COMMAND_CHARS);
  const message = rawMessage.length > 0
    ? clampPreviewText(rawMessage, PREVIEW_MAX_DIALOG_TEXT_CHARS)
    : previewHostSetupMessage(need, command);
  return { need, command, message };
}

export function parsePreviewUnavailable(value: Object | string | undefined | null): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (trimmed.charCodeAt(0) === 123) {
      try {
        const parsed = JSON.parse(trimmed) as Object;
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsePreviewUnavailable(parsed);
        }
      } catch (_) {}
    }
    return clampPreviewText(trimmed, PREVIEW_MAX_DIALOG_TEXT_CHARS);
  }
  if (typeof value !== 'object' || Array.isArray(value)) return '';
  const row = value as Record<string, Object>;
  const raw = typeof row.message === 'string'
    ? row.message.trim()
    : (typeof row.reason === 'string' ? row.reason.trim() : '');
  return raw.length > 0 ? clampPreviewText(raw, PREVIEW_MAX_DIALOG_TEXT_CHARS) : '';
}

export function formatPreviewCloseError(
  code: number,
  reason: string,
  preCloseNotice?: string | PreviewHostSetupInfo | null
): string {
  if (preCloseNotice !== undefined && preCloseNotice !== null) {
    if (typeof preCloseNotice === 'string') {
      const trimmedNotice = preCloseNotice.trim();
      if (trimmedNotice.length > 0) {
        return clampPreviewText(trimmedNotice, PREVIEW_MAX_DIALOG_TEXT_CHARS);
      }
    } else if (typeof preCloseNotice === 'object') {
      const msg = typeof preCloseNotice.message === 'string' ? preCloseNotice.message.trim() : '';
      if (msg.length > 0) {
        return clampPreviewText(msg, PREVIEW_MAX_DIALOG_TEXT_CHARS);
      }
      const fallback = previewHostSetupMessage(preCloseNotice.need || '', preCloseNotice.command || '');
      if (fallback.length > 0) return fallback;
    }
  }
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (code === PREVIEW_STREAM_HOST_SETUP_CLOSE_CODE) {
    const parsedSetup = parsePreviewHostSetup(cleanReason);
    if (parsedSetup !== undefined) {
      return parsedSetup.message;
    }
    return '服务器浏览器尚未就绪，请安装或配置 Chromium';
  }
  if (code === PREVIEW_STREAM_UNAVAILABLE_CLOSE_CODE) {
    const parsedUnavailable = parsePreviewUnavailable(cleanReason);
    if (parsedUnavailable.length > 0) {
      return parsedUnavailable;
    }
    return '服务器浏览器当前不可用，请检查服务端浏览器安装状态';
  }
  if (code === 4404) return '远端预览页已关闭';
  if (code === 4401 || code === 1008) return '预览访问已失效，请重新连接';
  return '预览已断开；操作结果请重连后核对';
}

// --- Preview Capture Failure & Screenshot Attachment ---

export type PreviewCaptureFailureReason =
  | 'renderer-unavailable'
  | 'capture-unavailable'
  | 'capture-timeout'
  | 'recording-conflict'
  | 'capture-failed';

export type PreviewCaptureStage = 'screenshot' | 'capture-page' | 'recording-start';

export interface PreviewCaptureFailureInfo {
  reason: PreviewCaptureFailureReason;
  stage: PreviewCaptureStage;
  message: string;
}

export interface PreviewCaptureAttachment {
  name: string;
  mimeType: string;
  dataUri: string;
  width: number;
  height: number;
  pageUrl: string;
  capturedAt: number;
}

const PREVIEW_CAPTURE_FAILURE_REASONS: string[] = [
  'renderer-unavailable',
  'capture-unavailable',
  'capture-timeout',
  'recording-conflict',
  'capture-failed'
];

const PREVIEW_CAPTURE_STAGES: string[] = [
  'screenshot',
  'capture-page',
  'recording-start'
];

function previewCaptureStageLabel(stage: PreviewCaptureStage): string {
  if (stage === 'screenshot') return '截图';
  if (stage === 'capture-page') return '页面捕获';
  return '开始录屏';
}

export function formatPreviewCaptureFailure(
  reason: PreviewCaptureFailureReason,
  stage: PreviewCaptureStage
): string {
  const stageLabel = previewCaptureStageLabel(stage);
  if (reason === 'renderer-unavailable') {
    return '预览渲染器不可用，请重新打开预览标签页后重试';
  }
  if (reason === 'capture-unavailable') {
    return '预览捕获画面不可用，请先切回目标标签页，并确认宿主机已解锁、屏幕常亮且窗口未最小化后重试';
  }
  if (reason === 'capture-timeout') {
    return '预览在' + stageLabel + '阶段超时，请检查宿主机锁屏、屏幕及窗口状态后重试';
  }
  if (reason === 'recording-conflict') {
    return '当前已有录屏正在启动、停止或进行中，请等待其完成或停止后再重试';
  }
  return '预览在' + stageLabel + '阶段失败，请检查宿主机与目标标签页后重试';
}

function parsePreviewCaptureFailureInner(
  error: Object | string | undefined | null,
  depth: number
): PreviewCaptureFailureInfo | undefined {
  if (error === undefined || error === null || depth > 2) return undefined;
  let obj: Record<string, Object> | undefined = undefined;
  if (typeof error === 'string') {
    const trimmed = error.trim();
    if (!trimmed || trimmed.charCodeAt(0) !== 123) return undefined;
    try {
      const parsed = JSON.parse(trimmed) as Object;
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, Object>;
      }
    } catch (_) {
      return undefined;
    }
  } else if (typeof error === 'object' && !Array.isArray(error)) {
    obj = error as Record<string, Object>;
  }
  if (obj === undefined) return undefined;

  if (obj._tag !== undefined && obj._tag !== 'PreviewCaptureFailure') {
    if (obj.error !== undefined && obj.error !== null && typeof obj.error === 'object') {
      return parsePreviewCaptureFailureInner(obj.error, depth + 1);
    }
    return undefined;
  }

  const rawReason = obj.reason;
  const rawStage = obj.stage;
  if (typeof rawReason !== 'string' || !PREVIEW_CAPTURE_FAILURE_REASONS.includes(rawReason)) {
    return undefined;
  }
  if (typeof rawStage !== 'string' || !PREVIEW_CAPTURE_STAGES.includes(rawStage)) {
    return undefined;
  }
  const reason = rawReason as PreviewCaptureFailureReason;
  const stage = rawStage as PreviewCaptureStage;
  return {
    reason,
    stage,
    message: formatPreviewCaptureFailure(reason, stage)
  };
}

export function parsePreviewCaptureFailure(
  error: Object | string | undefined | null
): PreviewCaptureFailureInfo | undefined {
  return parsePreviewCaptureFailureInner(error, 0);
}

const PREVIEW_BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodePreviewBytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    chunk += PREVIEW_BASE64_ALPHABET[(triplet >>> 18) & 0x3f];
    chunk += PREVIEW_BASE64_ALPHABET[(triplet >>> 12) & 0x3f];
    chunk += hasB1 ? PREVIEW_BASE64_ALPHABET[(triplet >>> 6) & 0x3f] : '=';
    chunk += hasB2 ? PREVIEW_BASE64_ALPHABET[triplet & 0x3f] : '=';
    if (chunk.length >= 4096) {
      chunks.push(chunk);
      chunk = '';
    }
  }
  if (chunk.length > 0) chunks.push(chunk);
  return chunks.join('');
}

export function buildPreviewCaptureAttachment(
  jpegBytes: ArrayBuffer,
  viewport: PreviewViewport,
  pageUrl: string,
  capturedAt?: number
): PreviewCaptureAttachment {
  previewJpeg(jpegBytes);
  if (
    !viewport ||
    typeof viewport.width !== 'number' ||
    typeof viewport.height !== 'number' ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width < 1 ||
    viewport.height < 1
  ) {
    throw new Error('预览截图尺寸无效');
  }
  const timestamp = capturedAt !== undefined && Number.isSafeInteger(capturedAt) && capturedAt >= 0
    ? capturedAt
    : Date.now();
  const cleanUrl = typeof pageUrl === 'string'
    ? clampPreviewText(pageUrl.trim(), 2048)
    : '';
  const bytes = new Uint8Array(jpegBytes);
  return {
    name: 'preview-' + timestamp + '.jpg',
    mimeType: 'image/jpeg',
    dataUri: 'data:image/jpeg;base64,' + encodePreviewBytesToBase64(bytes),
    width: Math.round(viewport.width),
    height: Math.round(viewport.height),
    pageUrl: cleanUrl,
    capturedAt: timestamp
  };
}
