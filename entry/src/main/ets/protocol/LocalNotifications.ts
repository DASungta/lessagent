import {
  AwarenessAlertKind,
  AwarenessNotificationCopy,
  AwarenessPhase,
  AwarenessThread,
  AwarenessThreadViewLike,
  ThreadAwarenessState,
  alertCopyForKind,
  awarenessThreadFromView,
  computeNotifyId,
  findTopLevelThreadId,
  isListedThreadLineage,
  projectThreadAwareness,
  resolvePendingSubagentRequests
} from './Awareness';

export { computeNotifyId };

export interface NotificationTarget {
  localId?: string;
  environmentId: string;
  threadId: string;
  kind?: string;
  eventId?: string;
}

export interface NotificationRun { id: string; status: string; }

export const NOTIFICATION_ACTION = 'com.dasungta.lessagent.OPEN_THREAD_NOTIFICATION';
export const NOTIFICATION_PAYLOAD_VERSION = '1';
export const NOTIFICATION_TARGET_TTL_MS = 60000;
export const LOCAL_COMPLETION_CONFIRM_DELAY_MS = 5000;

const LOCAL_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,256}$/;
const ENV_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,256}$/;
const THREAD_ID_PATTERN = /^[a-zA-Z0-9._:%-]{1,2048}$/;
const EVENT_ID_PATTERN = /^[a-zA-Z0-9._:%@|-]{1,2048}$/;
const VALID_ALERT_KINDS: string[] = ['approval', 'input', 'completed', 'failed'];

function validId(value: Object | undefined, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value) || value.includes('..')) {
    throw new Error('通知目标无效');
  }
  return value;
}

export function notificationTarget(value: Object): NotificationTarget {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('通知目标无效');
  }
  const row = value as Record<string, Object>;
  const environmentId = validId(row.environmentId, ENV_ID_PATTERN);
  const threadId = validId(row.threadId, THREAD_ID_PATTERN);
  const result: NotificationTarget = { environmentId, threadId };
  if (row.localId !== undefined) {
    result.localId = validId(row.localId, LOCAL_ID_PATTERN);
  }
  if (row.kind !== undefined && row.kind !== '') {
    if (typeof row.kind !== 'string' || !VALID_ALERT_KINDS.includes(row.kind)) {
      throw new Error('通知目标无效');
    }
    result.kind = row.kind;
  }
  if (row.eventId !== undefined && row.eventId !== '') {
    result.eventId = validId(row.eventId, EVENT_ID_PATTERN);
  }
  return result;
}

export function notificationTargetKey(target: NotificationTarget): string {
  return JSON.stringify([target.localId || '', target.environmentId, target.threadId]);
}

export function notificationEventKey(
  environmentId: string,
  threadId: string,
  kind: string | undefined,
  eventId: string | undefined
): string {
  return environmentId + '|' + threadId + '|' + (kind || '') + '|' + (eventId || '');
}

export function sameNotificationTarget(a: NotificationTarget, b: NotificationTarget): boolean {
  if (a.environmentId !== b.environmentId || a.threadId !== b.threadId) return false;
  if (a.localId && b.localId) return a.localId === b.localId;
  return true;
}

function asPlainRecord(value: Object | undefined | null): Record<string, Object> | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, Object>;
}

function parseJsonRecord(value: Object | undefined): Record<string, Object> | undefined {
  if (typeof value !== 'string') return asPlainRecord(value);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 16384) return undefined;
  try {
    return asPlainRecord(JSON.parse(trimmed) as Object);
  } catch (_) {
    return undefined;
  }
}

function parseQueryString(query: string): Record<string, Object> {
  const out: Record<string, Object> = {};
  if (!query) return out;
  const parts = query.split('&');
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : '';
    const key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
    const val = decodeURIComponent(rawVal.replace(/\+/g, ' '));
    if (key === 'environmentId' || key === 'threadId' || key === 'localId' || key === 'kind' || key === 'eventId') {
      out[key] = val;
    }
  }
  return out;
}

export function isThreadDeepLinkUri(uri: string | undefined): boolean {
  return typeof uri === 'string' && /^(?:lessagent|t3code):\/\/thread(?:$|[/?#])/i.test(uri.trim());
}

export function parseThreadDeepLinkUri(uri: string): NotificationTarget {
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 4096 || /[\u0000-\u0020\u007f\\]/.test(trimmed)) {
    throw new Error('通知目标无效');
  }
  const match = /^(?:lessagent|t3code):\/\/thread(?:\/([^/?#]+)\/([^/?#]+))?(?:\/)?(?:\?([^#]*))?(?:#.*)?$/i.exec(trimmed);
  if (!match) throw new Error('通知目标无效');
  let params: Record<string, Object>;
  try {
    params = parseQueryString(match[3] || '');
    if (match[1] !== undefined && match[2] !== undefined) {
      if (params.environmentId === undefined) params.environmentId = decodeURIComponent(match[1]);
      if (params.threadId === undefined) params.threadId = decodeURIComponent(match[2]);
    }
  } catch (_) {
    throw new Error('通知目标无效');
  }
  return notificationTarget(params);
}

// Returns null when the Want is unrelated; throws Error('通知目标无效') when it is a malformed notification/thread Want.
export function parseNotificationWantParameters(
  action: string | undefined,
  parameters: Object | undefined,
  uri: string | undefined
): NotificationTarget | null {
  const params = asPlainRecord(parameters);
  if (params !== undefined) {
    if (params.t3v === NOTIFICATION_PAYLOAD_VERSION) {
      return notificationTarget(params);
    }
    const nested = parseJsonRecord(params.data);
    if (nested !== undefined && nested.t3v === NOTIFICATION_PAYLOAD_VERSION) {
      return notificationTarget(nested);
    }
    const nestedParams = parseJsonRecord(params.params);
    if (nestedParams !== undefined && nestedParams.t3v === NOTIFICATION_PAYLOAD_VERSION) {
      return notificationTarget(nestedParams);
    }
  }
  if (action === NOTIFICATION_ACTION) {
    if (params !== undefined) {
      if (params.environmentId !== undefined || params.threadId !== undefined) {
        return notificationTarget(params);
      }
      const nested = parseJsonRecord(params.data);
      if (nested !== undefined) return notificationTarget(nested);
    }
    throw new Error('通知目标无效');
  }
  if (isThreadDeepLinkUri(uri)) {
    return parseThreadDeepLinkUri(uri as string);
  }
  return null;
}

export interface NotificationEnvironmentCandidate {
  localId: string;
  environmentId: string;
  kind: string;
  enabled: boolean;
  deleting: boolean;
  visible: boolean;
  selected: boolean;
  ready: boolean;
  liveSynced: boolean;
}

export interface NotificationEnvironmentResolution {
  status: 'resolved' | 'disabled' | 'mismatch' | 'missing';
  localId: string;
}

function candidatePriorityRank(candidate: NotificationEnvironmentCandidate): number {
  if (candidate.selected) return 0;
  if (candidate.ready && candidate.liveSynced) return 1;
  if (candidate.kind !== 'cloud') return 2;
  return 3;
}

export function resolveNotificationEnvironment(
  target: NotificationTarget,
  candidates: NotificationEnvironmentCandidate[]
): NotificationEnvironmentResolution {
  if (target.localId) {
    const exact = candidates.find((c: NotificationEnvironmentCandidate) => c.localId === target.localId);
    if (!exact) return { status: 'missing', localId: '' };
    if (exact.deleting || !exact.visible || exact.environmentId !== target.environmentId) {
      return { status: 'mismatch', localId: '' };
    }
    if (!exact.enabled) {
      return { status: 'disabled', localId: exact.localId };
    }
    return { status: 'resolved', localId: exact.localId };
  }
  const matching = candidates.filter((c: NotificationEnvironmentCandidate) =>
    c.environmentId === target.environmentId && !c.deleting && c.visible);
  if (matching.length === 0) return { status: 'missing', localId: '' };
  const enabled = matching.filter((c: NotificationEnvironmentCandidate) => c.enabled);
  if (enabled.length === 0) return { status: 'disabled', localId: matching[0].localId };
  let best = enabled[0];
  let bestRank = candidatePriorityRank(best);
  for (let i = 1; i < enabled.length; i += 1) {
    const next = enabled[i];
    const nextRank = candidatePriorityRank(next);
    if (
      nextRank < bestRank ||
      (nextRank === bestRank && next.ready && next.liveSynced && !(best.ready && best.liveSynced)) ||
      (nextRank === bestRank && next.ready === best.ready && next.liveSynced === best.liveSynced &&
        next.kind !== 'cloud' && best.kind === 'cloud')
    ) {
      best = next;
      bestRank = nextRank;
    }
  }
  return { status: 'resolved', localId: best.localId };
}

export interface ProjectTitleLike {
  id: string;
  label: string;
}

export interface ShellNotificationInput {
  localId: string;
  environmentId: string;
  environmentLabel: string;
  generation: number;
  liveSynced: boolean;
  liveSyncEpoch: number;
  changeSeq: number;
  changedThreadIds: string[] | null;
  projects: ProjectTitleLike[];
  threads: AwarenessThreadViewLike[];
}

export interface ShellNotificationAlert {
  target: NotificationTarget;
  state: ThreadAwarenessState;
  copy: AwarenessNotificationCopy;
}

export interface ShellNotificationResult {
  baselined: boolean;
  alerts: ShellNotificationAlert[];
  nextConfirmAtMs: number;
}

interface PendingLocalCompletion {
  dueAtMs: number;
  heldCompletion: boolean;
  environmentId: string;
  environmentLabel: string;
  dedupeKey: string;
}

interface ObservedEnvironmentState {
  environmentId: string;
  environmentLabel: string;
  generation: number;
  liveSyncEpoch: number;
  lastChangeSeq: number;
  phases: Map<string, AwarenessPhase | null>;
  threadParentCache: Map<string, string>;
  pendingCompletions: Map<string, PendingLocalCompletion>;
  lastProjects: Map<string, string>;
  lastThreads: Map<string, AwarenessThread>;
}

const MAX_REMEMBERED_KEYS = 2048;

export class ShellNotificationTracker {
  private environments: Map<string, ObservedEnvironmentState> = new Map();
  private emittedKeys: Set<string> = new Set();
  private confirmDelayMs: number;

  constructor(confirmDelayMs: number = LOCAL_COMPLETION_CONFIRM_DELAY_MS) {
    this.confirmDelayMs = Math.max(0, confirmDelayMs);
  }

  private rememberEmitted(key: string): void {
    if (this.emittedKeys.has(key)) {
      this.emittedKeys.delete(key);
    } else if (this.emittedKeys.size >= MAX_REMEMBERED_KEYS) {
      const first = this.emittedKeys.keys().next();
      if (!first.done) this.emittedKeys.delete(first.value);
    }
    this.emittedKeys.add(key);
  }

  private nextPendingDueMs(): number {
    let earliest = 0;
    this.environments.forEach((env: ObservedEnvironmentState) => {
      env.pendingCompletions.forEach((entry: PendingLocalCompletion) => {
        if (earliest === 0 || entry.dueAtMs < earliest) {
          earliest = entry.dueAtMs;
        }
      });
    });
    return earliest;
  }

  private buildAlert(localId: string, environmentLabel: string, state: ThreadAwarenessState): ShellNotificationAlert {
    const kind = state.alertKind as AwarenessAlertKind;
    const eventId = state.requestId || state.latestRunId || '';
    const target: NotificationTarget = {
      localId,
      environmentId: state.environmentId,
      threadId: state.threadId,
      kind
    };
    if (eventId) target.eventId = eventId;
    return {
      target,
      state,
      copy: alertCopyForKind(kind, environmentLabel)
    };
  }

  pruneEnvironment(localId: string): void {
    this.environments.delete(localId);
  }

  pauseEnvironment(localId: string): void {
    const env = this.environments.get(localId);
    if (env) env.pendingCompletions.clear();
  }

  lastObservedChangeSeq(
    localId: string,
    environmentId: string,
    generation: number,
    liveSyncEpoch: number
  ): number {
    const existing = this.environments.get(localId);
    if (
      existing === undefined ||
      existing.environmentId !== environmentId ||
      existing.generation !== generation ||
      existing.liveSyncEpoch !== liveSyncEpoch
    ) {
      return -1;
    }
    return existing.lastChangeSeq;
  }

  clear(): void {
    this.environments.clear();
    this.emittedKeys.clear();
  }

  // Confirms any locally held completions whose confirmation window has elapsed (including settle-during-hold).
  flushConfirmedCompletions(nowMs: number = Date.now()): ShellNotificationResult {
    const alerts: ShellNotificationAlert[] = [];
    this.environments.forEach((env: ObservedEnvironmentState, localId: string) => {
      if (env.pendingCompletions.size === 0) return;
      const dueIds: string[] = [];
      env.pendingCompletions.forEach((entry: PendingLocalCompletion, threadId: string) => {
        if (nowMs >= entry.dueAtMs) dueIds.push(threadId);
      });
      if (dueIds.length === 0) return;

      const allThreads: AwarenessThread[] = [];
      env.lastThreads.forEach((t: AwarenessThread) => allThreads.push(t));
      const subagentRequests = resolvePendingSubagentRequests(allThreads);

      for (let i = 0; i < dueIds.length; i += 1) {
        const threadId = dueIds[i];
        const pending = env.pendingCompletions.get(threadId);
        env.pendingCompletions.delete(threadId);
        if (!pending) continue;
        const thread = env.lastThreads.get(threadId);
        if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') continue;

        const current = projectThreadAwareness({
          environmentId: env.environmentId,
          projectTitle: env.lastProjects.get(thread.projectId) || '项目',
          thread,
          pendingSubagentRequest: subagentRequests.get(threadId) ?? null
        });

        let confirmed: ThreadAwarenessState | null = null;
        if (current && current.phase === 'completed') {
          confirmed = current;
        } else if (current === null && pending.heldCompletion && thread.settledOverride === 'settled') {
          const unsettled = projectThreadAwareness({
            environmentId: env.environmentId,
            projectTitle: env.lastProjects.get(thread.projectId) || '项目',
            thread,
            pendingSubagentRequest: subagentRequests.get(threadId) ?? null,
            ignoreSettledOverride: true
          });
          if (unsettled && unsettled.phase === 'completed') {
            confirmed = unsettled;
          }
        }

        if (confirmed && confirmed.alertKind !== null && !this.emittedKeys.has(confirmed.dedupeKey)) {
          this.rememberEmitted(confirmed.dedupeKey);
          alerts.push(this.buildAlert(localId, env.environmentLabel, confirmed));
        }
      }
    });
    return { baselined: false, alerts, nextConfirmAtMs: this.nextPendingDueMs() };
  }

  observeEnvironment(input: ShellNotificationInput, nowMs: number = Date.now()): ShellNotificationResult {
    if (!input.liveSynced) {
      this.pauseEnvironment(input.localId);
      return { baselined: false, alerts: [], nextConfirmAtMs: this.nextPendingDueMs() };
    }
    const existing = this.environments.get(input.localId);
    const needsBaseline =
      existing === undefined ||
      existing.environmentId !== input.environmentId ||
      existing.generation !== input.generation ||
      existing.liveSyncEpoch !== input.liveSyncEpoch;

    if (
      !needsBaseline &&
      input.changedThreadIds !== null &&
      input.changedThreadIds.length === 0 &&
      input.changeSeq === existing.lastChangeSeq
    ) {
      return this.flushConfirmedCompletions(nowMs);
    }

    const projectTitles = new Map<string, string>();
    for (let i = 0; i < input.projects.length; i += 1) {
      projectTitles.set(input.projects[i].id, input.projects[i].label);
    }

    const awarenessThreads: AwarenessThread[] = [];
    const byId = new Map<string, AwarenessThread>();
    for (let i = 0; i < input.threads.length; i += 1) {
      const mapped = awarenessThreadFromView(input.threads[i]);
      awarenessThreads.push(mapped);
      if (mapped.id) byId.set(mapped.id, mapped);
    }
    const subagentRequests = resolvePendingSubagentRequests(awarenessThreads);

    if (needsBaseline) {
      const phases = new Map<string, AwarenessPhase | null>();
      const threadParentCache = new Map<string, string>();
      for (let i = 0; i < awarenessThreads.length; i += 1) {
        const thread = awarenessThreads[i];
        if (thread.lineageRelationship === 'subagent' || thread.lineageSideChat) {
          const topId = findTopLevelThreadId(thread, byId);
          if (topId) threadParentCache.set(thread.id, topId);
          continue;
        }
        if (!isListedThreadLineage(thread)) continue;
        const state = projectThreadAwareness({
          environmentId: input.environmentId,
          projectTitle: projectTitles.get(thread.projectId) || '项目',
          thread,
          pendingSubagentRequest: subagentRequests.get(thread.id) ?? null
        });
        phases.set(thread.id, state ? state.phase : null);
        if (state && state.alertKind !== null) {
          this.rememberEmitted(state.dedupeKey);
        }
      }
      this.environments.set(input.localId, {
        environmentId: input.environmentId,
        environmentLabel: input.environmentLabel,
        generation: input.generation,
        liveSyncEpoch: input.liveSyncEpoch,
        lastChangeSeq: input.changeSeq,
        phases,
        threadParentCache,
        pendingCompletions: new Map(),
        lastProjects: projectTitles,
        lastThreads: byId
      });
      return { baselined: true, alerts: [], nextConfirmAtMs: this.nextPendingDueMs() };
    }

    const envState = existing as ObservedEnvironmentState;
    envState.environmentLabel = input.environmentLabel;
    envState.lastProjects = projectTitles;
    envState.lastThreads = byId;

    const affectedTopIds = new Set<string>();
    if (input.changedThreadIds === null) {
      // P1 #13: Rebuild threadParentCache when ring buffer overflow triggers full scan!
      envState.threadParentCache.clear();
      for (let i = 0; i < awarenessThreads.length; i += 1) {
        const thread = awarenessThreads[i];
        if (thread.lineageRelationship === 'subagent' || thread.lineageSideChat) {
          const topId = findTopLevelThreadId(thread, byId);
          if (topId) envState.threadParentCache.set(thread.id, topId);
          continue;
        }
        if (isListedThreadLineage(thread)) affectedTopIds.add(thread.id);
      }
      envState.phases.forEach((_phase: AwarenessPhase | null, threadId: string) => {
        affectedTopIds.add(threadId);
      });
    } else {
      for (let i = 0; i < input.changedThreadIds.length; i += 1) {
        const changedId = input.changedThreadIds[i];
        const current = byId.get(changedId);
        const cachedParent = envState.threadParentCache.get(changedId);
        if (cachedParent) affectedTopIds.add(cachedParent);
        if (current === undefined) {
          affectedTopIds.add(changedId);
          envState.threadParentCache.delete(changedId);
          continue;
        }
        if (current.lineageRelationship === 'subagent' || current.lineageSideChat) {
          const topId = findTopLevelThreadId(current, byId);
          if (topId) {
            envState.threadParentCache.set(current.id, topId);
            affectedTopIds.add(topId);
          } else {
            envState.threadParentCache.delete(current.id);
          }
          continue;
        }
        if (isListedThreadLineage(current)) {
          affectedTopIds.add(current.id);
        }
      }
    }

    const alerts: ShellNotificationAlert[] = [];
    affectedTopIds.forEach((topId: string) => {
      const thread = byId.get(topId);
      if (thread === undefined || thread.archivedAt !== '' || thread.deletedAt !== '') {
        envState.phases.delete(topId);
        envState.pendingCompletions.delete(topId);
        return;
      }
      const prevPhase = envState.phases.get(topId);
      const nextState = projectThreadAwareness({
        environmentId: input.environmentId,
        projectTitle: projectTitles.get(thread.projectId) || '项目',
        thread,
        pendingSubagentRequest: subagentRequests.get(topId) ?? null
      });
      const nextPhase: AwarenessPhase | null = nextState ? nextState.phase : null;
      envState.phases.set(topId, nextPhase);

      if (nextState === null) {
        // Keep held completion alive if settled during the 5s confirmation window!
        const pending = envState.pendingCompletions.get(topId);
        if (!(pending && pending.heldCompletion && thread.settledOverride === 'settled')) {
          envState.pendingCompletions.delete(topId);
        }
        return;
      }

      if (nextState.phase === 'starting' || nextState.phase === 'running') {
        envState.pendingCompletions.delete(topId);
        return;
      }

      if (nextState.alertKind === null) return;
      if (this.emittedKeys.has(nextState.dedupeKey)) {
        envState.pendingCompletions.delete(topId);
        return;
      }

      const isWaitPhase = nextState.phase === 'waiting_for_approval' || nextState.phase === 'waiting_for_input';
      const hadActivePhase =
        prevPhase === 'starting' ||
        prevPhase === 'running' ||
        prevPhase === 'waiting_for_approval' ||
        prevPhase === 'waiting_for_input';

      if (!isWaitPhase && !hadActivePhase) {
        this.rememberEmitted(nextState.dedupeKey);
        return;
      }

      if (nextState.phase === 'completed' && this.confirmDelayMs > 0) {
        const existingPending = envState.pendingCompletions.get(topId);
        if (!existingPending) {
          envState.pendingCompletions.set(topId, {
            dueAtMs: nowMs + this.confirmDelayMs,
            heldCompletion: true,
            environmentId: input.environmentId,
            environmentLabel: input.environmentLabel,
            dedupeKey: nextState.dedupeKey
          });
        } else {
          existingPending.heldCompletion = true;
        }
        return;
      }

      envState.pendingCompletions.delete(topId);
      this.rememberEmitted(nextState.dedupeKey);
      alerts.push(this.buildAlert(input.localId, input.environmentLabel, nextState));
    });

    envState.lastChangeSeq = input.changeSeq;
    const flushed = this.flushConfirmedCompletions(nowMs);
    const mergedAlerts = alerts.concat(flushed.alerts);
    return { baselined: false, alerts: mergedAlerts, nextConfirmAtMs: flushed.nextConfirmAtMs };
  }
}

export class RunNotificationTracker {
  private statuses: Map<string, string> = new Map();
  private key(target: NotificationTarget, runId: string): string {
    return notificationTargetKey(target) + ':' + runId;
  }
  private remember(key: string, status: string): void {
    if (this.statuses.size >= MAX_REMEMBERED_KEYS && !this.statuses.has(key)) {
      const first = this.statuses.keys().next();
      if (!first.done) this.statuses.delete(first.value);
    }
    this.statuses.set(key, status);
  }
  snapshot(target: NotificationTarget, runs: NotificationRun[]): void {
    notificationTarget(target);
    const prefix = notificationTargetKey(target) + ':';
    for (const key of this.statuses.keys()) {
      if (key.startsWith(prefix)) this.statuses.delete(key);
    }
    for (const run of runs) this.remember(this.key(target, run.id), run.status);
  }
  update(target: NotificationTarget, run: NotificationRun): boolean {
    notificationTarget(target);
    if (!run.id || run.id.length > 2048) return false;
    const key = this.key(target, run.id);
    const before = this.statuses.get(key);
    this.remember(key, run.status);
    return before !== undefined && ['preparing', 'starting', 'running', 'waiting'].includes(before) &&
      ['completed', 'failed', 'interrupted'].includes(run.status);
  }
  clear(): void { this.statuses.clear(); }
}
