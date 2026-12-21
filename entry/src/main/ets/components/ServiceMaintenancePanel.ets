import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { FontSize, LineHeight, Sizes, Space } from '../common/Theme';
import { T3Client } from '../services/T3Client';
import { configEnvironmentId } from '../protocol/Wire';
import { AgentFeedbackMode } from '../protocol/AgentFeedback';
import { LabsSettings, readLabsSettings, writeAgentFeedbackMode } from '../protocol/LabsSettings';
import {
  DatabaseStorageView, ReleaseCheck, ServiceMaintenance, canRequestDatabaseReclaim, checkServiceRelease,
  readDatabaseStorage, readMaintenance, requestDatabaseReclaim, verifyDatabaseReclaim
} from '../protocol/ServiceMaintenance';

@Component
export struct ServiceMaintenancePanel {
  connection: T3Client | undefined = undefined;
  onBack: () => void = () => {};
  @State info: ServiceMaintenance | undefined = undefined;
  @State database: DatabaseStorageView | undefined = undefined;
  @State databaseStatus: string = '';
  @State message: string = '';
  @State release: ReleaseCheck | undefined = undefined;
  @State reclaimNeedsRefresh: boolean = false;
  @State busy: boolean = false;
  @State feedbackMode: AgentFeedbackMode | undefined = undefined;
  @State feedbackLocked: boolean = false;
  @State feedbackManagedBy: string = '组织';
  @State feedbackEnvironmentId: string = '';
  @State feedbackNeedsRefresh: boolean = false;
  @State feedbackBusy: boolean = false;
  @State feedbackMessage: string = '';
  private epoch: number = 0;

  aboutToAppear(): void {
    this.busy = false;
    void this.refresh();
  }
  aboutToDisappear(): void { this.epoch++; }

  private environmentId(connection: T3Client): string {
    if (!connection.ready) return '';
    return configEnvironmentId(connection.config);
  }
  private current(connection: T3Client, environmentId: string, epoch: number): boolean {
    return this.epoch === epoch && this.connection === connection && this.environmentId(connection) === environmentId;
  }
  private async refresh(): Promise<void> {
    if (this.busy || this.feedbackBusy) return;
    this.info = undefined;
    this.database = undefined;
    this.release = undefined;
    this.databaseStatus = '';
    this.message = '';
    this.feedbackMode = undefined;
    this.feedbackLocked = false;
    this.feedbackEnvironmentId = '';
    this.feedbackMessage = '';
    const connection = this.connection;
    const environmentId = connection ? this.environmentId(connection) : '';
    if (!connection || !environmentId) { this.message = '请先连接一个环境'; return; }
    if (connection.canScope('settings:write') === undefined && typeof connection.refreshSessionAccess === 'function') {
      void connection.refreshSessionAccess();
    }
    const epoch = ++this.epoch;
    this.busy = true;
    try {
      const info = await readMaintenance(connection, environmentId);
      if (!this.current(connection, environmentId, epoch)) return;
      this.info = info;
      try {
        const labsSnapshot: LabsSettings = await readLabsSettings(connection, environmentId);
        if (this.current(connection, environmentId, epoch)) {
          this.feedbackMode = labsSnapshot.agentFeedback.value;
          this.feedbackLocked = labsSnapshot.agentFeedback.locked;
          this.feedbackManagedBy = labsSnapshot.managedBy || '组织';
          this.feedbackEnvironmentId = labsSnapshot.environmentId;
          this.feedbackNeedsRefresh = false;
        }
      } catch (_) {
        if (this.epoch === epoch) {
          this.feedbackMode = undefined;
          this.feedbackLocked = false;
        }
      }
      if (!this.current(connection, environmentId, epoch)) return;
      if (!info.databaseSupported) {
        this.databaseStatus = '当前服务未提供数据库存储状态';
      } else {
        this.databaseStatus = '正在读取数据库存储…';
        try {
          const database = await readDatabaseStorage(connection, info);
          if (!this.current(connection, environmentId, epoch)) return;
          if (database === null) this.databaseStatus = '服务端暂无数据库存储状态';
          else { this.database = database; this.databaseStatus = ''; this.reclaimNeedsRefresh = false; }
        } catch (_) {
          if (this.epoch === epoch) this.databaseStatus = '数据库存储读取失败，请刷新重试';
        }
      }
    } catch (_) {
      if (this.epoch === epoch) this.message = '维护信息读取失败，请检查连接与权限后刷新';
    } finally {
      if (this.epoch === epoch) this.busy = false;
    }
  }
  private canReclaim(): boolean {
    const connection = this.connection;
    return !this.busy && !this.reclaimNeedsRefresh && !!connection &&
      this.environmentId(connection) === this.info?.environmentId &&
      connection.canScope('environment:maintain') === true && canRequestDatabaseReclaim(this.database);
  }
  private confirmReclaim(): void {
    const connection = this.connection;
    const info = this.info;
    if (!connection || !info || !this.canReclaim()) return;
    const generation = connection.generationValue();
    AlertDialog.show({
      title: '回收数据库空间？',
      message: '服务会整理数据库以回收空闲空间，不会删除会话。此操作会重启服务，并中断正在运行的任务。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '回收并重启',
        action: () => {
          if (this.connection === connection && this.info === info && connection.generationValue() === generation) {
            void this.reclaim(connection, info.environmentId);
          }
        }
      }
    });
  }
  private async reclaim(connection: T3Client, environmentId: string): Promise<void> {
    if (!this.canReclaim()) return;
    const epoch = ++this.epoch;
    this.busy = true;
    this.message = '正在重新核对数据库存储…';
    const stillSelected = (): boolean => this.epoch === epoch && this.connection === connection;
    try {
      const generation = await requestDatabaseReclaim(connection, environmentId, stillSelected);
      if (!stillSelected()) return;
      this.reclaimNeedsRefresh = true;
      this.message = '服务已受理，等待重连后核对数据库存储…';
      const database = await verifyDatabaseReclaim(connection, environmentId, generation, stillSelected);
      if (!this.current(connection, environmentId, epoch)) return;
      this.database = database === null ? undefined : database;
      this.databaseStatus = database === null ? '服务端暂无数据库存储状态' : '';
      this.reclaimNeedsRefresh = !database || !database.incrementalVacuumEnabled;
      this.message = database?.reclaimFailed ? '服务报告数据库整理失败，请刷新核对' :
        database?.incrementalVacuumEnabled ? '已重新读取数据库存储，增量回收已开启' :
          '未能确认整理结果，请刷新核对';
    } catch (_) {
      if (stillSelected()) {
        this.reclaimNeedsRefresh = true;
        this.message = '回收未确认，请在服务可用后刷新核对';
      }
    } finally {
      if (stillSelected()) this.busy = false;
    }
  }

  private canCheck(): boolean {
    return !this.busy && !!this.info?.registrySpec && !this.info.updatesManagedBy &&
      !!this.connection && this.environmentId(this.connection) === this.info.environmentId &&
      this.connection.canScope('orchestration:read') !== false && this.connection.canScope('environment:maintain') === true;
  }
  private async check(): Promise<void> {
    const connection = this.connection;
    const info = this.info;
    if (!connection || !info || !this.canCheck()) return;
    const epoch = ++this.epoch;
    this.busy = true;
    this.release = undefined;
    this.message = '正在查询发布版本…';
    try {
      const result = await checkServiceRelease(connection, info.environmentId);
      if (this.current(connection, info.environmentId, epoch)) {
        this.release = result;
        this.message = '';
      }
    } catch (_) {
      if (this.epoch === epoch) this.message = '检查更新失败，请核对环境的连接、权限和发布源';
    } finally {
      if (this.epoch === epoch) this.busy = false;
    }
  }
  private updateMethod(): string {
    if (this.info?.updateMethod === 'boot-service') return '后台服务';
    if (this.info?.updateMethod === 'respawn') return '服务进程重启';
    if (this.info?.updateMethod === 'desktop-managed') return this.info.desktopCanUpdate ? '桌面应用管理' : '由桌面端处理';
    return '服务未提供';
  }
  private releaseSummary(): string {
    if (!this.release) return '';
    const release = this.release;
    if (release.registryVersion === null) return '环境发布源暂无此发布轨道';
    if (release.updateAvailable) return '可用版本 ' + release.registryVersion + '（检查时服务版本 ' + release.installedVersion + '）';
    return '发布源暂无较新版本（检查时服务版本 ' + release.installedVersion + '）';
  }
  private canEditFeedback(): boolean {
    const connection = this.connection;
    return !this.busy && !this.feedbackBusy && !this.feedbackNeedsRefresh && !!connection && connection.ready &&
      this.feedbackEnvironmentId.length > 0 && this.environmentId(connection) === this.feedbackEnvironmentId &&
      connection.canScope('settings:write') === true && this.feedbackMode !== undefined && !this.feedbackLocked;
  }
  private feedbackAccessMessage(): string {
    const connection = this.connection;
    if (!connection || !connection.ready || this.feedbackMode === undefined) return '';
    if (this.feedbackLocked) return '此项已由 ' + (this.feedbackManagedBy || '组织') + ' 策略锁定，无法修改';
    const allowed = connection.canScope('settings:write');
    if (allowed === false) return '当前连接仅可查看，无权修改 Agent 反馈设置';
    if (allowed !== true) return '正在确认当前连接权限，暂不可修改 Agent 反馈设置';
    return '';
  }
  private async chooseFeedbackMode(mode: AgentFeedbackMode): Promise<void> {
    const connection = this.connection;
    const environmentId = this.feedbackEnvironmentId;
    if (!connection || !environmentId || !this.canEditFeedback()) return;
    if (this.feedbackMode === mode) return;
    const epoch = ++this.epoch;
    this.feedbackBusy = true;
    this.feedbackMessage = '';
    try {
      const result = await writeAgentFeedbackMode(connection, environmentId, mode);
      if (this.current(connection, environmentId, epoch)) {
        this.feedbackMode = result.agentFeedback.value;
        this.feedbackLocked = result.agentFeedback.locked;
        this.feedbackManagedBy = result.managedBy || '组织';
        this.feedbackNeedsRefresh = false;
        this.feedbackMessage = '已保存并核对服务端结果';
      }
    } catch (_) {
      if (this.epoch === epoch) {
        this.feedbackNeedsRefresh = true;
        this.feedbackMessage = '修改未确认，请刷新核对';
      }
    } finally {
      if (this.epoch === epoch) this.feedbackBusy = false;
    }
  }

  build() {
    Column({ space: 0 }) {
      TopBar({ title: '服务维护', showBack: true, backLabel: '返回设置', onBack: () => this.onBack() }) {
        AppButton({ label: '刷新', kind: 'text', disabled: this.busy || this.feedbackBusy, onTap: () => { void this.refresh(); } })
      }
      Scroll() {
        Column({ space: 0 }) {
          if (this.busy && !this.info && !this.message) {
            Text('正在读取维护信息…').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.message) {
            Text(this.message).fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.info) {
            GroupCard({ title: '服务信息' }) {
              FormRow({ kind: 'value', label: '服务版本', value: this.info.version || '服务未提供', valueMuted: true, chevron: false, isFirst: true })
              FormRow({ kind: 'value', label: '安装方式', value: this.info.installation || '服务未提供', valueMuted: true, chevron: false })
              FormRow({ kind: 'value', label: '更新方式', value: this.updateMethod(), valueMuted: true, chevron: false })
              FormRow({
                kind: 'value',
                label: '重启后继续会话',
                value: this.info.restartContinuation === undefined ? '服务未提供' : this.info.restartContinuation ? '已开启' : '已关闭',
                valueMuted: true,
                chevron: false
              })
            }

            GroupCard({
              title: '数据库存储',
              footnote: this.database
                ? (this.database.incrementalVacuumEnabled ? '已启用自动回收，无需手动整理。'
                  : canRequestDatabaseReclaim(this.database)
                    ? (this.connection?.canScope('environment:maintain') === true ? '' : '当前连接没有维护权限。')
                    : (this.database.reclaimableBytes > 0 ? '当前服务不支持手动整理。' : '当前没有可回收空间。'))
                : ''
            }) {
              if (this.database) {
                FormRow({ kind: 'value', label: '数据库大小', value: String(this.database.databaseBytes) + ' 字节', valueMuted: true, chevron: false, isFirst: true })
                FormRow({ kind: 'value', label: '可回收空间', value: String(this.database.reclaimableBytes) + ' 字节', valueMuted: true, chevron: false })
                FormRow({ kind: 'value', label: '增量回收', value: this.database.incrementalVacuumEnabled ? '已开启' : '已关闭', valueMuted: true, chevron: false })
                if (!this.database.incrementalVacuumEnabled && canRequestDatabaseReclaim(this.database) &&
                  this.connection?.canScope('environment:maintain') === true) {
                  Column() {
                    AppButton({
                      label: '回收数据库空间',
                      kind: 'secondary',
                      fill: true,
                      compact: true,
                      disabled: !this.canReclaim(),
                      onTap: () => this.confirmReclaim()
                    })
                  }
                  .width('100%')
                  .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                  .constraintSize({ minHeight: Sizes.formRowMin })
                  .justifyContent(FlexAlign.Center)
                  .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                }
              } else if (this.databaseStatus) {
                FormRow({ kind: 'value', label: this.databaseStatus, value: '', valueMuted: true, chevron: false, isFirst: true })
              }
            }

            GroupCard({
              title: '更新检查',
              footnote: this.release ? this.releaseSummary() : ''
            }) {
              if (this.info.updatesManagedBy) {
                FormRow({ kind: 'value', label: this.info.updatesManagedBy + ' 管理服务更新', value: '', valueMuted: true, chevron: false, isFirst: true })
              } else if (!this.info.registrySpec) {
                FormRow({ kind: 'value', label: '此服务或发布轨道不支持检查更新', value: '', valueMuted: true, chevron: false, isFirst: true })
              } else if (this.connection?.canScope('environment:maintain') !== true) {
                FormRow({ kind: 'value', label: '当前连接没有维护权限', value: '', valueMuted: true, chevron: false, isFirst: true })
              } else {
                Column() {
                  AppButton({
                    label: '检查更新',
                    kind: 'secondary',
                    fill: true,
                    disabled: !this.canCheck(),
                    onTap: () => { void this.check(); }
                  })
                }
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                .constraintSize({ minHeight: Sizes.formRowMin })
                .justifyContent(FlexAlign.Center)
              }
            }

            if (this.feedbackMode !== undefined) {
              GroupCard({
                title: this.feedbackLocked
                  ? '诊断与 Agent 反馈（' + (this.feedbackManagedBy || '组织') + ' 管理）'
                  : '诊断与 Agent 反馈',
                footnote: this.feedbackMessage || this.feedbackAccessMessage()
              }) {
                FormRow({
                  kind: 'choice',
                  label: '关闭',
                  subtitle: 'Agent 不会向上游服务端团队发送任何问题反馈。',
                  checked: this.feedbackMode === 'off',
                  disabled: !this.canEditFeedback(),
                  isFirst: true,
                  onTap: () => { void this.chooseFeedbackMode('off'); }
                })
                FormRow({
                  kind: 'choice',
                  label: '仅我主动要求时',
                  subtitle: '默认模式。要求反馈时在会话中展示脱敏报告卡片，经您确认后才发送。',
                  checked: this.feedbackMode === 'on-request',
                  disabled: !this.canEditFeedback(),
                  isFirst: false,
                  onTap: () => { void this.chooseFeedbackMode('on-request'); }
                })
                FormRow({
                  kind: 'choice',
                  label: '自动上报',
                  subtitle: 'Agent 遇到服务端异常问题时也会自动发起上报。',
                  checked: this.feedbackMode === 'auto',
                  disabled: !this.canEditFeedback(),
                  isFirst: false,
                  onTap: () => { void this.chooseFeedbackMode('auto'); }
                })
              }
            }
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
