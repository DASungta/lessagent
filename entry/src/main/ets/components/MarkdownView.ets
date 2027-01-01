import { LengthMetrics } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { resourceManager } from '@kit.LocalizationKit';
import {
  classifyMarkdownMediaSource,
  CODE_BLOCK_COLLAPSED_MAX_HEIGHT_VP,
  CodeToken,
  codeTokens,
  computeTableColumnWidth,
  computeTableMathColumnWidth,
  flattenCodeBlockTokens,
  InlineSpan,
  inlineSpans,
  MarkdownBlock,
  MarkdownListItem,
  markdownDocument,
  ResolvedMarkdownMedia,
  shouldCollapseCodeBlock,
  TABLE_DEFAULT_COLUMN_WIDTH_VP,
  TABLE_MATH_CELL_PADDING_VP,
  TABLE_MATH_MAX_COLUMN_WIDTH_VP
} from '../protocol/Markdown';
import { isInlineFileLinkCode } from '../protocol/MarkdownLinks';
import { canSaveToPhotoGallery, mediaCopyLabel, mediaCopyValue, mediaFileName } from '../protocol/MediaTransfer';
import { parseMermaid, parseMermaidClass, parseMermaidSequence, parseMermaidState } from '../protocol/Mermaid';
import { isEffectiveDarkMode } from '../protocol/Settings';
import { currentAppearance } from '../services/Appearance';
import { RenderedMath, renderMathFormula } from '../services/MathRenderer';
import { MermaidView } from './MermaidView';
import { SequenceView } from './SequenceView';
import { ClassDiagramView } from './ClassDiagramView';
import { StateDiagramView } from './StateDiagramView';
import { FontSize, LineHeight, Radius, Space } from '../common/Theme';

interface RenderedInlineSpan extends InlineSpan {
  rendered?: RenderedMath;
}

interface InlineSegment {
  kind: 'text' | 'mathBlock';
  spans: RenderedInlineSpan[];
  hasTallMath: boolean;
  mathSpan?: InlineSpan;
  rendered?: RenderedMath;
}

interface FlowTextSpan {
  kind: string;
  text: string;
  href?: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  raw?: string;
  rendered?: RenderedMath;
  fontSize: number;
  lineHeight: number;
  weight: FontWeight;
  muted?: boolean;
  accent?: boolean;
}

interface FlowSpansResult {
  items: FlowTextSpan[];
  hasTallMath: boolean;
}

interface RenderedDocumentItem {
  kind: 'flow' | 'block';
  key: string;
  flowSpans?: FlowTextSpan[];
  hasTallMath?: boolean;
  block?: MarkdownBlock;
  blockIndex: number;
}

@Component
export struct MarkdownMediaBlock {
  @Prop @Watch('onSourceChange') source: string = '';
  @Prop alt: string = '';
  @Prop initialKind: string = '';
  @Prop @Watch('onSourceChange') scopeKey: string = '';
  @Prop @Watch('onSourceChange') mediaReady: boolean = true;
  @Prop maxImageHeight: number = 360;
  resolveMedia: ((source: string, refresh: boolean) => Promise<ResolvedMarkdownMedia>) | undefined = undefined;
  downloadLocalMedia: ((url: string, kind: string, displayPath: string, source?: string) => Promise<string>) | undefined = undefined;
  onOpenImage: (source: string) => void = () => {};
  onCopy: ((value: string) => void) | undefined = undefined;
  onShareMedia: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToGallery: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToFile: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  @State resolvedUrl: string = '';
  @State resolvedKind: string = 'image';
  @State loading: boolean = false;
  @State loadFailed: boolean = false;
  @State errorText: string = '';
  @State mediaAspectRatio: number = 0;
  private loadSeq: number = 0;
  private retriedAfterError: boolean = false;
  private fallbackTried: boolean = false;
  private displayPath: string = '';

  aboutToAppear(): void {
    this.startResolve();
  }

  aboutToDisappear(): void {
    this.loadSeq += 1;
  }

  onSourceChange(): void {
    this.retriedAfterError = false;
    this.fallbackTried = false;
    this.startResolve();
  }

  private isAttachmentSource(): boolean {
    return this.source.startsWith('t3-attachment://');
  }

  private isToolImageSource(): boolean {
    return this.source.startsWith('t3-tool-image://');
  }

  private isEnvironmentSource(): boolean {
    if (this.isAttachmentSource() || this.isToolImageSource()) return true;
    const classified = classifyMarkdownMediaSource(this.source, '/');
    return classified.access === 'environment';
  }

  private mediaTypeLabel(): string {
    return this.resolvedKind === 'video' ? '视频' : '图片';
  }

  private clampRatio(width: number, height: number): number {
    if (width <= 0 || height <= 0) return 0;
    return Math.min(Math.max(width / height, 0.25), 4);
  }

  private startResolve(): void {
    if (this.isAttachmentSource() || this.isToolImageSource()) {
      this.resolvedKind = this.initialKind === 'video' ? 'video' : 'image';
      if (this.resolveMedia) {
        if (!this.mediaReady) {
          this.loadSeq += 1;
          this.loading = !this.resolvedUrl;
          this.loadFailed = false;
          this.errorText = '';
          return;
        }
        void this.load(false);
        return;
      }
      this.loadSeq += 1;
      this.resolvedUrl = '';
      this.loading = false;
      this.loadFailed = false;
      this.errorText = '';
      this.mediaAspectRatio = 0;
      return;
    }
    const classified = classifyMarkdownMediaSource(this.source, '/');
    const inferredKind = this.initialKind === 'video' ? 'video' : (classified.kind || 'image');
    if (classified.access === 'direct') {
      this.loadSeq += 1;
      this.resolvedUrl = classified.uri;
      this.resolvedKind = inferredKind;
      this.displayPath = classified.displayPath;
      this.loading = false;
      this.loadFailed = false;
      this.errorText = '';
      this.mediaAspectRatio = 0;
      return;
    }
    if (classified.access === 'environment' && this.resolveMedia) {
      this.resolvedKind = inferredKind;
      if (!this.mediaReady) {
        this.loadSeq += 1;
        this.loading = !this.resolvedUrl;
        this.loadFailed = false;
        this.errorText = '';
        return;
      }
      void this.load(false);
      return;
    }
    this.loadSeq += 1;
    this.resolvedUrl = '';
    this.resolvedKind = inferredKind;
    this.displayPath = '';
    this.loading = false;
    this.loadFailed = false;
    this.errorText = '';
    this.mediaAspectRatio = 0;
  }

  private async load(refresh: boolean): Promise<void> {
    if (!this.resolveMedia) return;
    const seq = ++this.loadSeq;
    this.loading = true;
    this.loadFailed = false;
    this.errorText = '';
    if (refresh) this.resolvedUrl = '';
    try {
      const resolved = await this.resolveMedia(this.source, refresh);
      if (seq !== this.loadSeq) return;
      this.resolvedUrl = resolved.url;
      this.resolvedKind = resolved.kind || this.resolvedKind || 'image';
      this.displayPath = resolved.displayPath || this.alt || this.source;
      this.mediaAspectRatio = this.clampRatio(resolved.width, resolved.height);
      this.loading = false;
      this.loadFailed = !resolved.url;
      this.errorText = resolved.url ? '' : (this.mediaTypeLabel() + '链接无效');
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.loading = false;
      this.resolvedUrl = '';
      this.loadFailed = true;
      this.errorText = (error as Error).message || (this.mediaTypeLabel() + '加载失败');
    }
  }

  private async tryLocalFallback(remoteUrl: string): Promise<void> {
    if (!this.downloadLocalMedia) return;
    const seq = ++this.loadSeq;
    this.loading = true;
    this.loadFailed = false;
    this.errorText = '';
    this.resolvedUrl = '';
    try {
      const localUri = await this.downloadLocalMedia(remoteUrl, this.resolvedKind, this.displayPath || this.alt || this.source, this.source);
      if (seq !== this.loadSeq) return;
      if (localUri) {
        this.resolvedUrl = localUri;
        this.loading = false;
        this.loadFailed = false;
        this.errorText = '';
        return;
      }
      throw new Error(this.mediaTypeLabel() + '本地缓存失败');
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.loading = false;
      this.resolvedUrl = '';
      this.loadFailed = true;
      this.errorText = (error as Error).message || (this.mediaTypeLabel() + '无法加载，点按重试');
    }
  }

  private handleMediaError(): void {
    const failedUrl = this.resolvedUrl;
    if (!this.retriedAfterError && this.resolveMedia && this.isEnvironmentSource()) {
      this.retriedAfterError = true;
      void this.load(true);
      return;
    }
    if (!this.fallbackTried && this.downloadLocalMedia && /^https?:\/\//i.test(failedUrl)) {
      this.fallbackTried = true;
      void this.tryLocalFallback(failedUrl);
      return;
    }
    this.resolvedUrl = '';
    this.loading = false;
    this.loadFailed = true;
    this.errorText = this.mediaTypeLabel() + '无法加载，点按重试';
  }

  private effectiveDisplayPath(): string {
    if (this.displayPath) return this.displayPath;
    if (this.isAttachmentSource() || this.isToolImageSource()) return this.alt;
    return this.source;
  }

  private effectiveFileName(): string {
    return mediaFileName(this.effectiveDisplayPath(), this.alt, this.resolvedUrl, '', this.resolvedKind);
  }

  private canSaveGallery(): boolean {
    return canSaveToPhotoGallery(this.effectiveFileName(), '', this.resolvedKind);
  }

  private copyValue(): string {
    return mediaCopyValue(this.effectiveDisplayPath(), this.resolvedUrl);
  }

  private copyLabel(): string {
    return mediaCopyLabel(this.effectiveDisplayPath(), this.resolvedUrl);
  }

  @Builder
  mediaContextMenu() {
    Menu() {
      MenuItem({ content: this.resolvedKind === 'video' ? '全屏播放' : '全屏预览' })
        .onClick(() => { this.onOpenImage(this.source); })
      if (this.onSaveMediaToGallery && this.canSaveGallery()) {
        MenuItem({ content: '保存到相册' })
          .onClick(() => {
            this.onSaveMediaToGallery!(this.source, this.alt, this.resolvedKind, this.resolvedUrl, this.effectiveDisplayPath());
          })
      }
      if (this.onSaveMediaToFile) {
        MenuItem({ content: '保存到文件' })
          .onClick(() => {
            this.onSaveMediaToFile!(this.source, this.alt, this.resolvedKind, this.resolvedUrl, this.effectiveDisplayPath());
          })
      }
      if (this.onShareMedia) {
        MenuItem({ content: '分享' })
          .onClick(() => {
            this.onShareMedia!(this.source, this.alt, this.resolvedKind, this.resolvedUrl, this.effectiveDisplayPath());
          })
      }
      if (this.onCopy && this.copyValue()) {
        MenuItem({ content: this.copyLabel() })
          .onClick(() => {
            const value = this.copyValue();
            if (value) this.onCopy!(value);
          })
      }
    }
  }

  build() {
    if (this.resolvedUrl && this.resolvedKind === 'video') {
      Column({ space: 0 }) {
        Video({ src: this.resolvedUrl })
          .width('100%')
          .height(220)
          .objectFit(ImageFit.Contain)
          .controls(true)
          .backgroundColor(Color.Black)
          .onError(() => { this.handleMediaError(); })
        Row({ space: 10 }) {
          Text(this.alt || '视频')
            .fontSize(12)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
            .onClick(() => this.onOpenImage(this.source))
          if (this.onSaveMediaToGallery || this.onSaveMediaToFile) {
            Text('保存')
              .fontSize(12)
              .fontColor($r('app.color.primary_text'))
              .padding({ left: 4, right: 4, top: 2, bottom: 2 })
              .onClick(() => {
                if (this.onSaveMediaToGallery && this.canSaveGallery()) {
                  this.onSaveMediaToGallery(this.source, this.alt, this.resolvedKind, this.resolvedUrl, this.effectiveDisplayPath());
                } else if (this.onSaveMediaToFile) {
                  this.onSaveMediaToFile(this.source, this.alt, this.resolvedKind, this.resolvedUrl, this.effectiveDisplayPath());
                }
              })
          }
          if (this.onShareMedia) {
            Text('分享')
              .fontSize(12)
              .fontColor($r('app.color.primary_text'))
              .padding({ left: 4, right: 4, top: 2, bottom: 2 })
              .onClick(() => {
                this.onShareMedia!(this.source, this.alt, this.resolvedKind, this.resolvedUrl, this.effectiveDisplayPath());
              })
          }
          Text('全屏')
            .fontSize(12)
            .fontColor($r('app.color.primary_text'))
            .padding({ left: 4, right: 2, top: 2, bottom: 2 })
            .onClick(() => this.onOpenImage(this.source))
        }
        .width('100%')
        .padding({ left: 10, right: 10, top: 8, bottom: 8 })
        .backgroundColor($r('app.color.card'))
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .borderRadius(10)
      .border({ width: 1, color: $r('app.color.border') })
      .clip(true)
      .bindContextMenu(this.mediaContextMenu(), ResponseType.LongPress)
    } else if (this.resolvedUrl) {
      Column() {
        if (this.mediaAspectRatio > 0) {
          Image(this.resolvedUrl)
            .width('100%')
            .aspectRatio(this.mediaAspectRatio)
            .constraintSize({ maxHeight: this.maxImageHeight })
            .objectFit(ImageFit.Contain)
            .draggable(false)
            .accessibilityText(this.alt || '图片')
            .onError(() => { this.handleMediaError(); })
        } else {
          Image(this.resolvedUrl)
            .width('100%')
            .constraintSize({ minHeight: Math.min(this.maxImageHeight, 120), maxHeight: this.maxImageHeight })
            .objectFit(ImageFit.Contain)
            .draggable(false)
            .accessibilityText(this.alt || '图片')
            .onComplete((event) => {
              if (event && event.width > 0 && event.height > 0 && this.mediaAspectRatio <= 0) {
                this.mediaAspectRatio = this.clampRatio(event.width, event.height);
              }
            })
            .onError(() => { this.handleMediaError(); })
        }
      }
      .width('100%')
      .backgroundColor($r('app.color.card'))
      .borderRadius(10)
      .border({ width: 1, color: $r('app.color.border') })
      .clip(true)
      .onClick(() => this.onOpenImage(this.source))
      .bindContextMenu(this.mediaContextMenu(), ResponseType.LongPress)
    } else if (this.loading) {
      Row({ space: 8 }) {
        LoadingProgress().width(16).height(16).color($r('app.color.muted'))
        Text(this.alt ? '正在加载' + this.mediaTypeLabel() + '：' + this.alt : '正在加载' + this.mediaTypeLabel() + '…')
          .fontSize(13)
          .fontColor($r('app.color.muted'))
          .layoutWeight(1)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .padding(10)
      .width('100%')
      .backgroundColor($r('app.color.bubble'))
      .borderRadius(10)
      .alignItems(VerticalAlign.Center)
    } else if (this.loadFailed) {
      Row({ space: 8 }) {
        Column({ space: 2 }) {
          Text(this.alt || this.source)
            .fontSize(13)
            .fontColor($r('app.color.primary_text'))
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.errorText) {
            Text(this.errorText)
              .fontSize(12)
              .fontColor($r('app.color.muted'))
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if ((this.resolveMedia && this.isEnvironmentSource()) || this.downloadLocalMedia) {
          Button('重试', { type: ButtonType.Normal })
            .fontSize(12)
            .fontColor($r('app.color.primary_text'))
            .backgroundColor($r('app.color.card'))
            .borderRadius(8)
            .constraintSize({ minHeight: 32 })
            .padding({ left: 10, right: 10 })
            .onClick(() => {
              this.retriedAfterError = false;
              this.fallbackTried = false;
              if (this.resolveMedia && this.isEnvironmentSource()) {
                void this.load(true);
              } else {
                this.startResolve();
              }
            })
        }
      }
      .padding(10)
      .width('100%')
      .backgroundColor($r('app.color.bubble'))
      .borderRadius(10)
      .alignItems(VerticalAlign.Center)
      .onClick(() => this.onOpenImage(this.source))
    } else {
      Row({ space: 8 }) {
        Text(this.mediaTypeLabel()).fontSize(12).fontColor($r('app.color.muted'))
        Text(this.alt || this.source).fontSize(13).fontColor($r('app.color.primary_text'))
          .layoutWeight(1).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.padding(10).width('100%').backgroundColor($r('app.color.bubble')).borderRadius(10)
        .onClick(() => this.onOpenImage(this.source))
    }
  }
}

@Component
export struct MarkdownView {
  @Prop markdown: string = '';
  @Prop selectable: boolean = true;
  @Prop compact: boolean = false;
  @Prop literalMath: boolean = false;
  @Prop mediaScopeKey: string = '';
  @Prop mediaReady: boolean = true;
  @StorageProp('t3SystemColorMode') systemColorMode: number = -1;
  @StorageProp('t3AppearanceMode') appearanceMode: string = '';
  onCopy: (value: string) => void = () => {};
  onSelectText: (() => void) | undefined = undefined;
  onOpenLink: (url: string) => void = () => {};
  onOpenImage: (path: string) => void = () => {};
  onShareMedia: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToGallery: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  onSaveMediaToFile: ((source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => void) | undefined = undefined;
  resolveMedia: ((source: string, refresh: boolean) => Promise<ResolvedMarkdownMedia>) | undefined = undefined;
  downloadLocalMedia: ((url: string, kind: string, displayPath: string, source?: string) => Promise<string>) | undefined = undefined;
  @State expanded: Record<string, boolean> = {};
  @State wrapCode: Record<string, boolean> = {};
  @State expandedCode: Record<string, boolean> = {};

  private textEditMenuOptions(): EditMenuOptions {
    return {
      onCreateMenu: (menuItems: Array<TextMenuItem>): Array<TextMenuItem> => {
        if (!this.selectable || !this.onSelectText) return menuItems;
        const freeSelectItem: TextMenuItem = {
          content: '自由选择全文',
          id: TextMenuItemId.of('t3.free_select')
        };
        return menuItems.concat([freeSelectItem]);
      },
      onMenuItemClick: (menuItem: TextMenuItem, _range: TextRange): boolean => {
        if (menuItem.id.equals(TextMenuItemId.of('t3.free_select'))) {
          try { this.getUIContext().getFocusController().clearFocus(); } catch (_) {}
          if (this.onSelectText) this.onSelectText();
          return false;
        }
        return false;
      }
    };
  }

  private toggleCodeWrap(key: string): void {
    const next: Record<string, boolean> = {};
    for (const k of Object.keys(this.wrapCode)) next[k] = this.wrapCode[k];
    next[key] = !next[key];
    this.wrapCode = next;
  }

  private toggleCodeExpand(key: string): void {
    const next: Record<string, boolean> = {};
    for (const k of Object.keys(this.expandedCode)) next[k] = this.expandedCode[k];
    next[key] = !next[key];
    this.expandedCode = next;
  }

  private hostResourceManager(): resourceManager.ResourceManager | undefined {
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined;
      return ctx?.resourceManager;
    } catch (_) {
      return undefined;
    }
  }

  private isDarkTheme(): boolean {
    return isEffectiveDarkMode(this.appearanceMode || currentAppearance || 'system', this.systemColorMode);
  }

  private themeTag(): string {
    return this.isDarkTheme() ? 'd' : 'l';
  }

  private toneArgb(tone: 'ink' | 'muted' | 'link'): number {
    const dark = this.isDarkTheme();
    if (tone === 'link') return dark ? 0xFF5291FF : 0xFF0A59F7;
    if (tone === 'muted') return dark ? 0xFF999999 : 0xFF666666;
    return dark ? 0xFFF2F2F2 : 0xFF181818;
  }

  private bodyTone(): 'ink' | 'muted' {
    return this.compact ? 'muted' : 'ink';
  }

  private mathDisplaySize(): number {
    return this.compact ? 15 : 17;
  }

  private inlineMathSize(textSize: number): number {
    return Math.max(12, textSize * 1.05);
  }

  private buildInlineSegments(
    spans: InlineSpan[],
    size: number,
    lineHeight: number,
    tone: 'ink' | 'muted',
    inTable: boolean
  ): InlineSegment[] {
    const segments: InlineSegment[] = [];
    let currentSpans: RenderedInlineSpan[] = [];
    let currentTall = false;
    const rm = this.hostResourceManager();
    const maxInlineWidth = inTable
      ? (TABLE_MATH_MAX_COLUMN_WIDTH_VP - TABLE_MATH_CELL_PADDING_VP)
      : (this.compact ? 200 : 240);

    const flushText = (): void => {
      if (currentSpans.length > 0) {
        segments.push({ kind: 'text', spans: currentSpans, hasTallMath: currentTall });
        currentSpans = [];
        currentTall = false;
      }
    };

    const toRenderedSpan = (span: InlineSpan, rendered?: RenderedMath): RenderedInlineSpan => {
      const next: RenderedInlineSpan = { kind: span.kind, text: span.text };
      if (span.href !== undefined) next.href = span.href;
      if (span.bold !== undefined) next.bold = span.bold;
      if (span.italic !== undefined) next.italic = span.italic;
      if (span.strike !== undefined) next.strike = span.strike;
      if (span.display !== undefined) next.display = span.display;
      if (span.raw !== undefined) next.raw = span.raw;
      if (rendered !== undefined) next.rendered = rendered;
      return next;
    };

    for (let i = 0; i < spans.length; i += 1) {
      const span = spans[i];
      if (span.kind === 'math') {
        const displayMode = span.display === true;
        const argb = span.href ? this.toneArgb('link') : this.toneArgb(tone);
        const mathSize = displayMode ? this.mathDisplaySize() : this.inlineMathSize(size);
        const rendered = renderMathFormula(span.text, displayMode, mathSize, argb, rm);
        if (rendered.ok && rendered.pixelMap) {
          const promoteScrollable = inTable
            ? (rendered.widthVp > maxInlineWidth)
            : (displayMode || rendered.widthVp > maxInlineWidth);
          if (promoteScrollable) {
            flushText();
            segments.push({
              kind: 'mathBlock',
              spans: [],
              hasTallMath: false,
              mathSpan: span,
              rendered
            });
            continue;
          }
          if (rendered.totalHeightVp > lineHeight - 2) {
            currentTall = true;
          }
          currentSpans.push(toRenderedSpan(span, rendered));
          continue;
        }
        currentSpans.push(toRenderedSpan(span));
        continue;
      }
      currentSpans.push(toRenderedSpan(span));
    }
    flushText();
    return segments;
  }

  private tableColumnWidths(block: MarkdownBlock): number[] {
    let colCount = block.header.length;
    for (let r = 0; r < block.rows.length; r += 1) {
      if (block.rows[r].length > colCount) colCount = block.rows[r].length;
    }
    const widths: number[] = [];
    for (let c = 0; c < colCount; c += 1) widths.push(this.tableColumnWidth(block, c));
    if (this.literalMath) return widths;
    const rm = this.hostResourceManager();
    const argb = this.toneArgb('ink');
    const linkArgb = this.toneArgb('link');
    const measureCell = (cell: string, col: number): void => {
      if (!cell || (!cell.includes('$') && !cell.includes('\\(') && !cell.includes('\\['))) return;
      const spans = inlineSpans(cell, undefined, 0, this.literalMath);
      for (let i = 0; i < spans.length; i += 1) {
        const span = spans[i];
        if (span.kind !== 'math') continue;
        const rendered = renderMathFormula(
          span.text,
          span.display === true,
          span.display ? 15 : this.inlineMathSize(13),
          span.href ? linkArgb : argb,
          rm
        );
        if (rendered.ok && rendered.widthVp > 0) {
          widths[col] = computeTableMathColumnWidth(widths[col], rendered.widthVp);
        }
      }
    };
    for (let c = 0; c < block.header.length; c += 1) measureCell(block.header[c], c);
    for (let r = 0; r < block.rows.length; r += 1) {
      for (let c = 0; c < block.rows[r].length; c += 1) measureCell(block.rows[r][c], c);
    }
    return widths;
  }

  @Builder
  mathContextMenu(raw: string) {
    Menu() {
      MenuItem({ content: '复制 LaTeX' })
        .onClick(() => { this.onCopy(raw); })
    }
  }

  @Builder
  displayMathView(
    tex: string,
    raw: string,
    fontSize: number,
    tone: 'ink' | 'muted',
    cardSurface: boolean,
    preRendered?: RenderedMath
  ) {
    this.displayMathResolved(
      raw,
      cardSurface,
      preRendered !== undefined
        ? preRendered
        : renderMathFormula(tex, true, fontSize, this.toneArgb(tone), this.hostResourceManager())
    )
  }

  @Builder
  displayMathResolved(raw: string, cardSurface: boolean, rendered: RenderedMath) {
    if (rendered.ok && rendered.pixelMap) {
      Scroll() {
        Row() {
          Image(rendered.pixelMap)
            .width(rendered.widthVp)
            .height(rendered.totalHeightVp)
            .objectFit(ImageFit.Fill)
            .draggable(false)
            .accessibilityText(raw)
        }
        .constraintSize({ minWidth: '100%', minHeight: cardSurface ? 44 : 36 })
        .justifyContent(FlexAlign.Center)
        .alignItems(VerticalAlign.Center)
        .padding(cardSurface ? Space.sm : { left: Space.xs, right: Space.xs, top: Space.xxs, bottom: Space.xxs })
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Auto)
      .align(Alignment.Start)
      .width('100%')
      .backgroundColor(cardSurface ? $r('app.color.card') : Color.Transparent)
      .borderRadius(cardSurface ? Radius.tool : 0)
      .border(cardSurface ? { width: 1, color: $r('app.color.border') } : { width: 0 })
      .bindContextMenu(this.mathContextMenu(raw), ResponseType.LongPress)
    } else {
      Scroll() {
        Text(raw)
          .fontFamily('monospace')
          .fontSize(FontSize.mono)
          .fontColor($r('app.color.ink'))
          .padding(Space.sm)
          .copyOption(this.selectable ? CopyOptions.LocalDevice : CopyOptions.None)
          .editMenuOptions(this.textEditMenuOptions())
      }
      .scrollable(ScrollDirection.Horizontal)
      .align(Alignment.Start)
      .width('100%')
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.tool)
      .border({ width: 1, color: $r('app.color.border') })
    }
  }

  private bodySize(): number {
    return this.compact ? FontSize.callout : FontSize.body;
  }

  private bodyLineHeight(): number {
    return this.compact ? 20 : 23;
  }

  private bodyColor(): ResourceColor {
    return this.compact ? $r('app.color.muted') : $r('app.color.ink');
  }

  private headingSize(level: number): number {
    if (this.compact) return level <= 2 ? 15 : 14;
    return level === 1 ? 24 : level === 2 ? 21 : level === 3 ? 19 : level === 4 ? 17 : 16;
  }

  private cellAlign(block: MarkdownBlock, index: number): TextAlign {
    if (index >= block.align.length) return TextAlign.Start;
    if (block.align[index] === 'right') return TextAlign.End;
    if (block.align[index] === 'center') return TextAlign.Center;
    return TextAlign.Start;
  }

  private cellHorizontalAlign(block: MarkdownBlock, index: number): HorizontalAlign {
    if (index >= block.align.length) return HorizontalAlign.Start;
    if (block.align[index] === 'right') return HorizontalAlign.End;
    if (block.align[index] === 'center') return HorizontalAlign.Center;
    return HorizontalAlign.Start;
  }

  private tableColumnWidth(block: MarkdownBlock, index: number): number {
    return computeTableColumnWidth(block.header, block.rows, index);
  }

  private tokenColor(kind: string): ResourceColor {
    if (kind === 'keyword') return $r('app.color.primary_text');
    if (kind === 'string') return $r('app.color.diff_add_ink');
    if (kind === 'comment') return $r('app.color.muted');
    if (kind === 'number') return $r('app.color.diff_del_ink');
    return $r('app.color.ink');
  }

  private imageSpans(spans: InlineSpan[]): InlineSpan[] {
    return spans.filter((span: InlineSpan) => span.kind === 'image' && !!span.href);
  }

  private hasNonImageText(spans: InlineSpan[]): boolean {
    return spans.some((span: InlineSpan) => span.kind !== 'image' && span.text.trim().length > 0);
  }

  private segmentKey(segment: InlineSegment, segIndex: number): string {
    if (segment.kind === 'mathBlock' && segment.mathSpan) {
      return segIndex + ':' + this.themeTag() + ':mb:' + segment.mathSpan.text;
    }
    let summary = '';
    for (let i = 0; i < segment.spans.length; i += 1) {
      const s = segment.spans[i];
      summary += s.kind + ':' + s.text + '|';
    }
    return segIndex + ':' + this.themeTag() + ':' + (segment.hasTallMath ? 't:' : 'n:') + summary;
  }

  @Builder
  inlineTextSpans(
    items: RenderedInlineSpan[],
    size: number,
    lineHeight: number,
    color: ResourceColor,
    weight: FontWeight,
    hasTallMath: boolean,
    textAlign: TextAlign = TextAlign.Start
  ) {
    Text() {
      ForEach(items, (span: RenderedInlineSpan) => {
        if (span.kind === 'strong') {
          Span(span.text)
            .fontWeight(FontWeight.Bold)
            .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
            .decoration({
              type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
              color: $r('app.color.muted')
            })
        } else if (span.kind === 'em') {
          Span(span.text)
            .fontWeight(span.bold ? FontWeight.Bold : weight)
            .fontStyle(FontStyle.Italic)
            .decoration({
              type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
              color: $r('app.color.muted')
            })
        } else if (span.kind === 'strike') {
          Span(span.text)
            .fontWeight(span.bold ? FontWeight.Bold : weight)
            .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
            .decoration({ type: TextDecorationType.LineThrough, color: $r('app.color.muted') })
        } else if (span.kind === 'code') {
          if (isInlineFileLinkCode(span.text)) {
            Span(span.text).fontFamily('monospace').fontSize(size - 2)
              .fontWeight(span.bold ? FontWeight.Bold : weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .fontColor($r('app.color.primary_text'))
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.Underline,
                color: $r('app.color.primary_text')
              })
              .backgroundColor($r('app.color.control'))
              .onClick(() => { this.onOpenLink(span.text); })
          } else {
            Span(span.text).fontFamily('monospace').fontSize(size - 2)
              .fontWeight(span.bold ? FontWeight.Bold : weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
                color: $r('app.color.muted')
              })
              .backgroundColor($r('app.color.control'))
          }
        } else if (span.kind === 'link') {
          if (span.href && span.href.startsWith('t3-context://')) {
            Span(span.text).fontColor($r('app.color.primary_text'))
              .fontWeight(span.bold ? FontWeight.Bold : FontWeight.Medium)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
                color: $r('app.color.primary_text')
              })
              .onClick(() => { if (span.href) this.onOpenLink(span.href); })
          } else {
            Span(span.text).fontColor($r('app.color.primary_text'))
              .fontWeight(span.bold ? FontWeight.Bold : weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.Underline,
                color: $r('app.color.primary_text')
              })
              .onClick(() => { if (span.href) this.onOpenLink(span.href); })
          }
        } else if (span.kind === 'image') {
          Span((classifyMarkdownMediaSource(span.href || '', '/').kind === 'video' ? '[视频] ' : '[图片] ') + (span.text || '媒体'))
            .fontColor($r('app.color.muted'))
            .onClick(() => { if (span.href) this.onOpenImage(span.href); })
        } else if (span.kind === 'math') {
          if (span.rendered && span.rendered.ok && span.rendered.pixelMap) {
            ImageSpan(span.rendered.pixelMap)
              .width(span.rendered.widthVp)
              .height(span.rendered.totalHeightVp)
              .objectFit(ImageFit.Fill)
              .verticalAlign(ImageSpanAlignment.BASELINE)
              .baselineOffset(LengthMetrics.vp(-span.rendered.depthVp))
              .onClick(() => {
                if (span.href) this.onOpenLink(span.href);
                else this.onCopy(span.raw || span.text);
              })
          } else {
            Span(span.raw || span.text)
              .fontFamily('monospace')
              .fontSize(Math.max(11, size - 1))
              .fontColor(span.href ? $r('app.color.primary_text') : color)
              .fontWeight(span.bold ? FontWeight.Bold : weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .onClick(() => {
                if (span.href) this.onOpenLink(span.href);
              })
          }
        } else {
          Span(span.text)
        }
      }, (span: RenderedInlineSpan, index: number) =>
        index + ':' + this.themeTag() + ':' + span.kind + ':' + (span.bold ? 'b' : '') +
        (span.italic ? 'i' : '') + (span.strike ? 's' : '') + ':' + span.text + ':' + (span.href || ''))
    }
    .width('100%')
    .fontSize(size)
    .lineHeight(hasTallMath ? 0 : (lineHeight + 'fp'))
    .lineSpacing(hasTallMath ? LengthMetrics.vp(5) : LengthMetrics.vp(0))
    .fontColor(color)
    .fontWeight(weight)
    .textAlign(textAlign)
    .copyOption(this.selectable ? CopyOptions.LocalDevice : CopyOptions.None)
    .editMenuOptions(this.textEditMenuOptions())
  }

  private tryBuildSingleTextSpans(
    spans: InlineSpan[],
    size: number,
    lineHeight: number,
    weight: FontWeight,
    tone: 'ink' | 'muted'
  ): FlowSpansResult | undefined {
    if (this.imageSpans(spans).length > 0) return undefined;
    const segments = this.buildInlineSegments(spans, size, lineHeight, tone, false);
    if (segments.length === 0) return { items: [], hasTallMath: false };
    if (segments.length !== 1 || segments[0].kind !== 'text') return undefined;
    const seg = segments[0];
    const out: FlowTextSpan[] = [];
    for (let i = 0; i < seg.spans.length; i += 1) {
      const s = seg.spans[i];
      out.push({
        kind: s.kind,
        text: s.text,
        href: s.href,
        bold: s.bold,
        italic: s.italic,
        strike: s.strike,
        raw: s.raw,
        rendered: s.rendered,
        fontSize: size,
        lineHeight,
        weight
      });
    }
    return { items: out, hasTallMath: seg.hasTallMath };
  }

  private tryBuildFlowSpansForBlock(block: MarkdownBlock): FlowSpansResult | undefined {
    if (block.kind === 'heading') {
      const size = this.headingSize(block.level);
      const lineHeight = Math.round(size * 1.35);
      return this.tryBuildSingleTextSpans(block.spans, size, lineHeight, FontWeight.Medium, this.bodyTone());
    }
    if (block.kind === 'paragraph') {
      return this.tryBuildSingleTextSpans(
        block.spans,
        this.bodySize(),
        this.bodyLineHeight(),
        FontWeight.Normal,
        this.bodyTone()
      );
    }
    if (block.kind === 'list') {
      const items: FlowTextSpan[] = [];
      let hasTallMath = false;
      const bodySize = this.bodySize();
      const bodyLineHeight = this.bodyLineHeight();
      const bodyTone = this.bodyTone();
      for (let i = 0; i < block.items.length; i += 1) {
        const entry = block.items[i];
        const built = this.tryBuildSingleTextSpans(entry.spans, bodySize, bodyLineHeight, FontWeight.Normal, bodyTone);
        if (!built) return undefined;
        if (built.hasTallMath) hasTallMath = true;
        if (i > 0) {
          items.push({
            kind: 'spacer',
            text: '\n',
            fontSize: bodySize,
            lineHeight: bodyLineHeight,
            weight: FontWeight.Normal
          });
        }
        const indent = '  '.repeat(Math.min(entry.depth, 4));
        const markerText = entry.checked === undefined
          ? (entry.displayMarker || (entry.ordered ? entry.marker : '•'))
          : (entry.checked ? '☑' : '☐');
        items.push({
          kind: 'marker',
          text: indent + markerText + ' ',
          fontSize: bodySize,
          lineHeight: bodyLineHeight,
          weight: FontWeight.Normal,
          muted: entry.checked === undefined,
          accent: entry.checked !== undefined
        });
        for (let j = 0; j < built.items.length; j += 1) {
          items.push(built.items[j]);
        }
      }
      return { items, hasTallMath };
    }
    return undefined;
  }

  private buildRenderedDocumentItems(blocks: MarkdownBlock[]): RenderedDocumentItem[] {
    const items: RenderedDocumentItem[] = [];
    let pendingSpans: FlowTextSpan[] = [];
    let pendingKeys: string[] = [];
    let pendingTall = false;
    let pendingStart = 0;
    const bodySize = this.bodySize();
    const bodyLineHeight = this.bodyLineHeight();

    const flushFlow = (): void => {
      if (pendingSpans.length === 0) return;
      items.push({
        kind: 'flow',
        key: 'flow:' + pendingStart + ':' + pendingKeys.join('||'),
        flowSpans: pendingSpans,
        hasTallMath: pendingTall,
        blockIndex: pendingStart
      });
      pendingSpans = [];
      pendingKeys = [];
      pendingTall = false;
    };

    for (let i = 0; i < blocks.length; i += 1) {
      const b = blocks[i];
      const built = this.tryBuildFlowSpansForBlock(b);
      if (built && built.items.length > 0) {
        if (pendingSpans.length === 0) {
          pendingStart = i;
        } else {
          pendingSpans.push({
            kind: 'spacer',
            text: '\n',
            fontSize: bodySize,
            lineHeight: bodyLineHeight,
            weight: FontWeight.Normal
          });
          pendingSpans.push({
            kind: 'spacer',
            text: '\n',
            fontSize: this.compact ? 6 : 8,
            lineHeight: this.compact ? 6 : 8,
            weight: FontWeight.Normal
          });
        }
        if (built.hasTallMath) pendingTall = true;
        for (let j = 0; j < built.items.length; j += 1) {
          pendingSpans.push(built.items[j]);
        }
        pendingKeys.push(this.blockKey(b, i));
      } else {
        flushFlow();
        items.push({
          kind: 'block',
          key: this.blockKey(b, i),
          block: b,
          blockIndex: i
        });
      }
    }
    flushFlow();
    return items;
  }

  @Builder
  flowTextGroup(spans: FlowTextSpan[], hasTallMath: boolean) {
    Text() {
      ForEach(spans, (span: FlowTextSpan) => {
        if (span.kind === 'marker') {
          Span(span.text)
            .fontSize(span.fontSize)
            .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
            .fontWeight(span.weight)
            .fontColor(span.accent ? $r('app.color.primary_text') : $r('app.color.muted'))
        } else if (span.kind === 'spacer') {
          Span(span.text)
            .fontSize(span.fontSize)
            .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
        } else if (span.kind === 'strong') {
          Span(span.text)
            .fontSize(span.fontSize)
            .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
            .fontWeight(FontWeight.Bold)
            .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
            .decoration({
              type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
              color: $r('app.color.muted')
            })
        } else if (span.kind === 'em') {
          Span(span.text)
            .fontSize(span.fontSize)
            .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
            .fontWeight(span.bold ? FontWeight.Bold : span.weight)
            .fontStyle(FontStyle.Italic)
            .decoration({
              type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
              color: $r('app.color.muted')
            })
        } else if (span.kind === 'strike') {
          Span(span.text)
            .fontSize(span.fontSize)
            .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
            .fontWeight(span.bold ? FontWeight.Bold : span.weight)
            .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
            .decoration({ type: TextDecorationType.LineThrough, color: $r('app.color.muted') })
        } else if (span.kind === 'code') {
          if (isInlineFileLinkCode(span.text)) {
            Span(span.text)
              .fontFamily('monospace')
              .fontSize(Math.max(11, span.fontSize - 2))
              .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
              .fontWeight(span.bold ? FontWeight.Bold : span.weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .fontColor($r('app.color.primary_text'))
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.Underline,
                color: $r('app.color.primary_text')
              })
              .backgroundColor($r('app.color.control'))
              .onClick(() => { this.onOpenLink(span.text); })
          } else {
            Span(span.text)
              .fontFamily('monospace')
              .fontSize(Math.max(11, span.fontSize - 2))
              .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
              .fontWeight(span.bold ? FontWeight.Bold : span.weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
                color: $r('app.color.muted')
              })
              .backgroundColor($r('app.color.control'))
          }
        } else if (span.kind === 'link') {
          if (span.href && span.href.startsWith('t3-context://')) {
            Span(span.text)
              .fontSize(span.fontSize)
              .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
              .fontColor($r('app.color.primary_text'))
              .fontWeight(span.bold ? FontWeight.Bold : FontWeight.Medium)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
                color: $r('app.color.primary_text')
              })
              .onClick(() => { if (span.href) this.onOpenLink(span.href); })
          } else {
            Span(span.text)
              .fontSize(span.fontSize)
              .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
              .fontColor($r('app.color.primary_text'))
              .fontWeight(span.bold ? FontWeight.Bold : span.weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .decoration({
                type: span.strike ? TextDecorationType.LineThrough : TextDecorationType.Underline,
                color: $r('app.color.primary_text')
              })
              .onClick(() => { if (span.href) this.onOpenLink(span.href); })
          }
        } else if (span.kind === 'math') {
          if (span.rendered && span.rendered.ok && span.rendered.pixelMap) {
            ImageSpan(span.rendered.pixelMap)
              .width(span.rendered.widthVp)
              .height(span.rendered.totalHeightVp)
              .objectFit(ImageFit.Fill)
              .verticalAlign(ImageSpanAlignment.BASELINE)
              .baselineOffset(LengthMetrics.vp(-span.rendered.depthVp))
              .onClick(() => {
                if (span.href) this.onOpenLink(span.href);
                else this.onCopy(span.raw || span.text);
              })
          } else {
            Span(span.raw || span.text)
              .fontFamily('monospace')
              .fontSize(Math.max(11, span.fontSize - 1))
              .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
              .fontColor(span.href ? $r('app.color.primary_text') : this.bodyColor())
              .fontWeight(span.bold ? FontWeight.Bold : span.weight)
              .fontStyle(span.italic ? FontStyle.Italic : FontStyle.Normal)
              .onClick(() => {
                if (span.href) this.onOpenLink(span.href);
              })
          }
        } else {
          Span(span.text)
            .fontSize(span.fontSize)
            .lineHeight(hasTallMath ? 0 : (span.lineHeight + 'fp'))
            .fontWeight(span.weight)
        }
      }, (span: FlowTextSpan, index: number) =>
        index + ':' + this.themeTag() + ':' + span.kind + ':' + span.fontSize + ':' +
        (span.bold ? 'b' : '') + (span.italic ? 'i' : '') + (span.strike ? 's' : '') + ':' +
        span.text + ':' + (span.href || ''))
    }
    .width('100%')
    .fontSize(this.bodySize())
    .lineSpacing(hasTallMath ? LengthMetrics.vp(5) : LengthMetrics.vp(0))
    .fontColor(this.bodyColor())
    .textAlign(TextAlign.Start)
    .copyOption(this.selectable ? CopyOptions.LocalDevice : CopyOptions.None)
    .editMenuOptions(this.textEditMenuOptions())
  }

  @Builder
  inline(
    spans: InlineSpan[],
    size: number,
    lineHeight: number,
    color: ResourceColor,
    weight: FontWeight,
    tone: 'ink' | 'muted' = 'ink',
    inTable: boolean = false,
    textAlign: TextAlign = TextAlign.Start
  ) {
    if (this.hasNonImageText(spans) || this.imageSpans(spans).length === 0) {
      Column({ space: Space.xxs }) {
        ForEach(
          this.buildInlineSegments(spans, size, lineHeight, tone, inTable),
          (segment: InlineSegment) => {
            if (segment.kind === 'mathBlock' && segment.mathSpan && segment.rendered) {
              this.displayMathResolved(
                segment.mathSpan.raw || segment.mathSpan.text,
                !inTable && segment.mathSpan.display === true,
                segment.rendered
              )
            } else {
              this.inlineTextSpans(segment.spans, size, lineHeight, color, weight, segment.hasTallMath, textAlign)
            }
          },
          (segment: InlineSegment, segIndex: number) => this.segmentKey(segment, segIndex)
        )
      }.width('100%').alignItems(HorizontalAlign.Start)
    }
    if (this.imageSpans(spans).length > 0) {
      Column({ space: 6 }) {
        ForEach(this.imageSpans(spans), (span: InlineSpan, index: number) => {
          MarkdownMediaBlock({
            source: span.href || '',
            alt: span.text,
            scopeKey: this.mediaScopeKey,
            mediaReady: this.mediaReady,
            resolveMedia: this.resolveMedia,
            downloadLocalMedia: this.downloadLocalMedia,
            onOpenImage: this.onOpenImage,
            onCopy: this.onCopy,
            onShareMedia: this.onShareMedia,
            onSaveMediaToGallery: this.onSaveMediaToGallery,
            onSaveMediaToFile: this.onSaveMediaToFile
          })
        }, (span: InlineSpan, index: number) => index + ':' + (span.href || '') + ':' + span.text)
      }.width('100%').margin({ top: this.hasNonImageText(spans) ? 6 : 0 })
    }
  }

  @Builder
  listBlock(block: MarkdownBlock) {
    Column({ space: this.compact ? 3 : 4 }) {
      ForEach(block.items, (item: MarkdownListItem, index: number) => {
        Row({ space: 6 }) {
          Text(item.checked === undefined
            ? (item.displayMarker || (item.ordered ? item.marker : '•'))
            : (item.checked ? '☑' : '☐'))
            .fontSize(this.bodySize())
            .lineHeight(this.bodyLineHeight() + 'fp')
            .fontColor(item.checked === undefined ? $r('app.color.muted') : $r('app.color.primary_text'))
            .constraintSize({ minWidth: this.compact ? 22 : 28 })
            .maxLines(1)
            .flexShrink(0)
            .textAlign(TextAlign.End)
          Column() {
            this.inline(item.spans, this.bodySize(), this.bodyLineHeight(), this.bodyColor(), FontWeight.Normal, this.bodyTone(), false)
          }.layoutWeight(1)
        }.width('100%').padding({ left: Math.min(item.depth, 4) * (this.compact ? 12 : 18) }).alignItems(VerticalAlign.Top)
      }, (item: MarkdownListItem, index: number) =>
        index + ':' + this.themeTag() + ':' + item.depth + ':' + item.displayMarker + ':' + String(item.checked) + ':' + item.text)
    }.width('100%')
  }

  @Builder
  tableBlock(block: MarkdownBlock) {
    this.tableBlockWithWidths(block, this.tableColumnWidths(block))
  }

  @Builder
  tableBlockWithWidths(block: MarkdownBlock, colWidths: number[]) {
    Scroll() {
      Column() {
        Row() {
          ForEach(block.header, (cell: string, index: number) => {
            Column() {
              this.inline(inlineSpans(cell, undefined, 0, this.literalMath), 13, 19, $r('app.color.ink'), FontWeight.Medium, 'ink', true, this.cellAlign(block, index))
            }.width(index < colWidths.length ? colWidths[index] : TABLE_DEFAULT_COLUMN_WIDTH_VP).padding(8)
              .alignItems(this.cellHorizontalAlign(block, index))
          }, (cell: string, index: number) => 'h' + index + ':' + this.themeTag() + ':' + cell)
        }.alignItems(VerticalAlign.Top).backgroundColor($r('app.color.bubble'))
        ForEach(block.rows, (row: string[], rowIndex: number) => {
          Row() {
            ForEach(row, (cell: string, index: number) => {
              Column() {
                this.inline(inlineSpans(cell, undefined, 0, this.literalMath), 13, 19, $r('app.color.ink'), FontWeight.Normal, 'ink', true, this.cellAlign(block, index))
              }.width(index < colWidths.length ? colWidths[index] : TABLE_DEFAULT_COLUMN_WIDTH_VP).padding(8)
                .alignItems(this.cellHorizontalAlign(block, index))
            }, (cell: string, index: number) => 'c' + rowIndex + '-' + index + ':' + this.themeTag() + ':' + cell)
          }.alignItems(VerticalAlign.Top).border({ width: { top: 1 }, color: $r('app.color.border') })
        }, (row: string[], rowIndex: number) => 'r' + rowIndex + ':' + this.themeTag() + ':' + row.join('|'))
      }.alignItems(HorizontalAlign.Start).border({ width: 1, color: $r('app.color.border') }).borderRadius(10)
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto).align(Alignment.Start).width('100%')
  }

  @Builder
  codeLinesContent(lines: CodeToken[][], wrap: boolean) {
    if (wrap) {
      Text() {
        ForEach(flattenCodeBlockTokens(lines), (token: CodeToken, tokenIndex: number) => {
          Span(token.text).fontColor(this.tokenColor(token.kind))
        }, (token: CodeToken, tokenIndex: number) => tokenIndex + ':' + token.kind + ':' + token.text.length)
      }
      .fontFamily('monospace')
      .fontSize(FontSize.mono)
      .lineHeight(LineHeight.mono)
      .constraintSize({ minHeight: LineHeight.mono })
      .width('100%')
      .copyOption(this.selectable ? CopyOptions.LocalDevice : CopyOptions.None)
      .editMenuOptions(this.textEditMenuOptions())
    } else {
      Scroll() {
        Text() {
          ForEach(flattenCodeBlockTokens(lines), (token: CodeToken, tokenIndex: number) => {
            Span(token.text).fontColor(this.tokenColor(token.kind))
          }, (token: CodeToken, tokenIndex: number) => tokenIndex + ':' + token.kind + ':' + token.text.length)
        }
        .fontFamily('monospace')
        .fontSize(FontSize.mono)
        .lineHeight(LineHeight.mono)
        .constraintSize({ minHeight: LineHeight.mono })
        .copyOption(this.selectable ? CopyOptions.LocalDevice : CopyOptions.None)
        .editMenuOptions(this.textEditMenuOptions())
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Auto)
      .align(Alignment.TopStart)
      .width('100%')
    }
  }

  @Builder
  codeBlock(block: MarkdownBlock, key: string) {
    this.codeBlockResolved(block, key, codeTokens(block.text, block.language))
  }

  @Builder
  codeBlockResolved(block: MarkdownBlock, key: string, lines: CodeToken[][]) {
    Column({ space: Space.xxs }) {
      Row({ space: Space.xs }) {
        Text(shouldCollapseCodeBlock(lines.length)
          ? (block.language || '代码') + ' · ' + String(lines.length) + ' 行'
          : (block.language || '代码'))
          .fontSize(FontSize.caption)
          .fontColor($r('app.color.muted'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Blank()
        if (shouldCollapseCodeBlock(lines.length)) {
          Button(this.expandedCode[key] ? '收起' : '展开')
            .backgroundColor(Color.Transparent)
            .fontColor($r('app.color.muted'))
            .fontSize(FontSize.caption)
            .constraintSize({ minHeight: 36 })
            .padding({ left: Space.xs, right: Space.xs })
            .onClick(() => { this.toggleCodeExpand(key); })
        }
        Button(this.wrapCode[key] ? '不换行' : '换行')
          .backgroundColor(Color.Transparent)
          .fontColor($r('app.color.muted'))
          .fontSize(FontSize.caption)
          .constraintSize({ minHeight: 36 })
          .padding({ left: Space.xs, right: Space.xs })
          .onClick(() => { this.toggleCodeWrap(key); })
        Button('复制')
          .backgroundColor(Color.Transparent)
          .fontColor($r('app.color.muted'))
          .fontSize(FontSize.caption)
          .constraintSize({ minHeight: 36 })
          .padding({ left: Space.xs, right: 0 })
          .onClick(() => this.onCopy(block.text))
      }.width('100%')

      if (shouldCollapseCodeBlock(lines.length) && !this.expandedCode[key]) {
        Scroll() {
          this.codeLinesContent(lines, this.wrapCode[key] === true)
        }
        .scrollable(ScrollDirection.Vertical)
        .scrollBar(BarState.Auto)
        .align(Alignment.TopStart)
        .width('100%')
        .constraintSize({ maxHeight: CODE_BLOCK_COLLAPSED_MAX_HEIGHT_VP })
        .nestedScroll({
          scrollForward: NestedScrollMode.SELF_FIRST,
          scrollBackward: NestedScrollMode.SELF_FIRST
        })

        Row() {
          Text('展开全部 (' + String(lines.length) + ' 行)')
            .fontSize(FontSize.caption)
            .fontColor($r('app.color.primary_text'))
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)
        .padding({ top: Space.xs, bottom: Space.xxs })
        .border({ width: { top: 1 }, color: $r('app.color.border') })
        .onClick(() => { this.toggleCodeExpand(key); })
      } else {
        this.codeLinesContent(lines, this.wrapCode[key] === true)
      }
    }.width('100%').padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.sm })
      .backgroundColor($r('app.color.card')).borderRadius(Radius.tool).border({ width: 1, color: $r('app.color.border') })
  }

  @Builder
  mermaidBlock(block: MarkdownBlock) {
    Column({ space: Space.xxs }) {
      Row() {
        Text('mermaid').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
        Blank()
        Button('复制').backgroundColor(Color.Transparent).fontColor($r('app.color.muted')).fontSize(FontSize.caption)
          .constraintSize({ minHeight: 36 }).padding({ left: Space.xs, right: 0 }).onClick(() => this.onCopy(block.text))
      }.width('100%')
      Scroll() {
        MermaidView({ source: block.text })
      }.scrollable(ScrollDirection.Horizontal).align(Alignment.Start).width('100%')
    }.width('100%').padding(Space.sm).backgroundColor($r('app.color.card')).borderRadius(Radius.tool)
      .border({ width: 1, color: $r('app.color.border') })
  }

  @Builder
  sequenceBlock(block: MarkdownBlock) {
    Column({ space: Space.xxs }) {
      Row() {
        Text('mermaid').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
        Blank()
        Button('复制').backgroundColor(Color.Transparent).fontColor($r('app.color.muted')).fontSize(FontSize.caption)
          .constraintSize({ minHeight: 36 }).padding({ left: Space.xs, right: 0 }).onClick(() => this.onCopy(block.text))
      }.width('100%')
      Scroll() {
        SequenceView({ source: block.text })
      }.scrollable(ScrollDirection.Horizontal).align(Alignment.Start).width('100%')
    }.width('100%').padding(Space.sm).backgroundColor($r('app.color.card')).borderRadius(Radius.tool)
      .border({ width: 1, color: $r('app.color.border') })
  }

  @Builder
  classBlock(block: MarkdownBlock) {
    Column({ space: Space.xxs }) {
      Row() {
        Text('mermaid').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
        Blank()
        Button('复制').backgroundColor(Color.Transparent).fontColor($r('app.color.muted')).fontSize(FontSize.caption)
          .constraintSize({ minHeight: 36 }).padding({ left: Space.xs, right: 0 }).onClick(() => this.onCopy(block.text))
      }.width('100%')
      Scroll() {
        ClassDiagramView({ source: block.text })
      }.scrollable(ScrollDirection.Horizontal).align(Alignment.Start).width('100%')
    }.width('100%').padding(Space.sm).backgroundColor($r('app.color.card')).borderRadius(Radius.tool)
      .border({ width: 1, color: $r('app.color.border') })
  }

  @Builder
  stateBlock(block: MarkdownBlock) {
    Column({ space: Space.xxs }) {
      Row() {
        Text('mermaid').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
        Blank()
        Button('复制').backgroundColor(Color.Transparent).fontColor($r('app.color.muted')).fontSize(FontSize.caption)
          .constraintSize({ minHeight: 36 }).padding({ left: Space.xs, right: 0 }).onClick(() => this.onCopy(block.text))
      }.width('100%')
      Scroll() {
        StateDiagramView({ source: block.text })
      }.scrollable(ScrollDirection.Horizontal).align(Alignment.Start).width('100%')
    }.width('100%').padding(Space.sm).backgroundColor($r('app.color.card')).borderRadius(Radius.tool)
      .border({ width: 1, color: $r('app.color.border') })
  }

  @Builder
  detailsBlock(block: MarkdownBlock, key: string) {
    Column({ space: 6 }) {
      Row({ space: 6 }) {
        Image(this.expanded[key] ? $r('app.media.ui_up') : $r('app.media.ui_down')).width(16).height(16)
        Text(block.summary).fontSize(14).fontWeight(FontWeight.Medium).layoutWeight(1)
      }.width('100%').constraintSize({ minHeight: 44 })
        .accessibilityText(block.summary + (this.expanded[key] ? '，已展开' : '，已折叠'))
        .onClick(() => { this.expanded[key] = !this.expanded[key]; })
      if (this.expanded[key]) {
        MarkdownView({
          markdown: block.body,
          selectable: this.selectable,
          compact: this.compact,
          literalMath: this.literalMath,
          mediaScopeKey: this.mediaScopeKey,
          mediaReady: this.mediaReady,
          onCopy: this.onCopy,
          onSelectText: this.onSelectText,
          onOpenLink: this.onOpenLink,
          onOpenImage: this.onOpenImage,
          onShareMedia: this.onShareMedia,
          onSaveMediaToGallery: this.onSaveMediaToGallery,
          onSaveMediaToFile: this.onSaveMediaToFile,
          resolveMedia: this.resolveMedia,
          downloadLocalMedia: this.downloadLocalMedia
        })
      }
    }.width('100%').padding(10).border({ width: 1, color: $r('app.color.border') }).borderRadius(10)
  }

  @Builder
  blockView(block: MarkdownBlock, index: number) {
    if (block.kind === 'heading') {
      this.inline(block.spans, this.headingSize(block.level), Math.round(this.headingSize(block.level) * 1.35),
        this.bodyColor(), FontWeight.Medium, this.bodyTone(), false)
    } else if (block.kind === 'paragraph') {
      this.inline(block.spans, this.bodySize(), this.bodyLineHeight(), this.bodyColor(), FontWeight.Normal, this.bodyTone(), false)
    } else if (block.kind === 'quote') {
      Column() {
        this.inline(block.spans, this.bodySize(), this.bodyLineHeight(), $r('app.color.muted'), FontWeight.Normal, 'muted', false)
      }.width('100%').padding({ left: 12, top: 2, bottom: 2 })
        .border({ width: { left: 3 }, color: $r('app.color.border') })
    } else if (block.kind === 'list') {
      this.listBlock(block)
    } else if (block.kind === 'table') {
      this.tableBlock(block)
    } else if (block.kind === 'code') {
      if (block.language.toLowerCase() === 'mermaid' && parseMermaid(block.text)) {
        this.mermaidBlock(block)
      } else if (block.language.toLowerCase() === 'mermaid' && parseMermaidSequence(block.text)) {
        this.sequenceBlock(block)
      } else if (block.language.toLowerCase() === 'mermaid' && parseMermaidClass(block.text)) {
        this.classBlock(block)
      } else if (block.language.toLowerCase() === 'mermaid' && parseMermaidState(block.text)) {
        this.stateBlock(block)
      } else {
        this.codeBlock(block, String(index))
      }
    } else if (block.kind === 'details') {
      this.detailsBlock(block, String(index))
    } else if (block.kind === 'math') {
      this.displayMathView(block.text, block.raw || block.text, this.mathDisplaySize(), this.bodyTone(), true)
    } else if (block.kind === 'hr') {
      Divider().color($r('app.color.border')).width('100%')
    } else if (block.kind === 'image') {
      MarkdownMediaBlock({
        source: block.url,
        alt: block.alt,
        scopeKey: this.mediaScopeKey,
        mediaReady: this.mediaReady,
        resolveMedia: this.resolveMedia,
        downloadLocalMedia: this.downloadLocalMedia,
        onOpenImage: this.onOpenImage,
        onCopy: this.onCopy,
        onShareMedia: this.onShareMedia,
        onSaveMediaToGallery: this.onSaveMediaToGallery,
        onSaveMediaToFile: this.onSaveMediaToFile
      })
    }
  }

  private blockKey(block: MarkdownBlock, index: number): string {
    const theme = this.themeTag() + (this.literalMath ? ':lit' : '');
    if (block.kind === 'image') return index + ':image:' + block.url + ':' + block.alt;
    if (block.kind === 'list') {
      const last = block.items.length > 0 ? block.items[block.items.length - 1] : undefined;
      return index + ':' + theme + ':list:' + block.items.length + ':' + block.text.length + ':' +
        block.text.slice(0, 24) + ':' + (last ? last.displayMarker + ':' + last.text.slice(-24) : '');
    }
    if (block.kind === 'table') {
      return index + ':' + theme + ':table:' + block.header.join('|').slice(0, 24) + ':' + block.rows.length + ':' +
        (block.rows.length > 0 ? block.rows[block.rows.length - 1].join('|').slice(-24) : '');
    }
    return index + ':' + theme + ':' + block.kind + ':' + block.text.length + ':' + block.text.slice(0, 40) + ':' + block.text.slice(-24);
  }

  build() {
    Column({ space: this.compact ? 6 : 10 }) {
      ForEach(
        this.buildRenderedDocumentItems(markdownDocument(this.markdown, this.literalMath)),
        (item: RenderedDocumentItem) => {
          if (item.kind === 'flow' && item.flowSpans) {
            this.flowTextGroup(item.flowSpans, item.hasTallMath === true)
          } else if (item.block) {
            this.blockView(item.block, item.blockIndex)
          }
        },
        (item: RenderedDocumentItem) => item.key
      )
    }.width('100%').alignItems(HorizontalAlign.Start).foregroundColor($r('app.color.ink'))
  }
}
