import { LengthMetrics } from '@kit.ArkUI';
import { EnvironmentEntry } from '../protocol/Environment';
import {
  ProjectIconView, ScopedThread, ThreadCapabilities, ThreadShelfState, snoozeWakeLabel,
  canMoveBeforeActiveNeighbor, effectiveSnoozed, threadCanArchive, threadCanSnooze,
  threadIsSettled, threadStatus
} from '../protocol/Projects';
import {
  compactTime, resolveThreadRowRenderOptions, threadRowLayoutSignature,
  ThreadRowRenderOptions, threadSubline, threadTone
} from '../protocol/ThreadRow';
import {
  BatchTriageOutcome, flattenThreadGroupPartition, groupThreadsByThreadGroup, resolveThreadGroupForKey,
  SidebarRowItemId, SidebarRowLayout, ThreadGroup, ThreadGroupIcon,
  ThreadGroupListEntry, ThreadGroupSection, threadGroupIconKey, toggleCollapsedGroupId
} from '../protocol/ThreadGroups';
import { stableThreadRowKey } from '../protocol/ThreadListPerf';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { ProjectMonogram } from './ui/ProjectMonogram';
import { ProviderLogo } from './ui/ProviderLogo';
import { SectionHeader } from './ui/SectionHeader';
import { AppButton } from './ui/AppButton';
import { ThreadBatchBar } from './ThreadBatchBar';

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
    append(this.shelves.pinned);
    if (this.threadGroupsEnabled) {
      const entries = this.groupedActiveEntries();
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (entry.kind === 'thread' && entry.thread !== undefined) {
          append([entry.thread]);
        }
      }
    } else {
      append(this.shelves.active);
    }
    if (this.shelves.workingCount > 0) {
      append(this.workingShelfExpanded ? this.shelves.working : this.selectedOnly(this.shelves.working));
    }
    if (this.shelves.snoozedCount > 0) {
      append(this.snoozedShelfExpanded ? this.shelves.snoozed : this.selectedOnly(this.shelves.snoozed));
    }
    if (this.shelves.settledCount > 0 && this.settledShelfExpanded) {
      append(this.shelves.settled.slice(0, this.settledLimit));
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
  private shift(thread: ScopedThread, up: boolean): void {
    const ordered = thread.pinnedAt ? this.shelves.pinned : this.shelves.active;
    this.onMove(thread, ordered, up);
  }
  private canMove(thread: ScopedThread, up: boolean): boolean {
    const caps = this.caps(thread);
    if (thread.pinnedAt ? !caps.pinReorder : this.shelves.workingShelfEnabled || !caps.activeReorder) return false;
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
    }.width('100%').padding({ left: Space.md, right: Space.md, top: (this.searchOpen || this.query || this.environmentFilter || this.projectFiltered) ? Space.xs : 0 })
  }

  @Builder
  sectionHeader(title: string, count: number, expanded: boolean, kind: string) {
    Column() {
      SectionHeader({ title: kind === 'pinned' ? title : title + ' (' + count + ')',
        collapsible: kind !== 'pinned' && kind !== 'active', collapsed: !expanded,
        onToggle: () => {
          if (kind === 'working') this.onToggleWorking();
          else if (kind === 'snoozed') this.onToggleSnoozed();
          else if (kind === 'settled') this.onToggleSettled();
        } })
    }.padding({ left: Space.sm, right: Space.sm, top: Space.xxs })
  }

  @Builder
  threadGroupHeader(section: ThreadGroupSection<ScopedThread>) {
    Row({ space: Space.xs }) {
      if (section.group.icon !== undefined && section.group.icon.kind === 'emoji' && section.group.icon.emoji) {
        Row() {
          Text(section.group.icon.emoji || '')
            .fontSize(12)
            .maxLines(1)
            .accessibilityLevel('no')
        }
        .width(20)
        .height(20)
        .borderRadius(Radius.badge)
        .backgroundColor(this.groupAccentBg(section.accentColor))
        .justifyContent(FlexAlign.Center)
        .alignItems(VerticalAlign.Center)
        .flexShrink(0)
      } else if (section.group.icon !== undefined && section.group.icon.kind === 'lucide') {
        ProjectMonogram({
          projectId: section.group.id,
          name: section.group.name,
          icon: this.groupIconView(section.group.icon),
          boxSize: 20
        })
      } else if (section.group.icon !== undefined && section.group.icon.kind === 'monogram' && section.group.icon.text) {
        Row() {
          Text(section.group.icon.text || '')
            .fontSize(10)
            .fontWeight(Weight.bold)
            .fontColor(this.groupAccentFg(section.accentColor))
            .maxLines(1)
            .accessibilityLevel('no')
        }
        .width(20)
        .height(20)
        .borderRadius(Radius.badge)
        .backgroundColor(this.groupAccentBg(section.accentColor))
        .justifyContent(FlexAlign.Center)
        .alignItems(VerticalAlign.Center)
        .flexShrink(0)
      } else {
        Row()
          .width(10)
          .height(10)
          .borderRadius(Radius.full)
          .backgroundColor(this.groupAccentFg(section.accentColor))
          .flexShrink(0)
          .accessibilityLevel('no')
      }
      Text(section.group.name)
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontWeight(Weight.semibold)
        .fontColor($r('app.color.ink'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Row() {
        Text(String(section.totalCount))
          .fontSize(FontSize.badge)
          .lineHeight(LineHeight.badge)
          .fontWeight(Weight.medium)
          .fontColor(this.groupAccentFg(section.accentColor))
          .maxLines(1)
      }
      .padding({ left: 6, right: 6, top: 2, bottom: 2 })
      .borderRadius(Radius.full)
      .backgroundColor(this.groupAccentBg(section.accentColor))
      .flexShrink(0)
      Image($r('app.media.ui_chevron_down'))
        .width(Sizes.chevron)
        .height(Sizes.chevron)
        .opacity(0.7)
        .rotate({ angle: section.collapsed ? -90 : 0 })
        .accessibilityLevel('no')
    }
    .width('100%')
    .constraintSize({ minHeight: 38 })
    .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: Space.xxs })
    .alignItems(VerticalAlign.Center)
    .accessibilityGroup(true)
    .accessibilityText(section.group.name + '，' + section.totalCount + ' 个会话，' + (section.collapsed ? '已折叠' : '已展开'))
    .onClick(() => this.toggleGroupCollapsed(section.group.id))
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
          ProjectMonogram({ projectId: thread.projectId, name: thread.projectLabel, icon: thread.projectIcon })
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
            ProjectMonogram({ projectId: thread.projectId, name: thread.projectLabel, icon: thread.projectIcon })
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
            ProjectMonogram({ projectId: thread.projectId, name: thread.projectLabel, icon: thread.projectIcon })
          }.constraintSize({ minHeight: LineHeight.body }).justifyContent(FlexAlign.Center)
          Text(thread.label).fontSize(FontSize.body).lineHeight(LineHeight.body)
            .fontWeight(Weight.medium)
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
      if (thread.pinnedAt ? this.caps(thread).pinReorder : !this.shelves.workingShelfEnabled && this.caps(thread).activeReorder) {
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
      List({ space: 0, scroller: this.listScroller }) {
        if (this.searchOpen || this.query || this.environmentFilter || this.projectFiltered) {
          ListItem() { this.header() }
        }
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
          this.shelves.snoozedCount + this.shelves.settledCount === 0) {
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
          if (this.shelves.pinned.length) {
            ListItem() { this.sectionHeader('固定', this.shelves.pinned.length, true, 'pinned') }
            ForEach(this.shelves.pinned, (thread: ScopedThread) => { this.rowItem(thread) },
              (thread: ScopedThread) => this.rowKey(thread))
          }
          if (this.shelves.active.length > 0 && (this.shelves.settledCount > 0 || this.shelves.workingCount > 0 ||
            this.shelves.snoozedCount > 0 || this.shelves.pinned.length > 0)) {
            ListItem() { this.sectionHeader('未完成', this.shelves.active.length, true, 'active') }
          }
          if (this.hasGroupedActiveThreads()) {
            ForEach(this.groupedActiveEntries(), (entry: ThreadGroupListEntry<ScopedThread>) => {
              if (entry.kind === 'group-header' && entry.section !== undefined) {
                ListItem() {
                  this.threadGroupHeader(entry.section)
                }.focusable(false)
              } else if (entry.thread !== undefined) {
                this.rowItem(entry.thread)
              }
            }, (entry: ThreadGroupListEntry<ScopedThread>) =>
              entry.kind === 'thread' && entry.thread !== undefined ? this.rowKey(entry.thread) : entry.key
            )
          } else {
            ForEach(this.shelves.active, (thread: ScopedThread) => { this.rowItem(thread) },
              (thread: ScopedThread) => this.rowKey(thread))
          }
          if (this.shelves.workingCount > 0) {
            ListItem() { this.sectionHeader('进行中', this.shelves.workingCount, this.workingShelfExpanded, 'working') }
            if (this.workingShelfExpanded) {
              ForEach(this.shelves.working, (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            } else {
              ForEach(this.selectedOnly(this.shelves.working),
                (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            }
          }
          if (this.shelves.snoozedCount > 0) {
            ListItem() { this.sectionHeader('暂缓', this.shelves.snoozedCount, this.snoozedShelfExpanded, 'snoozed') }
            if (this.snoozedShelfExpanded) {
              ForEach(this.shelves.snoozed, (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            } else {
              ForEach(this.selectedOnly(this.shelves.snoozed),
                (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
            }
          }
          if (this.shelves.settledCount > 0) {
            ListItem() { this.sectionHeader('已完成', this.shelves.settledCount, this.settledShelfExpanded, 'settled') }
            if (this.settledShelfExpanded) {
              ForEach(this.shelves.settled.slice(0, this.settledLimit), (thread: ScopedThread) => { this.rowItem(thread) },
                (thread: ScopedThread) => this.rowKey(thread))
              if (this.shelves.settled.length > this.settledLimit) {
                ListItem() {
                  AppButton({ label: '显示更多已完成会话', kind: 'text', fill: true, onTap: () => this.onShowMoreSettled() })
                }
              }
            }
          }
        }
      }.width('100%').layoutWeight(1).cachedCount(6).foregroundColor($r('app.color.ink'))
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
    }.width('100%').height('100%')
  }
}
