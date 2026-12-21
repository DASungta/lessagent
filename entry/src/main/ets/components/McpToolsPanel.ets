import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  AgentMcpServer,
  AgentMcpServerSource,
  AgentToolsList,
  AgentToolsMcpServer,
  AgentToolsSkill,
  mcpServerTransportSummary
} from '../protocol/AgentTools';
import { McpGatewayServersResult, McpGatewayServerView } from '../protocol/McpGateway';
import { AppButton } from './ui/AppButton';
import { FormRow } from './ui/FormRow';
import { GroupCard } from './ui/GroupCard';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

/**
 * Self-contained MCP Gateway, Agent Tools (thread/project MCP servers & skills), and
 * agent-configured MCP discovery panel. Zero Index.ets root @State dependency.
 */
@Component
export struct McpToolsPanel {
  @Prop title: string = '工具与 MCP';
  @Prop subtitle: string = '';
  @Prop loading: boolean = false;
  @Prop gateway: McpGatewayServersResult | undefined = undefined;
  @Prop projectGateway: McpGatewayServersResult | undefined = undefined;
  @Prop projectLabel: string = '';
  @Prop tools: AgentToolsList | undefined = undefined;
  @Prop agentMcpServers: AgentMcpServer[] = [];
  @Prop dismissedSignInServers: string[] = [];
  /** Gate for MCP Gateway sign-in / sign-out / permanent dismiss (`providers:manage`). */
  @Prop canManageProviders: boolean = false;
  /** Additional gate for settings-backed permanent sign-in dismissal (`settings:write`). */
  @Prop canWriteSettings: boolean = true;
  /** Gate for per-thread MCP server & skill toggle switches (`orchestration:operate`). */
  @Prop canOperate: boolean = false;
  /** Whether an active thread context is bound for per-thread tool override toggles. */
  @Prop hasActiveThread: boolean = true;

  onRefresh: () => Promise<void> = async () => {};
  onSignIn: (server: string, projectId?: string) => Promise<void> = async () => {};
  onSignOut: (server: string, projectId?: string) => Promise<void> = async () => {};
  onDismissSignIn: (server: string) => Promise<void> = async () => {};
  onToggleMcpServer: (name: string, enabled: boolean) => Promise<void> = async () => {};
  onToggleSkill: (name: string, enabled: boolean) => Promise<void> = async () => {};
  onClose: () => void = () => {};

  @State busyKey: string = '';
  @State localError: string = '';
  private alive: boolean = false;

  aboutToAppear(): void {
    this.alive = true;
  }

  aboutToDisappear(): void {
    this.alive = false;
  }

  private async runAction(key: string, work: () => Promise<void>): Promise<void> {
    if (this.busyKey.length > 0) return;
    this.busyKey = key;
    this.localError = '';
    try {
      await work();
    } catch (reason) {
      if (this.alive) {
        const err = reason as Error;
        this.localError = err && err.message ? err.message : '操作失败，请重试';
      }
    } finally {
      if (this.alive && this.busyKey === key) {
        this.busyKey = '';
      }
    }
  }

  private handleRefresh(): void {
    void this.runAction('refresh', async () => {
      await this.onRefresh();
    });
  }

  private handleSignIn(server: string, projectId?: string): void {
    if (!this.canManageProviders) return;
    const scope = projectId !== undefined ? projectId : 'env';
    void this.runAction('signin:' + scope + ':' + server, async () => {
      await this.onSignIn(server, projectId);
    });
  }

  private handleSignOut(server: string, projectId?: string): void {
    if (!this.canManageProviders) return;
    const scope = projectId !== undefined ? projectId : 'env';
    void this.runAction('signout:' + scope + ':' + server, async () => {
      await this.onSignOut(server, projectId);
    });
  }

  private handleDismissSignIn(server: string): void {
    if (!this.canManageProviders || !this.canWriteSettings) return;
    void this.runAction('dismiss:' + server, async () => {
      await this.onDismissSignIn(server);
    });
  }

  private canToggleThreadTools(): boolean {
    return this.canOperate && this.hasActiveThread;
  }

  private threadToolsFootnote(): string {
    if (this.canToggleThreadTools()) {
      return '切换当前会话启用的 MCP 服务，变更将在下一轮生效。';
    }
    if (!this.hasActiveThread) {
      return '当前未打开具体会话，请先进入一个会话后再修改会话级工具开关。';
    }
    return '当前凭据缺少操作权限（orchestration:operate），无法修改会话工具开关。';
  }

  private handleToggleMcpServer(name: string, enabled: boolean): void {
    if (!this.canToggleThreadTools()) return;
    void this.runAction('toggle-mcp:' + name, async () => {
      await this.onToggleMcpServer(name, enabled);
    });
  }

  private handleToggleSkill(name: string, enabled: boolean): void {
    if (!this.canToggleThreadTools()) return;
    void this.runAction('toggle-skill:' + name, async () => {
      await this.onToggleSkill(name, enabled);
    });
  }

  private gatewayEnabled(): boolean {
    return this.gateway !== undefined && this.gateway.enabled;
  }

  private environmentGatewayServers(): McpGatewayServerView[] {
    return this.gateway !== undefined ? this.gateway.servers : [];
  }

  private hasMatchedProjectGateway(): boolean {
    return (
      this.projectGateway !== undefined &&
      this.projectGateway.projectScopeMatched &&
      this.projectGateway.servers.length > 0
    );
  }

  private projectGatewayServers(): McpGatewayServerView[] {
    if (!this.hasMatchedProjectGateway() || this.projectGateway === undefined) return [];
    return this.projectGateway.servers;
  }

  private projectGatewaySectionTitle(): string {
    return this.projectLabel.length > 0
      ? '项目 MCP 网关 · ' + this.projectLabel
      : '项目 MCP 网关';
  }

  private toolMcpServers(): AgentToolsMcpServer[] {
    return this.tools !== undefined ? this.tools.mcpServers : [];
  }

  private toolSkills(): AgentToolsSkill[] {
    return this.tools !== undefined ? this.tools.skills : [];
  }

  private isSignInDismissed(serverName: string): boolean {
    return this.dismissedSignInServers.includes(serverName);
  }

  private signInBadgeText(signIn: string): string {
    if (signIn === 'signed-in') return '已登录';
    if (signIn === 'signed-out') return '未登录';
    if (signIn === 'no-sign-in') return '无需登录';
    return '无法连接';
  }

  private signInBadgeTone(signIn: string): BadgeTone {
    if (signIn === 'signed-in') return 'success';
    if (signIn === 'signed-out') return 'warning';
    if (signIn === 'no-sign-in') return 'neutral';
    return 'danger';
  }

  private unavailableNote(reason: string | undefined): string {
    if (reason === 'turned-off') return '已在设置中关闭（可退出已有授权）';
    if (reason === 'labs-off') return 'MCP 网关实验功能未开启';
    if (reason === 'runs-locally') return '本地命令服务，由 Agent 自行启动';
    if (reason === 'insecure-address') return '非 HTTPS 远端地址，网关不会发送凭据';
    return '';
  }

  private serverSubtitle(server: McpGatewayServerView): string {
    const note = this.unavailableNote(server.unavailable);
    if (server.summary && server.summary.length > 0 && note.length > 0) {
      return server.summary + ' · ' + note;
    }
    if (server.summary && server.summary.length > 0) return server.summary;
    return note;
  }

  private toolServerSubtitle(server: AgentToolsMcpServer): string {
    const scope = server.definedBy === 'project' ? '项目配置' : '环境配置';
    const overrideNote = server.enabled !== server.settingsEnabled ? ' · 本会话已覆盖' : '';
    if (server.summary.length > 0) {
      return server.summary + ' · ' + scope + overrideNote;
    }
    return scope + overrideNote;
  }

  private toolSkillSubtitle(skill: AgentToolsSkill): string {
    const parts: string[] = [];
    if (skill.description !== undefined && skill.description.length > 0) {
      parts.push(skill.description);
    }
    if (skill.providers.length > 0) {
      parts.push(skill.providers.join(' · '));
    }
    if (skill.enabled !== skill.settingsEnabled) {
      parts.push('本会话已覆盖');
    }
    return parts.join(' · ');
  }

  private agentServerTransportText(server: AgentMcpServer): string {
    if (server.transport !== undefined) {
      return mcpServerTransportSummary(server.transport);
    }
    if (server.unsupported === 'sse') {
      return '传统 SSE 传输，当前网关暂不支持';
    }
    return '';
  }

  private sourceSubtitle(source: AgentMcpServerSource): string {
    if (source.project !== undefined && source.project.length > 0) {
      return source.file + ' · ' + source.project;
    }
    return source.file;
  }

  private isBusy(key: string): boolean {
    return this.busyKey === key;
  }

  private anyBusy(): boolean {
    return this.busyKey.length > 0;
  }

  private resolveScopeProjectId(server: McpGatewayServerView, fallbackProjectId: string): string | undefined {
    if (server.projectId !== undefined && server.projectId.length > 0) return server.projectId;
    if (fallbackProjectId.length > 0) return fallbackProjectId;
    return undefined;
  }

  private scopeKey(server: McpGatewayServerView, fallbackProjectId: string): string {
    const pid = this.resolveScopeProjectId(server, fallbackProjectId);
    return pid !== undefined ? pid : 'env';
  }

  private projectGatewayId(): string {
    return this.projectGateway !== undefined && this.projectGateway.projectId !== undefined
      ? this.projectGateway.projectId
      : '';
  }

  @Builder
  GatewayServerRow(server: McpGatewayServerView, isFirst: boolean, fallbackProjectId: string) {
    Column({ space: Space.xs }) {
      Row({ space: Space.xs }) {
        if (server.icon !== undefined && server.icon.length > 0) {
          Image(server.icon)
            .width(22)
            .height(22)
            .borderRadius(Radius.badge)
            .objectFit(ImageFit.Contain)
            .flexShrink(0)
        }
        Column({ space: 2 }) {
          Text(server.name)
            .fontSize(FontSize.body)
            .lineHeight(LineHeight.body)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.serverSubtitle(server).length > 0) {
            Text(this.serverSubtitle(server))
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)

        StatusBadge({
          text: this.signInBadgeText(server.signIn),
          tone: this.signInBadgeTone(server.signIn)
        })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.canManageProviders) {
        if (server.signIn === 'signed-out' && server.unavailable === undefined) {
          Row({ space: Space.xs }) {
            AppButton({
              label: '登录',
              kind: 'primary',
              compact: true,
              loading: this.isBusy('signin:' + this.scopeKey(server, fallbackProjectId) + ':' + server.name),
              disabled: this.anyBusy(),
              onTap: () => {
                this.handleSignIn(server.name, this.resolveScopeProjectId(server, fallbackProjectId));
              }
            })
            if (this.canWriteSettings && !this.isSignInDismissed(server.name)) {
              AppButton({
                label: '不再提示',
                kind: 'secondary',
                compact: true,
                loading: this.isBusy('dismiss:' + server.name),
                disabled: this.anyBusy(),
                onTap: () => { this.handleDismissSignIn(server.name); }
              })
            } else if (this.isSignInDismissed(server.name)) {
              StatusBadge({ text: '已忽略提示', tone: 'neutral' })
            }
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        } else if (server.signIn === 'signed-in') {
          Row({ space: Space.xs }) {
            AppButton({
              label: '退出登录',
              kind: 'danger',
              compact: true,
              loading: this.isBusy('signout:' + this.scopeKey(server, fallbackProjectId) + ':' + server.name),
              disabled: this.anyBusy(),
              onTap: () => {
                this.handleSignOut(server.name, this.resolveScopeProjectId(server, fallbackProjectId));
              }
            })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        }
      }
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
    .alignItems(HorizontalAlign.Start)
    .border({
      width: { top: isFirst ? 0 : Sizes.hairline },
      color: { top: $r('app.color.separator') }
    })
  }

  @Builder
  AgentMcpServerRow(server: AgentMcpServer, isFirst: boolean) {
    Column({ space: Space.xs }) {
      Row({ space: Space.xs }) {
        if (server.icon !== undefined && server.icon.length > 0) {
          Image(server.icon)
            .width(20)
            .height(20)
            .borderRadius(Radius.badge)
            .objectFit(ImageFit.Contain)
            .flexShrink(0)
        }
        Text(server.name)
          .fontSize(FontSize.body)
          .lineHeight(LineHeight.body)
          .fontWeight(Weight.medium)
          .fontColor($r('app.color.ink'))
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (server.unsupported === 'sse') {
          StatusBadge({ text: '不支持 SSE', tone: 'warning' })
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.agentServerTransportText(server).length > 0) {
        Text(this.agentServerTransportText(server))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .width('100%')
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }

      if (server.sources.length > 0) {
        Column({ space: Space.xxs }) {
          ForEach(
            server.sources,
            (source: AgentMcpServerSource, srcIndex: number) => {
              Row({ space: Space.xs }) {
                Text(source.agent)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.ink'))
                  .flexShrink(0)
                Text(this.sourceSubtitle(source))
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.muted'))
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                if (source.disabled === true) {
                  StatusBadge({ text: '已停用', tone: 'neutral' })
                }
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
            },
            (source: AgentMcpServerSource, srcIndex: number) =>
              server.name + ':' + source.agent + ':' + source.file + ':' + String(srcIndex)
          )
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
      }

      if (server.valuesToEnter.length > 0) {
        Text('需重新填写凭据项：' + server.valuesToEnter.join(', '))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted_tertiary'))
          .width('100%')
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
    .alignItems(HorizontalAlign.Start)
    .border({
      width: { top: isFirst ? 0 : Sizes.hairline },
      color: { top: $r('app.color.separator') }
    })
  }

  @Builder
  GatewayEnabledBadge() {
    StatusBadge({
      text: this.gatewayEnabled() ? '已启用' : '未启用',
      tone: this.gatewayEnabled() ? 'success' : 'neutral'
    })
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: this.title,
        subtitle: this.subtitle,
        showBack: true,
        closeStyle: true,
        backLabel: '关闭',
        onBack: () => { this.onClose(); }
      }) {
        AppButton({
          label: '刷新',
          kind: 'text',
          loading: this.loading || this.isBusy('refresh'),
          disabled: this.anyBusy(),
          onTap: () => { this.handleRefresh(); }
        })
      }

      Scroll() {
        Column({ space: Space.xs }) {
          if (this.localError.length > 0) {
            Text(this.localError)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.danger'))
              .width('100%')
              .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
              .backgroundColor($r('app.color.danger_bg'))
              .borderRadius(Radius.tool)
          }

          GroupCard({
            title: 'MCP 网关',
            footnote: this.canManageProviders
              ? '管理当前环境通过 MCP 网关暴露的 OAuth 登录状态。'
              : '当前凭据缺少 providers:manage 权限，仅可只读查看网关状态。'
          }) {
            FormRow({
              label: '网关状态',
              kind: 'custom',
              isFirst: true,
              trailing: () => { this.GatewayEnabledBadge(); }
            })
            if (this.environmentGatewayServers().length === 0) {
              Text(this.loading ? '正在检查 MCP 服务…' : '当前环境未配置 MCP 服务')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
            } else {
              ForEach(
                this.environmentGatewayServers(),
                (server: McpGatewayServerView, index: number) => {
                  this.GatewayServerRow(server, false, '')
                },
                (server: McpGatewayServerView, index: number) => 'env:' + server.name + ':' + String(index)
              )
            }
          }

          if (this.hasMatchedProjectGateway()) {
            GroupCard({ title: this.projectGatewaySectionTitle() }) {
              ForEach(
                this.projectGatewayServers(),
                (server: McpGatewayServerView, index: number) => {
                  this.GatewayServerRow(server, index === 0, this.projectGatewayId())
                },
                (server: McpGatewayServerView, index: number) => 'proj:' + server.name + ':' + String(index)
              )
            }
          }

          GroupCard({
            title: '会话 MCP 服务',
            footnote: this.threadToolsFootnote()
          }) {
            if (this.toolMcpServers().length === 0) {
              Text('暂无可切换的 MCP 服务')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            } else {
              ForEach(
                this.toolMcpServers(),
                (server: AgentToolsMcpServer, index: number) => {
                  FormRow({
                    label: server.name,
                    subtitle: this.toolServerSubtitle(server),
                    kind: 'switch',
                    checked: server.enabled,
                    disabled: !this.canToggleThreadTools() || this.anyBusy(),
                    isFirst: index === 0,
                    onToggle: (on: boolean) => { this.handleToggleMcpServer(server.name, on); }
                  })
                },
                (server: AgentToolsMcpServer, index: number) => 'tool-mcp:' + server.name + ':' + String(index)
              )
            }
          }

          GroupCard({ title: '会话技能' }) {
            if (this.toolSkills().length === 0) {
              Text('暂无可用技能')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            } else {
              ForEach(
                this.toolSkills(),
                (skill: AgentToolsSkill, index: number) => {
                  FormRow({
                    label: skill.name,
                    subtitle: this.toolSkillSubtitle(skill),
                    kind: 'switch',
                    checked: skill.enabled,
                    disabled: !this.canToggleThreadTools() || this.anyBusy(),
                    isFirst: index === 0,
                    onToggle: (on: boolean) => { this.handleToggleSkill(skill.name, on); }
                  })
                },
                (skill: AgentToolsSkill, index: number) => 'tool-skill:' + skill.name + ':' + String(index)
              )
            }
          }

          GroupCard({
            title: 'Agent 本地配置的 MCP 服务',
            footnote: '发现自各 Agent 本地配置文件；传统 SSE 服务暂不受 MCP 网关支持。'
          }) {
            if (this.agentMcpServers.length === 0) {
              Text('未发现 Agent 自身配置的 MCP 服务')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            } else {
              ForEach(
                this.agentMcpServers,
                (server: AgentMcpServer, index: number) => {
                  this.AgentMcpServerRow(server, index === 0)
                },
                (server: AgentMcpServer, index: number) => 'agent-mcp:' + server.name + ':' + String(index)
              )
            }
          }
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.lg })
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
