import { Sizes, Space } from '../../common/Theme';
import { HomeTab } from './HomeBottomBar';

@Component
struct NavRailTabButton {
  icon: Resource = $r('app.media.ui_tab_chats');
  @Prop label: string = '';
  @Prop selected: boolean = false;
  @Prop badgeCount: number = 0;
  @Prop buttonSize: number = 40;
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
          .width(20)
          .height(20)
          .objectFit(ImageFit.Contain)
          .draggable(false)
          .opacity(this.selected ? 1 : 0.65)
          .accessibilityLevel('no')
        if (this.normalizedBadgeCount() > 0) {
          Circle()
            .width(8)
            .height(8)
            .fill($r('app.color.warning'))
            .stroke(this.selected ? $r('app.color.tab_bar_active') : $r('app.color.shell'))
            .strokeWidth(1.5)
            .offset({ x: 9, y: -8 })
            .accessibilityLevel('no')
        }
      }
      .width(26)
      .height(26)
    }
    .width(this.buttonSize)
    .height(this.buttonSize)
    .borderRadius(12)
    .backgroundColor(this.selected ? $r('app.color.tab_bar_active') : Color.Transparent)
    .accessibilityText(this.accessibilityLabel())
    .onClick(() => this.onTap())
  }
}

/**
 * 横屏 / 宽屏双栏模式的左侧窄导航栏。
 * 承载侧边栏折叠、五个一级工作区标签、快捷横竖屏切换（长按可选锁定模式）与新建任务按钮。
 */
@Component
export struct WorkspaceNavRail {
  @Prop railWidth: number = 52;
  @Prop compactHeight: boolean = false;
  @Prop activeTab: HomeTab = 'sessions';
  @Prop workflowsBadgeCount: number = 0;
  @Prop showSidebarToggle: boolean = true;
  @Prop sidebarOpen: boolean = true;
  @Prop displayOrientation: string = 'auto';
  @Prop quickOrientationOverride: string = '';
  @Prop isLandscape: boolean = true;
  onSelectTab: (tab: HomeTab) => void = () => {};
  onToggleSidebar: () => void = () => {};
  onToggleOrientation: () => void = () => {};
  onSelectOrientationMode: (mode: string) => void = () => {};
  onNewTask: () => void = () => {};

  private itemSize(): number {
    return this.compactHeight ? 36 : 42;
  }

  private hasOrientationLock(): boolean {
    return this.displayOrientation !== 'auto' || this.quickOrientationOverride !== '';
  }

  @Builder
  orientationMenu() {
    Menu() {
      MenuItem({ content: (this.displayOrientation === 'auto' && !this.quickOrientationOverride ? '✓ ' : '') + '跟随系统旋转' })
        .onClick(() => this.onSelectOrientationMode('auto'))
      MenuItem({ content: (this.displayOrientation === 'landscape' ? '✓ ' : '') + '锁定横屏' })
        .onClick(() => this.onSelectOrientationMode('landscape'))
      MenuItem({ content: (this.displayOrientation === 'portrait' ? '✓ ' : '') + '锁定竖屏' })
        .onClick(() => this.onSelectOrientationMode('portrait'))
    }
  }

  build() {
    Column({ space: this.compactHeight ? 4 : 6 }) {
      Button({ type: ButtonType.Normal, stateEffect: true }) {
        Image($r('app.media.ui_sidebar'))
          .width(19)
          .height(19)
          .objectFit(ImageFit.Contain)
          .draggable(false)
          .opacity(this.sidebarOpen ? 1 : 0.65)
          .accessibilityLevel('no')
      }
      .width(this.itemSize())
      .height(this.itemSize())
      .borderRadius(12)
      .backgroundColor(this.sidebarOpen ? $r('app.color.tab_bar_active') : Color.Transparent)
      .visibility(this.showSidebarToggle ? Visibility.Visible : Visibility.Hidden)
      .enabled(this.showSidebarToggle)
      .accessibilityLevel(this.showSidebarToggle ? 'auto' : 'no')
      .accessibilityText(this.sidebarOpen ? '折叠侧边栏' : '展开侧边栏')
      .onClick(() => {
        if (this.showSidebarToggle) this.onToggleSidebar();
      })

      Scroll() {
        Column({ space: this.compactHeight ? 3 : 5 }) {
          NavRailTabButton({
            icon: $r('app.media.ui_tab_chats'),
            label: '会话',
            selected: this.activeTab === 'sessions',
            buttonSize: this.itemSize(),
            onTap: () => this.onSelectTab('sessions')
          })
          NavRailTabButton({
            icon: $r('app.media.ui_tab_pulls'),
            label: '拉取请求',
            selected: this.activeTab === 'home-pulls',
            buttonSize: this.itemSize(),
            onTap: () => this.onSelectTab('home-pulls')
          })
          NavRailTabButton({
            icon: $r('app.media.ui_tab_workflows'),
            label: '工作流',
            selected: this.activeTab === 'workflows',
            badgeCount: this.workflowsBadgeCount,
            buttonSize: this.itemSize(),
            onTap: () => this.onSelectTab('workflows')
          })
          NavRailTabButton({
            icon: $r('app.media.ui_tab_usage'),
            label: '用量',
            selected: this.activeTab === 'usage',
            buttonSize: this.itemSize(),
            onTap: () => this.onSelectTab('usage')
          })
          NavRailTabButton({
            icon: $r('app.media.ui_tab_settings'),
            label: '设置',
            selected: this.activeTab === 'settings',
            buttonSize: this.itemSize(),
            onTap: () => this.onSelectTab('settings')
          })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Center)
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)

      Button({ type: ButtonType.Normal, stateEffect: true }) {
        Stack({ alignContent: Alignment.Center }) {
          Image($r('app.media.ui_rotate'))
            .width(19)
            .height(19)
            .objectFit(ImageFit.Contain)
            .draggable(false)
            .opacity(0.85)
            .accessibilityLevel('no')
          if (this.hasOrientationLock()) {
            Circle()
              .width(6)
              .height(6)
              .fill($r('app.color.primary'))
              .offset({ x: 9, y: -8 })
              .accessibilityLevel('no')
          }
        }
        .width(24)
        .height(24)
      }
      .width(this.itemSize())
      .height(this.itemSize())
      .borderRadius(12)
      .backgroundColor(Color.Transparent)
      .accessibilityText(this.isLandscape ? '切换竖屏，长按选择方向模式' : '切换横屏，长按选择方向模式')
      .onClick(() => this.onToggleOrientation())
      .bindContextMenu(this.orientationMenu(), ResponseType.LongPress)

      Button({ type: ButtonType.Normal, stateEffect: true }) {
        Image($r('app.media.ui_fab_compose'))
          .width(this.compactHeight ? 18 : 20)
          .height(this.compactHeight ? 18 : 20)
          .objectFit(ImageFit.Contain)
          .draggable(false)
          .accessibilityLevel('no')
      }
      .width(this.compactHeight ? 38 : 42)
      .height(this.compactHeight ? 38 : 42)
      .borderRadius(13)
      .backgroundColor($r('app.color.prominent'))
      .shadow({ radius: 8, color: '#24000000', offsetX: 0, offsetY: 2 })
      .accessibilityText('新建任务')
      .onClick(() => this.onNewTask())
    }
    .width(this.railWidth)
    .height('100%')
    .padding({ top: this.compactHeight ? Space.xs : Space.sm, bottom: this.compactHeight ? Space.xs : Space.sm })
    .backgroundColor($r('app.color.shell'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .border({ width: { right: Sizes.hairline }, color: { right: $r('app.color.border_subtle') } })
    .alignItems(HorizontalAlign.Center)
  }
}
