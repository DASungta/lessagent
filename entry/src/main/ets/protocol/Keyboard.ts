import type { ProjectFolderGroup, ScopedThread, ThreadShelfState } from './Projects';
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
export const KEY_ALT_LEFT = 2045;
export const KEY_ALT_RIGHT = 2046;
export const KEY_SHIFT_LEFT = 2047;
export const KEY_SHIFT_RIGHT = 2048;
export const KEY_ENTER = 2054;
export const KEY_LEFT_BRACKET = 2059;
export const KEY_SLASH = 2064;
export const KEY_PAGE_UP = 2068;
export const KEY_PAGE_DOWN = 2069;
export const KEY_ESCAPE = 2070;
export const KEY_CTRL_LEFT = 2072;
export const KEY_CTRL_RIGHT = 2073;
export const KEY_META_LEFT = 2076;
export const KEY_META_RIGHT = 2077;
export const KEY_MOVE_HOME = 2081;
export const KEY_MOVE_END = 2082;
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
  canScrollChat?: boolean;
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

export interface VisibleThreadListSlot {
  kind: 'thread' | 'header' | 'other';
  thread?: ScopedThread;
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
  toggledThreadGroups?: string[];
  projectFolders?: ProjectFolderGroup[];
  renderedItems?: VisibleThreadListSlot[];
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
  { keys: 'Ctrl / Option + ↑ / ↓', action: '滚动对话消息', detail: '焦点在对话框或输入框中时上下滚动当前消息列表，长按可连续滚动（HarmonyOS 系统层会拦截 Cmd + ↑，建议优先使用 Ctrl 或 Option/Alt + ↑ / ↓）。' },
  { keys: 'PageUp / PageDown', action: '对话消息翻页', detail: '在对话视图中向上 / 向下翻页（紧凑蓝牙键盘通常可用 Fn + ↑ / ↓）。' },
  { keys: 'Cmd / Ctrl / Option + Shift + ↑ / ↓', action: '置顶 / 回到最新消息', detail: '跳至当前对话顶部或最新消息底部（也支持 Cmd/Ctrl + Home / End，未聚焦输入框时可直接按 Home / End）。' },
  { keys: 'Cmd / Ctrl + Enter', action: '发送消息', detail: '仅在消息输入框中生效，沿用当前发送模式与安全检查。' },
  { keys: 'Enter / Shift + Enter', action: '输入框换行', detail: '在消息输入框中仅换行，不会通过快捷键误发送消息。' }
];

export function threadFocusKey(localId: string, threadId: string): string {
  return localId + ':' + threadId;
}

function kbGroupStartsCollapsed(section: string): boolean {
  return section === 'snoozed' || section === 'settled';
}

function kbGroupCollapsed(section: string, groupId: string, toggled: Set<string>): boolean {
  const key = kbGroupStartsCollapsed(section) ? (section + ':' + groupId) : groupId;
  return toggled.has(key) !== kbGroupStartsCollapsed(section);
}

function appendGroupedSectionEntries(
  entries: VisibleThreadListEntry[],
  threads: ScopedThread[],
  section: string,
  toggled: Set<string>,
  selectedKey: string,
  startIdx: number
): number {
  let idx = startIdx;
  const seenGroups: Set<string> = new Set();
  const collapsedGroups: Set<string> = new Set();
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const group = thread.group;
    const key = threadFocusKey(thread.localId, thread.id);
    if (group !== undefined && group !== null && group.id) {
      if (!seenGroups.has(group.id)) {
        seenGroups.add(group.id);
        idx += 1; // group header ListItem
        if (kbGroupCollapsed(section, group.id, toggled)) {
          collapsedGroups.add(group.id);
        }
      }
      if (collapsedGroups.has(group.id) && key !== selectedKey) {
        continue;
      }
    }
    entries.push({ thread, key, listIndex: idx });
    idx += 1;
  }
  return idx;
}

function kbAdjacentSettledPage(
  settled: ScopedThread[],
  limit: number,
  selectedKey: string,
  expanded: boolean
): ScopedThread[] {
  const clamped = Math.max(0, limit);
  const limited = settled.length > clamped ? settled.slice(0, clamped) : settled.slice();
  if (selectedKey) {
    let foundInLimited = false;
    for (let i = 0; i < limited.length; i += 1) {
      if (threadFocusKey(limited[i].localId, limited[i].id) === selectedKey) {
        foundInLimited = true;
        break;
      }
    }
    if (!foundInLimited) {
      for (let i = 0; i < settled.length; i += 1) {
        if (threadFocusKey(settled[i].localId, settled[i].id) === selectedKey) {
          limited.push(settled[i]);
          break;
        }
      }
    }
  }
  const byGroup = new Map<string, ScopedThread[]>();
  for (let i = 0; i < limited.length; i += 1) {
    const g = limited[i].group;
    if (!g || !g.id) continue;
    const list = byGroup.get(g.id);
    if (list) list.push(limited[i]);
    else byGroup.set(g.id, [limited[i]]);
  }
  const visible: ScopedThread[] = [];
  if (byGroup.size === 0) {
    for (let i = 0; i < limited.length; i += 1) visible.push(limited[i]);
  } else {
    for (let i = 0; i < limited.length; i += 1) {
      const item = limited[i];
      const g = item.group;
      if (!g || !g.id) {
        visible.push(item);
      } else {
        const members = byGroup.get(g.id);
        if (members) {
          for (let j = 0; j < members.length; j += 1) visible.push(members[j]);
          byGroup.delete(g.id);
        }
      }
    }
  }
  if (expanded) return visible;
  if (!selectedKey) return [];
  for (let i = 0; i < visible.length; i += 1) {
    if (threadFocusKey(visible[i].localId, visible[i].id) === selectedKey) {
      return [visible[i]];
    }
  }
  return [];
}

export function visibleThreadListEntries(
  shelves: ThreadShelfState,
  options: VisibleThreadListOptions
): VisibleThreadListEntry[] {
  const entries: VisibleThreadListEntry[] = [];
  if (options.loading) return entries;
  if (options.renderedItems !== undefined) {
    for (let i = 0; i < options.renderedItems.length; i += 1) {
      const slot = options.renderedItems[i];
      if (slot.kind === 'thread' && slot.thread !== undefined) {
        entries.push({
          thread: slot.thread,
          key: threadFocusKey(slot.thread.localId, slot.thread.id),
          listIndex: i
        });
      }
    }
    return entries;
  }
  let idx = 0;
  if (options.query.trim()) {
    if (shelves.matches.length === 0) return entries;
    for (const thread of shelves.matches) {
      entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
      idx += 1;
    }
    return entries;
  }
  const folders = options.projectFolders;
  const totalCount = shelves.pinned.length + shelves.active.length +
    shelves.workingCount + shelves.snoozedCount + shelves.settledCount;
  if (totalCount === 0 && (!folders || folders.length === 0)) return entries;

  const toggled = new Set<string>(options.toggledThreadGroups ?? []);

  // Pinned: no top section header (inline pin icon identifies pinned rows)
  if (shelves.pinned.length > 0) {
    idx = appendGroupedSectionEntries(entries, shelves.pinned, 'pinned', toggled, options.selectedKey, idx);
  }
  // Active: either Boring Sidebar project folders or flat/grouped active rows (no top section header)
  if (folders !== undefined) {
    for (let i = 0; i < folders.length; i += 1) {
      const folder = folders[i];
      idx += 1; // project folder header ListItem
      for (let j = 0; j < folder.visibleThreads.length; j += 1) {
        const thread = folder.visibleThreads[j];
        entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
        idx += 1;
      }
      if ((!folder.collapsed && folder.hiddenCount > 0) || folder.canShowLess) {
        idx += 1; // "Show N more" / "Show less" ListItem
      }
    }
  } else if (shelves.active.length > 0) {
    idx = appendGroupedSectionEntries(entries, shelves.active, 'active', toggled, options.selectedKey, idx);
  }
  if (shelves.workingCount > 0) {
    idx += 1; // '进行中' shelf header
    if (options.workingShelfExpanded) {
      idx = appendGroupedSectionEntries(entries, shelves.working, 'working', toggled, options.selectedKey, idx);
    } else {
      const rows = shelves.working.filter((thread: ScopedThread) =>
        threadFocusKey(thread.localId, thread.id) === options.selectedKey);
      for (const thread of rows) {
        entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
        idx += 1;
      }
    }
  }
  if (shelves.snoozedCount > 0) {
    idx += 1; // '暂缓' shelf header
    if (options.snoozedShelfExpanded) {
      idx = appendGroupedSectionEntries(entries, shelves.snoozed, 'snoozed', toggled, options.selectedKey, idx);
    } else {
      const rows = shelves.snoozed.filter((thread: ScopedThread) =>
        threadFocusKey(thread.localId, thread.id) === options.selectedKey);
      for (const thread of rows) {
        entries.push({ thread, key: threadFocusKey(thread.localId, thread.id), listIndex: idx });
        idx += 1;
      }
    }
  }
  if (shelves.settledCount > 0) {
    idx += 1; // '已完成' shelf header
    const settledRows = kbAdjacentSettledPage(
      shelves.settled,
      options.settledLimit,
      options.selectedKey,
      options.settledShelfExpanded
    );
    if (options.settledShelfExpanded) {
      idx = appendGroupedSectionEntries(entries, settledRows, 'settled', toggled, options.selectedKey, idx);
    } else {
      for (const thread of settledRows) {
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

export function chatScrollStepVp(viewportHeightVp: number): number {
  const height = Number.isFinite(viewportHeightVp) && viewportHeightVp > 0 ? viewportHeightVp : 320;
  return Math.max(120, Math.min(360, Math.round(height * 0.6)));
}

export function shouldShowListSelectionHighlight(
  isLandscape: boolean,
  keyboardNavHighlight: boolean,
  searchFocused: boolean,
  focusZone: KeyboardFocusZone,
  panelOpen: boolean
): boolean {
  return isLandscape && (keyboardNavHighlight || searchFocused) && focusZone === 'list' && !panelOpen;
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
    const alt = input.alt || this.pressed.has(KEY_ALT_LEFT) || this.pressed.has(KEY_ALT_RIGHT);
    const shift = input.shift || this.pressed.has(KEY_SHIFT_LEFT) || this.pressed.has(KEY_SHIFT_RIGHT);
    return (ctrl || meta) && !(ctrl && meta) && !alt && !shift;
  }

  handle(input: KeyboardInput, context: KeyboardContext): string {
    if (!input.keyboard || !context.foreground) { this.reset(); return ''; }
    if (input.deviceId !== this.deviceId) { this.reset(); this.deviceId = input.deviceId; }
    if (!input.down) { this.pressed.delete(input.keyCode); return ''; }
    const repeated = this.pressed.has(input.keyCode);
    this.pressed.add(input.keyCode);
    const repeatable = input.keyCode === KEY_UP || input.keyCode === KEY_DOWN ||
      input.keyCode === KEY_PAGE_UP || input.keyCode === KEY_PAGE_DOWN;
    if ((repeated && !repeatable) || context.composing) return '';

    const ctrl = input.ctrl || this.pressed.has(KEY_CTRL_LEFT) || this.pressed.has(KEY_CTRL_RIGHT);
    const meta = input.meta === true || this.pressed.has(KEY_META_LEFT) || this.pressed.has(KEY_META_RIGHT);
    const alt = input.alt || this.pressed.has(KEY_ALT_LEFT) || this.pressed.has(KEY_ALT_RIGHT);
    const shift = input.shift || this.pressed.has(KEY_SHIFT_LEFT) || this.pressed.has(KEY_SHIFT_RIGHT);
    const modifier = (ctrl || meta) && !(ctrl && meta) && !alt;
    const altOnly = alt && !ctrl && !meta;
    const unmodified = !ctrl && !meta && !alt && !shift;
    const isEnter = input.keyCode === KEY_ENTER || input.keyCode === KEY_NUMPAD_ENTER;

    const isEscapeChord = (input.keyCode === KEY_ESCAPE && unmodified) ||
      (modifier && !shift && (input.keyCode === KEY_LEFT_BRACKET || input.keyCode === KEY_0));

    if (context.panelOpen) {
      if (isEscapeChord && !context.busy) return 'dismiss-panel';
      return '';
    }
    if (context.blocked || context.busy || context.unknownSubmission) return '';

    const inChatZone = context.focusZone === 'chat' || context.composerFocused || context.chatSearchFocused;
    const canScrollChat = !context.mentionOpen && inChatZone &&
      (context.canScrollChat !== undefined ? context.canScrollChat : context.canSearchChat === true);

    // Option/Alt + Up/Down (and + Shift / Home / End) scrolls chat cleanly without colliding with HarmonyOS Cmd+Up.
    if (alt) {
      if (canScrollChat && altOnly) {
        if (!shift && input.keyCode === KEY_UP) return 'chat-scroll-up';
        if (!shift && input.keyCode === KEY_DOWN) return 'chat-scroll-down';
        if (shift && input.keyCode === KEY_UP) return 'chat-scroll-top';
        if (shift && input.keyCode === KEY_DOWN) return 'chat-scroll-bottom';
        if (!shift && input.keyCode === KEY_MOVE_HOME) return 'chat-scroll-top';
        if (!shift && input.keyCode === KEY_MOVE_END) return 'chat-scroll-bottom';
      }
      return '';
    }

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
      return shift ? 'chat-search-prev' : 'chat-search-next';
    }
    if (context.chatSearchFocused && !ctrl && !meta) {
      if (isEnter) return shift ? 'chat-search-prev' : 'chat-search-next';
      if (unmodified && input.keyCode === KEY_DOWN) return 'chat-search-next';
      if (unmodified && input.keyCode === KEY_UP) return 'chat-search-prev';
    }

    // Chat message scrolling (works even when focus is blinking in the composer).
    if (canScrollChat) {
      if (unmodified && input.keyCode === KEY_PAGE_UP) return 'chat-scroll-page-up';
      if (unmodified && input.keyCode === KEY_PAGE_DOWN) return 'chat-scroll-page-down';
      if (unmodified && !context.textFocused && input.keyCode === KEY_MOVE_HOME) return 'chat-scroll-top';
      if (unmodified && !context.textFocused && input.keyCode === KEY_MOVE_END) return 'chat-scroll-bottom';
      if (modifier && !shift && input.keyCode === KEY_UP) return 'chat-scroll-up';
      if (modifier && !shift && input.keyCode === KEY_DOWN) return 'chat-scroll-down';
      if (modifier && !shift && input.keyCode === KEY_MOVE_HOME) return 'chat-scroll-top';
      if (modifier && !shift && input.keyCode === KEY_MOVE_END) return 'chat-scroll-bottom';
      if (modifier && shift && input.keyCode === KEY_UP) return 'chat-scroll-top';
      if (modifier && shift && input.keyCode === KEY_DOWN) return 'chat-scroll-bottom';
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
    if (!modifier || shift) return '';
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
