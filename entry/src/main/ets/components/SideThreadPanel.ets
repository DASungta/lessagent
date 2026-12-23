import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { T3Client } from '../services/T3Client';
import { ChatMessage, ThreadState } from '../protocol/Wire';
import { parseThreadHandoff, ProjectView, threadComposerReadOnlyReason, threadView } from '../protocol/Projects';
import { isLinkedThreadWorking } from '../protocol/LinkedThread';
import { shouldHoldForegroundStream } from '../protocol/PowerPolicy';
import {
  ForkProvenanceView,
  parseThreadForkProvenance,
  sideThreadComposer,
  sideThreadKindLabel,
  SideThreadTarget
} from '../protocol/SideThread';
import {
  activityLines,
  ActivityLine,
  activitySummary,
  emptyWorkMap,
  extractGeneratedImagePaths,
  extractToolOutputImageCount,
  extractViewedImagePath,
  formatMessageTimestamp,
  formatTurnItemExpandedOutput,
  groupWorkByMessage,
  MessageWorkMap,
  resolveExpandedActivityBody,
  TurnWorkGroup
} from '../protocol/ThreadItems';
import { MarkdownMediaBlock, MarkdownView } from './MarkdownView';
import { iconForActivityKind } from './ThreadActivity';
import { ResolvedMarkdownMedia, toolOutputImageSource, viewedImageMarkdownSource } from '../protocol/Markdown';
import { AppButton } from './ui/AppButton';
import { StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

@Component
export struct SideThreadPanel {
  @StorageLink('t3Foreground') @Watch('foregroundChanged') foreground: boolean = true;
  @Prop @Watch('onTargetChanged') target: SideThreadTarget | undefined = undefined;
  ownerClient: T3Client | undefined = undefined;
  @Prop @Watch('onTargetChanged') ownerReady: boolean = false;
  onClose: () => void = () => {};
  onOpenInMain: () => void = () => {};
  onOpenForkSource: ((threadId: string) => void) | undefined = undefined;
  onCopy: (text: string) => void = () => {};
  onOpenLink: (url: string) => void = () => {};
  onOpenImage: (source: string) => void = () => {};
  onShareMedia: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToGallery: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToFile: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  downloadLocalMedia: ((url: string, kind: string, displayPath: string, source?: string) => Promise<string>) | undefined = undefined;

  @State private threadTitle: string = '';
  @State private messages: ChatMessage[] = [];
  @State private workMap: MessageWorkMap = emptyWorkMap();
  @State private hasMoreHistory: boolean = false;
  @State private loadingOlder: boolean = false;
  @State private loading: boolean = true;
  @State private working: boolean = false;
  @State private errorText: string = '';
  @State private prompt: string = '';
  @State private sending: boolean = false;
  @State private readOnlyReason: string = '';
  @State private forkProvenance: ForkProvenanceView | undefined = undefined;
  @State private expandedGroups: Record<string, boolean> = {};
  @State private expandedItems: Record<string, boolean> = {};
  @State private itemBodies: Record<string, string> = {};
  @State private itemImages: Record<string, string[]> = {};
  @State private itemLoading: Record<string, boolean> = {};

  private state: ThreadState | undefined = undefined;
  private cancelStream: (() => void) | undefined = undefined;
  private streamSeq: number = 0;
  private loadOlderSeq: number = 0;
  private alive: boolean = false;
  private scroller: Scroller = new Scroller();

  aboutToAppear(): void {
    this.alive = true;
    this.startSubscription();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.stopSubscription();
  }

  private foregroundChanged(): void {
    if (!this.foreground) {
      this.stopSubscription();
      return;
    }
    if (this.alive) {
      const sameThread = !!this.target && this.state?.threadId === this.target.threadId && this.messages.length > 0;
      this.startSubscription(sameThread);
    }
  }

  private onTargetChanged(): void {
    if (!this.alive) return;
    const sameThread = !!this.target && this.state?.threadId === this.target.threadId && this.messages.length > 0;
    this.startSubscription(sameThread);
  }

  private stopSubscription(): void {
    this.streamSeq += 1;
    this.loadOlderSeq += 1;
    this.loadingOlder = false;
    this.itemLoading = {};
    if (this.cancelStream) {
      const cancel = this.cancelStream;
      this.cancelStream = undefined;
      cancel();
    }
  }

  private sideThreadCwd(): string {
    const state = this.state;
    if (state) {
      if (typeof state.details.worktreePath === 'string' && state.details.worktreePath.trim()) {
        return state.details.worktreePath.trim();
      }
      if (typeof state.details.workspaceRoot === 'string' && state.details.workspaceRoot.trim()) {
        return state.details.workspaceRoot.trim();
      }
      const projectId = typeof state.details.projectId === 'string' ? state.details.projectId : '';
      if (projectId && this.ownerClient) {
        const project = this.ownerClient.shell.projects.find((entry: ProjectView) => entry.id === projectId);
        if (project && project.workspaceRoot.trim()) return project.workspaceRoot.trim();
      }
    }
    return this.ownerClient ? this.ownerClient.threadCwd() : '';
  }

  private sideMediaScopeKey(): string {
    return (this.target?.threadId || '') + ':' + (this.ownerClient ? this.ownerClient.generationValue() : 0) + ':' + (this.ownerReady ? '1' : '0');
  }

  private currentReadOnlyReason(): string {
    const target = this.target;
    const state = this.state;
    if (state && Object.keys(state.details).length > 0 && (!target || state.threadId === target.threadId)) {
      try {
        const reason = threadComposerReadOnlyReason(threadView(state.details));
        if (reason) return reason;
      } catch (_) {
        const details = state.details;
        const handoff = parseThreadHandoff(details.handoff);
        if (handoff !== undefined) {
          if (handoff.status === 'departing') {
            return '此会话正在迁移至目标机器，暂不可发送新消息（未发送草稿已保留）';
          }
          if (handoff.status === 'departed') {
            return '此会话已迁移至目标机器，请前往目标会话继续';
          }
        }
        const creationSource = typeof details.creationSource === 'string' ? details.creationSource : '';
        const lineage = details.lineage !== undefined && details.lineage !== null &&
          typeof details.lineage === 'object' && !Array.isArray(details.lineage)
          ? details.lineage as Record<string, Object>
          : undefined;
        const relationship = lineage && typeof lineage.relationshipToParent === 'string'
          ? lineage.relationshipToParent
          : '';
        if (details.isProviderNativeSubagent === true ||
          (creationSource === 'provider' && relationship === 'subagent')) {
          return '此子智能体由 Provider 原生管理，仅支持只读查看';
        }
      }
    }
    const owner = this.ownerClient;
    if (owner && target && typeof owner.threadReadOnlyReason === 'function') {
      const ownerReason = owner.threadReadOnlyReason(target.threadId);
      if (ownerReason) return ownerReason;
    }
    if (target && sideThreadComposer(target.kind) === 'read-only') {
      return '由 Provider 创建的子会话仅支持查看，不接受直接发送消息。';
    }
    return '';
  }

  private effectiveReadOnlyReason(): string {
    const trackedLength = this.readOnlyReason.length;
    return trackedLength >= 0 ? this.currentReadOnlyReason() : '';
  }

  private resolveForkProvenance(): ForkProvenanceView | undefined {
    const state = this.state;
    const target = this.target;
    const owner = this.ownerClient;
    const knownThreads = owner && owner.shell ? owner.shell.threads : undefined;
    const fallbackEnvId = target ? target.environmentId : '';
    const fallbackEnvLabel = target ? target.environmentLabel : '';
    if (state && Object.keys(state.details).length > 0 && (!target || state.threadId === target.threadId)) {
      const fromDetails = parseThreadForkProvenance(
        state.details,
        knownThreads,
        fallbackEnvId,
        fallbackEnvLabel
      );
      if (fromDetails !== undefined) return fromDetails;
    }
    return target ? target.forkedFrom : undefined;
  }

  private openForkSource(): void {
    const provenance = this.forkProvenance;
    if (!provenance || !provenance.canOpenSource || !provenance.sourceThreadId) return;
    if (this.onOpenForkSource !== undefined) {
      this.onOpenForkSource(provenance.sourceThreadId);
    }
  }

  private syncViewFromState(): void {
    const state = this.state;
    if (!state) return;
    const title = typeof state.details.title === 'string' && state.details.title.trim()
      ? state.details.title.trim() : '';
    if (title) this.threadTitle = title;
    this.messages = state.messages.slice();
    this.workMap = groupWorkByMessage(state.items, state.runs, state.checkpoints, state.messages);
    this.hasMoreHistory = state.hasMoreHistory;
    this.working = isLinkedThreadWorking(state.runs);
    this.readOnlyReason = this.currentReadOnlyReason();
    this.forkProvenance = this.resolveForkProvenance();
  }

  private startSubscription(preserveMessages: boolean = false, allowIncremental: boolean = true): void {
    this.stopSubscription();
    const seq = this.streamSeq;
    const target = this.target;
    const owner = this.ownerClient;
    if (!preserveMessages) {
      this.threadTitle = target?.title || '';
      this.messages = [];
      this.workMap = emptyWorkMap();
      this.hasMoreHistory = false;
      this.expandedGroups = {};
      this.expandedItems = {};
      this.itemBodies = {};
      this.itemImages = {};
      this.itemLoading = {};
      this.readOnlyReason = '';
      this.forkProvenance = target ? target.forkedFrom : undefined;
    }
    this.errorText = '';
    this.working = false;
    if (!this.foreground) {
      this.loading = false;
      this.readOnlyReason = this.currentReadOnlyReason();
      return;
    }
    if (!target || !owner) {
      this.loading = false;
      this.errorText = '未找到目标会话';
      this.readOnlyReason = this.currentReadOnlyReason();
      return;
    }
    if (!shouldHoldForegroundStream(this.foreground, this.alive, this.ownerReady && owner.ready)) {
      this.loading = false;
      if (!this.ownerReady || !owner.ready) {
        this.errorText = '当前环境未连接，请等待重连后重试';
      }
      this.readOnlyReason = this.currentReadOnlyReason();
      return;
    }
    this.loading = !preserveMessages || this.messages.length === 0;
    if (!this.state || this.state.threadId !== target.threadId || !preserveMessages) {
      this.state = new ThreadState(target.threadId);
    }
    this.readOnlyReason = this.currentReadOnlyReason();
    const localState = this.state;
    const afterSequence: number | undefined =
      allowIncremental && preserveMessages && localState.cursor >= 0
        ? localState.cursor
        : undefined;
    const cancel = owner.subscribeSideThread(
      target.threadId,
      (frame: Object) => {
        if (seq !== this.streamSeq) return;
        try {
          if (preserveMessages) {
            localState.applyPreservingHistory(frame);
          } else {
            localState.apply(frame);
          }
          this.errorText = '';
          this.loading = false;
          this.syncViewFromState();
        } catch (error) {
          this.loading = false;
          this.errorText = (error as Error).message || '读取会话失败';
        }
      },
      () => {
        if (seq !== this.streamSeq) return;
        this.loading = false;
        this.cancelStream = undefined;
      },
      (error: Error) => {
        if (seq !== this.streamSeq) return;
        this.cancelStream = undefined;
        if (afterSequence !== undefined && this.alive && this.foreground && this.ownerReady && owner.ready) {
          this.startSubscription(true, false);
          return;
        }
        this.loading = false;
        this.errorText = error.message || '读取会话失败';
      },
      afterSequence
    );
    if (seq === this.streamSeq) {
      this.cancelStream = cancel;
    } else {
      cancel();
    }
  }

  private async loadOlder(): Promise<void> {
    const target = this.target;
    const owner = this.ownerClient;
    const state = this.state;
    if (!target || !owner || !state || !state.historyCursor || !state.hasMoreHistory || this.loadingOlder) return;
    this.loadingOlder = true;
    const seq = this.streamSeq;
    const olderSeq = ++this.loadOlderSeq;
    const startEpoch = state.historyEpoch;
    try {
      const page = await owner.sideThreadHistoryPage(target.threadId, state.historyCursor);
      if (seq !== this.streamSeq || olderSeq !== this.loadOlderSeq || this.state !== state || state.historyEpoch !== startEpoch) return;
      state.prependHistory(page.items);
      state.historyCursor = page.nextCursor;
      state.hasMoreHistory = page.hasMoreHistory;
      this.syncViewFromState();
    } catch (error) {
      if (seq === this.streamSeq && olderSeq === this.loadOlderSeq && this.state === state && state.historyEpoch === startEpoch) {
        this.errorText = (error as Error).message;
      }
    } finally {
      if (olderSeq === this.loadOlderSeq) this.loadingOlder = false;
    }
  }

  private async sendMessage(): Promise<void> {
    const target = this.target;
    const owner = this.ownerClient;
    const text = this.prompt.trim();
    if (!target || !owner || !text || this.sending) return;
    const readOnly = this.currentReadOnlyReason();
    if (readOnly) {
      this.readOnlyReason = readOnly;
      this.errorText = readOnly;
      return;
    }
    if (!this.ownerReady) return;
    this.sending = true;
    this.errorText = '';
    try {
      const preDispatchReadOnly = this.currentReadOnlyReason();
      if (preDispatchReadOnly) {
        this.readOnlyReason = preDispatchReadOnly;
        this.errorText = preDispatchReadOnly;
        return;
      }
      await owner.sendToSideThread(target.threadId, text);
      if (this.target && this.target.threadId === target.threadId) {
        this.prompt = '';
      }
    } catch (error) {
      this.readOnlyReason = this.currentReadOnlyReason();
      this.errorText = (error as Error).message || '发送失败';
    } finally {
      this.sending = false;
    }
  }

  private toggleGroup(key: string): void {
    const next: Record<string, boolean> = {};
    for (const k of Object.keys(this.expandedGroups)) next[k] = this.expandedGroups[k];
    next[key] = !next[key];
    this.expandedGroups = next;
  }

  private toggleItem(line: ActivityLine): void {
    const key = line.itemId || line.label + ':' + line.text.slice(0, 24);
    const nextExpanded: Record<string, boolean> = {};
    for (const k of Object.keys(this.expandedItems)) nextExpanded[k] = this.expandedItems[k];
    const opening = !nextExpanded[key];
    nextExpanded[key] = opening;
    this.expandedItems = nextExpanded;
    if (opening && line.itemId && this.itemBodies[line.itemId] === undefined && !this.itemLoading[line.itemId]) {
      void this.loadItemDetail(line);
    }
  }

  private async loadItemDetail(line: ActivityLine): Promise<void> {
    const target = this.target;
    const owner = this.ownerClient;
    if (!target || !owner || !line.itemId) return;
    const id = line.itemId;
    const loadingNext: Record<string, boolean> = {};
    for (const k of Object.keys(this.itemLoading)) loadingNext[k] = this.itemLoading[k];
    loadingNext[id] = true;
    this.itemLoading = loadingNext;
    const seq = this.streamSeq;
    try {
      const item = await owner.sideThreadItem(target.threadId, id);
      if (seq !== this.streamSeq) return;
      if (item) {
        const rawFetched = formatTurnItemExpandedOutput(item, '');
        const body = resolveExpandedActivityBody(line, rawFetched);
        const bodiesNext: Record<string, string> = {};
        for (const k of Object.keys(this.itemBodies)) bodiesNext[k] = this.itemBodies[k];
        bodiesNext[id] = body;
        this.itemBodies = bodiesNext;
        const imgSources: string[] = [];
        const viewed = extractViewedImagePath(item);
        if (viewed) {
          imgSources.push(viewedImageMarkdownSource(viewed));
        } else {
          const genPaths = extractGeneratedImagePaths(item);
          if (genPaths.length > 0) {
            for (const p of genPaths) imgSources.push(viewedImageMarkdownSource(p));
          } else {
            const count = extractToolOutputImageCount(item.output);
            for (let i = 0; i < count; i += 1) imgSources.push(toolOutputImageSource(id, i));
          }
        }
        if (imgSources.length > 0) {
          const imagesNext: Record<string, string[]> = {};
          for (const k of Object.keys(this.itemImages)) imagesNext[k] = this.itemImages[k];
          imagesNext[id] = imgSources;
          this.itemImages = imagesNext;
        }
      }
    } catch (_) {
    } finally {
      if (seq === this.streamSeq) {
        const doneLoading: Record<string, boolean> = {};
        for (const k of Object.keys(this.itemLoading)) {
          if (k !== id) doneLoading[k] = this.itemLoading[k];
        }
        this.itemLoading = doneLoading;
      }
    }
  }

  @Builder
  workGroupCard(groupKey: string, group: TurnWorkGroup) {
    Column({ space: Space.xs }) {
      Button({ type: ButtonType.Normal }) {
        Row({ space: Space.xs }) {
          Text((this.expandedGroups[groupKey] ? '▾ ' : '▸ ') + group.summary.label)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(String(group.items.length) + ' 步')
            .fontSize(FontSize.badge)
            .fontColor($r('app.color.muted'))
        }.width('100%').padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
      }
      .width('100%')
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.tool)
      .onClick(() => this.toggleGroup(groupKey))

      if (this.expandedGroups[groupKey]) {
        Column({ space: Space.xxs }) {
          ForEach(activityLines(group.items), (line: ActivityLine, idx: number) => {
            Column({ space: Space.xxs }) {
              Button({ type: ButtonType.Normal }) {
                Row({ space: Space.xs }) {
                  Row() {
                    Image(iconForActivityKind(activitySummary(line).icon))
                      .width(activitySummary(line).icon === 't3' ? 16 : 14)
                      .height(activitySummary(line).icon === 't3' ? 10 : 14)
                      .objectFit(ImageFit.Contain)
                      .opacity(0.85)
                      .accessibilityLevel('no')
                  }.width(17).height(15).justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
                  Text(activitySummary(line).title || line.label)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.ink'))
                    .layoutWeight(1)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  if (activitySummary(line).badge) {
                    Text(activitySummary(line).badge)
                      .fontSize(FontSize.badge)
                      .fontColor($r('app.color.muted'))
                  }
                }.width('100%').padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: Space.xxs })
              }
              .width('100%')
              .backgroundColor(Color.Transparent)
              .onClick(() => this.toggleItem(line))

              if (this.expandedItems[line.itemId || line.label + ':' + line.text.slice(0, 24)]) {
                if (line.itemId && this.itemLoading[line.itemId]) {
                  Text('正在加载完整输出…')
                    .fontSize(FontSize.caption)
                    .fontColor($r('app.color.muted'))
                    .padding({ left: Space.sm, right: Space.sm, bottom: Space.xs })
                    .width('100%')
                } else {
                  if (line.itemId && this.itemImages[line.itemId] && this.itemImages[line.itemId].length > 0) {
                    Column({ space: 6 }) {
                      ForEach(this.itemImages[line.itemId], (imgSrc: string, imgIdx: number) => {
                        MarkdownMediaBlock({
                          source: imgSrc,
                          alt: '图片',
                          scopeKey: this.sideMediaScopeKey(),
                          mediaReady: this.ownerReady && !!this.ownerClient && this.ownerClient.ready,
                          maxImageHeight: 220,
                          resolveMedia: this.ownerClient && this.target ? (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                            this.ownerClient!.markdownMediaUrlForThread(this.target!.threadId, source, this.sideThreadCwd(), refresh) : undefined,
                          downloadLocalMedia: this.downloadLocalMedia,
                          onOpenImage: this.onOpenImage,
                          onCopy: this.onCopy,
                          onShareMedia: this.onShareMedia,
                          onSaveMediaToGallery: this.onSaveMediaToGallery,
                          onSaveMediaToFile: this.onSaveMediaToFile
                        })
                      }, (imgSrc: string, imgIdx: number) => String(imgIdx) + ':' + imgSrc)
                    }.width('100%').padding({ left: Space.sm, right: Space.sm, bottom: Space.xs })
                  }
                  Text((line.itemId && this.itemBodies[line.itemId] !== undefined ? this.itemBodies[line.itemId] : line.text) || '无详细输出')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontFamily('monospace')
                    .fontColor($r('app.color.muted'))
                    .padding({ left: Space.sm, right: Space.sm, bottom: Space.xs })
                    .width('100%')
                    .copyOption(CopyOptions.LocalDevice)
                }
              }
            }
            .width('100%')
            .backgroundColor($r('app.color.control'))
            .borderRadius(Radius.tool)
          }, (line: ActivityLine, idx: number) => (line.itemId || String(idx)) + ':' + line.text.length + ':' +
            String(this.expandedItems[line.itemId || line.label + ':' + line.text.slice(0, 24)] === true) + ':' +
            String(this.itemBodies[line.itemId] !== undefined) + ':' +
            String(this.itemImages[line.itemId] ? this.itemImages[line.itemId].length : 0) + ':' +
            String(this.itemLoading[line.itemId] === true))
        }.width('100%').padding({ left: Space.xs })
      }
    }.width('100%')
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: this.threadTitle || (this.target ? sideThreadKindLabel(this.target.kind) : '子会话'),
        subtitle: (this.target ? sideThreadKindLabel(this.target.kind) : '') +
          (this.target?.environmentLabel ? ' · ' + this.target.environmentLabel : ''),
        showBack: true,
        closeStyle: true,
        backLabel: '关闭子会话面板',
        onBack: () => this.onClose()
      }) {
        Button('主视图', { type: ButtonType.Normal })
          .height(32)
          .fontSize(FontSize.caption)
          .fontColor($r('app.color.primary_text'))
          .backgroundColor(Color.Transparent)
          .padding({ left: Space.xs, right: Space.xs })
          .onClick(() => this.onOpenInMain())
      }

      if (this.forkProvenance !== undefined) {
        Row({ space: Space.xs }) {
          Image($r('app.media.ui_fork'))
            .width(14)
            .height(14)
            .objectFit(ImageFit.Contain)
            .opacity(0.75)
            .flexShrink(0)
            .accessibilityLevel('no')
          Column({ space: 2 }) {
            Text(this.forkProvenance.label)
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.ink'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
            if (this.forkProvenance.detail) {
              Text(this.forkProvenance.detail)
                .fontSize(FontSize.badge)
                .lineHeight(LineHeight.badge)
                .fontColor($r('app.color.muted'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .width('100%')
            }
          }
          .layoutWeight(1)
          .alignItems(HorizontalAlign.Start)
          if (this.forkProvenance.canOpenSource && this.onOpenForkSource !== undefined) {
            Button({ type: ButtonType.Capsule, stateEffect: true }) {
              Text('源会话')
                .fontSize(FontSize.badge)
                .lineHeight(LineHeight.badge)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.primary_text'))
            }
            .height(26)
            .padding({ left: Space.xs, right: Space.xs })
            .backgroundColor($r('app.color.info_bg'))
            .flexShrink(0)
            .accessibilityText('打开分支来源会话')
            .onClick(() => this.openForkSource())
          } else {
            StatusBadge({ text: '分支来源', tone: 'neutral' })
          }
        }
        .id('side-thread-fork-provenance')
        .width('100%')
        .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.xs })
        .backgroundColor($r('app.color.card'))
        .border({ width: { bottom: Sizes.hairline }, color: { bottom: $r('app.color.separator') } })
        .alignItems(VerticalAlign.Center)
      }

      Scroll(this.scroller) {
        Column({ space: Space.sm }) {
          if (this.loading && this.messages.length === 0) {
            Column({ space: Space.xs }) {
              LoadingProgress().width(28).height(28).color($r('app.color.primary'))
              Text('正在同步子会话…')
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.muted'))
            }
            .width('100%')
            .padding(Space.xl)
            .alignItems(HorizontalAlign.Center)
          }

          if (this.errorText) {
            Column({ space: Space.xs }) {
              Text(this.errorText)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.danger'))
                .width('100%')
            }
            .width('100%')
            .padding(Space.md)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
          }

          if (this.hasMoreHistory) {
            AppButton({
              label: this.loadingOlder ? '正在加载更早记录…' : '加载更早的记录',
              kind: 'secondary',
              compact: true,
              fill: true,
              disabled: this.loadingOlder,
              onTap: () => { void this.loadOlder(); }
            })
          }

          if (!this.loading && !this.errorText && this.messages.length === 0) {
            Column() {
              Text(this.effectiveReadOnlyReason() ? '暂无消息。' : '暂无消息，可在下方直接发消息或切到主视图继续。')
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontColor($r('app.color.muted'))
                .textAlign(TextAlign.Center)
                .width('100%')
            }
            .padding(Space.lg)
            .width('100%')
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
          }

          ForEach(this.messages, (msg: ChatMessage) => {
            Column({ space: Space.xs }) {
              if (this.workMap.before[msg.id]) {
                this.workGroupCard('before:' + msg.id, this.workMap.before[msg.id])
              }
              Column({ space: Space.xxs }) {
                Row({ space: Space.xs }) {
                  Text(msg.role === 'user' ? '用户' : msg.role === 'system' ? '系统' : '助手')
                    .fontSize(FontSize.caption)
                    .fontWeight(Weight.medium)
                    .fontColor(msg.role === 'user' ? $r('app.color.bubble_ink') : $r('app.color.muted'))
                  if (msg.timestamp) {
                    Text(formatMessageTimestamp(msg.timestamp))
                      .fontSize(FontSize.badge)
                      .fontColor($r('app.color.muted'))
                  }
                  if (msg.streaming) {
                    StatusBadge({ text: '输出中', tone: 'info' })
                  }
                }.width('100%').alignItems(VerticalAlign.Center)
                if (msg.role === 'user') {
                  Text(msg.text)
                    .fontSize(FontSize.body)
                    .lineHeight(LineHeight.body)
                    .fontColor($r('app.color.bubble_ink'))
                    .width('100%')
                    .copyOption(CopyOptions.LocalDevice)
                } else {
                  MarkdownView({
                    markdown: msg.text,
                    mediaScopeKey: this.sideMediaScopeKey(),
                    mediaReady: this.ownerReady && !!this.ownerClient && this.ownerClient.ready,
                    onCopy: this.onCopy,
                    onOpenLink: this.onOpenLink,
                    onOpenImage: this.onOpenImage,
                    onShareMedia: this.onShareMedia,
                    onSaveMediaToGallery: this.onSaveMediaToGallery,
                    onSaveMediaToFile: this.onSaveMediaToFile,
                    resolveMedia: this.ownerClient && this.target ? (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                      this.ownerClient!.markdownMediaUrlForThread(this.target!.threadId, source, this.sideThreadCwd(), refresh) : undefined,
                    downloadLocalMedia: this.downloadLocalMedia
                  })
                }
              }
              .width('100%')
              .padding(Space.md)
              .alignItems(HorizontalAlign.Start)
              .backgroundColor(msg.role === 'user' ? $r('app.color.bubble') : $r('app.color.card'))
              .borderRadius(Radius.card)
              if (this.workMap.afterUser[msg.id]) {
                this.workGroupCard('afterUser:' + msg.id, this.workMap.afterUser[msg.id])
              }
              if (this.workMap.afterAssistant[msg.id]) {
                this.workGroupCard('afterAssistant:' + msg.id, this.workMap.afterAssistant[msg.id])
              }
            }.width('100%').alignItems(HorizontalAlign.Start)
          }, (msg: ChatMessage) => msg.id + ':' + msg.text.length + ':' + String(msg.streaming) + ':' +
            this.workMap.revision)

          if (this.workMap.tail) {
            this.workGroupCard('__trailing__', this.workMap.tail)
          }
        }
        .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.lg })
        .width('100%')
        .alignItems(HorizontalAlign.Start)
      }
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)

      if (this.effectiveReadOnlyReason()) {
        Row({ space: Space.sm }) {
          Column({ space: 2 }) {
            Row({ space: Space.xs }) {
              Text('只读 · ' + (this.target ? sideThreadKindLabel(this.target.kind) : '子会话'))
                .fontSize(FontSize.callout)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.ink'))
                .layoutWeight(1)
              if (this.working) {
                StatusBadge({ text: '运行中', tone: 'info' })
              }
            }.width('100%').alignItems(VerticalAlign.Center)
            Text(this.effectiveReadOnlyReason())
              .fontSize(FontSize.caption)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }
        .width('100%')
        .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.sm })
        .backgroundColor($r('app.color.card'))
        .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
      } else {
        Row({ space: Space.xs }) {
          TextInput({ text: this.prompt, placeholder: '在此子会话中继续对话…' })
            .layoutWeight(1)
            .height(40)
            .fontSize(FontSize.body)
            .fontColor($r('app.color.ink'))
            .placeholderColor($r('app.color.placeholder'))
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.button)
            .padding({ left: Space.sm, right: Space.sm })
            .enabled(!this.sending && this.ownerReady)
            .onChange((v: string) => { this.prompt = v; })
          AppButton({
            label: this.sending ? '发送中' : '发送',
            kind: 'primary',
            compact: true,
            disabled: this.sending || !this.ownerReady || !this.prompt.trim(),
            onTap: () => { void this.sendMessage(); }
          })
        }
        .width('100%')
        .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.sm })
        .backgroundColor($r('app.color.group'))
        .alignItems(VerticalAlign.Center)
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
  }
}
