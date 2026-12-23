import { webview } from '@kit.ArkWeb';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { approvalTextParts, ApprovalTextPart, ApprovalTextScan } from '../protocol/Core';
import { harmonyHtmlRenderTheme } from '../protocol/HtmlRender';
import { parseThreadLinkHref, ThreadLinkTarget } from '../protocol/MarkdownLinks';
import {
  buildMcpAppHostContext,
  buildMcpAppReceiveScript,
  clampMcpAppInlineHeight,
  HOST_ALLOWED_MCP_PERMISSIONS,
  isLoopbackPreviewUrl,
  MCP_APP_INLINE_MAX_HEIGHT,
  MCP_APP_MAX_PENDING_REQUESTS,
  MCP_APP_PROTOCOL_VERSION,
  McpAppActionPin,
  McpAppCallToolResult,
  McpAppDocumentAsset,
  McpAppEntry,
  McpAppOpenLinkDecision,
  McpAppReference,
  McpAppThreadLinkInput,
  mcpAppAllowAttribute,
  mcpAppJsonRpcErrorObject,
  mcpAppJsonRpcNotificationObject,
  mcpAppJsonRpcResultObject,
  mcpAppPinMatches,
  mcpAppReferencesEqual,
  mcpAppRelayDocument,
  mcpAppStyleVariables,
  normalizeMcpAppToolResult,
  parseMcpAppRelayEnvelope,
  resolveMcpAppOpenLinkTarget,
  validateMcpAppLinkUrl,
  validateMcpAppMessageText,
  validateMcpAppModelContextParams,
  verifyMcpAppDocumentProof
} from '../protocol/McpApp';
import { optionalRecord } from '../protocol/Wire';
import { currentAppearance } from '../services/Appearance';
import { T3Client } from '../services/T3Client';
import { AppButton } from './ui/AppButton';

const HANDSHAKE_TIMEOUT_MS = 15000;
const FRAME_LOADED_GRACE_MS = 2500;

function generateRelaySecret(): string {
  try {
    const random = cryptoFramework.createRandom();
    const blob = random.generateRandomSync(16);
    if (blob && blob.data && blob.data.length === 16) {
      let hex = '';
      for (let i = 0; i < blob.data.length; i += 1) {
        const b = blob.data[i];
        hex += (b < 16 ? '0' : '') + b.toString(16);
      }
      return hex;
    }
  } catch (_) {}
  return util.generateRandomUUID(false).replace(/-/g, '').toLowerCase();
}

function encodeRelayHtmlBase64(html: string): string {
  const bytes = new util.TextEncoder().encodeInto(html);
  return new util.Base64Helper().encodeToStringSync(bytes, util.Type.BASIC);
}

function safeMcpErrorMessage(reason: Object | undefined, fallback: string): string {
  const raw = reason instanceof Error ? (reason.message || '').trim() : '';
  if (!raw || raw.length > 160) return fallback;
  const lower = raw.toLowerCase();
  if (lower.includes('://') || lower.includes('token') || lower.includes('secret') ||
    lower.includes('ticket') || lower.includes('proof')) {
    return fallback;
  }
  return raw;
}

function formatToolArgs(args: Record<string, Object>): string {
  if (Object.keys(args).length === 0) return '';
  try {
    const serialized = JSON.stringify(args, null, 2);
    return serialized || '';
  } catch (_) {
    return '';
  }
}

@CustomDialog
struct McpAppConfirmDialog {
  controller?: CustomDialogController;
  title: string = '';
  subtitle: string = '';
  body: string = '';
  confirmLabel: string = '确认';
  onResult: (confirmed: boolean) => void = () => {};

  @Builder
  private renderSubtitleParts(parts: ApprovalTextPart[]) {
    Text() {
      ForEach(parts, (part: ApprovalTextPart, idx: number) => {
        Span(part.text)
          .fontColor(part.named ? $r('app.color.warning') : $r('app.color.muted'))
          .fontWeight(part.named ? Weight.semibold : Weight.regular)
      }, (part: ApprovalTextPart, idx: number) => idx + ':' + (part.named ? 'n' : 'p') + ':' + part.text.length)
    }
    .fontSize(FontSize.callout)
    .lineHeight(LineHeight.callout)
    .fontColor($r('app.color.muted'))
    .width('100%')
  }

  @Builder
  private renderMonoParts(parts: ApprovalTextPart[]) {
    Text() {
      ForEach(parts, (part: ApprovalTextPart, idx: number) => {
        Span(part.text)
          .fontColor(part.named ? $r('app.color.warning') : $r('app.color.ink'))
      }, (part: ApprovalTextPart, idx: number) => idx + ':' + (part.named ? 'n' : 'p') + ':' + part.text.length)
    }
    .fontSize(FontSize.mono)
    .lineHeight(LineHeight.mono)
    .fontFamily('monospace')
    .fontColor($r('app.color.ink'))
    .wordBreak(WordBreak.BREAK_ALL)
    .copyOption(CopyOptions.LocalDevice)
    .width('100%')
  }

  @Builder
  private renderBodyScan(scan: ApprovalTextScan) {
    if (scan.hiddenLength > 0) {
      Column({ space: Space.xs }) {
        Scroll() {
          this.renderMonoParts(scan.parts)
        }
        .width('100%')
        .constraintSize({ maxHeight: 160 })
        .scrollable(ScrollDirection.Vertical)
        .align(Alignment.TopStart)
        .padding(Space.xs)
        .backgroundColor($r('app.color.bubble'))
        .borderRadius(Radius.tool)
        .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
        Text('… 中间已隐藏 ' + scan.hiddenLength + ' 个字符（UTF-16 单元），末尾内容如下：')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontWeight(Weight.medium)
          .fontColor($r('app.color.warning'))
          .width('100%')
        if (scan.tail.length > 0) {
          Scroll() {
            this.renderMonoParts(scan.tail)
          }
          .width('100%')
          .constraintSize({ maxHeight: 160 })
          .scrollable(ScrollDirection.Vertical)
          .align(Alignment.TopStart)
          .padding(Space.xs)
          .backgroundColor($r('app.color.bubble'))
          .borderRadius(Radius.tool)
          .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    } else {
      Scroll() {
        this.renderMonoParts(scan.parts)
      }
      .width('100%')
      .constraintSize({ maxHeight: 340 })
      .scrollable(ScrollDirection.Vertical)
      .align(Alignment.TopStart)
      .padding(Space.xs)
      .backgroundColor($r('app.color.bubble'))
      .borderRadius(Radius.tool)
      .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
    }
  }

  private hasHiddenBody(): boolean {
    return this.body.length > 0 && approvalTextParts(this.body).hiddenLength > 0;
  }

  build() {
    Column({ space: Space.sm }) {
      Text(this.title)
        .fontSize(FontSize.headline)
        .lineHeight(LineHeight.headline)
        .fontWeight(Weight.semibold)
        .fontColor($r('app.color.ink'))
        .width('100%')
      if (this.subtitle.length > 0) {
        this.renderSubtitleParts(approvalTextParts(this.subtitle).parts)
      }
      if (this.body.length > 0) {
        this.renderBodyScan(approvalTextParts(this.body))
      }
      if (this.hasHiddenBody()) {
        Text('请求内容超出可完整审阅上限，已禁止确认执行。')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.danger'))
          .width('100%')
      }
      Row({ space: Space.xs }) {
        Column() {
          AppButton({
            label: '取消',
            kind: 'secondary',
            compact: true,
            fill: true,
            onTap: () => {
              this.onResult(false);
              if (this.controller) this.controller.close();
            }
          })
        }.layoutWeight(1)
        Column() {
          AppButton({
            label: this.confirmLabel,
            kind: 'confirm',
            compact: true,
            fill: true,
            disabled: this.hasHiddenBody(),
            onTap: () => {
              if (this.hasHiddenBody()) {
                this.onResult(false);
                if (this.controller) this.controller.close();
                return;
              }
              this.onResult(true);
              if (this.controller) this.controller.close();
            }
          })
        }.layoutWeight(1)
      }
      .width('100%')
      .padding({ top: Space.xxs })
    }
    .width('90%')
    .constraintSize({ maxWidth: 420 })
    .padding(Space.md)
    .backgroundColor($r('app.color.card'))
    .borderRadius(Radius.card)
    .border({ width: Sizes.hairline, color: $r('app.color.border') })
    .alignItems(HorizontalAlign.Start)
  }
}

class McpAppBridgeProxy {
  private readonly boundGeneration: number;
  private readonly handler: (raw: string, boundGeneration: number) => void;

  constructor(boundGeneration: number, handler: (raw: string, boundGeneration: number) => void) {
    this.boundGeneration = boundGeneration;
    this.handler = handler;
  }

  post(raw: string): void {
    this.handler(raw, this.boundGeneration);
  }
}

@Component
export struct McpAppView {
  connection: T3Client | undefined = undefined;
  @Prop @Watch('onEntryChanged') entry: McpAppEntry;
  @Prop @Watch('onContextChanged') environmentId: string = '';
  @Prop @Watch('onContextChanged') threadId: string = '';
  @Prop @Watch('onThemeChanged') dark: boolean | undefined = undefined;
  @Prop fullscreen: boolean = false;
  @Prop awaitingUser: boolean = false;
  @Prop enablePreviewTunnel: boolean = true;
  @Prop @Watch('onPresentedFullscreenChanged') presentedFullscreen: boolean = false;
  @StorageProp('t3SystemColorMode') @Watch('onThemeChanged') systemColorMode: number = -1;
  @StorageProp('t3AppearanceMode') @Watch('onThemeChanged') appearanceMode: string = '';
  onExpand: (entry: McpAppEntry) => void = () => {};
  onExitFullscreen: () => void = () => {};
  onToggleFullscreen: ((entry: McpAppEntry, fullscreen: boolean) => void) | undefined = undefined;
  onOpenExternalLink: (url: string) => void = () => {};
  onOpenThread: ((environmentId: string, threadId: string, decodedThreadId?: string) => void) | undefined = undefined;
  onOpenLocalPreview: ((url: string) => void) | undefined = undefined;
  onSendMessage: (body: string, threadId?: string) => Promise<void> = async () => {};
  onStatus: (message: string) => void = () => {};

  @State loading: boolean = true;
  @State error: string = '';
  @State bridgeMissing: boolean = false;
  @State navigatedAway: boolean = false;
  @State frameHeight: number = 340;
  @State webKey: string = '';

  private controller: webview.WebviewController = new webview.WebviewController();
  private bridgeProxy: McpAppBridgeProxy = new McpAppBridgeProxy(0, () => {});
  private relaySecret: string = '';
  private relayHtmlBase64: string = '';
  private expectedProof: string = '';
  private toolDefinition: Object | undefined = undefined;
  private controllerAttached: boolean = false;
  private linked: boolean = false;
  private initializedGen: number = -1;
  private deliveredToolInputGen: number = -1;
  private deliveredToolResultGen: number = -1;
  private deliveredToolResultRevision: string = '';
  private fetchingToolResult: boolean = false;
  private allowInitialHostDocument: boolean = false;
  private hostDocumentDispatched: boolean = false;
  private hostDocumentLoaded: boolean = false;
  private activeConfirmDialog: CustomDialogController | undefined = undefined;
  private activeConfirmDismiss: (() => void) | undefined = undefined;
  private alive: boolean = false;
  private generation: number = 0;
  private pendingRequests: number = 0;
  private handshakeTimer: number = 0;
  private frameLoadedGraceTimer: number = 0;
  private areaWidth: number = 360;
  private areaHeight: number = MCP_APP_INLINE_MAX_HEIGHT;
  private lastEntryId: string = '';
  private lastAppRef: McpAppReference | undefined = undefined;
  private lastContextKey: string = '';
  private wasPresentedFullscreen: boolean = false;

  private isDark(): boolean {
    if (this.dark !== undefined) return this.dark;
    const mode = this.appearanceMode || currentAppearance;
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return this.systemColorMode === 0;
  }

  private isValidRequestId(id: Object | undefined): boolean {
    return typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));
  }

  private currentPin(): McpAppActionPin {
    return {
      environmentId: this.environmentId,
      threadId: this.threadId,
      itemId: this.entry.itemId,
      generation: this.generation
    };
  }

  private closeActiveConfirmDialog(): void {
    const dialog = this.activeConfirmDialog;
    const dismiss = this.activeConfirmDismiss;
    this.activeConfirmDialog = undefined;
    this.activeConfirmDismiss = undefined;
    if (dialog) {
      try {
        dialog.close();
      } catch (_) {}
    }
    if (dismiss) {
      dismiss();
    }
  }

  private clearTimers(): void {
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = 0;
    }
    if (this.frameLoadedGraceTimer) {
      clearTimeout(this.frameLoadedGraceTimer);
      this.frameLoadedGraceTimer = 0;
    }
  }

  private invalidateHost(): void {
    this.closeActiveConfirmDialog();
    this.clearTimers();
    this.relaySecret = '';
    this.relayHtmlBase64 = '';
    this.expectedProof = '';
    this.generation += 1;
    this.controllerAttached = false;
    this.linked = false;
    this.initializedGen = -1;
    this.deliveredToolInputGen = -1;
    this.deliveredToolResultGen = -1;
    this.deliveredToolResultRevision = '';
    this.fetchingToolResult = false;
    this.allowInitialHostDocument = false;
    this.hostDocumentDispatched = false;
    this.hostDocumentLoaded = false;
    this.pendingRequests = 0;
    this.webKey = '';
  }

  private requestFullscreen(nextFullscreen: boolean): void {
    if (this.onToggleFullscreen) {
      this.onToggleFullscreen(this.entry, nextFullscreen);
      return;
    }
    if (nextFullscreen) {
      this.onExpand(this.entry);
    } else {
      this.onExitFullscreen();
    }
  }

  aboutToAppear(): void {
    this.alive = true;
    this.lastEntryId = this.entry.id;
    this.lastAppRef = this.entry.app;
    this.lastContextKey = this.environmentId + '\0' + this.threadId;
    this.wasPresentedFullscreen = this.presentedFullscreen;
    if (this.presentedFullscreen && !this.fullscreen) {
      this.loading = false;
      return;
    }
    void this.loadApp();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.invalidateHost();
  }

  private onEntryChanged(): void {
    if (this.entry.id === this.lastEntryId && mcpAppReferencesEqual(this.lastAppRef, this.entry.app)) {
      const nextRevision = this.entry.revision || '__initial__';
      if (this.initializedGen === this.generation && this.linked &&
        this.deliveredToolResultGen !== this.generation &&
        nextRevision !== this.deliveredToolResultRevision) {
        void this.deliverToolResultOnce(this.generation, this.entry.revision);
      }
      return;
    }
    this.lastEntryId = this.entry.id;
    this.lastAppRef = this.entry.app;
    this.invalidateHost();
    if (this.alive && !(this.presentedFullscreen && !this.fullscreen)) {
      void this.loadApp();
    }
  }

  private onContextChanged(): void {
    const nextKey = this.environmentId + '\0' + this.threadId;
    if (nextKey === this.lastContextKey) return;
    this.lastContextKey = nextKey;
    this.invalidateHost();
    if (this.alive && !(this.presentedFullscreen && !this.fullscreen)) {
      void this.loadApp();
    }
  }

  private onPresentedFullscreenChanged(): void {
    if (this.fullscreen) return;
    if (this.presentedFullscreen === this.wasPresentedFullscreen) return;
    this.wasPresentedFullscreen = this.presentedFullscreen;
    if (this.presentedFullscreen) {
      this.invalidateHost();
      this.loading = false;
      this.error = '';
      this.bridgeMissing = false;
      this.navigatedAway = false;
    } else if (this.alive) {
      void this.loadApp();
    }
  }

  private startHandshakeTimer(expectedGen: number): void {
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = 0;
    }
    this.handshakeTimer = setTimeout(() => {
      this.handshakeTimer = 0;
      if (!this.alive || expectedGen !== this.generation) return;
      if (!this.linked && !this.bridgeMissing && !this.navigatedAway && !this.error) {
        this.invalidateHost();
        this.loading = false;
        this.bridgeMissing = true;
      }
    }, HANDSHAKE_TIMEOUT_MS) as number;
  }

  private startFrameLoadedGraceTimer(expectedGen: number): void {
    if (this.frameLoadedGraceTimer) {
      clearTimeout(this.frameLoadedGraceTimer);
      this.frameLoadedGraceTimer = 0;
    }
    this.frameLoadedGraceTimer = setTimeout(() => {
      this.frameLoadedGraceTimer = 0;
      if (!this.alive || expectedGen !== this.generation) return;
      if (!this.linked && !this.bridgeMissing && !this.navigatedAway && !this.error) {
        this.invalidateHost();
        this.loading = false;
        this.bridgeMissing = true;
      }
    }, FRAME_LOADED_GRACE_MS) as number;
  }

  private async loadApp(): Promise<void> {
    if (this.presentedFullscreen && !this.fullscreen) {
      this.invalidateHost();
      this.loading = false;
      return;
    }
    this.invalidateHost();
    const conn = this.connection;
    if (!conn || !conn.ready) {
      this.loading = false;
      this.error = '环境未连接，无法加载 MCP App';
      return;
    }
    const gen = ++this.generation;
    this.loading = true;
    this.error = '';
    this.bridgeMissing = false;
    this.navigatedAway = false;
    this.toolDefinition = undefined;
    try {
      const documentId = util.generateRandomUUID(true);
      const docAsset: McpAppDocumentAsset = await conn.mcpAppAssetDocument(this.entry.app, documentId);
      if (!this.alive || gen !== this.generation) return;
      const signedUrl = docAsset.url;
      if (!validateMcpAppLinkUrl(signedUrl)) {
        this.invalidateHost();
        this.loading = false;
        this.error = 'MCP App 资源地址无效';
        return;
      }
      const documentProof = typeof docAsset.documentProof === 'string' ? docAsset.documentProof : '';
      if (!documentProof.trim()) {
        this.invalidateHost();
        this.loading = false;
        this.bridgeMissing = true;
        return;
      }
      try {
        const info = await conn.mcpAppToolInfo(this.threadId, this.entry.itemId, this.entry.app.tool);
        if (this.alive && gen === this.generation) this.toolDefinition = info.tool;
      } catch (_) {}
      if (!this.alive || gen !== this.generation) return;

      const secret = generateRelaySecret();
      const allow = mcpAppAllowAttribute(this.entry.app.permissions, HOST_ALLOWED_MCP_PERMISSIONS);
      const html = mcpAppRelayDocument(signedUrl, allow, secret);
      const htmlBase64 = encodeRelayHtmlBase64(html);

      this.expectedProof = documentProof;
      this.relaySecret = secret;
      this.relayHtmlBase64 = htmlBase64;
      this.controllerAttached = false;
      this.hostDocumentDispatched = false;
      this.controller = new webview.WebviewController();
      this.bridgeProxy = new McpAppBridgeProxy(gen, (raw: string, boundGen: number) => {
        void this.handleBridgeMessage(raw, boundGen);
      });
      this.webKey = 'mcp-app-' + this.entry.itemId + '-' + gen + '-' + (this.fullscreen ? 'fs' : 'in');
    } catch (reason) {
      if (this.alive && gen === this.generation) {
        this.invalidateHost();
        this.loading = false;
        this.error = safeMcpErrorMessage(reason as Object, 'MCP App 加载失败');
      }
    }
  }

  private dispatchHostDocument(mountedKey: string): void {
    if (mountedKey !== this.webKey || !this.alive || !this.controllerAttached ||
      this.hostDocumentDispatched || !this.relayHtmlBase64 || !this.relaySecret || !this.expectedProof) {
      return;
    }
    this.hostDocumentDispatched = true;
    const dispatchGen = this.generation;
    this.startHandshakeTimer(dispatchGen);
    try {
      this.allowInitialHostDocument = true;
      this.controller.loadData(this.relayHtmlBase64, 'text/html', 'base64');
    } catch (_) {
      if (this.alive && dispatchGen === this.generation) {
        this.invalidateHost();
        this.loading = false;
        this.error = 'MCP App 沙箱文档加载失败';
      }
    }
  }

  private clearHostHistory(): void {
    if (!this.alive || !this.controllerAttached) return;
    try {
      this.controller.clearHistory();
    } catch (_) {}
  }

  private postToPage(payload: Object, expectedGen: number): void {
    if (!this.alive || !this.controllerAttached || !this.linked || expectedGen !== this.generation) return;
    const script = buildMcpAppReceiveScript(payload);
    try {
      void this.controller.runJavaScript(script).catch(() => {});
    } catch (_) {}
  }

  private hostContext(): Record<string, Object> {
    const theme = harmonyHtmlRenderTheme(this.isDark());
    return buildMcpAppHostContext(
      theme.appearance,
      mcpAppStyleVariables(theme.variables),
      this.fullscreen ? 'fullscreen' : 'inline',
      this.areaWidth,
      this.areaHeight,
      this.toolDefinition
    );
  }

  private onThemeChanged(): void {
    if (!this.alive || !this.linked || this.initializedGen !== this.generation) return;
    this.postToPage(
      mcpAppJsonRpcNotificationObject('ui/notifications/host-context-changed', this.hostContext()),
      this.generation
    );
  }

  private confirmAction(title: string, subtitle: string, body: string, confirmLabel: string): Promise<boolean> {
    if (!this.alive || this.activeConfirmDialog !== undefined) {
      return Promise.resolve(false);
    }
    if (body.length > 0 && approvalTextParts(body).hiddenLength > 0) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve: (approved: boolean) => void) => {
      let settled = false;
      let dialogController: CustomDialogController | undefined = undefined;
      const finish = (approved: boolean): void => {
        if (settled) return;
        settled = true;
        if (this.activeConfirmDialog === dialogController) {
          this.activeConfirmDialog = undefined;
          this.activeConfirmDismiss = undefined;
        }
        resolve(approved);
      };
      dialogController = new CustomDialogController({
        builder: McpAppConfirmDialog({
          title,
          subtitle,
          body,
          confirmLabel,
          onResult: (confirmed: boolean) => {
            finish(confirmed);
          }
        }),
        autoCancel: true,
        alignment: DialogAlignment.Center,
        customStyle: true,
        cancel: () => { finish(false); },
        onWillDismiss: (action: DismissDialogAction) => {
          finish(false);
          action.dismiss();
        }
      });
      this.activeConfirmDialog = dialogController;
      this.activeConfirmDismiss = () => {
        finish(false);
      };
      try {
        dialogController.open();
      } catch (_) {
        finish(false);
      }
    });
  }

  private async handleBridgeMessage(raw: string, boundGeneration: number): Promise<void> {
    if (!this.alive) return;
    const parsed = parseMcpAppRelayEnvelope(raw, this.relaySecret, boundGeneration, this.generation);
    if (!parsed) return;

    if (parsed.kind === 'control') {
      if (parsed.control === 'linked') {
        if (this.linked || !verifyMcpAppDocumentProof(parsed.receivedProof, this.expectedProof)) {
          this.generation += 1;
          this.invalidateHost();
          this.loading = false;
          this.bridgeMissing = true;
          this.onStatus('文档身份证明校验失败，已关闭交互桥接');
          return;
        }
        this.clearTimers();
        this.allowInitialHostDocument = false;
        this.hostDocumentLoaded = true;
        this.expectedProof = '';
        this.linked = true;
        this.loading = false;
        this.clearHostHistory();
      } else if (parsed.control === 'frame_loaded') {
        this.allowInitialHostDocument = false;
        this.hostDocumentLoaded = true;
        this.loading = false;
        if (!this.linked) {
          this.startFrameLoadedGraceTimer(boundGeneration);
        }
      } else if (parsed.control === 'unlinked') {
        this.invalidateHost();
        this.loading = false;
        this.bridgeMissing = true;
        this.onStatus('此交互应用缺少受保护的文档桥接握手');
      } else if (parsed.control === 'navigated') {
        this.invalidateHost();
        this.loading = false;
        this.navigatedAway = true;
        this.onStatus('应用页面发生跳转，已断开交互桥接');
      } else if (parsed.control === 'closed') {
        this.invalidateHost();
        this.loading = false;
        this.error = parsed.reason === 'duplicate_handshake'
          ? '检测到重复的文档桥接握手，已关闭交互桥接'
          : '交互桥接已关闭';
        this.onStatus(this.error);
      }
      return;
    }

    if (!this.linked || !parsed.message) return;

    const msg = parsed.message;
    const method = typeof msg.method === 'string' ? msg.method : '';
    if (!method) return;
    const params = optionalRecord(msg.params) || ({} as Record<string, Object>);
    const userActive = parsed.active;

    const hasId = this.isValidRequestId(msg.id);
    if (!hasId) {
      if (method === 'ui/notifications/size-changed') {
        if (!this.fullscreen && typeof params.height === 'number' && Number.isFinite(params.height)) {
          this.frameHeight = clampMcpAppInlineHeight(params.height as number);
        }
        return;
      }

      if (method === 'ui/notifications/initialized') {
        if (this.initializedGen === boundGeneration) return;
        this.initializedGen = boundGeneration;
        this.loading = false;
        void this.deliverToolResultOnce(boundGeneration, this.entry.revision);
        return;
      }

      if (method === 'ui/notifications/request-teardown') {
        this.invalidateHost();
        this.loading = false;
        this.onStatus('交互应用已停止运行');
        return;
      }
      return;
    }

    const id: string | number = msg.id as string | number;

    if (method === 'ping') {
      this.postToPage(mcpAppJsonRpcResultObject(id, {} as Record<string, Object>), boundGeneration);
      return;
    }

    if (method === 'ui/initialize') {
      const hostInfo: Record<string, Object> = {};
      hostInfo['name'] = 'LessAgent';
      hostInfo['version'] = '1.0.0';
      const openLinksCap: Record<string, Object> = {};
      const serverToolsCap: Record<string, Object> = {};
      const serverResourcesCap: Record<string, Object> = {};
      const messageTextCap: Record<string, Object> = {};
      const messageCap: Record<string, Object> = {};
      messageCap['text'] = messageTextCap;
      const updateCtxTextCap: Record<string, Object> = {};
      const updateCtxStructuredCap: Record<string, Object> = {};
      const updateModelContextCap: Record<string, Object> = {};
      updateModelContextCap['text'] = updateCtxTextCap;
      updateModelContextCap['structuredContent'] = updateCtxStructuredCap;
      const hostCaps: Record<string, Object> = {};
      hostCaps['openLinks'] = openLinksCap;
      hostCaps['serverTools'] = serverToolsCap;
      hostCaps['serverResources'] = serverResourcesCap;
      hostCaps['message'] = messageCap;
      hostCaps['updateModelContext'] = updateModelContextCap;
      const result: Record<string, Object> = {};
      result['protocolVersion'] = MCP_APP_PROTOCOL_VERSION;
      result['hostInfo'] = hostInfo;
      result['hostCapabilities'] = hostCaps;
      result['hostContext'] = this.hostContext();
      this.postToPage(mcpAppJsonRpcResultObject(id, result), boundGeneration);
      return;
    }

    if (method === 'ui/request-display-mode') {
      const mode = typeof params.mode === 'string' ? params.mode : 'inline';
      let nextMode = this.fullscreen ? 'fullscreen' : 'inline';
      let transitionTarget: boolean | undefined = undefined;
      if (mode === 'fullscreen' && !this.fullscreen) {
        if (userActive && !this.awaitingUser) {
          nextMode = 'fullscreen';
          transitionTarget = true;
        }
      } else if (mode === 'inline' && this.fullscreen) {
        nextMode = 'inline';
        transitionTarget = false;
      }
      const modeResult: Record<string, Object> = {};
      modeResult['mode'] = nextMode;
      this.postToPage(mcpAppJsonRpcResultObject(id, modeResult), boundGeneration);
      if (transitionTarget !== undefined) {
        this.requestFullscreen(transitionTarget);
      }
      return;
    }

    if (method === 'ui/open-link') {
      if (!userActive) {
        this.postToPage(
          mcpAppJsonRpcErrorObject(id, -32603, '需要用户主动点击才能打开外部链接'),
          boundGeneration
        );
        return;
      }
      const rawUrl = typeof params.url === 'string' ? params.url.trim() : '';
      const preParsedThread: ThreadLinkTarget | undefined = parseThreadLinkHref(rawUrl);
      const preThreadInput: McpAppThreadLinkInput | undefined = preParsedThread !== undefined
        ? {
            environmentId: preParsedThread.environmentId,
            threadId: preParsedThread.threadId,
            decodedThreadId: preParsedThread.decodedThreadId
          }
        : undefined;
      const preDecision: McpAppOpenLinkDecision = resolveMcpAppOpenLinkTarget(
        rawUrl,
        this.environmentId,
        this.enablePreviewTunnel,
        preThreadInput
      );
      if (preDecision.kind === 'blocked') {
        if (isLoopbackPreviewUrl(rawUrl)) {
          this.postToPage(
            mcpAppJsonRpcErrorObject(id, -32000, '当前环境未启用本地预览隧道，无法打开本地地址'),
            boundGeneration
          );
        } else {
          this.postToPage(
            mcpAppJsonRpcErrorObject(id, -32602, '仅支持打开有效的 http(s) 或当前环境线程链接'),
            boundGeneration
          );
        }
        return;
      }
      if (this.pendingRequests >= MCP_APP_MAX_PENDING_REQUESTS) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '请求过于频繁，请稍后重试'), boundGeneration);
        return;
      }
      const confirmTitle = preDecision.kind === 'thread'
        ? '确认打开线程链接？'
        : (preDecision.kind === 'loopback_preview' ? '确认打开本地预览链接？' : '确认打开外部链接？');
      const pin: McpAppActionPin = this.currentPin();
      this.pendingRequests += 1;
      try {
        const approved = await this.confirmAction(
          confirmTitle,
          '来源：' + this.entry.app.server,
          preDecision.url,
          '打开'
        );
        if (!this.alive || !mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '上下文已变更，已取消打开链接'), boundGeneration);
          return;
        }
        if (!approved) {
          this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '用户取消了打开链接'), boundGeneration);
          return;
        }
        const parsedThread: ThreadLinkTarget | undefined = parseThreadLinkHref(rawUrl);
        const threadInput: McpAppThreadLinkInput | undefined = parsedThread !== undefined
          ? {
              environmentId: parsedThread.environmentId,
              threadId: parsedThread.threadId,
              decodedThreadId: parsedThread.decodedThreadId
            }
          : undefined;
        const target: McpAppOpenLinkDecision = resolveMcpAppOpenLinkTarget(
          rawUrl,
          this.environmentId,
          this.enablePreviewTunnel,
          threadInput
        );
        if (target.kind === 'blocked') {
          this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '该链接不允许打开'), boundGeneration);
          return;
        }
        if (target.kind === 'thread') {
          if (this.onOpenThread && target.threadId) {
            const decodedCandidate = target.threadIdCandidates && target.threadIdCandidates.length > 1
              ? target.threadIdCandidates[1]
              : (parsedThread ? parsedThread.decodedThreadId : target.threadId);
            this.onOpenThread(target.environmentId || this.environmentId, target.threadId, decodedCandidate);
            this.postToPage(mcpAppJsonRpcResultObject(id, {} as Record<string, Object>), boundGeneration);
          } else {
            this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '当前视图暂不支持打开线程链接'), boundGeneration);
          }
          return;
        }
        if (target.kind === 'loopback_preview') {
          if (this.onOpenLocalPreview) {
            this.onOpenLocalPreview(target.url);
            this.postToPage(mcpAppJsonRpcResultObject(id, {} as Record<string, Object>), boundGeneration);
          } else {
            this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '当前视图暂不支持打开本地预览'), boundGeneration);
          }
          return;
        }
        this.onOpenExternalLink(target.url);
        this.postToPage(mcpAppJsonRpcResultObject(id, {} as Record<string, Object>), boundGeneration);
      } finally {
        if (boundGeneration === this.generation && this.pendingRequests > 0) {
          this.pendingRequests -= 1;
        }
      }
      return;
    }

    if (method === 'ui/message') {
      if (!userActive) {
        this.postToPage(
          mcpAppJsonRpcErrorObject(id, -32603, '需要用户主动操作才能发送消息'),
          boundGeneration
        );
        return;
      }
      const text = validateMcpAppMessageText(params);
      if (!text) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32602, '消息格式无效或内容为空'), boundGeneration);
        return;
      }
      if (approvalTextParts(text).hiddenLength > 0) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32602, '消息内容超出可完整审阅上限，已拒绝执行'), boundGeneration);
        return;
      }
      if (this.pendingRequests >= MCP_APP_MAX_PENDING_REQUESTS) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '请求过于频繁，请稍后重试'), boundGeneration);
        return;
      }
      const pin: McpAppActionPin = this.currentPin();
      this.pendingRequests += 1;
      try {
        const approved = await this.confirmAction(
          '确认发送消息？',
          '来源：' + this.entry.app.server,
          text,
          '发送'
        );
        if (!this.alive || !mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '上下文已变更，已取消发送消息'), boundGeneration);
          return;
        }
        if (!approved) {
          this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '用户取消了发送消息'), boundGeneration);
          return;
        }
        await this.onSendMessage(text, pin.threadId);
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(mcpAppJsonRpcResultObject(id, {} as Record<string, Object>), boundGeneration);
        }
      } catch (reason) {
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(
            mcpAppJsonRpcErrorObject(id, -32000, safeMcpErrorMessage(reason as Object, '发送失败')),
            boundGeneration
          );
        }
      } finally {
        if (boundGeneration === this.generation && this.pendingRequests > 0) {
          this.pendingRequests -= 1;
        }
      }
      return;
    }

    const conn = this.connection;
    if (!conn || !conn.ready) {
      this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '环境未连接'), boundGeneration);
      return;
    }

    if (method === 'tools/call') {
      const name = typeof params.name === 'string' ? params.name.trim() : '';
      const args = optionalRecord(params.arguments) || ({} as Record<string, Object>);
      if (!name) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32602, '缺少工具名'), boundGeneration);
        return;
      }
      if (this.pendingRequests >= MCP_APP_MAX_PENDING_REQUESTS) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '并发工具调用已达上限'), boundGeneration);
        return;
      }
      const pin: McpAppActionPin = this.currentPin();
      this.pendingRequests += 1;
      try {
        const info = await conn.mcpAppToolInfo(this.threadId, this.entry.itemId, name);
        if (!this.alive || !mcpAppPinMatches(pin, this.currentPin())) return;
        if (!info.callable) {
          this.postToPage(mcpAppJsonRpcErrorObject(id, -32601, '此工具不允许由交互应用调用'), boundGeneration);
          return;
        }
        if (!info.readOnly) {
          const toolLabel = info.title ? (info.title + ' (' + name + ')') : name;
          const argsFull = formatToolArgs(args);
          if (approvalTextParts(argsFull).hiddenLength > 0) {
            this.postToPage(mcpAppJsonRpcErrorObject(id, -32602, '工具参数超出可完整审阅上限，已拒绝执行'), boundGeneration);
            return;
          }
          const approved = await this.confirmAction(
            '确认执行工具？',
            '来源：' + this.entry.app.server + '\n工具：' + toolLabel,
            argsFull,
            '允许执行'
          );
          if (!this.alive || !mcpAppPinMatches(pin, this.currentPin())) {
            this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '上下文已变更，已取消工具调用'), boundGeneration);
            return;
          }
          if (!approved) {
            this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '用户拒绝了工具调用'), boundGeneration);
            return;
          }
        }
        const res = await conn.mcpAppCallTool(this.threadId, this.entry.itemId, name, args);
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          const emptyToolResult: McpAppCallToolResult = { content: [] };
          const normalized = normalizeMcpAppToolResult(res as Object) || emptyToolResult;
          this.postToPage(mcpAppJsonRpcResultObject(id, normalized as Object), boundGeneration);
        }
      } catch (reason) {
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(
            mcpAppJsonRpcErrorObject(id, -32000, safeMcpErrorMessage(reason as Object, '工具调用失败')),
            boundGeneration
          );
        }
      } finally {
        if (boundGeneration === this.generation && this.pendingRequests > 0) {
          this.pendingRequests -= 1;
        }
      }
      return;
    }

    if (method === 'resources/read') {
      const uri = typeof params.uri === 'string' ? params.uri.trim() : '';
      if (!uri) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32602, '缺少资源 URI'), boundGeneration);
        return;
      }
      if (this.pendingRequests >= MCP_APP_MAX_PENDING_REQUESTS) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '并发请求已达上限'), boundGeneration);
        return;
      }
      const pin: McpAppActionPin = this.currentPin();
      this.pendingRequests += 1;
      try {
        const res = await conn.mcpAppReadResource(this.threadId, this.entry.itemId, uri);
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(mcpAppJsonRpcResultObject(id, res), boundGeneration);
        }
      } catch (reason) {
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(
            mcpAppJsonRpcErrorObject(id, -32000, safeMcpErrorMessage(reason as Object, '资源读取失败')),
            boundGeneration
          );
        }
      } finally {
        if (boundGeneration === this.generation && this.pendingRequests > 0) {
          this.pendingRequests -= 1;
        }
      }
      return;
    }

    if (method === 'ui/update-model-context') {
      const validated = validateMcpAppModelContextParams(params);
      if (!validated.valid) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32602, '模型上下文参数格式无效'), boundGeneration);
        return;
      }
      if (this.pendingRequests >= MCP_APP_MAX_PENDING_REQUESTS) {
        this.postToPage(mcpAppJsonRpcErrorObject(id, -32000, '并发请求已达上限'), boundGeneration);
        return;
      }
      const pin: McpAppActionPin = this.currentPin();
      this.pendingRequests += 1;
      try {
        await conn.mcpAppUpdateModelContext(
          this.threadId,
          this.entry.itemId,
          this.threadId,
          validated.content,
          validated.structuredContent
        );
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(mcpAppJsonRpcResultObject(id, {} as Record<string, Object>), boundGeneration);
        }
      } catch (reason) {
        if (this.alive && mcpAppPinMatches(pin, this.currentPin())) {
          this.postToPage(
            mcpAppJsonRpcErrorObject(id, -32000, safeMcpErrorMessage(reason as Object, '上下文更新失败')),
            boundGeneration
          );
        }
      } finally {
        if (boundGeneration === this.generation && this.pendingRequests > 0) {
          this.pendingRequests -= 1;
        }
      }
      return;
    }

    this.postToPage(mcpAppJsonRpcErrorObject(id, -32601, '不支持的方法：' + method), boundGeneration);
  }

  private async deliverToolResultOnce(boundGeneration: number, revision: string): Promise<void> {
    const targetRevision = revision || '__initial__';
    if (!this.alive || !this.linked || this.generation !== boundGeneration ||
      this.fetchingToolResult || this.deliveredToolResultGen === boundGeneration ||
      this.deliveredToolResultRevision === targetRevision) {
      return;
    }
    const conn = this.connection;
    if (!conn || !conn.ready || !this.entry.itemId) return;
    if (this.pendingRequests >= MCP_APP_MAX_PENDING_REQUESTS) return;
    this.fetchingToolResult = true;
    this.pendingRequests += 1;
    try {
      const fullItem = await conn.turnItem(this.entry.itemId);
      if (!fullItem || !this.alive || !this.linked || this.generation !== boundGeneration) return;
      if (this.deliveredToolInputGen !== boundGeneration) {
        this.deliveredToolInputGen = boundGeneration;
        const inputParams: Record<string, Object> = {};
        inputParams['arguments'] = optionalRecord(fullItem.input) || ({} as Record<string, Object>);
        this.postToPage(
          mcpAppJsonRpcNotificationObject('ui/notifications/tool-input', inputParams),
          boundGeneration
        );
      }
      const out = optionalRecord(fullItem.output);
      const normalizedResult = out && out.result !== undefined
        ? normalizeMcpAppToolResult(out.result)
        : undefined;
      if (normalizedResult !== undefined) {
        this.postToPage(
          mcpAppJsonRpcNotificationObject('ui/notifications/tool-result', normalizedResult as Object),
          boundGeneration
        );
        this.deliveredToolResultGen = boundGeneration;
        this.deliveredToolResultRevision = targetRevision;
      } else {
        this.deliveredToolResultRevision = targetRevision;
      }
    } catch (_) {
    } finally {
      if (this.generation === boundGeneration) {
        this.fetchingToolResult = false;
        if (this.pendingRequests > 0) {
          this.pendingRequests -= 1;
        }
        const latestRevision = this.entry.revision || '__initial__';
        if (this.alive && this.linked && this.initializedGen === boundGeneration &&
          this.deliveredToolResultGen !== boundGeneration &&
          latestRevision !== targetRevision &&
          latestRevision !== this.deliveredToolResultRevision) {
          void this.deliverToolResultOnce(boundGeneration, this.entry.revision);
        }
      }
    }
  }

  build() {
    Column({ space: 0 }) {
      if (!this.fullscreen) {
        Row({ space: Space.xs }) {
          Text(this.entry.app.title)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Button('刷新', { type: ButtonType.Normal })
            .height(28)
            .fontSize(FontSize.badge)
            .fontColor($r('app.color.muted'))
            .backgroundColor(Color.Transparent)
            .enabled(!this.presentedFullscreen)
            .onClick(() => { void this.loadApp(); })
          Button('全屏', { type: ButtonType.Normal })
            .height(28)
            .fontSize(FontSize.badge)
            .fontColor($r('app.color.primary_text'))
            .backgroundColor(Color.Transparent)
            .enabled(!this.presentedFullscreen && !this.bridgeMissing && !this.navigatedAway && !this.error)
            .onClick(() => this.requestFullscreen(true))
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.xs, top: Space.xxs, bottom: Space.xxs })
        .border({ width: { bottom: Sizes.hairline }, color: { bottom: $r('app.color.separator') } })
        .alignItems(VerticalAlign.Center)
      }

      if (this.presentedFullscreen && !this.fullscreen) {
        Column({ space: Space.xs }) {
          Text('此交互应用正在全屏视图中运行')
            .fontSize(FontSize.callout)
            .fontColor($r('app.color.muted'))
            .width('100%')
        }.width('100%').padding(Space.md).alignItems(HorizontalAlign.Start)
      } else if (this.bridgeMissing) {
        Column({ space: Space.xs }) {
          Text('此交互应用需要受保护的文档身份证明与桥接握手，当前服务端版本不支持受保护交互或校验未通过。请升级服务端后重试。')
            .fontSize(FontSize.callout)
            .fontColor($r('app.color.danger'))
            .width('100%')
          AppButton({
            label: '重试',
            kind: 'secondary',
            compact: true,
            onTap: () => { void this.loadApp(); }
          })
        }.width('100%').padding(Space.md).alignItems(HorizontalAlign.Start)
      } else if (this.navigatedAway) {
        Column({ space: Space.xs }) {
          Text('应用页面发生了跳转，已断开交互桥接以保障安全。')
            .fontSize(FontSize.callout)
            .fontColor($r('app.color.danger'))
            .width('100%')
          AppButton({
            label: '重新加载',
            kind: 'secondary',
            compact: true,
            onTap: () => { void this.loadApp(); }
          })
        }.width('100%').padding(Space.md).alignItems(HorizontalAlign.Start)
      } else if (this.error) {
        Column({ space: Space.xs }) {
          Text(this.error).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%')
          AppButton({
            label: '重试',
            kind: 'secondary',
            compact: true,
            onTap: () => { void this.loadApp(); }
          })
        }.width('100%').padding(Space.md).alignItems(HorizontalAlign.Start)
      } else if (this.webKey) {
        Stack({ alignContent: Alignment.Center }) {
          ForEach([this.webKey], (mountedKey: string) => {
            Web({ src: 'about:blank', controller: this.controller })
              .width('100%')
              .height(this.fullscreen ? '100%' : this.frameHeight)
              .javaScriptAccess(true)
              .domStorageAccess(false)
              .fileAccess(false)
              .geolocationAccess(false)
              .mixedMode(MixedMode.None)
              .multiWindowAccess(false)
              .javaScriptProxy({
                object: this.bridgeProxy,
                name: '__t3McpHost',
                methodList: ['post'],
                controller: this.controller
              })
              .onWindowNew((event: OnWindowNewEvent) => {
                event.handler.setWebController(null);
              })
              .onControllerAttached(() => {
                if (mountedKey !== this.webKey || !this.alive || !this.relayHtmlBase64 ||
                  !this.relaySecret || !this.expectedProof) return;
                this.controllerAttached = true;
                this.startHandshakeTimer(this.generation);
              })
              .onPageEnd((event: OnPageEndEvent) => {
                if (mountedKey !== this.webKey) return;
                const url = event && typeof event.url === 'string' ? event.url.toLowerCase() : '';
                if (url === 'about:blank' && !this.hostDocumentDispatched) {
                  // Wait for Web's initial about:blank load and javaScriptProxy registration to finish before loadData.
                  this.dispatchHostDocument(mountedKey);
                  return;
                }
                if (url.startsWith('data:text/html')) {
                  this.allowInitialHostDocument = false;
                  this.hostDocumentLoaded = true;
                  this.clearHostHistory();
                }
              })
              .onLoadIntercept((event: OnLoadInterceptEvent): boolean => {
                if (mountedKey !== this.webKey) return true;
                const req = event.data;
                if (!req) return true;
                if (!req.isMainFrame()) return false;
                const target = req.getRequestUrl();
                const lower = target ? target.toLowerCase() : '';
                if (lower === 'about:blank') {
                  if (!this.linked && !this.hostDocumentLoaded && !this.hostDocumentDispatched) {
                    return false;
                  }
                  return true;
                }
                if (lower.startsWith('data:text/html')) {
                  if (this.allowInitialHostDocument) {
                    this.allowInitialHostDocument = false;
                    return false;
                  }
                  return true;
                }
                return true;
              })
              .onErrorReceive((event: OnErrorReceiveEvent) => {
                if (mountedKey !== this.webKey) return;
                if (event && event.request && event.request.isMainFrame()) {
                  this.invalidateHost();
                  this.loading = false;
                  this.error = 'MCP App 页面加载失败';
                }
              })
              .onRenderExited(() => {
                if (mountedKey !== this.webKey) return;
                this.invalidateHost();
                this.loading = false;
                this.error = 'MCP App 渲染进程已退出，请重试';
              })
          }, (key: string) => key)
          if (this.loading) {
            Text('正在加载 MCP App…')
              .fontSize(FontSize.caption)
              .fontColor($r('app.color.muted'))
              .padding(Space.sm)
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.tool)
          }
        }
        .width('100%')
        .height(this.fullscreen ? '100%' : this.frameHeight)
        .onAreaChange((_, area: Area) => {
          const w = Number(area.width);
          const h = Number(area.height);
          if (Number.isFinite(w) && w > 0) this.areaWidth = w;
          if (Number.isFinite(h) && h > 0) this.areaHeight = h;
        })
      } else {
        Text('正在准备 MCP App…')
          .fontSize(FontSize.caption)
          .fontColor($r('app.color.muted'))
          .padding(Space.md)
      }
    }
    .width('100%')
    .height(this.fullscreen ? '100%' : undefined)
    .backgroundColor($r('app.color.card'))
    .borderRadius(this.fullscreen ? 0 : Radius.card)
    .border(this.fullscreen || this.entry.app.prefersBorder === false
      ? undefined
      : { width: Sizes.hairline, color: $r('app.color.border') })
    .clip(true)
  }
}
