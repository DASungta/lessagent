import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { FontSize, LineHeight, Sizes, Space } from '../common/Theme';
import { EnvironmentEntry } from '../protocol/Environment';
import { agentFeedbackModeLabel } from '../protocol/AgentFeedback';
import { LabsField, LabsSettingKey, LabsSettings, readLabsSettings, writeLabsSetting } from '../protocol/LabsSettings';
import { T3Client } from '../services/T3Client';
import {
  setBoringSidebarEnabled,
  setSidebarThreadGroupTint,
  workspacePrefs
} from '../services/WorkspacePrefs';

@Component
export struct LabsSettingsPanel {
  @Prop environments: EnvironmentEntry[] = [];
  connectionFor: (localId: string) => T3Client | undefined = () => undefined;
  onBack: () => void = () => {};
  @State selectedLocalId: string = '';
  @State snapshot: LabsSettings | undefined = undefined;
  @State busy: boolean = false;
  @State message: string = '';
  @State needsRefresh: boolean = false;
  @State boringSidebarEnabled: boolean = workspacePrefs.boringSidebarEnabled === true;
  @State sidebarThreadGroupTint: boolean = workspacePrefs.sidebarThreadGroupTint === true;
  @State savingLocalPref: boolean = false;
  @State localMessage: string = '';
  private epoch: number = 0;

  aboutToAppear(): void {
    this.boringSidebarEnabled = workspacePrefs.boringSidebarEnabled === true;
    this.sidebarThreadGroupTint = workspacePrefs.sidebarThreadGroupTint === true;
    this.selectedLocalId = this.machines().find((entry: EnvironmentEntry) =>
      this.connectionFor(entry.localId)?.ready)?.localId || this.machines()[0]?.localId || '';
    this.busy = false;
    void this.refresh();
  }
  aboutToDisappear(): void { this.epoch++; }

  private machines(): EnvironmentEntry[] {
    return this.environments.filter((entry: EnvironmentEntry) => entry.enabled && !entry.deleting && !entry.pendingBase && !!entry.environmentId);
  }
  private options(): SelectOption[] {
    return this.machines().map((entry: EnvironmentEntry): SelectOption => ({ value: entry.label }));
  }
  private target(): EnvironmentEntry | undefined {
    return this.machines().find((entry: EnvironmentEntry) => entry.localId === this.selectedLocalId);
  }
  private current(entry: EnvironmentEntry, connection: T3Client, epoch: number): boolean {
    const target = this.target();
    return this.epoch === epoch && connection.ready && target?.localId === entry.localId &&
      target.environmentId === entry.environmentId && this.connectionFor(entry.localId) === connection;
  }
  private chooseMachine(index: number): void {
    const entry = this.machines()[index];
    if (!entry || this.busy || entry.localId === this.selectedLocalId) return;
    this.selectedLocalId = entry.localId;
    this.snapshot = undefined;
    void this.refresh();
  }
  private async refresh(): Promise<void> {
    if (this.busy) return;
    const entry = this.target();
    const connection = entry ? this.connectionFor(entry.localId) : undefined;
    if (!entry || !connection?.ready) {
      this.snapshot = undefined;
      this.message = this.machines().length > 0 ? '请连接选中的环境后刷新' : '请先连接一个环境';
      return;
    }
    if (connection.canScope('settings:write') === undefined && typeof connection.refreshSessionAccess === 'function') {
      void connection.refreshSessionAccess();
    }
    const epoch = ++this.epoch;
    this.busy = true;
    this.message = '';
    try {
      const result = await readLabsSettings(connection, entry.environmentId);
      if (this.current(entry, connection, epoch)) {
        this.snapshot = result;
        this.needsRefresh = false;
        this.syncWorkflowsEnabled(connection, result);
      }
    } catch (_) {
      if (this.epoch === epoch) {
        this.needsRefresh = true;
        this.message = '读取失败，请检查连接后刷新';
      }
    } finally {
      if (this.epoch === epoch) this.busy = false;
    }
  }
  private syncWorkflowsEnabled(connection: T3Client, result: LabsSettings): void {
    let changed = false;
    if (result.workflowsEnabled.value !== undefined && connection.workflowsEnabled !== result.workflowsEnabled.value) {
      connection.workflowsEnabled = result.workflowsEnabled.value;
      changed = true;
    }
    if (result.threadGroupsEnabled !== undefined &&
      result.threadGroupsEnabled.value !== undefined &&
      connection.threadGroupsEnabled !== result.threadGroupsEnabled.value) {
      connection.threadGroupsEnabled = result.threadGroupsEnabled.value;
      changed = true;
    }
    if (changed) {
      connection.onUpdate();
    }
  }
  private field(key: LabsSettingKey): LabsField | undefined {
    if (key === 'linkedEnvironmentsEnabled') return this.snapshot?.linkedEnvironmentsEnabled;
    if (key === 'fastWorktreeCheckout') return this.snapshot?.fastWorktreeCheckout;
    if (key === 'threadGroupsEnabled') return this.snapshot?.threadGroupsEnabled;
    return this.snapshot?.workflowsEnabled;
  }
  private canEdit(key: LabsSettingKey): boolean {
    const entry = this.target();
    const connection = entry ? this.connectionFor(entry.localId) : undefined;
    const field = this.field(key);
    return !this.busy && !this.needsRefresh && !!entry && !!connection?.ready &&
      entry.environmentId === this.snapshot?.environmentId &&
      connection.canScope('settings:write') === true && field?.value !== undefined && !field.locked;
  }
  private async toggleSetting(key: LabsSettingKey): Promise<void> {
    const entry = this.target();
    const connection = entry ? this.connectionFor(entry.localId) : undefined;
    if (!entry || !connection || !this.canEdit(key)) return;
    const value = this.field(key)?.value !== true;
    const epoch = ++this.epoch;
    this.busy = true;
    this.message = '';
    try {
      const result = await writeLabsSetting(connection, entry.environmentId, key, value);
      if (this.current(entry, connection, epoch)) {
        this.snapshot = result;
        this.syncWorkflowsEnabled(connection, result);
        this.message = '已保存并核对服务端结果';
      }
    } catch (_) {
      if (this.epoch === epoch) {
        this.needsRefresh = true;
        this.message = '修改未确认，请刷新核对';
      }
    } finally {
      if (this.epoch === epoch) this.busy = false;
    }
  }
  private canEditFeedback(): boolean {
    const entry = this.target();
    const connection = entry ? this.connectionFor(entry.localId) : undefined;
    const field = this.snapshot?.agentFeedback;
    return !this.busy && !this.needsRefresh && !!entry && !!connection?.ready &&
      entry.environmentId === this.snapshot?.environmentId &&
      connection.canScope('settings:write') === true && field?.value !== undefined && !field.locked;
  }
  private writeAccessMessage(): string {
    const entry = this.target();
    const connection = entry ? this.connectionFor(entry.localId) : undefined;
    if (!connection || !connection.ready) return '';
    const allowed = connection.canScope('settings:write');
    if (allowed === false) return '当前连接仅可查看，无权修改实验设置';
    if (allowed !== true) return '正在确认当前连接权限，暂不可修改实验设置';
    return '';
  }

  @Builder
  setting(title: string, detail: string, key: LabsSettingKey, isFirst: boolean = false) {
    if (this.field(key)?.value !== undefined) {
      FormRow({
        kind: 'switch',
        label: title,
        subtitle: this.field(key)?.locked === true ? (detail + ' · ' + (this.snapshot?.managedBy || '') + ' 管理') : detail,
        checked: this.field(key)?.value === true,
        disabled: !this.canEdit(key),
        isFirst,
        onToggle: () => { void this.toggleSetting(key); }
      })
    }
  }

  private async toggleBoringSidebar(): Promise<void> {
    if (this.savingLocalPref) return;
    const next = !this.boringSidebarEnabled;
    this.savingLocalPref = true;
    this.localMessage = '';
    try {
      await setBoringSidebarEnabled(next);
      this.boringSidebarEnabled = workspacePrefs.boringSidebarEnabled === true;
    } catch (_) {
      this.boringSidebarEnabled = workspacePrefs.boringSidebarEnabled === true;
      this.localMessage = '侧栏设置保存失败，请重试';
    } finally {
      this.savingLocalPref = false;
    }
  }

  private async toggleSidebarGroupTint(): Promise<void> {
    if (this.savingLocalPref) return;
    const next = !this.sidebarThreadGroupTint;
    this.savingLocalPref = true;
    this.localMessage = '';
    try {
      await setSidebarThreadGroupTint(next);
      this.sidebarThreadGroupTint = workspacePrefs.sidebarThreadGroupTint === true;
    } catch (_) {
      this.sidebarThreadGroupTint = workspacePrefs.sidebarThreadGroupTint === true;
      this.localMessage = '分组背景设置保存失败，请重试';
    } finally {
      this.savingLocalPref = false;
    }
  }

  private isFirstBetaSetting(key: LabsSettingKey): boolean {
    const order: LabsSettingKey[] = [
      'threadGroupsEnabled',
      'linkedEnvironmentsEnabled',
      'fastWorktreeCheckout',
      'workflowsEnabled'
    ];
    for (let i = 0; i < order.length; i += 1) {
      const candidate = order[i];
      if (candidate === key) return true;
      if (this.field(candidate)?.value !== undefined) return false;
    }
    return false;
  }

  build() {
    Column({ space: 0 }) {
      TopBar({ title: '实验室', showBack: true, backLabel: '返回设置', onBack: () => this.onBack() }) {
        AppButton({ label: '刷新', kind: 'text', disabled: this.busy, onTap: () => { void this.refresh(); } })
      }
      Scroll() {
        Column({ space: 0 }) {
          GroupCard({
            title: '侧栏（本机）',
            footnote: '将活跃会话按项目文件夹分组展示。固定会话保持在顶部，暂缓与已完成会话保持在文件夹下方。'
          }) {
            FormRow({
              kind: 'switch',
              label: '按项目文件夹分组（Boring sidebar）',
              checked: this.boringSidebarEnabled,
              disabled: this.savingLocalPref,
              isFirst: true,
              onToggle: () => { void this.toggleBoringSidebar(); }
            })
            FormRow({
              kind: 'switch',
              label: '分组配色背景',
              subtitle: '为配置了彩色图标的会话分组显示柔和底色。',
              checked: this.sidebarThreadGroupTint,
              disabled: this.savingLocalPref,
              isFirst: false,
              onToggle: () => { void this.toggleSidebarGroupTint(); }
            })
          }
          if (this.localMessage) {
            Text(this.localMessage).fontSize(FontSize.callout).fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.machines().length > 0) {
            GroupCard({ title: '目标环境' }) {
              Column() {
                Row({ space: 10 }) {
                  Text('环境').fontSize(FontSize.body).fontColor($r('app.color.ink')).flexShrink(0)
                  Select(this.options()).layoutWeight(1).constraintSize({ minHeight: 38 })
                    .selected(this.machines().findIndex((entry: EnvironmentEntry) => entry.localId === this.selectedLocalId))
                    .value(this.target()?.label || '选择环境').enabled(!this.busy).accessibilityText('实验设置环境')
                    .backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
                    .onSelect((index: number) => this.chooseMachine(index))
                }.width('100%').alignItems(VerticalAlign.Center)
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
              .justifyContent(FlexAlign.Center)
            }
          }
          if (this.busy) {
            Text('正在同步…').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.message) {
            Text(this.message).fontSize(FontSize.callout).fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.snapshot) {
            if (this.writeAccessMessage()) {
              Text(this.writeAccessMessage()).fontSize(FontSize.callout).fontColor($r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
            }
            if (this.snapshot.threadGroupsEnabled.value === undefined &&
              this.snapshot.linkedEnvironmentsEnabled.value === undefined &&
              this.snapshot.fastWorktreeCheckout.value === undefined &&
              this.snapshot.workflowsEnabled.value === undefined &&
              this.snapshot.agentFeedback.value === undefined) {
              GroupCard() {
                FormRow({ kind: 'value', label: '当前环境未提供实验功能', value: '', valueMuted: true, chevron: false, isFirst: true })
              }
            } else {
              if (this.snapshot.threadGroupsEnabled.value !== undefined ||
                this.snapshot.linkedEnvironmentsEnabled.value !== undefined ||
                this.snapshot.fastWorktreeCheckout.value !== undefined ||
                this.snapshot.workflowsEnabled.value !== undefined) {
                GroupCard({ title: '实验功能（Beta）' }) {
                  this.setting('会话分组（Beta）', '长按会话可加入、移至或移出分组。分叉与代理发起的会话自动同组，子智能体保持独立。',
                    'threadGroupsEnabled', this.isFirstBetaSetting('threadGroupsEnabled'))
                  this.setting('关联环境（Beta）', '允许代理通过已建立的关联在不同环境工作。关闭后，已运行的任务可继续完成。',
                    'linkedEnvironmentsEnabled', this.isFirstBetaSetting('linkedEnvironmentsEnabled'))
                  this.setting('快速检出工作树（Beta）', 'Mac 使用缓存加快工作树检出。关闭后服务端清除检出缓存。',
                    'fastWorktreeCheckout', this.isFirstBetaSetting('fastWorktreeCheckout'))
                  this.setting('持久化工作流（Workflows）', '开启后可在首页工作流标签页查看运行时间线、回答工作流提问及恢复暂停任务。',
                    'workflowsEnabled', this.isFirstBetaSetting('workflowsEnabled'))
                }
              }
              if (this.snapshot.agentFeedback.value !== undefined) {
                GroupCard({
                  title: 'Agent 反馈',
                  footnote: 'Agent 反馈已移至「设置 → 服务维护」中统一管理。'
                }) {
                  FormRow({
                    kind: 'value',
                    label: '已移至服务维护',
                    subtitle: this.snapshot.agentFeedback.locked
                      ? '由 ' + (this.snapshot.managedBy || '组织') + ' 策略锁定，请在「设置 → 服务维护」查看'
                      : '请前往「设置 → 服务维护」调整 Agent 反馈模式',
                    value: agentFeedbackModeLabel(this.snapshot.agentFeedback.value),
                    valueMuted: true,
                    chevron: false,
                    isFirst: true
                  })
                }
              }
            }
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
