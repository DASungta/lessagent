// Upstream alignment: t3code 73cfeaa6d59afc7fd9d2eb82b65f8df523428893
// - packages/contracts/src/orchestrationV2.ts (ThreadGroup, sameThreadGroup, thread.group.set)
// - packages/shared/src/sidebarRowLayout.ts (DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, sidebarRowLayoutProblem)
// Pure TypeScript using only erasable type syntax so ArkTS strict mode (API 20) and Node strip-types share one source.

export const THREAD_GROUP_ID_MAX_LENGTH: number = 64;
export const THREAD_GROUP_NAME_MAX_LENGTH: number = 80;
export const THREAD_GROUP_SET_COMMAND: string = 'thread.group.set';

const THREAD_GROUP_ID_PATTERN: RegExp = /^[a-zA-Z0-9_-]+$/;
// Unicode General Category Cc (Control): U+0000..U+001F and U+007F..U+009F.
const CONTROL_CHAR_CC_PATTERN: RegExp = /[\u0000-\u001f\u007f-\u009f]/;
const LUCIDE_NAME_PATTERN: RegExp = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ENTITY_ID_LENGTH: number = 2048;

export const THREAD_GROUP_PALETTE_COLORS: string[] = [
  'gray', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose'
];

export type ThreadGroupIconKind = 'emoji' | 'lucide' | 'monogram';

export interface ThreadGroupIcon {
  kind: ThreadGroupIconKind;
  emoji?: string;
  name?: string;
  text?: string;
  color?: string;
}

export interface ThreadGroupWire {
  id: string;
  name: string;
  icon?: ThreadGroupIcon;
}

export interface ThreadGroup extends ThreadGroupWire {
  /** Local UI preference: accent color token (from 18-color palette). Never sent on wire. */
  color?: string;
  /** Local UI preference: initial collapsed state. Never sent on wire. */
  collapsed?: boolean;
}

export interface ThreadGroupSetPayload {
  type: 'thread.group.set';
  commandId: string;
  threadId: string;
  group: ThreadGroupWire | null;
  expectedGroup?: ThreadGroupWire | null;
}

export interface ThreadGroupableItem {
  id: string;
  localId?: string;
  environmentId?: string;
  projectId?: string;
  group?: ThreadGroup | null;
}

export interface ThreadGroupSection<T extends ThreadGroupableItem = ThreadGroupableItem> {
  group: ThreadGroup;
  items: T[];
  visibleItems: T[];
  totalCount: number;
  collapsed: boolean;
  projectIds: string[];
  environmentIds: string[];
  accentColor: string;
}

export interface ThreadGroupOrderSlot<T extends ThreadGroupableItem = ThreadGroupableItem> {
  kind: 'group' | 'thread';
  groupId?: string;
  thread?: T;
}

export interface ThreadGroupPartition<T extends ThreadGroupableItem = ThreadGroupableItem> {
  groups: ThreadGroupSection<T>[];
  ungrouped: T[];
  order?: ThreadGroupOrderSlot<T>[];
  totalCount: number;
  groupedCount: number;
  ungroupedCount: number;
}

export interface ThreadGroupListEntry<T extends ThreadGroupableItem = ThreadGroupableItem> {
  kind: 'group-header' | 'thread';
  key: string;
  section?: ThreadGroupSection<T>;
  thread?: T;
}

// ---------------------------------------------------------------------------
// Thread Group parsing, equality, command builder, and cross-env grouping
// ---------------------------------------------------------------------------

function normalizePaletteColor(raw: Object | undefined): string {
  if (typeof raw !== 'string') return '';
  const lower = raw.trim().toLowerCase();
  return THREAD_GROUP_PALETTE_COLORS.includes(lower) ? lower : '';
}

function parseThreadGroupIcon(raw: Object | null | undefined): ThreadGroupIcon | undefined {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const row = raw as Record<string, Object>;
  const kind = typeof row.kind === 'string' ? row.kind.trim() : '';
  const color = normalizePaletteColor(row.color);

  if (kind === 'emoji') {
    if (typeof row.emoji !== 'string') return undefined;
    const emoji = row.emoji.trim();
    if (!emoji || emoji.length > 32 || CONTROL_CHAR_CC_PATTERN.test(emoji)) return undefined;
    return { kind: 'emoji', emoji };
  }
  if (kind === 'lucide') {
    if (typeof row.name !== 'string') return undefined;
    const name = row.name.trim().toLowerCase();
    if (!name || name.length > 64 || !LUCIDE_NAME_PATTERN.test(name)) return undefined;
    return { kind: 'lucide', name, color: color || 'gray' };
  }
  if (kind === 'monogram') {
    if (typeof row.text !== 'string') return undefined;
    const mono = row.text.trim();
    if (!mono || mono.length > 32 || CONTROL_CHAR_CC_PATTERN.test(mono)) return undefined;
    return { kind: 'monogram', text: mono, color: color || 'blue' };
  }
  return undefined;
}

function toWireGroup(group: ThreadGroup): ThreadGroupWire {
  if (group.icon !== undefined) {
    return { id: group.id, name: group.name, icon: group.icon };
  }
  return { id: group.id, name: group.name };
}

export function parseThreadGroup(raw: Object | null | undefined): ThreadGroup | null {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const row = raw as Record<string, Object>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string') {
    return null;
  }
  const id = row.id.trim();
  if (!id || id.length > THREAD_GROUP_ID_MAX_LENGTH || !THREAD_GROUP_ID_PATTERN.test(id)) {
    return null;
  }
  const name = row.name.trim();
  if (!name || name.length > THREAD_GROUP_NAME_MAX_LENGTH || CONTROL_CHAR_CC_PATTERN.test(name)) {
    return null;
  }
  const group: ThreadGroup = { id, name };
  const icon = parseThreadGroupIcon(row.icon);
  if (icon !== undefined) {
    group.icon = icon;
  }
  const uiColor = normalizePaletteColor(row.color);
  if (uiColor) {
    group.color = uiColor;
  }
  if (typeof row.collapsed === 'boolean') {
    group.collapsed = row.collapsed;
  }
  return group;
}

export function threadGroupIconKey(icon: ThreadGroupIcon | null | undefined): string {
  if (icon === undefined || icon === null) return '';
  if (icon.kind === 'emoji') {
    return 'emoji:' + (icon.emoji || '');
  }
  const label = icon.kind === 'lucide' ? (icon.name || '') : (icon.text || '');
  return icon.kind + ':' + label + ':' + (icon.color || '');
}

/**
 * Exact upstream parity with `packages/contracts/src/orchestrationV2.ts:sameThreadGroup`.
 * Compares id, name, and icon identity (local UI color/collapsed fields are ignored).
 */
export function sameThreadGroup(
  a: ThreadGroup | null | undefined,
  b: ThreadGroup | null | undefined
): boolean {
  const aId = a === null || a === undefined ? undefined : a.id;
  const bId = b === null || b === undefined ? undefined : b.id;
  const aName = a === null || a === undefined ? undefined : a.name;
  const bName = b === null || b === undefined ? undefined : b.name;
  const aIcon = a === null || a === undefined ? undefined : a.icon;
  const bIcon = b === null || b === undefined ? undefined : b.icon;
  return aId === bId && aName === bName && threadGroupIconKey(aIcon) === threadGroupIconKey(bIcon);
}

let groupCommandSeq: number = 0;

function nextGroupCommandId(): string {
  groupCommandSeq += 1;
  return 'cmd-group-' + Date.now().toString(36) + '-' + groupCommandSeq.toString(36);
}

export function buildThreadGroupSetCommand(
  threadId: string,
  group: ThreadGroup | null,
  expectedGroup?: ThreadGroup | null,
  commandId?: string
): ThreadGroupSetPayload {
  if (typeof threadId !== 'string') {
    throw new Error('缺少有效的会话标识');
  }
  const trimmedThreadId = threadId.trim();
  if (!trimmedThreadId || trimmedThreadId.length > MAX_ENTITY_ID_LENGTH || CONTROL_CHAR_CC_PATTERN.test(trimmedThreadId)) {
    throw new Error('缺少有效的会话标识');
  }

  let resolvedCommandId: string;
  if (commandId !== undefined) {
    if (typeof commandId !== 'string') {
      throw new Error('缺少有效的命令标识');
    }
    const trimmedCommandId = commandId.trim();
    if (!trimmedCommandId || trimmedCommandId.length > 256 || CONTROL_CHAR_CC_PATTERN.test(trimmedCommandId)) {
      throw new Error('缺少有效的命令标识');
    }
    resolvedCommandId = trimmedCommandId;
  } else {
    resolvedCommandId = nextGroupCommandId();
  }

  let wireGroup: ThreadGroupWire | null = null;
  if (group !== null) {
    const parsed = parseThreadGroup(group);
    if (parsed === null) {
      throw new Error('会话分组格式无效');
    }
    wireGroup = toWireGroup(parsed);
  }

  const payload: ThreadGroupSetPayload = {
    type: 'thread.group.set',
    commandId: resolvedCommandId,
    threadId: trimmedThreadId,
    group: wireGroup
  };

  if (expectedGroup !== undefined) {
    if (expectedGroup === null) {
      payload.expectedGroup = null;
    } else {
      const parsedExpected = parseThreadGroup(expectedGroup);
      if (parsedExpected === null) {
        throw new Error('预期会话分组格式无效');
      }
      payload.expectedGroup = toWireGroup(parsedExpected);
    }
  }

  return payload;
}

function stableGroupHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function resolveThreadGroupAccentColor(group: ThreadGroup): string {
  const explicit = normalizePaletteColor(group.color);
  if (explicit) return explicit;
  if (group.icon !== undefined) {
    const iconColor = normalizePaletteColor(group.icon.color);
    if (iconColor) return iconColor;
  }
  const index = stableGroupHash(group.id) % THREAD_GROUP_PALETTE_COLORS.length;
  const picked = THREAD_GROUP_PALETTE_COLORS[index];
  return picked === 'gray' ? 'blue' : picked;
}

export type ThreadGroupMap = Record<string, ThreadGroup | null> | Record<string, ThreadGroup>;

export function resolveThreadGroupForKey(
  scopedKey: string,
  threadId: string,
  groupOverrides?: ThreadGroupMap,
  fallback?: ThreadGroup | null
): ThreadGroup | null {
  if (groupOverrides !== undefined) {
    const map = groupOverrides as Record<string, ThreadGroup | null | undefined>;
    if (scopedKey && Object.prototype.hasOwnProperty.call(map, scopedKey)) {
      const candidate = map[scopedKey];
      return candidate === null || candidate === undefined ? null : parseThreadGroup(candidate);
    }
    if (threadId && Object.prototype.hasOwnProperty.call(map, threadId)) {
      const candidate = map[threadId];
      return candidate === null || candidate === undefined ? null : parseThreadGroup(candidate);
    }
  }
  if (fallback === undefined || fallback === null) return null;
  return parseThreadGroup(fallback);
}

export function toggleCollapsedGroupId(collapsedGroupIds: string[], groupId: string): string[] {
  const trimmed = groupId.trim();
  if (!trimmed) return collapsedGroupIds.slice();
  const next: string[] = [];
  let existed = false;
  for (let i = 0; i < collapsedGroupIds.length; i += 1) {
    if (collapsedGroupIds[i] === trimmed) {
      existed = true;
    } else {
      next.push(collapsedGroupIds[i]);
    }
  }
  if (!existed) {
    next.push(trimmed);
  }
  return next;
}

/**
 * Joins threads across projects and environments/machines strictly by `group.id`
 * (matching upstream: a name alone can collide on unrelated machines).
 * Ungrouped threads are preserved in original order.
 */
export function groupThreadsByThreadGroup<T extends ThreadGroupableItem>(
  items: T[],
  collapsedGroupIds?: string[] | Set<string>,
  groupOverrides?: ThreadGroupMap
): ThreadGroupPartition<T> {
  const hasExplicitCollapsed = collapsedGroupIds !== undefined;
  const collapsedSet = new Set<string>();
  if (collapsedGroupIds !== undefined) {
    if (Array.isArray(collapsedGroupIds)) {
      for (let i = 0; i < collapsedGroupIds.length; i += 1) {
        collapsedSet.add(collapsedGroupIds[i]);
      }
    } else {
      collapsedGroupIds.forEach((id: string) => collapsedSet.add(id));
    }
  }

  const sections: ThreadGroupSection<T>[] = [];
  const sectionById = new Map<string, ThreadGroupSection<T>>();
  const ungrouped: T[] = [];
  const order: ThreadGroupOrderSlot<T>[] = [];
  let groupedCount = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const scopedKey = item.localId ? item.localId + ':' + item.id : item.id;
    const resolved = resolveThreadGroupForKey(scopedKey, item.id, groupOverrides, item.group);
    if (resolved === null) {
      ungrouped.push(item);
      order.push({ kind: 'thread', thread: item });
      continue;
    }

    groupedCount += 1;
    let section = sectionById.get(resolved.id);
    if (section === undefined) {
      const collapsed = hasExplicitCollapsed
        ? collapsedSet.has(resolved.id)
        : resolved.collapsed === true;
      const clonedGroup: ThreadGroup = {
        id: resolved.id,
        name: resolved.name,
        icon: resolved.icon,
        color: resolved.color,
        collapsed
      };
      section = {
        group: clonedGroup,
        items: [],
        visibleItems: [],
        totalCount: 0,
        collapsed,
        projectIds: [],
        environmentIds: [],
        accentColor: resolveThreadGroupAccentColor(clonedGroup)
      };
      sectionById.set(resolved.id, section);
      sections.push(section);
      order.push({ kind: 'group', groupId: resolved.id });
    } else {
      // Enrich group icon/color if a later thread in the same group carries metadata missing on the first.
      if (section.group.icon === undefined && resolved.icon !== undefined) {
        section.group.icon = resolved.icon;
        section.accentColor = resolveThreadGroupAccentColor(section.group);
      }
      if (section.group.color === undefined && resolved.color !== undefined) {
        section.group.color = resolved.color;
        section.accentColor = resolveThreadGroupAccentColor(section.group);
      }
    }

    section.items.push(item);
    section.totalCount += 1;
    if (!section.collapsed) {
      section.visibleItems.push(item);
    }
    if (item.projectId && !section.projectIds.includes(item.projectId)) {
      section.projectIds.push(item.projectId);
    }
    const envId = item.environmentId || item.localId || '';
    if (envId && !section.environmentIds.includes(envId)) {
      section.environmentIds.push(envId);
    }
  }

  return {
    groups: sections,
    ungrouped,
    order,
    totalCount: items.length,
    groupedCount,
    ungroupedCount: ungrouped.length
  };
}

function appendSectionEntries<T extends ThreadGroupableItem>(
  entries: ThreadGroupListEntry<T>[],
  section: ThreadGroupSection<T>
): void {
  const headerKey = 'grp:' + section.group.id + '\u001f' +
    section.group.name + '\u001f' +
    section.totalCount + '\u001f' +
    (section.collapsed ? '1' : '0') + '\u001f' +
    section.accentColor + '\u001f' +
    threadGroupIconKey(section.group.icon);
  entries.push({ kind: 'group-header', key: headerKey, section });
  for (let j = 0; j < section.visibleItems.length; j += 1) {
    const thread = section.visibleItems[j];
    const threadKey = (thread.localId ? thread.localId + ':' : '') + thread.id;
    entries.push({ kind: 'thread', key: 'thr:' + threadKey, thread });
  }
}

export function flattenThreadGroupPartition<T extends ThreadGroupableItem>(
  partition: ThreadGroupPartition<T>
): ThreadGroupListEntry<T>[] {
  const entries: ThreadGroupListEntry<T>[] = [];
  if (partition.order !== undefined) {
    const sectionById = new Map<string, ThreadGroupSection<T>>();
    for (let i = 0; i < partition.groups.length; i += 1) {
      sectionById.set(partition.groups[i].group.id, partition.groups[i]);
    }
    const emittedGroups = new Set<string>();
    for (let i = 0; i < partition.order.length; i += 1) {
      const slot = partition.order[i];
      if (slot.kind === 'group' && slot.groupId) {
        if (emittedGroups.has(slot.groupId)) continue;
        const section = sectionById.get(slot.groupId);
        if (section !== undefined) {
          emittedGroups.add(slot.groupId);
          appendSectionEntries(entries, section);
        }
      } else if (slot.kind === 'thread' && slot.thread !== undefined) {
        const thread = slot.thread;
        const threadKey = (thread.localId ? thread.localId + ':' : '') + thread.id;
        entries.push({ kind: 'thread', key: 'thr:' + threadKey, thread });
      }
    }
    return entries;
  }
  for (let i = 0; i < partition.groups.length; i += 1) {
    appendSectionEntries(entries, partition.groups[i]);
  }
  for (let i = 0; i < partition.ungrouped.length; i += 1) {
    const thread = partition.ungrouped[i];
    const threadKey = (thread.localId ? thread.localId + ':' : '') + thread.id;
    entries.push({ kind: 'thread', key: 'thr:' + threadKey, thread });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Sidebar Row Layout (EXACT parity with packages/shared/src/sidebarRowLayout.ts)
// ---------------------------------------------------------------------------

export type SidebarRowLine = 'top' | 'middle' | 'bottom' | 'hidden';
export type SidebarRowCollapsibleLine = 'middle' | 'bottom';

export const SIDEBAR_ROW_LINES: SidebarRowLine[] = ['top', 'middle', 'bottom', 'hidden'];

// Ids are stored in client settings, so never rename one.
export type SidebarRowItemId =
  | 'title'
  | 'projectIcon'
  | 'projectName'
  | 'environment'
  | 'branch'
  | 'terminals'
  | 'pullRequest'
  | 'issues'
  | 'agents'
  | 'subagents'
  | 'time'
  | 'spacer';

export const SIDEBAR_ROW_ITEM_IDS: SidebarRowItemId[] = [
  'title',
  'projectIcon',
  'projectName',
  'environment',
  'branch',
  'terminals',
  'pullRequest',
  'issues',
  // Stored as "agents" from before it was named; it is the provider running the thread.
  'agents',
  'subagents',
  'time',
  'spacer'
];

export type SidebarRowItemForm = 'wide' | 'compact' | 'truncate' | 'wrap';
export type SidebarTitleForm = 'truncate' | 'wrap';
export type SidebarCompactableForm = 'wide' | 'compact';

/**
 * Items with more than one look; the first form is the default. Environment and branch show as
 * icon and name ("wide") or icon only ("compact"); the title stays on one line ("truncate") or
 * wraps onto a second ("wrap").
 */
export const SIDEBAR_ROW_ITEM_FORMS: Record<string, SidebarRowItemForm[]> = {
  environment: ['wide', 'compact'],
  branch: ['wide', 'compact'],
  title: ['truncate', 'wrap']
};

export interface StoredSidebarRowLayout {
  top?: string[];
  middle?: string[];
  bottom?: string[];
  hidden?: string[];
  keep?: string[];
}

export interface DefaultStoredSidebarRowLayout {
  top: string[];
  middle: string[];
  bottom: string[];
  hidden: string[];
  keep?: SidebarRowCollapsibleLine[];
}

export interface SidebarRowLayout {
  top: string[];
  middle: string[];
  bottom: string[];
  hidden: string[];
  keep: SidebarRowCollapsibleLine[];
  title: SidebarTitleForm;
  environment: SidebarCompactableForm;
  branch: SidebarCompactableForm;
}

// Stored as "id" or "id:form". Spacers may repeat; every other item appears once.
export const DEFAULT_STORED_SIDEBAR_ROW_LAYOUT: DefaultStoredSidebarRowLayout = {
  top: ['projectIcon', 'projectName', 'spacer', 'time'],
  middle: ['title'],
  bottom: [
    'environment:wide',
    'spacer',
    'terminals',
    'subagents',
    'pullRequest',
    'issues',
    'agents'
  ],
  hidden: ['branch:wide']
};

// Every client receives the layout in server settings, so it stays small.
export const SIDEBAR_ROW_MAX_SPACERS: number = 6;
const MAX_SPACERS: number = SIDEBAR_ROW_MAX_SPACERS;

/**
 * Why an agent's layout cannot be set, or null when it can. Unlike the clients' tolerant reading,
 * every item must be placed once, so the sidebar shows exactly what was asked for.
 * Character-for-character parity with upstream `packages/shared/src/sidebarRowLayout.ts`.
 */
export function sidebarRowLayoutProblem(layout: StoredSidebarRowLayout | Record<string, string[]>): string | null {
  const entries = layout as Record<string, string[] | undefined>;
  const keys = Object.keys(entries);
  if (keys.length === 0) return null;
  const lines: string[] = SIDEBAR_ROW_LINES;
  const itemIds: string[] = SIDEBAR_ROW_ITEM_IDS;
  const placed = new Set<string>();
  let spacers = 0;

  for (let k = 0; k < keys.length; k += 1) {
    const line = keys[k];
    const values = entries[line];
    if (values === undefined) continue;
    if (line === 'keep') {
      // Clients keep both lines or neither, so one alone would not mean what it says.
      const both = values.length === 2 && values.includes('middle') && values.includes('bottom');
      if (values.length > 0 && !both) {
        return '`keep` must be [] or ["middle", "bottom"].';
      }
      continue;
    }
    if (!lines.includes(line)) {
      return '"' + line + '" is not a line. Use ' + lines.concat(['keep']).join(', ') + '.';
    }
    for (let i = 0; i < values.length; i += 1) {
      const value = values[i];
      const parts = value.split(':');
      const id = parts[0] || '';
      const form = parts.length > 1 ? parts[1] : undefined;
      const extra = parts.length > 2 ? parts[2] : undefined;
      if (!itemIds.includes(id) || extra !== undefined) {
        return '"' + value + '" is not an item. Use ' + itemIds.join(', ') + '.';
      }
      const forms: string[] = SIDEBAR_ROW_ITEM_FORMS[id] || [];
      if (form !== undefined && !forms.includes(form)) {
        return forms.length > 0
          ? '"' + id + '" takes the forms ' + forms.join(', ') + ', not "' + form + '".'
          : '"' + id + '" has no forms.';
      }
      if (id === 'spacer') {
        if (line === 'hidden') return 'A spacer cannot be hidden. Leave it out.';
        spacers += 1;
        if (spacers > MAX_SPACERS) return 'Use at most ' + MAX_SPACERS + ' spacers.';
        continue;
      }
      if (id === 'title' && line === 'hidden') return 'The title cannot be hidden.';
      if (placed.has(id)) return '"' + id + '" appears more than once.';
      placed.add(id);
    }
  }

  const missing: string[] = [];
  for (let i = 0; i < itemIds.length; i += 1) {
    const id = itemIds[i];
    if (id !== 'spacer' && !placed.has(id)) {
      missing.push(id);
    }
  }
  return missing.length > 0
    ? 'Place every item. Missing: ' + missing.join(', ') + '. Put ones to hide in "hidden".'
    : null;
}

export function defaultSidebarRowLayout(): SidebarRowLayout {
  return {
    top: DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.top.slice(),
    middle: DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.middle.slice(),
    bottom: DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.bottom.slice(),
    hidden: DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.hidden.slice(),
    keep: [],
    title: 'truncate',
    environment: 'wide',
    branch: 'wide'
  };
}

function defaultLineForItem(id: SidebarRowItemId): SidebarRowLine {
  if (id === 'projectIcon' || id === 'projectName' || id === 'time') return 'top';
  if (id === 'title') return 'middle';
  if (id === 'branch') return 'hidden';
  return 'bottom';
}

function defaultTokenForItem(id: SidebarRowItemId): string {
  if (id === 'environment') return 'environment:wide';
  if (id === 'branch') return 'branch:wide';
  return id;
}

function formatCanonicalItemToken(id: SidebarRowItemId, form: string | undefined): string {
  if (id === 'title') {
    return form === 'wrap' ? 'title:wrap' : 'title';
  }
  if (id === 'environment' || id === 'branch') {
    return id + ':' + (form === 'compact' ? 'compact' : 'wide');
  }
  return id;
}

/**
 * Tolerant client parser for stored/server `sidebarRowLayout`.
 * Repairs missing items to their stock lines, ignores unknown items/forms,
 * refuses hidden title/spacers, caps spacers at 6, and resolves item forms.
 */
export function parseSidebarRowLayout(raw: Object | null | undefined): SidebarRowLayout {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaultSidebarRowLayout();
  }
  const source = raw as Record<string, Object>;
  const keys = Object.keys(source);
  if (keys.length === 0) {
    return defaultSidebarRowLayout();
  }

  const itemIds: string[] = SIDEBAR_ROW_ITEM_IDS;
  const lineBuckets: Record<string, string[]> = {
    top: [],
    middle: [],
    bottom: [],
    hidden: []
  };
  const placed = new Set<string>();
  let spacers = 0;
  let titleForm: SidebarTitleForm = 'truncate';
  let environmentForm: SidebarCompactableForm = 'wide';
  let branchForm: SidebarCompactableForm = 'wide';

  for (let l = 0; l < SIDEBAR_ROW_LINES.length; l += 1) {
    const line = SIDEBAR_ROW_LINES[l];
    const rawLine = source[line];
    if (!Array.isArray(rawLine)) continue;
    const entries = rawLine as Object[];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (typeof entry !== 'string') continue;
      const parts = (entry as string).split(':');
      const id = parts[0] || '';
      const form = parts.length > 1 ? parts[1] : undefined;
      const extra = parts.length > 2 ? parts[2] : undefined;
      if (!itemIds.includes(id) || extra !== undefined) continue;

      if (id === 'spacer') {
        if (line === 'hidden' || spacers >= MAX_SPACERS) continue;
        spacers += 1;
        lineBuckets[line].push('spacer');
        continue;
      }
      if (id === 'title' && line === 'hidden') continue;
      if (placed.has(id)) continue;

      const forms: string[] = SIDEBAR_ROW_ITEM_FORMS[id] || [];
      const validForm = form !== undefined && forms.includes(form) ? form : undefined;
      if (id === 'title') {
        titleForm = validForm === 'wrap' ? 'wrap' : 'truncate';
      } else if (id === 'environment') {
        environmentForm = validForm === 'compact' ? 'compact' : 'wide';
      } else if (id === 'branch') {
        branchForm = validForm === 'compact' ? 'compact' : 'wide';
      }

      placed.add(id);
      lineBuckets[line].push(formatCanonicalItemToken(id as SidebarRowItemId, validForm));
    }
  }

  let keep: SidebarRowCollapsibleLine[] = [];
  if (Array.isArray(source.keep)) {
    const rawKeep = source.keep as Object[];
    const keepStrings: string[] = [];
    for (let i = 0; i < rawKeep.length; i += 1) {
      if (typeof rawKeep[i] === 'string') {
        keepStrings.push(rawKeep[i] as string);
      }
    }
    if (keepStrings.length === 2 && keepStrings.includes('middle') && keepStrings.includes('bottom')) {
      keep = ['middle', 'bottom'];
    }
  }

  if (placed.size === 0 && spacers === 0) {
    const fallback = defaultSidebarRowLayout();
    fallback.keep = keep;
    return fallback;
  }

  // Repair any missing non-spacer items back onto their stock lines.
  for (let i = 0; i < SIDEBAR_ROW_ITEM_IDS.length; i += 1) {
    const id = SIDEBAR_ROW_ITEM_IDS[i];
    if (id === 'spacer' || placed.has(id)) continue;
    const targetLine = defaultLineForItem(id);
    lineBuckets[targetLine].push(defaultTokenForItem(id));
    placed.add(id);
  }

  return {
    top: lineBuckets.top,
    middle: lineBuckets.middle,
    bottom: lineBuckets.bottom,
    hidden: lineBuckets.hidden,
    keep,
    title: titleForm,
    environment: environmentForm,
    branch: branchForm
  };
}

export interface BatchTriageOutcome {
  attempted: boolean;
  succeededKeys: string[];
  failedKeys: string[];
  skippedKeys: string[];
}

export interface AgentSidebarRowLayoutResolution {
  layout: SidebarRowLayout;
  setAt: string;
}

/**
 * Resolves the newest server-configured sidebar row layout across connected server settings,
 * matching upstream `newestAgentSidebarRowLayout` (`defaultSidebarRowLayout` + `defaultSidebarRowLayoutSetAt`),
 * with tolerant fallback when a non-empty `defaultSidebarRowLayout` or legacy `sidebarRowLayout` has no timestamp.
 */
export function newestAgentSidebarRowLayout(
  settingsList: Array<Record<string, Object> | undefined>,
  localSetAt: string = ''
): AgentSidebarRowLayoutResolution | null {
  let newest: AgentSidebarRowLayoutResolution | null = null;
  let fallbackLayout: SidebarRowLayout | null = null;
  for (let i = 0; i < settingsList.length; i += 1) {
    const settings = settingsList[i];
    if (settings === undefined || settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
      continue;
    }
    const rawDefault = settings.defaultSidebarRowLayout;
    const rawSetAt = typeof settings.defaultSidebarRowLayoutSetAt === 'string'
      ? settings.defaultSidebarRowLayoutSetAt.trim()
      : '';
    if (rawDefault !== undefined && rawDefault !== null && typeof rawDefault === 'object' && !Array.isArray(rawDefault)) {
      if (rawSetAt && rawSetAt > (newest !== null ? newest.setAt : localSetAt)) {
        newest = {
          layout: parseSidebarRowLayout(rawDefault),
          setAt: rawSetAt
        };
      } else if (fallbackLayout === null && Object.keys(rawDefault as Record<string, Object>).length > 0) {
        fallbackLayout = parseSidebarRowLayout(rawDefault);
      }
    }
    const legacy = settings.sidebarRowLayout;
    if (
      fallbackLayout === null &&
      legacy !== undefined &&
      legacy !== null &&
      typeof legacy === 'object' &&
      !Array.isArray(legacy) &&
      Object.keys(legacy as Record<string, Object>).length > 0
    ) {
      fallbackLayout = parseSidebarRowLayout(legacy);
    }
  }
  if (newest !== null) return newest;
  if (fallbackLayout !== null) {
    return { layout: fallbackLayout, setAt: '' };
  }
  return null;
}

export function toStoredSidebarRowLayout(layout: SidebarRowLayout): StoredSidebarRowLayout {
  const stored: StoredSidebarRowLayout = {
    top: layout.top.slice(),
    middle: layout.middle.slice(),
    bottom: layout.bottom.slice(),
    hidden: layout.hidden.slice()
  };
  if (layout.keep.length === 2 && layout.keep.includes('middle') && layout.keep.includes('bottom')) {
    stored.keep = ['middle', 'bottom'];
  }
  return stored;
}

/** What an agent needs to arrange sidebar thread rows. `t3_theme_read` returns it. */
export const SIDEBAR_ROW_LAYOUT_GUIDE: string = [
  'Sidebar rows: `sidebarRowLayout` arranges each thread row in the sidebar and the mobile thread list. `t3_theme_read` returns the layout last set here, or the stock layout; a device\'s own edits may differ.',
  'Lines: top, middle, bottom, and hidden. List each line\'s items left to right. Items: ' + SIDEBAR_ROW_ITEM_IDS.join(', ') + '.',
  'Place every item once, except spacer, which may repeat and fills free space. The title cannot be hidden.',
  'Forms: write "id:form". environment and branch take wide (icon and name) or compact (icon only). title takes truncate (one line) or wrap.',
  '`keep: ["middle", "bottom"]` gives every row the same height. Without it, a line with nothing to show for a thread folds away.',
  '`agents` is the provider\'s logo. `time` shows how long ago a thread was active, or its status such as Working.',
  'Each client applies a set once; a later change in that client\'s Settings wins. `{}` sets the stock layout.',
  'A set replaces the rows on every client, including an arrangement the user made in Settings, which no tool can read. If they arranged rows themselves, or want one device only, set nothing: send them to Settings → Appearance (mobile: Settings → Thread rows).'
].join('\n');
