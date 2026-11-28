import { common } from '@kit.AbilityKit';
import { inputMethod } from '@kit.IMEKit';
import { pdfService, pdfViewManager, PdfView } from '@kit.PDFKit';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  PdfControllerCoordinator,
  PdfPreviewSession,
  PdfPreviewSessionState,
  PdfPreviewStatus,
  safePdfRedirectUrl
} from '../protocol/PdfPreview';
import { removePdfPreviewTempFile, writePdfPreviewTempFile } from '../services/PdfPreviewCache';
import { T3Client } from '../services/T3Client';
import { AppButton } from './ui/AppButton';

@Component
export struct PdfPreviewView {
  connection: T3Client | undefined = undefined;
  @Prop @Watch('onTargetChange') cwd: string = '';
  @Prop @Watch('onTargetChange') path: string = '';
  @Prop @Watch('onTargetChange') cacheScope: string = '';
  @Prop initialPromptPassword: boolean = false;
  onOpenExternalLink: (url: string) => void = () => {};

  @State status: PdfPreviewStatus = 'loading';
  @State statusMessage: string = '';
  @State passwordInput: string = '';
  @State pageCount: number = 0;
  @State currentPage: number = 1;
  @State pdfSupported: boolean = true;

  private controller: pdfViewManager.PdfController = new pdfViewManager.PdfController();
  private controllerCoordinator: PdfControllerCoordinator = new PdfControllerCoordinator({
    loadDocument: async (tempPath: string, password: string): Promise<number> => {
      const result = await this.controller.loadDocument(tempPath, password);
      return Number(result);
    },
    releaseDocument: (): void => {
      this.controller.releaseDocument();
    }
  });
  private session: PdfPreviewSession | undefined = undefined;
  private listenersRegistered: boolean = false;
  private alive: boolean = false;
  private cacheDir: string = '';
  private lastTargetKey: string = '';

  aboutToAppear(): void {
    this.alive = true;
    this.cacheDir = this.resolveCacheDir();
    this.pdfSupported = this.checkPdfCapability();
    if (!this.pdfSupported) {
      this.status = 'error';
      this.statusMessage = '当前设备不支持内置 PDF 预览，请保存到文件或系统分享查看。';
      return;
    }
    this.registerControllerListeners();
    this.session = this.createSession();
    this.lastTargetKey = this.targetKey();
    void this.openCurrentTarget();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.passwordInput = '';
    this.dismissKeyboard();
    if (this.session) {
      this.session.dispose();
      this.session = undefined;
    } else {
      void this.controllerCoordinator.releaseIfUnowned();
    }
  }

  private checkPdfCapability(): boolean {
    try {
      return canIUse('SystemCapability.OfficeService.PDFService.Core');
    } catch (_) {
      return false;
    }
  }

  private resolveCacheDir(): string {
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      return context && context.cacheDir ? context.cacheDir : '';
    } catch (_) {
      return '';
    }
  }

  private activeCacheDir(): string {
    if (!this.cacheDir) {
      this.cacheDir = this.resolveCacheDir();
    }
    return this.cacheDir;
  }

  private targetKey(): string {
    return this.cwd + '\u0000' + this.path + '\u0000' + this.cacheScope;
  }

  private dismissKeyboard(): void {
    try {
      this.getUIContext().getFocusController().clearFocus();
    } catch (_) {}
    try {
      void inputMethod.getController().stopInputSession().catch(() => {});
    } catch (_) {}
  }

  private registerControllerListeners(): void {
    if (this.listenersRegistered) return;
    this.listenersRegistered = true;
    try {
      this.controller.registerPageCountChangedListener((count: number) => {
        if (!this.alive) return;
        if (Number.isFinite(count) && count >= 0) {
          this.pageCount = Math.floor(count);
        }
      });
    } catch (_) {}
    try {
      this.controller.registerPageChangedListener((pageIndex: number) => {
        if (!this.alive) return;
        if (Number.isFinite(pageIndex) && pageIndex >= 0) {
          this.currentPage = Math.floor(pageIndex) + 1;
        }
      });
    } catch (_) {}
    try {
      this.controller.registerActionClickListener((info: pdfViewManager.RedirectInfo) => {
        if (!this.alive || !info) return;
        const safeUrl = safePdfRedirectUrl(Number(info.actionType), info.content || '');
        if (safeUrl) {
          this.onOpenExternalLink(safeUrl);
        }
      });
    } catch (_) {}
  }

  private syncPageMetrics(): void {
    try {
      const count = this.controller.getPageCount();
      if (Number.isFinite(count) && count > 0) {
        this.pageCount = Math.floor(count);
      }
    } catch (_) {}
    try {
      const pageIndex = this.controller.getPageIndex();
      if (Number.isFinite(pageIndex) && pageIndex >= 0) {
        this.currentPage = Math.floor(pageIndex) + 1;
      }
    } catch (_) {}
  }

  private createSession(): PdfPreviewSession {
    return new PdfPreviewSession({
      download: async (cwd: string, filePath: string): Promise<ArrayBuffer> => {
        const client = this.connection;
        if (!client) throw new Error('连接未就绪');
        const connGeneration = client.generationValue();
        const bytes = await client.downloadWorkspaceFile(cwd, filePath);
        if (!this.alive || this.connection !== client || client.generationValue() !== connGeneration) {
          throw new Error('连接已切换');
        }
        return bytes;
      },
      writeTemp: (bytes: ArrayBuffer): string => {
        const dir = this.activeCacheDir();
        if (!dir) throw new Error('缓存目录不可用');
        return writePdfPreviewTempFile(dir, bytes);
      },
      removeTemp: (tempPath: string): void => {
        const dir = this.activeCacheDir();
        if (!dir || !tempPath) return;
        removePdfPreviewTempFile(dir, tempPath);
      },
      coordinator: this.controllerCoordinator,
      onStateChange: (next: PdfPreviewSessionState): void => {
        if (!this.alive) return;
        this.status = next.status;
        this.statusMessage = next.message;
        if (next.status === 'ready') {
          this.syncPageMetrics();
        } else {
          this.pageCount = 0;
          this.currentPage = 1;
        }
      }
    });
  }

  private onTargetChange(): void {
    if (!this.alive) return;
    const nextKey = this.targetKey();
    if (nextKey === this.lastTargetKey) return;
    this.lastTargetKey = nextKey;
    this.passwordInput = '';
    this.dismissKeyboard();
    this.pageCount = 0;
    this.currentPage = 1;
    if (!this.pdfSupported) return;
    void this.openCurrentTarget();
  }

  private async openCurrentTarget(): Promise<void> {
    if (!this.alive || !this.pdfSupported) return;
    if (!this.session) {
      this.session = this.createSession();
    }
    if (!this.path || !this.path.trim()) {
      this.session.close();
      return;
    }
    await this.session.open({
      cwd: this.cwd,
      path: this.path,
      cacheScope: this.cacheScope
    });
  }

  private async submitPassword(): Promise<void> {
    if (!this.alive || !this.session) return;
    if (this.status === 'loading' || this.status === 'unlocking') return;
    if (this.passwordInput.length === 0) return;
    const pwd = this.passwordInput;
    this.passwordInput = '';
    this.dismissKeyboard();
    await this.session.submitPassword(pwd);
  }

  private async retryLoad(): Promise<void> {
    if (!this.alive || !this.pdfSupported) return;
    this.passwordInput = '';
    this.dismissKeyboard();
    if (!this.session) {
      this.session = this.createSession();
      await this.openCurrentTarget();
      return;
    }
    await this.session.retry();
  }

  private pageIndicatorText(): string {
    const safePage = Math.min(Math.max(1, this.currentPage), Math.max(1, this.pageCount));
    return safePage + ' / ' + this.pageCount;
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      if (this.pdfSupported) {
        PdfView({
          controller: this.controller,
          pageFit: pdfService.PageFit.FIT_WIDTH,
          pageLayout: pdfService.PageLayout.LAYOUT_SINGLE,
          isContinuous: true,
          showScroll: true
        })
          .id('pdf_preview_view')
          .width('100%')
          .height('100%')
          .visibility(this.status === 'ready' ? Visibility.Visible : Visibility.Hidden)
      }

      if (this.status === 'ready' && this.pageCount > 0) {
        Column() {
          Text(this.pageIndicatorText())
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: Space.xxs })
            .backgroundColor($r('app.color.card'))
            .border({ width: Sizes.hairline, color: $r('app.color.border') })
            .borderRadius(Radius.full)
        }
        .width('100%')
        .height('100%')
        .padding({ bottom: Space.sm })
        .justifyContent(FlexAlign.End)
        .alignItems(HorizontalAlign.Center)
        .hitTestBehavior(HitTestMode.None)
      }

      if (this.status === 'loading' || this.status === 'idle') {
        Column({ space: Space.sm }) {
          LoadingProgress()
            .width(26)
            .height(26)
            .color($r('app.color.muted'))
          Text(this.initialPromptPassword ? '正在准备加密 PDF…' : '正在加载 PDF…')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Center)
        .padding(Space.lg)
      } else if (
        this.status === 'password-required' ||
        this.status === 'password-incorrect' ||
        this.status === 'unlocking'
      ) {
        Column({ space: Space.md }) {
          Column({ space: Space.xs }) {
            Text('受密码保护的 PDF')
              .fontSize(FontSize.headline)
              .lineHeight(LineHeight.headline)
              .fontWeight(Weight.semibold)
              .fontColor($r('app.color.ink'))
              .textAlign(TextAlign.Center)
            Text(
              this.status === 'password-incorrect'
                ? (this.statusMessage || '密码错误，请重试。')
                : (this.statusMessage || '此文件需要密码。')
            )
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor(this.status === 'password-incorrect' ? $r('app.color.danger') : $r('app.color.muted'))
              .textAlign(TextAlign.Center)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Center)

          TextInput({ text: this.passwordInput, placeholder: '请输入文档密码' })
            .width('100%')
            .height(44)
            .fontSize(FontSize.body)
            .fontColor($r('app.color.ink'))
            .placeholderColor($r('app.color.placeholder'))
            .backgroundColor($r('app.color.input_bg'))
            .border({
              width: Sizes.hairline,
              color: this.status === 'password-incorrect' ? $r('app.color.danger_border') : $r('app.color.input_border')
            })
            .borderRadius(Radius.button)
            .padding({ left: Space.sm, right: Space.sm })
            .type(InputType.Password)
            .enableAutoFill(false)
            .enabled(this.status !== 'unlocking')
            .accessibilityText('PDF 文档密码')
            .onChange((value: string) => {
              this.passwordInput = value;
            })
            .onSubmit(() => {
              void this.submitPassword();
            })

          AppButton({
            label: this.status === 'unlocking' ? '正在解锁…' : '解锁查看',
            kind: 'primary',
            fill: true,
            loading: this.status === 'unlocking',
            disabled: this.passwordInput.length === 0 || this.status === 'unlocking',
            onTap: () => {
              void this.submitPassword();
            }
          })
        }
        .width('100%')
        .constraintSize({ maxWidth: 360 })
        .padding(Space.lg)
        .alignItems(HorizontalAlign.Center)
      } else if (this.status === 'error') {
        Column({ space: Space.sm }) {
          Text(this.statusMessage || '无法渲染此 PDF，文件可能已损坏。')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.danger'))
            .textAlign(TextAlign.Center)
          if (this.pdfSupported) {
            AppButton({
              label: '重试',
              kind: 'secondary',
              compact: true,
              onTap: () => {
                void this.retryLoad();
              }
            })
          }
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Center)
        .padding(Space.lg)
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.card'))
  }
}
