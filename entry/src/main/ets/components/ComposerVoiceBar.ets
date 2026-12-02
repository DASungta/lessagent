import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  createSilentWaveform,
  formatVoiceElapsed,
  resolveVoiceComposerPresentation,
  VOICE_WAVEFORM_SAMPLE_COUNT,
  VoiceComposerPresentation,
  VoiceInputErrorAction,
  VoiceInputPhase
} from '../protocol/Voice';
import { voiceSession } from '../services/VoiceSession';

const WAVEFORM_BAR_COUNT: number = 24;
const WAVEFORM_SLOTS: number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
  12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23
];
const WAVEFORM_MIN_HEIGHT_VP: number = 3;
const WAVEFORM_MAX_DELTA_VP: number = 21;

@Component
export struct ComposerVoiceBar {
  @Prop phase: VoiceInputPhase = 'idle';
  @Prop compact: boolean = false;
  @Prop showStopButton: boolean = false;
  @Prop stopEnabled: boolean = true;
  onCancel: () => void = () => {};
  onConfirm: () => void = () => {};
  onSkipPostProcessing: () => void = () => {};
  onStop: () => void = () => {};

  // Isolated inside ComposerVoiceBar so 80ms metering and 1s transcribing ticks never re-render Index.ets.
  @State private waveformLevels: number[] = createSilentWaveform();
  @State private elapsedSeconds: number = 0;
  @State private transcribingElapsedSeconds: number = 0;
  private unsubscribeWaveform: (() => void) | undefined = undefined;
  private unsubscribeElapsed: (() => void) | undefined = undefined;
  private unsubscribeTranscribingElapsed: (() => void) | undefined = undefined;

  aboutToAppear(): void {
    const snap = voiceSession.getSnapshot();
    this.waveformLevels = voiceSession.getWaveformLevels().slice();
    this.elapsedSeconds = snap.elapsedSeconds;
    this.transcribingElapsedSeconds = snap.transcribingElapsedSeconds;
    this.unsubscribeWaveform = voiceSession.subscribeWaveform((levels: number[]): void => {
      this.waveformLevels = levels.slice();
    });
    this.unsubscribeElapsed = voiceSession.subscribeElapsed((seconds: number): void => {
      this.elapsedSeconds = seconds;
    });
    this.unsubscribeTranscribingElapsed = voiceSession.subscribeTranscribingElapsed((seconds: number): void => {
      this.transcribingElapsedSeconds = seconds;
    });
  }

  aboutToDisappear(): void {
    if (this.unsubscribeWaveform) {
      this.unsubscribeWaveform();
      this.unsubscribeWaveform = undefined;
    }
    if (this.unsubscribeElapsed) {
      this.unsubscribeElapsed();
      this.unsubscribeElapsed = undefined;
    }
    if (this.unsubscribeTranscribingElapsed) {
      this.unsubscribeTranscribingElapsed();
      this.unsubscribeTranscribingElapsed = undefined;
    }
  }

  private levelAt(slot: number): number {
    const index = VOICE_WAVEFORM_SAMPLE_COUNT - WAVEFORM_BAR_COUNT + slot;
    if (index < 0 || index >= this.waveformLevels.length) return 0;
    return this.waveformLevels[index] || 0;
  }

  private barHeight(slot: number): number {
    return WAVEFORM_MIN_HEIGHT_VP + this.levelAt(slot) * WAVEFORM_MAX_DELTA_VP;
  }

  private barOpacity(slot: number): number {
    return 0.25 + this.levelAt(slot) * 0.75;
  }

  private presentation(): VoiceComposerPresentation {
    return resolveVoiceComposerPresentation(
      { phase: this.phase, error: null, errorAction: null },
      this.elapsedSeconds,
      this.transcribingElapsedSeconds
    );
  }

  build() {
    Row({ space: Space.xs }) {
      Button({ type: ButtonType.Circle, stateEffect: true }) {
        Image($r('app.media.ui_close'))
          .width(17)
          .height(17)
          .objectFit(ImageFit.Contain)
          .accessibilityLevel('no')
      }
      .width(38)
      .height(38)
      .flexShrink(0)
      .backgroundColor(Color.Transparent)
      .accessibilityText('取消语音输入')
      .onClick(() => this.onCancel())

      if (this.phase === 'recording') {
        Row({ space: Space.xs }) {
          Row() {
            ForEach(WAVEFORM_SLOTS, (slot: number) => {
              Column()
                .width(2.5)
                .height(this.barHeight(slot))
                .borderRadius(Radius.full)
                .backgroundColor($r('app.color.ink'))
                .opacity(this.barOpacity(slot))
            }, (slot: number) => String(slot))
          }
          .layoutWeight(1)
          .height(26)
          .justifyContent(FlexAlign.SpaceBetween)
          .alignItems(VerticalAlign.Center)
          .constraintSize({ minWidth: 48 })
          .clip(true)
          .accessibilityLevel('no')

          Text(formatVoiceElapsed(this.elapsedSeconds))
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.muted'))
            .fontFeature('"tnum" 1')
            .maxLines(1)
            .flexShrink(0)
        }
        .layoutWeight(1)
        .constraintSize({ minWidth: 0 })
        .alignItems(VerticalAlign.Center)
        .padding({ left: Space.xxs, right: Space.xxs })
        .accessibilityGroup(true)
        .accessibilityText(this.presentation().statusLabel || '正在聆听')
      } else {
        Row({ space: Space.xs }) {
          Text(this.presentation().statusLabel || (this.phase === 'preparing' ? '正在准备…' : '正在整理文字…'))
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.phase === 'post_processing') {
            Button({ type: ButtonType.Capsule, stateEffect: true }) {
              Text('跳过')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.primary_text'))
                .maxLines(1)
            }
            .height(26)
            .padding({ left: 10, right: 10 })
            .flexShrink(0)
            .backgroundColor($r('app.color.card'))
            .border({ width: Sizes.hairline, color: $r('app.color.border') })
            .accessibilityText('跳过润色并填入原文')
            .onClick(() => this.onSkipPostProcessing())
          }
        }
        .layoutWeight(1)
        .constraintSize({ minWidth: 0 })
        .justifyContent(FlexAlign.Center)
        .alignItems(VerticalAlign.Center)
      }

      Button({ type: ButtonType.Circle, stateEffect: true }) {
        if (this.presentation().confirmationEnabled) {
          Text('✓')
            .fontSize(16)
            .fontWeight(Weight.bold)
            .fontColor($r('app.color.on_primary_fill'))
            .accessibilityLevel('no')
        } else {
          LoadingProgress()
            .width(16)
            .height(16)
            .color($r('app.color.muted'))
            .accessibilityLevel('no')
        }
      }
      .width(36)
      .height(36)
      .flexShrink(0)
      .backgroundColor(this.presentation().confirmationEnabled
        ? $r('app.color.primary')
        : $r('app.color.tab_bar_active'))
      .enabled(this.presentation().confirmationEnabled)
      .accessibilityText(this.presentation().confirmationEnabled
        ? '完成语音输入'
        : (this.presentation().statusLabel || '正在处理语音'))
      .onClick(() => {
        if (this.presentation().confirmationEnabled) {
          this.onConfirm();
        }
      })

      if (this.showStopButton) {
        Button({ type: ButtonType.Circle, stateEffect: true }) {
          Rect()
            .width(11)
            .height(11)
            .radius(2.5)
            .fill($r('app.color.danger'))
        }
        .width(36)
        .height(36)
        .flexShrink(0)
        .backgroundColor($r('app.color.danger_bg'))
        .border({ width: 1, color: $r('app.color.danger_border') })
        .enabled(this.stopEnabled)
        .opacity(this.stopEnabled ? 1 : Opacity.disabled)
        .accessibilityText('停止任务')
        .onClick(() => this.onStop())
      }
    }
    .width('100%')
    .height(this.compact ? 48 : 46)
    .padding({ left: 6, right: 8, top: 0, bottom: this.compact ? 0 : 2 })
    .alignItems(VerticalAlign.Center)
  }
}

@Component
export struct ComposerVoiceBanner {
  @Prop phase: VoiceInputPhase = 'idle';
  @Prop errorText: string = '';
  @Prop errorAction: VoiceInputErrorAction = null;
  @Prop preservedTranscript: string = '';
  @Prop noticeText: string = '';
  @Prop hasRetryBuffer: boolean = false;
  onDismissError: () => void = () => {};
  onDismissNotice: () => void = () => {};
  onRetry: () => void = () => {};
  onOpenSettings: () => void = () => {};
  onOpenVoiceSettings: () => void = () => {};
  onCopyPreserved: (value: string) => void = () => {};

  // Isolated inside ComposerVoiceBanner so partial speech recognition & streaming updates never re-render Index.ets.
  @State private liveTranscript: string = '';
  private unsubscribeLiveTranscript: (() => void) | undefined = undefined;

  aboutToAppear(): void {
    this.liveTranscript = voiceSession.getLiveTranscript();
    this.unsubscribeLiveTranscript = voiceSession.subscribeLiveTranscript((text: string): void => {
      this.liveTranscript = text;
    });
  }

  aboutToDisappear(): void {
    if (this.unsubscribeLiveTranscript) {
      this.unsubscribeLiveTranscript();
      this.unsubscribeLiveTranscript = undefined;
    }
  }

  private previewSlice(text: string): string {
    const clean = text.trim();
    if (clean.length <= 72) return clean;
    return '…' + clean.slice(clean.length - 70);
  }

  build() {
    if ((this.phase === 'recording' || this.phase === 'transcribing' || this.phase === 'post_processing') &&
      this.liveTranscript.trim().length > 0) {
      Row({ space: Space.xs }) {
        if (this.phase === 'recording') {
          Circle()
            .width(6)
            .height(6)
            .fill($r('app.color.danger'))
            .flexShrink(0)
            .accessibilityLevel('no')
        } else {
          LoadingProgress()
            .width(12)
            .height(12)
            .color($r('app.color.muted'))
            .flexShrink(0)
            .accessibilityLevel('no')
        }
        Text(this.previewSlice(this.liveTranscript))
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.ink'))
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
          .constraintSize({ minWidth: 0 })
      }
      .width('100%')
      .padding({ left: Space.sm + 2, right: Space.sm + 2, top: Space.xs, bottom: Space.xs })
      .alignItems(VerticalAlign.Center)
      .border({ width: { bottom: Sizes.hairline }, color: $r('app.color.separator') })
    } else if (this.phase === 'error' && this.errorText.length > 0) {
      Column({ space: Space.xxs }) {
        Row({ space: Space.xs }) {
          Text(this.errorText)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .maxLines(3)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
            .constraintSize({ minWidth: 0 })
          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Image($r('app.media.ui_close'))
              .width(13)
              .height(13)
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
        .width('100%')
        .alignItems(VerticalAlign.Center)

        if (this.errorAction === 'settings' || this.errorAction === 'voice-settings' ||
          this.errorAction === 'retry' || this.errorAction === 'copy' ||
          this.preservedTranscript.length > 0 || this.hasRetryBuffer) {
          Row({ space: Space.xs }) {
            if (this.errorAction === 'settings') {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text('打开权限设置')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.primary_text'))
                  .maxLines(1)
              }
              .height(28)
              .padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .onClick(() => this.onOpenSettings())
            }
            if (this.errorAction === 'voice-settings') {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text('语音设置')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.primary_text'))
                  .maxLines(1)
              }
              .height(28)
              .padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .onClick(() => this.onOpenVoiceSettings())
            }
            if (this.preservedTranscript.length > 0) {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text('复制文本')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.ink'))
                  .maxLines(1)
              }
              .height(28)
              .padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .onClick(() => this.onCopyPreserved(this.preservedTranscript))
            }
            if (this.errorAction === 'retry' || this.hasRetryBuffer) {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text(this.hasRetryBuffer ? '重试转写' : '重试')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.ink'))
                  .maxLines(1)
              }
              .height(28)
              .padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .onClick(() => this.onRetry())
            }
          }
          .width('100%')
        }
      }
      .width('100%')
      .padding({ left: Space.sm + 2, right: Space.xs, top: Space.xs, bottom: Space.xs })
      .backgroundColor($r('app.color.danger_bg'))
      .border({ width: { bottom: Sizes.hairline }, color: $r('app.color.danger_border') })
    } else if (this.phase !== 'recording' && this.phase !== 'transcribing' &&
      this.phase !== 'post_processing' && this.noticeText.length > 0) {
      Row({ space: Space.xs }) {
        Text(this.noticeText)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
          .constraintSize({ minWidth: 0 })
        Button({ type: ButtonType.Circle, stateEffect: true }) {
          Image($r('app.media.ui_close'))
            .width(12)
            .height(12)
            .objectFit(ImageFit.Contain)
            .accessibilityLevel('no')
        }
        .width(26)
        .height(26)
        .flexShrink(0)
        .backgroundColor(Color.Transparent)
        .accessibilityText('关闭语音提示')
        .onClick(() => this.onDismissNotice())
      }
      .width('100%')
      .padding({ left: Space.sm + 2, right: Space.xs, top: Space.xxs + 2, bottom: Space.xxs + 2 })
      .backgroundColor($r('app.color.card'))
      .border({ width: { bottom: Sizes.hairline }, color: $r('app.color.separator') })
      .alignItems(VerticalAlign.Center)
    }
  }
}
