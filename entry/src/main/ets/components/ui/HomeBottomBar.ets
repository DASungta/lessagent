import { Sizes, Space } from '../../common/Theme';

export type HomeTab = 'sessions' | 'home-pulls' | 'workflows' | 'usage' | 'settings';

@Component
struct HomeTabButton {
  icon: Resource = $r('app.media.ui_tab_chats');
  @Prop label: string = '';
  @Prop selected: boolean = false;
  @Prop badgeCount: number = 0;
  onTap: () => void = () => {};

  private normalizedBadgeCount(): number {
    return Number.isFinite(this.badgeCount) && this.badgeCount > 0 ? Math.floor(this.badgeCount) : 0;
  }

  private accessibilityLabel(): string {
    const count = this.normalizedBadgeCount();
    const badge = count > 0 ? '，' + count + ' 项待处理' : '';
    return this.label + badge + (this.selected ? '，已选中' : '');
  }

  build() {
    Button({ type: ButtonType.Normal, stateEffect: true }) {
      Stack({ alignContent: Alignment.Center }) {
        Image(this.icon)
          .width(Sizes.icon)
          .height(Sizes.icon)
          .objectFit(ImageFit.Contain)
          .draggable(false)
          .opacity(this.selected ? 1 : 0.65)
          .accessibilityLevel('no')
        if (this.normalizedBadgeCount() > 0) {
          Circle()
            .width(8)
            .height(8)
            .fill($r('app.color.warning'))
            .stroke(this.selected ? $r('app.color.tab_bar_active') : $r('app.color.tab_bar_bg'))
            .strokeWidth(1.5)
            .offset({ x: 10, y: -9 })
            .accessibilityLevel('no')
        }
      }
      .width(Sizes.icon + 6)
      .height(Sizes.icon + 6)
    }
    .layoutWeight(1)
    .height(42)
    .borderRadius(21)
    .backgroundColor(this.selected ? $r('app.color.tab_bar_active') : Color.Transparent)
    .accessibilityText(this.accessibilityLabel())
    .onClick(() => this.onTap())
  }
}

/**
 * 首页底部悬浮五栏 + 右侧新任务按钮。
 * 左侧胶囊容器承载 5 个一级标签（会话 / 拉取请求 / 工作流 / 用量 / 设置），右侧为深色方形圆角 FAB。
 */
@Component
export struct HomeBottomBar {
  @Prop activeTab: HomeTab = 'sessions';
  @Prop workflowsBadgeCount: number = 0;
  @Prop bottomPadding: number = Space.md;
  @Prop navIndicatorBottom: number = 0;
  @Prop fadeSurface: 'screen' | 'group' = 'screen';
  onSelectTab: (tab: HomeTab) => void = () => {};
  onNewTask: () => void = () => {};

  private safeBottomExtra(): number {
    return this.navIndicatorBottom > 0 ? Math.ceil(this.navIndicatorBottom) + 8 : 0;
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      Column()
        .width('100%')
        .height(74 + this.bottomPadding + this.safeBottomExtra())
        .offset({ y: this.safeBottomExtra() })
        .linearGradient({
          direction: GradientDirection.Bottom,
          colors: this.fadeSurface === 'screen'
            ? [[$r('app.color.screen_transparent'), 0.0], [$r('app.color.screen'), 0.62], [$r('app.color.screen'), 1.0]]
            : [[$r('app.color.group_transparent'), 0.0], [$r('app.color.group'), 0.62], [$r('app.color.group'), 1.0]]
        })
        .hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no')

      Row({ space: Space.sm }) {
        Row({ space: 2 }) {
          HomeTabButton({ icon: $r('app.media.ui_tab_chats'), label: '会话',
            selected: this.activeTab === 'sessions', onTap: () => this.onSelectTab('sessions') })
          HomeTabButton({ icon: $r('app.media.ui_tab_pulls'), label: '拉取请求',
            selected: this.activeTab === 'home-pulls', onTap: () => this.onSelectTab('home-pulls') })
          HomeTabButton({ icon: $r('app.media.ui_tab_workflows'), label: '工作流',
            selected: this.activeTab === 'workflows', badgeCount: this.workflowsBadgeCount,
            onTap: () => this.onSelectTab('workflows') })
          HomeTabButton({ icon: $r('app.media.ui_tab_usage'), label: '用量',
            selected: this.activeTab === 'usage', onTap: () => this.onSelectTab('usage') })
          HomeTabButton({ icon: $r('app.media.ui_tab_settings'), label: '设置',
            selected: this.activeTab === 'settings', onTap: () => this.onSelectTab('settings') })
        }
        .layoutWeight(1)
        .height(54)
        .borderRadius(27)
        .padding({ left: 6, right: 6 })
        .backgroundColor($r('app.color.tab_bar_bg'))
        .border({ width: 0.5, color: $r('app.color.border') })
        .shadow({ radius: 16, color: '#24000000', offsetX: 0, offsetY: 4 })
        .alignItems(VerticalAlign.Center)

        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Image($r('app.media.ui_fab_compose'))
            .width(Sizes.icon)
            .height(Sizes.icon)
            .objectFit(ImageFit.Contain)
            .draggable(false)
            .accessibilityLevel('no')
        }
        .width(54)
        .height(54)
        .borderRadius(16)
        .backgroundColor($r('app.color.prominent'))
        .shadow({ radius: 14, color: '#2e000000', offsetX: 0, offsetY: 5 })
        .accessibilityText('新建任务')
        .onClick(() => this.onNewTask())
      }
      .width('100%')
      .padding({ left: Space.md, right: Space.md, bottom: this.bottomPadding, top: Space.xs })
      .alignItems(VerticalAlign.Center)
      .hitTestBehavior(HitTestMode.Transparent)
    }
    .width('100%')
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
