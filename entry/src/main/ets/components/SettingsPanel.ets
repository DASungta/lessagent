import { TopBar } from './ui/TopBar';
import { IconButton } from './ui/IconButton';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { WorktreeStoragePanel } from './WorktreeStoragePanel';
import { SourceControlSettingsPanel } from './SourceControlSettingsPanel';
import { IssueTrackerSettingsPanel } from './IssueTrackerSettingsPanel';
import { systemShare } from '@kit.ShareKit';
import { ServiceMaintenancePanel } from './ServiceMaintenancePanel';
import { LabsSettingsPanel } from './LabsSettingsPanel';
import { AutoSettlePanel } from './AutoSettlePanel';
import { ThreadDefaultsPanel } from './ThreadDefaultsPanel';
import { StorageSettingsPanel } from './StorageSettingsPanel';
import { UsagePanel } from './UsagePanel';
import { ScheduledTasksPanel } from './ScheduledTasksPanel';
import { EnvironmentEntry } from '../protocol/Environment';
import { ProviderSettingsPanel } from './ProviderSettingsPanel';
import { FollowUpSettingsPanel } from './FollowUpSettingsPanel';
import { SideThreadOpenSettingsPanel } from './SideThreadOpenSettingsPanel';
import { KeyboardHelpPanel } from './KeyboardHelpPanel';
import { NotificationSettingsPanel } from './NotificationSettingsPanel';
import { VoiceSettingsPanel } from './VoiceSettingsPanel';
import { McpToolsPanel } from './McpToolsPanel';
import { AgentMcpServer, AgentToolsList, parseThreadToolOverrides, ThreadToolOverrides, updateThreadToolOverrides } from '../protocol/AgentTools';
import { McpGatewayServersResult } from '../protocol/McpGateway';
import { T3Client } from '../services/T3Client';
import { cloudSpeechLabel } from '../protocol/VoiceProtocol';
import { voicePrefsStore } from '../storage/VoicePrefsStore';
import { WorktreeSettingsPanel } from './WorktreeSettingsPanel';
import { ProjectWorktreeSettingsPanel } from './ProjectWorktreeSettingsPanel';
import { ScopedProject } from '../protocol/Projects';
import { bundleManager, common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import { currentAppearance, saveAppearance } from '../services/Appearance';
import { PRIVACY_POLICY_DETAIL } from '../services/PrivacyConsent';
import { diagnosticSummary, settingsMatch } from '../protocol/Settings';
import { setUseLastProjectForNewThreads, workspacePrefs, setCodeFontSize, setCodeWordBreak, setDisplayOrientation, DEFAULT_CODE_FONT_SIZE,
  MIN_CODE_FONT_SIZE, MAX_CODE_FONT_SIZE } from '../services/WorkspacePrefs';
import { applySavedDisplayOrientation, syncWindowAppearance, toggleQuickOrientation } from '../services/WindowLayout';
import { displayOrientationLabel, parseDisplayOrientation } from '../protocol/Layout';

const CODE_APPEARANCE_SEARCH = '外观 代码 字号 字体 差异 自动换行 diff code font size word break wrap';
const ORIENTATION_SEARCH = '屏幕 方向 横屏 竖屏 旋转 分栏 视图 布局 orientation landscape portrait split';

const WORKTREE_SEARCH = '工作树 worktree 远程起点 远程分支 子模块 分支命名 前缀';
const WORKTREE_STORAGE_SEARCH = '工作树存储 目录位置 自动清理规则 本地文件保护 worktree storage';
const SOURCE_CONTROL_SEARCH = '源码管理 Git 克隆目录 布局 ghq 默认添加项目目录 自动拉取 Agent 署名 合并';
const ISSUE_TRACKERS_SEARCH = '议题追踪器 议题 Issue Tracker Linear Jira API Token 凭证 项目绑定';
const VOICE_SEARCH = '语音 听写 转写 麦克风 模型 云端 OpenAI xAI OpenRouter 润色 voice speech';
const TOOLS_MCP_SEARCH = 'MCP 工具 技能 skills gateway 插件 服务 登录 授权 tools';

@Component
export struct SettingsPanel {
  @Prop environments: EnvironmentEntry[] = [];
  @Prop projects: ScopedProject[] = [];
  @Prop @Watch('onToolsContextChanged') activeLocalId: string = '';
  @Prop @Watch('onToolsContextChanged') activeThreadId: string = '';
  @Prop @Watch('onToolsContextChanged') activeProjectId: string = '';
  @Prop activeProjectLabel: string = '';
  connection: T3Client | undefined = undefined;
  @Prop @Watch('onToolsContextChanged') connectionReady: boolean = false;
  @Prop @Watch('onToolsContextChanged') scheduledConnectionKey: string = '';
  @Prop settingsWriteAllowed: boolean | undefined = undefined;
  @Prop voiceEnvSignature: string = '';
  connectionFor: (localId: string) => T3Client | undefined = () => undefined;
  @State query: string = '';
  @Link @Watch('onSectionChanged') section: string;
  @State toolsLoading: boolean = false;
  @State toolsGateway: McpGatewayServersResult | undefined = undefined;
  @State toolsProjectGateway: McpGatewayServersResult | undefined = undefined;
  @State toolsList: AgentToolsList | undefined = undefined;
  @State toolsAgentServers: AgentMcpServer[] = [];
  @State toolsDismissed: string[] = [];
  private toolsLoadGen: number = 0;
  private toolsListScopeKey: string = '';
  private alive: boolean = false;
  @State version: string = 'unknown';
  @State notice: string = '';
  @State sharingDiagnostics: boolean = false;
  @State license: string = '';
  @State appearance: string = currentAppearance;
  @State savingAppearance: boolean = false;
  @StorageProp('t3DisplayOrientation') displayOrientation: string = workspacePrefs.displayOrientation || 'auto';
  @State savingOrientation: boolean = false;
  @State orientationNotice: string = '';
  @State codeFontSize: number | null = workspacePrefs.codeFontSize;
  @State codeWordBreak: boolean = workspacePrefs.codeWordBreak;
  @State savingCodeAppearance: boolean = false;
  @State codeFontNotice: string = '';
  @State savingWorkingShelf: boolean = false;
  @State useLastProject: boolean = workspacePrefs.useLastProjectForNewThreads;
  @State savingLastProject: boolean = false;
  @State private voicePrefsTick: number = 0;
  private unsubscribeVoicePrefs: (() => void) | undefined = undefined;
  @Prop workingShelfEnabled: boolean = true;
  @Prop embedded: boolean = false;
  @Prop splitRole: string = 'both';
  @Prop bottomInset: number = 0;
  onWorkingShelf: (enabled: boolean) => Promise<void> = async () => {};
  onOpenMcpGatewaySignIn: (server: string, projectId?: string) => void = () => {};

  aboutToAppear(): void {
    this.alive = true;
    try { this.version = bundleManager.getBundleInfoForSelfSync(0).versionName; }
    catch (_) { this.notice = '无法读取客户端版本'; }
    if (voicePrefsStore) {
      this.unsubscribeVoicePrefs = voicePrefsStore.subscribe(() => {
        this.voicePrefsTick += 1;
      });
    }
    if (this.section === 'tools') {
      void this.loadMcpTools();
    }
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.toolsLoadGen += 1;
    if (this.unsubscribeVoicePrefs) {
      this.unsubscribeVoicePrefs();
      this.unsubscribeVoicePrefs = undefined;
    }
  }

  private onSectionChanged(): void {
    if (this.section === 'tools') {
      void this.loadMcpTools();
    }
  }

  private onToolsContextChanged(): void {
    if (this.section === 'tools') {
      void this.loadMcpTools();
    }
  }

  private currentConnection(): T3Client | undefined {
    if (this.activeLocalId) {
      const live = this.connectionFor(this.activeLocalId);
      if (live !== undefined) return live;
    }
    return this.connection;
  }

  private resolvedToolsThreadId(conn: T3Client | undefined): string {
    const tid = this.activeThreadId.trim();
    if (!tid || !conn) return '';
    return tid;
  }

  private resolvedToolsProjectId(conn: T3Client | undefined): string {
    const direct = this.activeProjectId.trim();
    if (direct.length > 0) return direct;
    if (!conn) return '';
    const tid = this.resolvedToolsThreadId(conn);
    if (tid.length > 0) {
      if (conn.thread && conn.thread.threadId === tid && typeof conn.thread.details.projectId === 'string') {
        const pid = (conn.thread.details.projectId as string).trim();
        if (pid.length > 0) return pid;
      }
      const fromShell = conn.shell.threads.find((t) => t.id === tid);
      if (fromShell && fromShell.projectId.trim().length > 0) return fromShell.projectId.trim();
    }
    return '';
  }

  private resolvedToolsProjectLabel(conn: T3Client | undefined): string {
    if (this.activeProjectLabel.trim().length > 0) return this.activeProjectLabel.trim();
    const pid = this.resolvedToolsProjectId(conn);
    if (!pid || !conn) return '';
    const proj = conn.shell.projects.find((p) => p.id === pid);
    return proj ? proj.label : '';
  }

  private canManageMcpProviders(): boolean {
    const conn = this.currentConnection();
    return this.scheduledConnectionKey.length >= 0 && this.connectionReady && conn !== undefined &&
      conn.ready && conn.canScope('providers:manage') === true;
  }

  private canOperateThreadTools(): boolean {
    const conn = this.currentConnection();
    const tid = this.resolvedToolsThreadId(conn);
    if (this.scheduledConnectionKey.length < 0 || !tid || !this.connectionReady || !conn ||
      !conn.ready || conn.canScope('orchestration:operate') !== true) {
      return false;
    }
    const hasAuthoritativeThread = conn.thread !== undefined && conn.thread.threadId === tid &&
      conn.thread.cursor >= 0;
    if (hasAuthoritativeThread) return true;
    const currentScopeKey = this.activeLocalId + ':' + String(conn.generationValue()) + ':' + tid;
    return !this.toolsLoading && this.toolsList !== undefined && this.toolsListScopeKey === currentScopeKey;
  }

  private async loadMcpTools(): Promise<void> {
    const conn = this.currentConnection();
    const targetLocalId = this.activeLocalId;
    const gen = ++this.toolsLoadGen;
    if (!conn || !conn.ready) {
      this.toolsLoading = false;
      this.toolsGateway = undefined;
      this.toolsProjectGateway = undefined;
      this.toolsList = undefined;
      this.toolsListScopeKey = '';
      this.toolsAgentServers = [];
      this.toolsDismissed = [];
      return;
    }
    const connGen = conn.generationValue();
    const targetThreadId = this.resolvedToolsThreadId(conn);
    const targetProjectId = this.resolvedToolsProjectId(conn);
    const nextScopeKey = targetLocalId + ':' + String(connGen) + ':' + targetThreadId;
    if (this.toolsListScopeKey !== nextScopeKey) {
      this.toolsList = undefined;
      this.toolsListScopeKey = '';
    }
    this.toolsLoading = true;
    try {
      const gatewayPromise = conn.mcpGatewayServers().catch(() => undefined);
      const projectGatewayPromise = targetProjectId.length > 0
        ? conn.mcpGatewayServers(targetProjectId).catch(() => undefined)
        : Promise.resolve(undefined);
      const listPromise = conn.listAgentTools(
        targetThreadId.length > 0 ? targetThreadId : undefined,
        targetThreadId.length === 0 && targetProjectId.length > 0 ? targetProjectId : undefined
      ).catch(() => undefined);
      const agentServersPromise = conn.canScope('providers:manage') === true
        ? conn.listAgentMcpServers().catch(() => [] as AgentMcpServer[])
        : Promise.resolve([] as AgentMcpServer[]);
      const gateway = await gatewayPromise;
      const projectGateway = await projectGatewayPromise;
      const list = await listPromise;
      const agentServers = await agentServersPromise;
      if (!this.alive || gen !== this.toolsLoadGen || this.section !== 'tools' ||
        this.activeLocalId !== targetLocalId || conn !== this.currentConnection() ||
        connGen !== conn.generationValue()) {
        return;
      }
      this.toolsGateway = gateway;
      this.toolsProjectGateway = projectGateway;
      this.toolsList = list;
      this.toolsListScopeKey = targetLocalId + ':' + String(connGen) + ':' + targetThreadId;
      this.toolsAgentServers = agentServers;
      this.toolsDismissed = conn.dismissedMcpSignInServers();
    } finally {
      if (this.alive && gen === this.toolsLoadGen) {
        this.toolsLoading = false;
      }
    }
  }

  private async toggleThreadTool(kind: 'mcpServer' | 'skill', name: string, enabled: boolean): Promise<void> {
    const conn = this.currentConnection();
    const targetLocalId = this.activeLocalId;
    const tid = this.resolvedToolsThreadId(conn);
    if (!conn || !conn.ready) {
      throw new Error('请先连接服务器');
    }
    if (!tid) {
      throw new Error('当前未打开具体会话，无法修改会话级工具开关');
    }
    if (conn.canScope('orchestration:operate') !== true) {
      throw new Error('此连接没有修改会话工具开关的权限');
    }
    const hasAuthoritativeThread = conn.thread !== undefined && conn.thread.threadId === tid &&
      conn.thread.cursor >= 0;
    const threadBelongsToConn = hasAuthoritativeThread ||
      conn.shell.threads.some((t) => t.id === tid) ||
      conn.shell.archived.some((t) => t.id === tid);
    if (!threadBelongsToConn) {
      throw new Error('当前会话不属于所选环境，请刷新后重试');
    }
    const connGen = conn.generationValue();
    // When an authoritative ThreadState projection is present, trust it exclusively so revoked overrides
    // from another client are never resurrected from a stale `toolsList`.
    // When neither an authoritative ThreadState nor a matching completed tools.list exists for THIS
    // (activeLocalId, connGen, tid), fail closed so we never overwrite another thread's overrides.
    const currentScopeKey = targetLocalId + ':' + String(connGen) + ':' + tid;
    const hasMatchingToolsList = !this.toolsLoading && this.toolsList !== undefined &&
      this.toolsListScopeKey === currentScopeKey;
    if (!hasAuthoritativeThread && !hasMatchingToolsList) {
      throw new Error('当前会话工具配置正在加载，请稍后再试');
    }
    const currentOverrides: ThreadToolOverrides = hasAuthoritativeThread
      ? parseThreadToolOverrides(conn.thread?.details.toolOverrides)
      : parseThreadToolOverrides(undefined);
    const fallbackToolsList = hasAuthoritativeThread ? undefined : this.toolsList;
    const nextOverrides = updateThreadToolOverrides(
      currentOverrides,
      kind,
      name,
      enabled,
      fallbackToolsList
    );
    await conn.setThreadToolOverrides(tid, nextOverrides);
    if (this.alive && this.activeLocalId === targetLocalId && conn === this.currentConnection() &&
      connGen === conn.generationValue() && this.resolvedToolsThreadId(conn) === tid) {
      await this.loadMcpTools();
    }
  }

  private voiceDestinationSummary(): string {
    const _tick = this.voicePrefsTick;
    if (_tick < 0) return '本机离线';
    const grant = voicePrefsStore ? voicePrefsStore.getAudioGrant() : null;
    if (!grant) return '本机离线';
    if (grant.destination.kind === 'cloud') return cloudSpeechLabel(grant.destination.provider);
    const entry = this.environments.find(
      (item: EnvironmentEntry) => item.localId === grant.destination.localId &&
        item.environmentId === grant.destination.environmentId &&
        !item.deleting
    );
    return entry ? entry.label : '宿主机';
  }

  private async changeAppearance(mode: string): Promise<void> {
    if (this.savingAppearance) return;
    this.savingAppearance = true;
    try {
      await saveAppearance(this.getUIContext().getHostContext() as common.Context, mode);
      this.appearance = mode;
      AppStorage.setOrCreate('t3AppearanceMode', mode);
      syncWindowAppearance(undefined, true);
      this.notice = '';
    } catch (_) { this.notice = '外观保存失败，请重试'; }
    finally { this.savingAppearance = false; }
  }

  private async changeDisplayOrientation(mode: string): Promise<void> {
    if (this.savingOrientation) return;
    this.savingOrientation = true;
    this.orientationNotice = '';
    try {
      await setDisplayOrientation(mode);
      await applySavedDisplayOrientation(mode);
      this.notice = '';
    } catch (_) {
      this.orientationNotice = '屏幕方向保存失败，请重试';
    } finally {
      this.savingOrientation = false;
    }
  }

  private visibleCodeFontSize(): number { return this.codeFontSize ?? DEFAULT_CODE_FONT_SIZE; }

  private async changeCodeFontSize(value: number | null): Promise<void> {
    if (this.savingCodeAppearance || this.codeFontSize === value) return;
    this.savingCodeAppearance = true;
    this.codeFontNotice = '';
    try {
      await setCodeFontSize(value);
      this.codeFontSize = workspacePrefs.codeFontSize;
    } catch (_) {
      this.codeFontNotice = '代码字号保存失败，请重试';
    } finally { this.savingCodeAppearance = false; }
  }

  private async changeCodeWordBreak(): Promise<void> {
    if (this.savingCodeAppearance) return;
    this.savingCodeAppearance = true;
    this.codeFontNotice = '';
    try {
      await setCodeWordBreak(!this.codeWordBreak);
      this.codeWordBreak = workspacePrefs.codeWordBreak;
    } catch (_) {
      this.codeFontNotice = '代码换行设置保存失败，请重试';
    } finally { this.savingCodeAppearance = false; }
  }

  private async changeWorkingShelf(): Promise<void> {
    if (this.savingWorkingShelf) return;
    this.savingWorkingShelf = true;
    try { await this.onWorkingShelf(!this.workingShelfEnabled); this.notice = ''; }
    catch (_) { this.notice = '工作中分组保存失败，请重试'; }
    finally { this.savingWorkingShelf = false; }
  }

  private async changeUseLastProject(): Promise<void> {
    if (this.savingLastProject) return;
    this.savingLastProject = true;
    try {
      await setUseLastProjectForNewThreads(!this.useLastProject);
      this.useLastProject = workspacePrefs.useLastProjectForNewThreads;
      this.notice = '';
    } catch (_) { this.notice = '最近项目设置保存失败，请重试'; }
    finally { this.savingLastProject = false; }
  }

  private async openLicense(): Promise<void> {
    try {
      const context = this.getUIContext().getHostContext() as common.Context;
      const bytes = await context.resourceManager.getRawFileContent('t3code-license.txt');
      this.license = util.TextDecoder.create('utf-8').decodeToString(bytes);
      this.section = 'license';
    } catch (_) { this.notice = '许可文件读取失败，请重试'; }
  }

  private summary(): string {
    return diagnosticSummary(this.version, this.environmentCount, this.projectCount, this.archivedCount);
  }

  private async copyDiagnostics(): Promise<void> {
    try {
      await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, this.summary()));
      this.notice = '诊断摘要已复制';
    } catch (_) { this.notice = '复制失败，请重试'; }
  }

  private async shareDiagnostics(): Promise<void> {
    if (this.sharingDiagnostics) return;
    this.sharingDiagnostics = true; this.notice = '';
    try {
      const summary = this.summary();
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const data = new systemShare.SharedData({ utd: 'general.plain-text', content: summary });
      await new systemShare.ShareController(data).show(context, {});
      this.notice = '已打开系统分享，请选择接收应用或取消';
    } catch (_) { this.notice = '无法打开系统分享，可改用复制诊断摘要'; }
    finally { this.sharingDiagnostics = false; }
  }

  @Prop groupingMode: string = 'repository';
  @Prop projectCount: number = 0;
  @Prop archivedCount: number = 0;
  @Prop environmentCount: number = 0;
  @Prop cloudConfigured: boolean = false;
  @Prop cloudSignedIn: boolean = false;
  @Prop cloudAccountLabel: string = '';
  @Prop cloudCustomConfig: boolean = false;
  onBack: () => void = () => {};
  onEnvironments: () => void = () => {};
  onCloudAccount: () => void = () => {};
  onProjects: () => void = () => {};
  onArchive: () => void = () => {};
  onGrouping: (mode: string) => void = () => {};
  onOpenExternalLink: (url: string) => void = () => {};

  private isFirstVisible(keywords: string[], index: number): boolean {
    for (let i = 0; i < index; i++) {
      if (settingsMatch(this.query, keywords[i])) return false;
    }
    return true;
  }

  private anyVisible(keywords: string[]): boolean {
    return keywords.some((item: string) => settingsMatch(this.query, item));
  }

  private workspaceSectionKeywords(): string[] {
    return [
      '工作中 Working 会话 分组 排序',
      WORKTREE_STORAGE_SEARCH,
      SOURCE_CONTROL_SEARCH,
      '服务维护 更新 版本 数据库 存储 maintenance',
      '实验功能 Labs Beta 工作树',
      '自动归整 Settle 闲置 合并 会话',
      '新任务 默认 权限 工作区 流式 浏览器',
      '最近项目 上次 使用项目 新任务 默认 last project',
      '子会话 侧聊 子智能体 链接会话 打开方式 面板 主视图 sideThreadOpenTarget',
      ISSUE_TRACKERS_SEARCH
    ];
  }

  private envSectionKeywords(): string[] {
    return [
      WORKTREE_SEARCH,
      'Provider 模型 账号 登录 HTTP 配额源 限额 quota usageLimitSources',
      TOOLS_MCP_SEARCH,
      '会话 后续消息 排队 引导',
      '键盘 快捷键',
      VOICE_SEARCH
    ];
  }

  private notifyToolsKeywords(): string[] {
    return [
      '通知 提醒 完成 任务 在线',
      '用量 限额 费用 usage HTTP 配额源 quota',
      '定时任务 计划 scheduled',
      '存储 缓存 清理 临时 文件'
    ];
  }

  @Builder
  row(title: string, detail: string, value: string, isFirst: boolean, action: () => void) {
    FormRow({
      kind: 'value',
      label: title,
      subtitle: detail,
      value,
      valueMuted: true,
      isFirst,
      onTap: action
    })
  }

  @Builder
  appearanceChoice(title: string, detail: string, mode: string, isFirst: boolean) {
    FormRow({
      kind: 'choice',
      label: title,
      subtitle: detail,
      checked: this.appearance === mode,
      disabled: this.savingAppearance,
      isFirst,
      onTap: () => { void this.changeAppearance(mode); }
    })
  }

  @Builder
  orientationChoice(title: string, detail: string, mode: string, isFirst: boolean) {
    FormRow({
      kind: 'choice',
      label: title,
      subtitle: detail,
      checked: this.displayOrientation === mode,
      disabled: this.savingOrientation,
      isFirst,
      onTap: () => { void this.changeDisplayOrientation(mode); }
    })
  }

  @Builder
  choice(title: string, detail: string, value: string, isFirst: boolean) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: Space.sm }) {
        Column({ space: 2 }) {
          Text(title).fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular)
            .fontColor($r('app.color.ink')).width('100%')
          Text(detail).fontSize(FontSize.caption).lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted')).width('100%')
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Text(this.groupingMode === value ? '✓' : '')
          .fontSize(FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.primary_text'))
          .width(20).textAlign(TextAlign.End).accessibilityLevel('no')
      }.width('100%').padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs }).constraintSize({ minHeight: Sizes.formRowMin })
    }
    .width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
    .border({ width: { top: isFirst ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
    .accessibilityText(title + (this.groupingMode === value ? '，已选中' : ''))
    .onClick(() => this.onGrouping(value))
  }

  @Builder
  sectionLabel(title: string) {
    Text(title)
      .fontSize(FontSize.caption)
      .lineHeight(LineHeight.caption)
      .fontColor($r('app.color.muted'))
      .padding({ left: Space.xxs, right: Space.xxs, top: Space.sm, bottom: 5 })
      .width('100%')
  }

  @Builder
  settingsListPane() {
    Column({ space: 0 }) {
      if (!this.embedded) {
        TopBar({
          title: '设置',
          showBack: true,
          backLabel: '返回会话',
          onBack: () => this.onBack()
        })
      } else {
        Row() {
          Text('设置')
            .fontSize(FontSize.title)
            .lineHeight(LineHeight.title)
            .fontWeight(Weight.bold)
            .fontColor($r('app.color.ink'))
            .layoutWeight(1)
          if (this.splitRole === 'both') {
            IconButton({
              icon: $r('app.media.ui_rotate'),
              label: '切换横屏视图',
              onTap: () => { void toggleQuickOrientation().catch(() => {}); }
            })
          }
        }
        .width('100%')
        .constraintSize({ minHeight: Sizes.topBar })
        .padding({ left: Space.md, right: Space.xs, top: Space.xxs, bottom: Space.xxs })
        .alignItems(VerticalAlign.Center)
      }
      Scroll() {
        Column({ space: 0 }) {
          if (this.notice) {
            Text(this.notice)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, bottom: Space.xs })
              .width('100%')
          }
          this.settingsRootList()
        }.width('100%').alignItems(HorizontalAlign.Start)
          .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: 20 + (this.embedded ? this.bottomInset : 0) })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .clipContent(ContentClipMode.SAFE_AREA)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
    }.width('100%').height('100%').foregroundColor($r('app.color.ink')).backgroundColor($r('app.color.group'))
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }

  build() {
    if (this.splitRole === 'list') {
      this.settingsListPane()
    } else if (this.section === 'source-control') {
      SourceControlSettingsPanel({ connection: this.connection, connectionReady: this.connectionReady, settingsWriteAllowed: this.settingsWriteAllowed,
        environmentLabel: this.connection ?
          this.environments.find((entry: EnvironmentEntry) => this.connectionFor(entry.localId) === this.connection)?.label || '' : '',
        onBack: () => this.section = '' })
    } else if (this.section === 'issue-trackers') {
      IssueTrackerSettingsPanel({
        environments: this.environments,
        projects: this.projects,
        connectionFor: this.connectionFor,
        onOpenExternalLink: this.onOpenExternalLink,
        onBack: () => this.section = ''
      })
    } else if (this.section === 'worktree-storage') {
      WorktreeStoragePanel({ connection: this.connection, settingsWriteAllowed: this.settingsWriteAllowed, onBack: () => this.section = '' })
    } else if (this.section === 'maintenance') {
      ServiceMaintenancePanel({ connection: this.connection, onBack: () => this.section = '' })
    } else if (this.section === 'labs') {
      LabsSettingsPanel({ environments: this.environments, connectionFor: this.connectionFor, onBack: () => this.section = '' })
    } else if (this.section === 'auto-settle') {
      AutoSettlePanel({ connection: this.connection, onBack: () => this.section = '' })
    } else if (this.section === 'thread-defaults') {
      ThreadDefaultsPanel({ connection: this.connection, onBack: () => this.section = '' })
    } else if (this.section === 'storage') {
      StorageSettingsPanel({ environments: this.environments, onBack: () => this.section = '' })
    } else if (this.section === 'usage') {
      UsagePanel({ connection: this.connection, environments: this.environments,
        connectionFor: this.connectionFor,
        onManageQuotaSources: () => { this.section = 'providers'; },
        onBack: () => this.section = '' })
    } else if (this.section === 'schedules') {
      ScheduledTasksPanel({ connection: this.connection, connectionKey: this.scheduledConnectionKey,
        scopedProjects: this.projects, activeLocalId: this.activeLocalId, onBack: () => this.section = '' })
    } else if (this.section === 'providers') {
      ProviderSettingsPanel({ connection: this.connection, onBack: () => this.section = '' })
    } else if (this.section === 'tools') {
      McpToolsPanel({
        title: '工具与 MCP',
        subtitle: this.currentConnection()?.environmentLabel || '',
        loading: this.toolsLoading,
        gateway: this.toolsGateway,
        projectGateway: this.toolsProjectGateway,
        projectLabel: this.resolvedToolsProjectLabel(this.currentConnection()),
        tools: this.toolsList,
        agentMcpServers: this.toolsAgentServers,
        dismissedSignInServers: this.toolsDismissed,
        canManageProviders: this.canManageMcpProviders(),
        canWriteSettings: this.scheduledConnectionKey.length >= 0 && this.settingsWriteAllowed === true,
        canOperate: this.canOperateThreadTools(),
        hasActiveThread: this.resolvedToolsThreadId(this.currentConnection()).length > 0,
        onRefresh: () => this.loadMcpTools(),
        onSignIn: async (server: string, projectId?: string) => {
          this.onOpenMcpGatewaySignIn(server, projectId);
        },
        onSignOut: async (server: string, projectId?: string) => {
          const conn = this.currentConnection();
          const targetLocalId = this.activeLocalId;
          if (!conn || !conn.ready) return;
          const connGen = conn.generationValue();
          await conn.mcpGatewaySignOut(server, projectId);
          if (this.alive && this.activeLocalId === targetLocalId && conn === this.currentConnection() &&
            connGen === conn.generationValue()) {
            await this.loadMcpTools();
          }
        },
        onDismissSignIn: async (server: string) => {
          const conn = this.currentConnection();
          const targetLocalId = this.activeLocalId;
          if (!conn || !conn.ready) return;
          const connGen = conn.generationValue();
          await conn.dismissMcpSignIn(server);
          if (this.alive && this.activeLocalId === targetLocalId && conn === this.currentConnection() &&
            connGen === conn.generationValue()) {
            await this.loadMcpTools();
          }
        },
        onToggleMcpServer: (name: string, enabled: boolean) => this.toggleThreadTool('mcpServer', name, enabled),
        onToggleSkill: (name: string, enabled: boolean) => this.toggleThreadTool('skill', name, enabled),
        onClose: () => { this.section = ''; }
      })
    } else if (this.section === 'followup') {
      FollowUpSettingsPanel({ onBack: () => this.section = '' })
    } else if (this.section === 'side-thread-open') {
      SideThreadOpenSettingsPanel({ onBack: () => this.section = '' })
    } else if (this.section === 'keyboard') {
      KeyboardHelpPanel({ onBack: () => this.section = '' })
    } else if (this.section === 'voice') {
      VoiceSettingsPanel({
        environments: this.environments,
        activeLocalId: this.activeLocalId,
        envStateKey: this.voiceEnvSignature,
        connectionFor: this.connectionFor,
        onBack: () => this.section = ''
      })
    } else if (this.section === 'notifications') {
      NotificationSettingsPanel({ onBack: () => this.section = '' })
    } else if (this.section === 'worktree-project') {
      ProjectWorktreeSettingsPanel({ environments: this.environments, projects: this.projects,
        connectionFor: this.connectionFor, onBack: () => this.section = 'worktrees' })
    } else if (this.section === 'worktrees') {
      WorktreeSettingsPanel({ connection: this.connection, settingsWriteAllowed: this.settingsWriteAllowed,
        onBack: () => this.section = '', onProjects: () => this.section = 'worktree-project' })
    } else if (this.splitRole === 'detail' && !this.section) {
      Column({ space: Space.sm }) {
        Blank()
        Text('设置')
          .fontSize(FontSize.title)
          .lineHeight(LineHeight.title)
          .fontWeight(Weight.bold)
          .fontColor($r('app.color.ink'))
        Text('从左侧选择一项设置以查看和修改详情。')
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted'))
        Row({ space: Space.xs }) {
          Text(String(this.environmentCount) + ' 个环境')
            .fontSize(FontSize.caption).fontColor($r('app.color.muted'))
            .padding({ left: 10, right: 10, top: 5, bottom: 5 })
            .backgroundColor($r('app.color.card')).borderRadius(Radius.full)
          Text(String(this.projectCount) + ' 个项目')
            .fontSize(FontSize.caption).fontColor($r('app.color.muted'))
            .padding({ left: 10, right: 10, top: 5, bottom: 5 })
            .backgroundColor($r('app.color.card')).borderRadius(Radius.full)
          Text('方向：' + displayOrientationLabel(parseDisplayOrientation(this.displayOrientation)))
            .fontSize(FontSize.caption).fontColor($r('app.color.muted'))
            .padding({ left: 10, right: 10, top: 5, bottom: 5 })
            .backgroundColor($r('app.color.card')).borderRadius(Radius.full)
        }.padding({ top: Space.xs })
        Blank()
      }
      .width('100%')
      .height('100%')
      .padding(Space.lg)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
      .backgroundColor($r('app.color.group'))
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .foregroundColor($r('app.color.ink'))
    } else {
    Column({ space: 0 }) {
      if (!this.embedded || this.section.length > 0) {
        TopBar({
          title: this.section === 'diagnostics' ? '诊断' : this.section === 'about' ? '关于' : this.section === 'license' ? '开源许可' : this.section === 'privacy' ? '隐私政策' : '设置',
          showBack: true,
          backLabel: this.section ? '返回设置' : '返回会话',
          onBack: () => { if (this.section) { this.section = ''; this.notice = ''; } else this.onBack(); }
        })
      } else {
        Row() {
          Text('设置')
            .fontSize(FontSize.title)
            .lineHeight(LineHeight.title)
            .fontWeight(Weight.bold)
            .fontColor($r('app.color.ink'))
            .layoutWeight(1)
          if (this.splitRole === 'both') {
            IconButton({
              icon: $r('app.media.ui_rotate'),
              label: '切换横屏视图',
              onTap: () => { void toggleQuickOrientation().catch(() => {}); }
            })
          }
        }
        .width('100%')
        .constraintSize({ minHeight: Sizes.topBar })
        .padding({ left: Space.md, right: Space.xs, top: Space.xxs, bottom: Space.xxs })
        .alignItems(VerticalAlign.Center)
      }
      Scroll() {
        Column({ space: 0 }) {
          if (this.notice) {
            Text(this.notice)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, bottom: Space.xs })
              .width('100%')
          }
          if (this.section === 'diagnostics') {
            GroupCard({ title: '安全摘要', footnote: '不包含密钥、Token 或消息正文。' }) {
              Text(this.summary())
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontFamily('monospace')
                .fontColor($r('app.color.ink'))
                .copyOption(CopyOptions.LocalDevice)
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .width('100%')
            }
            GroupCard() {
              this.row('复制诊断摘要', '仅复制本页所列信息', '', true, () => { void this.copyDiagnostics(); })
            }
            Column() {
              AppButton({
                label: '分享诊断摘要',
                kind: 'primary',
                fill: true,
                loading: this.sharingDiagnostics,
                onTap: () => { void this.shareDiagnostics(); }
              })
            }.width('100%').padding({ top: Space.md })
          } else if (this.section === 'about') {
            Column({ space: 6 }) {
              Text('码度（LessAgent）')
                .fontSize(FontSize.title)
                .lineHeight(LineHeight.title)
                .fontWeight(Weight.bold)
                .fontColor($r('app.color.ink'))
              Text('独立远程研发工作区客户端 · ' + this.version)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
              Text('极简原生远程研发工作区与 Coding Agent 操控客户端，兼容 T3 Code 服务端协议。')
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontColor($r('app.color.ink'))
                .padding({ top: Space.xs })
            }
            .width('100%')
            .padding({ left: Space.xxs, right: Space.xxs, top: Space.sm, bottom: Space.xs })
            .alignItems(HorizontalAlign.Start)
            GroupCard({ title: '独立与非官方声明' }) {
              Text('码度（LessAgent）是由独立开发者维护的非官方第三方客户端，与 T3 Tools Inc.（Ping Labs）及华为技术有限公司无任何隶属、授权或背书关系。本应用仅作为兼容 T3 Code 服务端协议的第三方客户端运行，内置开源许可副本（MIT · T3 Tools Inc.）仅用于说明协议与代码参考来源。')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .width('100%')
            }
            GroupCard({ footnote: '此版本为独立第三方客户端，客户端版本与所连接的远端服务端版本分别管理。' }) {
              this.row('上游参考协议与开源许可', 'MIT · T3 Tools Inc.', '', true, () => { void this.openLicense(); })
              this.row('隐私政策', '本地存储、权限说明与数据流向', '', false, () => { this.section = 'privacy'; })
            }
          } else if (this.section === 'privacy') {
            GroupCard() {
              Text(PRIVACY_POLICY_DETAIL)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.ink'))
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .width('100%')
                .copyOption(CopyOptions.LocalDevice)
            }
          } else if (this.section === 'license') {
            GroupCard() {
              Text(this.license)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.ink'))
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .width('100%')
                .copyOption(CopyOptions.LocalDevice)
            }
          } else {
            this.settingsRootList()
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
          .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: 20 + (this.embedded && !this.section ? this.bottomInset : 0) })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .clipContent(ContentClipMode.SAFE_AREA)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
    }.width('100%').height('100%').foregroundColor($r('app.color.ink')).backgroundColor($r('app.color.group'))
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    }
  }

  @Builder
  settingsRootList() {
            Row({ space: Space.xs }) {
              Image($r('app.media.ui_search'))
                .width(16)
                .height(16)
                .opacity(0.6)
                .accessibilityLevel('no')
              TextInput({ placeholder: '搜索设置', text: this.query })
                .layoutWeight(1)
                .height(40)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor(Color.Transparent)
                .padding(0)
                .accessibilityText('搜索设置')
                .onChange(value => this.query = value)
            }
            .width('100%')
            .padding({ left: Space.sm, right: Space.sm })
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.button)
            .margin({ top: Space.xxs, bottom: Space.xs })
            .alignItems(VerticalAlign.Center)

            if (settingsMatch(this.query, '连接与项目 环境 连接 路径 T3 Connect 云 中继 账号 登录 远程 项目 归档 恢复 删除')) {
              Text('连接与项目')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.sm, bottom: 5 })
                .width('100%')
              Column() {
                if (this.cloudConfigured) {
                  Button({ type: ButtonType.Normal }) {
                    Row({ space: 10 }) {
                      Column({ space: 2 }) {
                        Text('T3 Connect').fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular).width('100%')
                        Text(this.cloudSignedIn ?
                          (this.cloudAccountLabel || '已登录') + (this.cloudCustomConfig ? ' · 自定义中继' : '') :
                          '登录以跨网络访问已链接的机器')
                          .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
                          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                      Text(this.cloudSignedIn ? '已登录' : '未登录').fontSize(FontSize.callout)
                        .fontColor(this.cloudSignedIn ? $r('app.color.primary_text') : $r('app.color.muted'))
                      Image($r('app.media.ui_chevron_right')).width(Sizes.chevron).height(Sizes.chevron).opacity(0.6).accessibilityLevel('no')
                    }.width('100%').padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs }).constraintSize({ minHeight: Sizes.formRowMin })
                  }.width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
                    .onClick(() => this.onCloudAccount())
                }
                Button({ type: ButtonType.Normal }) {
                  Row({ space: 10 }) {
                    Column({ space: 2 }) {
                      Text('环境').fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular).width('100%')
                      Text('连接、路径与 T3 Connect').fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
                    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                    Text(String(this.environmentCount)).fontSize(FontSize.callout).fontColor($r('app.color.muted'))
                    Image($r('app.media.ui_chevron_right')).width(Sizes.chevron).height(Sizes.chevron).opacity(0.6).accessibilityLevel('no')
                  }.width('100%').padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs }).constraintSize({ minHeight: Sizes.formRowMin })
                }.width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
                  .border({ width: { top: this.cloudConfigured ? Sizes.hairline : 0 }, color: { top: $r('app.color.separator') } })
                  .onClick(() => this.onEnvironments())
                Button({ type: ButtonType.Normal }) {
                  Row({ space: 10 }) {
                    Column({ space: 2 }) {
                      Text('项目').fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular).width('100%')
                      Text('管理工作区与项目').fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
                    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                    Text(String(this.projectCount)).fontSize(FontSize.callout).fontColor($r('app.color.muted'))
                    Image($r('app.media.ui_chevron_right')).width(Sizes.chevron).height(Sizes.chevron).opacity(0.6).accessibilityLevel('no')
                  }.width('100%').padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs }).constraintSize({ minHeight: Sizes.formRowMin })
                }.width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
                  .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                  .onClick(() => this.onProjects())
                Button({ type: ButtonType.Normal }) {
                  Row({ space: 10 }) {
                    Column({ space: 2 }) {
                      Text('归档会话').fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular).width('100%')
                      Text('恢复或删除已归档会话').fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
                    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                    Text(String(this.archivedCount)).fontSize(FontSize.callout).fontColor($r('app.color.muted'))
                    Image($r('app.media.ui_chevron_right')).width(Sizes.chevron).height(Sizes.chevron).opacity(0.6).accessibilityLevel('no')
                  }.width('100%').padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs }).constraintSize({ minHeight: Sizes.formRowMin })
                }.width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
                  .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                  .onClick(() => this.onArchive())
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            }

            if (settingsMatch(this.query, '项目分组 仓库 路径 独立')) {
              Text('项目分组')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.sm, bottom: 5 })
                .width('100%')
              Column() {
                this.choice('按仓库分组', '同一仓库的多个工作区合并显示。', 'repository', true)
                this.choice('按仓库路径分组', '同一仓库的不同路径保持分开。', 'repository_path', false)
                this.choice('保持独立', '每个工作区单独显示。', 'separate', false)
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
              Text('项目分组使用本机偏好；会话固定/活跃顺序由服务端保存。')
                .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                .width('100%').padding({ left: 6, right: 6, top: 6 })
            }

            if (this.anyVisible(this.workspaceSectionKeywords())) {
              this.sectionLabel('会话与工作区')
              Column() {
                if (settingsMatch(this.query, '工作中 Working 会话 分组 排序')) {
                  FormRow({
                    label: '工作中分组',
                    subtitle: '开启后将运行中的会话单独分组，活跃会话按返回时间排序。',
                    kind: 'switch',
                    isFirst: this.isFirstVisible(this.workspaceSectionKeywords(), 0),
                    checked: this.workingShelfEnabled,
                    disabled: this.savingWorkingShelf,
                    onToggle: () => { void this.changeWorkingShelf(); }
                  })
                }
                if (settingsMatch(this.query, WORKTREE_STORAGE_SEARCH)) {
                  this.row('工作树存储', '目录位置与自动清理规则', '', this.isFirstVisible(this.workspaceSectionKeywords(), 1), () => this.section = 'worktree-storage')
                }
                if (settingsMatch(this.query, SOURCE_CONTROL_SEARCH)) {
                  this.row('源码管理', '克隆布局、项目目录、自动拉取与合并署名', '', this.isFirstVisible(this.workspaceSectionKeywords(), 2), () => this.section = 'source-control')
                }
                if (settingsMatch(this.query, '服务维护 更新 版本 数据库 存储 maintenance')) {
                  this.row('服务维护', '版本、数据库与更新状态', '', this.isFirstVisible(this.workspaceSectionKeywords(), 3), () => this.section = 'maintenance')
                }
                if (settingsMatch(this.query, '实验功能 Labs Beta 工作树')) {
                  this.row('实验功能', '按环境管理实验选项', '', this.isFirstVisible(this.workspaceSectionKeywords(), 4), () => this.section = 'labs')
                }
                if (settingsMatch(this.query, '自动归整 Settle 闲置 合并 会话')) {
                  this.row('自动归整会话', '合并与闲置会话的自动整理规则', '', this.isFirstVisible(this.workspaceSectionKeywords(), 5), () => this.section = 'auto-settle')
                }
                if (settingsMatch(this.query, '新任务 默认 权限 工作区 流式 浏览器')) {
                  this.row('新任务默认设置', '当前环境的权限、工作区与响应行为', '', this.isFirstVisible(this.workspaceSectionKeywords(), 6), () => this.section = 'thread-defaults')
                }
                if (settingsMatch(this.query, '最近项目 上次 使用项目 新任务 默认 last project')) {
                  FormRow({
                    label: '使用最近项目',
                    subtitle: '开启后优先使用当前或筛选的项目，其次使用最近项目。',
                    kind: 'switch',
                    isFirst: this.isFirstVisible(this.workspaceSectionKeywords(), 7),
                    checked: this.useLastProject,
                    disabled: this.savingLastProject,
                    onToggle: () => { void this.changeUseLastProject(); }
                  })
                }
                if (settingsMatch(this.query, '子会话 侧聊 子智能体 链接会话 打开方式 面板 主视图 sideThreadOpenTarget')) {
                  this.row('子会话打开方式', '子智能体、侧聊与链接会话',
                    workspacePrefs.sideThreadOpenTarget === 'main' ? '主视图' : '面板',
                    this.isFirstVisible(this.workspaceSectionKeywords(), 8),
                    () => this.section = 'side-thread-open')
                }
                if (settingsMatch(this.query, ISSUE_TRACKERS_SEARCH)) {
                  this.row('议题追踪器', 'Linear、Jira 凭证连接与项目绑定', '',
                    this.isFirstVisible(this.workspaceSectionKeywords(), 9),
                    () => this.section = 'issue-trackers')
                }
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            }

            if (this.anyVisible(this.envSectionKeywords())) {
              this.sectionLabel('环境设置')
              Column() {
                if (settingsMatch(this.query, WORKTREE_SEARCH)) {
                  this.row('工作树', '远程起点、子模块与分支命名', '', this.isFirstVisible(this.envSectionKeywords(), 0), () => this.section = 'worktrees')
                }
                if (settingsMatch(this.query, 'Provider 模型 账号 登录 HTTP 配额源 限额 quota usageLimitSources')) {
                  this.row('Provider 与模型', '模型目录、登录与 HTTP 配额源', '', this.isFirstVisible(this.envSectionKeywords(), 1), () => this.section = 'providers')
                }
                if (settingsMatch(this.query, TOOLS_MCP_SEARCH)) {
                  this.row('工具与 MCP', 'MCP Gateway 登录、技能与服务发现', '', this.isFirstVisible(this.envSectionKeywords(), 2), () => this.section = 'tools')
                }
                if (settingsMatch(this.query, '会话 后续消息 排队 引导')) {
                  this.row('后续消息', '运行中消息的处理方式', '', this.isFirstVisible(this.envSectionKeywords(), 3), () => this.section = 'followup')
                }
                if (settingsMatch(this.query, '键盘 快捷键')) {
                  this.row('键盘快捷键', '查看可用的键盘操作', '', this.isFirstVisible(this.envSectionKeywords(), 4), () => this.section = 'keyboard')
                }
                if (settingsMatch(this.query, VOICE_SEARCH)) {
                  this.row('语音输入', '端侧离线、宿主机模型、云端转写与文本润色', this.voiceDestinationSummary(),
                    this.isFirstVisible(this.envSectionKeywords(), 5), () => this.section = 'voice')
                }
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            }

            if (this.anyVisible(this.notifyToolsKeywords())) {
              this.sectionLabel('通知与记录')
              Column() {
                if (settingsMatch(this.query, '通知 提醒 完成 任务 在线')) {
                  this.row('任务通知', '在线提醒、Push Kit 令牌与会话定位', '', this.isFirstVisible(this.notifyToolsKeywords(), 0), () => this.section = 'notifications')
                }
                if (settingsMatch(this.query, '用量 限额 费用 usage HTTP 配额源 quota')) {
                  this.row('用量与限额', '当前环境的历史用量、账号限额与 HTTP 配额源', '', this.isFirstVisible(this.notifyToolsKeywords(), 1), () => this.section = 'usage')
                }
                if (settingsMatch(this.query, '定时任务 计划 scheduled')) {
                  this.row('定时任务', '查看与管理当前环境的计划', '', this.isFirstVisible(this.notifyToolsKeywords(), 2), () => this.section = 'schedules')
                }
                if (settingsMatch(this.query, '存储 缓存 清理 临时 文件')) {
                  this.row('客户端存储', '按环境清理旧临时分享文件', '', this.isFirstVisible(this.notifyToolsKeywords(), 3), () => this.section = 'storage')
                }
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            }

            if (settingsMatch(this.query, '外观 主题 浅色 深色 系统')) {
              this.sectionLabel('外观')
              Column() {
                this.appearanceChoice('跟随系统', '随设备外观自动切换', 'system', true)
                this.appearanceChoice('浅色', '明亮背景', 'light', false)
                this.appearanceChoice('深色', '低亮度背景', 'dark', false)
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
                .enabled(!this.savingAppearance)
            }

            if (settingsMatch(this.query, ORIENTATION_SEARCH)) {
              this.sectionLabel('屏幕方向与横屏视图')
              Column() {
                this.orientationChoice('跟随系统旋转', '尊重控制中心方向锁，横屏或宽屏自动进入双栏', 'auto', true)
                this.orientationChoice('锁定横屏', '始终保持横屏双栏视图，不受方向锁限制', 'landscape', false)
                this.orientationChoice('锁定竖屏', '始终保持单栏竖屏视图', 'portrait', false)
                if (this.orientationNotice) {
                  Text(this.orientationNotice)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.danger'))
                    .width('100%')
                    .padding({ left: 14, right: 14, bottom: Space.xs })
                }
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
                .enabled(!this.savingOrientation)
              Text('也可以点击顶栏或左侧导航栏的旋转按钮快速切换横竖屏，横屏时可随时折叠左侧栏。')
                .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                .width('100%').padding({ left: 6, right: 6, top: 6 })
            }

            if (settingsMatch(this.query, CODE_APPEARANCE_SEARCH)) {
              Column() {
                Column({ space: Space.xs }) {
                  Text('代码与差异字号 · ' + this.visibleCodeFontSize() + (this.codeFontSize === null ? '（默认）' : ''))
                    .fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular).fontColor($r('app.color.ink')).width('100%')
                  Row({ space: 4 }) {
                    Button('A−').backgroundColor($r('app.color.card')).fontColor($r('app.color.ink')).fontSize(FontSize.callout).fontWeight(Weight.medium)
                      .borderRadius(7).layoutWeight(1).constraintSize({ minHeight: 34 }).padding({ left: 4, right: 4 })
                      .enabled(!this.savingCodeAppearance && this.visibleCodeFontSize() > MIN_CODE_FONT_SIZE)
                      .accessibilityText('减小代码字号').onClick(() => { void this.changeCodeFontSize(this.visibleCodeFontSize() - 1); })
                    Button('A+').backgroundColor($r('app.color.card')).fontColor($r('app.color.ink')).fontSize(FontSize.callout).fontWeight(Weight.medium)
                      .borderRadius(7).layoutWeight(1).constraintSize({ minHeight: 34 }).padding({ left: 4, right: 4 })
                      .enabled(!this.savingCodeAppearance && this.visibleCodeFontSize() < MAX_CODE_FONT_SIZE)
                      .accessibilityText('放大代码字号').onClick(() => { void this.changeCodeFontSize(this.visibleCodeFontSize() + 1); })
                    Button('恢复默认').backgroundColor($r('app.color.card')).fontColor($r('app.color.ink')).fontSize(FontSize.callout).fontWeight(Weight.medium)
                      .borderRadius(7).layoutWeight(2).constraintSize({ minHeight: 34 }).padding({ left: 4, right: 4 })
                      .enabled(!this.savingCodeAppearance && this.codeFontSize !== null)
                      .onClick(() => { void this.changeCodeFontSize(null); })
                  }.width('100%').padding(2).backgroundColor($r('app.color.group')).borderRadius(9)
                  if (this.codeFontNotice) {
                    Text(this.codeFontNotice).fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.danger')).width('100%')
                  }
                }.width('100%').padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm }).alignItems(HorizontalAlign.Start)

                FormRow({
                  label: '代码自动换行',
                  kind: 'switch',
                  checked: this.codeWordBreak,
                  disabled: this.savingCodeAppearance,
                  onToggle: () => { void this.changeCodeWordBreak(); }
                })
              }
              .width('100%')
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.card)
              .clip(true)
              .margin({ top: Space.sm })
            }

            if (settingsMatch(this.query, '帮助 诊断 复制 版本 关于 许可 开源 隐私 声明 码度 LessAgent')) {
              this.sectionLabel('帮助与信息')
              Column() {
                this.row('诊断', '查看并复制安全摘要', '', true, () => this.section = 'diagnostics')
                this.row('关于', '码度（LessAgent）版本与声明', this.version, false, () => this.section = 'about')
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            }

            if (this.query.trim() && !settingsMatch(this.query, '连接与项目 环境 连接 路径 T3 Connect 云 中继 账号 登录 远程 项目 归档 恢复 删除') &&
              !settingsMatch(this.query, '项目分组 仓库 路径 独立') && !settingsMatch(this.query, '外观 主题 浅色 深色 系统') &&
              !settingsMatch(this.query, ORIENTATION_SEARCH) &&
              !settingsMatch(this.query, CODE_APPEARANCE_SEARCH) &&
              !settingsMatch(this.query, '帮助 诊断 复制 版本 关于 许可 开源 隐私 声明 码度 LessAgent') &&
              !settingsMatch(this.query, '工作中 Working 会话 分组 排序') &&
              !settingsMatch(this.query, WORKTREE_STORAGE_SEARCH) &&
              !settingsMatch(this.query, SOURCE_CONTROL_SEARCH) &&
              !settingsMatch(this.query, '服务维护 更新 版本 数据库 存储 maintenance') &&
              !settingsMatch(this.query, '实验功能 Labs Beta 工作树') &&
              !settingsMatch(this.query, '自动归整 Settle 闲置 合并 会话') &&
              !settingsMatch(this.query, '新任务 默认 权限 工作区 流式 浏览器') &&
              !settingsMatch(this.query, '最近项目 上次 使用项目 新任务 默认 last project') &&
              !settingsMatch(this.query, '子会话 侧聊 子智能体 链接会话 打开方式 面板 主视图 sideThreadOpenTarget') &&
              !settingsMatch(this.query, ISSUE_TRACKERS_SEARCH) &&
              !settingsMatch(this.query, WORKTREE_SEARCH) && !settingsMatch(this.query, '通知 提醒 完成 任务 在线') &&
              !settingsMatch(this.query, 'Provider 模型 账号 登录 HTTP 配额源 限额 quota usageLimitSources') && !settingsMatch(this.query, '会话 后续消息 排队 引导') &&
              !settingsMatch(this.query, '键盘 快捷键') && !settingsMatch(this.query, VOICE_SEARCH) && !settingsMatch(this.query, '用量 限额 费用 usage HTTP 配额源 quota') &&
              !settingsMatch(this.query, '定时任务 计划 scheduled') && !settingsMatch(this.query, '存储 缓存 清理 临时 文件')) {
              GroupCard() {
                Text('没有匹配的设置')
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.muted'))
                  .textAlign(TextAlign.Center)
                  .width('100%')
                  .padding({ left: 14, right: 14, top: Space.md, bottom: Space.md })
              }
            }
  }
}
