import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  PASTED_SECRET_MAX_CHARS,
  SECRET_REFERENCE_PATH_MAX_CHARS,
  buildStorePastedReferencePayload,
  buildStorePastedValuePayload,
  formatStoredSecretPromptReference,
  parseStorePastedResult,
  safePastedSecretSubmitError
} from '../protocol/PastedSecrets';
import { AppButton } from './ui/AppButton';
import { FormRow } from './ui/FormRow';
import { GroupCard } from './ui/GroupCard';
import { StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

@Component
export struct SecretPasteSheet {
  @Prop threadId: string = '';
  @Prop @Watch('onScopeKeyChanged') scopeKey: string = '';
  @Prop canStoreValue: boolean = true;
  @Prop @Watch('onCanUseReferencesChanged') canUseReferences: boolean = false;
  @Prop secretProviders: string[] = [];
  @Prop detectedKind: string = '';

  onStoreValue: (threadId: string, value: string) => Promise<string> = async () => '';
  onStoreReference: (threadId: string, provider: string, reference: string) => Promise<string> = async () => '';
  onInserted: (filePath: string, promptSnippet: string) => void = () => {};
  onClose: () => void = () => {};

  @StorageLink('t3Foreground') @Watch('onForegroundChanged') foreground: boolean = true;

  @State secretValue: string = '';
  @State secretVisible: boolean = false;
  @State referenceMode: boolean = false;
  @State referenceProvider: string = '';
  @State referencePath: string = '';
  @State busy: boolean = false;
  @State error: string = '';
  private alive: boolean = false;
  private initialScopeKey: string = '';

  aboutToAppear(): void {
    this.alive = true;
    this.initialScopeKey = this.scopeKey;
    if (!this.canUseReferences) {
      this.referenceMode = false;
    }
    if (this.referenceProvider.trim().length === 0 && this.secretProviders.length > 0) {
      this.referenceProvider = this.secretProviders[0];
    }
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.wipeSecrets();
  }

  private wipeSecrets(): void {
    this.secretValue = '';
    this.secretVisible = false;
    this.referencePath = '';
  }

  private isScopePinned(): boolean {
    if (this.initialScopeKey.length === 0) return true;
    return this.scopeKey.length > 0 && this.scopeKey === this.initialScopeKey;
  }

  private onScopeKeyChanged(): void {
    if (this.initialScopeKey.length > 0 && this.scopeKey !== this.initialScopeKey) {
      this.wipeSecrets();
      this.error = '';
      this.onClose();
    }
  }

  private onForegroundChanged(): void {
    if (!this.foreground) {
      this.wipeSecrets();
    }
  }

  private onCanUseReferencesChanged(): void {
    if (!this.canUseReferences) {
      this.referenceMode = false;
      this.referencePath = '';
    }
  }

  private handleClose(): void {
    if (this.busy) return;
    this.wipeSecrets();
    this.error = '';
    this.onClose();
  }

  private isReferenceModeActive(): boolean {
    return this.canUseReferences && this.referenceMode;
  }

  private effectiveProvider(): string {
    if (this.secretProviders.length === 0) return '';
    const selected = this.referenceProvider.trim();
    if (selected.length > 0 && this.secretProviders.includes(selected)) {
      return selected;
    }
    return this.secretProviders[0];
  }

  private isOverCharLimit(): boolean {
    return this.secretValue.trim().length > PASTED_SECRET_MAX_CHARS;
  }

  private canSubmit(): boolean {
    if (!this.canStoreValue || this.busy || !this.isScopePinned()) return false;
    if (this.threadId.trim().length === 0) return false;
    if (this.isReferenceModeActive()) {
      return (
        this.secretProviders.length > 0 &&
        this.effectiveProvider().trim().length > 0 &&
        this.referencePath.trim().length > 0 &&
        this.referencePath.trim().length <= SECRET_REFERENCE_PATH_MAX_CHARS
      );
    }
    const trimmed = this.secretValue.trim();
    return trimmed.length > 0 && trimmed.length <= PASTED_SECRET_MAX_CHARS;
  }

  private async submit(): Promise<void> {
    if (this.busy) return;
    if (!this.isScopePinned()) {
      this.wipeSecrets();
      this.error = '';
      this.onClose();
      return;
    }
    if (!this.canSubmit()) return;
    this.error = '';

    const submitScopeKey = this.scopeKey;
    const tid = this.threadId.trim();
    const useReference = this.isReferenceModeActive();
    let validatedValue = '';
    let validatedProvider = '';
    let validatedReference = '';

    try {
      if (useReference) {
        const provider = this.effectiveProvider();
        const payload = buildStorePastedReferencePayload(
          tid,
          provider,
          this.referencePath,
          this.canUseReferences
        );
        const refObj = payload.reference as Record<string, Object>;
        validatedProvider = typeof refObj.provider === 'string' ? refObj.provider : '';
        validatedReference = typeof refObj.reference === 'string' ? refObj.reference : '';
      } else {
        const payload = buildStorePastedValuePayload(tid, this.secretValue);
        validatedValue = typeof payload.value === 'string' ? payload.value : '';
      }
    } catch (err) {
      this.error = (err as Error).message;
      return;
    }

    this.busy = true;
    try {
      const rawFilePath = useReference
        ? await this.onStoreReference(tid, validatedProvider, validatedReference)
        : await this.onStoreValue(tid, validatedValue);
      validatedValue = '';
      const resultRecord: Record<string, Object> = { 'file': rawFilePath };
      const parsed = parseStorePastedResult(resultRecord);
      const promptSnippet = formatStoredSecretPromptReference(parsed.file);
      this.wipeSecrets();
      this.error = '';
      if (!this.alive || this.scopeKey !== submitScopeKey || !this.isScopePinned()) return;
      this.onInserted(parsed.file, promptSnippet);
    } catch (err) {
      validatedValue = '';
      if (!this.alive || this.scopeKey !== submitScopeKey || !this.isScopePinned()) return;
      this.error = safePastedSecretSubmitError(err as Object, useReference ? validatedProvider : undefined);
    } finally {
      validatedValue = '';
      if (this.alive) {
        this.busy = false;
      }
    }
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: '安全保存密钥',
        subtitle: this.detectedKind.length > 0 ? '检测到：' + this.detectedKind : '私密保存，不进入聊天记录',
        showBack: true,
        closeStyle: true,
        backLabel: '关闭密钥保存',
        onBack: () => this.handleClose()
      })

      Scroll() {
        Column({ space: 0 }) {
          if (this.detectedKind.length > 0) {
            Row({ space: Space.xs }) {
              StatusBadge({ text: this.detectedKind, tone: 'warning' })
              Text('建议使用私密文件保存，避免密钥明文进入聊天。')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .layoutWeight(1)
            }
            .width('100%')
            .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs, bottom: Space.xxs })
            .alignItems(VerticalAlign.Center)
          }

          Text('密钥仅发往专用接口保存在仅所有者可读的私密文件中，供当前会话智能体命令在 24 小时内使用；不会进入聊天、草稿或本地配置，切到后台自动清空。')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
            .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
            .width('100%')

          if (!this.canStoreValue) {
            Column() {
              Text('当前连接缺少操作权限（orchestration:operate），无法保存密钥。')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.warning'))
                .width('100%')
            }
            .width('100%')
            .padding(Space.sm)
            .margin({ top: Space.sm })
            .backgroundColor($r('app.color.warning_bg'))
            .borderRadius(Radius.button)
            .border({ width: Sizes.hairline, color: $r('app.color.warning_border') })
          }

          if (this.canUseReferences) {
            GroupCard({ title: '提供方式' }) {
              FormRow({
                kind: 'choice',
                label: '直接输入密钥值',
                subtitle: '保存至私密文件，提交后立即清空输入',
                checked: !this.referenceMode,
                disabled: this.busy || !this.canStoreValue,
                isFirst: true,
                onTap: () => {
                  this.referenceMode = false;
                  this.error = '';
                }
              })
              FormRow({
                kind: 'choice',
                label: '使用密钥提供方引用',
                subtitle: '仅发送提供方标识与引用路径，不输入明文',
                checked: this.referenceMode,
                disabled: this.busy || !this.canStoreValue,
                onTap: () => {
                  this.referenceMode = true;
                  this.secretVisible = false;
                  this.error = '';
                  if (this.referenceProvider.trim().length === 0 && this.secretProviders.length > 0) {
                    this.referenceProvider = this.secretProviders[0];
                  }
                }
              })
            }
          }

          if (this.isReferenceModeActive()) {
            GroupCard({
              title: '密钥提供方引用',
              footnote: '由服务端按引用一次性读取到私密文件；若提供方未解锁，可解锁后重试或改用直接输入。'
            }) {
              Column({ space: Space.xs }) {
                if (this.secretProviders.length > 0) {
                  Text('选择提供方')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                  Flex({ wrap: FlexWrap.Wrap }) {
                    ForEach(this.secretProviders, (name: string) => {
                      Button(name, { type: ButtonType.Normal })
                        .constraintSize({ minHeight: 38 })
                        .fontSize(FontSize.callout)
                        .fontWeight(this.effectiveProvider() === name ? Weight.semibold : Weight.medium)
                        .margin({ right: Space.xs, bottom: Space.xs })
                        .backgroundColor(this.effectiveProvider() === name ? $r('app.color.info_bg') : $r('app.color.control'))
                        .fontColor(this.effectiveProvider() === name ? $r('app.color.primary_text') : $r('app.color.ink'))
                        .border({
                          width: Sizes.hairline,
                          color: this.effectiveProvider() === name ? $r('app.color.primary') : Color.Transparent,
                          radius: Radius.button
                        })
                        .borderRadius(Radius.button)
                        .enabled(!this.busy && this.canStoreValue)
                        .onClick(() => {
                          this.referenceProvider = name;
                          if (this.error.length > 0) this.error = '';
                        })
                    }, (name: string) => name)
                  }
                  .width('100%')
                } else {
                  Text('服务端未配置可用的密钥提供方，请切换到直接输入或先在服务端配置提供方。')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                }

                TextInput({ placeholder: '引用路径（例如 op://vault/item/field）', text: this.referencePath })
                  .type(InputType.Normal)
                  .enableAutoFill(false)
                  .maxLength(SECRET_REFERENCE_PATH_MAX_CHARS)
                  .enabled(!this.busy && this.canStoreValue && this.canUseReferences)
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .constraintSize({ minHeight: 44 })
                  .width('100%')
                  .backgroundColor($r('app.color.input_bg'))
                  .border({ width: 1, color: $r('app.color.input_border') })
                  .borderRadius(Radius.button)
                  .accessibilityText('密钥引用路径输入框')
                  .onChange((value: string) => {
                    this.referencePath = value;
                    if (this.error.length > 0) this.error = '';
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
              .alignItems(HorizontalAlign.Start)
            }
          } else {
            GroupCard({
              title: '密钥值',
              footnote: '最多支持 ' + String(PASTED_SECRET_MAX_CHARS) + ' 个字符；保存成功后自动在输入框插入安全路径引用。'
            }) {
              Column({ space: Space.xs }) {
                TextInput({ placeholder: '粘贴或输入密钥值', text: this.secretValue })
                  .type(InputType.Password)
                  .showPasswordIcon(true)
                  .showPassword(this.secretVisible)
                  .onSecurityStateChange((visible: boolean) => {
                    this.secretVisible = visible;
                  })
                  .enableAutoFill(false)
                  .maxLength(PASTED_SECRET_MAX_CHARS)
                  .enabled(!this.busy && this.canStoreValue)
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .constraintSize({ minHeight: 44 })
                  .width('100%')
                  .backgroundColor($r('app.color.input_bg'))
                  .border({
                    width: 1,
                    color: this.isOverCharLimit() ? $r('app.color.danger') : $r('app.color.input_border')
                  })
                  .borderRadius(Radius.button)
                  .accessibilityText('密钥值输入框')
                  .onChange((value: string) => {
                    this.secretValue = value;
                    if (this.error.length > 0) this.error = '';
                  })

                Row({ space: Space.xs }) {
                  Text(this.secretVisible ? '当前已显示明文，请注意周围隐私' : '已遮蔽显示，禁止系统自动填充')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor(this.secretVisible ? $r('app.color.warning') : $r('app.color.muted'))
                    .layoutWeight(1)
                  Text(String(this.secretValue.length) + ' / ' + String(PASTED_SECRET_MAX_CHARS))
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor(this.isOverCharLimit() ? $r('app.color.danger') : $r('app.color.muted'))
                }
                .width('100%')
                .alignItems(VerticalAlign.Center)
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
              .alignItems(HorizontalAlign.Start)
            }
          }

          if (this.error.length > 0) {
            Column() {
              Text(this.error)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.danger'))
                .width('100%')
            }
            .width('100%')
            .padding(Space.sm)
            .margin({ top: Space.sm })
            .backgroundColor($r('app.color.danger_bg'))
            .borderRadius(Radius.button)
            .border({ width: Sizes.hairline, color: $r('app.color.danger_border') })
          }

          Column({ space: Space.xs }) {
            AppButton({
              label: this.busy
                ? '保存中…'
                : (this.isReferenceModeActive() ? '保存引用并插入' : '安全保存并插入'),
              kind: 'primary',
              fill: true,
              loading: this.busy,
              disabled: !this.canSubmit(),
              onTap: () => { void this.submit(); }
            })
            AppButton({
              label: '取消',
              kind: 'secondary',
              fill: true,
              disabled: this.busy,
              onTap: () => this.handleClose()
            })
          }
          .width('100%')
          .padding({ top: Space.md })
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
  }
}
