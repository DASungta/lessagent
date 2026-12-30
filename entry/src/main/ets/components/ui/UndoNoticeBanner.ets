import { FontSize, LineHeight, Radius, Space, Weight } from '../../common/Theme';

/**
 * 底部浮动撤销提示胶囊（Settle / 暂缓 / 取消固定）：
 * 通过外层容器 padding 控制左右留白，避免 ArkUI 中 width('100%') + margin 溢出贴边，
 * 并使用显式字号与矢量关闭图标避免默认 Button 样式挤压裁切。
 */
@Component
export struct UndoNoticeBanner {
  @Prop label: string = '';
  @Prop leftInsetVp: number = Space.md;
  @Prop rightInsetVp: number = Space.md;
  @Prop bottomInsetVp: number = 0;
  @Prop fixedWidthVp: number = 0;
  @Prop maxWidthVp: number = 0;
  @Prop alignStart: boolean = false;
  onUndo: () => void = () => {};
  onDismiss: () => void = () => {};

  build() {
    Row() {
      Row({ space: Space.xs }) {
        Image($r('app.media.status_settled'))
          .width(18)
          .height(18)
          .objectFit(ImageFit.Contain)
          .draggable(false)
          .flexShrink(0)
          .accessibilityLevel('no')

        Text(this.label)
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontWeight(Weight.medium)
          .fontColor($r('app.color.ink'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
          .constraintSize({ minWidth: 0 })

        Button({ type: ButtonType.Capsule, stateEffect: true }) {
          Text('撤销')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontWeight(Weight.semibold)
            .fontColor($r('app.color.ink'))
            .maxLines(1)
        }
        .constraintSize({ minHeight: 32 })
        .padding({ left: Space.sm, right: Space.sm })
        .backgroundColor($r('app.color.control'))
        .flexShrink(0)
        .accessibilityText('撤销操作')
        .onClick(() => this.onUndo())

        Button({ type: ButtonType.Circle, stateEffect: true }) {
          Image($r('app.media.ui_close'))
            .width(14)
            .height(14)
            .objectFit(ImageFit.Contain)
            .draggable(false)
            .opacity(0.65)
            .accessibilityLevel('no')
        }
        .width(32)
        .height(32)
        .backgroundColor(Color.Transparent)
        .flexShrink(0)
        .accessibilityText('关闭撤销提示')
        .onClick(() => this.onDismiss())
      }
      .width(this.fixedWidthVp > 0 ? this.fixedWidthVp : '100%')
      .constraintSize({
        minHeight: 46,
        maxWidth: this.maxWidthVp > 0 ? this.maxWidthVp : '100%'
      })
      .padding({ left: 14, right: 7, top: 7, bottom: 7 })
      .alignItems(VerticalAlign.Center)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.full)
      .border({ width: 0.5, color: $r('app.color.border') })
      .shadow({ radius: 14, color: '#24000000', offsetX: 0, offsetY: 3 })
      .hitTestBehavior(HitTestMode.Default)
      .onClick(() => {})
    }
    .width('100%')
    .padding({ left: this.leftInsetVp, right: this.rightInsetVp, bottom: this.bottomInsetVp })
    .justifyContent(this.alignStart ? FlexAlign.Start : FlexAlign.Center)
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
