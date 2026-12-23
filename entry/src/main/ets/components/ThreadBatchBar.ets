import { FontSize, LineHeight, Opacity, Radius, Space, Weight } from '../common/Theme';

export type ThreadBatchActionKind = 'settle' | 'archive' | 'snooze' | 'group';

/**
 * Self-contained multi-select batch triage bar mounted inside ThreadList.
 * Keeps its own in-flight `busy` guard so rapid taps cannot double-dispatch batch commands,
 * requiring ZERO new root `@State` variables in Index.ets.
 * Strictly API 20-safe (uses rounded `Row()` indicators only).
 */
@Component
export struct ThreadBatchBar {
  @Prop selectedCount: number = 0;
  @Prop totalCount: number = 0;
  @Prop canSettle: boolean = true;
  @Prop canArchive: boolean = true;
  @Prop canSnooze: boolean = true;
  @Prop canGroup: boolean = true;
  @State private busy: boolean = false;
  @State private activeAction: string = '';
  onSelectAll: () => void = () => {};
  onClear: () => void = () => {};
  onExit: () => void = () => {};
  onSettle: () => void | Promise<void> = () => {};
  onArchive: () => void | Promise<void> = () => {};
  onSnooze: () => void | Promise<void> = () => {};
  onGroup: () => void | Promise<void> = () => {};

  private isAllSelected(): boolean {
    return this.totalCount > 0 && this.selectedCount >= this.totalCount;
  }

  private actionEnabled(kind: ThreadBatchActionKind): boolean {
    if (this.busy || this.selectedCount <= 0) return false;
    if (kind === 'settle') return this.canSettle;
    if (kind === 'archive') return this.canArchive;
    if (kind === 'snooze') return this.canSnooze;
    return this.canGroup;
  }

  private async dispatchAction(kind: ThreadBatchActionKind): Promise<boolean> {
    if (!this.actionEnabled(kind)) return false;
    this.busy = true;
    this.activeAction = kind;
    try {
      if (kind === 'settle') {
        await this.onSettle();
      } else if (kind === 'archive') {
        await this.onArchive();
      } else if (kind === 'snooze') {
        await this.onSnooze();
      } else {
        await this.onGroup();
      }
      return true;
    } catch (_) {
      return false;
    } finally {
      this.busy = false;
      this.activeAction = '';
    }
  }

  build() {
    Column({ space: Space.xs }) {
      Row({ space: Space.xs }) {
        Row()
          .width(8)
          .height(8)
          .borderRadius(Radius.full)
          .backgroundColor($r('app.color.primary'))
          .flexShrink(0)
          .accessibilityLevel('no')
        Text('已选 ' + this.selectedCount + ' 项')
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontWeight(Weight.semibold)
          .fontColor($r('app.color.ink'))
          .maxLines(1)
          .flexShrink(1)
        Blank()
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text(this.isAllSelected() ? '取消全选' : '全选')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.primary_text'))
            .maxLines(1)
        }
        .constraintSize({ minHeight: 32 })
        .padding({ left: Space.xs, right: Space.xs })
        .backgroundColor(Color.Transparent)
        .enabled(!this.busy && this.totalCount > 0)
        .opacity(this.busy || this.totalCount === 0 ? Opacity.disabled : 1)
        .accessibilityText(this.isAllSelected() ? '取消全选会话' : '全选可见会话')
        .onClick(() => {
          if (!this.busy && this.totalCount > 0) this.onSelectAll();
        })
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text('清空')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
        }
        .constraintSize({ minHeight: 32 })
        .padding({ left: Space.xs, right: Space.xs })
        .backgroundColor(Color.Transparent)
        .enabled(!this.busy && this.selectedCount > 0)
        .opacity(this.busy || this.selectedCount <= 0 ? Opacity.disabled : 1)
        .accessibilityText('清空已选会话')
        .onClick(() => {
          if (!this.busy && this.selectedCount > 0) this.onClear();
        })
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text('完成')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.semibold)
            .fontColor($r('app.color.ink'))
            .maxLines(1)
        }
        .constraintSize({ minHeight: 32 })
        .padding({ left: Space.xs, right: Space.xs })
        .borderRadius(Radius.badge)
        .backgroundColor($r('app.color.control'))
        .enabled(!this.busy)
        .opacity(this.busy ? Opacity.disabled : 1)
        .accessibilityText('退出批量选择')
        .onClick(() => {
          if (!this.busy) this.onExit();
        })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Row({ space: Space.xs }) {
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Row({ space: 4 }) {
            if (this.busy && this.activeAction === 'settle') {
              LoadingProgress().width(13).height(13).color($r('app.color.on_prominent'))
            }
            Text('置为已处理')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.on_prominent'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)
        }
        .layoutWeight(1)
        .constraintSize({ minHeight: 36 })
        .padding({ left: 6, right: 6 })
        .borderRadius(Radius.button)
        .backgroundColor($r('app.color.prominent'))
        .enabled(this.actionEnabled('settle'))
        .opacity(this.actionEnabled('settle') ? 1 : Opacity.disabled)
        .accessibilityText('批量置为已处理')
        .onClick(() => { void this.dispatchAction('settle'); })

        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Row({ space: 4 }) {
            if (this.busy && this.activeAction === 'archive') {
              LoadingProgress().width(13).height(13).color($r('app.color.ink'))
            }
            Text('归档')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.ink'))
              .maxLines(1)
          }
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)
        }
        .layoutWeight(1)
        .constraintSize({ minHeight: 36 })
        .padding({ left: 6, right: 6 })
        .borderRadius(Radius.button)
        .backgroundColor($r('app.color.control'))
        .enabled(this.actionEnabled('archive'))
        .opacity(this.actionEnabled('archive') ? 1 : Opacity.disabled)
        .accessibilityText('批量归档')
        .onClick(() => { void this.dispatchAction('archive'); })

        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Row({ space: 4 }) {
            if (this.busy && this.activeAction === 'snooze') {
              LoadingProgress().width(13).height(13).color($r('app.color.warning'))
            }
            Text('延后')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.warning'))
              .maxLines(1)
          }
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)
        }
        .layoutWeight(1)
        .constraintSize({ minHeight: 36 })
        .padding({ left: 6, right: 6 })
        .borderRadius(Radius.button)
        .backgroundColor($r('app.color.warning_bg'))
        .enabled(this.actionEnabled('snooze'))
        .opacity(this.actionEnabled('snooze') ? 1 : Opacity.disabled)
        .accessibilityText('批量延后')
        .onClick(() => { void this.dispatchAction('snooze'); })

        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Row({ space: 4 }) {
            if (this.busy && this.activeAction === 'group') {
              LoadingProgress().width(13).height(13).color($r('app.color.info'))
            }
            Text('分组')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.info'))
              .maxLines(1)
          }
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)
        }
        .layoutWeight(1)
        .constraintSize({ minHeight: 36 })
        .padding({ left: 6, right: 6 })
        .borderRadius(Radius.button)
        .backgroundColor($r('app.color.info_bg'))
        .enabled(this.actionEnabled('group'))
        .opacity(this.actionEnabled('group') ? 1 : Opacity.disabled)
        .accessibilityText('批量分组')
        .onClick(() => { void this.dispatchAction('group'); })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
    .backgroundColor($r('app.color.card'))
    .border({ width: 1, color: $r('app.color.border') })
    .borderRadius(Radius.card)
    .id('thread-batch-bar')
  }
}
