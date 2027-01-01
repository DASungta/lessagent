import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { StatusBadge } from './ui/StatusBadge';
import { ProviderLogo } from './ui/ProviderLogo';
import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import { common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { T3Client } from '../services/T3Client';
import { configEnvironmentId } from '../protocol/Wire';
import { ProviderView, ProviderModelView, ProviderAuthView, PROVIDER_CALLBACK_MAX_LENGTH,
  UsageLimitSourceEntry, UsageLimitSourceKind,
  providerCatalog, providerStatus, providerAuthView, providerAuthActive, providerAuthLabel,
  providerAuthCompletePayload, parseUsageLimitSources, buildAddUsageLimitSourcePatch,
  buildRemoveUsageLimitSourcePatch } from '../protocol/ProviderSettings';

interface ProviderAuthIdentityPayload { instanceId: string; }
interface ProviderAuthCancelPayload { instanceId: string; flowId: string; }
interface BrowserConsentResponse { type: string; action: string; }
interface ProviderBrowserConsentPayload {
  instanceId: string; flowId: string; interactionId: string; response: BrowserConsentResponse;
}
interface CallbackFlowIdentity {
  client: T3Client;
  environmentId: string;
  generation: number;
  instanceId: string;
  flowId: string;
  interactionId: string;
  authRevision: number;
  flowRevision: number;
}

@Component
export struct ProviderSettingsPanel {
  connection: T3Client | undefined = undefined;
  onBack: () => void = () => {};
  @State providers: ProviderView[] = [];
  @State usageSources: UsageLimitSourceEntry[] = [];
  @State addingSourceKind: string = '';
  @State sourceUrlInput: string = '';
  @State sourceKeyInput: string = '';
  @State sourceLabelInput: string = '';
  @State sourceSaving: boolean = false;
  @State sourceError: string = '';
  @State showHiddenModels: boolean = false;
  @State query: string = '';
  @State selectedId: string = '';
  @State auth: ProviderAuthView | undefined = undefined;
  @State busy: boolean = false;
  @State error: string = '';
  @State notice: string = '';
  @State mutationUnconfirmed: boolean = false;
  @State callbackInput: string = '';
  @State callbackInputBlocked: boolean = false;
  @State callbackSubmitting: boolean = false;
  @State callbackError: string = '';
  private callbackFlowKey: string = '';
  private callbackSubmittedFlowId: string = '';
  private callbackFlowRevision: number = 0;
  private authRevision: number = 0;
  private environmentId: string = '';
  @State private observedGeneration: number = -1;
  private stream: ((value: Object) => void) | undefined = undefined;
  private streamOwner: T3Client | undefined = undefined;
  private timer: number = 0;
  private alive: boolean = true;

  aboutToAppear(): void { this.alive = true; void this.load(false); }
  aboutToDisappear(): void { this.alive = false; this.stopWatch(); this.resetCallbackState(); this.auth = undefined; }
  private bumpFlowRevision(): void {
    this.callbackFlowRevision = (this.callbackFlowRevision || 0) + 1;
  }
  private resetCallbackState(): void {
    this.bumpFlowRevision();
    this.callbackInput = '';
    this.callbackInputBlocked = false;
    this.callbackSubmitting = false;
    this.callbackError = '';
    this.callbackFlowKey = '';
    this.callbackSubmittedFlowId = '';
  }
  private syncCallbackFlow(next: ProviderAuthView): void {
    const nextKey = next.instanceId + '\u0000' + next.flowId + '\u0000' + next.interactionId;
    if (nextKey !== this.callbackFlowKey || !providerAuthActive(next) || !next.acceptsCallback) {
      this.bumpFlowRevision();
      this.callbackInput = '';
      this.callbackInputBlocked = false;
      this.callbackError = '';
      this.callbackFlowKey = nextKey;
    }
    if (!next.flowId || !providerAuthActive(next) || next.flowId !== this.callbackSubmittedFlowId) {
      if (this.callbackSubmittedFlowId && next.flowId !== this.callbackSubmittedFlowId) {
        this.callbackSubmittedFlowId = '';
      } else if (!providerAuthActive(next)) {
        this.callbackSubmittedFlowId = '';
      }
    }
  }
  private stopWatch(): void {
    if (this.stream && this.streamOwner) this.streamOwner.stopRpcStream(this.stream);
    this.stream = undefined; this.streamOwner = undefined;
    if (this.timer) clearTimeout(this.timer);
    this.timer = 0;
  }
  private selected(): ProviderView | undefined { return this.providers.find(item => item.id === this.selectedId); }
  private manageable(): boolean {
    const provider = this.selected();
    return !!this.connection && this.connection.ready && this.connection.generationValue() === this.observedGeneration &&
      this.connection.canScope('providers:manage') !== false && !!provider && provider.allowed && provider.enabled && provider.installed && !this.busy && !this.mutationUnconfirmed;
  }
  private async load(refresh: boolean): Promise<void> {
    const owner = this.connection;
    if (!owner || !owner.ready || this.busy) { this.error = '请先连接环境'; return; }
    this.busy = true; this.error = ''; this.notice = '';
    this.stopWatch(); this.resetCallbackState(); this.auth = undefined;
    try {
      const expected = configEnvironmentId(owner.config);
      if (!expected || (this.environmentId && expected !== this.environmentId)) throw new Error('identity');
      this.environmentId = expected;
      const generation = owner.generationValue();
      if (refresh) await owner.refreshProviders(this.selectedId);
      const empty: Record<string, Object> = {};
      const config = await owner.rpcRequest('server.getConfig', empty, 15000, false);
      if (!this.alive || owner !== this.connection || owner.generationValue() !== generation) return;
      this.providers = providerCatalog(config, expected);
      this.usageSources = parseUsageLimitSources(config);
      this.observedGeneration = generation; this.mutationUnconfirmed = false;
      if (!this.selected()) this.selectedId = '';
      if (this.selectedId) this.watchAuth();
      this.notice = '已读取当前环境状态';
    } catch (_) { if (this.alive) this.error = '读取失败，请检查连接或权限后刷新'; }
    finally { if (this.alive) this.busy = false; }
  }
  private watchAuth(): void {
    this.stopWatch(); this.auth = undefined; this.bumpFlowRevision();
    const owner = this.connection; const id = this.selectedId; const generation = this.observedGeneration;
    const provider = this.selected();
    if (!owner || !provider || !provider.canAuthenticate || !provider.allowed || !provider.enabled || !provider.installed) return;
    this.timer = setTimeout(() => {
      this.timer = 0;
      if (this.alive && this.selectedId === id && !this.auth) this.error = '尚未收到登录状态，请刷新后重试';
    }, 15000) as number;
    this.streamOwner = owner;
    const payload: ProviderAuthIdentityPayload = { instanceId: id };
    this.stream = owner.watchRpcStream('provider.auth.subscribe', payload, (value: Object): void => {
      if (!this.alive || owner !== this.connection || this.selectedId !== id || owner.generationValue() !== generation) return;
      try {
        const parsed = providerAuthView(value, id);
        this.syncCallbackFlow(parsed);
        this.auth = parsed; this.authRevision++;
        if (!this.mutationUnconfirmed) this.error = '';
        if (this.timer) clearTimeout(this.timer);
        this.timer = 0;
      } catch (_) { this.error = '登录状态不可识别，请在服务端核对'; }
    });
  }
  private choose(id: string): void {
    if (this.busy) return;
    this.resetCallbackState();
    this.selectedId = id; this.query = ''; this.showHiddenModels = false; this.error = ''; this.notice = ''; this.watchAuth();
  }
  private confirmLogin(): void {
    if (!this.manageable() || !this.auth || this.auth.phase === 'succeeded' || providerAuthActive(this.auth)) return;
    AlertDialog.show({ title: '开始登录？', message: '将在当前环境启动此 Provider 的登录流程。只有服务端确认后才会显示登录成功。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '开始登录', action: () => { void this.authAction('start'); } } });
  }
  private async authAction(action: string): Promise<void> {
    const owner = this.connection; const selected = this.selected(); const state = this.auth;
    if (!owner || !selected || !state || !this.manageable()) return;
    const id = selected.id; const generation = this.observedGeneration; const revision = this.authRevision;
    this.bumpFlowRevision();
    this.busy = true; this.error = '';
    try {
      let value: Object;
      if (action === 'start') {
        if (!selected.canAuthenticate || state.phase === 'succeeded' || providerAuthActive(state)) throw new Error('state');
        value = await owner.startProviderAuth(id);
      } else if (action === 'cancel') {
        if (!state.flowId) throw new Error('flow');
        const payload: ProviderAuthCancelPayload = { instanceId: id, flowId: state.flowId };
        value = await owner.rpcRequest('provider.auth.cancel', payload, 15000, false);
      } else {
        if (!providerAuthActive(state) || !state.flowId || !state.interactionId || state.type !== 'browser' || !state.requiresConsent) throw new Error('challenge');
        const payload: ProviderBrowserConsentPayload = { instanceId: id, flowId: state.flowId,
          interactionId: state.interactionId, response: { type: 'browser', action: 'accept' } };
        value = await owner.rpcRequest('provider.auth.respond', payload, 15000, false);
      }
      if (this.alive && this.connection === owner && this.selectedId === id && owner.generationValue() === generation && this.authRevision === revision) {
        const parsed = providerAuthView(value, id);
        this.syncCallbackFlow(parsed);
        this.auth = parsed;
      }
    } catch (_) { if (this.alive) { this.mutationUnconfirmed = true; this.error = '登录操作未确认，不会自动重试；请刷新后核对状态'; } }
    finally { if (this.alive) this.busy = false; }
  }
  private resolveEnvironmentIdentity(owner: T3Client): string {
    if (this.environmentId) return this.environmentId;
    if (owner.config !== undefined) {
      try {
        return configEnvironmentId(owner.config) || '';
      } catch (_) {}
    }
    return '';
  }
  private captureCallbackIdentity(): CallbackFlowIdentity | undefined {
    const owner = this.connection;
    const selected = this.selected();
    const state = this.auth;
    if (!owner || !owner.ready || !selected || !state) return undefined;
    if (!providerAuthActive(state) || !state.acceptsCallback || state.requiresConsent || !state.flowId) {
      return undefined;
    }
    if (state.instanceId !== selected.id || this.selectedId !== selected.id) return undefined;
    const generation = owner.generationValue();
    if (generation !== this.observedGeneration) return undefined;
    return {
      client: owner,
      environmentId: this.resolveEnvironmentIdentity(owner),
      generation,
      instanceId: selected.id,
      flowId: state.flowId,
      interactionId: state.interactionId,
      authRevision: this.authRevision || 0,
      flowRevision: this.callbackFlowRevision || 0
    };
  }
  private matchesCallbackIdentity(expected: CallbackFlowIdentity): boolean {
    if (!this.alive) return false;
    const owner = this.connection;
    const selected = this.selected();
    const state = this.auth;
    if (!owner || owner !== expected.client || !owner.ready) return false;
    const liveGeneration = owner.generationValue();
    if (liveGeneration !== expected.generation || this.observedGeneration !== expected.generation) return false;
    const liveEnvId = this.resolveEnvironmentIdentity(owner);
    if (liveEnvId !== expected.environmentId) return false;
    if (!selected || selected.id !== expected.instanceId || this.selectedId !== expected.instanceId) return false;
    if (!state || state.instanceId !== expected.instanceId) return false;
    if (!providerAuthActive(state) || !state.acceptsCallback || state.requiresConsent) return false;
    if (state.flowId !== expected.flowId || state.interactionId !== expected.interactionId) return false;
    if ((this.authRevision || 0) !== expected.authRevision || (this.callbackFlowRevision || 0) !== expected.flowRevision) {
      return false;
    }
    return true;
  }
  private onCallbackInputChange(value: string): void {
    if (value.trim().length > PROVIDER_CALLBACK_MAX_LENGTH) {
      this.callbackInput = '';
      this.callbackInputBlocked = true;
      this.callbackError = this.auth?.callbackKind === 'code'
        ? '一次性验证码超过长度上限（4096 字符），已拒收，请重新复制'
        : '回调链接超过长度上限（4096 字符），已拒收，请重新复制';
      return;
    }
    if (this.callbackInputBlocked === true && value === '') {
      this.callbackInput = '';
      return;
    }
    this.callbackInputBlocked = false;
    this.callbackInput = value;
    this.callbackError = '';
  }
  private canSubmitCallback(): boolean {
    const state = this.auth;
    return this.manageable() && !this.callbackSubmitting && !!state && providerAuthActive(state) &&
      state.acceptsCallback && !state.requiresConsent && state.flowId.length > 0;
  }
  private async pasteCallbackFromClipboard(): Promise<void> {
    if (!this.canSubmitCallback()) return;
    const identity = this.captureCallbackIdentity();
    if (!identity) {
      this.callbackError = '当前登录流程状态已变化，请重新确认后再粘贴';
      return;
    }
    const callbackKind = this.auth?.callbackKind || '';
    this.callbackError = '';
    try {
      const board = pasteboard.getSystemPasteboard();
      const data = await board.getData();
      if (!this.matchesCallbackIdentity(identity)) {
        if (this.alive) {
          this.callbackError = '登录流程已变化，已取消粘贴，请重新粘贴当前登录流程的内容';
        }
        return;
      }
      const plain = await data.getPrimaryText();
      if (!this.matchesCallbackIdentity(identity)) {
        if (this.alive) {
          this.callbackError = '登录流程已变化，已取消粘贴，请重新粘贴当前登录流程的内容';
        }
        return;
      }
      if (!plain || !plain.trim()) {
        this.callbackError = '剪贴板暂无可粘贴内容';
        return;
      }
      const trimmed = plain.trim();
      if (trimmed.length > PROVIDER_CALLBACK_MAX_LENGTH) {
        this.callbackInput = '';
        this.callbackInputBlocked = true;
        this.callbackError = callbackKind === 'code'
          ? '剪贴板中的一次性验证码超过长度上限（4096 字符），已拒收，请重新复制'
          : '剪贴板中的回调链接超过长度上限（4096 字符），已拒收，请重新复制';
        return;
      }
      this.callbackInputBlocked = false;
      this.callbackInput = trimmed;
    } catch (_) {
      if (this.alive && this.matchesCallbackIdentity(identity)) {
        this.callbackError = '无法读取剪贴板，请手动粘贴';
      }
    }
  }
  private async submitCallback(): Promise<void> {
    if (!this.canSubmitCallback()) return;
    const identity = this.captureCallbackIdentity();
    const state = this.auth;
    if (!identity || !state) {
      this.callbackError = '当前登录流程状态已变化，请刷新后重试';
      return;
    }
    if (this.callbackSubmittedFlowId === identity.flowId) {
      this.callbackError = state.callbackKind === 'code'
        ? '验证码已提交，请等待验证或取消后重新发起登录'
        : '回调链接已提交，请等待验证或取消后重新发起登录';
      return;
    }
    if (this.callbackInputBlocked === true) {
      this.callbackInput = '';
      if (!this.callbackError) {
        this.callbackError = state.callbackKind === 'code'
          ? '一次性验证码超过长度上限（4096 字符），已拒收，请重新复制'
          : '回调链接超过长度上限（4096 字符），已拒收，请重新复制';
      }
      return;
    }
    if (this.callbackInput.trim().length > PROVIDER_CALLBACK_MAX_LENGTH) {
      this.callbackInput = '';
      this.callbackInputBlocked = true;
      this.callbackError = state.callbackKind === 'code'
        ? '一次性验证码超过长度上限（4096 字符），已拒收，请重新复制'
        : '回调链接超过长度上限（4096 字符），已拒收，请重新复制';
      return;
    }
    let payload: Record<string, Object>;
    try {
      payload = providerAuthCompletePayload(
        identity.instanceId,
        identity.flowId,
        identity.interactionId,
        this.callbackInput,
        state.callbackKind
      );
    } catch (reason) {
      this.callbackError = (reason as Error).message || '输入格式无效，请重新粘贴';
      return;
    }
    if (!this.matchesCallbackIdentity(identity)) {
      this.callbackInput = '';
      this.callbackError = '登录流程已变化，已中止提交，请重新粘贴当前登录流程的内容';
      return;
    }
    const callbackKind = state.callbackKind;
    this.callbackSubmitting = true;
    this.busy = true;
    this.callbackError = '';
    this.error = '';
    try {
      const value = await identity.client.rpcRequest('provider.auth.complete', payload, 15000, false);
      if (!this.alive) return;
      if (!this.matchesCallbackIdentity(identity)) {
        this.callbackError = '登录流程已变化，已忽略旧流程的提交结果';
        return;
      }
      this.callbackInput = '';
      this.callbackSubmittedFlowId = identity.flowId;
      this.bumpFlowRevision();
      const parsed = providerAuthView(value, identity.instanceId);
      this.syncCallbackFlow(parsed);
      this.auth = parsed;
    } catch (_) {
      if (!this.alive) return;
      if (!this.matchesCallbackIdentity(identity)) {
        this.callbackError = '登录流程已变化，已忽略旧流程的提交结果';
        return;
      }
      this.callbackInput = '';
      this.callbackError = callbackKind === 'code'
        ? '验证码提交失败，请核对后重试或取消后重新发起登录'
        : '回调链接提交失败，请核对后重试或取消后重新发起登录';
    } finally {
      if (this.alive) {
        this.callbackSubmitting = false;
        this.busy = false;
      }
    }
  }
  private async openLogin(): Promise<void> {
    const state = this.auth;
    if (!state || !state.url || !providerAuthActive(state) || state.requiresConsent || !this.manageable()) return;
    try { await (this.getUIContext().getHostContext() as common.UIAbilityContext).openLink(state.url); }
    catch (_) { this.error = '无法打开登录页面，请在服务端完成登录'; }
  }
  private visibleProviders(): ProviderView[] {
    const query = this.query.trim().toLowerCase();
    return this.providers.filter(item => (item.name + ' ' + item.driver).toLowerCase().includes(query));
  }
  private visibleModelCount(provider: ProviderView | undefined): number {
    if (!provider) return 0;
    return provider.models.filter((item: ProviderModelView) => item.hidden !== true).length;
  }
  private hiddenModelCount(provider: ProviderView | undefined): number {
    if (!provider) return 0;
    return provider.models.filter((item: ProviderModelView) => item.hidden === true).length;
  }
  private visibleModels(): ProviderModelView[] {
    const query = this.query.trim().toLowerCase();
    return (this.selected()?.models || []).filter((item: ProviderModelView) => {
      if (!this.showHiddenModels && item.hidden === true) return false;
      return (item.name + ' ' + item.id).toLowerCase().includes(query);
    });
  }
  private canManageSources(): boolean {
    return !this.busy && !this.sourceSaving && !this.mutationUnconfirmed &&
      !!this.connection && this.connection.ready &&
      this.connection.generationValue() === this.observedGeneration &&
      this.connection.canScope('providers:manage') !== false;
  }
  private openAddSource(kind: UsageLimitSourceKind): void {
    if (!this.canManageSources()) return;
    this.addingSourceKind = kind;
    this.sourceUrlInput = '';
    this.sourceKeyInput = '';
    this.sourceLabelInput = '';
    this.sourceError = '';
  }
  private closeAddSource(): void {
    this.addingSourceKind = '';
    this.sourceUrlInput = '';
    this.sourceKeyInput = '';
    this.sourceLabelInput = '';
    this.sourceError = '';
  }
  private async saveUsageSource(): Promise<void> {
    const owner = this.connection;
    if (!owner || !owner.ready || !this.canManageSources()) return;
    const kind: UsageLimitSourceKind = this.addingSourceKind === 'cliproxy' ? 'cliproxy' : 'http';
    const expected = this.environmentId || configEnvironmentId(owner.config);
    const generation = owner.generationValue();
    if (!expected || generation !== this.observedGeneration) return;
    let patch: Record<string, Object>;
    try {
      patch = buildAddUsageLimitSourcePatch(
        kind,
        this.sourceUrlInput,
        this.sourceKeyInput,
        this.sourceLabelInput,
        this.usageSources
      );
    } catch (error) {
      this.sourceError = (error as Error).message || '输入无效，请检查后重试';
      return;
    }
    this.sourceSaving = true;
    this.sourceError = '';
    this.error = '';
    this.notice = '';
    try {
      const body: Record<string, Object> = {};
      body['patch'] = patch;
      await owner.rpcRequest('server.updateSettings', body, 15000, false);
      try { await owner.refreshProviders(); } catch (_) {}
      const empty: Record<string, Object> = {};
      const refreshed = await owner.rpcRequest('server.getConfig', empty, 15000, false);
      if (!this.alive || owner !== this.connection || owner.generationValue() !== generation) return;
      try { owner.applyVerifiedSettingsConfig(refreshed, expected, generation); } catch (_) {}
      this.providers = providerCatalog(refreshed, expected);
      this.usageSources = parseUsageLimitSources(refreshed);
      this.closeAddSource();
      this.notice = kind === 'http' ? '已保存 HTTP 配额源，将在「用量 → 限额」中显示' : '已保存 CLI Proxy 配额源';
    } catch (_) {
      if (this.alive) {
        this.sourceError = '保存失败，请检查权限或网络连接后重试';
      }
    } finally {
      if (this.alive) this.sourceSaving = false;
    }
  }
  private confirmRemoveUsageSource(entry: UsageLimitSourceEntry): void {
    if (!this.canManageSources()) return;
    const displayName = entry.label || entry.url;
    AlertDialog.show({
      title: '移除配额源？',
      message: '将从此环境移除「' + displayName + '」及其保存的凭据。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '移除', action: () => { void this.removeUsageSource(entry.id); } }
    });
  }
  private async removeUsageSource(id: string): Promise<void> {
    const owner = this.connection;
    if (!owner || !owner.ready || !this.canManageSources()) return;
    const expected = this.environmentId || configEnvironmentId(owner.config);
    const generation = owner.generationValue();
    if (!expected || generation !== this.observedGeneration) return;
    this.sourceSaving = true;
    this.error = '';
    this.notice = '';
    try {
      const patch = buildRemoveUsageLimitSourcePatch(id);
      const body: Record<string, Object> = {};
      body['patch'] = patch;
      await owner.rpcRequest('server.updateSettings', body, 15000, false);
      try { await owner.refreshProviders(); } catch (_) {}
      const empty: Record<string, Object> = {};
      const refreshed = await owner.rpcRequest('server.getConfig', empty, 15000, false);
      if (!this.alive || owner !== this.connection || owner.generationValue() !== generation) return;
      try { owner.applyVerifiedSettingsConfig(refreshed, expected, generation); } catch (_) {}
      this.providers = providerCatalog(refreshed, expected);
      this.usageSources = parseUsageLimitSources(refreshed);
      this.notice = '已移除配额源';
    } catch (_) {
      if (this.alive) {
        this.error = '移除配额源失败，请刷新核对';
      }
    } finally {
      if (this.alive) this.sourceSaving = false;
    }
  }
  build() {
    Column({ space: 0 }) {
      TopBar({
        title: this.selected() ? (this.selected()?.name || 'Provider') : 'Provider 与模型',
        showBack: true,
        backLabel: this.selected() ? '全部 Provider' : '返回设置',
        onBack: () => {
          if (this.busy) return;
          if (this.selected()) {
            this.stopWatch(); this.resetCallbackState(); this.selectedId = ''; this.query = ''; this.auth = undefined;
          } else {
            this.onBack();
          }
        }
      }) {
        AppButton({
          label: '刷新',
          kind: 'text',
          disabled: this.busy,
          onTap: () => { void this.load(true); }
        })
      }
      Scroll() {
        Column({ space: 0 }) {
          if (this.error) {
            Text(this.error).fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.notice) {
            Text(this.notice).fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.busy) {
            Text('正在同步…').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }
          if (this.connection?.canScope('providers:manage') === false) {
            Text('当前连接仅可查看 Provider，不能修改登录状态。')
              .fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
          }

          if (this.selected()) {
            GroupCard({
              title: '状态与认证',
              footnote: !this.auth && !this.selected()?.canAuthenticate ? '此 Provider 的登录由服务端管理。' : ''
            }) {
              Row({ space: Space.sm }) {
                Text('当前状态')
                  .fontSize(FontSize.body).lineHeight(LineHeight.body).fontWeight(Weight.regular)
                  .fontColor($r('app.color.ink')).layoutWeight(1)
                StatusBadge({
                  text: providerStatus(this.selected() as ProviderView),
                  tone: this.selected()?.authStatus === 'authenticated' ? 'success' : 'neutral'
                })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
              .alignItems(VerticalAlign.Center)
              if (this.auth) {
                FormRow({ kind: 'multiline', label: '认证进度', value: providerAuthLabel(this.auth), valueMuted: true })
                if (this.auth.code && providerAuthActive(this.auth)) {
                  Column({ space: 2 }) {
                    Text('设备验证码').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                    Text(this.auth?.code || '').fontSize(FontSize.headline).fontWeight(Weight.semibold).fontFamily('monospace')
                      .fontColor($r('app.color.ink')).copyOption(CopyOptions.LocalDevice)
                  }
                  .width('100%')
                  .alignItems(HorizontalAlign.Start)
                  .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                  .constraintSize({ minHeight: Sizes.formRowMin })
                  .justifyContent(FlexAlign.Center)
                  .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                }
                if (this.auth.type && !['browser', 'deviceCode'].includes(this.auth.type)) {
                  FormRow({
                    kind: 'multiline',
                    label: '操作说明',
                    value: '此登录方式需要终端或凭据输入，请在服务端或桌面客户端完成；此处仍可查看状态或取消流程。',
                    valueMuted: true
                  })
                }
              }
            }

            if (this.auth) {
              Column({ space: Space.xs }) {
                if (providerAuthActive(this.auth)) {
                  if (this.auth.requiresConsent) {
                    AppButton({
                      label: '同意继续登录', kind: 'primary', fill: true, disabled: !this.manageable(),
                      onTap: () => { void this.authAction('consent'); }
                    })
                  } else if (this.auth.url) {
                    AppButton({
                      label: '打开登录页面', kind: 'primary', fill: true, disabled: !this.manageable(),
                      onTap: () => { void this.openLogin(); }
                    })
                  }
                  if (this.auth.acceptsCallback && !this.auth.requiresConsent && this.auth.flowId) {
                    Column({ space: Space.xs }) {
                      Text(this.auth.callbackKind === 'code' ? '粘贴一次性验证码' : '粘贴回调链接')
                        .fontSize(FontSize.callout).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
                        .width('100%')
                      Text(
                        this.auth.callbackKind === 'code'
                          ? '在浏览器完成授权后，复制页面显示的一次性验证码粘贴到下方并提交。'
                          : '在浏览器完成授权后，复制跳转后的完整回调地址粘贴到下方并提交。'
                      )
                        .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                        .width('100%')
                      Row({ space: Space.xs }) {
                        TextInput({
                          text: this.callbackInput,
                          placeholder: this.auth.callbackKind === 'code' ? '粘贴一次性验证码' : '粘贴完整回调链接'
                        })
                          .layoutWeight(1)
                          .height(40)
                          .fontSize(FontSize.body)
                          .fontColor($r('app.color.ink'))
                          .placeholderColor($r('app.color.placeholder'))
                          .backgroundColor($r('app.color.card'))
                          .borderRadius(Radius.button)
                          .padding({ left: Space.sm, right: Space.sm })
                          .type(this.auth.callbackKind === 'code' ? InputType.Password : InputType.Normal)
                          .enableAutoFill(false)
                          .enabled(this.canSubmitCallback())
                          .accessibilityText(this.auth.callbackKind === 'code' ? '一次性验证码输入框' : '回调链接输入框')
                          .onChange((value: string) => {
                            this.onCallbackInputChange(value);
                          })
                        AppButton({
                          label: '粘贴',
                          kind: 'secondary',
                          compact: true,
                          disabled: !this.canSubmitCallback(),
                          onTap: () => { void this.pasteCallbackFromClipboard(); }
                        })
                      }.width('100%').alignItems(VerticalAlign.Center)
                      if (this.callbackError) {
                        Text(this.callbackError)
                          .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.danger'))
                          .width('100%')
                      }
                      AppButton({
                        label: this.callbackSubmitting
                          ? '正在提交…'
                          : (this.auth.callbackKind === 'code' ? '提交验证码' : '提交回调链接'),
                        kind: 'primary',
                        fill: true,
                        loading: this.callbackSubmitting,
                        disabled: !this.canSubmitCallback() || this.callbackInputBlocked || !this.callbackInput.trim(),
                        onTap: () => { void this.submitCallback(); }
                      })
                    }
                    .width('100%')
                    .padding(Space.sm)
                    .backgroundColor($r('app.color.card'))
                    .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.card })
                    .borderRadius(Radius.card)
                    .alignItems(HorizontalAlign.Start)
                  }
                } else if (this.auth.phase !== 'succeeded' && this.selected()?.canAuthenticate && this.selected()?.authStatus !== 'authenticated') {
                  AppButton({
                    label: '登录', kind: 'primary', fill: true, disabled: !this.manageable(),
                    onTap: () => this.confirmLogin()
                  })
                }
                if (this.auth.flowId && ['starting', 'waiting', 'verifying'].includes(this.auth.phase)) {
                  AppButton({
                    label: '取消登录流程', kind: 'secondary', fill: true, disabled: !this.manageable(),
                    onTap: () => { void this.authAction('cancel'); }
                  })
                }
              }.width('100%').padding({ top: Space.sm })
            }

            Row({ space: Space.xs }) {
              Image($r('app.media.ui_search')).width(16).height(16).opacity(0.6).accessibilityLevel('no')
              TextInput({ text: this.query, placeholder: '搜索模型' })
                .layoutWeight(1).height(40).fontSize(FontSize.body).fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder')).backgroundColor(Color.Transparent).padding(0)
                .onChange(value => this.query = value)
            }
            .width('100%').padding({ left: Space.sm, right: Space.sm }).backgroundColor($r('app.color.card'))
            .borderRadius(Radius.button).margin({ top: Space.md, bottom: Space.xxs }).alignItems(VerticalAlign.Center)

            if (this.hiddenModelCount(this.selected()) > 0) {
              Row() {
                Button(this.showHiddenModels
                  ? '隐藏已屏蔽模型'
                  : '显示已隐藏模型 (' + String(this.hiddenModelCount(this.selected())) + ')')
                  .height(30)
                  .fontSize(FontSize.caption)
                  .fontColor(this.showHiddenModels ? $r('app.color.primary_text') : $r('app.color.muted'))
                  .backgroundColor(this.showHiddenModels ? $r('app.color.info_bg') : $r('app.color.card'))
                  .borderRadius(Radius.full)
                  .padding({ left: 12, right: 12 })
                  .onClick(() => { this.showHiddenModels = !this.showHiddenModels; })
              }.width('100%').padding({ top: Space.xs, bottom: Space.xxs })
            }

            if (!this.visibleModels().length) {
              GroupCard({ title: '模型目录 · ' + String(this.visibleModelCount(this.selected())) }) {
                FormRow({ kind: 'value', label: '没有匹配的模型', value: '', valueMuted: true, chevron: false, isFirst: true })
              }
            } else {
              GroupCard({ title: '模型目录 · ' + String(this.visibleModelCount(this.selected())) }) {
                ForEach(this.visibleModels(), (model: ProviderModelView, index: number) => {
                  FormRow({
                    kind: 'value',
                    label: model.name,
                    subtitle: model.id + (model.hidden ? ' · 已在网页版隐藏' : ''),
                    value: '',
                    chevron: false,
                    isFirst: index === 0
                  })
                }, (model: ProviderModelView) => model.id + ':' + (model.hidden ? '1' : '0'))
              }
            }
          } else {
            Text('当前环境的模型与账号状态。模型选择仍在新任务或会话的模型面板中进行。')
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.muted'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs, bottom: Space.xs }).width('100%')
            Row({ space: Space.xs }) {
              Image($r('app.media.ui_search')).width(16).height(16).opacity(0.6).accessibilityLevel('no')
              TextInput({ text: this.query, placeholder: '搜索 Provider' })
                .layoutWeight(1).height(40).fontSize(FontSize.body).fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder')).backgroundColor(Color.Transparent).padding(0)
                .onChange(value => this.query = value)
            }
            .width('100%').padding({ left: Space.sm, right: Space.sm }).backgroundColor($r('app.color.card'))
            .borderRadius(Radius.button).margin({ bottom: Space.xxs }).alignItems(VerticalAlign.Center)

            if (!this.visibleProviders().length) {
              GroupCard() {
                FormRow({ kind: 'value', label: '没有匹配的 Provider', value: '', valueMuted: true, chevron: false, isFirst: true })
              }
            } else {
              GroupCard({ title: 'Providers' }) {
                ForEach(this.visibleProviders(), (provider: ProviderView, index: number) => {
                  Row({ space: Space.sm }) {
                    ProviderLogo({ driver: provider.driver || provider.id, logoSize: 18 })
                    Column({ space: 2 }) {
                      Text(provider.name)
                        .fontSize(FontSize.body).lineHeight(LineHeight.body).fontColor($r('app.color.ink'))
                        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                      Text(providerStatus(provider) + ' · ' + String(this.visibleModelCount(provider)) + ' 个模型')
                        .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                        .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                    }.alignItems(HorizontalAlign.Start).layoutWeight(1)
                    Image($r('app.media.ui_chevron_right'))
                      .width(Sizes.chevron).height(Sizes.chevron).opacity(0.6).flexShrink(0).accessibilityLevel('no')
                  }
                  .width('100%').constraintSize({ minHeight: Sizes.formRowMin })
                  .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                  .alignItems(VerticalAlign.Center)
                  .border({ width: { top: index === 0 ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
                  .enabled(!this.busy)
                  .opacity(this.busy ? Opacity.disabled : 1)
                  .accessibilityGroup(true)
                  .accessibilityText(provider.name + '，' + providerStatus(provider) + '，' + String(this.visibleModelCount(provider)) + ' 个模型')
                  .onClick(() => { if (!this.busy) this.choose(provider.id); })
                }, (provider: ProviderView) => provider.id)
              }
            }

            GroupCard({
              title: 'HTTP 配额源与用量来源',
              footnote: '登记网址后，T3 服务端会定时 GET 请求并解析 JSON（version: 1, accounts），在「用量 → 限额」直接显示成卡片。'
            }) {
              if (this.usageSources.length === 0) {
                FormRow({
                  kind: 'value',
                  label: '尚未配置配额源',
                  value: '',
                  valueMuted: true,
                  chevron: false,
                  isFirst: true
                })
              } else {
                ForEach(this.usageSources, (entry: UsageLimitSourceEntry, index: number) => {
                  Row({ space: Space.sm }) {
                    Column({ space: 2 }) {
                      Text(entry.label || entry.url)
                        .fontSize(FontSize.body).lineHeight(LineHeight.body).fontColor($r('app.color.ink'))
                        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                      Text(
                        (entry.kind === 'http' ? 'HTTP 配额源' : 'CLI Proxy') +
                          (entry.enabled ? '' : ' · 已停用') +
                          (entry.label && entry.label !== entry.url ? ' · ' + entry.url : '')
                      )
                        .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                        .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                    if (this.connection?.canScope('providers:manage') !== false) {
                      AppButton({
                        label: '移除',
                        kind: 'text',
                        compact: true,
                        disabled: !this.canManageSources(),
                        onTap: () => this.confirmRemoveUsageSource(entry)
                      })
                    }
                  }
                  .width('100%')
                  .constraintSize({ minHeight: Sizes.formRowMin })
                  .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                  .alignItems(VerticalAlign.Center)
                  .border({ width: { top: index === 0 ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
                }, (entry: UsageLimitSourceEntry) => entry.id + ':' + entry.url + ':' + String(entry.enabled))
              }
            }

            if (this.connection?.canScope('providers:manage') !== false) {
              if (this.addingSourceKind) {
                Column({ space: Space.xs }) {
                  Text(this.addingSourceKind === 'http' ? '添加 HTTP 配额源' : '添加 CLI Proxy 聚合源')
                    .fontSize(FontSize.callout).fontWeight(Weight.semibold).fontColor($r('app.color.ink'))
                    .width('100%')
                  Text(
                    this.addingSourceKind === 'http'
                      ? '填写返回固定格式 JSON 的接口地址（http/https），T3 服务端会定时 GET 拉取并在「用量 → 限额」展示。'
                      : '填写 CLIProxyAPI 地址与管理密钥，密钥仅保存在当前环境服务端。'
                  )
                    .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                    .width('100%')
                  TextInput({
                    text: this.sourceUrlInput,
                    placeholder: this.addingSourceKind === 'http' ? 'https://example.com/quota.json' : 'https://hub.example.ts.net:8318'
                  })
                    .width('100%').height(40).fontSize(FontSize.body).fontColor($r('app.color.ink'))
                    .placeholderColor($r('app.color.placeholder')).backgroundColor($r('app.color.group'))
                    .borderRadius(Radius.button).padding({ left: Space.sm, right: Space.sm })
                    .enabled(!this.sourceSaving)
                    .onChange((value: string) => { this.sourceUrlInput = value; this.sourceError = ''; })
                  TextInput({
                    text: this.sourceKeyInput,
                    placeholder: this.addingSourceKind === 'http' ? 'Bearer Token（可选）' : '管理密钥（必填）'
                  })
                    .width('100%').height(40).fontSize(FontSize.body).fontColor($r('app.color.ink'))
                    .placeholderColor($r('app.color.placeholder')).backgroundColor($r('app.color.group'))
                    .borderRadius(Radius.button).padding({ left: Space.sm, right: Space.sm })
                    .type(InputType.Password).enableAutoFill(false)
                    .enabled(!this.sourceSaving)
                    .onChange((value: string) => { this.sourceKeyInput = value; this.sourceError = ''; })
                  TextInput({
                    text: this.sourceLabelInput,
                    placeholder: '名称（可选，默认使用域名）'
                  })
                    .width('100%').height(40).fontSize(FontSize.body).fontColor($r('app.color.ink'))
                    .placeholderColor($r('app.color.placeholder')).backgroundColor($r('app.color.group'))
                    .borderRadius(Radius.button).padding({ left: Space.sm, right: Space.sm })
                    .enabled(!this.sourceSaving)
                    .onChange((value: string) => { this.sourceLabelInput = value; this.sourceError = ''; })
                  if (this.sourceError) {
                    Text(this.sourceError)
                      .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.danger'))
                      .width('100%')
                  }
                  Row({ space: Space.xs }) {
                    AppButton({
                      label: '取消',
                      kind: 'secondary',
                      compact: true,
                      disabled: this.sourceSaving,
                      onTap: () => this.closeAddSource()
                    })
                    AppButton({
                      label: this.sourceSaving ? '正在保存…' : '保存',
                      kind: 'primary',
                      compact: true,
                      loading: this.sourceSaving,
                      disabled: this.sourceSaving || !this.sourceUrlInput.trim(),
                      onTap: () => { void this.saveUsageSource(); }
                    })
                  }.width('100%').justifyContent(FlexAlign.End).padding({ top: Space.xxs })
                }
                .width('100%')
                .margin({ top: Space.sm })
                .padding(Space.sm)
                .backgroundColor($r('app.color.card'))
                .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.card })
                .borderRadius(Radius.card)
                .alignItems(HorizontalAlign.Start)
              } else {
                Row({ space: Space.xs }) {
                  AppButton({
                    label: '添加 HTTP 配额源',
                    kind: 'primary',
                    compact: true,
                    disabled: !this.canManageSources(),
                    onTap: () => this.openAddSource('http')
                  })
                  AppButton({
                    label: '添加 CLI Proxy',
                    kind: 'secondary',
                    compact: true,
                    disabled: !this.canManageSources(),
                    onTap: () => this.openAddSource('cliproxy')
                  })
                }.width('100%').padding({ top: Space.sm })
              }
            }
          }
        }.width('100%').padding({ left: Space.sm, right: Space.sm, bottom: Space.lg }).alignItems(HorizontalAlign.Start)
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
