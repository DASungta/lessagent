import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import { formatReadAloudSpeed } from '../protocol/ReadAloud';
import {
  createIdleReadAloudSnapshot,
  ReadAloudController,
  readAloudController,
  ReadAloudSnapshot
} from '../services/ReadAloudController';

function formatReadAloudClock(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const min = Math.floor(safe / 60);
  const sec = safe % 60;
  return String(min) + ':' + (sec < 10 ? '0' + String(sec) : String(sec));
}

@Component
export struct ReadAloudBar {
  controller: ReadAloudController = readAloudController;
  onSpeedChange: (speed: number) => void = () => {};

  @State private snapshot: ReadAloudSnapshot = createIdleReadAloudSnapshot();
  private unsubscribe: (() => void) | undefined = undefined;

  aboutToAppear(): void {
    this.snapshot = this.controller.getSnapshot();
    this.unsubscribe = this.controller.subscribe((next: ReadAloudSnapshot): void => {
      this.snapshot = next;
    });
  }

  aboutToDisappear(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = undefined;
    }
  }

  private statusLabel(): string {
    if (this.snapshot.phase === 'loading') {
      return '准备朗读...';
    }
    if (this.snapshot.phase === 'error') {
      return this.snapshot.error || '朗读失败';
    }
    const base = this.snapshot.phase === 'paused' ? '已暂停' : '朗读中';
    if (this.snapshot.tier === 'system' && this.snapshot.sentenceCount > 1) {
      return base + ' · ' + String(this.snapshot.sentenceIndex + 1) + '/' + String(this.snapshot.sentenceCount);
    }
    if (this.snapshot.durationSeconds > 0) {
      return base + ' · ' + formatReadAloudClock(this.snapshot.elapsedSeconds) + ' / ' +
        formatReadAloudClock(this.snapshot.durationSeconds);
    }
    return base;
  }

  private previewText(): string {
    const clean = this.snapshot.activeText.replace(/\s+/g, ' ').trim();
    if (clean.length <= 80) return clean;
    return clean.slice(0, 78) + '…';
  }

  private canGoPrev(): boolean {
    return this.snapshot.tier === 'system' && this.snapshot.sentenceIndex > 0;
  }

  private canGoNext(): boolean {
    return this.snapshot.tier === 'system' &&
      this.snapshot.sentenceCount > 0 &&
      this.snapshot.sentenceIndex < this.snapshot.sentenceCount - 1;
  }

  build() {
    if (this.snapshot.phase !== 'idle') {
      Row({ space: Space.xs }) {
        Column({ space: 2 }) {
          Row({ space: 6 }) {
            if (this.snapshot.phase === 'loading') {
              LoadingProgress()
                .width(14)
                .height(14)
                .color($r('app.color.primary'))
                .flexShrink(0)
                .accessibilityLevel('no')
            } else if (this.snapshot.phase === 'playing') {
              Row()
                .width(7)
                .height(7)
                .borderRadius(4)
                .backgroundColor($r('app.color.primary'))
                .flexShrink(0)
                .accessibilityLevel('no')
            } else if (this.snapshot.phase === 'paused') {
              Row()
                .width(7)
                .height(7)
                .borderRadius(4)
                .backgroundColor($r('app.color.muted'))
                .flexShrink(0)
                .accessibilityLevel('no')
            }

            Text(this.statusLabel())
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor(this.snapshot.phase === 'error' ? $r('app.color.danger') : $r('app.color.ink'))
              .maxLines(this.snapshot.phase === 'error' ? 2 : 1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
              .constraintSize({ minWidth: 0 })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          if (this.snapshot.phase !== 'error' && this.previewText().length > 0) {
            Text(this.previewText())
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          }
        }
        .layoutWeight(1)
        .constraintSize({ minWidth: 0 })
        .alignItems(HorizontalAlign.Start)

        Row({ space: Space.xxs }) {
          if (this.snapshot.tier === 'system' && this.snapshot.sentenceCount > 1 && this.snapshot.phase !== 'error') {
            Button({ type: ButtonType.Circle, stateEffect: true }) {
              Text('‹')
                .fontSize(16)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
                .accessibilityLevel('no')
            }
            .width(30)
            .height(30)
            .flexShrink(0)
            .backgroundColor($r('app.color.control'))
            .enabled(this.canGoPrev())
            .opacity(this.canGoPrev() ? 1 : Opacity.disabled)
            .accessibilityText('上一句')
            .onClick(() => {
              this.controller.prevSentence();
            })

            Button({ type: ButtonType.Circle, stateEffect: true }) {
              Text('›')
                .fontSize(16)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
                .accessibilityLevel('no')
            }
            .width(30)
            .height(30)
            .flexShrink(0)
            .backgroundColor($r('app.color.control'))
            .enabled(this.canGoNext())
            .opacity(this.canGoNext() ? 1 : Opacity.disabled)
            .accessibilityText('下一句')
            .onClick(() => {
              this.controller.nextSentence();
            })
          }

          if (this.snapshot.phase === 'playing' || this.snapshot.phase === 'paused') {
            Button({ type: ButtonType.Capsule, stateEffect: true }) {
              Text(this.snapshot.phase === 'playing' ? '暂停' : '继续')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.on_primary_fill'))
                .maxLines(1)
            }
            .height(28)
            .padding({ left: 10, right: 10 })
            .flexShrink(0)
            .backgroundColor($r('app.color.primary'))
            .accessibilityText(this.snapshot.phase === 'playing' ? '暂停朗读' : '继续朗读')
            .onClick(() => {
              this.controller.togglePlayPause();
            })
          }

          if (this.snapshot.phase !== 'error') {
            Button({ type: ButtonType.Capsule, stateEffect: true }) {
              Text(formatReadAloudSpeed(this.snapshot.speed))
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.ink'))
                .fontFeature('"tnum" 1')
                .maxLines(1)
            }
            .height(28)
            .padding({ left: 8, right: 8 })
            .flexShrink(0)
            .backgroundColor($r('app.color.control'))
            .border({ width: Sizes.hairline, color: $r('app.color.border') })
            .accessibilityText('切换朗读倍速')
            .onClick(() => {
              const nextSpeed = this.controller.cycleSpeed();
              this.onSpeedChange(nextSpeed);
            })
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
          .accessibilityText('停止朗读')
          .onClick(() => {
            this.controller.stop();
          })
        }
        .flexShrink(0)
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .padding({ left: Space.sm, right: Space.xs, top: Space.xs, bottom: Space.xs })
      .backgroundColor(this.snapshot.phase === 'error' ? $r('app.color.danger_bg') : $r('app.color.card'))
      .border({
        width: Sizes.hairline,
        color: this.snapshot.phase === 'error' ? $r('app.color.danger_border') : $r('app.color.border')
      })
      .borderRadius(Radius.card)
      .alignItems(VerticalAlign.Center)
    }
  }
}
