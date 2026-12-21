// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/orchestrationV2ShellWire.ts
// - packages/contracts/src/orchestrationV2.ts (OrchestrationV2ThreadShellPatch, OrchestrationV2ShellStreamItem)

type JsonRow = Record<string, Object | null>;

interface ScalarDefaultEntry {
  key: string;
  value: string | number | boolean;
}

export class ShellWireDecodeError extends Error {
  readonly code: string = 'shell_wire_decode_error';

  constructor(message: string) {
    super(message);
    this.name = 'ShellWireDecodeError';
  }
}

export class ShellPatchBaseMissingError extends Error {
  readonly code: string = 'shell_patch_base_missing';
  readonly threadId: string;

  constructor(message: string, threadId: string = '') {
    super(message);
    this.name = 'ShellPatchBaseMissingError';
    this.threadId = threadId;
  }
}

export function isShellWireDecodeError(err: Object | null | undefined): boolean {
  if (err instanceof ShellWireDecodeError) return true;
  if (err === null || err === undefined || typeof err !== 'object') return false;
  const row = err as Record<string, Object>;
  return row.name === 'ShellWireDecodeError' || row.code === 'shell_wire_decode_error';
}

export function isShellPatchBaseMissingError(err: Object | null | undefined): boolean {
  if (err instanceof ShellPatchBaseMissingError) return true;
  if (err === null || err === undefined || typeof err !== 'object') return false;
  const row = err as Record<string, Object>;
  return row.name === 'ShellPatchBaseMissingError' || row.code === 'shell_patch_base_missing';
}

export const PROJECT_INTERN_KEYS: string[] = [
  'id',
  'workspaceRoot'
];

export const THREAD_INTERN_KEYS: string[] = [
  'id',
  'projectId',
  'providerInstanceId',
  'branch',
  'worktreePath',
  'activeProviderThreadId',
  'latestRunId',
  'activeRunId'
];

const PROJECT_NULL_KEYS: string[] = [
  'defaultModelSelection'
];

const PROJECT_EMPTY_ARRAY_KEYS: string[] = [
  'scripts'
];

const THREAD_NULL_KEYS: string[] = [
  'branch',
  'worktreePath',
  'forkedFrom',
  'activeProviderThreadId',
  'latestRunId',
  'latestRunRequestedAt',
  'latestRunStartedAt',
  'latestRunCompletedAt',
  'activeRunId',
  'activityRunStartedAt',
  'activityRunStatus',
  'lastError',
  'lastErrorClass',
  'lastErrorCode',
  'usageLimitResetAt',
  'pendingRuntimeRequest',
  'latestVisibleMessage',
  'latestUserMessageAt',
  'latestUserAuthoredMessageAt',
  'goal',
  'archivedAt',
  'settledOverride',
  'settledAt',
  'unsettledAt',
  'snoozedUntil',
  'snoozedAt',
  'limitRecovery',
  'pinnedAt',
  'autoSettleDisabledAt',
  'pinOrderKey',
  'lastVisitedAt',
  'opens',
  'titleRegeneration',
  'lastTitleRegeneration',
  'deletedAt'
];

const THREAD_SCALAR_DEFAULTS: ScalarDefaultEntry[] = [
  { key: 'createdBy', value: 'user' },
  { key: 'creationSource', value: 'web' },
  { key: 'runtimeMode', value: 'full-access' },
  { key: 'interactionMode', value: 'default' },
  { key: 'latestRunStopRequested', value: false },
  { key: 'latestRunBackgroundWake', value: false },
  { key: 'latestRunQuiet', value: false },
  { key: 'blockedOnThreadWait', value: false },
  { key: 'status', value: 'idle' },
  { key: 'pendingGuestMessageCount', value: 0 },
  { key: 'hasActionableProposedPlan', value: false },
  { key: 'itemCount', value: 0 }
];

const THREAD_EMPTY_ARRAY_KEYS: string[] = [
  'pendingBackgroundTasks',
  'providerInstanceHistory'
];

const LINEAGE_NULL_KEYS: string[] = [
  'parentThreadId',
  'relationshipToParent'
];

function isPlainObject(value: Object | null | undefined): boolean {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj: Object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function toJsonRow(value: Object | null | undefined, message: string): JsonRow {
  if (!isPlainObject(value)) {
    throw new ShellWireDecodeError(message);
  }
  return value as JsonRow;
}

function toRecord(row: JsonRow): Record<string, Object> {
  const boxed: Object = row;
  return boxed as Record<string, Object>;
}

function cloneJsonRow(source: JsonRow, skipWireMarkers: boolean = false): JsonRow {
  const out: JsonRow = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (skipWireMarkers && (key === 'ids' || key === 'compactShell')) continue;
    const val = source[key];
    if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

export function cloneShellRecord(raw: Object): Record<string, Object> {
  return toRecord(cloneJsonRow(toJsonRow(raw, '协议格式错误：需要对象')));
}

export function isCompactShellWireFrame(raw: Object | null | undefined): boolean {
  if (!isPlainObject(raw)) return false;
  const row = raw as JsonRow;
  if (row['compactShell'] === true) return true;
  return hasOwn(row, 'ids') && row['ids'] !== undefined;
}

function parseIdsTable(rawIds: Object | null | undefined): string[] {
  if (!Array.isArray(rawIds)) {
    throw new ShellWireDecodeError('Shell ID 驻留表无效');
  }
  const entries = rawIds as (Object | null | undefined)[];
  const ids: string[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (typeof entry !== 'string') {
      throw new ShellWireDecodeError('Shell ID 驻留表包含非字符串项');
    }
    ids.push(entry);
  }
  return ids;
}

function resolveInternedValue(value: Object | null | undefined, ids: string[]): Object | null | undefined {
  if (typeof value !== 'number') return value;
  const index = value as number;
  if (!Number.isSafeInteger(index) || index < 0 || index >= ids.length) {
    throw new ShellWireDecodeError('Shell ID 驻留表索引无效');
  }
  return ids[index];
}

function expandModelSelectionIds(selection: Object | null | undefined, ids: string[]): Object | null | undefined {
  if (!isPlainObject(selection)) return selection;
  const out = cloneJsonRow(selection as JsonRow);
  if (hasOwn(out, 'instanceId')) {
    const resolved = resolveInternedValue(out['instanceId'], ids);
    if (resolved !== undefined) out['instanceId'] = resolved;
  }
  if (hasOwn(out, 'model')) {
    const resolved = resolveInternedValue(out['model'], ids);
    if (resolved !== undefined) out['model'] = resolved;
  }
  return out;
}

function expandProjectIds(project: JsonRow, ids: string[]): void {
  for (let i = 0; i < PROJECT_INTERN_KEYS.length; i += 1) {
    const key = PROJECT_INTERN_KEYS[i];
    if (hasOwn(project, key)) {
      const resolved = resolveInternedValue(project[key], ids);
      if (resolved !== undefined) project[key] = resolved;
    }
  }
  if (hasOwn(project, 'defaultModelSelection')) {
    const resolved = expandModelSelectionIds(project['defaultModelSelection'], ids);
    if (resolved !== undefined) project['defaultModelSelection'] = resolved;
  }
}

function expandThreadIds(thread: JsonRow, ids: string[]): void {
  for (let i = 0; i < THREAD_INTERN_KEYS.length; i += 1) {
    const key = THREAD_INTERN_KEYS[i];
    if (hasOwn(thread, key)) {
      const resolved = resolveInternedValue(thread[key], ids);
      if (resolved !== undefined) thread[key] = resolved;
    }
  }
  if (hasOwn(thread, 'modelSelection')) {
    const resolved = expandModelSelectionIds(thread['modelSelection'], ids);
    if (resolved !== undefined) thread['modelSelection'] = resolved;
  }
  if (hasOwn(thread, 'lineage') && isPlainObject(thread['lineage'])) {
    const lineage = cloneJsonRow(thread['lineage'] as JsonRow);
    if (hasOwn(lineage, 'parentThreadId')) {
      const resolved = resolveInternedValue(lineage['parentThreadId'], ids);
      if (resolved !== undefined) lineage['parentThreadId'] = resolved;
    }
    if (hasOwn(lineage, 'rootThreadId')) {
      const resolved = resolveInternedValue(lineage['rootThreadId'], ids);
      if (resolved !== undefined) lineage['rootThreadId'] = resolved;
    }
    thread['lineage'] = lineage;
  }
  if (hasOwn(thread, 'providerInstanceHistory') && Array.isArray(thread['providerInstanceHistory'])) {
    const rawHistory = thread['providerInstanceHistory'] as (Object | null | undefined)[];
    const history: (Object | null)[] = [];
    for (let i = 0; i < rawHistory.length; i += 1) {
      const resolved = resolveInternedValue(rawHistory[i], ids);
      history.push(resolved === undefined ? null : resolved);
    }
    thread['providerInstanceHistory'] = history;
  }
}

function expandCountsIds(rawCounts: Object | null | undefined, ids: string[]): Object[] {
  if (!Array.isArray(rawCounts)) {
    throw new ShellWireDecodeError('Shell 计数列表必须是数组');
  }
  const list = rawCounts as (Object | null | undefined)[];
  const out: Object[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const row = cloneJsonRow(toJsonRow(list[i], 'Shell 计数条目无效'));
    if (hasOwn(row, 'projectId')) {
      const resolved = resolveInternedValue(row['projectId'], ids);
      if (resolved !== undefined) row['projectId'] = resolved;
    }
    out.push(row);
  }
  return out;
}

function expandProjectDefaults(row: JsonRow): void {
  for (let i = 0; i < PROJECT_NULL_KEYS.length; i += 1) {
    const key = PROJECT_NULL_KEYS[i];
    if (!hasOwn(row, key)) row[key] = null;
  }
  for (let i = 0; i < PROJECT_EMPTY_ARRAY_KEYS.length; i += 1) {
    const key = PROJECT_EMPTY_ARRAY_KEYS[i];
    if (!hasOwn(row, key)) row[key] = [];
  }
  if (!hasOwn(row, 'updatedAt') && typeof row['createdAt'] === 'string') {
    row['updatedAt'] = row['createdAt'];
  }
}

function expandThreadDefaults(row: JsonRow): void {
  for (let i = 0; i < THREAD_NULL_KEYS.length; i += 1) {
    const key = THREAD_NULL_KEYS[i];
    if (!hasOwn(row, key)) row[key] = null;
  }
  for (let i = 0; i < THREAD_SCALAR_DEFAULTS.length; i += 1) {
    const entry = THREAD_SCALAR_DEFAULTS[i];
    if (!hasOwn(row, entry.key)) row[entry.key] = entry.value;
  }
  for (let i = 0; i < THREAD_EMPTY_ARRAY_KEYS.length; i += 1) {
    const key = THREAD_EMPTY_ARRAY_KEYS[i];
    if (!hasOwn(row, key)) row[key] = [];
  }
  if (!hasOwn(row, 'providerInstanceId') && isPlainObject(row['modelSelection'])) {
    const modelSelection = row['modelSelection'] as JsonRow;
    if (typeof modelSelection['instanceId'] === 'string') {
      row['providerInstanceId'] = modelSelection['instanceId'];
    }
  }
  if (!hasOwn(row, 'visibleItemCount') && typeof row['itemCount'] === 'number') {
    row['visibleItemCount'] = row['itemCount'];
  }
  if (!hasOwn(row, 'updatedAt')) {
    const baseline = typeof row['settledAt'] === 'string' ? row['settledAt'] : row['createdAt'];
    if (typeof baseline === 'string') {
      row['updatedAt'] = baseline;
    }
  }
  if (!hasOwn(row, 'lineage')) {
    if (typeof row['id'] === 'string') {
      const lineage: JsonRow = {
        'parentThreadId': null,
        'relationshipToParent': null,
        'rootThreadId': row['id']
      };
      row['lineage'] = lineage;
    }
  } else if (isPlainObject(row['lineage'])) {
    const lineage = cloneJsonRow(row['lineage'] as JsonRow);
    for (let i = 0; i < LINEAGE_NULL_KEYS.length; i += 1) {
      const key = LINEAGE_NULL_KEYS[i];
      if (!hasOwn(lineage, key)) {
        lineage[key] = null;
      }
    }
    if (!hasOwn(lineage, 'rootThreadId') && typeof row['id'] === 'string') {
      lineage['rootThreadId'] = row['id'];
    }
    row['lineage'] = lineage;
  }
}

function cloneValidatedRows(
  container: JsonRow,
  key: string,
  compact: boolean,
  label: string
): JsonRow[] | undefined {
  if (!hasOwn(container, key)) {
    if (compact) {
      const empty: JsonRow[] = [];
      container[key] = empty;
      return empty;
    }
    return undefined;
  }
  if (!Array.isArray(container[key])) {
    throw new ShellWireDecodeError('Shell 快照 ' + key + ' 必须是数组');
  }
  const rawRows = container[key] as (Object | null | undefined)[];
  const cloned: JsonRow[] = [];
  for (let i = 0; i < rawRows.length; i += 1) {
    cloned.push(cloneJsonRow(toJsonRow(rawRows[i], 'Shell 快照包含无效' + label + '条目')));
  }
  container[key] = cloned;
  return cloned;
}

function expandSnapshotContainerRow(
  rawContainer: JsonRow,
  ids: string[] | undefined,
  compact: boolean,
  skipTopWireMarkers: boolean
): JsonRow {
  const container = cloneJsonRow(rawContainer, skipTopWireMarkers);
  const projects = cloneValidatedRows(container, 'projects', compact, '项目');
  const threads = cloneValidatedRows(container, 'threads', compact, '会话');
  const archivedThreads = cloneValidatedRows(container, 'archivedThreads', compact, '归档会话');

  // STEP 1: ID table expansion MUST run BEFORE default/derived restoration.
  if (ids !== undefined) {
    if (projects !== undefined) {
      for (let i = 0; i < projects.length; i += 1) expandProjectIds(projects[i], ids);
    }
    if (threads !== undefined) {
      for (let i = 0; i < threads.length; i += 1) expandThreadIds(threads[i], ids);
    }
    if (archivedThreads !== undefined) {
      for (let i = 0; i < archivedThreads.length; i += 1) expandThreadIds(archivedThreads[i], ids);
    }
    if (hasOwn(container, 'olderSettled') && container['olderSettled'] !== null) {
      const olderSettled = cloneJsonRow(toJsonRow(container['olderSettled'], 'Shell olderSettled 格式无效'));
      if (hasOwn(olderSettled, 'counts') && olderSettled['counts'] !== null) {
        olderSettled['counts'] = expandCountsIds(olderSettled['counts'], ids);
      }
      container['olderSettled'] = olderSettled;
    }
    if (hasOwn(container, 'counts') && container['counts'] !== null) {
      container['counts'] = expandCountsIds(container['counts'], ids);
    }
  }

  // STEP 2: Default and derived field restoration.
  if (compact) {
    if (projects !== undefined) {
      for (let i = 0; i < projects.length; i += 1) expandProjectDefaults(projects[i]);
    }
    if (threads !== undefined) {
      for (let i = 0; i < threads.length; i += 1) expandThreadDefaults(threads[i]);
    }
    if (archivedThreads !== undefined) {
      for (let i = 0; i < archivedThreads.length; i += 1) expandThreadDefaults(archivedThreads[i]);
    }
  }

  return container;
}

export function expandCompactShellSnapshot(raw: Object): Record<string, Object> {
  const source = toJsonRow(raw, '协议格式错误：需要对象');
  let compact = false;
  if (hasOwn(source, 'compactShell') && source['compactShell'] !== undefined) {
    if (typeof source['compactShell'] !== 'boolean') {
      throw new ShellWireDecodeError('Shell compactShell 标记无效');
    }
    compact = source['compactShell'] === true;
  }
  let ids: string[] | undefined = undefined;
  if (hasOwn(source, 'ids') && source['ids'] !== undefined) {
    ids = parseIdsTable(source['ids']);
  }
  const expanded = expandSnapshotContainerRow(source, ids, compact, true);
  return toRecord(expanded);
}

export function expandCompactShellStreamItem(raw: Object): Record<string, Object> {
  const source = toJsonRow(raw, '协议格式错误：需要对象');
  let compact = false;
  const hasCompactProp = hasOwn(source, 'compactShell') && source['compactShell'] !== undefined;
  if (hasCompactProp) {
    if (typeof source['compactShell'] !== 'boolean') {
      throw new ShellWireDecodeError('Shell compactShell 标记无效');
    }
    compact = source['compactShell'] === true;
  }
  let ids: string[] | undefined = undefined;
  const hasIdsProp = hasOwn(source, 'ids') && source['ids'] !== undefined;
  if (hasIdsProp) {
    ids = parseIdsTable(source['ids']);
  }
  if (!compact && ids === undefined) {
    if (hasOwn(source, 'compactShell') || hasOwn(source, 'ids')) {
      return toRecord(cloneJsonRow(source, true));
    }
    return toRecord(source);
  }
  const out = cloneJsonRow(source, true);
  const kind = out['kind'];
  if (kind === 'snapshot') {
    const rawSnapshot = toJsonRow(out['snapshot'], 'Shell 快照格式无效');
    out['snapshot'] = expandSnapshotContainerRow(rawSnapshot, ids, compact, false);
  } else if (kind === 'thread.updated' && compact) {
    const rawThread = cloneJsonRow(toJsonRow(out['thread'], 'Shell 会话格式无效'));
    expandThreadDefaults(rawThread);
    out['thread'] = rawThread;
  } else if (kind === 'project.updated' && compact) {
    const rawProject = cloneJsonRow(toJsonRow(out['project'], 'Shell 项目格式无效'));
    expandProjectDefaults(rawProject);
    out['project'] = rawProject;
  }
  return toRecord(out);
}

export function applyThreadShellPatch(
  base: Record<string, Object>,
  patch: Record<string, Object>,
  threadId: string
): Record<string, Object> {
  if (typeof threadId !== 'string' || threadId.length === 0) {
    throw new ShellWireDecodeError('会话补丁缺少有效会话标识');
  }
  const baseRow = toJsonRow(base, '会话补丁基准无效');
  if (baseRow['id'] !== threadId) {
    throw new ShellWireDecodeError('会话补丁基准标识不匹配');
  }
  const patchRow = toJsonRow(patch, '会话补丁格式无效');
  if (hasOwn(patchRow, 'id') && patchRow['id'] !== undefined && patchRow['id'] !== threadId) {
    throw new ShellWireDecodeError('会话补丁不允许修改会话标识');
  }
  const next = cloneJsonRow(baseRow);
  const patchKeys = Object.keys(patchRow);
  for (let i = 0; i < patchKeys.length; i += 1) {
    const key = patchKeys[i];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = patchRow[key];
    if (val !== undefined) {
      next[key] = val;
    }
  }
  return toRecord(next);
}
