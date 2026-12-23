import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { AppButton } from './ui/AppButton';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  RelayHostRequestView,
  relayHostRequestStatusLabel,
  verifiedHostRequestCode
} from '../protocol/RelayHostRequests';

function statusToneFor(status: string, thumbprintVerified: boolean): BadgeTone {
  if (!thumbprintVerified) return 'danger';
  if (status === 'pending') return 'warning';
  if (status === 'approved') return 'info';
  if (status === 'linked') return 'success';
  if (status === 'rejected') return 'danger';
  return 'neutral';
}

function reportedSystemSummary(req: RelayHostRequestView): string {
  const ver = req.reported.version.startsWith('v') ? req.reported.version : 'v' + req.reported.version;
  return req.reported.platform + ' / ' + req.reported.arch + ' · ' + ver;
}

function requestRowKey(req: RelayHostRequestView): string {
  return req.requestId + ':' + req.status + ':' + (req.thumbprintVerified ? '1' : '0') + ':' +
    req.verificationCode + ':' + req.lastSeenAt + ':' + (req.decidedAt || '');
}

@Component
export struct HostRequestsPanel {
  @Prop requests: RelayHostRequestView[] = [];
  @Prop loading: boolean = false;
  @Prop error: string = '';
  @Prop backLabel: string = '返回';

  @State pendingRequestId: string = '';
  @State pendingAction: string = '';
  @State localError: string = '';
  private alive: boolean = false;

  onClose: () => void = () => {};
  onRefresh: () => Promise<void> = async () => {};
  onApprove: (request: RelayHostRequestView) => Promise<void> = async (_request: RelayHostRequestView) => {};
  onReject: (requestId: string) => Promise<void> = async (_requestId: string) => {};
  onCopy: (value: string) => void = (_value: string) => {};

  aboutToAppear(): void {
    this.alive = true;
  }

  aboutToDisappear(): void {
    this.alive = false;
  }

  private canApprove(req: RelayHostRequestView): boolean {
    if (req.status !== 'pending') return false;
    if (!req.thumbprintVerified || !req.verificationCode) return false;
    if (this.pendingRequestId.length > 0) return false;
    return verifiedHostRequestCode(req) !== null;
  }

  private canReject(req: RelayHostRequestView): boolean {
    return req.status === 'pending' || req.status === 'approved';
  }

  private async handleRefresh(): Promise<void> {
    if (this.loading || this.pendingRequestId.length > 0) return;
    this.localError = '';
    try {
      await this.onRefresh();
    } catch (err) {
      if (!this.alive) return;
      const msg = err instanceof Error ? err.message : '';
      this.localError = msg || '刷新主机请求失败，请重试';
    }
  }

  private async handleApprove(req: RelayHostRequestView): Promise<void> {
    if (!this.canApprove(req)) return;
    this.pendingRequestId = req.requestId;
    this.pendingAction = 'approve';
    this.localError = '';
    try {
      await this.onApprove(req);
    } catch (err) {
      if (!this.alive) return;
      const msg = err instanceof Error ? err.message : '';
      this.localError = msg || '批准主机请求失败，请刷新后重试';
    } finally {
      if (this.alive && this.pendingRequestId === req.requestId) {
        this.pendingRequestId = '';
        this.pendingAction = '';
      }
    }
  }

  private async handleReject(req: RelayHostRequestView): Promise<void> {
    if (!this.canReject(req) || this.pendingRequestId.length > 0) return;
    this.pendingRequestId = req.requestId;
    this.pendingAction = 'reject';
    this.localError = '';
    try {
      await this.onReject(req.requestId);
    } catch (err) {
      if (!this.alive) return;
      const msg = err instanceof Error ? err.message : '';
      this.localError = msg || '拒绝主机请求失败，请刷新后重试';
    } finally {
      if (this.alive && this.pendingRequestId === req.requestId) {
        this.pendingRequestId = '';
        this.pendingAction = '';
      }
    }
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: '主机加入请求',
        showBack: true,
        backLabel: this.backLabel,
        onBack: () => { this.onClose(); }
      }) {
        AppButton({
          label: this.loading ? '刷新中' : '刷新',
          kind: 'text',
          disabled: this.loading || this.pendingRequestId.length > 0,
          onTap: () => { void this.handleRefresh(); }
        })
      }
      Scroll() {
        Column({ space: 0 }) {
          GroupCard({ title: '安全核验说明' }) {
            Text('主机名与系统信息均由请求方自报（未经核验）。批准前，请务必在目标主机终端当面核对 8 位验证码完全一致。')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .width('100%')
          }

          if (this.localError || this.error) {
            Column({ space: Space.xxs }) {
              Text(this.localError || this.error)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.danger'))
                .width('100%')
            }
            .width('100%')
            .margin({ top: Space.sm })
            .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
            .backgroundColor($r('app.color.danger_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.danger_border') })
            .borderRadius(Radius.card)
          }

          if (this.requests.length === 0) {
            GroupCard({ title: '请求列表' }) {
              Column({ space: Space.xxs }) {
                Text(this.loading ? '正在加载主机请求…' : '暂无主机加入请求')
                  .fontSize(FontSize.body)
                  .lineHeight(LineHeight.body)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.ink'))
                  .width('100%')
                if (!this.loading) {
                  Text('当新主机发起加入账号请求时，可在此核对验证码并批准或拒绝。')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                }
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)
              .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            }
          } else {
            GroupCard({ title: '请求列表' }) {
              ForEach(this.requests, (req: RelayHostRequestView, index: number) => {
                Column({ space: Space.xs }) {
                  Row({ space: Space.xs }) {
                    Column({ space: 2 }) {
                      Text('主机自报（未经核验）')
                        .fontSize(FontSize.badge)
                        .lineHeight(LineHeight.badge)
                        .fontColor($r('app.color.muted'))
                        .width('100%')
                      Text(req.reported.hostName)
                        .fontSize(FontSize.body)
                        .lineHeight(LineHeight.body)
                        .fontWeight(Weight.semibold)
                        .fontColor($r('app.color.ink'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .width('100%')
                      Text(reportedSystemSummary(req))
                        .fontSize(FontSize.caption)
                        .lineHeight(LineHeight.caption)
                        .fontColor($r('app.color.muted'))
                        .width('100%')
                    }
                    .layoutWeight(1)
                    .alignItems(HorizontalAlign.Start)

                    StatusBadge({
                      text: req.thumbprintVerified ? relayHostRequestStatusLabel(req.status) : '指纹异常',
                      tone: statusToneFor(req.status, req.thumbprintVerified)
                    })
                  }
                  .width('100%')
                  .alignItems(VerticalAlign.Top)

                  if (req.observedLabel.length > 0) {
                    Text('网络观测来源：' + req.observedLabel)
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .width('100%')
                  }

                  Text(req.managedTunnelsEnabled ? '隧道选项：请求启用托管隧道' : '隧道选项：仅活动发布')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')

                  if (!req.thumbprintVerified) {
                    Column({ space: Space.xxs }) {
                      Text('主机公钥与指纹不匹配，请拒绝此请求')
                        .fontSize(FontSize.callout)
                        .lineHeight(LineHeight.callout)
                        .fontWeight(Weight.semibold)
                        .fontColor($r('app.color.danger'))
                        .width('100%')
                      Text('本机独立计算的主机公钥指纹与中继上报值不一致，已禁止批准此请求。')
                        .fontSize(FontSize.caption)
                        .lineHeight(LineHeight.caption)
                        .fontColor($r('app.color.danger'))
                        .width('100%')
                    }
                    .width('100%')
                    .alignItems(HorizontalAlign.Start)
                    .padding(Space.sm)
                    .backgroundColor($r('app.color.danger_bg'))
                    .border({ width: Sizes.hairline, color: $r('app.color.danger_border') })
                    .borderRadius(Radius.tool)
                  } else if (req.verificationCode.length > 0) {
                    Row({ space: Space.xs }) {
                      Column({ space: 2 }) {
                        Text('核对验证码')
                          .fontSize(FontSize.caption)
                          .lineHeight(LineHeight.caption)
                          .fontColor($r('app.color.muted'))
                        Text(req.verificationCode)
                          .fontSize(FontSize.title)
                          .lineHeight(LineHeight.title)
                          .fontWeight(Weight.bold)
                          .fontFamily('monospace')
                          .fontColor($r('app.color.ink'))
                      }
                      .layoutWeight(1)
                      .alignItems(HorizontalAlign.Start)

                      AppButton({
                        label: '复制',
                        kind: 'secondary',
                        compact: true,
                        a11yLabel: '复制验证码 ' + req.verificationCode,
                        onTap: () => { this.onCopy(req.verificationCode); }
                      })
                    }
                    .width('100%')
                    .padding(Space.sm)
                    .backgroundColor($r('app.color.control'))
                    .borderRadius(Radius.tool)
                    .alignItems(VerticalAlign.Center)
                  }

                  if (req.status === 'pending' || req.status === 'approved') {
                    Row({ space: Space.xs }) {
                      if (req.status === 'pending' && req.thumbprintVerified && req.verificationCode.length > 0) {
                        AppButton({
                          label: this.pendingRequestId === req.requestId && this.pendingAction === 'approve' ? '批准中…' : '批准加入',
                          kind: 'confirm',
                          compact: true,
                          loading: this.pendingRequestId === req.requestId && this.pendingAction === 'approve',
                          disabled: !this.canApprove(req),
                          onTap: () => { void this.handleApprove(req); }
                        })
                      }
                      if (this.canReject(req)) {
                        AppButton({
                          label: this.pendingRequestId === req.requestId && this.pendingAction === 'reject'
                            ? '处理中…'
                            : (req.status === 'approved' ? '撤销并拒绝' : '拒绝'),
                          kind: 'danger',
                          compact: true,
                          loading: this.pendingRequestId === req.requestId && this.pendingAction === 'reject',
                          disabled: this.pendingRequestId.length > 0,
                          onTap: () => { void this.handleReject(req); }
                        })
                      }
                    }
                    .width('100%')
                    .padding({ top: Space.xxs })
                  }
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .border({
                  width: { top: index === 0 ? 0 : Sizes.hairline },
                  color: { top: $r('app.color.separator') }
                })
              }, (req: RelayHostRequestView) => requestRowKey(req))
            }
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
  }
}
