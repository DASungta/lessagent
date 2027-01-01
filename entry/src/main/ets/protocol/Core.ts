import { compactArray, compactObjects, parseModelSelection, record, RpcFailure, text, objects, sequence, serverBase } from './Wire';
import { MAX_ENTITY_ID_LENGTH, ProjectView, ThreadView, RepositoryIdentityView, projectView, threadView, parseProjectFaviconPath, parseProjectIcon, parseProjectTrackedFolders, samePath, sessionAllows } from './Projects';
import {
  applyThreadShellPatch,
  cloneShellRecord,
  expandCompactShellStreamItem,
  isCompactShellWireFrame,
  ShellPatchBaseMissingError,
  ShellWireDecodeError
} from './ShellWire';

export interface Choice { id: string; label: string; projectId: string; }
export interface ModelChoice {
  instanceId: string;
  model: string;
  label: string;
  name?: string;
  legacy?: boolean;
  hidden?: boolean;
}
function optionalSettingsObj(value: Object | undefined): Record<string, Object> {
  return value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)
    ? {} as Record<string, Object> : value as Record<string, Object>;
}
export function isModelCustomInSettings(
  settings: Record<string, Object>,
  instanceId: string,
  slug: string,
  modelRow?: Record<string, Object>
): boolean {
  if (modelRow && modelRow.isCustom === true) return true;
  const customModels = optionalSettingsObj(optionalSettingsObj(optionalSettingsObj(settings.providerInstances)[instanceId]).config).customModels;
  if (!Array.isArray(customModels)) return false;
  for (const item of customModels as Object[]) {
    if (typeof item === 'string' && item === slug) return true;
    if (item !== null && typeof item === 'object' && !Array.isArray(item) && optionalSettingsObj(item).slug === slug) return true;
  }
  return false;
}
export function isModelHiddenInSettings(
  settings: Record<string, Object>,
  instanceId: string,
  slug: string,
  modelRow?: Record<string, Object>
): boolean {
  if (modelRow && modelRow.hidden === true) return true;
  if (isModelCustomInSettings(settings, instanceId, slug, modelRow)) return false;
  const prefs = optionalSettingsObj(optionalSettingsObj(settings.providerModelPreferences)[instanceId]);
  return Array.isArray(prefs.hiddenModels) && (prefs.hiddenModels as Object[]).includes(slug);
}
export function modelOrderRankMap(settings: Record<string, Object>, instanceId: string): Map<string, number> {
  const order = new Map<string, number>();
  const raw = optionalSettingsObj(optionalSettingsObj(settings.providerModelPreferences)[instanceId]).modelOrder;
  if (Array.isArray(raw)) {
    for (let i = 0; i < (raw as Object[]).length; i += 1) {
      const slug = (raw as Object[])[i];
      if (typeof slug === 'string' && slug && !order.has(slug)) order.set(slug, i);
    }
  }
  return order;
}
export function models(config: Object): ModelChoice[] {
  const root = record(config);
  const settings = optionalSettingsObj(root.settings);
  const result: ModelChoice[] = [];
  for (const provider of compactObjects(root.providers)) {
    if (provider.enabled === false || provider.installed === false) continue;
    if (typeof provider.instanceId !== 'string' || !provider.instanceId) continue;
    const instanceId = provider.instanceId;
    const providerChoices: ModelChoice[] = [];
    for (const model of compactObjects(provider.models)) {
      if (typeof model.slug !== 'string' || !model.slug) continue;
      const name = typeof model.name === 'string' && model.name ? model.name : model.slug;
      const choice: ModelChoice = {
        instanceId,
        model: model.slug,
        label: instanceId + ' / ' + name
      };
      if (model.isLegacy === true || model.legacy === true) choice.legacy = true;
      if (isModelHiddenInSettings(settings, instanceId, model.slug, model)) choice.hidden = true;
      providerChoices.push(choice);
    }
    const order = modelOrderRankMap(settings, instanceId);
    if (order.size > 0) {
      providerChoices.sort((a: ModelChoice, b: ModelChoice) => {
        const ra = order.has(a.model) ? order.get(a.model)! : Number.MAX_SAFE_INTEGER;
        const rb = order.has(b.model) ? order.get(b.model)! : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    }
    for (const choice of providerChoices) result.push(choice);
  }
  return result;
}
export interface CachedShellEntry {
  environmentId: string;
  savedAt: number;
  scratchWorkspaceRoot: string;
  capabilities: Record<string, boolean>;
  projects: ProjectView[];
  threads: ThreadView[];
}

function cachedString(value: Object | undefined, maxLength: number = 2048): string {
  if (typeof value !== 'string') return '';
  return value.length <= maxLength ? value : value.slice(0, maxLength);
}

function cachedRepository(value: Object | undefined): RepositoryIdentityView | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, Object>;
  const canonicalKey = cachedString(row.canonicalKey, 512);
  if (!canonicalKey) return undefined;
  return {
    canonicalKey,
    groupingKey: cachedString(row.groupingKey, 512) || canonicalKey,
    displayName: cachedString(row.displayName, 512),
    name: cachedString(row.name, 512),
    rootPath: cachedString(row.rootPath, 1024)
  };
}

function cachedProjectView(value: Object): ProjectView {
  const row = record(value);
  const id = text(row.id);
  const label = text(row.label);
  if (!id || id.length > MAX_ENTITY_ID_LENGTH || !label || label.length > 1024) throw new Error('缓存项目条目无效');
  const rawMode = row.defaultThreadEnvMode;
  const defaultThreadEnvMode: string | null | undefined =
    rawMode === 'local' ? 'local' : (rawMode === 'worktree' ? 'worktree' : (rawMode === null ? null : undefined));
  const defaultModelSelection = row.defaultModelSelection === undefined ? undefined :
    row.defaultModelSelection === null ? null : parseModelSelection(row.defaultModelSelection);
  const trackedFolders = parseProjectTrackedFolders(row.trackedFolders);
  return {
    defaultThreadEnvMode,
    defaultModelSelection,
    id,
    label,
    projectId: typeof row.projectId === 'string' && row.projectId ? row.projectId : id,
    workspaceRoot: cachedString(row.workspaceRoot, 1024),
    repository: cachedRepository(row.repository),
    ...(trackedFolders !== undefined ? { trackedFolders } : {}),
    faviconPath: parseProjectFaviconPath(row.faviconPath),
    projectIcon: parseProjectIcon(row.projectIcon),
    pinnedAt: cachedString(row.pinnedAt, 64),
    archivedAt: cachedString(row.archivedAt, 64),
    createdAt: cachedString(row.createdAt, 64),
    updatedAt: cachedString(row.updatedAt, 64),
    hasCustomTitle: row.hasCustomTitle === true
  };
}

function cachedThreadView(value: Object): ThreadView {
  const row = record(value);
  const id = text(row.id);
  const label = text(row.label);
  const projectId = text(row.projectId);
  if (!id || id.length > MAX_ENTITY_ID_LENGTH || !label || label.length > 1024 || !projectId || projectId.length > MAX_ENTITY_ID_LENGTH) {
    throw new Error('缓存会话条目无效');
  }
  const tasks: Record<string, Object>[] = [];
  if (Array.isArray(row.pendingBackgroundTasks)) {
    for (const item of row.pendingBackgroundTasks as Object[]) {
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
        tasks.push(item as Record<string, Object>);
      }
    }
  }
  const goal: Record<string, Object> | undefined =
    row.goal !== undefined && row.goal !== null && typeof row.goal === 'object' && !Array.isArray(row.goal)
      ? row.goal as Record<string, Object> : undefined;
  return {
    id,
    label,
    projectId,
    providerInstanceId: cachedString(row.providerInstanceId, 256),
    model: cachedString(row.model, 256),
    interactionMode: cachedString(row.interactionMode, 64),
    creationSource: cachedString(row.creationSource, 64),
    branch: cachedString(row.branch, 256),
    worktreePath: cachedString(row.worktreePath, 1024),
    status: cachedString(row.status, 64),
    activityRunStatus: cachedString(row.activityRunStatus, 64),
    activityRunStartedAt: cachedString(row.activityRunStartedAt, 64),
    blockedOnThreadWait: row.blockedOnThreadWait === true,
    activeRunId: cachedString(row.activeRunId, MAX_ENTITY_ID_LENGTH),
    latestRunId: cachedString(row.latestRunId, MAX_ENTITY_ID_LENGTH),
    latestRunRequestedAt: cachedString(row.latestRunRequestedAt, 64),
    latestRunStartedAt: cachedString(row.latestRunStartedAt, 64),
    latestRunCompletedAt: cachedString(row.latestRunCompletedAt, 64),
    latestRunStopRequested: row.latestRunStopRequested === true,
    latestRunBackgroundWake: row.latestRunBackgroundWake === true,
    lastError: cachedString(row.lastError, 1024),
    lastErrorClass: cachedString(row.lastErrorClass, 128),
    createdAt: cachedString(row.createdAt, 64),
    updatedAt: cachedString(row.updatedAt, 64),
    archivedAt: cachedString(row.archivedAt, 64),
    settledOverride: cachedString(row.settledOverride, 64),
    settledAt: cachedString(row.settledAt, 64),
    unsettledAt: cachedString(row.unsettledAt, 64),
    snoozedUntil: cachedString(row.snoozedUntil, 64),
    snoozedAt: cachedString(row.snoozedAt, 64),
    pinnedAt: cachedString(row.pinnedAt, 64),
    pinOrderKey: cachedString(row.pinOrderKey, 256),
    activeOrderKey: cachedString(row.activeOrderKey, 256),
    autoSettleDisabledAt: cachedString(row.autoSettleDisabledAt, 64),
    latestUserMessageAt: cachedString(row.latestUserMessageAt, 64),
    latestUserAuthoredMessageAt: cachedString(row.latestUserAuthoredMessageAt, 64),
    lastVisitedAt: cachedString(row.lastVisitedAt, 64),
    pendingRequestId: cachedString(row.pendingRequestId, MAX_ENTITY_ID_LENGTH),
    pendingKind: cachedString(row.pendingKind, 64),
    pendingAt: cachedString(row.pendingAt, 64),
    pendingUserOnly: row.pendingUserOnly === true,
    pendingGuestMessageCount: typeof row.pendingGuestMessageCount === 'number' && Number.isFinite(row.pendingGuestMessageCount)
      ? row.pendingGuestMessageCount as number : 0,
    hasActionableProposedPlan: row.hasActionableProposedPlan === true,
    titleRegenerationRequestId: cachedString(row.titleRegenerationRequestId, MAX_ENTITY_ID_LENGTH),
    titleRegenerationStartedAt: cachedString(row.titleRegenerationStartedAt, 64),
    lineageRelationship: cachedString(row.lineageRelationship, 64),
    lineageParentThreadId: cachedString(row.lineageParentThreadId, MAX_ENTITY_ID_LENGTH),
    lineageSideChat: row.lineageSideChat === true,
    lineageWorkflowStep: row.lineageWorkflowStep === true,
    delegatedFromEnvironmentId: cachedString(row.delegatedFromEnvironmentId, MAX_ENTITY_ID_LENGTH),
    delegatedFromThreadId: cachedString(row.delegatedFromThreadId, MAX_ENTITY_ID_LENGTH),
    lastSnoozeWakeAt: cachedString(row.lastSnoozeWakeAt, 64),
    pendingBackgroundTasks: tasks,
    goal,
    deletedAt: cachedString(row.deletedAt, 64)
  };
}

export function cachedShellEntry(value: Object): CachedShellEntry {
  const row = record(value);
  const environmentId = text(row.environmentId);
  if (!environmentId || environmentId.length > 256 || /[\u0000-\u001f\u007f]/.test(environmentId)) {
    throw new Error('缓存环境标识无效');
  }
  const savedAt = row.savedAt;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt) || savedAt <= 0) {
    throw new Error('缓存时间无效');
  }
  const capabilities: Record<string, boolean> = {};
  if (row.capabilities !== undefined && row.capabilities !== null) {
    const rawCaps = record(row.capabilities);
    const keys = Object.keys(rawCaps);
    if (keys.length > 64) throw new Error('缓存能力字段超限');
    for (const key of keys) {
      if (rawCaps[key] === true) capabilities[key] = true;
    }
  }
  const projects = compactArray(objects(row.projects), (item: Object) => cachedProjectView(item));
  const threads = compactArray(objects(row.threads), (item: Object) => cachedThreadView(item))
    .filter((item: ThreadView) => !item.deletedAt);
  return {
    environmentId,
    savedAt: savedAt as number,
    scratchWorkspaceRoot: cachedString(row.scratchWorkspaceRoot, 1024),
    capabilities,
    projects,
    threads
  };
}

export interface ShellThreadChange {
  seq: number;
  threadId: string;
}

export class ShellState {
  projects: ProjectView[] = [];
  threads: ThreadView[] = [];
  archived: ThreadView[] = [];
  cursor: number = -1;
  resumeCursor: number = -1;
  hasSnapshot: boolean = false;
  liveSynced: boolean = false;
  liveSyncEpoch: number = 0;
  changeSeq: number = 0;
  private waitingForResume: boolean = false;
  private receivedAuthoritativeSnapshot: boolean = false;
  private changeLog: ShellThreadChange[] = [];
  private rawThreads: Map<string, Record<string, Object>> = new Map();
  rawThread(threadId: string): Record<string, Object> | undefined {
    return this.rawThreads.get(threadId);
  }
  private recordThreadChange(threadId: string): void {
    this.changeSeq += 1;
    this.changeLog.push({ seq: this.changeSeq, threadId });
    if (this.changeLog.length > 256) {
      this.changeLog.splice(0, this.changeLog.length - 256);
    }
  }
  changedThreadIdsSince(sinceSeq: number): string[] | null {
    if (sinceSeq >= this.changeSeq) return [];
    if (this.changeLog.length === 0 || this.changeLog[0].seq > sinceSeq + 1) return null;
    const ids: string[] = [];
    const seen = new Set<string>();
    for (let i = this.changeLog.length - 1; i >= 0; i -= 1) {
      const entry = this.changeLog[i];
      if (entry.seq <= sinceSeq) break;
      if (!seen.has(entry.threadId)) {
        seen.add(entry.threadId);
        ids.push(entry.threadId);
      }
    }
    ids.reverse();
    return ids;
  }
  hydrateCache(projects: ProjectView[], threads: ThreadView[]): void {
    if (this.liveSynced) return;
    this.projects = projects.slice();
    this.threads = threads.slice();
    this.archived = [];
    this.rawThreads.clear();
    this.cursor = -1;
    this.resumeCursor = -1;
    this.hasSnapshot = true;
    this.liveSynced = false;
    this.waitingForResume = false;
    this.receivedAuthoritativeSnapshot = false;
  }
  resetForReconnect(): void {
    if (this.cursor >= 0) this.resumeCursor = this.cursor;
    this.cursor = -1;
    this.liveSynced = false;
    this.waitingForResume = this.resumeCursor >= 0;
    this.receivedAuthoritativeSnapshot = false;
  }
  clear(): void {
    this.projects = [];
    this.threads = [];
    this.archived = [];
    this.rawThreads.clear();
    this.cursor = -1;
    this.resumeCursor = -1;
    this.hasSnapshot = false;
    this.liveSynced = false;
    this.waitingForResume = false;
    this.receivedAuthoritativeSnapshot = false;
    this.liveSyncEpoch += 1;
    this.changeSeq += 1;
    this.changeLog = [];
  }
  apply(value: Object): void {
    const strictCompact = isCompactShellWireFrame(value);
    const item = expandCompactShellStreamItem(value);
    if (item.kind === 'synchronized') {
      const wasWaiting = this.waitingForResume;
      this.waitingForResume = false;
      const floor = this.cursor >= 0 ? this.cursor : this.resumeCursor;
      if (this.cursor < 0 && this.resumeCursor >= 0) this.cursor = this.resumeCursor;
      if (
        wasWaiting &&
        !this.receivedAuthoritativeSnapshot &&
        typeof item.throughSequence === 'number' &&
        Number.isSafeInteger(item.throughSequence) &&
        item.throughSequence > floor
      ) {
        this.cursor = item.throughSequence as number;
        this.resumeCursor = item.throughSequence as number;
      }
      if (this.hasSnapshot && !this.liveSynced) {
        this.liveSynced = true;
        this.liveSyncEpoch += 1;
        this.changeSeq += 1;
        this.changeLog = [];
      }
      return;
    }
    if (item.kind === 'cursor') {
      const seq = sequence(item.sequence);
      const floor = this.cursor >= 0 ? this.cursor : this.resumeCursor;
      if (seq > floor) {
        this.cursor = seq;
        this.resumeCursor = seq;
      }
      return;
    }
    if (item.kind === 'snapshot') {
      if (item.resolvedRepositoryIdentityRoots !== undefined) {
        const snapshot = record(item.snapshot);
        if (snapshot.projects === undefined) return;
        const nextProjects = strictCompact
          ? objects(snapshot.projects).map((p: Object) => projectView(p))
          : compactArray(objects(snapshot.projects), (p: Object) => projectView(p));
        let enrichedChanged = false;
        for (const next of nextProjects) {
          const current = this.projects.find((row: ProjectView) => row.id === next.id && samePath(row.workspaceRoot, next.workspaceRoot));
          if (current !== undefined) {
            if (next.repository !== undefined) {
              current.repository = next.repository;
              enrichedChanged = true;
            }
            if ((next.faviconPath || '') !== (current.faviconPath || '')) {
              current.faviconPath = next.faviconPath || '';
              enrichedChanged = true;
            }
          }
        }
        if (enrichedChanged) {
          this.changeSeq += 1;
        }
        return;
      }
      const snapshot = record(item.snapshot);
      const cursor = sequence(snapshot.snapshotSequence);
      if (cursor < this.cursor) return;
      const nextProjects: ProjectView[] = strictCompact
        ? objects(snapshot.projects).map((p: Object) => projectView(p))
        : compactArray(objects(snapshot.projects), (p: Object) => projectView(p));
      const nextThreads: ThreadView[] = [];
      const nextArchived: ThreadView[] = [];
      const nextRawThreads = new Map<string, Record<string, Object>>();
      for (const rawThread of objects(snapshot.threads)) {
        if (strictCompact) {
          const row = cloneShellRecord(record(rawThread));
          const view = threadView(row);
          nextThreads.push(view);
          nextRawThreads.set(view.id, row);
        } else {
          try {
            const row = cloneShellRecord(record(rawThread));
            const view = threadView(row);
            nextThreads.push(view);
            nextRawThreads.set(view.id, row);
          } catch (_) {}
        }
      }
      if (snapshot.archivedThreads !== undefined) {
        for (const rawThread of objects(snapshot.archivedThreads)) {
          if (strictCompact) {
            const row = cloneShellRecord(record(rawThread));
            const view = threadView(row);
            nextArchived.push(view);
            nextRawThreads.set(view.id, row);
          } else {
            try {
              const row = cloneShellRecord(record(rawThread));
              const view = threadView(row);
              nextArchived.push(view);
              nextRawThreads.set(view.id, row);
            } catch (_) {}
          }
        }
      }
      this.projects = nextProjects;
      this.threads = nextThreads;
      this.archived = nextArchived;
      this.rawThreads = nextRawThreads;
      this.cursor = cursor;
      this.resumeCursor = cursor;
      this.waitingForResume = false;
      this.receivedAuthoritativeSnapshot = true;
      this.hasSnapshot = true;
      this.liveSynced = true;
      this.liveSyncEpoch += 1;
      this.changeSeq += 1;
      this.changeLog = [];
      return;
    }
    if (item.kind !== 'project.updated' && item.kind !== 'project.removed' &&
      item.kind !== 'thread.updated' && item.kind !== 'thread.patched' &&
      item.kind !== 'thread.removed') {
      return;
    }
    const cursor = sequence(item.sequence);
    const floor = this.cursor >= 0 ? this.cursor : this.resumeCursor;
    if (cursor <= floor) return;
    if (item.kind === 'project.updated') {
      const next = projectView(item.project);
      this.projects = this.projects.filter((p: ProjectView) => p.id !== next.id);
      this.projects.push(next);
    } else if (item.kind === 'project.removed') {
      this.projects = this.projects.filter((p: ProjectView) => p.id !== text(item.projectId));
    } else if (item.kind === 'thread.updated') {
      const rawThread = cloneShellRecord(record(item.thread));
      const next = threadView(rawThread);
      this.rawThreads.set(next.id, rawThread);
      this.threads = this.threads.filter((t: ThreadView) => t.id !== next.id);
      this.archived = this.archived.filter((t: ThreadView) => t.id !== next.id);
      if (item.location === 'active') this.threads.push(next); else this.archived.push(next);
      this.recordThreadChange(next.id);
    } else if (item.kind === 'thread.patched') {
      const threadId = text(item.threadId);
      if (!threadId) throw new ShellWireDecodeError('会话补丁缺少会话标识');
      if (item.location !== 'active' && item.location !== 'archive') {
        throw new ShellWireDecodeError('会话补丁位置无效');
      }
      const patch = record(item.patch);
      const rawBase = this.rawThreads.get(threadId);
      if (rawBase === undefined) {
        throw new ShellPatchBaseMissingError('缺少会话基准，需重新全量同步', threadId);
      }
      const nextRaw = applyThreadShellPatch(rawBase, patch, threadId);
      const next = threadView(nextRaw);
      this.rawThreads.set(next.id, nextRaw);
      this.threads = this.threads.filter((t: ThreadView) => t.id !== next.id);
      this.archived = this.archived.filter((t: ThreadView) => t.id !== next.id);
      if (item.location === 'active') this.threads.push(next); else this.archived.push(next);
      this.recordThreadChange(next.id);
    } else if (item.kind === 'thread.removed') {
      const removedId = text(item.threadId);
      // The shell names the list the removal came from; keep the other list intact.
      if (item.location === 'active') this.threads = this.threads.filter((t: ThreadView) => t.id !== removedId);
      else this.archived = this.archived.filter((t: ThreadView) => t.id !== removedId);
      const stillPresent =
        this.threads.some((t: ThreadView) => t.id === removedId) ||
        this.archived.some((t: ThreadView) => t.id === removedId);
      if (!stillPresent) {
        this.rawThreads.delete(removedId);
      }
      this.recordThreadChange(removedId);
    }
    this.cursor = cursor;
    this.resumeCursor = cursor;
  }
}

export interface MarkdownBlock { kind: string; text: string; }
// shortcut: block Markdown only; add inline spans and tables when core flow is accepted.
export function markdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let code: string[] | undefined = undefined;
  for (const line of source.split('\n')) {
    if (/^\s*```/.test(line)) {
      if (code) { blocks.push({ kind: 'code', text: code.join('\n') }); code = undefined; }
      else code = [];
    } else if (code) code.push(line);
    else if (/^#{1,6} /.test(line)) blocks.push({ kind: 'heading', text: line.replace(/^#+ /, '') });
    else if (/^> /.test(line)) blocks.push({ kind: 'quote', text: line.slice(2) });
    else blocks.push({ kind: 'text', text: line });
  }
  if (code) blocks.push({ kind: 'code', text: code.join('\n') });
  return blocks;
}

export interface ApprovalChoice { decision: string; label: string; warning: string; }
export interface ApprovalTextPart { text: string; named?: boolean; }
export interface ApprovalTextLimit { length: number; namedRuns: number; tailLength: number; tailNamedRuns: number; }
export interface ApprovalTextScan {
  parts: ApprovalTextPart[];
  tail: ApprovalTextPart[];
  shownLength: number;
  hiddenLength: number;
  length: number;
}
export const APPROVAL_TEXT_LIMIT: ApprovalTextLimit = {
  length: 100000,
  namedRuns: 2000,
  tailLength: 4000,
  tailNamedRuns: 200
};
export interface ApprovalPushHookCommand { name: string; command: string; }
export interface ApprovalPushHooks { branch: string; files: string[]; commands: ApprovalPushHookCommand[]; }
export interface ApprovalPushHookRow { label: string; name?: string; code: string; }
export const PUSH_HOOKS_APPROVAL_QUESTION = '是否运行此仓库的推送钩子？';

const UNDRAWN_PATTERN = '[\\u0000-\\x08\\x0B-\\x1F\\x7F-\\x9F\\p{Zl}\\p{Zp}\\p{Cf}\\p{Default_Ignorable_Code_Point}]';
const PICTOGRAPH = /^\p{Extended_Pictographic}$/u;
const EMOJI = /^\p{Emoji}$/u;
const SKIN_TONE_BASE = /^\p{Emoji_Modifier_Base}$/u;
const JOINER = 0x200d;
const TEXT_SELECTOR = 0xfe0e;
const EMOJI_SELECTOR = 0xfe0f;
const KEYCAP = 0x20e3;

function isSkinTone(cp: number): boolean {
  return cp >= 0x1f3fb && cp <= 0x1f3ff;
}

function isPicture(cp: number): boolean {
  if (cp < 0 || isSkinTone(cp)) return false;
  const ch = String.fromCodePoint(cp);
  return PICTOGRAPH.test(ch) && EMOJI.test(ch);
}

function isKeycapBase(cp: number): boolean {
  return (cp >= 0x30 && cp <= 0x39) || cp === 0x23 || cp === 0x2a;
}

function codePointBefore(source: string, end: number): number {
  if (end <= 0) return -1;
  const low = source.charCodeAt(end - 1);
  if (low >= 0xdc00 && low <= 0xdfff && end >= 2) {
    const high = source.charCodeAt(end - 2);
    if (high >= 0xd800 && high <= 0xdbff) {
      const cp = source.codePointAt(end - 2);
      return cp !== undefined ? cp : low;
    }
  }
  return low;
}

function isInsideEmoji(source: string, index: number, codePoint: number): boolean {
  if (codePoint !== JOINER && codePoint !== TEXT_SELECTOR && codePoint !== EMOJI_SELECTOR) {
    return false;
  }
  const before = codePointBefore(source, index);
  const after = index + 1 < source.length ? (source.codePointAt(index + 1) ?? -1) : -1;
  if (codePoint === TEXT_SELECTOR || codePoint === EMOJI_SELECTOR) {
    return isPicture(before) || (codePoint === EMOJI_SELECTOR && isKeycapBase(before) && after === KEYCAP);
  }
  if (!isPicture(after)) return false;
  if (isPicture(before)) return true;
  const beforeStart = index - (before > 0xffff ? 2 : 1);
  if (before === EMOJI_SELECTOR) {
    return isPicture(codePointBefore(source, beforeStart));
  }
  if (isSkinTone(before)) {
    const base = codePointBefore(source, beforeStart);
    return base >= 0 && SKIN_TONE_BASE.test(String.fromCodePoint(base));
  }
  return false;
}

function nameUndrawnCodePoint(codePoint: number): string {
  if (codePoint === 0x0d) return '\\r';
  if (codePoint === 0x08) return '\\b';
  if (codePoint === 0x1b) return '\\e';
  return 'U+' + codePoint.toString(16).toUpperCase().padStart(4, '0');
}

function splitsCodePoint(source: string, index: number): boolean {
  if (index <= 0 || index >= source.length) return false;
  const before = source.charCodeAt(index - 1);
  const after = source.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

interface ApprovalSegmentScan {
  parts: ApprovalTextPart[];
  starts: number[];
  stop: number;
}

function scanApprovalSegment(shown: string, maxNamedRuns: number): ApprovalSegmentScan {
  const parts: ApprovalTextPart[] = [];
  const starts: number[] = [];
  let cursor = 0;
  let namedRuns = 0;
  const re = new RegExp(UNDRAWN_PATTERN, 'gu');
  let match: RegExpExecArray | null = null;
  while ((match = re.exec(shown)) !== null) {
    const character = match[0];
    const index = match.index;
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    if (isInsideEmoji(shown, index, codePoint)) continue;
    const last = parts.length > 0 ? parts[parts.length - 1] : undefined;
    if (index === cursor && last !== undefined && last.named === true) {
      last.text += nameUndrawnCodePoint(codePoint);
      cursor = index + character.length;
      continue;
    }
    if (namedRuns >= maxNamedRuns) {
      if (index > cursor) {
        parts.push({ text: shown.slice(cursor, index) });
        starts.push(cursor);
      }
      return { parts, starts, stop: index };
    }
    if (index > cursor) {
      parts.push({ text: shown.slice(cursor, index) });
      starts.push(cursor);
    }
    parts.push({ text: nameUndrawnCodePoint(codePoint), named: true });
    starts.push(index);
    namedRuns += 1;
    cursor = index + character.length;
  }
  if (cursor < shown.length) {
    parts.push({ text: shown.slice(cursor) });
    starts.push(cursor);
  }
  return { parts, starts, stop: shown.length };
}

export function approvalTextParts(source: string, limit: ApprovalTextLimit = APPROVAL_TEXT_LIMIT): ApprovalTextScan {
  const length = source.length;
  const maxLength = Math.max(0, typeof limit.length === 'number' ? limit.length : APPROVAL_TEXT_LIMIT.length);
  const maxNamedRuns = Math.max(0, typeof limit.namedRuns === 'number' ? limit.namedRuns : APPROVAL_TEXT_LIMIT.namedRuns);
  const rawTailLength = Math.max(0, typeof limit.tailLength === 'number' ? limit.tailLength : APPROVAL_TEXT_LIMIT.tailLength);
  const maxTailNamedRuns = Math.max(0, typeof limit.tailNamedRuns === 'number' ? limit.tailNamedRuns : APPROVAL_TEXT_LIMIT.tailNamedRuns);
  const tailLength = Math.max(0, Math.min(rawTailLength, maxLength));
  let headEnd = length > maxLength ? Math.max(0, maxLength - tailLength) : length;
  if (splitsCodePoint(source, headEnd)) headEnd -= 1;
  const head = scanApprovalSegment(source.slice(0, headEnd), maxNamedRuns);
  if (head.stop === length) {
    return { parts: head.parts, tail: [], shownLength: length, hiddenLength: 0, length };
  }
  let tailStart = Math.max(head.stop, length - tailLength);
  if (splitsCodePoint(source, tailStart)) tailStart += 1;
  const end = scanApprovalSegment(source.slice(tailStart), Number.POSITIVE_INFINITY);
  let first = end.parts.length;
  let tailNamed = 0;
  for (let i = end.parts.length - 1; i >= 0; i -= 1) {
    if (end.parts[i].named === true) {
      if (tailNamed >= maxTailNamedRuns) break;
      tailNamed += 1;
    }
    first = i;
  }
  const tail = end.parts.slice(first);
  tailStart += first < end.starts.length ? end.starts[first] : end.stop;
  if (tailStart === head.stop) {
    return { parts: head.parts.concat(tail), tail: [], shownLength: length, hiddenLength: 0, length };
  }
  return {
    parts: head.parts,
    tail,
    shownLength: head.stop,
    hiddenLength: tailStart - head.stop,
    length
  };
}

function parseApprovalPushHooks(value: Object | undefined): ApprovalPushHooks | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  if (typeof row.branch !== 'string') return undefined;
  if (!Array.isArray(row.files) || !Array.isArray(row.commands)) return undefined;
  const files: string[] = [];
  for (const entry of row.files as Object[]) {
    if (typeof entry !== 'string') return undefined;
    files.push(entry);
  }
  const commands: ApprovalPushHookCommand[] = [];
  for (const entry of row.commands as Object[]) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
    const cmd = entry as Record<string, Object>;
    if (typeof cmd.name !== 'string' || typeof cmd.command !== 'string') return undefined;
    commands.push({ name: cmd.name, command: cmd.command });
  }
  return { branch: row.branch, files, commands };
}

export function pushHooksApprovalRows(pushHooks: ApprovalPushHooks): ApprovalPushHookRow[] {
  const rows: ApprovalPushHookRow[] = [{ label: '分支', code: pushHooks.branch }];
  for (const file of pushHooks.files) {
    rows.push({ label: '钩子文件', code: file });
  }
  for (const cmd of pushHooks.commands) {
    rows.push({ label: '已配置钩子', name: cmd.name, code: cmd.command });
  }
  return rows;
}
export interface QuestionOption {
  label: string;
  description: string;
  preview: string;
  value: string;
  recommended: boolean;
}
export interface Question {
  id: string;
  header: string;
  text: string;
  label: string;
  options: string[];
  optionItems: QuestionOption[];
  descriptions: string[];
  values: string[];
  multi: boolean;
  required: boolean;
  custom: boolean;
  initial: string;
  minSelections: number;
}
export function effectiveQuestionMinSelections(q: Question): number {
  const raw = q.minSelections;
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
    return raw;
  }
  return q.multi && q.required ? 1 : 0;
}
export function questionSelectionCount(
  q: Question,
  answer: Object | undefined,
  customText: string = '',
  attachmentCount: number = 0
): number {
  let count = 0;
  const seen = new Set<string>();
  if (Array.isArray(answer)) {
    for (const entry of answer as Object[]) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed.length > 0 && !seen.has(trimmed)) {
          seen.add(trimmed);
          count += 1;
        }
      }
    }
  } else if (typeof answer === 'string') {
    const trimmed = answer.trim();
    if (trimmed.length > 0) {
      seen.add(trimmed);
      count += 1;
    }
  }
  const allowCustom = q.custom !== false;
  const trimmedCustom = allowCustom && typeof customText === 'string' ? customText.trim() : '';
  if (trimmedCustom.length > 0 && !seen.has(trimmedCustom)) {
    count += 1;
  } else if (allowCustom && count === 0 && attachmentCount > 0) {
    count += 1;
  }
  return count;
}
export function isQuestionAnswerValid(
  q: Question,
  answer: Object | undefined,
  customText: string = '',
  attachmentCount: number = 0
): boolean {
  const count = questionSelectionCount(q, answer, customText, attachmentCount);
  if (q.multi) {
    const min = effectiveQuestionMinSelections(q);
    if (q.required) {
      const requiredMin = min > 0 ? min : 1;
      return count >= requiredMin;
    }
    if (count === 0) return true;
    return count >= min;
  }
  if (q.required) {
    return count >= 1;
  }
  return true;
}
export interface QuestionDisplay {
  question: Question;
  companion: boolean;
  ordinal: number;
  primaryTotal: number;
  eyebrow: string;
  title: string;
  placeholder: string;
}
const RECOMMENDED_OPTION_PREFIX = /^\(recommended\)\s*/i;
const GENERIC_AGENT_QUESTIONS_RE = /^the agent has \d+ questions?\.?$/i;
const COMPANION_OTHER_PROMPT_RE = /^optional free-form answer to:/i;

function parseQuestionOption(o: Record<string, Object>): QuestionOption {
  const rawLabel = text(o.label).trim();
  const rawDescription = typeof o.description === 'string' ? o.description.trim() : '';
  const preview = typeof o.preview === 'string' ? o.preview.trim() : '';
  const value = typeof o.value === 'string' ? o.value : text(o.label);
  const hasRecommended = RECOMMENDED_OPTION_PREFIX.test(rawLabel);
  const stripped = hasRecommended ? rawLabel.replace(RECOMMENDED_OPTION_PREFIX, '').trim() : rawLabel;
  const label = stripped.length > 0 ? stripped : rawLabel;
  const description = rawDescription && rawDescription !== rawLabel && rawDescription !== label ? rawDescription : '';
  return { label, description, preview, value, recommended: hasRecommended && stripped.length > 0 };
}

function isCompanionOtherQuestion(q: Question, prev: Question | undefined): boolean {
  if (!prev) return false;
  if (q.optionItems.length > 0 || !q.custom || q.required) return false;
  return q.header.trim().toLowerCase() === 'other' && COMPANION_OTHER_PROMPT_RE.test(q.text.trim());
}

export function questionDisplays(questions: Question[]): QuestionDisplay[] {
  const companions: boolean[] = [];
  let primaryTotal = 0;
  for (let i = 0; i < questions.length; i++) {
    const companion = isCompanionOtherQuestion(questions[i], i > 0 ? questions[i - 1] : undefined);
    companions.push(companion);
    if (!companion) primaryTotal++;
  }
  const result: QuestionDisplay[] = [];
  let ordinal = 0;
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const companion = companions[i];
    if (companion) {
      result.push({
        question: q,
        companion: true,
        ordinal: 0,
        primaryTotal,
        eyebrow: '',
        title: '补充说明（可选）',
        placeholder: '可补充说明或填写其他想法（可选）'
      });
      continue;
    }
    ordinal++;
    const header = q.header.trim();
    const body = q.text.trim();
    const dropBody = !body || body === header || GENERIC_AGENT_QUESTIONS_RE.test(body);
    const eyebrow = !dropBody && header.length > 0 ? header : '';
    const title = dropBody ? (header || body) : body;
    result.push({
      question: q,
      companion: false,
      ordinal,
      primaryTotal,
      eyebrow,
      title,
      placeholder: q.optionItems.length > 0 ? '或输入自定义回答…' : '请输入回答…'
    });
  }
  return result;
}

export interface SecretField {
  name: string;
  label: string;
  placeholder: string;
  secret: boolean;
  optional?: boolean;
}
export function parseSecretFields(value: Object | undefined): SecretField[] {
  if (!Array.isArray(value)) return [];
  const result: SecretField[] = [];
  const seen = new Set<string>();
  for (const entry of value as Object[]) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, Object>;
    if (typeof row.name !== 'string' || typeof row.label !== 'string') continue;
    const name = row.name.trim();
    const label = row.label.trim();
    if (!name || !label || seen.has(name)) continue;
    if (row.placeholder !== undefined && typeof row.placeholder !== 'string') continue;
    if (row.secret !== undefined && typeof row.secret !== 'boolean') continue;
    seen.add(name);
    const field: SecretField = {
      name,
      label,
      placeholder: typeof row.placeholder === 'string' ? row.placeholder : '',
      secret: row.secret !== false
    };
    if (row.optional === true) {
      field.optional = true;
    }
    result.push(field);
  }
  return result;
}
export interface ActionCard { id: string; requestId: string; kind: string; label: string; questions: Question[];
  enabled: boolean; responseType: string; canDismiss: boolean; approvalOptions: ApprovalChoice[]; requestKind: string;
  detail: string; reason: string; fullAccessOverride: string; secretUrl: string; secretPlaceholder: string;
  secretDelivery: string; secretReference: boolean; secretFields: SecretField[];
  appName?: string; pushHooks?: ApprovalPushHooks; }
function safeSecretUrl(value: Object): string {
  if (typeof value !== 'string' || value.length > 2048 || /\s/.test(value)) return '';
  return /^https?:\/\/[^/]+/i.test(value) ? value : '';
}
export function redactUrlForStatus(raw: string): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(trimmed)) return '';
  const match = /^(https?):\/\/([^/?#]+)(?:[/?#].*)?$/i.exec(trimmed);
  if (!match) return '';
  const scheme = match[1].toLowerCase();
  const authority = match[2];
  const atIndex = authority.lastIndexOf('@');
  const hostPort = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
  const hostMatch = /^(\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+)(?::(\d+))?$/.exec(hostPort);
  if (!hostMatch) return '';
  const host = hostMatch[1].toLowerCase();
  const portText = hostMatch[2] || '';
  if (portText) {
    const port = Number(portText);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return '';
    if ((scheme === 'http' && port === 80) || (scheme === 'https' && port === 443)) {
      return scheme + '://' + host;
    }
    return scheme + '://' + host + ':' + port;
  }
  return scheme + '://' + host;
}
export function canUseSecretReferences(session: Object | undefined, config?: Object): boolean {
  try {
    if (sessionAllows(session, 'providers:manage') !== true) return false;
    if (config !== undefined) {
      return record(config).secretRequestReferences === true;
    }
    return true;
  } catch (_) {
    return false;
  }
}
export function cards(requests: Record<string, Object>[], items: Record<string, Object>[]): ActionCard[] {
  const result: ActionCard[] = [];
  for (const item of items) {
    try {
      if (item.type === 'secret_request' && item.secretStatus === 'pending') {
        const local = (item.visibility === undefined || item.visibility === 'local');
        const secretFields = parseSecretFields(item.fields);
        result.push({ id: text(item.id), requestId: '', kind: 'secret',
          label: text(item.label) + '\n' + text(item.reason) + (local ? '' : '\n等待在原会话中回答'),
          questions: [], enabled: local, responseType: local ? 'secret' : 'inherited', canDismiss: false,
          approvalOptions: [], requestKind: 'secret',
          detail: text(item.reason), reason: safeSecretUrl(item.url),
          fullAccessOverride: '', secretUrl: safeSecretUrl(item.url),
          secretPlaceholder: typeof item.placeholder === 'string' ? item.placeholder : '',
          secretDelivery: typeof item.delivery === 'string' ? item.delivery : '',
          secretReference: item.fields === undefined,
          secretFields });
      } else if (item.type === 'approval_request' || item.type === 'user_input_request') {
        const request = requests.find((row: Record<string, Object>) => row.id === item.requestId);
        if (!request || request.status !== 'pending') continue;
        const questions: Question[] = item.type === 'user_input_request' ? compactArray(item.questions, (value: Object): Question => {
          const q = record(value);
          const optionItems = compactArray(q.options, (opt: Object): QuestionOption => parseQuestionOption(record(opt)));
          const header = text(q.header).trim();
          const body = text(q.question).trim();
          const combinedLabel = header && body && header !== body ? header + ': ' + body : (body || header);
          const multi = q.multiSelect === true;
          const required = q.required !== false;
          const rawMinSelections = q.minSelections;
          const minSelections =
            typeof rawMinSelections === 'number' && Number.isSafeInteger(rawMinSelections) && rawMinSelections >= 0
              ? (rawMinSelections as number)
              : (multi && required ? 1 : 0);
          return {
            id: text(q.id),
            header,
            text: body,
            label: combinedLabel,
            options: optionItems.map((o: QuestionOption) => o.description ? o.label + ' — ' + o.description : o.label),
            optionItems,
            descriptions: optionItems.map((o: QuestionOption) => o.description),
            values: optionItems.map((o: QuestionOption) => o.value),
            multi,
            required,
            custom: q.allowCustomAnswer !== false,
            initial: typeof q.initialAnswer === 'string' ? q.initialAnswer : '',
            minSelections
          };
        }) : [];
        const approvalOptions: ApprovalChoice[] = item.type === 'approval_request' && item.options !== undefined ?
          compactArray(item.options, (value: Object): ApprovalChoice => {
            const option = record(value);
            return { decision: text(option.decision), label: text(option.label),
              warning: typeof option.warning === 'string' ? option.warning : '' };
          }) : [];
        const appName = item.type === 'approval_request' && typeof item.appName === 'string' && item.appName.trim().length > 0
          ? item.appName.trim() : undefined;
        const pushHooks = item.type === 'approval_request' ? parseApprovalPushHooks(item.pushHooks) : undefined;
        const requestKind = item.type === 'approval_request'
          ? (typeof item.requestKind === 'string' ? item.requestKind : (pushHooks !== undefined ? 'push_hooks' : text(item.requestKind)))
          : '';
        const card: ActionCard = { id: text(item.id), requestId: text(request.id), kind: item.type === 'user_input_request' ? 'input' : 'approval',
          label: item.type === 'approval_request' ? requestKind + '\n' + (typeof item.prompt === 'string' ? item.prompt : '') + '\n' + (typeof item.reason === 'string' ? item.reason : '') : '需要你的回答',
          questions, enabled: record(request.responseCapability).type !== 'not_resumable',
          responseType: text(record(request.responseCapability).type),
          canDismiss: item.type === 'user_input_request' &&
            (item.responseMode === 'message' || record(request.responseCapability).type === 'message'),
          approvalOptions, requestKind,
          detail: item.type === 'approval_request' && typeof item.prompt === 'string' ? item.prompt : '',
          reason: typeof item.reason === 'string' ? item.reason : '',
          fullAccessOverride: typeof item.fullAccessOverride === 'string' ? item.fullAccessOverride : '',
          secretUrl: '', secretPlaceholder: '', secretDelivery: '', secretReference: true, secretFields: [] };
        if (appName !== undefined) card.appName = appName;
        if (pushHooks !== undefined) card.pushHooks = pushHooks;
        result.push(card);
      }
    } catch (_) {}
  }
  return result;
}

export interface SavedSession { base: string; environmentId: string; token: string; expiresAt: number; kind?: string; }
export interface SessionStorage {
  load(base?: string): Promise<SavedSession | undefined>;
  save(value: SavedSession): Promise<void>;
  clear(): Promise<void>;
}
export function stopCommand(commandId: string, threadId: string): Object {
  return { type: 'thread.stop', commandId, threadId };
}
export function secretAnswer(threadId: string, turnItemId: string, value: string, decline: boolean): Object {
  return { threadId, turnItemId, answer: decline ? { type: 'decline' } : { type: 'save', secret: value } };
}
export function secretValuesFromMap(fields: SecretField[], values: Map<string, string>): Record<string, string> {
  const entries: [string, string][] = [];
  for (const field of fields) {
    const raw = values.get(field.name);
    const value = raw !== undefined ? raw : '';
    if (field.optional === true && value.trim().length === 0) continue;
    entries.push([field.name, value]);
  }
  return Object.fromEntries(entries) as Record<string, string>;
}
export function secretValuesAnswer(threadId: string, turnItemId: string, values: Record<string, string>,
  expectedFields?: SecretField[]): Object {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) {
    throw new Error('请输入所有敏感字段');
  }
  const entries: [string, string][] = [];
  if (expectedFields !== undefined) {
    if (expectedFields.length === 0) throw new Error('此敏感输入请求不支持多字段提交');
    const expectedNames = new Set<string>();
    for (const field of expectedFields) expectedNames.add(field.name);
    for (const key of Object.keys(values)) {
      if (!expectedNames.has(key)) throw new Error('提交字段与请求不匹配');
    }
    for (const field of expectedFields) {
      const hasOwn = Object.prototype.hasOwnProperty.call(values, field.name);
      const raw = hasOwn ? values[field.name] : undefined;
      if (raw !== undefined && typeof raw !== 'string') {
        throw new Error('请填写所有敏感字段');
      }
      const trimmed = typeof raw === 'string' ? raw.trim() : '';
      if (trimmed.length > 0) {
        entries.push([field.name, trimmed]);
      } else if (field.optional !== true) {
        throw new Error('请填写所有敏感字段');
      }
    }
    if (entries.length === 0) {
      throw new Error('请至少填写一个敏感字段');
    }
  } else {
    const keys = Object.keys(values);
    if (keys.length === 0) throw new Error('请填写所有敏感字段');
    for (const key of keys) {
      if (!key.trim() || typeof values[key] !== 'string') throw new Error('请填写所有敏感字段');
      const trimmed = values[key].trim();
      if (!trimmed) throw new Error('请填写所有敏感字段');
      entries.push([key, trimmed]);
    }
  }
  return { threadId, turnItemId, answer: { type: 'save', values: Object.fromEntries(entries) } };
}
const SECRET_REQUEST_ERROR_MESSAGES: Record<string, string> = {
  fields_mismatch: '此请求需要的字段与当前版本不一致，请更新应用后重试',
  already_answered: '此敏感输入请求已被回答',
  not_found: '此敏感输入请求已不存在',
  agent_stopped: '发起请求的智能体已停止，无法再使用该敏感值',
  reference_unreadable: '无法从秘密来源读取该引用，请解锁后重试或直接输入',
  store_failed: '无法保存敏感值，请重试',
  record_failed: '敏感值已保存，但未能更新请求状态',
  load_failed: '无法加载此敏感输入请求'
};
export function secretRequestErrorMessage(error: Object | undefined): string {
  if (error !== undefined && error !== null && typeof error === 'object') {
    const row = error as Record<string, Object>;
    const tag = typeof row.errorTag === 'string' ? row.errorTag :
      (typeof row._tag === 'string' ? row._tag : '');
    const reason = typeof row.errorReason === 'string' ? row.errorReason : '';
    if (tag === 'EnvironmentAuthorizationError') {
      const serverMessage = typeof row.errorMessage === 'string' ? row.errorMessage.trim() : '';
      if (serverMessage) return serverMessage;
      const fallbackMessage = typeof row.message === 'string' ? row.message.trim() : '';
      if (fallbackMessage && fallbackMessage !== '服务端拒绝请求或任务失败，请在远端服务端核对详情') {
        return fallbackMessage;
      }
      return '当前连接没有管理秘密引用的权限，请直接输入敏感值或联系管理员';
    }
    if ((tag === 'SecretRequestError' || reason === 'fields_mismatch') &&
      Object.prototype.hasOwnProperty.call(SECRET_REQUEST_ERROR_MESSAGES, reason)) {
      return SECRET_REQUEST_ERROR_MESSAGES[reason];
    }
  }
  if (error instanceof Error) {
    if (error.message.includes('fields_mismatch')) {
      return SECRET_REQUEST_ERROR_MESSAGES.fields_mismatch;
    }
    return error.message;
  }
  return '提交失败，请重试';
}
export function mapSecretRequestError(error: Object): Error {
  const mapped = secretRequestErrorMessage(error);
  if (error instanceof RpcFailure) {
    if (mapped !== error.message) {
      return new RpcFailure(mapped, error.known, error.errorTag, error.errorReason,
        error.errorMessage, error.errorLabel, error.answeredAs);
    }
    return error;
  }
  if (error instanceof Error) {
    return mapped !== error.message ? new Error(mapped) : error;
  }
  return new Error(mapped);
}
export function secretReferenceAnswer(threadId: string, turnItemId: string, provider: string,
  reference: string): Object {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(provider) || !reference.trim() || reference.length > 1024 ||
    /[\r\n]/.test(reference)) {
    throw new Error('秘密引用无效');
  }
  return { threadId, turnItemId, answer: { type: 'reference', reference: { provider, reference } } };
}
export function dismissInputCommand(commandId: string, threadId: string, requestId: string): Object {
  return { type: 'thread.user-input.dismiss', commandId, threadId, requestId };
}

export function respondCommand(commandId: string, threadId: string, requestId: string, decision: string, answers: Object): Object {
  if (decision && !['accept', 'acceptForSession', 'acceptAlways', 'decline', 'cancel'].includes(decision)) throw new Error('无效审批决定');
  return { type: 'runtime-request.respond', commandId, threadId, requestId,
    ...(decision ? { decision } : { answers }) };
}

export function answerSelected(answer: Object | undefined, value: string): boolean {
  return Array.isArray(answer) ? answer.includes(value) : answer === value;
}

export function inputAnswers(values: Map<string, Object>): Record<string, Object> {
  return Object.fromEntries(values);
}

// Metadata only: never persist prompts, answers, secrets or signed upload URLs.
export interface RecoveryState {
  base: string; environmentId: string; threadId: string;
  pendingId: string; pendingKind: string;
}
export interface RecoveryStorage {
  load(): Promise<RecoveryState | undefined>;
  save(value: RecoveryState): Promise<void>;
  clear(): Promise<void>;
}
export function recoveryState(value: Object, base: string, environmentId: string): RecoveryState {
  const row = record(value);
  if (row.base !== base || row.environmentId !== environmentId) throw new Error('恢复记录服务器身份不一致');
  const state = { base, environmentId, threadId: text(row.threadId),
    pendingId: typeof row.pendingId === 'string' ? row.pendingId : '',
    pendingKind: typeof row.pendingKind === 'string' ? row.pendingKind : '' };
  if (state.threadId.length > MAX_ENTITY_ID_LENGTH || state.pendingId.length > MAX_ENTITY_ID_LENGTH ||
    !['', 'message', 'mcp_message', 'create', 'stop', 'response', 'secret'].includes(state.pendingKind) ||
    (!!state.pendingId !== !!state.pendingKind)) throw new Error('恢复记录无效');
  return state;
}

export interface Attachment { type: string; id: string; name: string; mimeType: string; sizeBytes: number; }
export function uploadTarget(value: Object, sizeBytes: number, name: string): { path: string; attachment: Attachment } {
  if (!name.trim() || name.length > 255 || /[\x00-\x1f]/.test(name) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 10 * 1024 * 1024) {
    throw new Error('附件名称或大小无效');
  }
  const row = record(value);
  const path = text(row.relativeUrl);
  const id = text(row.attachmentId);
  if (!/^\/api\/attachments\/upload\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(path) || path.length > 4096 ||
    !/^[a-z0-9_-]{1,128}$/i.test(id) || typeof row.expiresAt !== 'number' || row.expiresAt <= Date.now()) {
    throw new Error('附件上传地址无效或已过期');
  }
  return { path, attachment: { type: 'file', id, name, mimeType: 'application/octet-stream', sizeBytes } };
}

export interface PeerLinkView { environmentId: string; label: string; status: string; expiresAt: number; lastError?: string; }
// Access scopes have no legacy parent; an explicit permissions array is authoritative.
export function peerAccessGranted(value: Object | undefined, write: boolean): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const state = record(value);
  if (state.authenticated !== true) return false;
  const permissions = state.permissions !== undefined ? state.permissions : state.scopes;
  return Array.isArray(permissions) && permissions.every((permission: Object) => typeof permission === 'string') &&
    permissions.includes(write ? 'access:write' : 'access:read');
}
export function peerLinkViews(value: Object): PeerLinkView[] {
  return objects(record(value).links).map((item: Object): PeerLinkView => {
    const row = record(item); const environmentId = text(row.environmentId);
    const expiresAt = Date.parse(text(row.expiresAt)); const status = text(row.status);
    if (!environmentId.trim() || !Number.isFinite(expiresAt) || !['reachable', 'unreachable', 'expired'].includes(status)) throw new Error('环境链接响应无效');
    return { environmentId, label: text(row.label), status, expiresAt,
      lastError: row.lastError === null ? undefined : text(row.lastError) };
  });
}
export function peerLinkStatus(link: PeerLinkView, now: number): string {
  if (link.status === 'expired' || link.expiresAt <= now) return '已过期，请使用新的配对码重新链接。';
  if (link.status === 'unreachable') return link.lastError === undefined ? '暂时无法连接。' : link.lastError;
  if (link.lastError !== undefined) return link.lastError;
  const days = Math.ceil((link.expiresAt - now) / 86400000);
  return days <= 5 ? days + ' 天后过期' : '可连接';
}

export interface LinkRequestView {
  id: string; threadId: string; reason: string; status: string; visibility: string;
  url: string; environmentId: string; hint: string; access: string;
  linkedLabel: string; linkedAccess: string; failure: string;
}
export interface LinkAccessChoice { value: string; label: string; description: string; }
export const linkAccessChoices: LinkAccessChoice[] = [
  { value: 'read-only', label: '只读', description: '读取项目和会话，不启动、发送或修改任何内容。' },
  { value: 'approval-required', label: '监督', description: '执行命令和修改文件前询问。' },
  { value: 'auto-accept-edits', label: '自动接受编辑', description: '自动批准编辑，其他操作仍询问。' },
  { value: 'auto', label: '自动', description: '支持的 Provider 自动批准常规操作，其他仍询问。' },
  { value: 'full-access', label: '完全访问', description: '允许执行命令和编辑，无需提示。' }
];
export function linkRequests(items: Record<string, Object>[], threadId: string): LinkRequestView[] {
  return items.filter((item: Record<string, Object>) => item.type === 'link_request').map((item: Record<string, Object>): LinkRequestView => {
    const id = text(item.id); const ownThreadId = text(item.threadId); const status = text(item.linkStatus);
    if (!id || id.length > MAX_ENTITY_ID_LENGTH || !ownThreadId || !['pending', 'linked', 'declined', 'cancelled', 'failed'].includes(status)) throw new Error('环境链接请求无效');
    const optional = (key: string): string => item[key] === undefined ? '' : text(item[key]);
    const access = optional('requestedAccess') || 'approval-required';
    if (!linkAccessChoices.some((choice: LinkAccessChoice) => choice.value === access)) throw new Error('未知的链接权限');
    return { id, threadId: ownThreadId, reason: text(item.reason), status,
      visibility: ownThreadId === threadId && (item.visibility === undefined || item.visibility === 'local') ? 'local' : 'inherited',
      url: optional('url'), environmentId: optional('environmentId'), hint: optional('hint'), access,
      linkedLabel: optional('linkedLabel'), linkedAccess: optional('linkedAccess'), failure: optional('failure') };
  });
}
export interface LinkAnswer { type: string; environmentId?: string; label?: string; urls?: string[]; access?: string; pairingCode?: string; }
export function linkAnswerPayload(threadId: string, turnItemId: string, answer: LinkAnswer): Object {
  if (!threadId || !turnItemId || threadId.length > MAX_ENTITY_ID_LENGTH || turnItemId.length > MAX_ENTITY_ID_LENGTH) throw new Error('环境链接请求身份无效');
  let value: Object;
  if (answer.type === 'decline') value = { type: 'decline' } as LinkAnswer;
  else if (answer.type === 'use-existing' && answer.environmentId?.trim()) value = { type: 'use-existing', environmentId: answer.environmentId } as LinkAnswer;
  else if (answer.type === 'link' && answer.urls?.length && answer.pairingCode?.trim() &&
    linkAccessChoices.some((choice: LinkAccessChoice) => choice.value === answer.access)) {
    if (answer.pairingCode.length > 4096 || /[\u0000-\u001f\u007f]/.test(answer.pairingCode)) throw new Error('配对码无效');
    const checked: LinkAnswer = { type: 'link', urls: answer.urls.map((base: string) => serverBase(base)),
      access: answer.access, pairingCode: answer.pairingCode.trim() };
    if (answer.environmentId) checked.environmentId = answer.environmentId;
    if (answer.label) checked.label = answer.label;
    value = checked;
  } else throw new Error('链接目标、配对码或权限无效');
  return { threadId, turnItemId, answer: value };
}
export function peerPairingScopes(access: string): string[] {
  if (!linkAccessChoices.some((choice: LinkAccessChoice) => choice.value === access)) throw new Error('链接权限无效');
  if (access === 'read-only') return ['orchestration:read'];
  return access === 'full-access' ? ['orchestration:read', 'orchestration:operate', 'settings:write', 'source-control:write'] : ['orchestration:read', 'orchestration:operate'];
}
