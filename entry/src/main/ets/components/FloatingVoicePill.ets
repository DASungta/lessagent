import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  formatVoiceElapsed,
  VoiceInputErrorAction,
  VoiceInputPhase
} from '../protocol/Voice';
import { voiceSession } from '../services/VoiceSession';

@Component
export struct FloatingVoicePill {
  @Prop phase: VoiceInputPhase = 'idle';
  @Prop errorText: string = '';
  @Prop errorAction: VoiceInputErrorAction = null;
  @Prop preservedTranscript: string = '';
  @Prop hasRetryBuffer: boolean = false;
  @Prop bottomOffset: number = Space.md;
  onCancel: () => void = () => {};
  onConfirm: () => void = () => {};
  onSkipPostProcessing: () => void = () => {};
  onRetry: () => void = () => {};
  onDismissError: () => void = () => {};
  onOpenSettings: () => void = () => {};
  onOpenVoiceSettings: () => void = () => {};
  onCopyPreserved: (value: string) => void = () => {};

  @State private elapsedSeconds: number = 0;
  private unsubscribeElapsed: (() => void) | undefined = undefined;

  aboutToAppear(): void {
    this.elapsedSeconds = voiceSession.getSnapshot().elapsedSeconds;
    this.unsubscribeElapsed = voiceSession.subscribeElapsed((seconds: number): void => {
      this.elapsedSeconds = seconds;
    });
  }

  aboutToDisappear(): void {
    if (this.unsubscribeElapsed) {
      this.unsubscribeElapsed();
      this.unsubscribeElapsed = undefined;
    }
  }

  build() {
    Row() {
      Row({ space: 6 }) {
        if (this.phase === 'recording') {
          Circle()
            .width(7)
            .height(7)
            .fill($r('app.color.danger'))
            .flexShrink(0)
            .accessibilityLevel('no')

          Text(formatVoiceElapsed(this.elapsedSeconds))
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .fontFeature('"tnum" 1')
            .maxLines(1)
            .flexShrink(0)

          Divider()
            .vertical(true)
            .width(1)
            .height(16)
            .strokeWidth(1)
            .color($r('app.color.chevron'))
            .flexShrink(0)

          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Image($r('app.media.ui_close'))
              .width(13)
              .height(13)
              .objectFit(ImageFit.Contain)
              .accessibilityLevel('no')
          }
          .width(30)
          .height(30)
          .flexShrink(0)
          .backgroundColor(Color.Transparent)
          .accessibilityText('取消语音输入')
          .onClick(() => this.onCancel())

          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Text('✓')
              .fontSize(13)
              .fontWeight(Weight.bold)
              .fontColor($r('app.color.on_primary_fill'))
              .accessibilityLevel('no')
          }
          .width(28)
          .height(28)
          .flexShrink(0)
          .backgroundColor($r('app.color.primary'))
          .accessibilityText('完成语音输入')
          .onClick(() => this.onConfirm())
        } else if (this.phase === 'preparing' || this.phase === 'transcribing' || this.phase === 'post_processing') {
          LoadingProgress()
            .width(14)
            .height(14)
            .color($r('app.color.muted'))
            .flexShrink(0)
            .accessibilityLevel('no')

          Text(this.phase === 'preparing' ? '准备中' : this.phase === 'post_processing' ? '润色中' : '整理中')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .maxLines(1)
            .flexShrink(0)

          if (this.phase === 'post_processing') {
            Button({ type: ButtonType.Capsule, stateEffect: true }) {
              Text('跳过')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.primary_text'))
                .maxLines(1)
            }
            .height(24)
            .padding({ left: 8, right: 8 })
            .flexShrink(0)
            .backgroundColor($r('app.color.card'))
            .border({ width: Sizes.hairline, color: $r('app.color.border') })
            .accessibilityText('跳过润色并填入原文')
            .onClick(() => this.onSkipPostProcessing())
          } else if (this.elapsedSeconds > 0) {
            Text(formatVoiceElapsed(this.elapsedSeconds))
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .fontFeature('"tnum" 1')
              .maxLines(1)
              .flexShrink(0)
          }

          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Image($r('app.media.ui_close'))
              .width(13)
              .height(13)
              .objectFit(ImageFit.Contain)
              .accessibilityLevel('no')
          }
          .width(30)
          .height(30)
          .flexShrink(0)
          .backgroundColor(Color.Transparent)
          .accessibilityText('取消语音输入')
          .onClick(() => this.onCancel())
        } else if (this.phase === 'error' && this.errorText.length > 0) {
          Text(this.errorText)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.danger'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .constraintSize({
              minWidth: 0,
              maxWidth: this.hasRetryBuffer && this.errorAction === 'voice-settings' ? 112 : 168
            })
            .flexShrink(1)

          if (this.preservedTranscript.length > 0) {
            Button({ type: ButtonType.Capsule, stateEffect: true }) {
              Text('复制')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.ink'))
                .maxLines(1)
            }
            .height(26)
            .padding({ left: 8, right: 8 })
            .flexShrink(0)
            .backgroundColor($r('app.color.card'))
            .border({ width: Sizes.hairline, color: $r('app.color.border') })
            .accessibilityText('复制已识别语音文本')
            .onClick(() => this.onCopyPreserved(this.preservedTranscript))
          } else {
            if (this.hasRetryBuffer) {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text('重试转写')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.ink'))
                  .maxLines(1)
              }
              .height(26)
              .padding({ left: 8, right: 8 })
              .flexShrink(0)
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .accessibilityText('重试转写暂存录音')
              .onClick(() => this.onRetry())
            }
            if (this.errorAction === 'settings') {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text('设置')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.primary_text'))
                  .maxLines(1)
              }
              .height(26)
              .padding({ left: 8, right: 8 })
              .flexShrink(0)
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .accessibilityText('打开麦克风权限设置')
              .onClick(() => this.onOpenSettings())
            } else if (this.errorAction === 'voice-settings') {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text('语音')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.primary_text'))
                  .maxLines(1)
              }
              .height(26)
              .padding({ left: 8, right: 8 })
              .flexShrink(0)
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .accessibilityText('打开语音设置')
              .onClick(() => this.onOpenVoiceSettings())
            }
          }

          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Image($r('app.media.ui_close'))
              .width(12)
              .height(12)
              .objectFit(ImageFit.Contain)
              .accessibilityLevel('no')
          }
          .width(28)
          .height(28)
          .flexShrink(0)
          .backgroundColor(Color.Transparent)
          .accessibilityText('关闭语音错误提示')
          .onClick(() => this.onDismissError())
        }
      }
      .height(40)
      .padding({ left: 12, right: 6 })
      .borderRadius(Radius.full)
      .backgroundColor(this.phase === 'error' ? $r('app.color.danger_bg') : $r('app.color.tab_bar_bg'))
      .border({
        width: 1,
        color: this.phase === 'error' ? $r('app.color.danger_border') : $r('app.color.border')
      })
      .shadow({ radius: 12, color: '#24000000', offsetX: 0, offsetY: 2 })
      .alignItems(VerticalAlign.Center)
      .hitTestBehavior(HitTestMode.Default)
      .onClick(() => {})
    }
    .width('100%')
    .padding({ left: Space.md, right: Space.md, bottom: this.bottomOffset })
    .justifyContent(FlexAlign.End)
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
