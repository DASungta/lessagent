import { LengthMetrics } from '@kit.ArkUI';
import { EnvironmentEntry } from '../protocol/Environment';
import {
  PreferredProjectRefInput, ProjectFaviconRef, ProjectFolderDot, ProjectFolderGroup, ProjectGroup, ProjectIconView, ScopedProject, ScopedThread,
  ThreadCapabilities, ThreadShelfState, buildProjectFolderSections,
  canMoveBeforeActiveNeighbor, effectiveSnoozed, groupProjectFaviconTargets, groupProjectIcon, projectFaviconTargetsSignature,
  resolveProjectFolderDot, resolveProjectFolderNewThreadProject, snoozeWakeLabel, threadCanArchive, threadCanSnooze,
  threadIsSettled, threadStatus
} from '../protocol/Projects';
import {
  compactTime, resolveGroupedRowVisibility, resolveThreadRowRenderOptions, threadRowLayoutSignature,
  ThreadRowRenderOptions, threadSubline, threadTone
} from '../protocol/ThreadRow';
import {
  BatchTriageOutcome, SettledGroupPageResult, ThreadGroupHeading, ThreadGroupIcon, ThreadGroupListEntry,
  ThreadGroupMemberMeta, ThreadGroupSection, ThreadGroupSectionEntry, ThreadGroupSharedProject, ThreadListSectionKind,
  SidebarRowItemId, SidebarRowLayout, ThreadGroup, deriveSettledPageWithGroups,
  flattenThreadGroupPartition, groupThreadsByThreadGroup, layoutThreadGroupSection,
  resolveThreadGroupForKey, threadGroupIconKey, threadGroupIcons, threadGroupPinnable,
  toggleCollapsedGroupId
} from '../protocol/ThreadGroups';
import { stableThreadRowKey } from '../protocol/ThreadListPerf';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { ProjectMonogram } from './ui/ProjectMonogram';
import { ProviderLogo } from './ui/ProviderLogo';
import { SectionHeader } from './ui/SectionHeader';
import { AppButton } from './ui/AppButton';
import { ThreadBatchBar } from './ThreadBatchBar';

interface GroupHeadingPermissions {
  canPin: boolean;
  canSettle: boolean;
  canSnooze: boolean;
  canEdit: boolean;
}

interface BoringFolderListSlot {
  kind: 'folder-header' | 'folder-thread' | 'folder-more';
  key: string;
  folder?: ProjectFolderGroup;
  thread?: ScopedThread;
}

const EMPTY_THREAD_CAPABILITIES: ThreadCapabilities = {
  settlement: false, snooze: false, pinning: false, pinReorder: false,
  activeReorder: false, autoSettleOptOut: false, titleRegeneration: false
};
const EMPTY_SCOPED_THREADS: ScopedThread[] = [];

@Component
export struct ThreadList {
  @Prop @Watch('onShelvesChanged') shelves: ThreadShelfState = {
    pinned: [], active: [], working: [], snoozed: [], settled: [], matches: [],
    workingShelfEnabled: true, workingCount: 0, snoozedCount: 0, settledCount: 0
  };
  @Prop query: string = '';
  @Prop searchHits: Record<string, string> = {};
  @Prop turnable: Record<string, boolean> = {};
  @Prop capabilities: Record<string, ThreadCapabilities> = {};
  @Prop selectedKey: string = '';
  @Prop nowMs: number = Date.now();
  @Prop environmentEntries: EnvironmentEntry[] = [];
  @Prop environmentFilter: string = '';
  @Prop projectFiltered: boolean = false;
  @Prop projectFilterLabel: string = '';
  @Prop loading: boolean = false;
  @Prop workingShelfExpanded: boolean = false;
  @Prop snoozedShelfExpanded: boolean = false;
  @Prop settledShelfExpanded: boolean = true;
  @Prop settledLimit: number = 10;
  /** 搜索框是否展开（由首页标题栏的搜索按钮控制）。有搜索词时总是展开。 */
  @Prop searchOpen: boolean = false;
  /** 列表底部留给悬浮底栏的空间。 */
  @Prop bottomInset: number = 0;
  /** 是否处于横屏/宽屏分栏侧边栏模式。 */
  @Prop splitMode: boolean = false;
  /** 外接键盘当前高亮的会话 key（localId:threadId）。 */
  @Prop keyboardFocusedKey: string = '';
  /** 是否显示外接键盘列表焦点高亮。 */
  @Prop keyboardListActive: boolean = false;
  /** 可选：自定义侧栏会话行布局（来自 SidebarRowLayout）。 */
  @Prop rowLayout: SidebarRowLayout | undefined = undefined;
  /** 可选：按 `${localId}:${threadId}` 或 `${threadId}` 映射的会话分组元数据。 */
  @Prop threadGroups: Record<string, ThreadGroup> = {};
  /** 可选：是否启用会话分组头展示。 */
  @Prop threadGroupsEnabled: boolean = false;
  /** 可选：是否启用按项目文件夹分组（Boring sidebar）。 */
  @Prop boringSidebarEnabled: boolean = false;
  /** 可选：是否启用会话分组配色背景。 */
  @Prop sidebarThreadGroupTint: boolean = false;
  /** 可选：已切换折叠态的会话分组 key（来自 WorkspacePrefs）。 */
  @Prop toggledThreadGroups: string[] = [];
  /** 可选：Boring sidebar 逻辑项目文件夹列表（已按置顶+活跃排序）。 */
  @Prop projectFolderScopes: ProjectGroup[] = [];
  /** 可选：全部逻辑项目分组，用于会话行同仓库组 Favicon 回退。 */
  @Prop projectGroups: ProjectGroup[] = [];
  /** 可选：已折叠的逻辑项目文件夹 key（来自 WorkspacePrefs）。 */
  @Prop collapsedProjectFolders: string[] = [];
  /** 可选：当前已点击「展开其余 N 条」的项目文件夹 key 列表（由首页同步，用于键盘索引对齐）。 */
  @Prop showAllProjectFolders: string[] = [];
  /** 可选：各环境是否具备 orchestration:operate 写权限。 */
  @Prop canOperateByLocalId: Record<string, boolean> = {};
  /** 可选：各环境是否具备 triage（暂缓/完成）权限，未显式提供时回退至 canOperateByLocalId。 */
  @Prop canTriageByLocalId: Record<string, boolean> = {};
  /** 可选：各环境是否开启 threadGroupsEnabled。 */
  @Prop threadGroupEnabledByLocalId: Record<string, boolean> = {};
  /** 可选：新建文件夹会话时优先选中的当前项目引用。 */
  @Prop preferredNewThreadProjectRef: PreferredProjectRefInput | undefined = undefined;
  /** 本地自管理折叠分组 ID 列表（无需在 Index.ets 增加根级 @State）。 */
  @State private collapsedGroups: string[] = [];
  /** 本地自管理多选批量处理模式（无需在 Index.ets 增加根级 @State）。 */
  @State private selectionMode: boolean = false;
  /** 本地自管理已选会话 key 列表（localId:threadId）。 */
  @State private selectedKeys: string[] = [];
  /** 本地批量派发防重入锁。 */
  @State private batchBusy: boolean = false;
  private lastScrollIndex: number = 0;
  listScroller: Scroller = new Scroller();
  searchController: TextInputController = new TextInputController();
  onSelect: (thread: ScopedThread) => void = () => {};
  onScrollPosition: (yOffset: number, firstIndex: number) => void = () => {};
  onAction: (thread: ScopedThread, action: string) => void = () => {};
  onSnooze: (thread: ScopedThread) => void = () => {};
  onMove: (thread: ScopedThread, ordered: ScopedThread[], up: boolean) => void = () => {};
  onFilterEnvironment: () => void = () => {};
  onClearFilters: () => void = () => {};
  onFilterProject: () => void = () => {};
  onSearchFocus: (focused: boolean) => void = () => {};
  onSearch: (value: string) => void = () => {};
  onSearchComposingChange: (composing: boolean) => void = () => {};
  onSearchKeyPreIme: (event: KeyEvent) => boolean = () => false;
  onListKeyEvent: (event: KeyEvent) => boolean = () => false;
  onNewTask: () => void = () => {};
  onSettings: () => void = () => {};
  onAddProject: () => void = () => {};
  onToggleWorking: () => void = () => {};
  onToggleSnoozed: () => void = () => {};
  onToggleSettled: () => void = () => {};
  onShowMoreSettled: () => void = () => {};
  onCloseSearch: () => void = () => {};
  onToggleThreadGroup: (section: ThreadListSectionKind, groupId: string) => void = () => {};
  onGroupAction: (heading: ThreadGroupHeading, action: string) => void = () => {};
  onThreadGroupMenu: (thread: ScopedThread, action: string) => void = () => {};
  onToggleProjectFolder: (folderKey: string) => void = () => {};
  onToggleProjectFolderShowAll: (folderKey: string) => void = () => {};
  onNewThreadInProject: (project: ScopedProject) => void = () => {};
  onBatchSettle: (threads: ScopedThread[]) => Promise<BatchTriageOutcome | undefined> = async (): Promise<BatchTriageOutcome | undefined> => undefined;
  onBatchArchive: (threads: ScopedThread[]) => Promise<BatchTriageOutcome | undefined> = async (): Promise<BatchTriageOutcome | undefined> => undefined;
  onBatchSnooze: (threads: ScopedThread[]) => Promise<BatchTriageOutcome | undefined> = async (): Promise<BatchTriageOutcome | undefined> => undefined;
  onBatchGroup: (threads: ScopedThread[]) => Promise<BatchTriageOutcome | undefined> = async (): Promise<BatchTriageOutcome | undefined> => undefined;

  private threadKey(thread: ScopedThread): string {
    return thread.localId + ':' + thread.id;
  }
  private onShelvesChanged(): void {
    this.pruneSelectedKeys();
  }
  private allKnownThreadsMap(): Map<string, ScopedThread> {
    const map: Map<string, ScopedThread> = new Map();
    const lists: ScopedThread[][] = [
      this.shelves.pinned,
      this.shelves.active,
      this.shelves.working,
      this.shelves.snoozed,
      this.shelves.settled,
      this.shelves.matches
    ];
    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i];
      for (let j = 0; j < list.length; j += 1) {
        const item = list[j];
        const key = this.threadKey(item);
        if (!map.has(key)) map.set(key, item);
      }
    }
    return map;
  }
  private selectableGroupFor(thread: ScopedThread): ThreadGroup | null {
    if (thread.group !== undefined) {
      return thread.group;
    }
    if (this.threadGroupsEnabled) {
      return this.groupFor(thread);
    }
    return null;
  }
  private selectableGroupCollapsed(section: string, groupId: string, toggled: Set<string>): boolean {
    const startsCollapsed = section === 'snoozed' || section === 'settled';
    const key = startsCollapsed ? (section + ':' + groupId) : groupId;
    return toggled.has(key) !== startsCollapsed;
  }
  private appendSelectableGroupedSection(
    items: ScopedThread[],
    section: string,
    toggled: Set<string>,
    append: (rows: ScopedThread[]) => void
  ): void {
    const collapsedIds: Set<string> = new Set();
    const seenIds: Set<string> = new Set();
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const group = this.selectableGroupFor(item);
      if (group !== null && group.id) {
        if (!seenIds.has(group.id)) {
          seenIds.add(group.id);
          if (this.selectableGroupCollapsed(section, group.id, toggled)) {
            collapsedIds.add(group.id);
          }
        }
        if (collapsedIds.has(group.id) && this.threadKey(item) !== this.selectedKey) {
          continue;
        }
      }
      append([item]);
    }
  }
  private selectableSettledRows(): ScopedThread[] {
    const settled = this.shelves.settled;
    const clamped = Math.max(0, this.settledLimit);
    const limited = settled.length > clamped ? settled.slice(0, clamped) : settled.slice();
    if (this.selectedKey) {
      let inPage = false;
      for (let i = 0; i < limited.length; i += 1) {
        if (this.threadKey(limited[i]) === this.selectedKey) {
          inPage = true;
          break;
        }
      }
      if (!inPage) {
        for (let i = 0; i < settled.length; i += 1) {
          if (this.threadKey(settled[i]) === this.selectedKey) {
            limited.push(settled[i]);
            break;
          }
        }
      }
    }
    const byGroup: Map<string, ScopedThread[]> = new Map();
    for (let i = 0; i < limited.length; i += 1) {
      const g = this.selectableGroupFor(limited[i]);
      if (g === null || !g.id) continue;
      const list = byGroup.get(g.id);
      if (list !== undefined) list.push(limited[i]);
      else byGroup.set(g.id, [limited[i]]);
    }
    const visible: ScopedThread[] = [];
    if (byGroup.size === 0) {
      for (let i = 0; i < limited.length; i += 1) visible.push(limited[i]);
    } else {
      for (let i = 0; i < limited.length; i += 1) {
        const item = limited[i];
        const g = this.selectableGroupFor(item);
        if (g === null || !g.id) {
          visible.push(item);
        } else {
          const members = byGroup.get(g.id);
          if (members !== undefined) {
            for (let j = 0; j < members.length; j += 1) visible.push(members[j]);
            byGroup.delete(g.id);
          }
        }
      }
    }
    if (this.settledShelfExpanded) return visible;
    if (!this.selectedKey) return [];
    for (let i = 0; i < visible.length; i += 1) {
      if (this.threadKey(visible[i]) === this.selectedKey) {
        return [visible[i]];
      }
    }
    return [];
  }
  private visibleSelectableThreads(): ScopedThread[] {
    const seen: Set<string> = new Set();
    const out: ScopedThread[] = [];
    const append = (items: ScopedThread[]): void => {
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const key = this.threadKey(item);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(item);
        }
      }
    };
    if (this.query.trim()) {
      append(this.shelves.matches);
      return out;
    }
    const toggled: Set<string> = new Set<string>(this.toggledThreadGroups);
    for (let i = 0; i < this.collapsedGroups.length; i += 1) {
      toggled.add(this.collapsedGroups[i]);
    }
    this.appendSelectableGroupedSection(this.shelves.pinned, 'pinned', toggled, append);
    if (this.boringSidebarEnabled) {
      const collapsedFolders: Set<string> = new Set<string>(this.collapsedProjectFolders);
      const showAllFolders: Set<string> = new Set<string>(this.showAllProjectFolders);
      for (let s = 0; s < this.projectFolderScopes.length; s += 1) {
        const scope = this.projectFolderScopes[s];
        const refKeys: Set<string> = new Set<string>();
        for (let r = 0; r < scope.projectRefs.length; r += 1) {
          const ref = scope.projectRefs[r];
          refKeys.add(ref.localId + ':' + ref.projectId);
        }
        const matched: ScopedThread[] = [];
        for (let t = 0; t < this.shelves.active.length; t += 1) {
          const row = this.shelves.active[t];
          if (refKeys.has(row.localId + ':' + row.projectId)) {
            matched.push(row);
          }
        }
        const isCollapsed = collapsedFolders.has(scope.key);
        const showAll = showAllFolders.has(scope.key);
        if (isCollapsed) {
          for (let m = 0; m < matched.length; m += 1) {
            if (this.threadKey(matched[m]) === this.selectedKey) {
              append([matched[m]]);
              break;
            }
          }
        } else if (showAll || matched.length <= 6) {
          append(matched);
        } else {
          const preview = matched.slice(0, 6);
          append(preview);
          if (this.selectedKey) {
            for (let m = 6; m < matched.length; m += 1) {
              if (this.threadKey(matched[m]) === this.selectedKey) {
                append([matched[m]]);
                break;
              }
            }
          }
        }
      }
    } else {
      this.appendSelectableGroupedSection(this.shelves.active, 'active', toggled, append);
    }
    if (this.shelves.workingCount > 0) {
      if (this.workingShelfExpanded) {
        this.appendSelectableGroupedSection(this.shelves.working, 'working', toggled, append);
      } else {
        append(this.selectedOnly(this.shelves.working));
      }
    }
    if (this.shelves.snoozedCount > 0) {
      if (this.snoozedShelfExpanded) {
        this.appendSelectableGroupedSection(this.shelves.snoozed, 'snoozed', toggled, append);
      } else {
        append(this.selectedOnly(this.shelves.snoozed));
      }
    }
    if (this.shelves.settledCount > 0) {
      const settledRows = this.selectableSettledRows();
      if (this.settledShelfExpanded) {
        this.appendSelectableGroupedSection(settledRows, 'settled', toggled, append);
      } else {
        append(settledRows);
      }
    }
    return out;
  }
  private pruneSelectedKeys(): void {
    if (this.selectedKeys.length === 0) return;
    const known = this.allKnownThreadsMap();
    const next: string[] = [];
    for (let i = 0; i < this.selectedKeys.length; i += 1) {
      const key = this.selectedKeys[i];
      if (known.has(key) && !next.includes(key)) {
        next.push(key);
      }
    }
    if (next.length !== this.selectedKeys.length) {
      this.selectedKeys = next;
    }
  }
  private enterSelectionMode(initialThread?: ScopedThread): void {
    this.selectionMode = true;
    this.pruneSelectedKeys();
    if (initialThread !== undefined) {
      const key = this.threadKey(initialThread);
      if (!this.selectedKeys.includes(key)) {
        this.selectedKeys = this.selectedKeys.concat([key]);
      }
    }
  }
  private exitSelectionMode(): void {
    this.selectionMode = false;
    this.selectedKeys = [];
  }
  private isMultiSelected(thread: ScopedThread): boolean {
    return this.selectionMode && this.selectedKeys.includes(this.threadKey(thread));
  }
  private toggleThreadSelection(thread: ScopedThread): void {
    const key = this.threadKey(thread);
    const next: string[] = [];
    let removed = false;
    for (let i = 0; i < this.selectedKeys.length; i += 1) {
      if (this.selectedKeys[i] === key) {
        removed = true;
      } else {
        next.push(this.selectedKeys[i]);
      }
    }
    if (!removed) next.push(key);
    this.selectedKeys = next;
  }
  private selectAllVisibleThreads(): void {
    const visible = this.visibleSelectableThreads();
    if (visible.length === 0) {
      this.selectedKeys = [];
      return;
    }
    const visibleKeys: string[] = [];
    let allSelected = true;
    for (let i = 0; i < visible.length; i += 1) {
      const key = this.threadKey(visible[i]);
      visibleKeys.push(key);
      if (!this.selectedKeys.includes(key)) {
        allSelected = false;
      }
    }
    this.selectedKeys = allSelected ? [] : visibleKeys;
  }
  private clearThreadSelection(): void {
    this.selectedKeys = [];
  }
  private selectedThreads(): ScopedThread[] {
    const known = this.allKnownThreadsMap();
    const out: ScopedThread[] = [];
    for (let i = 0; i < this.selectedKeys.length; i += 1) {
      const thread = known.get(this.selectedKeys[i]);
      if (thread !== undefined) out.push(thread);
    }
    return out;
  }
  private eligibleBatchTargets(
    kind: 'settle' | 'archive' | 'snooze' | 'group',
    selected: ScopedThread[]
  ): ScopedThread[] {
    if (kind === 'settle') {
      return selected.filter((thread: ScopedThread) =>
        !thread.archivedAt && this.caps(thread).settlement && !threadIsSettled(thread, this.caps(thread)));
    }
    if (kind === 'archive') {
      return selected.filter((thread: ScopedThread) => !thread.archivedAt && threadCanArchive(thread));
    }
    if (kind === 'snooze') {
      return selected.filter((thread: ScopedThread) =>
        !thread.archivedAt && this.caps(thread).snooze && threadCanSnooze(thread, this.nowMs));
    }
    return selected.filter((thread: ScopedThread) => !thread.archivedAt);
  }
  private batchCanSettle(selected: ScopedThread[]): boolean {
    return this.eligibleBatchTargets('settle', selected).length > 0;
  }
  private batchCanArchive(selected: ScopedThread[]): boolean {
    return this.eligibleBatchTargets('archive', selected).length > 0;
  }
  private batchCanSnooze(selected: ScopedThread[]): boolean {
    return this.eligibleBatchTargets('snooze', selected).length > 0;
  }
  private async executeBatchAction(kind: 'settle' | 'archive' | 'snooze' | 'group'): Promise<boolean> {
    if (this.batchBusy) return false;
    this.pruneSelectedKeys();
    const targets = this.eligibleBatchTargets(kind, this.selectedThreads());
    if (targets.length === 0) return false;
    this.batchBusy = true;
    try {
      let outcome: BatchTriageOutcome | undefined = undefined;
      if (kind === 'settle') {
        outcome = await this.onBatchSettle(targets);
      } else if (kind === 'archive') {
        outcome = await this.onBatchArchive(targets);
      } else if (kind === 'snooze') {
        outcome = await this.onBatchSnooze(targets);
      } else {
        outcome = await this.onBatchGroup(targets);
      }
      if (outcome !== undefined) {
        if (!outcome.attempted) {
          return false;
        }
        const succeededSet: Set<string> = new Set(outcome.succeededKeys);
        const remaining: string[] = [];
        for (let i = 0; i < this.selectedKeys.length; i += 1) {
          const key = this.selectedKeys[i];
          if (!succeededSet.has(key)) remaining.push(key);
        }
        if (outcome.failedKeys.length > 0) {
          this.selectedKeys = remaining.length > 0 ? remaining : outcome.failedKeys.slice();
          this.selectionMode = true;
          return false;
        }
        if (outcome.succeededKeys.length === 0) {
          return false;
        }
        if (remaining.length > 0) {
          this.selectedKeys = remaining;
          this.selectionMode = true;
          return true;
        }
      }
      this.exitSelectionMode();
      return true;
    } catch (_) {
      return false;
    } finally {
      this.batchBusy = false;
    }
  }
  private groupFor(thread: ScopedThread): ThreadGroup | null {
    return resolveThreadGroupForKey(this.threadKey(thread), thread.id, this.threadGroups, null);
  }
  private toggleGroupCollapsed(groupId: string): void {
    this.collapsedGroups = toggleCollapsedGroupId(this.collapsedGroups, groupId);
  }
  private groupedActiveEntries(): ThreadGroupListEntry<ScopedThread>[] {
    const partition = groupThreadsByThreadGroup<ScopedThread>(this.shelves.active, this.collapsedGroups, this.threadGroups);
    return flattenThreadGroupPartition<ScopedThread>(partition);
  }
  private hasGroupedActiveThreads(): boolean {
    if (!this.threadGroupsEnabled || this.shelves.active.length === 0) return false;
    for (let i = 0; i < this.shelves.active.length; i += 1) {
      if (this.groupFor(this.shelves.active[i]) !== null) return true;
    }
    return false;
  }
  private groupIconView(icon: ThreadGroupIcon | undefined): ProjectIconView | undefined {
    if (icon === undefined) return undefined;
    return {
      kind: icon.kind,
      name: icon.name || '',
      color: icon.color || '',
      emoji: icon.emoji || '',
      text: icon.text || ''
    };
  }
  private renderOptionsFor(thread: ScopedThread, status: string): ThreadRowRenderOptions {
    return resolveThreadRowRenderOptions(this.rowLayout, {
      label: thread.label,
      projectLabel: thread.projectLabel,
      environmentLabel: thread.environmentLabel,
      branch: thread.branch,
      status,
      timeLabel: this.rowTime(thread),
      lastError: thread.lastError,
      providerInstanceId: thread.providerInstanceId,
      model: thread.model,
      pinned: !!thread.pinnedAt,
      group: this.groupFor(thread)
    });
  }
  private rowExtraKeySuffix(thread: ScopedThread): string {
    const layoutSig = threadRowLayoutSignature(this.rowLayout);
    const group = this.threadGroupsEnabled ? this.groupFor(thread) : null;
    if (!this.selectionMode && !layoutSig && group === null) return '';
    const multiBit = this.selectionMode ? (this.isMultiSelected(thread) ? 'M1' : 'M0') : '';
    const groupSig = group !== null ? group.id + ':' + group.name + ':' + threadGroupIconKey(group.icon) : '';
    return '\u001e' + multiBit + '\u001e' + layoutSig + '\u001e' + groupSig + '\u001e' + (thread.branch || '');
  }

  private isSelected(thread: ScopedThread): boolean {
    return this.selectedKey === thread.localId + ':' + thread.id;
  }
  private isKeyboardFocused(thread: ScopedThread): boolean {
    return this.keyboardListActive && this.keyboardFocusedKey === thread.localId + ':' + thread.id;
  }
  private caps(thread: ScopedThread): ThreadCapabilities {
    return this.capabilities[thread.localId] || EMPTY_THREAD_CAPABILITIES;
  }
  private activeReorderDisabled(): boolean {
    return this.shelves.workingShelfEnabled || this.boringSidebarEnabled;
  }
  private canReorderThread(thread: ScopedThread): boolean {
    const caps = this.caps(thread);
    return thread.pinnedAt ? caps.pinReorder : !this.activeReorderDisabled() && caps.activeReorder;
  }
  private shift(thread: ScopedThread, up: boolean): void {
    if (!this.canMove(thread, up)) return;
    const ordered = thread.pinnedAt ? this.shelves.pinned : this.shelves.active;
    this.onMove(thread, ordered, up);
  }
  private canMove(thread: ScopedThread, up: boolean): boolean {
    if (!this.canReorderThread(thread)) return false;
    const ordered = thread.pinnedAt ? this.shelves.pinned : this.shelves.active;
    const index = ordered.findIndex((item: ScopedThread) => item.localId === thread.localId && item.id === thread.id);
    if (up ? index <= 0 : index < 0 || index >= ordered.length - 1) return false;
    return !!thread.pinnedAt || canMoveBeforeActiveNeighbor(ordered, up ? index - 1 : index + 2);
  }
  private isSettled(thread: ScopedThread): boolean {
    return threadIsSettled(thread, this.caps(thread));
  }
  private isSnoozed(thread: ScopedThread): boolean {
    return this.caps(thread).snooze && effectiveSnoozed(thread, this.nowMs);
  }
  private isSlimRow(thread: ScopedThread): boolean {
    return this.isSnoozed(thread) || this.isSettled(thread);
  }
  private cardOpacityForStatus(status: string, selected: boolean): number {
    return (!selected && (status === '运行中' || status === '等待')) ? 0.72 : 1;
  }
  private isProminentRow(thread: ScopedThread, status: string, selected: boolean): boolean {
    if (selected) return true;
    if (this.isSlimRow(thread)) return false;
    return status === '已回复' || status === '等待批准' || status === '等待回答' ||
      status === '访客消息' || status === '失败' || status === '用量受限';
  }
  private rowTitleWeight(thread: ScopedThread, status: string, selected: boolean): number {
    return this.isProminentRow(thread, status, selected) ? Weight.medium : Weight.regular;
  }
  private memberBodyId(thread: ScopedThread): string {
    return 'gm_body_' + thread.localId + '_' + thread.id;
  }
  private settledMeta(thread: ScopedThread): string {
    const time = this.rowTime(thread);
    if (this.query.trim()) return time ? '已完成 · ' + time : '已完成';
    return time || '已完成';
  }
  private rowKey(thread: ScopedThread): string {
    const caps = this.caps(thread);
    const settled = threadIsSettled(thread, caps);
    const snoozed = caps.snooze && effectiveSnoozed(thread, this.nowMs);
    const selected = this.isSelected(thread);
    return stableThreadRowKey(thread, {
      slim: snoozed || settled,
      selected,
      keyboardFocused: this.isKeyboardFocused(thread),
      hasQuery: this.query.trim().length > 0,
      status: threadStatus(thread, this.nowMs),
      snippet: this.searchSnippet(thread),
      snoozed,
      settled,
      splitMode: this.splitMode
    }) + this.rowExtraKeySuffix(thread);
  }
  private selectedOnly(items: ScopedThread[]): ScopedThread[] {
    if (!this.selectedKey || items.length === 0) return EMPTY_SCOPED_THREADS;
    for (let i = 0; i < items.length; i++) {
      const thread = items[i];
      if (this.selectedKey === thread.localId + ':' + thread.id) {
        return [thread];
      }
    }
    return EMPTY_SCOPED_THREADS;
  }
  private hasErrorSubline(status: string, lastError: string): boolean {
    if (!lastError || (status !== '失败' && status !== '用量受限')) return false;
    return lastError.trim().length > 0;
  }
  private rowTime(thread: ScopedThread): string {
    if (this.isSettled(thread)) return compactTime(thread.settledAt || thread.updatedAt, this.nowMs);
    if (thread.snoozedUntil) return snoozeWakeLabel(thread, this.nowMs);
    return compactTime(thread.latestUserMessageAt || thread.updatedAt || thread.createdAt, this.nowMs);
  }
  private searchSnippet(thread: ScopedThread): string {
    return this.searchHits[thread.localId + ':' + thread.id] || '';
  }

  private filterLabel(): string {
    const parts: string[] = [];
    if (this.environmentFilter) {
      parts.push(this.environmentEntries.find((entry: EnvironmentEntry) => entry.localId === this.environmentFilter)?.label || '环境');
    }
    if (this.projectFiltered) parts.push(this.projectFilterLabel || '项目');
    return parts.join(' · ');
  }

  private statusIcon(status: string): Resource {
    const tone = threadTone(status);
    if (tone === 'run') return $r('app.media.status_run');
    if (tone === 'done') return $r('app.media.status_done');
    if (tone === 'wait') return $r('app.media.status_wait');
    if (tone === 'danger') return $r('app.media.status_danger');
    return $r('app.media.status_neutral');
  }

  private statusColor(status: string): ResourceColor {
    const tone = threadTone(status);
    if (tone === 'run') return $r('app.color.primary_text');
    if (tone === 'done') return $r('app.color.success');
    if (tone === 'wait') return $r('app.color.warning');
    if (tone === 'danger') return $r('app.color.danger');
    return $r('app.color.muted');
  }

  private groupAccentFg(color: string): ResourceColor {
    switch (color) {
      case 'red': return $r('app.color.proj_icon_red_fg');
      case 'orange': return $r('app.color.proj_icon_orange_fg');
      case 'amber': return $r('app.color.proj_icon_amber_fg');
      case 'yellow': return $r('app.color.proj_icon_yellow_fg');
      case 'lime': return $r('app.color.proj_icon_lime_fg');
      case 'green': return $r('app.color.proj_icon_green_fg');
      case 'emerald': return $r('app.color.proj_icon_emerald_fg');
      case 'teal': return $r('app.color.proj_icon_teal_fg');
      case 'cyan': return $r('app.color.proj_icon_cyan_fg');
      case 'sky': return $r('app.color.proj_icon_sky_fg');
      case 'indigo': return $r('app.color.proj_icon_indigo_fg');
      case 'violet': return $r('app.color.proj_icon_violet_fg');
      case 'purple': return $r('app.color.proj_icon_purple_fg');
      case 'fuchsia': return $r('app.color.proj_icon_fuchsia_fg');
      case 'pink': return $r('app.color.proj_icon_pink_fg');
      case 'rose': return $r('app.color.proj_icon_rose_fg');
      case 'gray': return $r('app.color.proj_icon_gray_fg');
      default: return $r('app.color.proj_icon_blue_fg');
    }
  }

  private groupAccentBg(color: string): ResourceColor {
    switch (color) {
      case 'red': return $r('app.color.proj_icon_red_bg');
      case 'orange': return $r('app.color.proj_icon_orange_bg');
      case 'amber': return $r('app.color.proj_icon_amber_bg');
      case 'yellow': return $r('app.color.proj_icon_yellow_bg');
      case 'lime': return $r('app.color.proj_icon_lime_bg');
      case 'green': return $r('app.color.proj_icon_green_bg');
      case 'emerald': return $r('app.color.proj_icon_emerald_bg');
      case 'teal': return $r('app.color.proj_icon_teal_bg');
      case 'cyan': return $r('app.color.proj_icon_cyan_bg');
      case 'sky': return $r('app.color.proj_icon_sky_bg');
      case 'indigo': return $r('app.color.proj_icon_indigo_bg');
      case 'violet': return $r('app.color.proj_icon_violet_bg');
      case 'purple': return $r('app.color.proj_icon_purple_bg');
      case 'fuchsia': return $r('app.color.proj_icon_fuchsia_bg');
      case 'pink': return $r('app.color.proj_icon_pink_bg');
      case 'rose': return $r('app.color.proj_icon_rose_bg');
      case 'gray': return $r('app.color.proj_icon_gray_bg');
      default: return $r('app.color.proj_icon_blue_bg');
    }
  }

  private handleRowClick(thread: ScopedThread): void {
    if (this.selectionMode) {
      this.toggleThreadSelection(thread);
      return;
    }
    this.onSelect(thread);
  }

  @Builder
  header() {
    Column({ space: Space.xs }) {
      if (this.searchOpen || this.query) {
        Row() {
          Image($r('app.media.ui_search')).width(18).height(18).margin({ left: Space.sm }).accessibilityLevel('no')
          TextInput({ placeholder: '搜索会话、项目或消息', text: this.query, controller: this.searchController })
            .constraintSize({ minHeight: 40 }).layoutWeight(1).fontSize(FontSize.body).backgroundColor(Color.Transparent)
            .fontColor($r('app.color.ink')).placeholderColor($r('app.color.placeholder')).padding({ left: 6, right: Space.xs })
            .onChange((value: string, preview?: PreviewText) => {
              this.onSearchComposingChange(!!(preview?.value));
              this.onSearch(value);
            }).accessibilityText('搜索会话').id('thread-search')
            .onFocus(() => this.onSearchFocus(true))
            .onBlur(() => { this.onSearchComposingChange(false); this.onSearchFocus(false); })
            .onKeyPreIme((event: KeyEvent): boolean => this.onSearchKeyPreIme(event))
          Button({ type: ButtonType.Normal }) {
            Text(this.query ? '清除' : '取消').fontSize(FontSize.callout).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
          }.constraintSize({ minHeight: 40 }).padding({ left: Space.sm, right: Space.sm }).backgroundColor(Color.Transparent)
            .accessibilityText(this.query ? '清除搜索' : '关闭搜索')
            .onClick(() => { if (this.query) this.onSearch(''); else this.onCloseSearch(); })
        }.width('100%').backgroundColor($r('app.color.control')).borderRadius(Radius.button)
      }
      if (this.environmentFilter || this.projectFiltered) {
        Row({ space: Space.xs }) {
          Image($r('app.media.ui_filter')).width(14).height(14).opacity(0.7).accessibilityLevel('no')
          Text(this.filterLabel()).fontSize(FontSize.callout).fontColor($r('app.color.ink')).layoutWeight(1)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Button({ type: ButtonType.Normal }) {
            Text('清除').fontSize(FontSize.callout).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
          }.constraintSize({ minHeight: 32 }).padding({ left: Space.xs, right: Space.xs }).backgroundColor(Color.Transparent)
            .accessibilityText('清除筛选').onClick(this.onClearFilters)
        }.width('100%').padding({ left: Space.sm, right: Space.xxs }).constraintSize({ minHeight: 40 })
          .backgroundColor($r('app.color.control')).borderRadius(Radius.button)
          .accessibilityText('筛选：' + this.filterLabel()).onClick(this.onFilterEnvironment)
      }
    }.width('100%').padding({ left: Space.md, right: Space.md, top: this.selectionMode ? Space.xxs : Space.sm, bottom: Space.xxs })
  }

  @Builder
  sectionHeader(title: string, count: number, expanded: boolean, kind: string) {
    Column() {
      SectionHeader({ title: title + ' (' + count + ')',
        collapsible: true, collapsed: !expanded,
        onToggle: () => {
          if (kind === 'working') this.onToggleWorking();
          else if (kind === 'snoozed') this.onToggleSnoozed();
          else if (kind === 'settled') this.onToggleSettled();
        } })
    }.padding({ left: Space.sm, right: Space.sm, top: Space.xxs })
  }

  private allGroupIconsMap(): Map<string, ThreadGroupIcon> {
    const combined: ScopedThread[] = [];
    const lists: ScopedThread[][] = [
      this.shelves.pinned,
      this.shelves.active,
      this.shelves.working,
      this.shelves.snoozed,
      this.shelves.settled
    ];
    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i];
      for (let j = 0; j < list.length; j += 1) {
        combined.push(list[j]);
      }
    }
    return threadGroupIcons<ScopedThread>(combined);
  }

  private sectionGroupEntries(
    section: ThreadListSectionKind,
    threads: ScopedThread[],
    loaded?: ScopedThread[]
  ): ThreadGroupSectionEntry<ScopedThread>[] {
    if (threads.length === 0) return [];
    return layoutThreadGroupSection<ScopedThread>({
      threads,
      loaded,
      section,
      toggledGroupKeys: this.toggledThreadGroups,
      selectedKey: this.selectedKey,
      groupIcons: this.allGroupIconsMap(),
      resolveDot: (members: ScopedThread[]): ProjectFolderDot => resolveProjectFolderDot(members, this.nowMs)
    });
  }

  private settledPageResult(): SettledGroupPageResult<ScopedThread> {
    return deriveSettledPageWithGroups<ScopedThread>(
      this.shelves.settled,
      this.settledLimit,
      this.selectedKey,
      this.settledShelfExpanded
    );
  }

  private boringFolders(): ProjectFolderGroup[] {
    if (!this.boringSidebarEnabled) return [];
    return buildProjectFolderSections({
      scopes: this.projectFolderScopes,
      activeThreads: this.shelves.active,
      collapsedKeys: this.collapsedProjectFolders,
      showAllKeys: this.showAllProjectFolders,
      selectedKey: this.selectedKey,
      filterActive: this.projectFiltered,
      nowMs: this.nowMs
    });
  }

  private boringFolderSlots(): BoringFolderListSlot[] {
    const folders = this.boringFolders();
    const out: BoringFolderListSlot[] = [];
    for (let i = 0; i < folders.length; i += 1) {
      const folder = folders[i];
      out.push({
        kind: 'folder-header',
        key: this.folderHeaderKey(folder),
        folder
      });
      for (let j = 0; j < folder.visibleThreads.length; j += 1) {
        const thread = folder.visibleThreads[j];
        out.push({
          kind: 'folder-thread',
          key: this.folderRowKey(thread),
          thread
        });
      }
      if ((!folder.collapsed && folder.hiddenCount > 0) || folder.canShowLess) {
        out.push({
          kind: 'folder-more',
          key: 'fm:' + folder.scope.key + ':' + String(folder.hiddenCount) + ':' + (folder.canShowLess ? '1' : '0'),
          folder
        });
      }
    }
    return out;
  }

  private folderDotColor(dot: ProjectFolderDot): ResourceColor {
    if (dot === 'attention') return $r('app.color.warning');
    if (dot === 'failed') return $r('app.color.danger');
    if (dot === 'working') return $r('app.color.primary_text');
    if (dot === 'unread') return $r('app.color.success');
    return Color.Transparent;
  }

  private groupTintBg(color: string): ResourceColor {
    switch (color) {
      case 'red': return $r('app.color.thread_group_tint_red');
      case 'orange': return $r('app.color.thread_group_tint_orange');
      case 'amber': return $r('app.color.thread_group_tint_amber');
      case 'yellow': return $r('app.color.thread_group_tint_yellow');
      case 'lime': return $r('app.color.thread_group_tint_lime');
      case 'green': return $r('app.color.thread_group_tint_green');
      case 'emerald': return $r('app.color.thread_group_tint_emerald');
      case 'teal': return $r('app.color.thread_group_tint_teal');
      case 'cyan': return $r('app.color.thread_group_tint_cyan');
      case 'sky': return $r('app.color.thread_group_tint_sky');
      case 'indigo': return $r('app.color.thread_group_tint_indigo');
      case 'violet': return $r('app.color.thread_group_tint_violet');
      case 'purple': return $r('app.color.thread_group_tint_purple');
      case 'fuchsia': return $r('app.color.thread_group_tint_fuchsia');
      case 'pink': return $r('app.color.thread_group_tint_pink');
      case 'rose': return $r('app.color.thread_group_tint_rose');
      case 'gray': return $r('app.color.thread_group_tint_gray');
      default: return $r('app.color.thread_group_tint_blue');
    }
  }

  private sharedWakeText(iso: string): string {
    if (!iso) return '';
    const wake = Date.parse(iso);
    if (!Number.isFinite(wake) || wake <= this.nowMs) return '';
    const minutes = Math.max(1, Math.floor(wake / 60000) - Math.floor(this.nowMs / 60000));
    if (minutes < 60) return minutes + ' 分钟';
    if (minutes < 1440) return Math.ceil(minutes / 60) + ' 小时';
    return Math.ceil(minutes / 1440) + ' 天';
  }

  private envThreadGroupsEnabled(localId: string): boolean {
    const explicit = this.threadGroupEnabledByLocalId[localId];
    if (explicit !== undefined) return explicit === true;
    const c = this.capabilities[localId];
    return c !== undefined && c.threadGroups === true;
  }

  private envCanTriage(localId: string): boolean {
    const explicit = this.canTriageByLocalId[localId];
    if (explicit !== undefined) return explicit === true;
    return this.canOperateByLocalId[localId] !== false;
  }

  private canGroupThread(thread: ScopedThread): boolean {
    if (thread.archivedAt) return false;
    if (!this.envThreadGroupsEnabled(thread.localId)) return false;
    return this.canOperateByLocalId[thread.localId] !== false;
  }

  private effectiveGroupFor(thread: ScopedThread): ThreadGroup | null {
    if (thread.group !== undefined && thread.group !== null) return thread.group;
    return this.groupFor(thread);
  }

  private groupHeadingPerms(heading: ThreadGroupHeading): GroupHeadingPermissions {
    if (heading.localIds.length === 0) {
      return { canPin: false, canSettle: false, canSnooze: false, canEdit: false };
    }
    let canPin = threadGroupPinnable(heading.section);
    let canSettle = true;
    let canSnooze = true;
    let canEdit = true;
    for (let i = 0; i < heading.localIds.length; i += 1) {
      const localId = heading.localIds[i];
      const op = this.canOperateByLocalId[localId] !== false;
      const triage = this.envCanTriage(localId);
      const c = this.capabilities[localId] || EMPTY_THREAD_CAPABILITIES;
      const tg = this.envThreadGroupsEnabled(localId);
      if (!op || !c.pinning) canPin = false;
      if (!triage || !c.settlement) canSettle = false;
      if (!triage || !c.snooze) canSnooze = false;
      if (!op || !tg) canEdit = false;
    }
    return { canPin, canSettle, canSnooze, canEdit };
  }

  private sharedProjectIconView(project: ThreadGroupSharedProject | undefined): ProjectIconView | undefined {
    if (project === undefined || project.icon === undefined) return undefined;
    return {
      kind: project.icon.kind,
      name: project.icon.name,
      color: project.icon.color,
      emoji: project.icon.emoji,
      text: project.icon.text
    };
  }

  private threadFaviconFallbacks(thread: ScopedThread): ProjectFaviconRef[] {
    const groups = this.projectGroups.length > 0 ? this.projectGroups : this.projectFolderScopes;
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i];
      for (let j = 0; j < group.projects.length; j += 1) {
        const proj = group.projects[j];
        if (proj.localId === thread.localId && proj.id === thread.projectId) {
          return groupProjectFaviconTargets(group);
        }
      }
    }
    return [];
  }

  private sharedProjectFaviconFallbacks(project: ThreadGroupSharedProject | undefined): ProjectFaviconRef[] {
    if (project === undefined || !project.id) return [];
    const groups = this.projectGroups.length > 0 ? this.projectGroups : this.projectFolderScopes;
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i];
      for (let j = 0; j < group.projects.length; j += 1) {
        const proj = group.projects[j];
        if (proj.id === project.id && (!project.localId || proj.localId === project.localId)) {
          return groupProjectFaviconTargets(group);
        }
      }
    }
    return [];
  }

  private headingHasSharedMeta(heading: ThreadGroupHeading): boolean {
    return heading.sharedProject !== undefined ||
      !!heading.sharedEnvironmentLabel ||
      heading.sharedProvider !== undefined;
  }

  private headingMetaId(heading: ThreadGroupHeading): string {
    return 'gh_meta_' + heading.section + '_' + heading.group.id;
  }

  private groupHeadingA11y(heading: ThreadGroupHeading): string {
    const parts: string[] = [heading.group.name];
    if (heading.sharedProject !== undefined && heading.sharedProject.label) {
      parts.push(heading.sharedProject.label);
    }
    if (heading.sharedEnvironmentLabel) {
      parts.push(heading.sharedEnvironmentLabel);
    }
    parts.push(String(heading.count) + (heading.partial ? '+' : '') + ' 个会话');
    parts.push(heading.collapsed ? '已折叠' : '已展开');
    return parts.join('，');
  }

  private groupHeadingRowKey(heading: ThreadGroupHeading): string {
    const sp = heading.sharedProject;
    const spKey = sp !== undefined
      ? (sp.id + ':' + sp.label + ':' + (sp.workspaceRoot || '') + ':' + (sp.faviconPath || '') + ':' +
        (sp.icon !== undefined ? (sp.icon.kind + ':' + sp.icon.name + ':' + sp.icon.color + ':' + sp.icon.emoji + ':' + sp.icon.text) : ''))
      : '';
    const spr = heading.sharedProvider;
    const sprKey = spr !== undefined ? (spr.providerInstanceId + ':' + spr.model) : '';
    return heading.key +
      '\u001d' + heading.group.name +
      '\u001d' + threadGroupIconKey(heading.group.icon) +
      '\u001d' + String(heading.count) + (heading.partial ? '+' : '') +
      '\u001d' + (heading.collapsed ? 'C1' : 'C0') +
      '\u001d' + (heading.active ? 'A1' : 'A0') +
      '\u001d' + (heading.dot || '') +
      '\u001d' + (heading.sharedWakeAt ? this.sharedWakeText(heading.sharedWakeAt) : '') +
      '\u001d' + String(heading.pullRequestCount) +
      '\u001d' + heading.tintColor +
      '\u001d' + (this.sidebarThreadGroupTint ? 'T1' : 'T0') +
      '\u001d' + spKey +
      '\u001d' + (heading.sharedEnvironmentLabel || '') +
      '\u001d' + sprKey +
      '\u001d' + heading.localIds.join(',') +
      '\u001d' + heading.threadKeys.join(',');
  }

  private groupedMemberRowKey(thread: ScopedThread, meta: ThreadGroupMemberMeta): string {
    const d = meta.differences;
    const diffBits = (d.environment ? '1' : '0') + (d.project ? '1' : '0') +
      (d.model ? '1' : '0') + (d.pullRequest ? '1' : '0') + (d.multiline ? '1' : '0');
    const prCount = thread.pullRequestKeys ? thread.pullRequestKeys.length : 0;
    return this.rowKey(thread) +
      '\u001dG:' + meta.groupId +
      '\u001d' + (meta.groupEnd ? 'E1' : 'E0') +
      '\u001d' + (meta.groupActive ? 'A1' : 'A0') +
      '\u001d' + meta.tintColor +
      '\u001d' + (this.sidebarThreadGroupTint ? 'T1' : 'T0') +
      '\u001d' + (meta.suppressWakeLabel ? 'W1' : 'W0') +
      '\u001d' + diffBits + ':' + String(prCount);
  }

  private folderHeaderKey(folder: ProjectFolderGroup): string {
    const icon = groupProjectIcon(folder.scope);
    const iconSig = icon ? (icon.kind + ':' + icon.name + ':' + icon.color + ':' + icon.emoji + ':' + icon.text) : '';
    const faviconSig = projectFaviconTargetsSignature(groupProjectFaviconTargets(folder.scope));
    const newTarget = this.newThreadProjectForFolder(folder);
    return 'fh:' + folder.scope.key +
      '\u001d' + folder.scope.label +
      '\u001d' + iconSig +
      '\u001d' + faviconSig +
      '\u001d' + (folder.collapsed ? 'C1' : 'C0') +
      '\u001d' + String(folder.hiddenCount) +
      '\u001d' + String(folder.threads.length) +
      '\u001d' + (folder.dot || '') +
      '\u001d' + (newTarget ? newTarget.localId + ':' + newTarget.id : '');
  }

  private folderRowKey(thread: ScopedThread): string {
    return this.rowKey(thread) + '\u001dF';
  }

  private newThreadProjectForFolder(folder: ProjectFolderGroup): ScopedProject | undefined {
    return resolveProjectFolderNewThreadProject({
      scope: folder.scope,
      preferredProjectRef: this.preferredNewThreadProjectRef,
      canOperate: (localId: string): boolean => this.canOperateByLocalId[localId] !== false
    });
  }

  private sectionEntryKey(entry: ThreadGroupSectionEntry<ScopedThread>): string {
    if (entry.kind === 'group-header' && entry.heading !== undefined) {
      return this.groupHeadingRowKey(entry.heading);
    }
    if (entry.thread !== undefined && entry.memberMeta !== undefined) {
      return this.groupedMemberRowKey(entry.thread, entry.memberMeta);
    }
    if (entry.thread !== undefined) {
      return this.rowKey(entry.thread);
    }
    return entry.key;
  }

  @Builder
  groupMenu(heading: ThreadGroupHeading) {
    Menu() {
      if (this.groupHeadingPerms(heading).canPin) {
        MenuItem({ content: heading.section === 'pinned' ? '取消固定分组' : '固定分组' })
          .onClick(() => this.onGroupAction(heading, heading.section === 'pinned' ? 'unpin' : 'pin'))
      }
      if (this.groupHeadingPerms(heading).canSettle) {
        MenuItem({ content: heading.section === 'settled' ? '重新打开分组' : '标记整组已完成' })
          .onClick(() => this.onGroupAction(heading, heading.section === 'settled' ? 'unsettle' : 'settle'))
      }
      if (this.groupHeadingPerms(heading).canSnooze) {
        MenuItem({ content: heading.section === 'snoozed' ? '唤醒整组' : '暂缓整组…' })
          .onClick(() => this.onGroupAction(heading, heading.section === 'snoozed' ? 'wake' : 'snooze'))
      }
      if (this.groupHeadingPerms(heading).canEdit) {
        MenuItem({ content: '编辑分组…' })
          .onClick(() => this.onGroupAction(heading, 'edit'))
        MenuItem({ content: '解散分组' })
          .contentFontColor($r('app.color.danger'))
          .onClick(() => this.onGroupAction(heading, 'ungroup'))
      }
    }
  }

  @Builder
  groupHeadingRow(heading: ThreadGroupHeading) {
    Column({ space: 0 }) {
      Column({ space: 0 }) {
        Row({ space: Space.xs }) {
          Row() {
            Image($r('app.media.ui_chevron_down'))
              .width(12)
              .height(12)
              .opacity(0.6)
              .rotate({ angle: heading.collapsed ? -90 : 0 })
              .accessibilityLevel('no')
          }
          .width(Sizes.monogram)
          .height(22)
          .justifyContent(FlexAlign.Start)
          .alignItems(VerticalAlign.Center)
          .flexShrink(0)

          if (heading.group.icon !== undefined && heading.group.icon.kind === 'emoji' && heading.group.icon.emoji) {
            Row() {
              Text(heading.group.icon.emoji || '')
                .fontSize(13)
                .maxLines(1)
                .accessibilityLevel('no')
            }
            .width(18)
            .height(18)
            .justifyContent(FlexAlign.Center)
            .alignItems(VerticalAlign.Center)
            .flexShrink(0)
          } else if (heading.group.icon !== undefined && heading.group.icon.kind === 'lucide') {
            ProjectMonogram({
              projectId: heading.group.id,
              name: heading.group.name,
              icon: this.groupIconView(heading.group.icon),
              boxSize: 18
            })
          } else if (heading.group.icon !== undefined && heading.group.icon.kind === 'monogram' && heading.group.icon.text) {
            Row() {
              Text(heading.group.icon.text || '')
                .fontSize(9)
                .fontWeight(Weight.bold)
                .fontColor(this.groupAccentFg(heading.group.icon.color || 'blue'))
                .maxLines(1)
                .accessibilityLevel('no')
            }
            .width(18)
            .height(18)
            .borderRadius(Radius.badge)
            .backgroundColor(this.groupAccentBg(heading.group.icon.color || 'blue'))
            .justifyContent(FlexAlign.Center)
            .alignItems(VerticalAlign.Center)
            .flexShrink(0)
          }

          Text(heading.group.name)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontWeight(Weight.medium)
            .fontColor(heading.active ? $r('app.color.ink') : $r('app.color.muted'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)

          Row({ space: 4 }) {
            if (heading.collapsed && heading.dot !== null) {
              Row()
                .width(6)
                .height(6)
                .borderRadius(Radius.full)
                .backgroundColor(this.folderDotColor(heading.dot))
                .flexShrink(0)
                .accessibilityLevel('no')
            }
            if (heading.sharedWakeAt && this.sharedWakeText(heading.sharedWakeAt)) {
              Row({ space: 3 }) {
                Image($r('app.media.ui_clock')).width(11).height(11).opacity(0.6).accessibilityLevel('no')
                Text(this.sharedWakeText(heading.sharedWakeAt))
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted'))
                  .maxLines(1)
              }.alignItems(VerticalAlign.Center).flexShrink(0)
            }
            if (heading.pullRequestCount > 0) {
              Row({ space: 2 }) {
                Image($r('app.media.ui_tab_pulls')).width(11).height(11).opacity(0.6).accessibilityLevel('no')
                Text(String(heading.pullRequestCount) + (heading.partial ? '+' : ''))
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted'))
                  .maxLines(1)
              }.alignItems(VerticalAlign.Center).flexShrink(0)
            }
            Text(String(heading.count) + (heading.partial ? '+' : ''))
              .fontSize(FontSize.caption)
              .fontWeight(Weight.regular)
              .fontColor($r('app.color.muted'))
              .opacity(0.85)
              .maxLines(1)
            Row() {
              Image($r('app.media.ui_more')).width(15).height(15).opacity(0.68).accessibilityLevel('no')
            }
            .width(24)
            .height(26)
            .borderRadius(Radius.button)
            .justifyContent(FlexAlign.Center)
            .alignItems(VerticalAlign.Center)
            .accessibilityText(heading.group.name + ' 分组操作')
            .bindMenu(this.groupMenu(heading))
          }
          .alignItems(VerticalAlign.Center)
          .flexShrink(0)
        }
        .width('100%')
        .constraintSize({ minHeight: this.headingHasSharedMeta(heading) ? 28 : 34 })
        .padding({
          left: Space.sm,
          right: Space.sm - 5,
          top: 6,
          bottom: this.headingHasSharedMeta(heading) ? 2 : 3
        })
        .alignItems(VerticalAlign.Center)

        if (this.headingHasSharedMeta(heading)) {
          RelativeContainer() {
            Row({ space: Space.xs }) {
              Row({ space: 5 }) {
                if (heading.sharedProject !== undefined) {
                  ProjectMonogram({
                    projectId: heading.sharedProject.id,
                    name: heading.sharedProject.label,
                    icon: this.sharedProjectIconView(heading.sharedProject),
                    localId: heading.sharedProject.localId || '',
                    environmentId: heading.sharedProject.environmentId || '',
                    workspaceRoot: heading.sharedProject.workspaceRoot || '',
                    faviconPath: heading.sharedProject.faviconPath || '',
                    fallbackTargets: this.sharedProjectFaviconFallbacks(heading.sharedProject),
                    boxSize: 16
                  })
                  Text(heading.sharedProject.label)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .constraintSize({ maxWidth: 140 })
                    .flexShrink(1)
                }
                if (heading.sharedProject !== undefined && heading.sharedEnvironmentLabel) {
                  Text('·')
                    .fontSize(FontSize.caption)
                    .fontColor($r('app.color.dot_separator'))
                    .flexShrink(0)
                    .accessibilityLevel('no')
                }
                if (heading.sharedEnvironmentLabel) {
                  Row({ space: 3 }) {
                    Image($r('app.media.ui_env_desktop'))
                      .width(11)
                      .height(11)
                      .opacity(0.6)
                      .accessibilityLevel('no')
                    Text(heading.sharedEnvironmentLabel)
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .flexShrink(1)
                  }
                  .alignItems(VerticalAlign.Center)
                  .flexShrink(1)
                }
              }
              .layoutWeight(1)
              .alignItems(VerticalAlign.Center)

              if (heading.sharedProvider !== undefined) {
                Row() {
                  ProviderLogo({
                    driver: heading.sharedProvider.providerInstanceId,
                    model: heading.sharedProvider.model,
                    logoSize: 13
                  })
                }
                .opacity(0.72)
                .flexShrink(0)
              }
            }
            .id(this.headingMetaId(heading))
            .width('100%')
            .padding({
              left: Space.sm + Sizes.monogram + Space.xs,
              right: Space.sm,
              top: 1,
              bottom: 5
            })
            .alignItems(VerticalAlign.Center)

            if (!heading.collapsed || heading.active) {
              Column()
                .width(1)
                .backgroundColor($r('app.color.ink'))
                .alignRules({
                  top: { anchor: this.headingMetaId(heading), align: VerticalAlign.Top },
                  bottom: { anchor: this.headingMetaId(heading), align: VerticalAlign.Bottom },
                  left: { anchor: this.headingMetaId(heading), align: HorizontalAlign.Start }
                })
                .margin({ left: Space.sm + 5.5, top: 2 })
                .opacity(heading.active ? 0.40 : 0.20)
                .hitTestBehavior(HitTestMode.None)
                .accessibilityLevel('no')
            }
          }
          .width('100%')
          .height('auto')
        }
      }
      .width('100%')
      .borderRadius(heading.collapsed && !heading.active
        ? { topLeft: 12, topRight: 12, bottomLeft: 12, bottomRight: 12 }
        : { topLeft: 12, topRight: 12, bottomLeft: 0, bottomRight: 0 })
      .backgroundColor(this.sidebarThreadGroupTint && heading.tintColor
        ? this.groupTintBg(heading.tintColor)
        : Color.Transparent)
      .accessibilityGroup(true)
      .accessibilityText(this.groupHeadingA11y(heading))
      .onClick(() => this.onToggleThreadGroup(heading.section, heading.group.id))
      .bindContextMenu(this.groupMenu(heading), ResponseType.LongPress)

      if (heading.collapsed && !heading.active) {
        if (!this.splitMode && !(this.sidebarThreadGroupTint && heading.tintColor)) {
          Column() {
            Row()
              .width('100%')
              .height(0.5)
              .backgroundColor($r('app.color.border_subtle'))
          }
          .width('100%')
          .padding({ left: Space.sm, right: Space.sm, top: 4, bottom: 2 })
          .accessibilityLevel('no')
        } else {
          Column().height(4).accessibilityLevel('no')
        }
      }
    }
    .width('100%')
    .padding({ top: 4 })
  }

  @Builder
  groupedMemberTrailing(thread: ScopedThread, meta: ThreadGroupMemberMeta, status: string) {
    Row({ space: 4 }) {
      if (thread.pinnedAt) {
        Image($r('app.media.ui_pin')).width(12).height(12).opacity(0.55).accessibilityLevel('no')
      }
      if (this.isSnoozed(thread)) {
        if (!meta.suppressWakeLabel) {
          Image($r('app.media.status_neutral')).width(12).height(12).accessibilityLevel('no')
          Text(snoozeWakeLabel(thread, this.nowMs))
            .fontSize(FontSize.caption)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
        }
      } else if (this.isSettled(thread)) {
        Image($r('app.media.status_settled')).width(12).height(12).accessibilityLevel('no')
        Text(this.settledMeta(thread))
          .fontSize(FontSize.caption)
          .fontColor($r('app.color.muted'))
          .maxLines(1)
      } else if (status) {
        Image(this.statusIcon(status)).width(13).height(13).accessibilityLevel('no')
        Text(status)
          .fontSize(FontSize.caption)
          .fontWeight(Weight.bold)
          .fontColor(this.statusColor(status))
          .maxLines(1)
      } else {
        Text(this.rowTime(thread))
          .fontSize(FontSize.caption)
          .fontColor($r('app.color.muted'))
          .maxLines(1)
      }
    }.alignItems(VerticalAlign.Center).flexShrink(0)
  }

  @Builder
  groupedMemberRow(
    thread: ScopedThread,
    meta: ThreadGroupMemberMeta,
    status: string,
    selected: boolean,
    focused: boolean,
    snippet: string
  ) {
    Column({ space: 0 }) {
      Column({ space: 0 }) {
        RelativeContainer() {
          Column() {
            Column({ space: 3 }) {
              Row({ space: Space.xs }) {
                if (this.selectionMode) {
                  this.selectionCheckbox(this.isMultiSelected(thread))
                }
                if (resolveGroupedRowVisibility(meta.differences).showProjectIcon) {
                  ProjectMonogram({
                    projectId: thread.projectId,
                    name: thread.projectLabel,
                    icon: thread.projectIcon,
                    localId: thread.localId,
                    environmentId: thread.environmentId,
                    workspaceRoot: thread.projectWorkspaceRoot || '',
                    faviconPath: thread.projectFaviconPath || '',
                    fallbackTargets: this.threadFaviconFallbacks(thread),
                    boxSize: 18
                  })
                }
                Text(thread.label)
                  .fontSize(FontSize.body)
                  .lineHeight(LineHeight.body)
                  .fontWeight(this.rowTitleWeight(thread, status, selected))
                  .fontColor(this.isSlimRow(thread) && !selected ? $r('app.color.muted') : $r('app.color.ink'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .layoutWeight(1)
                Row({ space: 6 }) {
                  if (!resolveGroupedRowVisibility(meta.differences).multiline) {
                    if (resolveGroupedRowVisibility(meta.differences).showEnvironment) {
                      Row({ space: 3 }) {
                        Image($r('app.media.ui_env_desktop')).width(11).height(11).opacity(0.6).accessibilityLevel('no')
                        Text(thread.environmentLabel)
                          .fontSize(FontSize.caption)
                          .fontColor($r('app.color.muted'))
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .constraintSize({ maxWidth: 84 })
                      }.alignItems(VerticalAlign.Center).flexShrink(1)
                    }
                    if (resolveGroupedRowVisibility(meta.differences).showPullRequest &&
                      thread.pullRequestKeys && thread.pullRequestKeys.length > 0) {
                      Row({ space: 2 }) {
                        Image($r('app.media.ui_tab_pulls')).width(11).height(11).opacity(0.6).accessibilityLevel('no')
                        Text(String(thread.pullRequestKeys.length))
                          .fontSize(FontSize.caption)
                          .fontColor($r('app.color.muted'))
                          .maxLines(1)
                      }.alignItems(VerticalAlign.Center).flexShrink(0)
                    }
                    if (resolveGroupedRowVisibility(meta.differences).showAgents) {
                      Row() {
                        ProviderLogo({ driver: thread.providerInstanceId, model: thread.model, logoSize: 13 })
                      }.opacity(0.72).flexShrink(0)
                    }
                  }
                  this.groupedMemberTrailing(thread, meta, status)
                }.alignItems(VerticalAlign.Center).flexShrink(0)
              }.width('100%').alignItems(VerticalAlign.Center)

              if (resolveGroupedRowVisibility(meta.differences).multiline) {
                Row({ space: Space.xs }) {
                  if (resolveGroupedRowVisibility(meta.differences).showProjectIcon) {
                    Text(thread.projectLabel)
                      .fontSize(FontSize.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .flexShrink(1)
                  }
                  if (resolveGroupedRowVisibility(meta.differences).showEnvironment) {
                    Row({ space: 3 }) {
                      Image($r('app.media.ui_env_desktop')).width(11).height(11).opacity(0.6).accessibilityLevel('no')
                      Text(thread.environmentLabel)
                        .fontSize(FontSize.caption)
                        .fontColor($r('app.color.muted'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                    }.alignItems(VerticalAlign.Center).flexShrink(1)
                  }
                  if (resolveGroupedRowVisibility(meta.differences).showPullRequest &&
                    thread.pullRequestKeys && thread.pullRequestKeys.length > 0) {
                    Row({ space: 2 }) {
                      Image($r('app.media.ui_tab_pulls')).width(11).height(11).opacity(0.6).accessibilityLevel('no')
                      Text(String(thread.pullRequestKeys.length))
                        .fontSize(FontSize.caption)
                        .fontColor($r('app.color.muted'))
                        .maxLines(1)
                    }.alignItems(VerticalAlign.Center).flexShrink(0)
                  }
                  Blank()
                  if (resolveGroupedRowVisibility(meta.differences).showAgents) {
                    Row() {
                      ProviderLogo({ driver: thread.providerInstanceId, model: thread.model, logoSize: 13 })
                    }.opacity(0.72).flexShrink(0)
                  }
                }
                .width('100%')
                .padding({ left: resolveGroupedRowVisibility(meta.differences).showProjectIcon ? 18 + Space.xs : 0 })
                .alignItems(VerticalAlign.Center)
              }

              if (this.hasErrorSubline(status, thread.lastError)) {
                Text(threadSubline(status, thread.lastError, thread.environmentLabel).text)
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.danger'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
              }
              if (snippet) {
                Text(snippet)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.ink'))
                  .maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
              }
            }
            .width('100%')
            .constraintSize({ minHeight: 36 })
            .padding({ left: Space.xs, right: Space.xs, top: 6, bottom: 6 })
            .borderRadius(12)
            .backgroundColor(this.isMultiSelected(thread)
              ? $r('app.color.info_bg')
              : (selected
                ? (this.splitMode ? $r('app.color.tab_bar_active') : $r('app.color.card'))
                : (focused ? $r('app.color.info_bg') : Color.Transparent)))
            .border(focused ? { width: 2, color: $r('app.color.primary') } : { width: 0 })
            .opacity(focused || this.selectionMode || this.isSlimRow(thread) ? 1 : this.cardOpacityForStatus(status, selected))
            .focusable(false)
            .accessibilityGroup(true)
            .accessibilityText(this.rowA11y(thread, status))
            .onClick(() => this.handleRowClick(thread))
            .bindContextMenu(this.rowMenu(thread), ResponseType.LongPress)
          }
          .id(this.memberBodyId(thread))
          .width('100%')
          .padding({ left: Space.sm + Sizes.monogram, right: Space.xxs })

          Stack({ alignContent: Alignment.TopStart }) {
            if (!meta.groupEnd) {
              Column()
                .width(1)
                .height('100%')
                .backgroundColor($r('app.color.ink'))
            }
            Column()
              .width(9)
              .height('50%')
              .border({ width: { left: 1, bottom: 1 }, color: $r('app.color.ink') })
              .borderRadius({ bottomLeft: 4 })
          }
          .width(9)
          .alignRules({
            top: { anchor: this.memberBodyId(thread), align: VerticalAlign.Top },
            bottom: { anchor: this.memberBodyId(thread), align: VerticalAlign.Bottom },
            left: { anchor: this.memberBodyId(thread), align: HorizontalAlign.Start }
          })
          .margin({ left: Space.sm + 5.5 })
          .renderGroup(true)
          .opacity(meta.groupActive ? 0.40 : 0.20)
          .hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no')
        }
        .width('100%')
        .height('auto')
      }
      .width('100%')
      .padding({ bottom: meta.groupEnd ? 4 : 0 })
      .borderRadius(meta.groupEnd ? { topLeft: 0, topRight: 0, bottomLeft: 12, bottomRight: 12 } : 0)
      .backgroundColor(this.sidebarThreadGroupTint && meta.tintColor
        ? this.groupTintBg(meta.tintColor)
        : Color.Transparent)

      if (meta.groupEnd) {
        if (!this.splitMode && !(this.sidebarThreadGroupTint && meta.tintColor)) {
          Column() {
            Row()
              .width('100%')
              .height(0.5)
              .backgroundColor($r('app.color.border_subtle'))
          }
          .width('100%')
          .padding({ left: Space.sm, right: Space.sm, top: 4, bottom: 2 })
          .accessibilityLevel('no')
        } else {
          Column().height(6).accessibilityLevel('no')
        }
      }
    }
    .width('100%')
  }

  @Builder
  sectionEntryItem(entry: ThreadGroupSectionEntry<ScopedThread>) {
    if (entry.kind === 'group-header' && entry.heading !== undefined) {
      ListItem() {
        this.groupHeadingRow(entry.heading)
      }.focusable(false).padding({ left: Space.xs, right: Space.xs })
    } else if (entry.thread !== undefined && entry.memberMeta !== undefined) {
      ListItem() {
        this.groupedMemberRow(
          entry.thread,
          entry.memberMeta,
          threadStatus(entry.thread, this.nowMs),
          this.isSelected(entry.thread),
          this.isKeyboardFocused(entry.thread),
          this.searchSnippet(entry.thread)
        )
      }
      .focusable(false)
      .padding({ left: Space.xs, right: Space.xs })
      .swipeAction({ end: this.swipeEnd(entry.thread), edgeEffect: SwipeEdgeEffect.Spring })
    } else if (entry.thread !== undefined) {
      this.rowItem(entry.thread)
    }
  }

  @Builder
  projectFolderHeaderRow(folder: ProjectFolderGroup) {
    Row({ space: Space.xs }) {
      ProjectMonogram({
        projectId: folder.scope.representative.id,
        name: folder.scope.label,
        icon: groupProjectIcon(folder.scope),
        localId: folder.scope.representative.localId,
        environmentId: folder.scope.representative.environmentId,
        workspaceRoot: folder.scope.representative.workspaceRoot,
        faviconPath: folder.scope.representative.faviconPath || '',
        fallbackTargets: groupProjectFaviconTargets(folder.scope),
        boxSize: 20
      })
      Text(folder.scope.label)
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontWeight(Weight.semibold)
        .fontColor(folder.scope.archived ? $r('app.color.muted') : $r('app.color.ink'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)

      Row({ space: 6 }) {
        if (folder.dot !== null) {
          Row()
            .width(7)
            .height(7)
            .borderRadius(Radius.full)
            .backgroundColor(this.folderDotColor(folder.dot))
            .flexShrink(0)
            .accessibilityLevel('no')
        }
        if (folder.collapsed && folder.hiddenCount > 0) {
          Text(String(folder.hiddenCount))
            .fontSize(FontSize.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
        }
        if (this.newThreadProjectForFolder(folder) !== undefined) {
          Row() {
            Image($r('app.media.ui_plus')).width(14).height(14).opacity(0.75).accessibilityLevel('no')
          }
          .width(26)
          .height(26)
          .borderRadius(Radius.button)
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)
          .accessibilityText('在 ' + folder.scope.label + ' 新建会话')
          .onClick(() => {
            const target = this.newThreadProjectForFolder(folder);
            if (target !== undefined) this.onNewThreadInProject(target);
          })
        }
        Image($r('app.media.ui_chevron_down'))
          .width(14)
          .height(14)
          .opacity(0.65)
          .rotate({ angle: folder.collapsed ? -90 : 0 })
          .accessibilityLevel('no')
      }
      .alignItems(VerticalAlign.Center)
      .flexShrink(0)
    }
    .width('100%')
    .constraintSize({ minHeight: 38 })
    .padding({ left: Space.sm, right: Space.sm, top: 6, bottom: 6 })
    .alignItems(VerticalAlign.Center)
    .accessibilityGroup(true)
    .accessibilityText(folder.scope.label + '，' + String(folder.threads.length) + ' 个会话，' +
      (folder.collapsed ? '已折叠' : '已展开'))
    .onClick(() => this.onToggleProjectFolder(folder.scope.key))
  }

  @Builder
  folderThreadRow(thread: ScopedThread, status: string, selected: boolean, focused: boolean) {
    Row({ space: Space.xs }) {
      if (this.selectionMode) {
        this.selectionCheckbox(this.isMultiSelected(thread))
      }
      Text(thread.label)
        .fontSize(FontSize.body)
        .lineHeight(LineHeight.body)
        .fontWeight(this.rowTitleWeight(thread, status, selected))
        .fontColor($r('app.color.ink'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Row({ space: 4 }) {
        if (status) {
          Image(this.statusIcon(status)).width(12).height(12).accessibilityLevel('no')
          Text(status)
            .fontSize(FontSize.caption)
            .fontWeight(Weight.bold)
            .fontColor(this.statusColor(status))
            .maxLines(1)
        } else {
          Text(this.rowTime(thread))
            .fontSize(FontSize.caption)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
        }
      }.alignItems(VerticalAlign.Center).flexShrink(0)
    }
    .width('100%')
    .constraintSize({ minHeight: 38 })
    .padding({ left: Space.sm + 20 + Space.xs, right: Space.sm, top: 8, bottom: 8 })
    .borderRadius(14)
    .backgroundColor(this.isMultiSelected(thread)
      ? $r('app.color.info_bg')
      : (selected
        ? (this.splitMode ? $r('app.color.tab_bar_active') : $r('app.color.card'))
        : (focused ? $r('app.color.info_bg') : Color.Transparent)))
    .border(focused ? { width: 2, color: $r('app.color.primary') } : { width: 0 })
    .opacity(focused || this.selectionMode ? 1 : this.cardOpacityForStatus(status, selected))
    .focusable(false)
    .accessibilityGroup(true)
    .accessibilityText(this.rowA11y(thread, status))
    .onClick(() => this.handleRowClick(thread))
    .bindContextMenu(this.rowMenu(thread), ResponseType.LongPress)
  }

  @Builder
  projectFolderMoreRow(folder: ProjectFolderGroup) {
    Row() {
      Text(folder.canShowLess ? '收起' : ('展开其余 ' + String(folder.hiddenCount) + ' 条'))
        .fontSize(FontSize.caption)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.muted'))
    }
    .width('100%')
    .constraintSize({ minHeight: 32 })
    .padding({ left: Space.sm + 20 + Space.xs, right: Space.sm, top: 4, bottom: 6 })
    .alignItems(VerticalAlign.Center)
    .onClick(() => this.onToggleProjectFolderShowAll(folder.scope.key))
  }

  @Builder
  selectionCheckbox(checked: boolean) {
    Row() {
      if (checked) {
        Image($r('app.media.ui_check'))
          .width(12)
          .height(12)
          .fillColor($r('app.color.on_primary_fill'))
          .accessibilityLevel('no')
      }
    }
    .width(20)
    .height(20)
    .borderRadius(Radius.full)
    .backgroundColor(checked ? $r('app.color.primary') : Color.Transparent)
    .border(checked ? { width: 0 } : { width: 1.5, color: $r('app.color.muted') })
    .justifyContent(FlexAlign.Center)
    .alignItems(VerticalAlign.Center)
    .flexShrink(0)
    .accessibilityLevel('no')
  }

  @Builder
  layoutLine(items: SidebarRowItemId[], thread: ScopedThread, status: string, opts: ThreadRowRenderOptions, keepEmpty: boolean) {
    Row({ space: Space.xs }) {
      ForEach(items, (item: SidebarRowItemId) => {
        if (item === 'spacer') {
          Blank()
        } else if (item === 'projectIcon') {
          ProjectMonogram({
            projectId: thread.projectId,
            name: thread.projectLabel,
            icon: thread.projectIcon,
            localId: thread.localId,
            environmentId: thread.environmentId,
            workspaceRoot: thread.projectWorkspaceRoot || '',
            faviconPath: thread.projectFaviconPath || '',
            fallbackTargets: this.threadFaviconFallbacks(thread)
          })
        } else if (item === 'projectName') {
          Text(thread.projectLabel)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .flexShrink(1)
        } else if (item === 'title') {
          Text(thread.label)
            .fontSize(FontSize.body)
            .lineHeight(LineHeight.body)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .maxLines(opts.titleMaxLines)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        } else if (item === 'time') {
          Row({ space: 4 }) {
            if (thread.pinnedAt) {
              Image($r('app.media.ui_pin')).width(12).height(12).opacity(0.6).accessibilityLevel('no')
            }
            if (status) {
              Image(this.statusIcon(status)).width(13).height(13).accessibilityLevel('no')
              Text(status).fontSize(FontSize.caption).fontWeight(Weight.bold)
                .fontColor(this.statusColor(status)).maxLines(1)
            } else {
              Text(this.rowTime(thread)).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
            }
          }.alignItems(VerticalAlign.Center).flexShrink(0)
        } else if (item === 'environment') {
          if (this.hasErrorSubline(status, thread.lastError)) {
            Text(threadSubline(status, thread.lastError, thread.environmentLabel).text)
              .fontSize(FontSize.caption).fontColor($r('app.color.danger')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
          } else {
            Row({ space: 4 }) {
              Image($r('app.media.ui_env_desktop')).width(12).height(12).accessibilityLevel('no')
              if (!opts.compactEnvironment) {
                Text(thread.environmentLabel).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }.alignItems(VerticalAlign.Center).flexShrink(1)
          }
        } else if (item === 'branch') {
          if (thread.branch) {
            Row({ space: 3 }) {
              Image($r('app.media.proj_icon_git_branch')).width(12).height(12).opacity(0.75).accessibilityLevel('no')
              if (!opts.compactBranch) {
                Text(thread.branch).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }.alignItems(VerticalAlign.Center).flexShrink(1)
          }
        } else if (item === 'agents') {
          ProviderLogo({ driver: thread.providerInstanceId, model: thread.model, logoSize: 15 })
        }
      }, (item: SidebarRowItemId, idx: number) => idx + ':' + item)
    }
    .width('100%')
    .constraintSize({ minHeight: keepEmpty ? 18 : 0 })
    .alignItems(VerticalAlign.Center)
  }

  private rowA11y(thread: ScopedThread, status: string): string {
    const selPrefix = this.selectionMode ? (this.isMultiSelected(thread) ? '已选中，' : '未选中，') : '';
    if (this.isSettled(thread)) {
      return selPrefix + [thread.label, thread.projectLabel, '已完成', this.rowTime(thread), thread.pinnedAt ? '已固定' : '']
        .filter((part: string) => !!part).join('，') + (this.selectionMode ? '。点击切换选中' : '。长按查看操作');
    }
    const sub = threadSubline(status, thread.lastError, thread.environmentLabel);
    return selPrefix + [thread.label, thread.projectLabel, status || this.rowTime(thread), sub.text, thread.pinnedAt ? '已固定' : '']
      .filter((part: string) => !!part).join('，') + (this.selectionMode ? '。点击切换选中' : '。长按查看操作');
  }

  @Builder
  layoutCard(thread: ScopedThread, status: string, selected: boolean, focused: boolean, snippet: string, opts: ThreadRowRenderOptions) {
    Row({ space: Space.xs }) {
      if (this.selectionMode) {
        this.selectionCheckbox(this.isMultiSelected(thread))
      }
      Column({ space: 3 }) {
        if (opts.showTopLine) {
          this.layoutLine(opts.top, thread, status, opts, false)
        }
        if (opts.showMiddleLine) {
          this.layoutLine(opts.middle, thread, status, opts, opts.keepMiddle)
        }
        if (opts.showBottomLine) {
          this.layoutLine(opts.bottom, thread, status, opts, opts.keepBottom)
        }
        if (snippet) {
          Text(snippet).fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.ink'))
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
        }
      }.layoutWeight(1)
    }.width('100%').padding({ left: Space.sm, right: Space.sm, top: 10, bottom: 10 }).borderRadius(20)
      .alignItems(VerticalAlign.Center)
      .backgroundColor(this.isMultiSelected(thread)
        ? $r('app.color.info_bg')
        : (selected
          ? (this.splitMode ? $r('app.color.tab_bar_active') : $r('app.color.card'))
          : (focused ? $r('app.color.info_bg') : Color.Transparent)))
      .border(focused ? { width: 2, color: $r('app.color.primary') } : { width: 0 })
      .opacity(focused || this.selectionMode ? 1 : this.cardOpacityForStatus(status, selected))
      .focusable(false)
      .accessibilityGroup(true).accessibilityText(this.rowA11y(thread, status))
      .onClick(() => this.handleRowClick(thread))
      .bindContextMenu(this.rowMenu(thread), ResponseType.LongPress)
  }

  @Builder
  batchBar(selected: ScopedThread[]) {
    Column() {
      ThreadBatchBar({
        selectedCount: selected.length,
        totalCount: this.visibleSelectableThreads().length,
        canSettle: this.batchCanSettle(selected),
        canArchive: this.batchCanArchive(selected),
        canSnooze: this.batchCanSnooze(selected),
        canGroup: selected.length > 0,
        onSelectAll: () => this.selectAllVisibleThreads(),
        onClear: () => this.clearThreadSelection(),
        onExit: () => this.exitSelectionMode(),
        onSettle: async (): Promise<void> => { await this.executeBatchAction('settle'); },
        onArchive: async (): Promise<void> => { await this.executeBatchAction('archive'); },
        onSnooze: async (): Promise<void> => { await this.executeBatchAction('snooze'); },
        onGroup: async (): Promise<void> => { await this.executeBatchAction('group'); }
      })
    }
    .width('100%')
    .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xxs })
  }

  @Builder
  threadRow(thread: ScopedThread, status: string, selected: boolean, focused: boolean, snippet: string) {
    if (this.isSlimRow(thread)) {
      Column({ space: 3 }) {
        Row({ space: Space.xs }) {
          if (this.selectionMode) {
            this.selectionCheckbox(this.isMultiSelected(thread))
          }
          Column() {
            ProjectMonogram({
              projectId: thread.projectId,
              name: thread.projectLabel,
              icon: thread.projectIcon,
              localId: thread.localId,
              environmentId: thread.environmentId,
              workspaceRoot: thread.projectWorkspaceRoot || '',
              faviconPath: thread.projectFaviconPath || '',
              fallbackTargets: this.threadFaviconFallbacks(thread)
            })
          }.constraintSize({ minHeight: LineHeight.body }).justifyContent(FlexAlign.Center).opacity(0.4)
          Text(thread.label).fontSize(FontSize.body).lineHeight(LineHeight.body)
            .fontWeight(Weight.regular)
            .fontColor(selected ? $r('app.color.ink') : $r('app.color.muted'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          Row({ space: 4 }) {
            if (thread.pinnedAt) {
              Image($r('app.media.ui_pin')).width(12).height(12).opacity(0.6).accessibilityLevel('no')
            }
            if (this.isSnoozed(thread)) {
              Image($r('app.media.status_neutral')).width(13).height(13).accessibilityLevel('no')
              Text(snoozeWakeLabel(thread, this.nowMs)).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
            } else {
              Image($r('app.media.status_settled')).width(13).height(13).accessibilityLevel('no')
              Text(this.settledMeta(thread)).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
            }
          }.constraintSize({ minHeight: LineHeight.body }).alignItems(VerticalAlign.Center)
        }.width('100%').alignItems(VerticalAlign.Center)
        if (snippet) {
          Text(snippet).fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
            .padding({ left: Sizes.monogram + Space.xs })
        }
      }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: Space.sm, right: Space.sm, top: 8, bottom: 8 }).borderRadius(16)
        .backgroundColor(this.isMultiSelected(thread)
          ? $r('app.color.info_bg')
          : (selected
            ? (this.splitMode ? $r('app.color.tab_bar_active') : $r('app.color.card'))
            : (focused ? $r('app.color.info_bg') : Color.Transparent)))
        .border(focused ? { width: 2, color: $r('app.color.primary') } : { width: 0 })
        .focusable(false)
        .accessibilityGroup(true).accessibilityText(this.rowA11y(thread, status))
        .onClick(() => this.handleRowClick(thread))
        .bindContextMenu(this.rowMenu(thread), ResponseType.LongPress)
    } else if (this.rowLayout !== undefined) {
      this.layoutCard(thread, status, selected, focused, snippet, this.renderOptionsFor(thread, status))
    } else {
      Column({ space: 3 }) {
        Row({ space: Space.xs }) {
          if (this.selectionMode) {
            Column() {
              this.selectionCheckbox(this.isMultiSelected(thread))
            }.constraintSize({ minHeight: LineHeight.body }).justifyContent(FlexAlign.Center)
          }
          Column() {
            ProjectMonogram({
              projectId: thread.projectId,
              name: thread.projectLabel,
              icon: thread.projectIcon,
              localId: thread.localId,
              environmentId: thread.environmentId,
              workspaceRoot: thread.projectWorkspaceRoot || '',
              faviconPath: thread.projectFaviconPath || '',
              fallbackTargets: this.threadFaviconFallbacks(thread)
            })
          }.constraintSize({ minHeight: LineHeight.body }).justifyContent(FlexAlign.Center)
          Text(thread.label).fontSize(FontSize.body).lineHeight(LineHeight.body)
            .fontWeight(this.rowTitleWeight(thread, status, selected))
            .fontColor($r('app.color.ink')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          Row({ space: 4 }) {
            if (thread.pinnedAt) {
              Image($r('app.media.ui_pin')).width(12).height(12).opacity(0.6).accessibilityLevel('no')
            }
            if (status) {
              Image(this.statusIcon(status)).width(13).height(13).accessibilityLevel('no')
              Text(status).fontSize(FontSize.caption).fontWeight(Weight.bold)
                .fontColor(this.statusColor(status)).maxLines(1)
            } else {
              Text(this.rowTime(thread)).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
            }
          }.constraintSize({ minHeight: LineHeight.body }).alignItems(VerticalAlign.Center)
        }.width('100%').alignItems(VerticalAlign.Top)
        Row({ space: 4 }) {
          if (this.hasErrorSubline(status, thread.lastError)) {
            Text(threadSubline(status, thread.lastError, thread.environmentLabel).text)
              .fontSize(FontSize.caption).fontColor($r('app.color.danger')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          } else {
            Image($r('app.media.ui_env_desktop')).width(12).height(12).accessibilityLevel('no')
            Text(thread.environmentLabel).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
          }
          ProviderLogo({ driver: thread.providerInstanceId, model: thread.model, logoSize: 15 })
        }.width('100%').padding({ left: Sizes.monogram + Space.xs + (this.selectionMode ? 20 + Space.xs : 0) }).alignItems(VerticalAlign.Center)
        if (snippet) {
          Text(snippet).fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.ink'))
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
            .padding({ left: Sizes.monogram + Space.xs + (this.selectionMode ? 20 + Space.xs : 0) })
        }
      }.width('100%').padding({ left: Space.sm, right: Space.sm, top: 10, bottom: 10 }).borderRadius(20)
        .backgroundColor(this.isMultiSelected(thread)
          ? $r('app.color.info_bg')
          : (selected
            ? (this.splitMode ? $r('app.color.tab_bar_active') : $r('app.color.card'))
            : (focused ? $r('app.color.info_bg') : Color.Transparent)))
        .border(focused ? { width: 2, color: $r('app.color.primary') } : { width: 0 })
        .opacity(focused || this.selectionMode ? 1 : this.cardOpacityForStatus(status, selected))
        .focusable(false)
        .accessibilityGroup(true).accessibilityText(this.rowA11y(thread, status))
        .onClick(() => this.handleRowClick(thread))
        .bindContextMenu(this.rowMenu(thread), ResponseType.LongPress)
    }
  }

  @Builder
  rowMenu(thread: ScopedThread) {
    Menu() {
      if (!this.selectionMode) {
        MenuItem({ content: '批量选择' }).onClick(() => this.enterSelectionMode(thread))
      }
      if (this.caps(thread).settlement) {
        MenuItem({ content: this.isSettled(thread) ? '取消完成' : '标记已完成' })
          .onClick(() => this.onAction(thread, this.isSettled(thread) ? 'unsettle' : 'settle'))
      }
      if (this.caps(thread).snooze && thread.snoozedUntil && Date.parse(thread.snoozedUntil) > this.nowMs) {
        MenuItem({ content: '取消暂缓' }).onClick(() => this.onAction(thread, 'unsnooze'))
      } else if (this.caps(thread).snooze && threadCanSnooze(thread, this.nowMs)) {
        MenuItem({ content: '暂缓…' }).onClick(() => this.onSnooze(thread))
      }
      if (this.caps(thread).pinning) {
        MenuItem({ content: thread.pinnedAt ? '取消固定' : '固定' })
          .onClick(() => this.onAction(thread, thread.pinnedAt ? 'unpin' : 'pin'))
      }
      if (this.canGroupThread(thread)) {
        MenuItem({ content: this.effectiveGroupFor(thread) !== null ? '移至分组…' : '加入分组…' })
          .onClick(() => this.onThreadGroupMenu(thread, 'assign'))
        if (this.effectiveGroupFor(thread) !== null) {
          MenuItem({ content: '移出分组' })
            .onClick(() => this.onThreadGroupMenu(thread, 'remove'))
        }
      }
      if (this.canReorderThread(thread)) {
        MenuItem({ content: '上移' }).enabled(this.canMove(thread, true)).onClick(() => this.shift(thread, true))
        MenuItem({ content: '下移' }).enabled(this.canMove(thread, false)).onClick(() => this.shift(thread, false))
      }
      MenuItem({ content: '重命名…' }).onClick(() => this.onAction(thread, 'rename'))
      if (this.caps(thread).titleRegeneration) {
        MenuItem({ content: thread.titleRegenerationRequestId ? '正在重生成…' : '重生成名称' })
          .enabled(!thread.titleRegenerationRequestId).onClick(() => this.onAction(thread, 'regenerate'))
      }
      if (this.turnable[thread.localId + ':' + thread.id]) {
        MenuItem({ content: '转为项目' }).enabled(threadCanArchive(thread))
          .onClick(() => this.onAction(thread, 'turn-into-project'))
      }
      if (!!thread.latestRunCompletedAt && threadCanArchive(thread)) {
        MenuItem({ content: '标记未读' }).onClick(() => this.onAction(thread, 'unread'))
      }
      if (this.caps(thread).autoSettleOptOut) {
        MenuItem({ content: thread.autoSettleDisabledAt ? '自动 Settle：跟随设置' : '自动 Settle：从不' })
          .onClick(() => this.onAction(thread, thread.autoSettleDisabledAt ? 'auto-settle-on' : 'auto-settle-off'))
      }
      MenuItem({ content: '归档' }).enabled(threadCanArchive(thread))
        .onClick(() => this.onAction(thread, 'archive'))
      MenuItem({ content: '删除…' }).onClick(() => this.onAction(thread, 'delete'))
    }
  }

  @Builder
  swipeEnd(thread: ScopedThread) {
    Row() {
      if (effectiveSnoozed(thread, this.nowMs)) {
        Column() {
          Text('唤醒').fontSize(FontSize.callout).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
        }.width(64).height('100%').justifyContent(FlexAlign.Center)
          .backgroundColor($r('app.color.control'))
          .onClick(() => this.onAction(thread, 'unsnooze'))
      } else if (this.caps(thread).settlement) {
        Column() {
          Text(this.isSettled(thread) ? '取消完成' : '完成').fontSize(FontSize.callout).fontWeight(Weight.medium)
            .fontColor(this.isSettled(thread) ? $r('app.color.ink') : $r('app.color.on_prominent'))
        }.width(64).height('100%').justifyContent(FlexAlign.Center)
          .backgroundColor(this.isSettled(thread) ? $r('app.color.control') : $r('app.color.prominent'))
          .onClick(() => this.onAction(thread, this.isSettled(thread) ? 'unsettle' : 'settle'))
      } else {
        Column() {
          Text('归档').fontSize(FontSize.callout).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
        }.width(64).height('100%').justifyContent(FlexAlign.Center)
          .backgroundColor($r('app.color.control'))
          .onClick(() => this.onAction(thread, 'archive'))
      }
      if (this.caps(thread).snooze && threadCanSnooze(thread, this.nowMs)) {
        Column() {
          Text('暂缓').fontSize(FontSize.callout).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
        }.width(64).height('100%').justifyContent(FlexAlign.Center)
          .backgroundColor($r('app.color.warning_bg'))
          .onClick(() => this.onSnooze(thread))
      }
    }.height('100%')
  }

  @Builder
  rowItem(thread: ScopedThread) {
    ListItem() {
      this.threadRow(
        thread,
        threadStatus(thread, this.nowMs),
        this.isSelected(thread),
        this.isKeyboardFocused(thread),
        this.searchSnippet(thread)
      )
    }.focusable(false).padding({ left: Space.xs, right: Space.xs }).swipeAction({ end: this.swipeEnd(thread), edgeEffect: SwipeEdgeEffect.Spring })
  }

  build() {
    Column({ space: 0 }) {
      if (this.selectionMode) {
        this.batchBar(this.selectedThreads())
      }
      if (this.searchOpen || this.query || this.environmentFilter || this.projectFiltered) {
        this.header()
      }
      List({ space: 0, scroller: this.listScroller }) {
        if (this.loading) {
          ListItem() {
            Row({ space: 8 }) {
              LoadingProgress().width(18).height(18).color($r('app.color.muted'))
              Text('正在同步会话列表').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
            }.padding(Space.lg)
          }
        } else if (this.query.trim()) {
          if (this.shelves.matches.length === 0) {
            ListItem() {
              Column({ space: 8 }) {
                Text('没有匹配的会话').fontSize(FontSize.headline).fontWeight(Weight.semibold)
                Text('换一个关键词，或清除搜索。').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              }.padding({ left: Space.lg, right: Space.lg, top: Space.xl, bottom: Space.xl }).width('100%')
            }
          }
          ForEach(this.shelves.matches, (thread: ScopedThread) => {
            this.rowItem(thread)
          }, (thread: ScopedThread) => this.rowKey(thread))
        } else if (this.shelves.pinned.length + this.shelves.active.length + this.shelves.workingCount +
          this.shelves.snoozedCount + this.shelves.settledCount === 0 &&
          (!this.boringSidebarEnabled || this.boringFolders().length === 0)) {
          ListItem() {
            Column({ space: Space.sm }) {
              if (this.environmentFilter || this.projectFiltered) {
                Text('当前筛选没有会话').fontSize(FontSize.headline).fontWeight(Weight.semibold)
                AppButton({ label: '清除筛选', kind: 'secondary', onTap: () => this.onClearFilters() })
              } else {
                Text('还没有会话').fontSize(FontSize.headline).fontWeight(Weight.semibold)
                Text(this.splitMode ? '点左下角按钮，开始第一个任务。' : '点右下角按钮，开始第一个任务。').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              }
            }.width('100%').padding({ left: Space.lg, right: Space.lg, top: 64, bottom: Space.xl })
          }
        } else {
          if (this.shelves.pinned.length > 0) {
            ForEach(this.sectionGroupEntries('pinned', this.shelves.pinned),
              (entry: ThreadGroupSectionEntry<ScopedThread>) => {
                this.sectionEntryItem(entry)
              },
              (entry: ThreadGroupSectionEntry<ScopedThread>) => this.sectionEntryKey(entry))
          }
          if (this.boringSidebarEnabled) {
            ForEach(this.boringFolderSlots(),
              (slot: BoringFolderListSlot) => {
                if (slot.kind === 'folder-header' && slot.folder !== undefined) {
                  ListItem() {
                    this.projectFolderHeaderRow(slot.folder)
                  }.focusable(false).padding({ left: Space.xs, right: Space.xs })
                } else if (slot.kind === 'folder-thread' && slot.thread !== undefined) {
                  ListItem() {
                    this.folderThreadRow(
                      slot.thread,
                      threadStatus(slot.thread, this.nowMs),
                      this.isSelected(slot.thread),
                      this.isKeyboardFocused(slot.thread)
                    )
                  }
                  .focusable(false)
                  .padding({ left: Space.xs, right: Space.xs })
                  .swipeAction({ end: this.swipeEnd(slot.thread), edgeEffect: SwipeEdgeEffect.Spring })
                } else if (slot.kind === 'folder-more' && slot.folder !== undefined) {
                  ListItem() {
                    this.projectFolderMoreRow(slot.folder)
                  }.focusable(false).padding({ left: Space.xs, right: Space.xs })
                }
              },
              (slot: BoringFolderListSlot) => slot.key)
          } else if (this.shelves.active.length > 0) {
            ForEach(this.sectionGroupEntries('active', this.shelves.active),
              (entry: ThreadGroupSectionEntry<ScopedThread>) => {
                this.sectionEntryItem(entry)
              },
              (entry: ThreadGroupSectionEntry<ScopedThread>) => this.sectionEntryKey(entry))
          }
          if (this.shelves.workingCount > 0) {
            ListItem() { this.sectionHeader('进行中', this.shelves.workingCount, this.workingShelfExpanded, 'working') }
            if (this.workingShelfExpanded) {
              ForEach(this.sectionGroupEntries('working', this.shelves.working),
                (entry: ThreadGroupSectionEntry<ScopedThread>) => {
                  this.sectionEntryItem(entry)
                },
                (entry: ThreadGroupSectionEntry<ScopedThread>) => this.sectionEntryKey(entry))
            } else {
              ForEach(this.selectedOnly(this.shelves.working),
                (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            }
          }
          if (this.shelves.snoozedCount > 0) {
            ListItem() { this.sectionHeader('暂缓', this.shelves.snoozedCount, this.snoozedShelfExpanded, 'snoozed') }
            if (this.snoozedShelfExpanded) {
              ForEach(this.sectionGroupEntries('snoozed', this.shelves.snoozed),
                (entry: ThreadGroupSectionEntry<ScopedThread>) => {
                  this.sectionEntryItem(entry)
                },
                (entry: ThreadGroupSectionEntry<ScopedThread>) => this.sectionEntryKey(entry))
            } else {
              ForEach(this.selectedOnly(this.shelves.snoozed),
                (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            }
          }
          if (this.shelves.settledCount > 0) {
            ListItem() { this.sectionHeader('已完成', this.shelves.settledCount, this.settledShelfExpanded, 'settled') }
            if (this.settledShelfExpanded) {
              ForEach(this.sectionGroupEntries('settled', this.settledPageResult().rendered, this.shelves.settled),
                (entry: ThreadGroupSectionEntry<ScopedThread>) => {
                  this.sectionEntryItem(entry)
                },
                (entry: ThreadGroupSectionEntry<ScopedThread>) => this.sectionEntryKey(entry))
              if (this.shelves.settled.length > this.settledPageResult().visible.length) {
                ListItem() {
                  AppButton({ label: '显示更多已完成会话', kind: 'text', fill: true, onTap: () => this.onShowMoreSettled() })
                }
              }
            } else {
              ForEach(this.settledPageResult().rendered,
                (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            }
          }
        }
      }.width('100%').layoutWeight(1).cachedCount(6, true).foregroundColor($r('app.color.ink'))
        .id('thread-list-focus')
        .focusable(true)
        .focusBox({ strokeWidth: LengthMetrics.vp(0) })
        .onKeyEvent((event: KeyEvent): boolean => this.onListKeyEvent(event))
        .onScrollIndex((start: number) => {
          if (this.loading || this.query.trim().length > 0) return;
          this.lastScrollIndex = start;
          let yOffset = 0;
          try {
            const offset = this.listScroller.currentOffset();
            if (offset && typeof offset.yOffset === 'number' && Number.isFinite(offset.yOffset) && offset.yOffset > 0) {
              yOffset = offset.yOffset;
            }
          } catch (_) {}
          this.onScrollPosition(yOffset, start);
        })
        .onScrollStop(() => {
          if (this.loading || this.query.trim().length > 0) return;
          let yOffset = 0;
          try {
            const offset = this.listScroller.currentOffset();
            if (offset && typeof offset.yOffset === 'number' && Number.isFinite(offset.yOffset) && offset.yOffset > 0) {
              yOffset = offset.yOffset;
            }
          } catch (_) {}
          this.onScrollPosition(yOffset, this.lastScrollIndex);
        })
        .contentStartOffset(Space.xs).contentEndOffset(this.bottomInset)
        .scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .clipContent(ContentClipMode.SAFE_AREA)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
    }.width('100%').height('100%')
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
  }
}
