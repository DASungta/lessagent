// Shared pure-TS agent awareness & notification identity module.
// Self-contained (zero relative imports) so both ArkTS strict mode and Node 22 strip-types share one source of truth.

export type AwarenessPhase =
  | 'starting'
  | 'running'
  | 'waiting_for_approval'
  | 'waiting_for_input'
  | 'completed'
  | 'failed';

export type AwarenessAlertKind = 'approval' | 'input' | 'completed' | 'failed';

export interface AwarenessBackgroundTask {
  taskId: string;
  kind: string;
  awaited: boolean;
}

export interface AwarenessThread {
  id: string;
  projectId: string;
  title: string;
  status: string;
  activityRunStatus: string;
  latestRunId: string;
  latestRunCompletedAt: string;
  latestRunStopRequested: boolean;
  latestRunBackgroundWake: boolean;
  settledOverride: string;
  archivedAt: string;
  deletedAt: string;
  updatedAt: string;
  snoozedAt: string;
  snoozedUntil: string;
  pendingGuestMessageCount: number;
  creationSource: string;
  lineageRelationship: string;
  lineageParentThreadId: string;
  lineageSideChat: boolean;
  lineageWorkflowStep: boolean;
  pendingRequestId: string;
  pendingRequestKind: string;
  pendingRequestCreatedAt: string;
  pendingRequestUserOnly: boolean;
  pendingBackgroundTasks: AwarenessBackgroundTask[];
  modelTitle: string;
}

export interface AwarenessThreadViewLike {
  id: string;
  projectId: string;
  label: string;
  model: string;
  status: string;
  activityRunStatus: string;
  latestRunId: string;
  latestRunCompletedAt: string;
  latestRunStopRequested?: boolean;
  latestRunBackgroundWake?: boolean;
  settledOverride: string;
  archivedAt: string;
  deletedAt: string;
  updatedAt: string;
  snoozedAt: string;
  snoozedUntil: string;
  pendingGuestMessageCount: number;
  creationSource: string;
  lineageRelationship: string;
  lineageParentThreadId: string;
  lineageSideChat: boolean;
  lineageWorkflowStep: boolean;
  pendingRequestId?: string;
  pendingKind: string;
  pendingAt: string;
  pendingUserOnly: boolean;
  pendingBackgroundTasks: Record<string, Object>[];
}

export interface SubagentRequestAwareness {
  requestId: string;
  updatedAt: string;
  waitsForInput: boolean;
  childThreadId: string;
}

export interface ProjectThreadAwarenessInput {
  environmentId: string;
  projectTitle: string;
  thread: AwarenessThread;
  pendingSubagentRequest?: SubagentRequestAwareness | null;
  ignoreSettledOverride?: boolean;
}

export interface ThreadAwarenessState {
  environmentId: string;
  threadId: string;
  projectTitle: string;
  threadTitle: string;
  phase: AwarenessPhase;
  alertKind: AwarenessAlertKind | null;
  headline: string;
  detail: string;
  modelTitle: string;
  updatedAt: string;
  requestId: string;
  latestRunId: string;
  dedupeKey: string;
  notifyId: number;
}

export interface AwarenessNotificationCopy {
  title: string;
  body: string;
}

const PULL_REQUEST_WATCH_TASK_ID = 'pull-request-watch:';

export function utf8Bytes(input: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let cp = input.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < input.length) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return bytes;
}

export function fnv1a32(bytes: number[]): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i] & 0xff;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function computeNotifyId(environmentId: string, threadId: string): number {
  return (fnv1a32(utf8Bytes(environmentId + '|' + threadId)) & 0x7fffffff) || 1;
}

export function phaseToAlertKind(phase: AwarenessPhase | null): AwarenessAlertKind | null {
  if (phase === 'waiting_for_approval') return 'approval';
  if (phase === 'waiting_for_input') return 'input';
  if (phase === 'completed') return 'completed';
  if (phase === 'failed') return 'failed';
  return null;
}

export function alertKindToPhase(kind: string): AwarenessPhase | null {
  if (kind === 'approval') return 'waiting_for_approval';
  if (kind === 'input') return 'waiting_for_input';
  if (kind === 'completed') return 'completed';
  if (kind === 'failed') return 'failed';
  return null;
}

export function isAlertPhase(phase: AwarenessPhase | null): boolean {
  return phaseToAlertKind(phase) !== null;
}

export function awarenessDedupeKey(
  environmentId: string,
  topThreadId: string,
  phase: AwarenessPhase,
  requestOrRunId: string
): string {
  return environmentId + '|' + topThreadId + '|' + phase + '|' + requestOrRunId;
}

export function isListedThreadLineage(thread: AwarenessThread): boolean {
  return thread.lineageRelationship !== 'subagent' &&
    !thread.lineageSideChat &&
    !thread.lineageWorkflowStep;
}

export function isProviderNativeSubagentThread(thread: AwarenessThread): boolean {
  return thread.lineageRelationship === 'subagent' && thread.creationSource === 'provider';
}

export function isPullRequestWatchTask(task: AwarenessBackgroundTask): boolean {
  return task.taskId.startsWith(PULL_REQUEST_WATCH_TASK_ID);
}

export function backgroundWorkHoldsCompletion(tasks: AwarenessBackgroundTask[]): boolean {
  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    if (task.awaited === true || task.kind === 'subagent' || task.kind === 'background_task') {
      return true;
    }
  }
  return false;
}

export function monitorHoldsWakeCompletion(thread: AwarenessThread): boolean {
  if (!thread.latestRunBackgroundWake) return false;
  for (let i = 0; i < thread.pendingBackgroundTasks.length; i += 1) {
    const task = thread.pendingBackgroundTasks[i];
    if (task.kind === 'monitor' && !isPullRequestWatchTask(task)) return true;
  }
  return false;
}

function parseIsoMs(value: string): number {
  if (!value) return NaN;
  return Date.parse(value);
}

// Parity with upstream ThreadSettlementService.ts `isSnoozed`.
export function isThreadSnoozed(thread: AwarenessThread, nowMs: number): boolean {
  const snoozedUntilMs = parseIsoMs(thread.snoozedUntil);
  if (!Number.isFinite(snoozedUntilMs) || snoozedUntilMs <= nowMs) return false;
  if (thread.pendingGuestMessageCount > 0) return false;
  const snoozedAtMs = parseIsoMs(thread.snoozedAt);
  if (thread.pendingRequestKind !== '') {
    if (thread.pendingRequestKind !== 'user_input') return false;
    if (!Number.isFinite(snoozedAtMs)) return false;
    const reqCreatedAtMs = parseIsoMs(thread.pendingRequestCreatedAt);
    if (!Number.isFinite(reqCreatedAtMs) || reqCreatedAtMs > snoozedAtMs) return false;
  }
  const completedAtMs = parseIsoMs(thread.latestRunCompletedAt);
  const wokeOnError =
    thread.status === 'failed' &&
    (!Number.isFinite(snoozedAtMs) || (Number.isFinite(completedAtMs) && completedAtMs > snoozedAtMs));
  return !wokeOnError;
}

// Parity with upstream AgentAwarenessRelay.ts `snoozedCompletion`.
export function isSnoozedCompletion(thread: AwarenessThread, phase: AwarenessPhase | null): boolean {
  if (phase !== 'completed' || !thread.latestRunCompletedAt) return false;
  const completedAtMs = parseIsoMs(thread.latestRunCompletedAt);
  if (!Number.isFinite(completedAtMs)) return false;
  const snoozedAtMs = parseIsoMs(thread.snoozedAt);
  if (Number.isFinite(snoozedAtMs) && completedAtMs < snoozedAtMs) return false;
  return isThreadSnoozed(thread, completedAtMs);
}

// Parity with upstream agentAwareness.ts `subagentAwaitsUser`.
export function subagentAwaitsUser(thread: AwarenessThread): boolean {
  if (thread.archivedAt !== '' || thread.deletedAt !== '') return false;
  const kind = thread.pendingRequestKind;
  return kind !== '' &&
    kind !== 'auth_refresh' &&
    (kind !== 'user_input' || thread.pendingRequestUserOnly === true) &&
    thread.lineageRelationship === 'subagent' &&
    !isProviderNativeSubagentThread(thread) &&
    thread.activityRunStatus !== '';
}

export function sideChatAwaitsUser(thread: AwarenessThread): boolean {
  if (thread.archivedAt !== '' || thread.deletedAt !== '') return false;
  const kind = thread.pendingRequestKind;
  return thread.lineageSideChat === true && kind !== '' && kind !== 'auth_refresh';
}

export function childThreadAwaitsUser(thread: AwarenessThread): boolean {
  return subagentAwaitsUser(thread) || sideChatAwaitsUser(thread);
}

export function findTopLevelThreadId(
  child: AwarenessThread,
  byId: Map<string, AwarenessThread>
): string {
  const seen = new Set<string>();
  seen.add(child.id);
  let current: AwarenessThread | undefined = child;
  while (
    current !== undefined &&
    (current.lineageRelationship === 'subagent' || current.lineageSideChat)
  ) {
    const parentId = current.lineageParentThreadId;
    if (!parentId || seen.has(parentId)) return '';
    seen.add(parentId);
    current = byId.get(parentId);
  }
  if (current === undefined || current.archivedAt !== '' || current.deletedAt !== '') return '';
  return isListedThreadLineage(current) ? current.id : '';
}

function compareIsoTime(left: string, right: string): number {
  const l = parseIsoMs(left);
  const r = parseIsoMs(right);
  if (Number.isFinite(l) && Number.isFinite(r)) return l - r;
  if (Number.isFinite(l)) return 1;
  if (Number.isFinite(r)) return -1;
  return left.localeCompare(right);
}

export function resolvePendingSubagentRequests(
  threads: AwarenessThread[]
): Map<string, SubagentRequestAwareness> {
  const byId = new Map<string, AwarenessThread>();
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    if (thread.id && thread.deletedAt === '') {
      byId.set(thread.id, thread);
    }
  }
  const result = new Map<string, SubagentRequestAwareness>();
  for (let i = 0; i < threads.length; i += 1) {
    const child = threads[i];
    if (!childThreadAwaitsUser(child)) continue;
    const topId = findTopLevelThreadId(child, byId);
    if (!topId) continue;
    const candidate: SubagentRequestAwareness = {
      requestId: child.pendingRequestId || (child.id + ':' + child.pendingRequestKind + ':' + child.pendingRequestCreatedAt),
      updatedAt: child.updatedAt || child.pendingRequestCreatedAt,
      waitsForInput: child.pendingRequestKind === 'user_input',
      childThreadId: child.id
    };
    const existing = result.get(topId);
    if (existing === undefined || compareIsoTime(candidate.updatedAt, existing.updatedAt) > 0) {
      result.set(topId, candidate);
    }
  }
  return result;
}

function resolveAwarenessPhase(
  thread: AwarenessThread,
  subagentRequest: SubagentRequestAwareness | null
): AwarenessPhase | null {
  if (thread.pendingRequestKind === 'user_input') return 'waiting_for_input';
  if (thread.pendingRequestKind !== '' && thread.pendingRequestKind !== 'auth_refresh') {
    return 'waiting_for_approval';
  }
  if (subagentRequest !== null) {
    return subagentRequest.waitsForInput ? 'waiting_for_input' : 'waiting_for_approval';
  }
  const runStatus = thread.activityRunStatus || thread.status;
  if (runStatus === 'preparing' || runStatus === 'starting') return 'starting';
  if (runStatus === 'running' || runStatus === 'waiting') return 'running';
  if (runStatus === 'completed') {
    return backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks) ||
      monitorHoldsWakeCompletion(thread)
      ? 'running'
      : 'completed';
  }
  if (runStatus === 'failed') return 'failed';
  return null;
}

export function headlineForAwarenessPhase(phase: AwarenessPhase): string {
  if (phase === 'starting') return 'Starting agent';
  if (phase === 'running') return 'Agent is working';
  if (phase === 'waiting_for_approval') return 'Approval needed';
  if (phase === 'waiting_for_input') return 'Waiting for input';
  if (phase === 'completed') return 'Agent finished';
  return 'Agent failed';
}

export function projectThreadAwareness(
  input: ProjectThreadAwarenessInput
): ThreadAwarenessState | null {
  const thread = input.thread;
  if (thread.archivedAt !== '' || thread.deletedAt !== '') return null;
  if (!isListedThreadLineage(thread)) return null;
  const subagentRequest = input.pendingSubagentRequest ?? null;
  const phase = resolveAwarenessPhase(thread, subagentRequest);
  if (phase === null) return null;
  if (phase === 'completed' && thread.latestRunStopRequested === true) return null;

  const runStatus = thread.activityRunStatus || thread.status;
  const settledOverride = input.ignoreSettledOverride === true ? '' : thread.settledOverride;
  if (
    settledOverride === 'settled' &&
    (phase === 'completed' ||
      phase === 'failed' ||
      (phase === 'running' && runStatus === 'completed')) &&
    !backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)
  ) {
    return null;
  }

  if (isSnoozedCompletion(thread, phase)) return null;

  const ownWaiting = thread.pendingRequestKind !== '' && thread.pendingRequestKind !== 'auth_refresh';
  const childDrivenWait =
    !ownWaiting &&
    subagentRequest !== null &&
    (phase === 'waiting_for_approval' || phase === 'waiting_for_input');

  const requestId = ownWaiting
    ? thread.pendingRequestId
    : childDrivenWait && subagentRequest !== null
      ? subagentRequest.requestId
      : '';

  let updatedAt = thread.updatedAt;
  if (childDrivenWait && subagentRequest !== null && subagentRequest.updatedAt) {
    if (!updatedAt || compareIsoTime(subagentRequest.updatedAt, updatedAt) > 0) {
      updatedAt = subagentRequest.updatedAt;
    }
  }

  const dedupeToken = requestId || thread.latestRunId || updatedAt;
  const detail =
    phase === 'completed'
      ? 'Review the completed task.'
      : phase === 'failed'
        ? 'The agent run failed.'
        : '';

  return {
    environmentId: input.environmentId,
    threadId: thread.id,
    projectTitle: input.projectTitle,
    threadTitle: thread.title,
    phase,
    alertKind: phaseToAlertKind(phase),
    headline: headlineForAwarenessPhase(phase),
    detail,
    modelTitle: thread.modelTitle,
    updatedAt,
    requestId,
    latestRunId: thread.latestRunId,
    dedupeKey: awarenessDedupeKey(input.environmentId, thread.id, phase, dedupeToken),
    notifyId: computeNotifyId(input.environmentId, thread.id)
  };
}

function parseTasks(rawTasks: Object | undefined): AwarenessBackgroundTask[] {
  if (!Array.isArray(rawTasks)) return [];
  const tasks: AwarenessBackgroundTask[] = [];
  for (let i = 0; i < rawTasks.length; i += 1) {
    const entry = rawTasks[i];
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, Object>;
    tasks.push({
      taskId: typeof row.taskId === 'string' ? row.taskId : '',
      kind: typeof row.kind === 'string' ? row.kind : '',
      awaited: row.awaited === true
    });
  }
  return tasks;
}

export function awarenessThreadFromView(view: AwarenessThreadViewLike): AwarenessThread {
  return {
    id: view.id,
    projectId: view.projectId,
    title: view.label,
    status: view.status,
    activityRunStatus: view.activityRunStatus,
    latestRunId: view.latestRunId,
    latestRunCompletedAt: view.latestRunCompletedAt,
    latestRunStopRequested: view.latestRunStopRequested === true,
    latestRunBackgroundWake: view.latestRunBackgroundWake === true,
    settledOverride: view.settledOverride,
    archivedAt: view.archivedAt,
    deletedAt: view.deletedAt,
    updatedAt: view.updatedAt,
    snoozedAt: view.snoozedAt,
    snoozedUntil: view.snoozedUntil,
    pendingGuestMessageCount: view.pendingGuestMessageCount,
    creationSource: view.creationSource,
    lineageRelationship: view.lineageRelationship,
    lineageParentThreadId: view.lineageParentThreadId,
    lineageSideChat: view.lineageSideChat === true,
    lineageWorkflowStep: view.lineageWorkflowStep === true,
    pendingRequestId: typeof view.pendingRequestId === 'string' ? view.pendingRequestId : '',
    pendingRequestKind: view.pendingKind,
    pendingRequestCreatedAt: view.pendingAt,
    pendingRequestUserOnly: view.pendingUserOnly === true,
    pendingBackgroundTasks: parseTasks(view.pendingBackgroundTasks),
    modelTitle: view.model
  };
}

function asString(value: Object | undefined | null): string {
  return typeof value === 'string' ? value : '';
}

function asRecord(value: Object | undefined | null): Record<string, Object> | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, Object>;
}

export function awarenessThreadFromRaw(raw: Record<string, Object>): AwarenessThread {
  const pending = asRecord(raw.pendingRuntimeRequest);
  const lineage = asRecord(raw.lineage);
  const modelSelection = asRecord(raw.modelSelection);
  return {
    id: asString(raw.id),
    projectId: asString(raw.projectId),
    title: asString(raw.title) || '新会话',
    status: asString(raw.status),
    activityRunStatus: asString(raw.activityRunStatus),
    latestRunId: asString(raw.latestRunId),
    latestRunCompletedAt: asString(raw.latestRunCompletedAt),
    latestRunStopRequested: raw.latestRunStopRequested === true,
    latestRunBackgroundWake: raw.latestRunBackgroundWake === true,
    settledOverride: asString(raw.settledOverride),
    archivedAt: asString(raw.archivedAt),
    deletedAt: asString(raw.deletedAt),
    updatedAt: asString(raw.updatedAt),
    snoozedAt: asString(raw.snoozedAt),
    snoozedUntil: asString(raw.snoozedUntil),
    pendingGuestMessageCount: typeof raw.pendingGuestMessageCount === 'number' &&
      Number.isFinite(raw.pendingGuestMessageCount) ? (raw.pendingGuestMessageCount as number) : 0,
    creationSource: asString(raw.creationSource),
    lineageRelationship: lineage !== undefined ? asString(lineage.relationshipToParent) : '',
    lineageParentThreadId: lineage !== undefined ? asString(lineage.parentThreadId) : '',
    lineageSideChat: lineage !== undefined && lineage.sideChat === true,
    lineageWorkflowStep: lineage !== undefined && lineage.workflowStep === true,
    pendingRequestId: pending !== undefined ? asString(pending.id) : '',
    pendingRequestKind: pending !== undefined ? asString(pending.kind) : '',
    pendingRequestCreatedAt: pending !== undefined ? asString(pending.createdAt) : '',
    pendingRequestUserOnly: pending !== undefined && pending.userOnly === true,
    pendingBackgroundTasks: parseTasks(raw.pendingBackgroundTasks),
    modelTitle: modelSelection !== undefined ? asString(modelSelection.model) : ''
  };
}

export function alertCopyForKind(
  kind: AwarenessAlertKind,
  environmentLabel: string = ''
): AwarenessNotificationCopy {
  const env = environmentLabel.trim();
  const prefix = env ? '[' + env + '] ' : '';
  if (kind === 'approval') {
    return {
      title: '简码 · 等待审批',
      body: prefix + '有一个任务等待你审批，点击查看会话。'
    };
  }
  if (kind === 'input') {
    return {
      title: '简码 · 等待输入',
      body: prefix + '有一个任务等待你回复，点击查看会话。'
    };
  }
  if (kind === 'completed') {
    return {
      title: '简码 · 任务已完成',
      body: prefix + '一个任务已完成，点击查看会话。'
    };
  }
  return {
    title: '简码 · 任务失败',
    body: prefix + '一个任务执行失败，请打开会话查看状态。'
  };
}
