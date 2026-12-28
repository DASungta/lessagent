import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { relativeTime } from '../protocol/Projects';
import {
  defaultWorkflowListTab,
  groupWorkflowRuns,
  hasUnlistedWorkflowItems,
  listedWorkflowRuns,
  WORKFLOW_OTHER_KIND,
  workflowChip,
  WorkflowChipView,
  WorkflowListTab,
  WorkflowQuestionKind,
  workflowQuestionKinds,
  WorkflowQuestionKindSource,
  workflowRunAsksKind,
  workflowRunLists,
  WorkflowRunNode,
  workflowRunNow,
  WorkflowRunProgress,
  workflowRunProgressSummary,
  workflowRunsForTab,
  WorkflowRunsSnapshot,
  workflowRunState,
  WorkflowRunStateView,
  WorkflowRunSubject,
  WorkflowRunTone,
  workflowSubjectLine,
  workflowUnlistedNotice
} from '../protocol/Workflows';
import { AppButton } from './ui/AppButton';
import { GroupCard } from './ui/GroupCard';
import { SectionHeader } from './ui/SectionHeader';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';

export interface WorkflowEnvironmentSnapshotEntry {
  localId: string;
  environmentId: string;
  label: string;
  connected: boolean;
  workflowsEnabled: boolean;
  snapshot: WorkflowRunsSnapshot | undefined;
  loading: boolean;
  error: string;
}

interface WorkflowTabItem {
  value: WorkflowListTab;
  label: string;
}

interface WorkflowEnvSectionModel {
  entry: WorkflowEnvironmentSnapshotEntry;
  nodes: WorkflowRunNode[];
  skippedCount: number;
  showSkipped: boolean;
  totalRuns: number;
  registeredWorkflows: number;
  definitionProblem: string;
  unlistedRuns: number;
  unlistedQuestions: number;
  unlistedNotice: string;
}

interface WorkflowPanelComputed {
  enabledEntries: WorkflowEnvironmentSnapshotEntry[];
  connectedCount: number;
  hasAnyRuns: boolean;
  anyLoading: boolean;
  activeTab: WorkflowListTab;
  needsYouCount: number;
  totalUnlistedRuns: number;
  totalUnlistedQuestions: number;
  kinds: WorkflowQuestionKind[];
  sections: WorkflowEnvSectionModel[];
  hasVisibleContent: boolean;
  totalRegisteredWorkflows: number;
}

const TAB_ORDER: WorkflowListTab[] = ['needs-you', 'running', 'all'];
const PROGRESS_TRACK_SLOTS: number[] = [0, 1, 2, 3, 4, 5];

function progressSignature(progress: WorkflowRunProgress | undefined): string {
  if (progress === undefined) return '';
  const stepPart = progress.step !== null
    ? progress.step.name + ':' + progress.step.status
    : '';
  return String(progress.done) + '/' + String(progress.failed) + '/' + stepPart;
}

function workflowBadgeTone(tone: WorkflowRunTone): BadgeTone {
  if (tone === 'input') return 'warning';
  if (tone === 'failed') return 'danger';
  if (tone === 'working') return 'info';
  if (tone === 'done') return 'success';
  return 'neutral';
}

function workflowChipBackground(tone: number): Resource {
  const index = ((tone % 5) + 5) % 5;
  if (index === 0) return $r('app.color.info_bg');
  if (index === 1) return $r('app.color.warning_bg');
  if (index === 2) return $r('app.color.danger_bg');
  if (index === 3) return $r('app.color.success_bg');
  return $r('app.color.control');
}

function workflowChipForeground(tone: number): Resource {
  const index = ((tone % 5) + 5) % 5;
  if (index === 0) return $r('app.color.info');
  if (index === 1) return $r('app.color.warning');
  if (index === 2) return $r('app.color.danger');
  if (index === 3) return $r('app.color.success');
  return $r('app.color.ink');
}

@Component
export struct WorkflowChip {
  @Prop name: string = '';

  private view(): WorkflowChipView {
    return workflowChip(this.name || '');
  }

  build() {
    Row() {
      Text(this.view().letters || 'WF')
        .fontSize(FontSize.badge)
        .lineHeight(LineHeight.badge)
        .fontWeight(Weight.bold)
        .fontColor(workflowChipForeground(this.view().tone))
        .maxLines(1)
    }
    .width(26)
    .height(20)
    .borderRadius(Radius.badge)
    .backgroundColor(workflowChipBackground(this.view().tone))
    .justifyContent(FlexAlign.Center)
    .alignItems(VerticalAlign.Center)
    .flexShrink(0)
    .accessibilityLevel('no')
  }
}

@Component
struct WorkflowEmptyCard {
  @Prop title: string = '';
  @Prop detail: string = '';
  @Prop showLabsButton: boolean = false;
  @Prop showRefreshButton: boolean = false;
  onOpenLabs: () => void = () => {};
  onRefresh: () => void = () => {};

  build() {
    Column({ space: Space.md }) {
      Row() {
        Image($r('app.media.proj_icon_workflow'))
          .width(24)
          .height(24)
          .objectFit(ImageFit.Contain)
          .accessibilityLevel('no')
      }
      .width(48)
      .height(48)
      .borderRadius(Radius.card)
      .backgroundColor($r('app.color.control'))
      .justifyContent(FlexAlign.Center)
      .alignItems(VerticalAlign.Center)

      Column({ space: Space.xs }) {
        Text(this.title)
          .fontSize(FontSize.headline)
          .lineHeight(LineHeight.headline)
          .fontWeight(Weight.bold)
          .fontColor($r('app.color.ink'))
          .textAlign(TextAlign.Center)
        Text(this.detail)
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted'))
          .textAlign(TextAlign.Center)
      }
      .width('100%')
      .alignItems(HorizontalAlign.Center)

      if (this.showLabsButton) {
        AppButton({
          label: '前往实验室开启',
          kind: 'primary',
          compact: true,
          onTap: () => this.onOpenLabs()
        })
      } else if (this.showRefreshButton) {
        AppButton({
          label: '立即刷新',
          kind: 'secondary',
          compact: true,
          onTap: () => this.onRefresh()
        })
      }
    }
    .width('100%')
    .padding({ left: Space.lg, right: Space.lg, top: Space.xl, bottom: Space.xl })
    .backgroundColor($r('app.color.card'))
    .borderRadius(Radius.card)
    .alignItems(HorizontalAlign.Center)
  }
}

function emptyWorkflowPanelState(): WorkflowPanelComputed {
  return {
    enabledEntries: [],
    connectedCount: 0,
    hasAnyRuns: false,
    anyLoading: false,
    activeTab: 'all',
    needsYouCount: 0,
    totalUnlistedRuns: 0,
    totalUnlistedQuestions: 0,
    kinds: [],
    sections: [],
    hasVisibleContent: false,
    totalRegisteredWorkflows: 0
  };
}

@Component
export struct WorkflowsPanel {
  @Prop @Watch('rebuildPanelState') entries: WorkflowEnvironmentSnapshotEntry[] = [];
  @Prop @Watch('onRefreshTickChange') refreshTick: number = 0;
  @Prop bottomInset: number = 96;
  onRefresh: () => void = () => {};
  onOpenRun: (localId: string, environmentId: string, runId: string) => void = () => {};
  onOpenSubject: (localId: string, environmentId: string, subject: WorkflowRunSubject) => void = () => {};
  onOpenLabs: () => void = () => {};

  @State @Watch('rebuildPanelState') pickedTab: string = '';
  @State @Watch('rebuildPanelState') selectedKind: string | null = null;
  @State @Watch('rebuildPanelState') showSkippedByEnv: Record<string, boolean> = {};
  @State nowMs: number = Date.now();
  @State pullRefreshing: boolean = false;
  @State panelState: WorkflowPanelComputed = emptyWorkflowPanelState();

  private alive: boolean = false;
  private clockTimer: number = -1;
  private pullResetTimer: number = -1;

  aboutToAppear(): void {
    this.alive = true;
    this.nowMs = Date.now();
    this.rebuildPanelState();
    this.clockTimer = setInterval(() => {
      if (this.alive) {
        this.nowMs = Date.now();
      }
    }, 60000) as number;
  }

  aboutToDisappear(): void {
    this.alive = false;
    if (this.clockTimer !== -1) {
      clearInterval(this.clockTimer);
      this.clockTimer = -1;
    }
    if (this.pullResetTimer !== -1) {
      clearTimeout(this.pullResetTimer);
      this.pullResetTimer = -1;
    }
  }

  private rebuildPanelState(): void {
    this.panelState = this.computeState();
  }

  private onRefreshTickChange(): void {
    if (!this.alive) return;
    this.nowMs = Date.now();
    this.rebuildPanelState();
    if (this.pullRefreshing) {
      this.pullRefreshing = false;
    }
  }

  private triggerRefresh(): void {
    this.nowMs = Date.now();
    this.onRefresh();
  }

  private handlePullRefresh(): void {
    this.pullRefreshing = true;
    this.triggerRefresh();
    if (this.pullResetTimer !== -1) {
      clearTimeout(this.pullResetTimer);
    }
    this.pullResetTimer = setTimeout(() => {
      this.pullResetTimer = -1;
      if (this.alive) {
        this.pullRefreshing = false;
      }
    }, 600) as number;
  }

  private selectTab(tab: WorkflowListTab): void {
    this.pickedTab = tab;
    this.rebuildPanelState();
  }

  private pickKind(kind: string | null): void {
    this.pickedTab = 'needs-you';
    if (kind === null) {
      this.selectedKind = null;
      this.rebuildPanelState();
      return;
    }
    this.selectedKind = this.selectedKind === kind ? null : kind;
    this.rebuildPanelState();
  }

  private selectedKindKey(): string {
    if (this.selectedKind === null) return 'all';
    if (this.selectedKind === WORKFLOW_OTHER_KIND) return 'other';
    return 'decl:' + this.selectedKind;
  }

  private toggleShowSkipped(localId: string): void {
    const next: Record<string, boolean> = {};
    const keys = Object.keys(this.showSkippedByEnv);
    for (let i = 0; i < keys.length; i += 1) {
      next[keys[i]] = this.showSkippedByEnv[keys[i]];
    }
    next[localId] = this.showSkippedByEnv[localId] !== true;
    this.showSkippedByEnv = next;
    this.rebuildPanelState();
  }

  private computeState(): WorkflowPanelComputed {
    const allEntries = this.entries || [];
    const enabledEntries: WorkflowEnvironmentSnapshotEntry[] = [];
    let connectedCount = 0;
    let hasAnyRuns = false;
    let anyLoading = false;
    let totalRegisteredWorkflows = 0;

    for (let i = 0; i < allEntries.length; i += 1) {
      const entry = allEntries[i];
      if (entry.connected) connectedCount += 1;
      if (entry.workflowsEnabled) {
        enabledEntries.push(entry);
        if (entry.loading) anyLoading = true;
        if (entry.snapshot !== undefined) {
          if (entry.snapshot.runs.length > 0 || hasUnlistedWorkflowItems(entry.snapshot.unlisted)) {
            hasAnyRuns = true;
          }
          totalRegisteredWorkflows += entry.snapshot.workflows.length;
        }
      }
    }

    let openingTab: WorkflowListTab = 'all';
    for (let t = 0; t < TAB_ORDER.length; t += 1) {
      const candidate = TAB_ORDER[t];
      let matched = false;
      for (let i = 0; i < enabledEntries.length; i += 1) {
        const snap = enabledEntries[i].snapshot;
        if (snap === undefined || snap.runs.length === 0) continue;
        const visible = listedWorkflowRuns(snap.runs, false);
        const tabForEnv = defaultWorkflowListTab(
          groupWorkflowRuns(snap.workflows, visible.runs, snap.questions)
        );
        if (tabForEnv === candidate) {
          matched = true;
          break;
        }
      }
      if (matched) {
        openingTab = candidate;
        break;
      }
    }

    const activeTab: WorkflowListTab =
      this.pickedTab === 'needs-you' || this.pickedTab === 'running' || this.pickedTab === 'all'
        ? this.pickedTab as WorkflowListTab
        : openingTab;

    let needsYouCount = 0;
    let totalUnlistedRuns = 0;
    let totalUnlistedQuestions = 0;
    const kindSources: WorkflowQuestionKindSource[] = [];
    const sections: WorkflowEnvSectionModel[] = [];
    let hasVisibleContent = false;

    for (let i = 0; i < enabledEntries.length; i += 1) {
      const entry = enabledEntries[i];
      const snap = entry.snapshot;
      const showSkipped = this.showSkippedByEnv[entry.localId] === true;
      if (snap === undefined) {
        sections.push({
          entry,
          nodes: [],
          skippedCount: 0,
          showSkipped,
          totalRuns: 0,
          registeredWorkflows: 0,
          definitionProblem: '',
          unlistedRuns: 0,
          unlistedQuestions: 0,
          unlistedNotice: ''
        });
        continue;
      }

      const unlistedRuns = snap.unlisted !== undefined ? snap.unlisted.runs : 0;
      const unlistedQuestions = snap.unlisted !== undefined ? snap.unlisted.questions : 0;
      const unlistedNotice = workflowUnlistedNotice(snap.unlisted);
      totalUnlistedRuns += unlistedRuns;
      totalUnlistedQuestions += unlistedQuestions;

      const defaultVisible = listedWorkflowRuns(snap.runs, false);
      const defaultLists = workflowRunLists(
        groupWorkflowRuns(snap.workflows, defaultVisible.runs, snap.questions)
      );
      const envNeedsYou = workflowRunsForTab(defaultLists, 'needs-you');
      needsYouCount += envNeedsYou.length;
      kindSources.push({ workflows: snap.workflows, nodes: envNeedsYou });

      const tabVisible = listedWorkflowRuns(snap.runs, activeTab === 'all' && showSkipped);
      const tabLists = workflowRunLists(
        groupWorkflowRuns(snap.workflows, tabVisible.runs, snap.questions)
      );
      const inTab = workflowRunsForTab(tabLists, activeTab);
      const effectiveKind: string | null = activeTab === 'needs-you' ? this.selectedKind : null;
      const filtered = effectiveKind === null
        ? inTab
        : inTab.filter((node: WorkflowRunNode) => workflowRunAsksKind(snap.workflows, node, effectiveKind));

      if (filtered.length > 0 || (activeTab === 'all' && tabVisible.skipped > 0) || unlistedNotice !== '') {
        hasVisibleContent = true;
      }

      sections.push({
        entry,
        nodes: filtered,
        skippedCount: tabVisible.skipped,
        showSkipped,
        totalRuns: snap.runs.length,
        registeredWorkflows: snap.workflows.length,
        definitionProblem: snap.definition !== undefined && snap.definition.problem !== null
          ? snap.definition.problem.trim()
          : '',
        unlistedRuns,
        unlistedQuestions,
        unlistedNotice
      });
    }

    const kinds = activeTab === 'needs-you'
      ? workflowQuestionKinds(kindSources, this.selectedKind)
      : [];

    return {
      enabledEntries,
      connectedCount,
      hasAnyRuns,
      anyLoading,
      activeTab,
      needsYouCount,
      totalUnlistedRuns,
      totalUnlistedQuestions,
      kinds,
      sections,
      hasVisibleContent,
      totalRegisteredWorkflows
    };
  }

  private tabItems(needsYouCount: number): WorkflowTabItem[] {
    const hasUnlisted = this.panelState.totalUnlistedRuns > 0 || this.panelState.totalUnlistedQuestions > 0;
    const needsLabel = needsYouCount > 0
      ? '待你处理 ' + String(needsYouCount) + (hasUnlisted ? '+' : '')
      : (hasUnlisted ? '待你处理 +' : '待你处理');
    return [
      { value: 'needs-you', label: needsLabel },
      { value: 'running', label: '运行中' },
      { value: 'all', label: '全部' }
    ];
  }

  private emptyTabMessage(tab: WorkflowListTab): string {
    if (tab === 'needs-you') {
      return this.selectedKind !== null
        ? '当前类型下没有待你处理的提问。'
        : '当前没有待你处理的工作流。';
    }
    if (tab === 'running') {
      return '当前没有正在运行的工作流。';
    }
    return '暂无工作流运行记录。';
  }

  @Builder
  header() {
    Row({ space: Space.xs }) {
      Text('工作流')
        .fontSize(FontSize.title)
        .lineHeight(LineHeight.title)
        .fontWeight(Weight.semibold)
        .fontColor($r('app.color.ink'))
        .layoutWeight(1)
      AppButton({
        label: '刷新',
        kind: 'text',
        compact: true,
        onTap: () => this.triggerRefresh()
      })
    }
    .width('100%')
    .constraintSize({ minHeight: Sizes.topBar })
    .padding({ left: Space.page, right: Space.xs, top: Space.xxs, bottom: Space.xxs })
    .alignItems(VerticalAlign.Center)
  }

  private sectionRenderKey(section: WorkflowEnvSectionModel): string {
    const nodeParts: string[] = [];
    for (let i = 0; i < section.nodes.length; i += 1) {
      const n = section.nodes[i];
      nodeParts.push(
        n.run.runId + '@' + n.run.updatedAt + ':' + n.run.status + ':' +
          String(n.questions.length) + ':' + progressSignature(n.run.progress) + ':' + n.run.title
      );
    }
    return section.entry.localId + ':' + this.panelState.activeTab + ':' + this.selectedKindKey() + ':' +
      (this.panelState.enabledEntries.length > 1 ? 'm' : 's') + ':' +
      String(section.skippedCount) + ':' + (section.showSkipped ? '1' : '0') + ':' +
      String(section.unlistedRuns) + ':' + String(section.unlistedQuestions) + ':' +
      section.entry.error + ':' + (section.entry.loading ? '1' : '0') + ':' +
      (section.entry.connected ? '1' : '0') + ':' + section.definitionProblem + ':' +
      String(this.refreshTick) + ':' + String(Math.floor(this.nowMs / 60000)) + ':' + nodeParts.join('|');
  }

  @Builder
  segmentedTabs() {
    Row({ space: 2 }) {
      ForEach(
        this.tabItems(this.panelState.needsYouCount),
        (item: WorkflowTabItem) => {
          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Text(item.label)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontWeight(this.panelState.activeTab === item.value ? Weight.semibold : Weight.medium)
              .fontColor(this.panelState.activeTab === item.value ? $r('app.color.ink') : $r('app.color.muted'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .layoutWeight(1)
          .height(34)
          .borderRadius(Radius.full)
          .backgroundColor(this.panelState.activeTab === item.value ? $r('app.color.card') : Color.Transparent)
          .accessibilityText(item.label + (this.panelState.activeTab === item.value ? '，已选中' : ''))
          .onClick(() => this.selectTab(item.value))
        },
        (item: WorkflowTabItem) =>
          item.value + ':' + item.label + ':' + (this.panelState.activeTab === item.value ? '1' : '0')
      )
    }
    .width('100%')
    .height(40)
    .padding(3)
    .borderRadius(Radius.full)
    .backgroundColor($r('app.color.tab_bar_bg'))
    .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
  }

  @Builder
  kindFilterRow() {
    Scroll() {
      Row({ space: Space.xs }) {
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text('全部')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(this.selectedKind === null ? Weight.semibold : Weight.medium)
            .fontColor(this.selectedKind === null ? $r('app.color.primary_text') : $r('app.color.ink'))
            .maxLines(1)
        }
        .height(32)
        .padding({ left: 12, right: 12 })
        .borderRadius(Radius.full)
        .backgroundColor(this.selectedKind === null ? $r('app.color.info_bg') : $r('app.color.card'))
        .border({
          width: Sizes.hairline,
          color: this.selectedKind === null ? $r('app.color.primary') : $r('app.color.border'),
          radius: Radius.full
        })
        .accessibilityText('全部' + (this.selectedKind === null ? '，已选中' : ''))
        .onClick(() => this.pickKind(null))

        ForEach(
          this.panelState.kinds,
          (item: WorkflowQuestionKind) => {
            Button({ type: ButtonType.Normal, stateEffect: true }) {
              Text((item.label !== null && item.label !== '' ? item.label : '其他') + ' ' + String(item.count))
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(this.selectedKind === item.kind ? Weight.semibold : Weight.medium)
                .fontColor(this.selectedKind === item.kind ? $r('app.color.primary_text') : $r('app.color.ink'))
                .maxLines(1)
            }
            .height(32)
            .padding({ left: 12, right: 12 })
            .borderRadius(Radius.full)
            .backgroundColor(this.selectedKind === item.kind ? $r('app.color.info_bg') : $r('app.color.card'))
            .border({
              width: Sizes.hairline,
              color: this.selectedKind === item.kind ? $r('app.color.primary') : $r('app.color.border'),
              radius: Radius.full
            })
            .accessibilityText(
              (item.label !== null && item.label !== '' ? item.label : '其他') + ' ' + String(item.count) +
                (this.selectedKind === item.kind ? '，已选中' : '')
            )
            .onClick(() => this.pickKind(item.kind))
          },
          (item: WorkflowQuestionKind) =>
            (item.kind === WORKFLOW_OTHER_KIND ? 'other' : 'decl:' + item.kind) + ':' +
              (item.label ?? '') + ':' + String(item.count) + ':' + (this.selectedKind === item.kind ? '1' : '0')
        )
      }
      .alignItems(VerticalAlign.Center)
    }
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Off)
    .align(Alignment.Start)
    .width('100%')
  }

  @Builder
  runRow(entry: WorkflowEnvironmentSnapshotEntry, node: WorkflowRunNode, isFirst: boolean) {
    Column({ space: 6 }) {
      Row({ space: Space.xs }) {
        WorkflowChip({ name: node.run.workflow })
        Text(node.run.workflow)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        StatusBadge({
          text: this.stateOf(node).word,
          tone: workflowBadgeTone(this.stateOf(node).tone)
        })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text(node.run.title)
        .fontSize(FontSize.body)
        .lineHeight(LineHeight.body)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.ink'))
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')

      if (node.run.subject !== undefined) {
        this.subjectLink(entry, node.run.subject)
      }

      if (node.run.progress !== undefined && workflowRunProgressSummary(node.run.progress) !== '') {
        this.progressRow(node, node.run.progress)
      }

      Row({ space: Space.xs }) {
        Text(workflowRunNow(node))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        Text(relativeTime(node.run.updatedAt, this.nowMs))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted_tertiary'))
          .flexShrink(0)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
    .alignItems(HorizontalAlign.Start)
    .border({
      width: { top: isFirst ? 0 : Sizes.hairline },
      color: { top: $r('app.color.separator') }
    })
    .accessibilityGroup(true)
    .accessibilityText(node.run.title + '，' + this.stateOf(node).word)
    .onClick(() => {
      this.onOpenRun(entry.localId, entry.environmentId, node.run.runId);
    })
  }

  private stateOf(node: WorkflowRunNode): WorkflowRunStateView {
    return workflowRunState(node);
  }

  private progressFilledCount(node: WorkflowRunNode, progress: WorkflowRunProgress): number {
    const slots = PROGRESS_TRACK_SLOTS.length;
    const ended = node.run.endedAt !== null;
    return Math.min(progress.done, ended ? slots : slots - 1);
  }

  private progressDotColor(node: WorkflowRunNode, progress: WorkflowRunProgress, slotIndex: number): Resource {
    const ended = node.run.endedAt !== null;
    const filled = this.progressFilledCount(node, progress);
    const tone = this.stateOf(node).tone;
    if (!ended && slotIndex === filled) {
      if (tone === 'input') return $r('app.color.warning');
      if (tone === 'failed' || progress.failed > 0) return $r('app.color.danger');
      if (tone === 'working') return $r('app.color.primary');
      return $r('app.color.muted');
    }
    if (slotIndex < filled) {
      if (ended && tone === 'done') return $r('app.color.success');
      if (ended && tone === 'failed') return $r('app.color.danger');
      return $r('app.color.ink');
    }
    return $r('app.color.border');
  }

  @Builder
  progressRow(node: WorkflowRunNode, progress: WorkflowRunProgress) {
    Row({ space: Space.xs }) {
      Row({ space: 4 }) {
        ForEach(
          PROGRESS_TRACK_SLOTS,
          (slot: number) => {
            Row()
              .width(node.run.endedAt === null && slot === this.progressFilledCount(node, progress) ? 7 : 5)
              .height(node.run.endedAt === null && slot === this.progressFilledCount(node, progress) ? 7 : 5)
              .borderRadius(Radius.full)
              .backgroundColor(this.progressDotColor(node, progress, slot))
          },
          (slot: number) =>
            node.run.runId + ':slot:' + String(slot) + ':' + progressSignature(progress) + ':' +
              (node.run.endedAt === null ? 'live' : 'ended') + ':' + this.stateOf(node).tone
        )
      }
      .alignItems(VerticalAlign.Center)
      .flexShrink(0)
      .accessibilityLevel('no')

      Text(workflowRunProgressSummary(progress))
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontColor(progress.failed > 0 ? $r('app.color.danger') : $r('app.color.muted'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  subjectLink(entry: WorkflowEnvironmentSnapshotEntry, subject: WorkflowRunSubject) {
    Button({ type: ButtonType.Normal, stateEffect: true }) {
      Text(workflowSubjectLine(subject))
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.primary_text'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .backgroundColor(Color.Transparent)
    .padding({ top: 2, bottom: 2, left: 0, right: Space.xs })
    .constraintSize({ minHeight: 24 })
    .onClick(() => {
      this.onOpenSubject(entry.localId, entry.environmentId, subject);
    })
  }

  @Builder
  envSection(section: WorkflowEnvSectionModel, showEnvHeader: boolean, activeTab: WorkflowListTab) {
    Column({ space: Space.xs }) {
      if (showEnvHeader) {
        SectionHeader({
          title: section.entry.label || section.entry.environmentId,
          showRule: true
        })
      }

      if (section.entry.error !== '') {
        Column({ space: Space.xs }) {
          Text(section.entry.error)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.danger'))
            .width('100%')
          Row() {
            AppButton({
              label: '重试',
              kind: 'secondary',
              compact: true,
              onTap: () => this.triggerRefresh()
            })
          }
          .width('100%')
        }
        .width('100%')
        .padding(Space.sm)
        .backgroundColor($r('app.color.danger_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.card })
        .borderRadius(Radius.card)
      }

      if (section.definitionProblem !== '') {
        Text('工作流定义提示：' + section.definitionProblem)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.warning'))
          .width('100%')
          .padding(Space.sm)
          .backgroundColor($r('app.color.warning_bg'))
          .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
          .borderRadius(Radius.tool)
      }

      if (section.unlistedNotice !== '') {
        Column({ space: 4 }) {
          Row({ space: Space.xs }) {
            StatusBadge({ text: '列表已截断', tone: 'warning' })
            if (section.unlistedRuns > 0) {
              Text('另有 ' + String(section.unlistedRuns) + ' 个运行未展开')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.warning'))
            }
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          Text(section.unlistedNotice)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
        }
        .width('100%')
        .padding(Space.sm)
        .backgroundColor($r('app.color.warning_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
        .borderRadius(Radius.tool)
        .alignItems(HorizontalAlign.Start)
      }

      if (section.entry.loading && section.entry.snapshot === undefined) {
        Row({ space: Space.xs }) {
          LoadingProgress()
            .width(18)
            .height(18)
            .color($r('app.color.muted'))
          Text('正在加载工作流运行…')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
        }
        .width('100%')
        .padding(Space.md)
        .backgroundColor($r('app.color.card'))
        .borderRadius(Radius.card)
        .alignItems(VerticalAlign.Center)
      } else if (!section.entry.connected && section.entry.snapshot === undefined && section.entry.error === '') {
        Text('环境当前未连接，恢复连接后将自动同步工作流。')
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted'))
          .width('100%')
          .padding(Space.md)
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.card)
      }

      if (section.nodes.length > 0) {
        GroupCard() {
          ForEach(
            section.nodes,
            (node: WorkflowRunNode, index: number) => {
              this.runRow(section.entry, node, index === 0)
            },
            (node: WorkflowRunNode, index: number) =>
              section.entry.localId + ':' + node.run.runId + ':' + node.run.updatedAt + ':' +
                node.run.status + ':' + String(node.questions.length) + ':' +
                progressSignature(node.run.progress) + ':' + String(index) + ':' +
                String(Math.floor(this.nowMs / 60000))
          )
        }
      }

      if (activeTab === 'all' && section.skippedCount > 0) {
        Row() {
          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Text(section.showSkipped ? '隐藏已跳过' : '显示 ' + String(section.skippedCount) + ' 条已跳过')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.muted'))
          }
          .backgroundColor($r('app.color.card'))
          .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
          .borderRadius(Radius.full)
          .height(32)
          .padding({ left: Space.sm, right: Space.sm })
          .onClick(() => this.toggleShowSkipped(section.entry.localId))
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)
        .padding({ top: Space.xxs, bottom: Space.xxs })
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  contentBody() {
    Column({ space: Space.sm }) {
      if ((this.entries || []).length === 0) {
        WorkflowEmptyCard({
          title: '尚未连接环境',
          detail: '请先连接一个 T3 Code 环境，即可在此查看工作流进度并处理等待确认的提问。',
          showLabsButton: false,
          showRefreshButton: false,
          onOpenLabs: () => this.onOpenLabs(),
          onRefresh: () => this.triggerRefresh()
        })
      } else if (this.panelState.connectedCount === 0 && !this.panelState.hasAnyRuns) {
        WorkflowEmptyCard({
          title: '尚未连接环境',
          detail: '当前没有已连接的在线环境。请先恢复连接或检查服务端状态后再查看工作流。',
          showLabsButton: false,
          showRefreshButton: true,
          onOpenLabs: () => this.onOpenLabs(),
          onRefresh: () => this.triggerRefresh()
        })
      } else if (this.panelState.enabledEntries.length === 0) {
        WorkflowEmptyCard({
          title: '尚未开启工作流',
          detail: '已连接的环境尚未启用持久化工作流实验功能。请前往实验室开启「工作流」开关。',
          showLabsButton: true,
          showRefreshButton: false,
          onOpenLabs: () => this.onOpenLabs(),
          onRefresh: () => this.triggerRefresh()
        })
      } else if (!this.panelState.hasAnyRuns) {
        ForEach(
          this.panelState.sections,
          (section: WorkflowEnvSectionModel) => {
            if (section.entry.error !== '' || (section.entry.loading && section.entry.snapshot === undefined) ||
              section.definitionProblem !== '') {
              this.envSection(section, this.panelState.enabledEntries.length > 1, this.panelState.activeTab)
            }
          },
          (section: WorkflowEnvSectionModel) =>
            'empty:' + this.sectionRenderKey(section)
        )
        if (!this.panelState.anyLoading) {
          WorkflowEmptyCard({
            title: '暂无工作流运行',
            detail: this.panelState.totalRegisteredWorkflows > 0
              ? '已发现 ' + String(this.panelState.totalRegisteredWorkflows) +
                ' 个工作流定义，但目前尚无运行记录。在电脑端触发运行后会实时同步到此列表。'
              : '工作流可将智能体、代码步骤、定时休眠与人工确认串联为可断点恢复的运行。请在电脑端「工作流 → 定义」中创建并触发。',
            showLabsButton: false,
            showRefreshButton: true,
            onOpenLabs: () => this.onOpenLabs(),
            onRefresh: () => this.triggerRefresh()
          })
        }
      } else {
        this.segmentedTabs()

        if (this.panelState.activeTab === 'needs-you' && this.panelState.kinds.length > 0) {
          this.kindFilterRow()
        }

        ForEach(
          this.panelState.sections,
          (section: WorkflowEnvSectionModel) => {
            if (section.nodes.length > 0 ||
              (this.panelState.activeTab === 'all' && section.skippedCount > 0) ||
              section.unlistedNotice !== '' ||
              section.entry.error !== '' ||
              (section.entry.loading && section.entry.snapshot === undefined) ||
              section.definitionProblem !== '') {
              this.envSection(section, this.panelState.enabledEntries.length > 1, this.panelState.activeTab)
            }
          },
          (section: WorkflowEnvSectionModel) => this.sectionRenderKey(section)
        )

        if (!this.panelState.hasVisibleContent && !this.panelState.anyLoading) {
          Column({ space: Space.sm }) {
            Text(this.emptyTabMessage(this.panelState.activeTab))
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .textAlign(TextAlign.Center)
            if (this.panelState.activeTab === 'needs-you' && this.selectedKind !== null) {
              AppButton({
                label: '查看全部提问类型',
                kind: 'secondary',
                compact: true,
                onTap: () => this.pickKind(null)
              })
            }
          }
          .width('100%')
          .padding({ left: Space.md, right: Space.md, top: Space.xl, bottom: Space.xl })
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.card)
          .alignItems(HorizontalAlign.Center)
        }
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: this.bottomInset })
  }

  build() {
    Column({ space: 0 }) {
      this.header()
      Refresh({ refreshing: $$this.pullRefreshing }) {
        Scroll() {
          this.contentBody()
        }
        .width('100%')
        .height('100%')
        .scrollBar(BarState.Off)
        .align(Alignment.TopStart)
        .clipContent(ContentClipMode.SAFE_AREA)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
      }
      .width('100%')
      .layoutWeight(1)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
      .onRefreshing(() => {
        this.handlePullRefresh();
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .foregroundColor($r('app.color.ink'))
    .opacity(1)
  }
}
