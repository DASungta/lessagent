import { compactArray, compactObjects, parseModelSelection, record, text, objects } from './Wire';
import type { ModelSelection, OptionSelection } from './Wire';

export type { OptionSelection, ModelSelection };
export interface ModelOptionValue { id: string; label: string; }
export interface ModelOptionControl { id: string; label: string; type: string; choices: ModelOptionValue[]; }
export interface TaskSettings {
  modelSelection: ModelSelection;
  runtimeMode: string;
  interactionMode: string;
}
export type ProviderRuntimeModeLimitReason = 'managed-settings' | 'user-settings' | 'project-settings' | 'settings';
export interface ProviderRuntimeModeLimit {
  mode: string;
  reason: ProviderRuntimeModeLimitReason;
}
export interface RuntimeModeChoice {
  mode: string;
  label: string;
  selectable: boolean;
  disabledReason: string;
}
export interface QueuedRun {
  id: string;
  messageId: string;
  text: string;
  position: number;
  held: boolean;
  attachmentNames: string[];
  modelSelection?: ModelSelection;
  followsThreadSelection?: boolean;
}
export const runtimeModes: string[] = ['approval-required', 'auto-accept-edits', 'auto', 'full-access'];

const RUNTIME_MODE_LIMIT_REASONS: string[] = [
  'managed-settings', 'user-settings', 'project-settings', 'settings'
];

export function parseProviderRuntimeModeLimits(value: Object | undefined): ProviderRuntimeModeLimit[] {
  if (value === undefined || value === null) return [];
  let entries: Object[] = [];
  if (Array.isArray(value)) {
    entries = value as Object[];
  } else if (typeof value === 'object') {
    const rawLimits = (value as Record<string, Object>).limits;
    if (Array.isArray(rawLimits)) entries = rawLimits as Object[];
  }
  const seen: Set<string> = new Set();
  const result: ProviderRuntimeModeLimit[] = [];
  for (const item of entries) {
    if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, Object>;
    const mode = typeof row.mode === 'string' ? row.mode.trim() : '';
    const reason = typeof row.reason === 'string' ? row.reason.trim() : '';
    if (!runtimeModes.includes(mode) || !RUNTIME_MODE_LIMIT_REASONS.includes(reason)) continue;
    if (seen.has(mode)) continue;
    seen.add(mode);
    result.push({ mode, reason: reason as ProviderRuntimeModeLimitReason });
  }
  return result;
}

export function runtimeModeLimitReasonText(reason: string): string {
  if (reason === 'managed-settings') return '你所在组织的 Claude 设置关闭了自动模式。';
  if (reason === 'user-settings') return '你的 Claude 设置关闭了自动模式。';
  if (reason === 'project-settings') return '此项目的 Claude 设置关闭了自动模式。';
  if (reason === 'settings') return 'Claude 的设置关闭了自动模式。';
  return '';
}

function runtimeModeLabel(mode: string): string {
  if (mode === 'approval-required') return '操作前审批';
  if (mode === 'auto-accept-edits') return '自动接受编辑';
  if (mode === 'auto') return '自动';
  if (mode === 'full-access') return '完全访问';
  return mode;
}

function managedRuntimeModeDenialText(organizationName: string, maxRuntimeMode: string): string {
  const org = organizationName.trim();
  const maxLabel = runtimeModeLabel(maxRuntimeMode);
  if (org) return org + ' 将会话权限限制为' + maxLabel + '。';
  return '组织策略将会话权限限制为' + maxLabel + '。';
}

function cloneModelSelection(selection: ModelSelection | undefined): ModelSelection | undefined {
  if (!selection) return undefined;
  if (selection.options && selection.options.length > 0) {
    const options: OptionSelection[] = selection.options.map((opt: OptionSelection): OptionSelection => {
      return { id: opt.id, value: opt.value };
    });
    return { instanceId: selection.instanceId, model: selection.model, options };
  }
  return { instanceId: selection.instanceId, model: selection.model };
}

export function sameModelSelection(a?: ModelSelection, b?: ModelSelection): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  if (a.instanceId !== b.instanceId || a.model !== b.model) return false;
  const optsA = a.options || [];
  const optsB = b.options || [];
  if (optsA.length !== optsB.length) return false;
  for (const opt of optsA) {
    const match = optsB.find((candidate: OptionSelection) => candidate.id === opt.id);
    if (!match || match.value !== opt.value) return false;
  }
  for (const opt of optsB) {
    const match = optsA.find((candidate: OptionSelection) => candidate.id === opt.id);
    if (!match || match.value !== opt.value) return false;
  }
  return true;
}

export function queuedEditModelSelection(
  run: QueuedRun,
  draftSelection?: ModelSelection
): ModelSelection | undefined {
  if (!draftSelection || !draftSelection.instanceId || !draftSelection.model) return undefined;
  if (run.followsThreadSelection !== true && sameModelSelection(run.modelSelection, draftSelection)) {
    return undefined;
  }
  return cloneModelSelection(draftSelection);
}

function optionalRecord(value: Object | undefined): Record<string, Object> {
  return value === undefined || value === null ? {} : record(value);
}
const REASONING_OPTION_IDS: string[] = [
  'reasoningEffort', 'reasoning_effort', 'effort', 'reasoning', 'variant',
  'thought_level', 'thinking_level', 'thinkingEffort', 'thinking'
];

function findSelectionOption(selection: ModelSelection | undefined, id: string): string | boolean | undefined {
  if (!selection || !selection.options) return undefined;
  const hit = selection.options.find((option: OptionSelection) => option.id === id);
  return hit ? hit.value : undefined;
}

function sameSelectionModel(a: ModelSelection | undefined, b: ModelSelection | undefined): boolean {
  return !!a && !!b && a.instanceId === b.instanceId && a.model === b.model;
}

function formatFallbackOptionValue(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'default') return '';
  if (normalized === 'xhigh' || normalized === 'extra_high' || normalized === 'extra-high' || normalized === 'extra') {
    return 'Extra';
  }
  if (normalized === 'high') return 'High';
  if (normalized === 'medium' || normalized === 'med') return 'Medium';
  if (normalized === 'low') return 'Low';
  if (normalized === 'minimal' || normalized === 'min') return 'Minimal';
  if (normalized === 'max') return 'Max';
  if (normalized === 'none' || normalized === 'off') return 'Off';
  return value.trim().length <= 16 ? value.trim() : '';
}

function isReasoningDescriptorRow(row: Record<string, Object>): boolean {
  return (row.type === 'select' && row.role === 'reasoning') ||
    (typeof row.id === 'string' && REASONING_OPTION_IDS.includes(row.id));
}

function resolveDescriptorOptionValue(row: Record<string, Object>, selection: ModelSelection,
  reportedSelection?: ModelSelection): string | boolean | undefined {
  const id = typeof row.id === 'string' ? row.id : '';
  const explicit = findSelectionOption(selection, id);
  if (explicit !== undefined) return explicit;
  if (sameSelectionModel(selection, reportedSelection)) {
    const reported = findSelectionOption(reportedSelection, id);
    if (reported !== undefined) return reported;
  }
  if (row.type === 'boolean') {
    return typeof row.currentValue === 'boolean' ? row.currentValue : undefined;
  }
  if (typeof row.currentValue === 'string' && row.currentValue) return row.currentValue;
  if (Array.isArray(row.options)) {
    for (const choice of compactObjects(row.options as Object)) {
      if (choice.isDefault === true && typeof choice.id === 'string') return choice.id;
    }
  }
  return undefined;
}

/** 汇总当前模型的推理强度 / 速度等选项摘要，展示在输入栏模型名称旁（如 Extra、High Fast）。 */
export function modelOptionsSummary(config: Object, selection: ModelSelection,
  reportedSelection?: ModelSelection): string {
  if (!selection.instanceId && !selection.model) return '';
  const root = optionalRecord(config);
  const provider = compactObjects(root.providers).find((p: Record<string, Object>) => p.instanceId === selection.instanceId);
  const model = provider ? compactObjects(provider.models).find((m: Record<string, Object>) => m.slug === selection.model) : undefined;
  const caps = model ? optionalRecord(model.capabilities) : {};
  const descriptors = compactObjects(caps.optionDescriptors);

  if (descriptors.length > 0) {
    let fastModeFallbackLabel = '';
    let speedLabel = '';
    let reasoningLabelIndex = -1;
    const labels: string[] = [];

    for (const row of descriptors) {
      const id = typeof row.id === 'string' ? row.id : '';
      const type = typeof row.type === 'string' ? row.type : '';
      const rowLabel = typeof row.label === 'string' ? row.label : id;
      const currentValue = resolveDescriptorOptionValue(row, selection, reportedSelection);

      if (id === 'fastMode' && type === 'boolean') {
        speedLabel = currentValue === true ? 'Fast' : '';
        fastModeFallbackLabel = speedLabel || 'Normal';
        continue;
      }
      if (id === 'ultracode' && type === 'boolean') {
        if (currentValue === true) labels.push(rowLabel);
        continue;
      }
      if (id === 'serviceTier' && type === 'select' && Array.isArray(row.options)) {
        const choices = compactObjects(row.options as Object);
        const fastTier = choices.find((c: Record<string, Object>) => c.label === 'Fast');
        const ultrafastTier = choices.find((c: Record<string, Object>) => c.label === 'Ultrafast');
        if (((fastTier || ultrafastTier) && currentValue === 'default') ||
          (fastTier && currentValue === fastTier.id) ||
          (ultrafastTier && currentValue === ultrafastTier.id)) {
          speedLabel = ultrafastTier && currentValue === ultrafastTier.id ? 'Ultrafast' :
            fastTier && currentValue === fastTier.id ? 'Fast' : '';
          const matchedTier = choices.find((c: Record<string, Object>) => c.id === currentValue);
          fastModeFallbackLabel = matchedTier && typeof matchedTier.label === 'string' ? matchedTier.label : 'Normal';
          continue;
        }
      }

      let label = '';
      if (type === 'boolean') {
        if (typeof currentValue === 'boolean') {
          label = rowLabel + ' ' + (currentValue ? 'On' : 'Off');
        }
      } else if (type === 'select' && typeof currentValue === 'string' && Array.isArray(row.options)) {
        const choices = compactObjects(row.options as Object);
        const matched = choices.find((c: Record<string, Object>) => c.id === currentValue);
        if (matched) {
          label = typeof matched.label === 'string' && matched.label.trim()
            ? matched.label.trim()
            : formatFallbackOptionValue(currentValue);
        }
      }
      if (label) {
        if (reasoningLabelIndex === -1 && type === 'select' && isReasoningDescriptorRow(row)) {
          reasoningLabelIndex = labels.length;
        }
        labels.push(label);
      }
    }

    if (labels.length === 0 && fastModeFallbackLabel) return fastModeFallbackLabel;
    if (speedLabel) {
      if (reasoningLabelIndex >= 0) labels[reasoningLabelIndex] = labels[reasoningLabelIndex] + ' ' + speedLabel;
      else labels.push(speedLabel);
    }
    return labels.join(' · ');
  }

  const fallbackOptions = (selection.options && selection.options.length > 0)
    ? selection.options
    : (sameSelectionModel(selection, reportedSelection) && reportedSelection?.options ? reportedSelection.options : []);
  const fallbackLabels: string[] = [];
  let fallbackSpeed = '';
  for (const option of fallbackOptions) {
    if ((option.id === 'fastMode' || option.id === 'fast') && typeof option.value === 'boolean') {
      if (option.value) fallbackSpeed = 'Fast';
      continue;
    }
    if (typeof option.value === 'string') {
      const formatted = formatFallbackOptionValue(option.value);
      if (formatted) fallbackLabels.push(formatted);
    }
  }
  if (fallbackSpeed) {
    if (fallbackLabels.length > 0) fallbackLabels[0] = fallbackLabels[0] + ' ' + fallbackSpeed;
    else fallbackLabels.push(fallbackSpeed);
  }
  return fallbackLabels.join(' · ');
}

export function optionControls(config: Object, selection: ModelSelection): ModelOptionControl[] {
  const provider = compactObjects(record(config).providers).find((p: Record<string, Object>) => p.instanceId === selection.instanceId);
  const model = provider ? compactObjects(provider.models).find((m: Record<string, Object>) => m.slug === selection.model) : undefined;
  const caps = model ? optionalRecord(model.capabilities) : {};
  return compactArray(caps.optionDescriptors, (value: Object): ModelOptionControl => {
    const row = record(value);
    if (row.type !== 'select' && row.type !== 'boolean') throw new Error('未知模型选项类型');
    return { id: text(row.id), label: text(row.label), type: text(row.type), choices:
      row.type === 'boolean' ? [] : compactArray(objects(row.options), (item: Object): ModelOptionValue => {
        const choice = record(item); return { id: text(choice.id), label: text(choice.label) };
      }) };
  });
}
export function supportedModes(config: Object, selection: ModelSelection): string[] {
  const row = record(config);
  const provider = compactObjects(row.providers).find((p: Record<string, Object>) => p.instanceId === selection.instanceId);
  const policy = optionalRecord(optionalRecord(row.managedPolicy).limits);
  const ceiling = policy.maxRuntimeMode === undefined ? runtimeModes.length - 1 : runtimeModes.indexOf(text(policy.maxRuntimeMode));
  return runtimeModes.filter((mode: string, index: number) => index <= ceiling &&
    (!Array.isArray(provider?.supportedRuntimeModes) || (provider.supportedRuntimeModes as Object[]).includes(mode)));
}

export function runtimeModeChoices(
  config: Object,
  selection: ModelSelection,
  limits: ProviderRuntimeModeLimit[] = [],
  currentMode: string = ''
): RuntimeModeChoice[] {
  const row = optionalRecord(config);
  const provider = compactObjects(row.providers).find((p: Record<string, Object>) => p.instanceId === selection.instanceId);
  const managed = optionalRecord(row.managedPolicy);
  const policy = optionalRecord(managed.limits);
  const maxMode = typeof policy.maxRuntimeMode === 'string' && runtimeModes.includes(policy.maxRuntimeMode)
    ? policy.maxRuntimeMode : '';
  const ceiling = maxMode ? runtimeModes.indexOf(maxMode) : runtimeModes.length - 1;
  const orgName = typeof managed.organizationName === 'string' ? managed.organizationName : '';
  const offered = runtimeModes.filter((mode: string) =>
    !Array.isArray(provider?.supportedRuntimeModes) || (provider.supportedRuntimeModes as Object[]).includes(mode)
  );
  const choices: RuntimeModeChoice[] = [];
  for (const mode of offered) {
    const index = runtimeModes.indexOf(mode);
    if (index > ceiling) {
      choices.push({
        mode,
        label: runtimeModeLabel(mode),
        selectable: false,
        disabledReason: managedRuntimeModeDenialText(orgName, maxMode)
      });
      continue;
    }
    const limit = limits.find((entry: ProviderRuntimeModeLimit) => entry.mode === mode);
    if (limit !== undefined) {
      choices.push({
        mode,
        label: runtimeModeLabel(mode),
        selectable: false,
        disabledReason: runtimeModeLimitReasonText(limit.reason) || '当前设置不允许此权限模式。'
      });
      continue;
    }
    choices.push({
      mode,
      label: runtimeModeLabel(mode),
      selectable: true,
      disabledReason: ''
    });
  }
  // Ensure currentMode stays visible if it is a known mode disabled by a provider limit even if omitted.
  if (currentMode && runtimeModes.includes(currentMode) && !choices.some((c: RuntimeModeChoice) => c.mode === currentMode)) {
    const limit = limits.find((entry: ProviderRuntimeModeLimit) => entry.mode === currentMode);
    if (limit !== undefined) {
      choices.push({
        mode: currentMode,
        label: runtimeModeLabel(currentMode),
        selectable: false,
        disabledReason: runtimeModeLimitReasonText(limit.reason) || '当前设置不允许此权限模式。'
      });
    }
  }
  return choices;
}

export function interactionModes(config: Object, selection: ModelSelection): string[] {
  const provider = compactObjects(record(config).providers).find((p: Record<string, Object>) => p.instanceId === selection.instanceId);
  return provider?.showInteractionModeToggle === false ? ['default'] : ['default', 'plan'];
}
export function validateTaskSettings(
  config: Object,
  projectId: string,
  settings: TaskSettings,
  limits: ProviderRuntimeModeLimit[] = [],
  previousRuntimeMode: string = ''
): TaskSettings {
  const row = record(config);
  const selection = settings.modelSelection;
  const provider = compactObjects(row.providers).find((p: Record<string, Object>) => p.instanceId === selection.instanceId);
  const overrides = optionalRecord(optionalRecord(optionalRecord(row.settings).projectSettingsOverrides)[projectId]);
  const projectProvider = optionalRecord(optionalRecord(overrides.providerInstances)[selection.instanceId]);
  const allowed = optionalRecord(optionalRecord(optionalRecord(row.managedPolicy).limits).providers).allowedDrivers;
  if (!provider || provider.installed === false || (projectProvider.enabled === undefined ? provider.enabled === false : projectProvider.enabled === false) ||
    (Array.isArray(allowed) && !allowed.includes(provider.driver)) ||
    !compactObjects(provider.models).some((value: Record<string, Object>) => value.slug === selection.model)) {
    throw new Error('模型在当前项目不可用，请重新选择');
  }
  if (!supportedModes(config, selection).includes(settings.runtimeMode)) throw new Error('当前 Provider 或组织策略不允许此权限模式');
  if (settings.runtimeMode !== previousRuntimeMode) {
    const limit = limits.find((entry: ProviderRuntimeModeLimit) => entry.mode === settings.runtimeMode);
    if (limit !== undefined) {
      throw new Error(runtimeModeLimitReasonText(limit.reason) || '当前设置不允许此权限模式');
    }
  }
  if (!interactionModes(config, selection).includes(settings.interactionMode)) throw new Error('此 Provider 不支持所选交互模式');
  const controls = optionControls(config, selection);
  const seen: string[] = [];
  for (const option of selection.options || []) {
    const control = controls.find((value: ModelOptionControl) => value.id === option.id);
    if (!control || seen.includes(option.id) || (control.type === 'boolean' ? typeof option.value !== 'boolean' :
      !control.choices.some((choice: ModelOptionValue) => choice.id === option.value))) throw new Error('模型选项已失效，请重新选择');
    seen.push(option.id);
  }
  return settings;
}
export function launchTask(commandId: string, threadId: string, messageId: string, projectId: string,
  prompt: string, settings: TaskSettings, attachments: Object[] = [], context: Object | undefined = undefined,
  workspaceStrategy: Object = { type: 'root' }): Object {
  if (!projectId.trim() || (!prompt.trim() && attachments.length === 0) || prompt.length > 1000000) {
    throw new Error('请选择项目并填写任务或添加附件');
  }
  const readable = formatMentionPreviewText(prompt).trim();
  const title = readable ? readable.replace(/\s+/g, ' ').slice(0, 72) : 'New task';
  return { commandId, threadId, projectId, creationSource: 'mobile', title, generateTitle: true,
    modelSelection: settings.modelSelection, runtimeMode: settings.runtimeMode, interactionMode: settings.interactionMode,
    workspaceStrategy, initialMessage: { messageId, text: prompt, attachments,
      ...(context === undefined ? {} : { context }) } };
}
export function queuedRuns(runs: Record<string, Object>[], messages: Record<string, Object>[]): QueuedRun[] {
  return compactArray(
    runs.filter((run: Record<string, Object>) => run.status === 'queued'),
    (entry: Object): QueuedRun => {
      const run = record(entry);
      const messageId = text(run.userMessageId);
      const message = messages.find((row: Record<string, Object>) => row.id === messageId);
      const attachments = message && message.attachments !== undefined ? compactArray(message.attachments, (value: Object) =>
        text(record(value).name)) : [];
      const parsedModel = parseModelSelection(run.modelSelection);
      const item: QueuedRun = {
        id: text(run.id),
        messageId,
        text: message && typeof message.text === 'string' ? message.text : '',
        position: typeof run.queuePosition === 'number' ? run.queuePosition : Number.MAX_SAFE_INTEGER,
        held: run.queueHeld === true,
        attachmentNames: attachments
      };
      if (parsedModel !== undefined) {
        item.modelSelection = cloneModelSelection(parsedModel);
      }
      if (message && message.followsThreadSelection === true) {
        item.followsThreadSelection = true;
      }
      return item;
    }
  ).sort((a: QueuedRun, b: QueuedRun) => a.position - b.position);
}
export function queueCommand(
  commandId: string,
  threadId: string,
  action: string,
  runId: string,
  beforeRunId: string | null = null,
  prompt: string = '',
  modelSelection?: ModelSelection
): Object {
  if (action === 'resume') return { type: 'queue.resume', commandId, threadId };
  if (!['start', 'cancel', 'edit', 'reorder'].includes(action) || !runId) throw new Error('队列操作无效');
  if (action === 'reorder' && beforeRunId === runId) throw new Error('不能将任务排在自身之前');
  if (action === 'edit' && !prompt.trim()) throw new Error('请输入待发送内容');
  if (action === 'edit') {
    if (modelSelection !== undefined) {
      return { type: 'queued-run.edit', commandId, threadId, runId, text: prompt, modelSelection };
    }
    return { type: 'queued-run.edit', commandId, threadId, runId, text: prompt };
  }
  if (action === 'reorder') {
    return { type: 'queued-run.reorder', commandId, threadId, runId, beforeRunId };
  }
  return { type: 'queued-run.' + action, commandId, threadId, runId };
}

export interface ComposerExpandInput {
  text: string;
  previewText?: string;
  compactTextWidthVp: number;
  singleLineTextWidthVp: number;
  measuredLineCount: number;
  currentlyExpanded: boolean;
}

export interface CompactEditorGeometryInput {
  rowWidthVp: number;
  measuredSlotLeftVp: number;
  measuredSlotWidthVp: number;
  hasSendModeBadge: boolean;
  hasExtraRightAction?: boolean;
}

export interface CompactEditorGeometry {
  leftVp: number;
  widthVp: number;
  textWidthVp: number;
}

export interface ExpandedModelLayout {
  iconOnly: boolean;
  showSummary: boolean;
  maxLabelWidthVp: number;
  maxSummaryWidthVp: number;
  maxButtonWidthVp: number;
}

const COMPACT_LEFT_DEFAULT_VP = 48;
const COMPACT_RIGHT_RESERVED_VP = 94;
const COMPACT_EXTRA_RIGHT_RESERVED_VP = 40;
const COMPACT_BADGE_RESERVED_VP = 54;
const COMPACT_FALLBACK_WIDTH_VP = 140;
const COMPACT_TEXT_INSET_VP = 16;
const EXPAND_HYSTERESIS_VP = 4;

const EXPANDED_MODEL_FALLBACK_SLOT_VP = 180;
const EXPANDED_MODEL_ICON_ONLY_MIN_VP = 56;
const EXPANDED_MODEL_CHROME_NO_SUMMARY_VP = 55;
const EXPANDED_MODEL_CHROME_WITH_SUMMARY_VP = 60;
const EXPANDED_MODEL_SUMMARY_MIN_BUDGET_VP = 72;
const EXPANDED_MODEL_SUMMARY_MAX_VP = 88;
const EXPANDED_MODEL_MIN_PART_VP = 24;

/** 决定输入框是否应从紧凑单行胶囊切换为多行上下布局（与原版 useCompactComposerEditor 一致并防边界抖动）。 */
export function shouldExpandComposer(input: ComposerExpandInput): boolean {
  const effective = (input.text || '') + (input.previewText || '');
  if (effective.length === 0) return false;
  if (effective.includes('\n') || effective.includes('\r')) return true;
  if (Number.isFinite(input.measuredLineCount) && input.measuredLineCount > 1) return true;
  const compactWidth = Number.isFinite(input.compactTextWidthVp) ? Math.max(0, input.compactTextWidthVp) : 0;
  const singleLineWidth = Number.isFinite(input.singleLineTextWidthVp) ? Math.max(0, input.singleLineTextWidthVp) : 0;
  if (compactWidth > 0 && singleLineWidth > 0) {
    const threshold = input.currentlyExpanded ? Math.max(0, compactWidth - EXPAND_HYSTERESIS_VP) : compactWidth;
    if (singleLineWidth > threshold) return true;
  }
  return false;
}

/** 计算单行输入态中间 TextArea 槽位坐标、总宽及用于换行判断的可用文字宽度。 */
export function resolveCompactEditorGeometry(input: CompactEditorGeometryInput): CompactEditorGeometry {
  const measuredW = Number.isFinite(input.measuredSlotWidthVp) ? input.measuredSlotWidthVp : 0;
  const measuredL = Number.isFinite(input.measuredSlotLeftVp) ? input.measuredSlotLeftVp : 0;
  if (measuredW > 0) {
    const widthVp = Math.max(40, measuredW);
    return {
      leftVp: Math.max(0, measuredL),
      widthVp,
      textWidthVp: Math.max(0, widthVp - COMPACT_TEXT_INSET_VP)
    };
  }
  const rowW = Number.isFinite(input.rowWidthVp) ? input.rowWidthVp : 0;
  const leftVp = COMPACT_LEFT_DEFAULT_VP + (input.hasSendModeBadge ? COMPACT_BADGE_RESERVED_VP : 0);
  const rightVp = COMPACT_RIGHT_RESERVED_VP + (input.hasExtraRightAction === true ? COMPACT_EXTRA_RIGHT_RESERVED_VP : 0);
  const widthVp = rowW > 0
    ? Math.max(60, rowW - leftVp - rightVp)
    : COMPACT_FALLBACK_WIDTH_VP;
  return {
    leftVp,
    widthVp,
    textWidthVp: Math.max(0, widthVp - COMPACT_TEXT_INSET_VP)
  };
}

/** 为展开态底部模型选择器计算严格不溢出的名称与选项摘要最大宽度预算，兼容超长模型名与大字体。 */
export function layoutExpandedModelControl(
  slotWidthVp: number,
  labelWidthVp: number,
  summaryWidthVp: number,
  hasSummary: boolean
): ExpandedModelLayout {
  const rawSlot = Number.isFinite(slotWidthVp) && slotWidthVp > 0 ? Math.floor(slotWidthVp) : EXPANDED_MODEL_FALLBACK_SLOT_VP;
  const safeSlot = Math.max(0, rawSlot);
  if (safeSlot < EXPANDED_MODEL_ICON_ONLY_MIN_VP) {
    return {
      iconOnly: true,
      showSummary: false,
      maxLabelWidthVp: 0,
      maxSummaryWidthVp: 0,
      maxButtonWidthVp: safeSlot
    };
  }
  const withSummaryBudget = Math.max(0, safeSlot - EXPANDED_MODEL_CHROME_WITH_SUMMARY_VP);
  const canShowSummary = hasSummary && withSummaryBudget >= EXPANDED_MODEL_SUMMARY_MIN_BUDGET_VP;
  if (!canShowSummary) {
    return {
      iconOnly: false,
      showSummary: false,
      maxLabelWidthVp: Math.max(0, safeSlot - EXPANDED_MODEL_CHROME_NO_SUMMARY_VP),
      maxSummaryWidthVp: 0,
      maxButtonWidthVp: safeSlot
    };
  }
  const budget = withSummaryBudget;
  const defaultSummaryCap = Math.max(EXPANDED_MODEL_MIN_PART_VP, Math.min(EXPANDED_MODEL_SUMMARY_MAX_VP, Math.floor(budget * 0.36)));
  const needLabel = Number.isFinite(labelWidthVp) && labelWidthVp > 0 ? Math.ceil(labelWidthVp) + 2 : budget;
  const needSummary = Number.isFinite(summaryWidthVp) && summaryWidthVp > 0 ? Math.ceil(summaryWidthVp) + 2 : defaultSummaryCap;

  let maxLabelWidthVp: number;
  let maxSummaryWidthVp: number;
  if (needLabel + needSummary <= budget) {
    maxSummaryWidthVp = needSummary;
    maxLabelWidthVp = Math.max(needLabel, budget - needSummary);
  } else if (needSummary <= defaultSummaryCap) {
    maxSummaryWidthVp = needSummary;
    maxLabelWidthVp = Math.max(EXPANDED_MODEL_MIN_PART_VP, budget - maxSummaryWidthVp);
  } else if (needLabel <= budget - defaultSummaryCap) {
    maxLabelWidthVp = needLabel;
    maxSummaryWidthVp = Math.max(EXPANDED_MODEL_MIN_PART_VP, budget - maxLabelWidthVp);
  } else {
    maxSummaryWidthVp = defaultSummaryCap;
    maxLabelWidthVp = Math.max(EXPANDED_MODEL_MIN_PART_VP, budget - maxSummaryWidthVp);
  }
  if (maxLabelWidthVp + maxSummaryWidthVp > budget) {
    maxLabelWidthVp = Math.max(0, budget - maxSummaryWidthVp);
  }
  return {
    iconOnly: false,
    showSummary: true,
    maxLabelWidthVp,
    maxSummaryWidthVp,
    maxButtonWidthVp: safeSlot
  };
}

const EXTERNAL_LINK_SCHEME = /^(?:https?:|mailto:|tel:|t3-thread:)/i;

/** Replaces inline Markdown file-mention links `[name](path)` with concise readable names in previews. */
export function formatMentionPreviewText(raw: string): string {
  if (!raw || !raw.includes('](')) return raw;
  return raw.replace(/\[([^\[\]\r\n]+)\]\(([^)\s]+)\)/g, (full: string, label: string, dest: string): string => {
    const cleanDest = dest.startsWith('<') && dest.endsWith('>') ? dest.slice(1, -1) : dest;
    if (!cleanDest || EXTERNAL_LINK_SCHEME.test(cleanDest)) return full;
    const cleanLabel = label.replace(/\\([\\\[\]])/g, '$1').trim();
    if (!cleanLabel) return full;
    return cleanLabel.startsWith('@') ? cleanLabel : '@' + cleanLabel;
  });
}

export interface ModelFavoriteEntry {
  provider: string;
  model: string;
}

export function modelFavoriteKey(provider: string, model: string): string {
  return provider.trim() + '\u0000' + model.trim();
}

export function parseModelFavorites(config: Object): ModelFavoriteEntry[] {
  const root = record(config);
  const settings = root.settings !== undefined && root.settings !== null ? record(root.settings) : {} as Record<string, Object>;
  const raw = settings.favorites;
  if (!Array.isArray(raw)) return [];
  const seen: Set<string> = new Set();
  const result: ModelFavoriteEntry[] = [];
  for (const item of compactObjects(raw)) {
    const provider = typeof item.provider === 'string' ? item.provider.trim() : '';
    const model = typeof item.model === 'string' ? item.model.trim() : '';
    if (!provider || !model) continue;
    const key = modelFavoriteKey(provider, model);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ provider, model });
  }
  return result;
}

export function serverHasModelFavorites(config: Object): boolean {
  const root = record(config);
  if (root.settings === undefined || root.settings === null) return false;
  const settings = record(root.settings);
  return Array.isArray(settings.favorites);
}

export interface SetModelFavoritePatchEntry {
  provider: string;
  model: string;
  favorite: boolean;
}

export type ComposerAttachmentKind = 'image' | 'video' | 'file';

export function composerAttachmentKind(type: string, name: string, mimeType: string): ComposerAttachmentKind {
  const mime = (mimeType || '').trim().toLowerCase();
  const cleanName = (name || '').trim();
  if (mime.startsWith('video/') || /\.(?:mp4|webm|mov|m4v|ogv|mkv|avi|3gp)$/i.test(cleanName)) {
    return 'video';
  }
  if (type === 'image' || mime.startsWith('image/') ||
    /\.(?:png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i.test(cleanName)) {
    return 'image';
  }
  return 'file';
}

export function composerAttachmentExtensionBadge(name: string, mimeType: string): string {
  const cleanName = (name || '').trim();
  const dot = cleanName.lastIndexOf('.');
  if (dot > 0 && dot < cleanName.length - 1) {
    const ext = cleanName.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (ext.length >= 1 && ext.length <= 5) return ext.slice(0, 4);
  }
  const mime = (mimeType || '').trim().toLowerCase();
  if (mime === 'application/pdf') return 'PDF';
  if (mime === 'application/json') return 'JSON';
  if (mime === 'text/plain') return 'TXT';
  if (mime === 'text/markdown') return 'MD';
  if (mime === 'text/html') return 'HTML';
  if (mime.startsWith('video/')) return 'VID';
  if (mime.startsWith('audio/')) return 'AUD';
  if (mime.startsWith('image/')) return 'IMG';
  return 'FILE';
}

export function formatAttachmentSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '';
  if (sizeBytes < 1024) return Math.round(sizeBytes) + ' B';
  if (sizeBytes < 1024 * 1024) {
    const kb = sizeBytes / 1024;
    return (kb >= 100 ? Math.round(kb) : Number(kb.toFixed(1))) + ' KB';
  }
  const mb = sizeBytes / (1024 * 1024);
  return (mb >= 100 ? Math.round(mb) : Number(mb.toFixed(1))) + ' MB';
}

export function composerContextChipLabel(kind: string, label: string): string {
  const cleanLabel = (label || '').trim();
  if (!cleanLabel) return kind || '引用';
  if (kind === 'mention') return cleanLabel.startsWith('@') ? cleanLabel : '@' + cleanLabel;
  if (kind === 'skill') return cleanLabel.startsWith('skill:') ? cleanLabel : 'skill:' + cleanLabel;
  if (kind === 'terminal') return '终端 · ' + cleanLabel;
  if (kind === 'thread') return '会话 · ' + cleanLabel;
  if (kind === 'environment') return '环境 · ' + cleanLabel;
  if (kind === 'review-comment') return '评审 · ' + cleanLabel;
  if (kind === 'response') return '回复 · ' + cleanLabel;
  return (kind ? kind + ': ' : '') + cleanLabel;
}

export function modelFavoriteUpdatePatch(
  provider: string,
  model: string,
  favorite: boolean,
  localFallbackFavorites: ModelFavoriteEntry[],
  config: Object
): Record<string, Object> {
  const p = provider.trim();
  const m = model.trim();
  if (!p || !m) throw new Error('模型标识无效');
  const entry: SetModelFavoritePatchEntry = { provider: p, model: m, favorite };
  const patch: Record<string, Object> = {
    setModelFavorites: [entry]
  };
  if (!serverHasModelFavorites(config) && localFallbackFavorites.length > 0) {
    const migrate: Record<string, Object> = { favorites: localFallbackFavorites };
    patch.migrateModelPreferences = migrate;
  }
  return patch;
}
