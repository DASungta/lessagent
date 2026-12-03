import { pasteboard } from '@kit.BasicServicesKit';
import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { StatusBadge } from './ui/StatusBadge';
import { FontSize, LineHeight, Sizes, Space, Weight } from '../common/Theme';
import {
  localNotificationPermission,
  localNotificationsEnabled,
  requestSystemNotificationPermission,
  setLocalNotificationsEnabled
} from '../services/LocalNotifications';
import { acceptPushKitConsent, isPushConsentAccepted } from '../services/PrivacyConsent';
import {
  acknowledgePushTokenChanged,
  getCurrentPushToken,
  onPrivacyConsentAcceptedForPush,
  refreshPushToken
} from '../services/PushRegistration';

@Component
export struct NotificationSettingsPanel {
  onBack: () => void = () => {};
  @State notificationsEnabled: boolean = localNotificationsEnabled();
  @State pushConsented: boolean = isPushConsentAccepted();
  @State busy: boolean = false;
  @State pushBusy: boolean = false;
  @State permissionBusy: boolean = false;
  @State error: string = '';
  @State pushFeedback: string = '';
  @State permission: string = '正在读取';
  @StorageLink('t3LocalNotificationStatus') status: string = '尚未观察到通知事件';
  @StorageLink('t3LocalNotificationPublishedAt') publishedAt: string = '';
  @StorageLink('t3NotificationTapStatus') tapStatus: string = '尚未收到通知点击';
  @StorageLink('t3PushState') pushState: string = 'idle';
  @StorageLink('t3PushStatus') pushStatus: string = '等待初始化';
  @StorageLink('t3PushError') pushError: string = '';
  @StorageLink('t3PushTokenMasked') pushTokenMasked: string = '';
  @StorageLink('t3PushTokenChanged') pushTokenChanged: boolean = false;
  @StorageLink('t3PushUpdatedAt') pushUpdatedAt: string = '';
  @StorageLink('t3PushLastForegroundFallback') pushFallbackStatus: string = '';

  aboutToAppear(): void {
    this.pushConsented = isPushConsentAccepted();
    void this.refreshPermission();
  }

  private async refreshPermission(): Promise<void> {
    try { this.permission = await localNotificationPermission() ? '允许' : '未允许'; }
    catch (_) { this.permission = '读取失败'; }
  }

  private async toggle(): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.error = '';
    try { await setLocalNotificationsEnabled(!this.notificationsEnabled); }
    catch (_) { this.error = '无法更新通知设置，请检查系统权限后重试'; }
    finally { this.notificationsEnabled = localNotificationsEnabled(); this.busy = false; void this.refreshPermission(); }
  }

  private async grantSystemPermission(): Promise<void> {
    if (this.permissionBusy) return;
    this.permissionBusy = true;
    this.pushFeedback = '';
    try {
      const granted = await requestSystemNotificationPermission();
      this.permission = granted ? '允许' : '未允许';
      this.pushFeedback = granted ? '系统通知权限已开启' : '系统尚未允许通知，请在系统设置中为简码开启通知';
    } catch (_) {
      this.pushFeedback = '请求系统通知权限失败，请在系统设置中手动开启';
      void this.refreshPermission();
    } finally {
      this.permissionBusy = false;
    }
  }

  private async confirmPushConsent(): Promise<void> {
    if (this.pushBusy) return;
    this.pushBusy = true;
    this.pushFeedback = '';
    try {
      acceptPushKitConsent();
      this.pushConsented = isPushConsentAccepted();
      this.pushFeedback = '已同意 Push Kit 推送令牌说明，正在获取推送令牌…';
      const token = await onPrivacyConsentAcceptedForPush();
      this.pushFeedback = token ? '已同意并成功获取推送令牌' : '';
    } catch (_) {
      this.pushFeedback = '保存推送同意状态失败，请重试';
    } finally {
      this.pushBusy = false;
    }
  }

  private pushBadgeText(): string {
    if (!this.pushConsented || this.pushState === 'pending_consent') return '待确认隐私';
    if (this.pushState === 'ready') return this.pushTokenChanged ? '令牌已变更' : '已就绪';
    if (this.pushState === 'loading') return '获取中';
    if (this.pushState === 'error') return '异常降级';
    return '未初始化';
  }

  private pushBadgeTone(): 'success' | 'warning' | 'danger' | 'neutral' {
    if (!this.pushConsented || this.pushState === 'pending_consent') return 'warning';
    if (this.pushState === 'ready') return this.pushTokenChanged ? 'warning' : 'success';
    if (this.pushState === 'error') return 'danger';
    if (this.pushState === 'loading') return 'warning';
    return 'neutral';
  }

  private async copyToken(): Promise<void> {
    const token = getCurrentPushToken();
    if (!token) {
      this.pushFeedback = '尚未获取到可用推送令牌，请先点击“刷新推送令牌”';
      return;
    }
    try {
      await pasteboard.getSystemPasteboard().setData(
        pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, token)
      );
      await acknowledgePushTokenChanged(token);
      this.pushFeedback = '已复制完整推送令牌到剪贴板，请粘贴到 harmony-push-bridge 配置中';
    } catch (_) {
      this.pushFeedback = '复制失败，请稍后重试';
    }
  }

  private async handleRefreshPushToken(): Promise<void> {
    if (this.pushBusy) return;
    this.pushBusy = true;
    this.pushFeedback = '';
    try {
      const token = await refreshPushToken(false);
      this.pushFeedback = token ? '推送令牌已刷新' : '';
    } catch (err) {
      this.pushFeedback = (err as Error).message || '无法刷新推送令牌';
    } finally {
      this.pushBusy = false;
    }
  }

  build() {
    Column({ space: 0 }) {
      TopBar({ title: '任务通知', showBack: true, backLabel: '返回设置', onBack: () => this.onBack() })
      Scroll() {
        Column({ space: 0 }) {
          GroupCard({
            title: '前台在线本地提醒',
            footnote: '此开关仅控制 App 前台在线时的本地提醒（覆盖全环境会话的等待审批、等待输入、完成与失败事件，完成事件经 5 秒确认防抖）。后台华为 Push Kit 推送的事件过滤由自建 harmony-push-bridge 配置控制。'
          }) {
            FormRow({
              kind: 'switch',
              label: '启用在线任务通知',
              checked: this.notificationsEnabled,
              disabled: this.busy,
              isFirst: true,
              onToggle: () => { void this.toggle(); }
            })
          }
          if (this.error) {
            Text(this.error)
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          GroupCard({
            title: '华为 Push Kit 后台推送',
            footnote: '推送令牌仅保存在本机并脱敏展示，不会自动回传开发者服务器。复制令牌配置到 harmony-push-bridge 并开启系统通知权限后，即可在 App 后台或关闭时收到任务提醒。'
          }) {
            Row({ space: Space.sm }) {
              Text('Push Kit 状态')
                .fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular)
                .fontColor($r('app.color.ink')).layoutWeight(1)
              StatusBadge({
                text: this.pushBadgeText(),
                tone: this.pushBadgeTone()
              })
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
            .constraintSize({ minHeight: Sizes.formRowMin })
            .alignItems(VerticalAlign.Center)
            Row({ space: Space.sm }) {
              Text('系统通知权限')
                .fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular)
                .fontColor($r('app.color.ink')).layoutWeight(1)
              StatusBadge({
                text: this.permission,
                tone: this.permission === '允许' ? 'success' : this.permission === '读取失败' ? 'danger' : 'warning'
              })
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
            .constraintSize({ minHeight: Sizes.formRowMin })
            .alignItems(VerticalAlign.Center)
            FormRow({ kind: 'multiline', label: '注册状态', value: this.pushStatus, valueMuted: true })
            FormRow({
              kind: 'multiline',
              label: '推送令牌',
              value: this.pushTokenMasked || '尚未获取',
              valueMuted: true
            })
            if (this.pushUpdatedAt) {
              FormRow({ kind: 'value', label: '最近获取', value: this.pushUpdatedAt, valueMuted: true, chevron: false })
            }
            if (this.pushFallbackStatus) {
              FormRow({ kind: 'multiline', label: '前台兜底', value: this.pushFallbackStatus, valueMuted: true })
            }
          }
          if (!this.pushConsented) {
            Text('升级版本新增了华为 Push Kit 推送令牌能力（仅存本机并用于自建桥接服务，不上传开发者服务器）。请确认同意后再获取推送令牌。')
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.warning'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
            Column() {
              AppButton({
                label: '同意并启用 Push Kit 推送令牌',
                kind: 'primary',
                fill: true,
                loading: this.pushBusy,
                onTap: () => { void this.confirmPushConsent(); }
              })
            }.width('100%').padding({ top: Space.sm })
          }
          if (this.permission !== '允许') {
            Column() {
              AppButton({
                label: this.permissionBusy ? '正在请求系统权限…' : '开启系统通知权限',
                kind: 'secondary',
                fill: true,
                loading: this.permissionBusy,
                onTap: () => { void this.grantSystemPermission(); }
              })
            }.width('100%').padding({ top: Space.sm })
          }
          if (this.pushTokenChanged) {
            Text('检测到设备推送令牌已变更，请点击下方“一键复制令牌”并更新到 harmony-push-bridge 配置中。')
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.warning'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.pushError) {
            Text(this.pushError)
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.pushFeedback) {
            Text(this.pushFeedback)
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.muted'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.pushConsented) {
            Row({ space: Space.xs }) {
              Column() {
                AppButton({
                  label: '一键复制令牌',
                  kind: 'primary',
                  fill: true,
                  disabled: !this.pushTokenMasked || this.pushBusy,
                  onTap: () => { void this.copyToken(); }
                })
              }.layoutWeight(1)
              Column() {
                AppButton({
                  label: this.pushBusy ? '正在刷新…' : '刷新推送令牌',
                  kind: 'secondary',
                  fill: true,
                  loading: this.pushBusy,
                  onTap: () => { void this.handleRefreshPushToken(); }
                })
              }.layoutWeight(1)
            }.width('100%').padding({ top: Space.sm })
          }
          GroupCard({
            title: '通知状态',
            footnote: '通知仅显示通用状态，不包含对话内容、错误详情或项目路径。后台离线推送依赖华为 Push Kit 与自建 harmony-push-bridge；前台在线状态变化由本地通知内核实时提醒。'
          }) {
            FormRow({ kind: 'multiline', label: '运行状态', value: this.status, valueMuted: true, isFirst: true })
            if (this.publishedAt) {
              FormRow({ kind: 'value', label: '最近系统接受', value: this.publishedAt, valueMuted: true, chevron: false })
            }
            FormRow({ kind: 'multiline', label: '通知点击', value: this.tapStatus, valueMuted: true })
          }
          Column() {
            AppButton({
              label: this.busy ? '正在更新…' : this.notificationsEnabled ? '关闭在线任务通知' : '启用在线任务通知',
              kind: this.notificationsEnabled ? 'secondary' : 'primary',
              fill: true,
              loading: this.busy,
              onTap: () => { void this.toggle(); }
            })
          }.width('100%').padding({ top: Space.md })
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
