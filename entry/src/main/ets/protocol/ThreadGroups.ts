// Upstream alignment: t3code 73cfeaa6d59afc7fd9d2eb82b65f8df523428893
// - packages/contracts/src/orchestrationV2.ts (ThreadGroup, sameThreadGroup, thread.group.set)
// - packages/shared/src/sidebarRowLayout.ts (DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, sidebarRowLayoutProblem)
// Pure TypeScript using only erasable type syntax so ArkTS strict mode (API 20) and Node strip-types share one source.

export const THREAD_GROUP_ID_MAX_LENGTH: number = 64;
export const THREAD_GROUP_NAME_MAX_LENGTH: number = 80;
export const THREAD_GROUP_SET_COMMAND: string = 'thread.group.set';
export const MAX_TOGGLED_THREAD_GROUPS: number = 200;

export type ThreadListSectionKind = 'pinned' | 'active' | 'working' | 'snoozed' | 'settled';
export type ThreadGroupStatusDot = 'attention' | 'failed' | 'working' | 'unread';

const THREAD_GROUP_ID_PATTERN: RegExp = /^[a-zA-Z0-9_-]+$/;
// Unicode General Category Cc (Control): U+0000..U+001F and U+007F..U+009F.
const CONTROL_CHAR_CC_PATTERN: RegExp = /[\u0000-\u001f\u007f-\u009f]/;
const LUCIDE_NAME_PATTERN: RegExp = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MONOGRAM_TEXT_PATTERN: RegExp = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}\u200c\u200d]*$/u;
const SINGLE_EMOJI_PATTERN: RegExp =
  /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}){0,2}(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}){0,2})*|🏴[\u{E0061}-\u{E007A}]{2,}\u{E007F})$/u;
const COMBINING_OR_JOINER_PATTERN: RegExp = /^[\p{M}\u200c\u200d]$/u;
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
// Upstream 03fcd6265a3 Thread Groups: multi-section ordering, collapse state,
// pinned promotion, difference deduplication, PR rollup, and group editor.
// ---------------------------------------------------------------------------

export const THREAD_GROUP_LUCIDE_ICONS: string[] = [
  // Work
  'briefcase', 'kanban', 'list-todo', 'clipboard-list', 'calendar', 'target', 'flag', 'trophy',
  'presentation', 'chart-line', 'chart-pie', 'users', 'message-square', 'mail', 'inbox', 'megaphone', 'handshake',
  // Code
  'folder-code', 'code-2', 'terminal', 'braces', 'bug', 'git-branch', 'git-pull-request', 'git-merge',
  'git-commit-horizontal', 'server', 'database', 'cpu', 'bot', 'sparkles', 'workflow', 'blocks', 'puzzle', 'cloud-cog',
  // Files
  'folder', 'folder-open', 'folder-git-2', 'file', 'file-text', 'file-code', 'files', 'archive',
  'book-open', 'notebook-pen', 'bookmark', 'image', 'paperclip', 'package',
  // Status
  'circle-check', 'circle-alert', 'circle-dot', 'clock', 'hourglass', 'timer', 'eye', 'shield-check',
  'lock', 'flame', 'zap', 'star', 'heart', 'pin', 'bell',
  // Objects
  'rocket', 'wrench', 'cog', 'lightbulb', 'flask-conical', 'key', 'palette', 'pen-tool', 'camera',
  'music', 'gamepad-2', 'gift', 'coffee', 'shopping-bag', 'brain',
  // Places
  'globe-2', 'cloud', 'smartphone', 'monitor', 'layers-3', 'house', 'map', 'compass', 'plane', 'leaf', 'sun', 'moon',
  // Scratch
  'message-square-dashed'
];

export interface ThreadGroupProjectIcon {
  kind: string;
  name: string;
  color: string;
  emoji: string;
  text: string;
}

export interface ThreadGroupSharedProject {
  id: string;
  label: string;
  icon?: ThreadGroupProjectIcon;
  localId?: string;
  environmentId?: string;
  workspaceRoot?: string;
  faviconPath?: string;
}

export interface ThreadGroupSharedProvider {
  providerInstanceId: string;
  model: string;
}

export interface ThreadGroupDiffMember extends ThreadGroupableItem {
  projectLabel?: string;
  projectIcon?: ThreadGroupProjectIcon;
  projectWorkspaceRoot?: string;
  projectFaviconPath?: string;
  environmentLabel?: string;
  providerInstanceId?: string;
  model?: string;
  pullRequestKeys?: string[];
  snoozedUntil?: string | null;
  archivedAt?: string | null;
  pinnedAt?: string | null;
  settledOverride?: string | null;
}

export interface GroupDifferences {
  environment: boolean;
  model: boolean;
  pullRequest: boolean;
  project: boolean;
  /** Two or more of (environment, model, pullRequest) differ, so detail sits on a second line. */
  multiline: boolean;
}

export interface ThreadGroupHeading {
  key: string;
  group: ThreadGroup;
  section: ThreadListSectionKind;
  count: number;
  partial: boolean;
  collapsed: boolean;
  active: boolean;
  dot: ThreadGroupStatusDot | null;
  pullRequestCount: number;
  sharedWakeAt: string | null;
  sharedProject?: ThreadGroupSharedProject;
  sharedEnvironmentLabel?: string;
  sharedProvider?: ThreadGroupSharedProvider;
  environmentIds: string[];
  localIds: string[];
  threadKeys: string[];
  tintColor: string;
}

export interface ThreadGroupMemberMeta {
  groupId: string;
  differences: GroupDifferences;
  groupEnd: boolean;
  groupActive: boolean;
  tintColor: string;
  suppressWakeLabel: boolean;
}

export interface ThreadGroupSectionEntry<T extends ThreadGroupDiffMember = ThreadGroupDiffMember> {
  kind: 'group-header' | 'thread';
  key: string;
  heading?: ThreadGroupHeading;
  thread?: T;
  memberMeta?: ThreadGroupMemberMeta;
}

export interface LayoutThreadGroupSectionInput<T extends ThreadGroupDiffMember> {
  threads: T[];
  loaded?: T[];
  section: ThreadListSectionKind;
  toggledGroupKeys?: string[] | Set<string>;
  selectedKey: string;
  groupIcons?: Map<string, ThreadGroupIcon>;
  resolveDot?: (members: T[]) => ThreadGroupStatusDot | null;
}

export interface SettledGroupPageResult<T extends ThreadGroupDiffMember> {
  visible: T[];
  rendered: T[];
}

export interface ThreadGroupDraft {
  id: string;
  originalName: string;
  originalIcon?: ThreadGroupIcon;
  name: string;
  mode: ThreadGroupIconKind;
  color: string;
  iconName: string;
  emoji: string;
  letters: string;
}

export interface ThreadGroupEditChange<T extends ThreadGroupableItem> {
  thread: T;
  group: ThreadGroup;
}

function itemThreadKey(item: ThreadGroupableItem): string {
  const scope = item.localId || item.environmentId || '';
  return scope ? (scope + ':' + item.id) : item.id;
}

function itemEnvId(item: ThreadGroupableItem): string {
  return item.environmentId || item.localId || '';
}

function itemProjectKey(item: ThreadGroupableItem): string {
  return itemEnvId(item) + ':' + (item.projectId || '');
}

interface ArchivableGroupItem {
  archivedAt?: string | null;
}

interface PinnableGroupItem extends ThreadGroupableItem {
  archivedAt?: string | null;
  pinnedAt?: string | null;
}

interface ListableGroupItem extends ThreadGroupableItem {
  archivedAt?: string | null;
  settledOverride?: string | null;
}

interface EditableGroupItem extends ThreadGroupableItem {
  archivedAt?: string | null;
}

interface InternalGroupLayoutMeta<T> {
  differences: GroupDifferences;
  last: T | undefined;
  active: boolean;
  tintColor: string;
  suppressWakeLabel: boolean;
}

function isUnarchived(item: ArchivableGroupItem): boolean {
  return !item.archivedAt;
}

export function threadGroupIcons<T extends EditableGroupItem>(
  threads: T[]
): Map<string, ThreadGroupIcon> {
  const icons = new Map<string, ThreadGroupIcon>();
  for (let i = 0; i < threads.length; i += 1) {
    const t = threads[i];
    if (isUnarchived(t) && t.group && t.group.icon !== undefined && !icons.has(t.group.id)) {
      icons.set(t.group.id, t.group.icon);
    }
  }
  return icons;
}

export function threadGroupsMap<T extends ThreadGroupableItem>(threads: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    if (!thread.group || !thread.group.id) continue;
    const members = groups.get(thread.group.id);
    if (members !== undefined) {
      members.push(thread);
    } else {
      groups.set(thread.group.id, [thread]);
    }
  }
  return groups;
}

/**
 * Clusters members of each group at its highest-ranked member's position.
 * With `groupsFirst = true` (Active, Working, Snoozed), all group blocks precede ungrouped threads.
 */
export function adjacentGroupMembers<T extends ThreadGroupableItem>(
  threads: T[],
  groupsFirst: boolean = false
): T[] {
  const groups = threadGroupsMap(threads);
  if (groups.size === 0) return threads.slice();
  const result: T[] = [];
  if (groupsFirst) {
    groups.forEach((members: T[]) => {
      for (let i = 0; i < members.length; i += 1) {
        result.push(members[i]);
      }
    });
    for (let i = 0; i < threads.length; i += 1) {
      if (!threads[i].group) result.push(threads[i]);
    }
    return result;
  }
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    if (!thread.group || !thread.group.id) {
      result.push(thread);
    } else {
      const members = groups.get(thread.group.id);
      if (members !== undefined) {
        for (let j = 0; j < members.length; j += 1) {
          result.push(members[j]);
        }
        groups.delete(thread.group.id);
      }
    }
  }
  return result;
}

/**
 * Promotes active siblings of any pinned group member into `pinned` without mutating `pinnedAt`.
 * Parked (snoozed/settled) and archived threads are not passed in.
 */
export function placePinnedGroups<T extends ThreadGroupableItem>(pinned: T[], active: T[]): void {
  const pinnedGroups = new Set<string>();
  for (let i = 0; i < pinned.length; i += 1) {
    const g = pinned[i].group;
    if (g && g.id) pinnedGroups.add(g.id);
  }
  if (pinnedGroups.size === 0) return;
  const stay: T[] = [];
  const moving = active.splice(0, active.length);
  for (let i = 0; i < moving.length; i += 1) {
    const thread = moving[i];
    if (thread.group && pinnedGroups.has(thread.group.id)) {
      pinned.push(thread);
    } else {
      stay.push(thread);
    }
  }
  for (let i = 0; i < stay.length; i += 1) {
    active.push(stay[i]);
  }
}

export function threadGroupStartsCollapsed(section: ThreadListSectionKind): boolean {
  return section === 'snoozed' || section === 'settled';
}

export function threadGroupCollapseKey(section: ThreadListSectionKind, groupId: string): string {
  return threadGroupStartsCollapsed(section) ? (section + ':' + groupId) : groupId;
}

export function threadGroupCollapsed(
  section: ThreadListSectionKind,
  groupId: string,
  toggled: string[] | Set<string> | undefined
): boolean {
  const key = threadGroupCollapseKey(section, groupId);
  let hasKey = false;
  if (toggled !== undefined) {
    if (Array.isArray(toggled)) {
      hasKey = toggled.includes(key);
    } else {
      hasKey = toggled.has(key);
    }
  }
  return hasKey !== threadGroupStartsCollapsed(section);
}

export function toggleThreadGroupCollapse(
  toggled: string[],
  section: ThreadListSectionKind,
  groupId: string
): string[] {
  const trimmed = groupId.trim();
  if (!trimmed) return toggled.slice();
  const key = threadGroupCollapseKey(section, trimmed);
  if (toggled.includes(key)) {
    return toggled.filter((id: string) => id !== key);
  }
  const next = toggled.concat([key]);
  return next.length > MAX_TOGGLED_THREAD_GROUPS
    ? next.slice(next.length - MAX_TOGGLED_THREAD_GROUPS)
    : next;
}

export function threadGroupPinnable(section: ThreadListSectionKind): boolean {
  return section !== 'snoozed' && section !== 'settled';
}

export function pinnedThreadsByGroup<T extends PinnableGroupItem>(
  threads: T[]
): Map<string, T[]> {
  const unarchivedPinned: T[] = [];
  for (let i = 0; i < threads.length; i += 1) {
    const t = threads[i];
    if (isUnarchived(t) && !!t.pinnedAt) {
      unarchivedPinned.push(t);
    }
  }
  return threadGroupsMap(unarchivedPinned);
}

export function threadGroupPinTargets<T extends PinnableGroupItem>(
  section: ThreadListSectionKind,
  groupId: string,
  members: T[],
  allThreads: T[]
): T[] {
  if (section === 'pinned') {
    const byGroup = pinnedThreadsByGroup(allThreads);
    const found = byGroup.get(groupId);
    return found !== undefined ? found.slice() : [];
  }
  return members.slice();
}

export function listedThreadGroups<T extends ListableGroupItem>(
  threads: T[]
): ThreadGroup[] {
  const unarchived: T[] = [];
  for (let i = 0; i < threads.length; i += 1) {
    if (isUnarchived(threads[i])) unarchived.push(threads[i]);
  }
  const byGroup = threadGroupsMap(unarchived);
  const groups: ThreadGroup[] = [];
  byGroup.forEach((members: T[]) => {
    let hasActive = false;
    let iconGroup: ThreadGroup | undefined = undefined;
    for (let i = 0; i < members.length; i += 1) {
      const m = members[i];
      if (m.settledOverride !== 'settled') hasActive = true;
      if (iconGroup === undefined && m.group && m.group.icon !== undefined) {
        iconGroup = m.group;
      }
    }
    if (!hasActive) return;
    const picked = iconGroup !== undefined ? iconGroup : members[0].group;
    if (picked !== undefined && picked !== null) {
      groups.push(picked);
    }
  });
  groups.sort((a: ThreadGroup, b: ThreadGroup) => a.name.localeCompare(b.name));
  return groups;
}

export function threadGroupEditTargets<T extends EditableGroupItem>(
  threads: T[],
  groupId: string
): T[] {
  const out: T[] = [];
  for (let i = 0; i < threads.length; i += 1) {
    const t = threads[i];
    if (isUnarchived(t) && t.group && t.group.id === groupId) {
      out.push(t);
    }
  }
  return out;
}

export function threadGroupName(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  let name = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
  if (name.length > THREAD_GROUP_NAME_MAX_LENGTH) {
    name = name.slice(0, THREAD_GROUP_NAME_MAX_LENGTH);
    const lastCode = name.charCodeAt(name.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      name = name.slice(0, name.length - 1);
    }
  }
  name = name.trim();
  return name.length > 0 ? name : null;
}

function defaultMonogramLetters(name: string): string {
  const words = name.trim().split(/[\s\-_.\/\\:·]+/).filter((w: string) => w.length > 0);
  if (words.length === 0) return '';
  const firstChars = Array.from(words[0]);
  if (words.length >= 2) {
    const secondChars = Array.from(words[1]);
    return (firstChars[0] + (secondChars[0] || '')).toUpperCase().slice(0, 2);
  }
  return firstChars.slice(0, 2).join('').toUpperCase();
}

export function createThreadGroupDraft(group: ThreadGroup, existingIcon?: ThreadGroupIcon): ThreadGroupDraft {
  const icon = group.icon !== undefined ? group.icon : existingIcon;
  const mode: ThreadGroupIconKind = icon !== undefined ? icon.kind : 'lucide';
  const color = icon !== undefined && icon.kind !== 'emoji' && icon.color
    ? normalizePaletteColor(icon.color) || 'blue'
    : 'blue';
  return {
    id: group.id,
    originalName: group.name,
    originalIcon: icon,
    name: group.name,
    mode,
    color,
    iconName: icon !== undefined && icon.kind === 'lucide' ? (icon.name || '') : '',
    emoji: icon !== undefined && icon.kind === 'emoji' ? (icon.emoji || '') : '',
    letters: icon !== undefined && icon.kind === 'monogram' ? (icon.text || '') : defaultMonogramLetters(group.name)
  };
}

export function isSingleEmoji(raw: string): boolean {
  const emoji = raw.trim();
  if (!emoji || emoji.length > 32 || CONTROL_CHAR_CC_PATTERN.test(emoji)) return false;
  return SINGLE_EMOJI_PATTERN.test(emoji);
}

function countMonogramGraphemes(text: string): number {
  const chars = Array.from(text);
  let count = 0;
  let prevWasZwj = false;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (ch === '\u200d') {
      prevWasZwj = true;
      continue;
    }
    if (COMBINING_OR_JOINER_PATTERN.test(ch)) {
      continue;
    }
    if (!prevWasZwj) {
      count += 1;
    }
    prevWasZwj = false;
  }
  return count;
}

export function isValidMonogramText(raw: string): boolean {
  const normalized = raw.normalize('NFKC').trim().toUpperCase();
  if (!normalized || normalized.length > 32 || CONTROL_CHAR_CC_PATTERN.test(normalized)) return false;
  if (!MONOGRAM_TEXT_PATTERN.test(normalized)) return false;
  const graphemes = countMonogramGraphemes(normalized);
  return graphemes >= 1 && graphemes <= 2;
}

export function buildEditedThreadGroup(draft: ThreadGroupDraft): ThreadGroup | null {
  const name = threadGroupName(draft.name);
  if (name === null) return null;
  const color = normalizePaletteColor(draft.color) || 'blue';
  if (draft.mode === 'lucide') {
    const iconName = draft.iconName.trim().toLowerCase();
    if (!iconName) return { id: draft.id, name };
    if (iconName.length > 64 || !LUCIDE_NAME_PATTERN.test(iconName)) return null;
    return { id: draft.id, name, icon: { kind: 'lucide', name: iconName, color } };
  }
  if (draft.mode === 'emoji') {
    const emoji = draft.emoji.trim();
    if (draft.originalIcon !== undefined && draft.originalIcon.kind === 'emoji' && draft.originalIcon.emoji === emoji) {
      return { id: draft.id, name, icon: draft.originalIcon };
    }
    if (!isSingleEmoji(emoji)) return null;
    return { id: draft.id, name, icon: { kind: 'emoji', emoji } };
  }
  if (draft.originalIcon !== undefined && draft.originalIcon.kind === 'monogram' && draft.originalIcon.text === draft.letters) {
    return { id: draft.id, name, icon: { kind: 'monogram', text: draft.originalIcon.text, color } };
  }
  const normalized = draft.letters.normalize('NFKC').trim().toUpperCase();
  if (!isValidMonogramText(normalized)) return null;
  return { id: draft.id, name, icon: { kind: 'monogram', text: normalized, color } };
}

export function planThreadGroupEdits<T extends EditableGroupItem>(
  draft: ThreadGroupDraft,
  threads: T[]
): ThreadGroupEditChange<T>[] {
  const next = buildEditedThreadGroup(draft);
  if (next === null) return [];
  const originalSameIcon = threadGroupIconKey(next.icon) === threadGroupIconKey(draft.originalIcon);
  const targets = threadGroupEditTargets(threads, draft.id);
  const changes: ThreadGroupEditChange<T>[] = [];
  for (let i = 0; i < targets.length; i += 1) {
    const thread = targets[i];
    const live = thread.group;
    if (!live) continue;
    const resolvedName = next.name === draft.originalName ? live.name : next.name;
    const updated: ThreadGroup = { id: live.id, name: resolvedName };
    if (originalSameIcon) {
      if (live.icon !== undefined) updated.icon = live.icon;
    } else if (next.icon !== undefined) {
      updated.icon = next.icon;
    }
    if (!sameThreadGroup(live, updated)) {
      changes.push({ thread, group: updated });
    }
  }
  return changes;
}

export function searchThreadGroupLucideIcons(query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return THREAD_GROUP_LUCIDE_ICONS.slice();
  return THREAD_GROUP_LUCIDE_ICONS.filter((name: string) => name.includes(needle));
}

function normalizedPrIdentity(keys: string[] | undefined): string {
  if (!keys || keys.length === 0) return '';
  const unique: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i].trim();
    if (k && !unique.includes(k)) unique.push(k);
  }
  if (unique.length === 0) return '';
  unique.sort();
  return unique.join('\n');
}

export function computeGroupDifferences<T extends ThreadGroupDiffMember>(members: T[]): GroupDifferences {
  if (members.length <= 1) {
    return { environment: false, model: false, pullRequest: false, project: false, multiline: false };
  }
  const first = members[0];
  const firstEnv = itemEnvId(first);
  const firstProj = itemProjectKey(first);
  const firstModel = (first.providerInstanceId || '') + '\u0000' + (first.model || '');
  const firstPr = normalizedPrIdentity(first.pullRequestKeys);
  let envDiff = false;
  let projDiff = false;
  let modelDiff = false;
  let prDiff = false;
  for (let i = 1; i < members.length; i += 1) {
    const m = members[i];
    if (!envDiff && itemEnvId(m) !== firstEnv) envDiff = true;
    if (!projDiff && itemProjectKey(m) !== firstProj) projDiff = true;
    if (!modelDiff && ((m.providerInstanceId || '') + '\u0000' + (m.model || '')) !== firstModel) modelDiff = true;
    if (!prDiff && normalizedPrIdentity(m.pullRequestKeys) !== firstPr) prDiff = true;
  }
  const detailDiffCount = (envDiff ? 1 : 0) + (modelDiff ? 1 : 0) + (prDiff ? 1 : 0);
  return {
    environment: envDiff,
    model: modelDiff,
    pullRequest: prDiff,
    project: projDiff,
    multiline: detailDiffCount > 1
  };
}

export function threadGroupPullRequestCount<T extends ThreadGroupDiffMember>(members: T[]): number {
  const seen = new Set<string>();
  for (let i = 0; i < members.length; i += 1) {
    const keys = members[i].pullRequestKeys;
    if (!keys) continue;
    for (let j = 0; j < keys.length; j += 1) {
      const k = keys[j].trim();
      if (k) seen.add(k);
    }
  }
  return seen.size;
}

export function deriveSettledPageWithGroups<T extends ThreadGroupDiffMember>(
  settledThreads: T[],
  settledLimit: number,
  selectedKey: string,
  expanded: boolean
): SettledGroupPageResult<T> {
  const limit = Math.max(0, settledLimit);
  const limited = settledThreads.length > limit ? settledThreads.slice(0, limit) : settledThreads.slice();
  if (selectedKey) {
    let found = false;
    for (let i = 0; i < limited.length; i += 1) {
      if (itemThreadKey(limited[i]) === selectedKey) {
        found = true;
        break;
      }
    }
    if (!found) {
      for (let i = 0; i < settledThreads.length; i += 1) {
        if (itemThreadKey(settledThreads[i]) === selectedKey) {
          limited.push(settledThreads[i]);
          break;
        }
      }
    }
  }
  const visible = adjacentGroupMembers(
    limited.length === settledThreads.length ? settledThreads : limited,
    false
  );
  if (expanded) {
    return { visible, rendered: visible };
  }
  const selectedRows: T[] = [];
  if (selectedKey) {
    for (let i = 0; i < visible.length; i += 1) {
      if (itemThreadKey(visible[i]) === selectedKey) {
        selectedRows.push(visible[i]);
        break;
      }
    }
  }
  return { visible, rendered: selectedRows };
}

export function layoutThreadGroupSection<T extends ThreadGroupDiffMember>(
  input: LayoutThreadGroupSectionInput<T>
): ThreadGroupSectionEntry<T>[] {
  const threads = input.threads;
  const section = input.section;
  const groups = threadGroupsMap(threads);
  const out: ThreadGroupSectionEntry<T>[] = [];
  if (groups.size === 0) {
    for (let i = 0; i < threads.length; i += 1) {
      const t = threads[i];
      out.push({ kind: 'thread', key: 'thr:' + itemThreadKey(t), thread: t });
    }
    return out;
  }
  const loadedGroups = input.loaded !== undefined && input.loaded !== threads
    ? threadGroupsMap(input.loaded)
    : null;
  const collapsedIds = new Set<string>();
  const metaByGroupId = new Map<string, InternalGroupLayoutMeta<T>>();

  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const key = itemThreadKey(thread);
    const group = thread.group;
    if (!group || !group.id) {
      out.push({ kind: 'thread', key: 'thr:' + key, thread });
      continue;
    }
    const members = groups.get(group.id);
    if (members !== undefined) {
      groups.delete(group.id);
      const collapsed = threadGroupCollapsed(section, group.id, input.toggledGroupKeys);
      if (collapsed) collapsedIds.add(group.id);

      let selectedMember: T | undefined = undefined;
      for (let m = 0; m < members.length; m += 1) {
        if (itemThreadKey(members[m]) === input.selectedKey) {
          selectedMember = members[m];
          break;
        }
      }
      const active = selectedMember !== undefined;
      const lastVisible = collapsed ? selectedMember : members[members.length - 1];

      let resolvedIcon: ThreadGroupIcon | undefined = input.groupIcons !== undefined
        ? input.groupIcons.get(group.id)
        : undefined;
      if (resolvedIcon === undefined) {
        for (let m = 0; m < members.length; m += 1) {
          const mg = members[m].group;
          if (mg && mg.icon !== undefined) {
            resolvedIcon = mg.icon;
            break;
          }
        }
      }
      const resolvedGroup: ThreadGroup = resolvedIcon !== undefined
        ? { id: group.id, name: group.name, icon: resolvedIcon }
        : { id: group.id, name: group.name };
      const tintColor = resolvedIcon !== undefined && resolvedIcon.kind !== 'emoji' && resolvedIcon.color
        ? normalizePaletteColor(resolvedIcon.color)
        : '';

      const firstWake = (members[0].snoozedUntil || '').trim();
      let sharedWakeAt: string | null = null;
      if (section === 'snoozed' && firstWake.length > 0) {
        let allSameWake = true;
        for (let m = 1; m < members.length; m += 1) {
          if ((members[m].snoozedUntil || '').trim() !== firstWake) {
            allSameWake = false;
            break;
          }
        }
        if (allSameWake) sharedWakeAt = firstWake;
      }

      const loadedMembers = loadedGroups !== null ? loadedGroups.get(group.id) : undefined;
      const partial = loadedMembers !== undefined && loadedMembers.length > members.length;
      const dot = collapsed && input.resolveDot !== undefined ? input.resolveDot(members) : null;
      const pullRequestCount = threadGroupPullRequestCount(members);

      const envIds: string[] = [];
      const localIds: string[] = [];
      const threadKeys: string[] = [];
      for (let m = 0; m < members.length; m += 1) {
        const mem = members[m];
        threadKeys.push(itemThreadKey(mem));
        const eid = itemEnvId(mem);
        if (eid && !envIds.includes(eid)) envIds.push(eid);
        const lid = mem.localId || mem.environmentId || '';
        if (lid && !localIds.includes(lid)) localIds.push(lid);
      }
      envIds.sort();
      localIds.sort();

      const differences = computeGroupDifferences(members);
      const firstMember = members[0];
      let sharedProject: ThreadGroupSharedProject | undefined = undefined;
      if (!differences.project) {
        const projLabel = (firstMember.projectLabel || '').trim();
        if (projLabel.length > 0) {
          let projIcon: ThreadGroupProjectIcon | undefined = firstMember.projectIcon;
          let projRoot: string = (firstMember.projectWorkspaceRoot || '').trim();
          let projFavicon: string = (firstMember.projectFaviconPath || '').trim();
          let projLocalId: string = (firstMember.localId || '').trim();
          let projEnvId: string = (firstMember.environmentId || '').trim();
          for (let m = 1; m < members.length; m += 1) {
            if (projIcon === undefined && members[m].projectIcon !== undefined) {
              projIcon = members[m].projectIcon;
            }
            if (!projRoot && members[m].projectWorkspaceRoot) {
              projRoot = (members[m].projectWorkspaceRoot || '').trim();
              projLocalId = (members[m].localId || '').trim() || projLocalId;
              projEnvId = (members[m].environmentId || '').trim() || projEnvId;
            }
            if (!projFavicon && members[m].projectFaviconPath) {
              projFavicon = (members[m].projectFaviconPath || '').trim();
            }
          }
          sharedProject = projIcon !== undefined
            ? { id: (firstMember.projectId || '').trim(), label: projLabel, icon: projIcon }
            : { id: (firstMember.projectId || '').trim(), label: projLabel };
          if (projRoot.length > 0 || projFavicon.length > 0) {
            if (projLocalId) sharedProject.localId = projLocalId;
            if (projEnvId) sharedProject.environmentId = projEnvId;
            if (projRoot) sharedProject.workspaceRoot = projRoot;
            if (projFavicon) sharedProject.faviconPath = projFavicon;
          }
        }
      }
      let sharedEnvironmentLabel: string | undefined = undefined;
      if (!differences.environment) {
        const envLabel = (firstMember.environmentLabel || '').trim();
        if (envLabel.length > 0) {
          sharedEnvironmentLabel = envLabel;
        }
      }
      let sharedProvider: ThreadGroupSharedProvider | undefined = undefined;
      if (!differences.model) {
        const providerId = (firstMember.providerInstanceId || '').trim();
        const model = (firstMember.model || '').trim();
        if (providerId.length > 0 || model.length > 0) {
          sharedProvider = { providerInstanceId: providerId, model };
        }
      }

      const headingKey = 'group:' + section + ':' + group.id;
      const heading: ThreadGroupHeading = {
        key: headingKey,
        group: resolvedGroup,
        section,
        count: members.length,
        partial,
        collapsed,
        active,
        dot,
        pullRequestCount,
        sharedWakeAt,
        sharedProject,
        sharedEnvironmentLabel,
        sharedProvider,
        environmentIds: envIds,
        localIds,
        threadKeys,
        tintColor
      };
      const sharedProjKey = sharedProject !== undefined
        ? (sharedProject.id + ':' + sharedProject.label + ':' +
          (sharedProject.workspaceRoot || '') + ':' + (sharedProject.faviconPath || '') + ':' +
          (sharedProject.icon !== undefined
            ? (sharedProject.icon.kind + ':' + sharedProject.icon.name + ':' + sharedProject.icon.color + ':' + sharedProject.icon.emoji + ':' + sharedProject.icon.text)
            : ''))
        : '';
      const sharedProvKey = sharedProvider !== undefined
        ? (sharedProvider.providerInstanceId + ':' + sharedProvider.model)
        : '';
      const entryKey = headingKey + '\u001f' + resolvedGroup.name + '\u001f' +
        String(members.length) + (partial ? '+' : '') + '\u001f' +
        (collapsed ? '1' : '0') + (active ? '1' : '0') + '\u001f' +
        (dot || '') + '\u001f' + (sharedWakeAt || '') + '\u001f' +
        String(pullRequestCount) + '\u001f' + tintColor + '\u001f' +
        threadGroupIconKey(resolvedGroup.icon) + '\u001f' +
        sharedProjKey + '\u001f' + (sharedEnvironmentLabel || '') + '\u001f' + sharedProvKey;
      out.push({ kind: 'group-header', key: entryKey, heading });

      metaByGroupId.set(group.id, {
        differences,
        last: lastVisible,
        active,
        tintColor,
        suppressWakeLabel: sharedWakeAt !== null
      });
    }
    if (!collapsedIds.has(group.id) || key === input.selectedKey) {
      const gm = metaByGroupId.get(group.id);
      if (gm !== undefined) {
        const memberMeta: ThreadGroupMemberMeta = {
          groupId: group.id,
          differences: gm.differences,
          groupEnd: thread === gm.last,
          groupActive: gm.active,
          tintColor: gm.tintColor,
          suppressWakeLabel: gm.suppressWakeLabel
        };
        out.push({ kind: 'thread', key: 'thr:' + key, thread, memberMeta });
      } else {
        out.push({ kind: 'thread', key: 'thr:' + key, thread });
      }
    }
  }
  return out;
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
