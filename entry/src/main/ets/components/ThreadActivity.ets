import { T3Client } from '../services/T3Client';
import {
  ActivityIcon, activityLines, ActivityLine, activitySummary, ActivitySummary, appendOutput,
  ColoredDiffLine, extractGeneratedImagePaths, extractToolOutputImageCount, extractViewedImagePath,
  formatTurnItemExpandedOutput, GeneratedImageEntry, isActiveItemStatus, isActivityInProgress,
  MessageWorkMap, parseDiffPreviewLines, resolveExpandedActivityBody, TurnWorkGroup, ViewedImageEntry
} from '../protocol/ThreadItems';
import { HtmlRenderEntry, HtmlRenderImageRequest } from '../protocol/HtmlRender';
import { providerLogoKind } from '../protocol/ThreadRow';
import { ThreadHtmlRenderCard } from './HtmlRenderView';
import { MarkdownMediaBlock, MarkdownView } from './MarkdownView';
import { ProviderLogo } from './ui/ProviderLogo';
import {
  normalizeMediaPathForCompare,
  ResolvedMarkdownMedia,
  toolOutputImageSource,
  viewedImageMarkdownSource
} from '../protocol/Markdown';
import { record, text } from '../protocol/Wire';
import { FontSize, LineHeight, Radius, Space, Weight } from '../common/Theme';

export function iconForActivityKind(kind: ActivityIcon): Resource {
  if (kind === 'cmd') return $r('app.media.ui_tool_cmd');
  if (kind === 'file') return $r('app.media.ui_tool_file');
  if (kind === 'eye') return $r('app.media.ui_tool_eye');
  if (kind === 'image') return $r('app.media.ui_image');
  if (kind === 't3') return $r('app.media.ui_tool_t3');
  if (kind === 'thinking') return $r('app.media.ui_thinking');
  if (kind === 'browser') return $r('app.media.ui_globe');
  if (kind === 'pr') return $r('app.media.ui_tab_pulls');
  return $r('app.media.ui_tool_info');
}

function imageBaseName(path: string): string {
  const clean = (path || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const slash = clean.lastIndexOf('/');
  return slash >= 0 ? clean.slice(slash + 1) : clean;
}

interface MediaSourceItem {
  source: string;
  alt: string;
}

function imageItemsForTurnItem(item: Record<string, Object>, itemId: string): MediaSourceItem[] {
  const viewed = extractViewedImagePath(item);
  if (viewed) {
    return [{ source: viewedImageMarkdownSource(viewed), alt: imageBaseName(viewed) || '图片' }];
  }
  const generated = extractGeneratedImagePaths(item);
  if (generated.length > 0) {
    return generated.map((p: string): MediaSourceItem => ({
      source: viewedImageMarkdownSource(p),
      alt: imageBaseName(p) || '生成的图片'
    }));
  }
  const outputCount = extractToolOutputImageCount(item.output);
  if (outputCount > 0 && itemId) {
    const out: MediaSourceItem[] = [];
    for (let i = 0; i < outputCount; i += 1) {
      out.push({
        source: toolOutputImageSource(itemId, i),
        alt: outputCount > 1 ? ('图片 ' + String(i + 1)) : '图片'
      });
    }
    return out;
  }
  return [];
}

function imageItemsForActivityLine(line: ActivityLine): MediaSourceItem[] {
  if (line.viewedImagePath) {
    return [{ source: viewedImageMarkdownSource(line.viewedImagePath), alt: imageBaseName(line.viewedImagePath) || '图片' }];
  }
  if (line.generatedImagePaths && line.generatedImagePaths.length > 0) {
    return line.generatedImagePaths.map((p: string): MediaSourceItem => ({
      source: viewedImageMarkdownSource(p),
      alt: imageBaseName(p) || '生成的图片'
    }));
  }
  const count = line.outputImageCount || 0;
  if (count > 0 && line.itemId) {
    const out: MediaSourceItem[] = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        source: toolOutputImageSource(line.itemId, i),
        alt: count > 1 ? ('图片 ' + String(i + 1)) : '图片'
      });
    }
    return out;
  }
  return [];
}

@Component
struct WorkGeneratedImageCard {
  connection: T3Client | undefined = undefined;
  @Prop @Watch('syncEntry') itemId: string = '';
  @Prop @Watch('syncEntry') itemStatus: string = '';
  @Prop @Watch('syncEntry') savedPathsKey: string = '';
  @Prop @Watch('syncEntry') outputImageCount: number = 0;
  @Prop @Watch('syncEntry') needsDetailFetch: boolean = false;
  @Prop promptPreview: string = '';
  @Prop savedPaths: string[] = [];
  @Prop adjacentMessageImagePaths: string[] = [];
  @Prop @Watch('syncEntry') adjacentKey: string = '';
  @Prop @Watch('syncEntry') scopeKey: string = '';
  @Prop @Watch('syncEntry') mediaReady: boolean = true;
  resolveMedia: ((source: string, refresh: boolean) => Promise<ResolvedMarkdownMedia>) | undefined = undefined;
  downloadLocalMedia: ((url: string, kind: string, displayPath: string) => Promise<string>) | undefined = undefined;
  onOpenImage: (source: string) => void = () => {};
  onCopy: ((value: string) => void) | undefined = undefined;
  onShareMedia: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToGallery: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToFile: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  @State resolvedItems: MediaSourceItem[] = [];
  @State fetching: boolean = false;
  @State fetchFailed: boolean = false;
  private alive: boolean = true;
  private fetchSeq: number = 0;

  aboutToAppear(): void {
    this.alive = true;
    this.syncEntry();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.fetchSeq += 1;
  }

  private applyItemPaths(rawSavedPaths: string[], outCount: number): void {
    const embedded = new Set<string>(this.adjacentMessageImagePaths);
    const items: MediaSourceItem[] = [];
    for (const p of rawSavedPaths) {
      if (embedded.has(normalizeMediaPathForCompare(p))) continue;
      items.push({ source: viewedImageMarkdownSource(p), alt: imageBaseName(p) || '生成的图片' });
    }
    if (items.length === 0 && outCount > 0 && this.itemId) {
      for (let i = 0; i < outCount; i += 1) {
        items.push({
          source: toolOutputImageSource(this.itemId, i),
          alt: outCount > 1 ? ('生成的图片 ' + String(i + 1)) : '生成的图片'
        });
      }
    }
    this.resolvedItems = items;
    this.fetching = false;
    this.fetchFailed = false;
  }

  private syncEntry(): void {
    if (isActiveItemStatus(this.itemStatus)) {
      this.fetchSeq += 1;
      this.resolvedItems = [];
      this.fetching = false;
      this.fetchFailed = false;
      return;
    }
    if (this.savedPaths.length > 0 || this.outputImageCount > 0) {
      this.fetchSeq += 1;
      this.applyItemPaths(this.savedPaths, this.outputImageCount);
      return;
    }
    if (!this.needsDetailFetch || !this.itemId) {
      this.fetchSeq += 1;
      this.resolvedItems = [];
      this.fetching = false;
      this.fetchFailed = false;
      return;
    }
    const cached = this.connection ? this.connection.peekTurnItemCached(this.itemId) : undefined;
    if (cached !== undefined) {
      this.fetchSeq += 1;
      this.applyItemPaths(extractGeneratedImagePaths(cached), extractToolOutputImageCount(cached.output));
      return;
    }
    if (!this.mediaReady || !this.connection || !this.connection.ready) {
      this.fetching = this.resolvedItems.length === 0;
      this.fetchFailed = false;
      return;
    }
    void this.fetchDetail(false);
  }

  private async fetchDetail(refresh: boolean): Promise<void> {
    const conn = this.connection;
    const id = this.itemId;
    if (!conn || !conn.ready || !id) return;
    const seq = ++this.fetchSeq;
    this.fetching = true;
    this.fetchFailed = false;
    try {
      const item = await conn.turnItemCached(id, refresh);
      if (!this.alive || seq !== this.fetchSeq) return;
      if (!item) {
        this.resolvedItems = [];
        this.fetching = false;
        this.fetchFailed = false;
        return;
      }
      this.applyItemPaths(extractGeneratedImagePaths(item), extractToolOutputImageCount(item.output));
    } catch (_) {
      if (!this.alive || seq !== this.fetchSeq) return;
      this.fetching = false;
      this.fetchFailed = true;
    }
  }

  build() {
    if (isActiveItemStatus(this.itemStatus)) {
      Row({ space: 8 }) {
        LoadingProgress().width(16).height(16).color($r('app.color.muted'))
        Column({ space: 2 }) {
          Text('正在生成图片…')
            .fontSize(FontSize.callout)
            .fontColor($r('app.color.ink'))
            .maxLines(1)
          if (this.promptPreview) {
            Text(this.promptPreview)
              .fontSize(FontSize.caption)
              .fontColor($r('app.color.muted'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .padding(10)
      .backgroundColor($r('app.color.bubble'))
      .borderRadius(10)
      .alignItems(VerticalAlign.Center)
    } else if (this.resolvedItems.length > 0) {
      Column({ space: 6 }) {
        ForEach(this.resolvedItems, (img: MediaSourceItem, idx: number) => {
          MarkdownMediaBlock({
            source: img.source,
            alt: img.alt,
            scopeKey: this.scopeKey,
            mediaReady: this.mediaReady,
            maxImageHeight: 280,
            resolveMedia: this.resolveMedia,
            downloadLocalMedia: this.downloadLocalMedia,
            onOpenImage: this.onOpenImage,
            onCopy: this.onCopy,
            onShareMedia: this.onShareMedia,
            onSaveMediaToGallery: this.onSaveMediaToGallery,
            onSaveMediaToFile: this.onSaveMediaToFile
          })
        }, (img: MediaSourceItem, idx: number) => String(idx) + ':' + img.source)
      }.width('100%')
    } else if (this.fetching) {
      Row({ space: 8 }) {
        LoadingProgress().width(16).height(16).color($r('app.color.muted'))
        Text('正在加载生成的图片…')
          .fontSize(FontSize.callout)
          .fontColor($r('app.color.muted'))
          .layoutWeight(1)
          .maxLines(1)
      }
      .width('100%')
      .padding(10)
      .backgroundColor($r('app.color.bubble'))
      .borderRadius(10)
      .alignItems(VerticalAlign.Center)
    } else if (this.fetchFailed) {
      Row({ space: 8 }) {
        Text('无法加载生成的图片')
          .fontSize(FontSize.callout)
          .fontColor($r('app.color.muted'))
          .layoutWeight(1)
          .maxLines(1)
        Button('重试', { type: ButtonType.Normal })
          .fontSize(FontSize.caption)
          .fontColor($r('app.color.primary_text'))
          .backgroundColor($r('app.color.card'))
          .borderRadius(8)
          .constraintSize({ minHeight: 32 })
          .padding({ left: 10, right: 10 })
          .onClick(() => { void this.fetchDetail(true); })
      }
      .width('100%')
      .padding(10)
      .backgroundColor($r('app.color.bubble'))
      .borderRadius(10)
      .alignItems(VerticalAlign.Center)
    }
  }
}

function showActivityBadge(summary: ActivitySummary): boolean {
  if (summary.badgeTone === 'danger') return true;
  return summary.badge === '运行中' || summary.badge === '思考中' || summary.badge === '进行中';
}

function stripCommandHeader(output: string, line: ActivityLine, summary: ActivitySummary): string {
  if (!output) return '';
  if (line.kind === 'command_execution' && output === line.text) {
    const idx = output.indexOf('\n');
    if (idx < 0) return '';
    return output.slice(idx + 1).replace(/^\n+/, '');
  }
  if (line.kind === 'command_execution' && output.startsWith(summary.title + '\n')) {
    return output.slice(summary.title.length + 1).replace(/^\n+/, '');
  }
  return output;
}

@Component
struct ActivityRowView {
  @Prop line: ActivityLine = { label: '', text: '', kind: '', itemId: '' };
  @Prop isExpanded: boolean = false;
  @Prop @Watch('syncPulse') isActivePulse: boolean = false;
  @State pulseOpacity: number = 1;

  private summary(): ActivitySummary {
    return activitySummary(this.line);
  }

  private syncPulse(): void {
    if (this.isActivePulse) {
      try {
        this.getUIContext().animateTo({
          duration: 850,
          curve: Curve.EaseInOut,
          iterations: -1,
          playMode: PlayMode.Alternate
        }, () => {
          this.pulseOpacity = 0.45;
        });
      } catch (_) {}
    } else {
      try {
        this.getUIContext().animateTo({ duration: 150 }, () => {
          this.pulseOpacity = 1;
        });
      } catch (_) {
        this.pulseOpacity = 1;
      }
    }
  }

  private badgeColor(summary: ActivitySummary): ResourceColor {
    if (summary.badgeTone === 'danger') return $r('app.color.danger');
    if (summary.badge === '运行中' || summary.badge === '思考中' || summary.badge === '进行中') {
      return $r('app.color.primary_text');
    }
    return $r('app.color.muted');
  }

  build() {
    Row({ space: 6 }) {
      Row() {
        Image(iconForActivityKind(this.summary().icon))
          .width(this.summary().icon === 't3' ? 17 : 15)
          .height(this.summary().icon === 't3' ? 11 : 15)
          .objectFit(ImageFit.Contain)
          .opacity(this.summary().icon === 't3' ? 0.92 : 0.85)
          .accessibilityLevel('no')
      }
      .width(18)
      .height(16)
      .justifyContent(FlexAlign.Center)
      .alignItems(VerticalAlign.Center)
      Text(this.summary().title)
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontFamily(this.summary().icon === 'cmd' ? 'monospace' : '')
        .fontColor(this.isActivePulse ? $r('app.color.ink') : $r('app.color.muted'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      if (this.summary().additions || this.summary().deletions) {
        Row({ space: 6 }) {
          if (this.summary().additions) {
            Text(this.summary().additions)
              .fontSize(FontSize.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.diff_add_ink'))
          }
          if (this.summary().deletions) {
            Text(this.summary().deletions)
              .fontSize(FontSize.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.diff_del_ink'))
          }
        }
      } else if (showActivityBadge(this.summary())) {
        Text(this.summary().badge)
          .fontSize(FontSize.caption)
          .fontWeight(Weight.medium)
          .fontColor(this.badgeColor(this.summary()))
          .maxLines(1)
      }
      if (this.isExpanded || this.line.kind === 'reasoning') {
        Image($r('app.media.ui_chevron_down'))
          .width(12)
          .height(12)
          .opacity(this.isExpanded ? 0.55 : 0.45)
          .rotate({ angle: this.isExpanded ? 180 : 0 })
          .accessibilityLevel('no')
      }
    }
    .width('100%')
    .constraintSize({ minHeight: 28 })
    .padding({ left: 2, right: 2, top: 3, bottom: 3 })
    .opacity(this.pulseOpacity)
    .alignItems(VerticalAlign.Center)
    .onAppear(() => { this.syncPulse(); })
  }
}

@Component
struct ProminentWorkRow {
  @Prop line: ActivityLine = { label: '', text: '', kind: '', itemId: '' };
  @State open: boolean = false;
  onCopy: (value: string) => void = () => {};

  private isError(): boolean {
    return this.line.kind === 'error';
  }

  private titleText(): string {
    if (this.isError()) return this.line.label || '执行错误';
    return this.line.label || '停止运行';
  }

  build() {
    Column({ space: 4 }) {
      Button({ type: ButtonType.Normal, stateEffect: true }) {
        Row({ space: 6 }) {
          Image(this.isError() ? $r('app.media.status_danger') : $r('app.media.status_neutral'))
            .width(15)
            .height(15)
            .objectFit(ImageFit.Contain)
            .accessibilityLevel('no')
          Text(this.titleText() + (this.line.text ? ' · ' + this.line.text.split('\n')[0] : ''))
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontWeight(Weight.medium)
            .fontColor(this.isError() ? $r('app.color.danger') : $r('app.color.ink'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          if (this.line.text) {
            Image($r('app.media.ui_chevron_down'))
              .width(12)
              .height(12)
              .opacity(0.6)
              .rotate({ angle: this.open ? 180 : 0 })
              .accessibilityLevel('no')
          }
        }.width('100%').alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .constraintSize({ minHeight: 34 })
      .padding({ left: Space.sm, right: Space.sm, top: 6, bottom: 6 })
      .backgroundColor(Color.Transparent)
      .borderRadius(Radius.tool)
      .accessibilityText(this.titleText() + (this.line.text ? '，' + this.line.text : ''))
      .onClick(() => {
        if (this.line.text) this.open = !this.open;
      })
      if (this.open && this.line.text) {
        Row({ space: Space.xs }) {
          Scroll() {
            Text(this.line.text)
              .fontSize(FontSize.mono)
              .lineHeight(LineHeight.mono)
              .fontFamily('monospace')
              .fontColor($r('app.color.ink'))
              .copyOption(CopyOptions.LocalDevice)
          }.scrollable(ScrollDirection.Vertical).constraintSize({ maxHeight: 160 }).layoutWeight(1)
          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Image($r('app.media.ui_copy')).width(14).height(14).accessibilityLevel('no')
          }.width(28).height(28).backgroundColor(Color.Transparent)
            .accessibilityText('复制错误详情')
            .onClick(() => this.onCopy(this.line.text))
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.xs, bottom: Space.xs })
        .alignItems(VerticalAlign.Top)
      }
    }
    .width('100%')
    .backgroundColor(this.isError() ? $r('app.color.danger_bg') : $r('app.color.bubble'))
    .borderRadius(Radius.tool)
    .border({ width: 1, color: this.isError() ? $r('app.color.danger_border') : $r('app.color.border') })
  }
}

@Component
export struct ThreadActivity {
  connection: T3Client | undefined = undefined;
  @StorageLink('t3Foreground') @Watch('foregroundChanged') foreground: boolean = true;
  @Prop groupId: string = '';
  @Prop items: Record<string, Object>[] = [];
  @Prop prominentItems: Record<string, Object>[] = [];
  @Prop htmlRenders: HtmlRenderEntry[] = [];
  @Prop viewedImages: ViewedImageEntry[] = [];
  @Prop generatedImages: GeneratedImageEntry[] = [];
  @Prop adjacentMessageImagePaths: string[] = [];
  @Prop htmlRenderScopeKey: string = '';
  @Prop mediaReady: boolean = true;
  @Prop headerLabel: string = '';
  @Prop summaryLabel: string = '';
  @Prop summaryIcon: ActivityIcon = 'cmd';
  @Prop failureLabel: string = '';
  @Prop checkpointText: string = '';
  @Prop checkpointAdditions: string = '';
  @Prop checkpointDeletions: string = '';
  @Prop checkpointFiles: string = '';
  @Prop checkpointAccessible: string = '';
  @Prop isRunning: boolean = false;
  @Prop isInterrupted: boolean = false;
  @Prop defaultExpanded: boolean = false;
  @Prop canOpenDiff: boolean = false;
  @Prop revision: string = '';
  @Consume('t3ExpandedWork') expandedWorkGroups: Record<string, boolean>;
  @State expanded: string = '';
  @State output: string = '';
  @State detail: string = '';
  @State expandedImages: MediaSourceItem[] = [];
  @State showCheckpointFiles: boolean = false;
  private alive: boolean = true;
  private stream: ((value: Object) => void) | undefined = undefined;
  private streamOwner: T3Client | undefined = undefined;
  onToggleGroup: () => void = () => {};
  onCopy: (value: string) => void = () => {};
  onReference: (line: ActivityLine) => void = () => {};
  onOpenDiff: () => void = () => {};
  onOpenHtmlFullscreen: (entry: HtmlRenderEntry, uri: string) => void = () => {};
  onOpenHtmlImage: (request: HtmlRenderImageRequest) => void = () => {};
  onOpenExternalLink: (url: string) => void = () => {};
  onOpenImage: (source: string) => void = () => {};
  resolveMedia: ((source: string, refresh: boolean) => Promise<ResolvedMarkdownMedia>) | undefined = undefined;
  downloadLocalMedia: ((url: string, kind: string, displayPath: string) => Promise<string>) | undefined = undefined;
  onShareMedia: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToGallery: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToFile: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;

  aboutToAppear(): void { this.alive = true; }
  aboutToDisappear(): void { this.alive = false; this.stopStream(); }

  private foregroundChanged(): void {
    if (!this.foreground) {
      this.stopStream();
      return;
    }
    if (!this.alive || !this.expanded || this.stream || !this.connection || !this.connection.ready) return;
    const line = activityLines(this.items).find((entry: ActivityLine): boolean => entry.itemId === this.expanded);
    if (line && line.kind === 'command_execution' && isActivityInProgress(line)) {
      void this.resumeCommandStream(line);
    }
  }

  private stopStream(): void {
    const owner = this.streamOwner || this.connection;
    if (owner && this.stream) owner.stopRpcStream(this.stream);
    this.stream = undefined;
    this.streamOwner = undefined;
  }

  private async resumeCommandStream(line: ActivityLine): Promise<void> {
    const connection = this.connection;
    if (!this.alive || !this.foreground || !connection || !connection.ready || this.expanded !== line.itemId) return;
    try {
      const item = await connection.turnItem(line.itemId);
      if (!this.alive || !this.foreground || this.expanded !== line.itemId || this.connection !== connection) return;
      if (item && typeof item.output === 'string' && item.output) {
        this.output = item.output;
      }
      const itemStatus = item && typeof item.status === 'string' ? item.status : '';
      const stillActive = itemStatus
        ? (itemStatus === 'inProgress' || itemStatus === 'running' || itemStatus === 'pending' || itemStatus === 'waiting')
        : isActivityInProgress(line);
      if (stillActive && !this.stream && connection.ready) {
        this.startCommandStream(connection, line.itemId);
      }
    } catch (_) {}
  }

  private startCommandStream(connection: T3Client, itemId: string): void {
    this.stopStream();
    this.streamOwner = connection;
    this.stream = connection.commandOutput(itemId, (value: Object) => {
      if (!this.alive || !this.foreground || this.expanded !== itemId) return;
      const frame = record(value);
      this.output = appendOutput(this.output, text(frame.kind), text(frame.text), frame.truncated === true);
    });
  }

  private isGroupOpen(): boolean {
    if (this.groupId && this.expandedWorkGroups && this.expandedWorkGroups[this.groupId] !== undefined) {
      return this.expandedWorkGroups[this.groupId] === true;
    }
    return this.defaultExpanded;
  }

  private async open(line: ActivityLine): Promise<void> {
    if (this.expanded === line.itemId) { this.stopStream(); this.expanded = ''; this.expandedImages = []; return; }
    this.stopStream();
    this.expanded = line.itemId;
    this.output = line.text;
    this.detail = '';
    this.expandedImages = imageItemsForActivityLine(line);
    const connection = this.connection;
    if (!connection || !connection.ready) return;
    try {
      const item = isActivityInProgress(line)
        ? await connection.turnItem(line.itemId)
        : await connection.turnItemCached(line.itemId);
      if (!this.alive || this.expanded !== line.itemId) return;
      if (item) {
        if (line.kind === 'file_change') {
          if (typeof item.diffStr === 'string' && item.diffStr) this.output = item.diffStr;
          else if (typeof item.oldStr === 'string' || typeof item.newStr === 'string') {
            this.output = (typeof item.oldStr === 'string' ? item.oldStr : '') + '\n→\n' +
              (typeof item.newStr === 'string' ? item.newStr : '');
          }
          if (!this.output && item.changes !== undefined) this.detail = JSON.stringify(item.changes);
        } else if (line.kind === 'reasoning') {
          const fetchedReasoning = typeof item.text === 'string' && item.text ? item.text :
            (typeof item.summary === 'string' ? item.summary : '');
          if (fetchedReasoning) this.output = fetchedReasoning;
        } else {
          const fetchedOutput = formatTurnItemExpandedOutput(item, '');
          if (fetchedOutput) this.output = fetchedOutput;
        }
        const fetchedImages = imageItemsForTurnItem(item, line.itemId);
        if (fetchedImages.length > 0) this.expandedImages = fetchedImages;
      }
      if (this.foreground && line.kind === 'command_execution' && isActivityInProgress(line)) {
        this.startCommandStream(connection, line.itemId);
      }
    } catch (error) { this.detail = (error as Error).message; }
  }

  private effectiveResolveMedia(): ((source: string, refresh: boolean) => Promise<ResolvedMarkdownMedia>) | undefined {
    if (this.resolveMedia) return this.resolveMedia;
    if (!this.connection) return undefined;
    return (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
      this.connection!.markdownMediaUrl(source, this.connection!.threadCwd(), refresh);
  }

  private effectiveMediaScopeKey(): string {
    return this.htmlRenderScopeKey || (this.groupId + ':' + (this.connection ? this.connection.generationValue() : 0));
  }

  private viewedImagePairs(): ViewedImageEntry[][] {
    const pairs: ViewedImageEntry[][] = [];
    for (let i = 0; i < this.viewedImages.length; i += 2) {
      pairs.push(this.viewedImages.slice(i, i + 2));
    }
    return pairs;
  }

  private expandedHeaderTitle(line: ActivityLine): string {
    const summary = activitySummary(line);
    if (line.kind === 'command_execution') return '$ ' + summary.title;
    return summary.title;
  }

  private expandedBodyText(line: ActivityLine): string {
    const summary = activitySummary(line);
    const body = resolveExpandedActivityBody(line, this.output);
    return stripCommandHeader(body, line, summary);
  }

  private diffLineColor(tone: 'add' | 'del' | 'hunk' | 'plain'): ResourceColor {
    if (tone === 'add') return $r('app.color.diff_add_ink');
    if (tone === 'del') return $r('app.color.diff_del_ink');
    if (tone === 'hunk') return $r('app.color.primary_text');
    return $r('app.color.ink');
  }

  private diffLineBackground(tone: 'add' | 'del' | 'hunk' | 'plain'): ResourceColor {
    if (tone === 'add') return $r('app.color.diff_add');
    if (tone === 'del') return $r('app.color.diff_del');
    return Color.Transparent;
  }

  @Builder
  stepRow(line: ActivityLine, isActivePulse: boolean) {
    Column({ space: 4 }) {
      Button({ type: ButtonType.Normal, stateEffect: true }) {
        ActivityRowView({
          line,
          isExpanded: this.expanded === line.itemId,
          isActivePulse
        })
      }
      .width('100%')
      .padding(0)
      .backgroundColor(Color.Transparent)
      .borderRadius(Radius.tool)
      .accessibilityText(line.label + (this.expanded === line.itemId ? '，已展开' : '，已折叠'))
      .onClick(() => { void this.open(line); })

      if (this.expanded === line.itemId) {
        if (line.kind === 'reasoning') {
          Column({ space: 4 }) {
            if (this.expandedBodyText(line)) {
              MarkdownView({
                markdown: this.expandedBodyText(line),
                selectable: true,
                compact: true,
                mediaScopeKey: this.groupId + ':' + (this.connection ? this.connection.generationValue() : 0),
                mediaReady: !!this.connection && this.connection.ready,
                onCopy: this.onCopy,
                resolveMedia: this.connection ? (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                  this.connection!.markdownMediaUrl(source, this.connection!.threadCwd(), refresh) : undefined
              })
            } else {
              Text(isActivityInProgress(line) ? '正在思考…' : '（无思考内容）')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
            }
            if (this.detail) {
              Text(this.detail)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding({ left: 12, right: 4, top: 2, bottom: 6 })
          .margin({ left: 7 })
          .border({ width: { left: 2 }, color: { left: $r('app.color.border') } })
        } else {
          Column({ space: 4 }) {
            Row({ space: Space.xs }) {
              Text(this.expandedHeaderTitle(line))
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontFamily(line.kind === 'command_execution' || line.kind === 'file_change' ? 'monospace' : '')
                .fontColor($r('app.color.muted'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                Image($r('app.media.ui_copy')).width(14).height(14).accessibilityLevel('no')
              }
              .width(28).height(28).backgroundColor(Color.Transparent)
              .accessibilityText('复制输出')
              .onClick(() => this.onCopy(this.expandedBodyText(line) || activitySummary(line).title))
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                Image($r('app.media.ui_quote')).width(14).height(14).accessibilityLevel('no')
              }
              .width(28).height(28).backgroundColor(Color.Transparent)
              .accessibilityText('引用为上下文')
              .onClick(() => this.onReference({
                itemId: line.itemId, kind: line.kind, label: line.label, text: this.expandedBodyText(line)
              }))
            }
            .width('100%')
            .padding({ left: Space.xs, right: 2, top: 2 })
            .alignItems(VerticalAlign.Center)

            if (this.expandedImages.length > 0) {
              Column({ space: 6 }) {
                ForEach(this.expandedImages, (img: MediaSourceItem, imgIdx: number) => {
                  MarkdownMediaBlock({
                    source: img.source,
                    alt: img.alt,
                    scopeKey: this.effectiveMediaScopeKey(),
                    mediaReady: this.mediaReady && !!this.connection && this.connection.ready,
                    maxImageHeight: 240,
                    resolveMedia: this.effectiveResolveMedia(),
                    downloadLocalMedia: this.downloadLocalMedia,
                    onOpenImage: this.onOpenImage,
                    onCopy: this.onCopy,
                    onShareMedia: this.onShareMedia,
                    onSaveMediaToGallery: this.onSaveMediaToGallery,
                    onSaveMediaToFile: this.onSaveMediaToFile
                  })
                }, (img: MediaSourceItem, imgIdx: number) => String(imgIdx) + ':' + img.source)
              }.width('100%').padding({ left: Space.xs, right: Space.xs, top: 2, bottom: 4 })
            }

            if (line.kind === 'file_change' || line.kind === 'command_execution') {
              Scroll() {
                Scroll() {
                  if (line.kind === 'file_change' && this.expandedBodyText(line)) {
                    Column({ space: 0 }) {
                      ForEach(parseDiffPreviewLines(this.expandedBodyText(line)), (diffLine: ColoredDiffLine, idx: number) => {
                        Text(diffLine.text || ' ')
                          .fontSize(FontSize.mono)
                          .lineHeight(LineHeight.mono)
                          .fontFamily('monospace')
                          .fontColor(this.diffLineColor(diffLine.tone))
                          .backgroundColor(this.diffLineBackground(diffLine.tone))
                          .padding({ left: 6, right: 6 })
                          .copyOption(CopyOptions.LocalDevice)
                      }, (diffLine: ColoredDiffLine, idx: number) => idx + ':' + diffLine.tone + ':' + diffLine.text)
                    }.alignItems(HorizontalAlign.Start).padding({ left: 2, right: 2, bottom: Space.xs })
                  } else {
                    Text(this.expandedBodyText(line) || '（无输出）')
                      .fontSize(FontSize.mono)
                      .lineHeight(LineHeight.mono)
                      .fontFamily('monospace')
                      .fontColor(this.expandedBodyText(line) ? $r('app.color.ink') : $r('app.color.muted'))
                      .copyOption(CopyOptions.LocalDevice)
                      .padding({ left: Space.xs, right: Space.xs, top: 2, bottom: Space.xs })
                  }
                }.scrollable(ScrollDirection.Horizontal).align(Alignment.Start).width('100%')
              }.scrollable(ScrollDirection.Vertical).constraintSize({ maxHeight: 240 }).width('100%')
            } else if (this.expandedBodyText(line) || this.expandedImages.length === 0) {
              Scroll() {
                Text(this.expandedBodyText(line) || '（无输出）')
                  .fontSize(FontSize.callout)
                  .lineHeight(LineHeight.callout)
                  .fontColor(this.expandedBodyText(line) ? $r('app.color.ink') : $r('app.color.muted'))
                  .copyOption(CopyOptions.LocalDevice)
                  .width('100%')
                  .padding({ left: Space.xs, right: Space.xs, top: 2, bottom: Space.xs })
              }.scrollable(ScrollDirection.Vertical).constraintSize({ maxHeight: 240 }).width('100%')
            }

            if (this.detail) {
              Text(this.detail)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .padding({ left: Space.xs, right: Space.xs, bottom: Space.xxs })
                .width('100%')
                .copyOption(CopyOptions.LocalDevice)
            }
          }
          .width('100%')
          .padding({ top: 4, bottom: 4, left: 4, right: 4 })
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.tool)
          .border({ width: 1, color: $r('app.color.border') })
        }
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    Column({ space: 6 }) {
      if (this.headerLabel || this.checkpointText || this.checkpointAdditions || this.checkpointDeletions) {
        Column({ space: 4 }) {
          Row({ space: Space.xs }) {
            if (this.isRunning) {
              Circle().width(6).height(6).fill($r('app.color.primary')).accessibilityLevel('no')
            }
            if (this.headerLabel) {
              Text(this.headerLabel)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor(this.isInterrupted ? $r('app.color.danger') : $r('app.color.muted'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
            } else {
              Blank()
            }
            if (this.checkpointText || this.checkpointAdditions || this.checkpointDeletions) {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: 5 }) {
                  if (this.checkpointAdditions) {
                    Text(this.checkpointAdditions)
                      .fontSize(FontSize.caption)
                      .fontWeight(Weight.medium)
                      .fontColor($r('app.color.diff_add_ink'))
                  }
                  if (this.checkpointDeletions) {
                    Text(this.checkpointDeletions)
                      .fontSize(FontSize.caption)
                      .fontWeight(Weight.medium)
                      .fontColor($r('app.color.diff_del_ink'))
                  }
                  if (this.checkpointText) {
                    Text((this.checkpointAdditions || this.checkpointDeletions ? '· ' : '') + this.checkpointText)
                      .fontSize(FontSize.caption)
                      .fontColor($r('app.color.muted'))
                  }
                  Image($r('app.media.ui_chevron_right'))
                    .width(12)
                    .height(12)
                    .opacity(0.6)
                    .accessibilityLevel('no')
                }.alignItems(VerticalAlign.Center)
              }
              .constraintSize({ minHeight: 28 })
              .padding({ left: 6, right: 2 })
              .backgroundColor(Color.Transparent)
              .borderRadius(Radius.badge)
              .accessibilityText(this.checkpointAccessible || '查看检查点变更')
              .onClick(() => {
                if (this.canOpenDiff) this.onOpenDiff();
                else if (this.checkpointFiles) this.showCheckpointFiles = !this.showCheckpointFiles;
              })
            }
          }
          .width('100%')
          .constraintSize({ minHeight: 28 })
          .padding({ bottom: 4 })
          .border({ width: { bottom: 1 }, color: $r('app.color.border_subtle') })
          .alignItems(VerticalAlign.Center)

          if (this.showCheckpointFiles && this.checkpointFiles) {
            Text(this.checkpointFiles)
              .fontSize(FontSize.mono)
              .lineHeight(LineHeight.mono)
              .fontFamily('monospace')
              .fontColor($r('app.color.muted'))
              .padding(Space.xs)
              .width('100%')
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.tool)
              .border({ width: 1, color: $r('app.color.border') })
              .copyOption(CopyOptions.LocalDevice)
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
      }

      if (activityLines(this.items).length === 1) {
        this.stepRow(
          activityLines(this.items)[0],
          this.isRunning && isActivityInProgress(activityLines(this.items)[0])
        )
      } else if (activityLines(this.items).length >= 2) {
        Column({ space: 4 }) {
          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Row({ space: 6 }) {
              Row() {
                Image(iconForActivityKind(this.summaryIcon))
                  .width(this.summaryIcon === 't3' ? 16 : 14)
                  .height(this.summaryIcon === 't3' ? 10 : 14)
                  .objectFit(ImageFit.Contain)
                  .opacity(this.summaryIcon === 't3' ? 0.85 : 0.7)
                  .accessibilityLevel('no')
              }
              .width(18)
              .height(16)
              .justifyContent(FlexAlign.Center)
              .alignItems(VerticalAlign.Center)
              Text(this.summaryLabel || (activityLines(this.items).length + ' 项执行步骤'))
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              if (this.failureLabel) {
                Text(this.failureLabel)
                  .fontSize(FontSize.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.danger'))
                  .maxLines(1)
              }
              Image($r('app.media.ui_chevron_down'))
                .width(12)
                .height(12)
                .opacity(0.6)
                .rotate({ angle: this.isGroupOpen() ? 180 : 0 })
                .accessibilityLevel('no')
            }.width('100%').alignItems(VerticalAlign.Center)
          }
          .width('100%')
          .constraintSize({ minHeight: 28 })
          .padding({ left: 0, right: 0 })
          .backgroundColor(Color.Transparent)
          .borderRadius(Radius.badge)
          .accessibilityText(
            (this.summaryLabel || '执行过程') +
            (this.failureLabel ? '，' + this.failureLabel : '') +
            (this.isGroupOpen() ? '，已展开' : '，已折叠')
          )
          .onClick(() => this.onToggleGroup())

          if (this.isGroupOpen()) {
            Column() {
              Column({ space: 2 }) {
                ForEach(activityLines(this.items), (line: ActivityLine) => {
                  this.stepRow(
                    line,
                    this.isRunning && isActivityInProgress(line)
                  )
                }, (line: ActivityLine) => line.itemId + ':' + line.label + ':' + (line.status || '') + ':' +
                  line.text.length + ':' + (this.isRunning && isActivityInProgress(line) ? '1' : '0'))
              }
              .width('100%')
              .padding({ left: 10, top: 2, bottom: 2 })
              .border({ width: { left: 1 }, color: $r('app.color.border') })
              .alignItems(HorizontalAlign.Start)
            }
            .width('100%')
            .padding({ left: 8 })
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
      }

      if (activityLines(this.prominentItems).length > 0) {
        Column({ space: 4 }) {
          ForEach(activityLines(this.prominentItems), (line: ActivityLine) => {
            ProminentWorkRow({ line, onCopy: this.onCopy })
          }, (line: ActivityLine) => 'p:' + line.itemId)
        }.width('100%')
      }

      if (this.generatedImages.length > 0) {
        Column({ space: 8 }) {
          ForEach(this.generatedImages, (gen: GeneratedImageEntry) => {
            WorkGeneratedImageCard({
              connection: this.connection,
              itemId: gen.itemId,
              itemStatus: gen.status,
              savedPathsKey: gen.savedPaths.join('|'),
              outputImageCount: gen.outputImageCount,
              needsDetailFetch: gen.needsDetailFetch,
              promptPreview: gen.promptPreview,
              savedPaths: gen.savedPaths,
              adjacentMessageImagePaths: this.adjacentMessageImagePaths,
              adjacentKey: this.adjacentMessageImagePaths.join('|'),
              scopeKey: this.effectiveMediaScopeKey(),
              mediaReady: this.mediaReady && !!this.connection && this.connection.ready,
              resolveMedia: this.effectiveResolveMedia(),
              downloadLocalMedia: this.downloadLocalMedia,
              onOpenImage: this.onOpenImage,
              onCopy: this.onCopy,
              onShareMedia: this.onShareMedia,
              onSaveMediaToGallery: this.onSaveMediaToGallery,
              onSaveMediaToFile: this.onSaveMediaToFile
            })
          }, (gen: GeneratedImageEntry) => 'gen:' + gen.itemId + ':' + gen.status + ':' +
            gen.savedPaths.join('|') + ':' + String(gen.outputImageCount) + ':' + (gen.needsDetailFetch ? '1' : '0'))
        }.width('100%')
      }

      if (this.viewedImages.length > 0 && (this.isRunning || this.isGroupOpen())) {
        Column({ space: 6 }) {
          ForEach(this.viewedImagePairs(), (pair: ViewedImageEntry[], rowIdx: number) => {
            Row({ space: 6 }) {
              ForEach(pair, (img: ViewedImageEntry) => {
                Column() {
                  if (img.pending) {
                    Row({ space: 6 }) {
                      LoadingProgress().width(14).height(14).color($r('app.color.muted'))
                      Text(imageBaseName(img.path) || '正在读取图片…')
                        .fontSize(FontSize.caption)
                        .fontColor($r('app.color.muted'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .layoutWeight(1)
                    }
                    .width('100%')
                    .height(96)
                    .padding(10)
                    .backgroundColor($r('app.color.bubble'))
                    .borderRadius(10)
                    .alignItems(VerticalAlign.Center)
                  } else {
                    MarkdownMediaBlock({
                      source: viewedImageMarkdownSource(img.path),
                      alt: imageBaseName(img.path) || '图片',
                      scopeKey: this.effectiveMediaScopeKey(),
                      mediaReady: this.mediaReady && !!this.connection && this.connection.ready,
                      maxImageHeight: pair.length === 1 && this.viewedImages.length === 1 ? 220 : 156,
                      resolveMedia: this.effectiveResolveMedia(),
                      downloadLocalMedia: this.downloadLocalMedia,
                      onOpenImage: this.onOpenImage,
                      onCopy: this.onCopy,
                      onShareMedia: this.onShareMedia,
                      onSaveMediaToGallery: this.onSaveMediaToGallery,
                      onSaveMediaToFile: this.onSaveMediaToFile
                    })
                  }
                }.layoutWeight(1)
              }, (img: ViewedImageEntry) => 'vimg:' + img.path + ':' + (img.pending ? '1' : '0'))
              if (pair.length === 1 && this.viewedImages.length > 1) {
                Blank().layoutWeight(1)
              }
            }.width('100%').alignItems(VerticalAlign.Top)
          }, (pair: ViewedImageEntry[], rowIdx: number) => 'vrow:' + String(rowIdx) + ':' +
            pair.map((img: ViewedImageEntry) => img.path + (img.pending ? ':1' : ':0')).join('|'))
        }.width('100%')
      }

      if (this.htmlRenders.length > 0) {
        Column({ space: 8 }) {
          ForEach(this.htmlRenders, (entry: HtmlRenderEntry) => {
            ThreadHtmlRenderCard({
              connection: this.connection,
              entry,
              scopeKey: this.htmlRenderScopeKey,
              onOpenFullscreen: this.onOpenHtmlFullscreen,
              onOpenExternalLink: this.onOpenExternalLink,
              onOpenImage: this.onOpenHtmlImage
            })
          }, (entry: HtmlRenderEntry) => entry.id + ':' + entry.render.attachmentId)
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct MessageWorkSlot {
  connection: T3Client | undefined = undefined;
  @Prop messageId: string = '';
  @Prop slotKind: 'before' | 'afterUser' | 'afterAssistant' = 'before';
  @Prop htmlRenderScopeKey: string = '';
  @Prop mediaReady: boolean = true;
  @Consume('t3WorkMap') workMap: MessageWorkMap;
  @Consume('t3CanOpenDiff') canOpenDiff: boolean;
  onToggleGroup: (group: TurnWorkGroup) => void = () => {};
  onCopy: (value: string) => void = () => {};
  onReference: (line: ActivityLine) => void = () => {};
  onOpenDiff: () => void = () => {};
  onOpenHtmlFullscreen: (entry: HtmlRenderEntry, uri: string) => void = () => {};
  onOpenHtmlImage: (request: HtmlRenderImageRequest) => void = () => {};
  onOpenExternalLink: (url: string) => void = () => {};
  onOpenImage: (source: string) => void = () => {};
  resolveMedia: ((source: string, refresh: boolean) => Promise<ResolvedMarkdownMedia>) | undefined = undefined;
  downloadLocalMedia: ((url: string, kind: string, displayPath: string) => Promise<string>) | undefined = undefined;
  onShareMedia: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToGallery: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToFile: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;

  private currentGroup(): TurnWorkGroup | undefined {
    if (!this.messageId || !this.workMap) return undefined;
    if (this.slotKind === 'before') return this.workMap.before[this.messageId];
    if (this.slotKind === 'afterAssistant') return this.workMap.afterAssistant[this.messageId];
    return this.workMap.afterUser[this.messageId];
  }

  build() {
    Column() {
      if (this.currentGroup()) {
        Column() {
          ThreadActivity({
            connection: this.connection,
            groupId: this.currentGroup()!.groupId,
            items: this.currentGroup()!.items,
            prominentItems: this.currentGroup()!.prominent,
            htmlRenders: this.currentGroup()!.htmlRenders,
            viewedImages: this.currentGroup()!.viewedImages,
            generatedImages: this.currentGroup()!.generatedImages,
            adjacentMessageImagePaths: this.currentGroup()!.adjacentMessageImagePaths,
            htmlRenderScopeKey: this.htmlRenderScopeKey,
            mediaReady: this.mediaReady,
            headerLabel: this.currentGroup()!.runMeta ? this.currentGroup()!.runMeta!.headerLabel : '',
            summaryLabel: this.currentGroup()!.summary.label,
            summaryIcon: this.currentGroup()!.summary.summaryIcon,
            failureLabel: this.currentGroup()!.summary.failureLabel,
            checkpointText: this.currentGroup()!.checkpoint ? this.currentGroup()!.checkpoint!.label : '',
            checkpointAdditions: this.currentGroup()!.checkpoint ? this.currentGroup()!.checkpoint!.additionsText : '',
            checkpointDeletions: this.currentGroup()!.checkpoint ? this.currentGroup()!.checkpoint!.deletionsText : '',
            checkpointFiles: this.currentGroup()!.checkpoint ? this.currentGroup()!.checkpoint!.filePaths.join('\n') : '',
            checkpointAccessible: this.currentGroup()!.checkpoint ? this.currentGroup()!.checkpoint!.accessibleLabel : '',
            isRunning: this.currentGroup()!.runMeta ? this.currentGroup()!.runMeta!.running : this.currentGroup()!.summary.running,
            isInterrupted: this.currentGroup()!.runMeta ? this.currentGroup()!.runMeta!.interrupted : false,
            defaultExpanded: this.currentGroup()!.defaultExpanded,
            canOpenDiff: this.canOpenDiff,
            revision: this.currentGroup()!.revision,
            onToggleGroup: () => {
              const g = this.currentGroup();
              if (g) this.onToggleGroup(g);
            },
            onCopy: this.onCopy,
            onReference: this.onReference,
            onOpenDiff: this.onOpenDiff,
            onOpenHtmlFullscreen: this.onOpenHtmlFullscreen,
            onOpenHtmlImage: this.onOpenHtmlImage,
            onOpenExternalLink: this.onOpenExternalLink,
            onOpenImage: this.onOpenImage,
            resolveMedia: this.resolveMedia,
            downloadLocalMedia: this.downloadLocalMedia,
            onShareMedia: this.onShareMedia,
            onSaveMediaToGallery: this.onSaveMediaToGallery,
            onSaveMediaToFile: this.onSaveMediaToFile
          })
        }
        .width('100%')
        .padding(this.slotKind === 'before' ? { top: 2, bottom: 8 } : { top: 8, bottom: 2 })
      }
    }.width('100%')
  }
}

@Component
export struct ThreadThinkingRow {
  @Prop label: string = '正在思考…';
  @Prop kind: string = 'thinking';
  @Prop providerDriver: string = '';
  @Prop providerModel: string = '';
  @Prop @Watch('syncPulse') active: boolean = true;
  @State private pulseOpacity: number = 1;

  private syncPulse(): void {
    if (this.active) {
      try {
        this.getUIContext().animateTo({
          duration: 850,
          curve: Curve.EaseInOut,
          iterations: -1,
          playMode: PlayMode.Alternate
        }, () => {
          this.pulseOpacity = 0.45;
        });
      } catch (_) {}
    } else {
      try {
        this.getUIContext().animateTo({ duration: 150 }, () => {
          this.pulseOpacity = 1;
        });
      } catch (_) {
        this.pulseOpacity = 1;
      }
    }
  }

  build() {
    Row({ space: 6 }) {
      if (this.kind === 'starting' && providerLogoKind(this.providerDriver, this.providerModel) !== 'none') {
        ProviderLogo({ driver: this.providerDriver, model: this.providerModel, logoSize: 15 })
      } else {
        Image($r('app.media.ui_thinking'))
          .width(15)
          .height(15)
          .objectFit(ImageFit.Contain)
          .opacity(0.85)
          .accessibilityLevel('no')
      }
      Text(this.label || '正在思考…')
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.ink'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
    }
    .width('100%')
    .constraintSize({ minHeight: 28 })
    .padding({ left: 2, right: 2, top: 3, bottom: 3 })
    .opacity(this.pulseOpacity)
    .alignItems(VerticalAlign.Center)
    .accessibilityGroup(true)
    .accessibilityText(this.label || '正在思考…')
    .onAppear(() => { this.syncPulse(); })
  }
}
