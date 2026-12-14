import type { ScopedThread, ThreadShelfState } from './Projects';
import type { ChatMessage } from './Wire';

// Harmony SDK key codes; kept platform-free so shortcut guards run in host tests.
export const KEY_0 = 2000;
export const KEY_1 = 2001;
export const KEY_2 = 2002;
export const KEY_3 = 2003;
export const KEY_4 = 2004;
export const KEY_5 = 2005;
export const KEY_6 = 2006;
export const KEY_7 = 2007;
export const KEY_8 = 2008;
export const KEY_9 = 2009;
export const KEY_UP = 2012;
export const KEY_DOWN = 2013;
export const KEY_B = 2018;
export const KEY_F = 2022;
export const KEY_G = 2023;
export const KEY_K = 2027;
export const KEY_N = 2030;
export const KEY_ENTER = 2054;
export const KEY_LEFT_BRACKET = 2059;
export const KEY_SLASH = 2064;
export const KEY_ESCAPE = 2070;
export const KEY_CTRL_LEFT = 2072;
export const KEY_CTRL_RIGHT = 2073;
export const KEY_META_LEFT = 2076;
export const KEY_META_RIGHT = 2077;
export const KEY_NUMPAD_ENTER = 2119;

export type KeyboardFocusZone = 'list' | 'chat';

export interface KeyboardInput {
  keyCode: number;
  down: boolean;
  keyboard: boolean;
  deviceId: number;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta?: boolean;
}

export interface KeyboardContext {
  foreground: boolean;
  composing: boolean;
  textFocused: boolean;
  composerFocused: boolean;
  blocked: boolean;
  busy: boolean;
  unknownSubmission: boolean;
  canSend: boolean;
  canSearch: boolean;
  canNewTask: boolean;
  canBack: boolean;
  focusZone?: KeyboardFocusZone;
  searchFocused?: boolean;
  listSearchOpen?: boolean;
  chatSearchOpen?: boolean;
  chatSearchFocused?: boolean;
  canSearchChat?: boolean;
  canListNavigate?: boolean;
  canJumpThread?: boolean;
  canToggleSidebar?: boolean;
  panelOpen?: boolean;
  mentionOpen?: boolean;
}

export interface KeyboardHelpItem {
  keys: string;
  action: string;
  detail: string;
}

export interface VisibleThreadListOptions {
  query: string;
  searchOpen: boolean;
  hasFilters: boolean;
  loading: boolean;
  selectedKey: string;
  workingShelfExpanded: boolean;
  snoozedShelfExpanded: boolean;
  settledShelfExpanded: boolean;
  settledLimit: number;
}

export interface VisibleThreadListEntry {
  thread: ScopedThread;
  key: string;
  listIndex: number;
}

export interface ChatSearchMatch {
  messageIndex: number;
  messageId: string;
}

export const KEYBOARD_HELP: KeyboardHelpItem[] = [
  { keys: 'Cmd / Ctrl + F', action: '上下文搜索', detail: '焦点在列表时搜索会话；焦点在会话时搜索当前对话消息。' },
  { keys: 'Cmd / Ctrl + 1~9', action: '快速切换前 9 个会话', detail: '按当前可见列表顺序打开第 1~9 个会话并聚焦输入框。' },
  { keys: 'Esc / Cmd + [ / Cmd + 0', action: '回到会话列表 / 关闭', detail: '在会话或光标闪烁的输入框中退出输入并回到列表；已打开搜索栏、@ 提及或弹窗时先关闭它们。' },
  { keys: '↑ / ↓', action: '选择会话 / 切换匹配', detail: '在会话列表或会话搜索中上下选择；在会话内搜索时切换上下条匹配。' },
  { keys: 'Enter', action: '进入会话 / 下一条匹配', detail: '在列表或搜索中打开高亮会话并聚焦输入框；在会话内搜索时跳至下一条（Shift + Enter 上一条）。' },
  { keys: 'Cmd / Ctrl + K', action: '搜索会话', detail: '在任意页面直接打开并聚焦会话列表搜索（列表中也可按 /）。' },
  { keys: 'Cmd / Ctrl + N', action: '新建任务', detail: '快速发起新任务或打开项目选择。' },
  { keys: 'Cmd / Ctrl + B', action: '收起 / 展开侧栏', detail: '横屏分栏模式下快速切换左侧会话栏。' },
  { keys: 'Cmd / Ctrl + Enter', action: '发送消息', detail: '仅在消息输入框中生效，沿用当前发送模式与安全检查。' },
  { keys: 'Enter / Shift + Enter', action: '输入框换行', detail: '在消息输入框中仅换行，不会通过快捷键误发送消息。' }
];

export function threadFocusKey(localId: string, threadId: string): string {
  return localId + ':' + threadId;
}

export function visibleThreadListEntries(
  shelves: ThreadShelfState,
  options: VisibleThreadListOptions
): VisibleThreadListEntry[] {
  const entries: VisibleThreadListEntry[] = [];
  let idx = 0;
  if (options.searchOpen || options.query || options.hasFilters) {
    idx += 1;
  }
  if (options.loading) return entries;
  if (options.query.trim()) {
    if (shelves.matches.length === 0) return entries;
    for (const thread of shelves.matches) {
      entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
      idx += 1;
    }
    return entries;
  }
  const totalCount = shelves.pinned.length + shelves.active.length +
    shelves.workingCount + shelves.snoozedCount + shelves.settledCount;
  if (totalCount === 0) return entries;

  if (shelves.pinned.length > 0) {
    idx += 1;
    for (const thread of shelves.pinned) {
      entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
      idx += 1;
    }
  }
  if (shelves.active.length > 0 && (shelves.settledCount > 0 || shelves.workingCount > 0 ||
    shelves.snoozedCount > 0 || shelves.pinned.length > 0)) {
    idx += 1;
  }
  for (const thread of shelves.active) {
    entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
    idx += 1;
  }
  if (shelves.workingCount > 0) {
    idx += 1;
    const rows = options.workingShelfExpanded
      ? shelves.working
      : shelves.working.filter((thread: ScopedThread) => threadFocusKey(thread.localId, thread.id) === options.selectedKey);
    for (const thread of rows) {
      entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
      idx += 1;
    }
  }
  if (shelves.snoozedCount > 0) {
    idx += 1;
    const rows = options.snoozedShelfExpanded
      ? shelves.snoozed
      : shelves.snoozed.filter((thread: ScopedThread) => threadFocusKey(thread.localId, thread.id) === options.selectedKey);
    for (const thread of rows) {
      entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
      idx += 1;
    }
  }
  if (shelves.settledCount > 0) {
    idx += 1;
    if (options.settledShelfExpanded) {
      const limit = Math.max(0, options.settledLimit);
      for (const thread of shelves.settled.slice(0, limit)) {
        entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
        idx += 1;
      }
    }
  }
  return entries;
}

export function resolveFocusedThreadEntry(
  entries: VisibleThreadListEntry[],
  currentKey: string,
  fallbackKey: string = ''
): VisibleThreadListEntry | undefined {
  if (entries.length === 0) return undefined;
  if (currentKey) {
    const matched = entries.find((entry: VisibleThreadListEntry) => entry.key === currentKey);
    if (matched) return matched;
  }
  if (fallbackKey) {
    const fallback = entries.find((entry: VisibleThreadListEntry) => entry.key === fallbackKey);
    if (fallback) return fallback;
  }
  return entries[0];
}

export function stepFocusedThreadEntry(
  entries: VisibleThreadListEntry[],
  currentKey: string,
  delta: -1 | 1,
  fallbackKey: string = ''
): VisibleThreadListEntry | undefined {
  if (entries.length === 0) return undefined;
  let index = currentKey ? entries.findIndex((entry: VisibleThreadListEntry) => entry.key === currentKey) : -1;
  if (index < 0 && fallbackKey) {
    index = entries.findIndex((entry: VisibleThreadListEntry) => entry.key === fallbackKey);
  }
  if (index < 0) {
    return delta > 0 ? entries[0] : entries[entries.length - 1];
  }
  const next = Math.max(0, Math.min(entries.length - 1, index + delta));
  return entries[next];
}

export function findChatSearchMatches(messages: ChatMessage[], query: string): ChatSearchMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches: ChatSearchMatch[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    let hit = false;
    if (msg.text && msg.text.toLowerCase().includes(needle)) {
      hit = true;
    } else if (msg.attachments && msg.attachments.length > 0) {
      hit = msg.attachments.some((att) => !!att.name && att.name.toLowerCase().includes(needle));
    } else if (msg.attachmentNames && msg.attachmentNames.length > 0) {
      hit = msg.attachmentNames.some((name: string) => !!name && name.toLowerCase().includes(needle));
    }
    if (hit) {
      matches.push({ messageIndex: i, messageId: msg.id });
    }
  }
  return matches;
}

export function stepChatSearchIndex(total: number, current: number, delta: -1 | 1): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return delta > 0 ? 0 : total - 1;
  return (current + delta + total) % total;
}

export function chatMessageListIndex(messageIndex: number, hasOlderHistoryItem: boolean): number {
  return (hasOlderHistoryItem ? 1 : 0) + messageIndex;
}

export function parseJumpThreadAction(action: string): number {
  if (!action.startsWith('jump-thread:')) return -1;
  const parsed = Number(action.slice('jump-thread:'.length));
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 8) return -1;
  return parsed;
}

export function isReservedAppShortcutKey(keyCode: number): boolean {
  return keyCode === KEY_F || keyCode === KEY_K || keyCode === KEY_N || keyCode === KEY_B ||
    keyCode === KEY_0 || keyCode === KEY_LEFT_BRACKET ||
    (keyCode >= KEY_1 && keyCode <= KEY_9);
}

export class KeyboardCommands {
  private pressed: Set<number> = new Set();
  private deviceId: number = -1;

  reset(): void { this.pressed.clear(); this.deviceId = -1; }

  hasPrimaryModifier(input: KeyboardInput): boolean {
    const ctrl = input.ctrl || this.pressed.has(KEY_CTRL_LEFT) || this.pressed.has(KEY_CTRL_RIGHT);
    const meta = input.meta === true || this.pressed.has(KEY_META_LEFT) || this.pressed.has(KEY_META_RIGHT);
    return (ctrl || meta) && !(ctrl && meta) && !input.alt && !input.shift;
  }

  handle(input: KeyboardInput, context: KeyboardContext): string {
    if (!input.keyboard || !context.foreground) { this.reset(); return ''; }
    if (input.deviceId !== this.deviceId) { this.reset(); this.deviceId = input.deviceId; }
    if (!input.down) { this.pressed.delete(input.keyCode); return ''; }
    const repeated = this.pressed.has(input.keyCode);
    this.pressed.add(input.keyCode);
    const repeatable = input.keyCode === KEY_UP || input.keyCode === KEY_DOWN;
    if ((repeated && !repeatable) || context.composing) return '';

    const ctrl = input.ctrl || this.pressed.has(KEY_CTRL_LEFT) || this.pressed.has(KEY_CTRL_RIGHT);
    const meta = input.meta === true || this.pressed.has(KEY_META_LEFT) || this.pressed.has(KEY_META_RIGHT);
    const modifier = (ctrl || meta) && !(ctrl && meta);
    const unmodified = !ctrl && !meta && !input.alt && !input.shift;
    const isEnter = input.keyCode === KEY_ENTER || input.keyCode === KEY_NUMPAD_ENTER;

    const isEscapeChord = (input.keyCode === KEY_ESCAPE && unmodified) ||
      (modifier && !input.shift && (input.keyCode === KEY_LEFT_BRACKET || input.keyCode === KEY_0));

    if (context.panelOpen) {
      if (isEscapeChord && !context.busy) return 'dismiss-panel';
      return '';
    }
    if (context.blocked || context.busy || context.unknownSubmission) return '';
    if (input.alt) return '';

    // Layered escape / return-to-list: Esc, Cmd/Ctrl + [, or Cmd/Ctrl + 0.
    if (isEscapeChord) {
      if (context.mentionOpen) return 'close-mention';
      if (context.chatSearchOpen) return 'close-chat-search';
      if (context.searchFocused || (context.focusZone === 'list' && context.listSearchOpen)) {
        return 'close-list-search';
      }
      if (context.composerFocused || context.focusZone === 'chat') {
        return 'focus-list';
      }
      if (context.focusZone === 'list') {
        return 'consume-escape';
      }
      if (context.focusZone === undefined && !context.textFocused && context.canBack) {
        return 'back';
      }
      return '';
    }

    // In-chat search navigation keys.
    if (context.chatSearchOpen && modifier && input.keyCode === KEY_G) {
      return input.shift ? 'chat-search-prev' : 'chat-search-next';
    }
    if (context.chatSearchFocused && !ctrl && !meta) {
      if (isEnter) return input.shift ? 'chat-search-prev' : 'chat-search-next';
      if (unmodified && input.keyCode === KEY_DOWN) return 'chat-search-next';
      if (unmodified && input.keyCode === KEY_UP) return 'chat-search-prev';
    }

    // Thread list search focused: arrow keys step matches, Enter opens highlighted match.
    if (context.searchFocused && unmodified) {
      if (input.keyCode === KEY_DOWN) return context.canListNavigate !== false ? 'list-down' : '';
      if (input.keyCode === KEY_UP) return context.canListNavigate !== false ? 'list-up' : '';
      if (isEnter) return context.canListNavigate !== false ? 'list-open' : '';
    }

    // Thread list navigation (no text input focused).
    if (context.focusZone === 'list' && !context.textFocused && unmodified) {
      if (input.keyCode === KEY_DOWN) return context.canListNavigate !== false ? 'list-down' : '';
      if (input.keyCode === KEY_UP) return context.canListNavigate !== false ? 'list-up' : '';
      if (isEnter) return context.canListNavigate !== false ? 'list-open' : '';
      if (input.keyCode === KEY_SLASH) return context.canSearch ? 'search-list' : '';
    }

    // Primary modifier (Cmd / Ctrl) shortcuts.
    if (!modifier || input.shift) return '';
    if (isEnter) {
      return context.composerFocused && context.canSend ? 'send' : '';
    }
    if (input.keyCode >= KEY_1 && input.keyCode <= KEY_9) {
      return context.canJumpThread !== false ? ('jump-thread:' + (input.keyCode - KEY_1)) : '';
    }
    if (input.keyCode === KEY_F) {
      const inChat = context.focusZone === 'chat' || context.composerFocused || context.chatSearchFocused;
      if (inChat && context.canSearchChat) return 'search-chat';
      return context.canSearch ? 'search-list' : '';
    }
    if (input.keyCode === KEY_K) {
      return context.canSearch ? 'search-list' : '';
    }
    if (input.keyCode === KEY_N) {
      return context.canNewTask ? 'new-task' : '';
    }
    if (input.keyCode === KEY_B) {
      return context.canToggleSidebar ? 'toggle-sidebar' : '';
    }
    return '';
  }
}
