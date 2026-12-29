import { compactArray, compactObjects, objects, parseModelSelection, record, sequence, text } from './Wire';
import type { ModelSelection } from './Wire';
import type { ThreadGroup, ThreadGroupIcon } from './ThreadGroups';

// Upstream mobile project/* and home/* rules translated without depending on React or Effect.

export interface RepositoryIdentityView {
  canonicalKey: string;
  groupingKey: string;
  displayName: string;
  name: string;
  rootPath: string;
}

export interface ProjectIconView {
  kind: string;
  name: string;
  color: string;
  emoji: string;
  text: string;
}

export interface ProjectFaviconRef {
  localId: string;
  environmentId: string;
  workspaceRoot: string;
  faviconPath?: string;
  projectIcon?: ProjectIconView;
}

export const PROJECT_ICON_COLORS: string[] = [
  'gray', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose'
];

export const PROJECT_TRACKED_FOLDERS_MAX = 128;

export interface ProjectTrackedFolder {
  path: string;
  name: string;
  discovered?: boolean;
}

export interface ProjectView {
  defaultThreadEnvMode?: string | null;
  defaultModelSelection?: ModelSelection | null;
  id: string;
  label: string;
  projectId: string;
  workspaceRoot: string;
  repository: RepositoryIdentityView | undefined;
  trackedFolders?: ProjectTrackedFolder[];
  faviconPath?: string;
  projectIcon?: ProjectIconView;
  pinnedAt: string;
  archivedAt: string;
  createdAt: string;
  updatedAt: string;
  hasCustomTitle: boolean;
}

export interface ThreadHandoffView {
  handoffId: string;
  status: string;
  targetEnvironmentId: string;
  targetEnvironmentLabel: string;
  targetThreadId: string;
  failure: string;
  startedAt: string;
  updatedAt: string;
}

export interface ThreadLinkOriginView {
  environmentId: string;
  label: string;
  linkId: string;
  adopted: boolean;
}

export interface ThreadHandoffLike {
  handoff?: ThreadHandoffView;
}

export interface ThreadNativeSubagentLike {
  creationSource?: string;
  lineageRelationship?: string;
  isProviderNativeSubagent?: boolean;
}

export const THREAD_HANDOFF_STATUSES: string[] = ['pending', 'departing', 'departed', 'failed'];

export interface ThreadView {
  id: string;
  label: string;
  projectId: string;
  providerInstanceId: string;
  model: string;
  interactionMode: string;
  creationSource: string;
  branch: string;
  worktreePath: string;
  status: string;
  activityRunStatus: string;
  activityRunStartedAt: string;
  blockedOnThreadWait: boolean;
  activeRunId: string;
  latestRunId: string;
  latestRunRequestedAt: string;
  latestRunStartedAt: string;
  latestRunCompletedAt: string;
  latestRunStopRequested: boolean;
  latestRunBackgroundWake: boolean;
  latestRunQuiet?: boolean;
  lastError: string;
  lastErrorClass: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string;
  settledOverride: string;
  settledAt: string;
  unsettledAt: string;
  snoozedUntil: string;
  snoozedAt: string;
  pinnedAt: string;
  pinOrderKey: string;
  activeOrderKey: string;
  activeOrderAt?: string;
  autoSettleDisabledAt: string;
  latestUserMessageAt: string;
  latestUserAuthoredMessageAt: string;
  hasLatestUserAuthoredMessageAt?: boolean;
  lastVisitedAt: string;
  pendingRequestId: string;
  pendingKind: string;
  pendingAt: string;
  pendingUserOnly: boolean;
  pendingGuestMessageCount: number;
  hasActionableProposedPlan: boolean;
  titleRegenerationRequestId: string;
  titleRegenerationStartedAt: string;
  lineageRelationship: string;
  lineageParentThreadId: string;
  lineageSideChat: boolean;
  lineageWorkflowStep: boolean;
  delegatedFromEnvironmentId: string;
  delegatedFromThreadId: string;
  lastSnoozeWakeAt: string;
  pendingBackgroundTasks: Record<string, Object>[];
  goal: Record<string, Object> | undefined;
  deletedAt: string;
  handoff?: ThreadHandoffView;
  linkOrigin?: ThreadLinkOriginView;
  handoffBlocked?: boolean;
  isProviderNativeSubagent?: boolean;
  group?: ThreadGroup | null;
  pullRequestKeys?: string[];
}

export interface ScopedProject extends ProjectView {
  localId: string;
  environmentId: string;
  environmentLabel: string;
  isScratch: boolean;
}

export interface ScopedThread extends ThreadView {
  localId: string;
  environmentId: string;
  environmentLabel: string;
  projectLabel: string;
  projectIcon?: ProjectIconView;
  projectWorkspaceRoot?: string;
  projectFaviconPath?: string;
  pendingSubagentRequest?: string;
}

export interface ProjectRef { localId: string; environmentId: string; projectId: string; }

export interface ThreadProjectRef { environmentId: string; projectId: string; }

export interface ScratchEnvironmentCandidate {
  environmentId: string;
  scratchWorkspaceRoot: string;
  ready: boolean;
}

export interface DraftEnvironmentSwitchTarget {
  kind: 'project' | 'scratch' | 'none';
  project?: ScopedProject;
}

/**
 * Resolves which environment "临时任务 / No project" targets:
 * - When an explicit environment filter chip is active, strictly match that environment.
 * - Otherwise prefer the active/current draft environment before falling back to the first ready scratch host.
 */
export function resolveScratchEnvironmentId(
  environments: ScratchEnvironmentCandidate[],
  selectedFilterEnvironmentId: string,
  preferredEnvironmentId: string
): string {
  const filterId = selectedFilterEnvironmentId.trim();
  if (filterId) {
    const exact = environments.find((env: ScratchEnvironmentCandidate) =>
      env.environmentId === filterId && !!env.scratchWorkspaceRoot && env.ready);
    return exact ? exact.environmentId : '';
  }
  const preferredId = preferredEnvironmentId.trim();
  if (preferredId) {
    const preferred = environments.find((env: ScratchEnvironmentCandidate) =>
      env.environmentId === preferredId && !!env.scratchWorkspaceRoot && env.ready);
    if (preferred) return preferred.environmentId;
  }
  const fallback = environments.find((env: ScratchEnvironmentCandidate) =>
    !!env.scratchWorkspaceRoot && env.ready);
  return fallback ? fallback.environmentId : '';
}

/**
 * Resolves which project a new-task draft targets when switching environments:
 * - A scratch ("No project") draft stays in scratch mode on the target environment whenever supported.
 * - Regular drafts match by repository grouping key, then same project id, then non-scratch project, then scratch.
 */
export function resolveDraftEnvironmentSwitchTarget(
  scopedProjects: ScopedProject[],
  targetLocalId: string,
  currentProject: ScopedProject | undefined,
  currentProjectId: string,
  targetScratchReady: boolean
): DraftEnvironmentSwitchTarget {
  if (currentProject?.isScratch) {
    const existingScratch = scopedProjects.find((item: ScopedProject) =>
      item.localId === targetLocalId && !item.archivedAt && item.isScratch);
    if (existingScratch) return { kind: 'project', project: existingScratch };
    if (targetScratchReady) return { kind: 'scratch' };
  }
  const repoKey = currentProject?.repository?.groupingKey || '';
  const matched = (repoKey ? scopedProjects.find((item: ScopedProject) =>
    item.localId === targetLocalId && !item.archivedAt && item.repository?.groupingKey === repoKey) : undefined) ||
    scopedProjects.find((item: ScopedProject) =>
      item.localId === targetLocalId && item.id === currentProjectId && !item.archivedAt) ||
    scopedProjects.find((item: ScopedProject) =>
      item.localId === targetLocalId && !item.archivedAt && !item.isScratch) ||
    scopedProjects.find((item: ScopedProject) =>
      item.localId === targetLocalId && !item.archivedAt);
  if (matched) return { kind: 'project', project: matched };
  if (targetScratchReady) return { kind: 'scratch' };
  return { kind: 'none' };
}

export function newTaskDestination(projects: ScopedProject[], readyLocalIds: string[], useLastProject: boolean,
  current: ThreadProjectRef | undefined, filtered: ProjectGroup | undefined, preferredLocalId: string,
  last: ThreadProjectRef | undefined): ScopedProject | undefined {
  if (!useLastProject) return undefined;
  const live = projects.filter((project: ScopedProject) =>
    !!project.environmentId && !project.archivedAt && readyLocalIds.includes(project.localId));
  const find = (ref: ThreadProjectRef | undefined): ScopedProject | undefined => ref === undefined ? undefined :
    live.find((project: ScopedProject) => project.environmentId === ref.environmentId && project.id === ref.projectId);
  const currentProject = find(current);
  if (currentProject) return currentProject;
  const remembered = find(last);
  if (filtered) {
    const members = live.filter((project: ScopedProject) => !project.isScratch &&
      filtered.projects.some((copy: ScopedProject) => copy.localId === project.localId && copy.id === project.id));
    if (remembered && members.includes(remembered)) return remembered;
    const preferred = members.find((project: ScopedProject) => project.localId === preferredLocalId);
    const representative = members.find((project: ScopedProject) =>
      project.localId === filtered.representative.localId && project.id === filtered.representative.id);
    if (preferred || representative || members[0]) return preferred || representative || members[0];
  }
  return remembered && !remembered.isScratch ? remembered : undefined;
}

export interface ProjectGroup {
  key: string;
  label: string;
  representative: ScopedProject;
  projects: ScopedProject[];
  projectRefs: ProjectRef[];
  pinned: boolean;
  archived: boolean;
}

export interface SnoozePresetSetting {
  kind: string;
  minutes: number;
  day: string;
  time: string;
}

export interface SnoozePreset {
  id: string;
  label: string;
  whenLabel: string;
  snoozedUntil: string;
}

export interface CustomSnoozeInput {
  mode: string;
  date: string;
  time: string;
  amount: string;
  unit: string;
}

export interface ThreadShelfState {
  workingShelfEnabled: boolean;
  pinned: ScopedThread[];
  active: ScopedThread[];
  working: ScopedThread[];
  snoozed: ScopedThread[];
  settled: ScopedThread[];
  matches: ScopedThread[];
  workingCount: number;
  snoozedCount: number;
  settledCount: number;
}

export interface ThreadCapabilities {
  settlement: boolean;
  snooze: boolean;
  pinning: boolean;
  pinReorder: boolean;
  activeReorder: boolean;
  autoSettleOptOut: boolean;
  titleRegeneration: boolean;
  threadGroups?: boolean;
}

export interface ThreadSearchHit { threadId: string; snippet: string; }

export interface ArchiveProjectGroup {
  key: string;
  project: ScopedProject;
  threads: ScopedThread[];
}

export interface ArchiveEnvironmentEntry {
  localId: string;
  environmentId: string;
  label: string;
  platform?: string;
}

export const DEFAULT_SNOOZE_PRESETS: SnoozePresetSetting[] = [
  { kind: 'after', minutes: 60, day: '', time: '' },
  { kind: 'after', minutes: 180, day: '', time: '' },
  { kind: 'at', minutes: 0, day: 'today', time: '18:00' },
  { kind: 'at', minutes: 0, day: 'tomorrow', time: '09:00' },
  { kind: 'at', minutes: 0, day: 'monday', time: '09:00' }
];

export function snoozeSettingsFrom(value: Object | undefined): SnoozePresetSetting[] {
  if (value === undefined || value === null || !Array.isArray(value)) return DEFAULT_SNOOZE_PRESETS.slice();
  const rows = value as Object[];
  if (!rows.length || rows.length > 8) return DEFAULT_SNOOZE_PRESETS.slice();
  const result: SnoozePresetSetting[] = [];
  for (const item of rows) {
    try {
      const row = record(item);
      const kind = text(row.kind);
      if (kind === 'after') {
        const minutes = row.minutes as number;
        if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 43200) continue;
        result.push({ kind, minutes, day: '', time: '' });
      } else if (kind === 'at') {
        const day = text(row.day);
        const time = text(row.time);
        if (!WEEKDAYS.includes(day) && day !== 'today' && day !== 'tomorrow') continue;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
        result.push({ kind, minutes: 0, day, time });
      }
    } catch (_) {}
  }
  return result.length > 0 ? result : DEFAULT_SNOOZE_PRESETS.slice();
}

export function offeredProvidersFrom(value: Object | undefined): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  if (value === undefined || value === null) return result;
  const row = record(value);
  for (const key of Object.keys(row)) result[key] = row[key] === true;
  return result;
}

// Orchestration v2 composite IDs (e.g. doubly-encoded provider runtime requests or turn items) routinely exceed 256 chars.
export const MAX_ENTITY_ID_LENGTH = 2048;

function cleanId(value: Object, label: string): string {
  const result = text(value);
  if (!result || result.length > MAX_ENTITY_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(result)) throw new Error(label + '无效');
  return result;
}

function cleanDisplayText(value: Object | undefined, label: string, fallback: string = ''): string {
  if (value === undefined || value === null) {
    if (fallback) return fallback;
    throw new Error(label + '无效');
  }
  const result = text(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (!result) {
    if (fallback) return fallback;
    throw new Error(label + '无效');
  }
  return result.length > 1024 ? result.slice(0, 1024) : result;
}

export const MAX_RAW_PATH_LENGTH = 4096;

function optionalRawPath(value: Object | undefined): string {
  if (value === undefined || value === null || typeof value !== 'string') return '';
  if (!value.trim() || value.length > MAX_RAW_PATH_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) return '';
  return value;
}

function optionalDisplayText(value: Object | undefined): string {
  if (value === undefined || value === null || typeof value !== 'string') return '';
  const result = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return result.length > 1024 ? result.slice(0, 1024) : result;
}

function optionalText(value: Object | undefined, label: string): string {
  if (value === undefined || value === null) return '';
  return cleanId(value, label);
}

function optionalIso(value: Object | undefined, label: string): string {
  if (value === undefined || value === null || value === '') return '';
  const result = text(value);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error(label + '无效');
  return result;
}

function optionalBoolean(value: Object | undefined): boolean {
  return value === true;
}

function repositoryIdentity(value: Object | undefined): RepositoryIdentityView | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  try {
    const row = record(value);
    const canonicalKey = cleanId(row.canonicalKey, '仓库身份');
    const origin = row.origin === undefined || row.origin === null ? undefined : record(row.origin);
    const originKey = origin === undefined ? '' : optionalText(origin.canonicalKey, '仓库来源身份');
    const displayName = origin !== undefined ? optionalDisplayText(origin.displayName) :
      optionalDisplayText(row.displayName);
    return {
      canonicalKey,
      groupingKey: originKey || canonicalKey,
      displayName,
      name: optionalDisplayText(row.name),
      rootPath: optionalRawPath(row.rootPath)
    };
  } catch (_) {
    return undefined;
  }
}

export const PROJECT_FAVICON_FALLBACK_MARKER: string = 'project-favicon-missing';
export const PROJECT_FAVICON_MAX_SOURCE_BYTES: number = 4 * 1024 * 1024;

export function parseProjectFaviconPath(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  if (!value.trim() || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value)) return '';
  return value;
}

export function buildProjectFaviconResource(cwd: string, faviconPath?: string): Record<string, Object> {
  const resource: Record<string, Object> = {};
  resource['_tag'] = 'project-favicon';
  resource['cwd'] = cwd;
  if (faviconPath && faviconPath.trim() && faviconPath.length <= 1024 &&
    !/[\u0000-\u001f\u007f]/.test(faviconPath) &&
    /\.(?:avif|gif|icns|ico|jpe?g|png|svg|webp)$/i.test(faviconPath.trim())) {
    resource['path'] = faviconPath;
  }
  return resource;
}

function faviconLastSegment(url: string): string {
  const qIdx = url.indexOf('?');
  const hIdx = url.indexOf('#');
  let end = -1;
  if (qIdx >= 0 && hIdx >= 0) end = Math.min(qIdx, hIdx);
  else if (qIdx >= 0) end = qIdx;
  else if (hIdx >= 0) end = hIdx;
  const path = end === -1 ? url : url.slice(0, end);
  return path.slice(path.lastIndexOf('/') + 1);
}

export function projectFaviconRevisionFromUrl(url: string): string {
  if (!url || url.startsWith('data:')) return '';
  return faviconLastSegment(url);
}

export function isProjectFaviconFallbackUrl(url: string | null | undefined): boolean {
  if (!url || url.startsWith('data:')) return false;
  return faviconLastSegment(url) === PROJECT_FAVICON_FALLBACK_MARKER;
}

export function parseProjectIcon(value: Object | undefined): ProjectIconView | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, Object>;
  const kind = typeof row.kind === 'string' ? row.kind.trim() : '';
  const rawColor = typeof row.color === 'string' ? row.color.trim().toLowerCase() : '';
  const validColor = PROJECT_ICON_COLORS.includes(rawColor) ? rawColor : '';
  if (kind === 'lucide') {
    const legacyMono = typeof row.monogramText === 'string' ? row.monogramText.trim() :
      (typeof row.monogram === 'string' ? row.monogram.trim() : '');
    if (legacyMono.length > 0 && legacyMono.length <= 32) {
      return { kind: 'monogram', name: '', color: validColor || 'blue', emoji: '', text: legacyMono };
    }
    const name = typeof row.name === 'string' ? row.name.trim().toLowerCase() : '';
    if (!name || name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return undefined;
    return { kind: 'lucide', name, color: validColor || 'gray', emoji: '', text: '' };
  }
  if (kind === 'emoji') {
    const emoji = typeof row.emoji === 'string' ? row.emoji.trim() : '';
    if (!emoji || emoji.length > 32) return undefined;
    return { kind: 'emoji', name: '', color: '', emoji, text: '' };
  }
  if (kind === 'monogram') {
    const mono = typeof row.text === 'string' ? row.text.trim() : '';
    if (!mono || mono.length > 32) return undefined;
    return { kind: 'monogram', name: '', color: validColor || 'blue', emoji: '', text: mono };
  }
  return undefined;
}

export function groupProjectIcon(group: ProjectGroup | undefined): ProjectIconView | undefined {
  if (group === undefined) return undefined;
  if (group.representative.projectIcon !== undefined) return group.representative.projectIcon;
  return group.projects.find((project: ScopedProject) => project.projectIcon !== undefined)?.projectIcon;
}

export function groupProjectFaviconTargets(group: ProjectGroup | undefined): ProjectFaviconRef[] {
  if (group === undefined) return [];
  const targets: ProjectFaviconRef[] = [];
  const seen = new Set<string>();
  const append = (project: ScopedProject): void => {
    const key = project.localId + '\u0000' + project.environmentId + '\u0000' + project.workspaceRoot + '\u0000' + (project.faviconPath || '');
    if (seen.has(key)) return;
    if (!project.workspaceRoot && project.projectIcon === undefined) return;
    seen.add(key);
    targets.push({
      localId: project.localId,
      environmentId: project.environmentId,
      workspaceRoot: project.workspaceRoot,
      faviconPath: project.faviconPath || '',
      projectIcon: project.projectIcon
    });
  };
  append(group.representative);
  for (let i = 0; i < group.projects.length; i += 1) {
    append(group.projects[i]);
  }
  return targets;
}

export function projectFaviconTargetsSignature(targets: ProjectFaviconRef[] | undefined): string {
  if (!targets || targets.length === 0) return '';
  const parts: string[] = [];
  for (let i = 0; i < targets.length; i += 1) {
    const item = targets[i];
    parts.push(item.localId + ':' + item.environmentId + ':' + item.workspaceRoot + ':' + (item.faviconPath || ''));
  }
  return parts.join('|');
}

export function parseProjectTrackedFolders(value: Object | undefined, platform?: string): ProjectTrackedFolder[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return undefined;
  const result: ProjectTrackedFolder[] = [];
  const seen = new Set<string>();
  for (const entry of value as Object[]) {
    if (result.length >= PROJECT_TRACKED_FOLDERS_MAX) break;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, Object>;
    if (typeof row.path !== 'string' || typeof row.name !== 'string') continue;
    const folderPath = row.path;
    const folderName = row.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    if (!folderPath.trim() || folderPath.length > MAX_RAW_PATH_LENGTH || /[\u0000-\u001f\u007f]/.test(folderPath)) continue;
    if (!folderName || folderName.length > 128) continue;
    const key = pathIdentity(folderPath, platform);
    if (seen.has(key)) continue;
    seen.add(key);
    const folder: ProjectTrackedFolder = { path: folderPath, name: folderName };
    if (row.discovered === true) folder.discovered = true;
    result.push(folder);
  }
  return result;
}

export function projectView(value: Object): ProjectView {
  const row = record(value);
  const rawMode = row.defaultThreadEnvMode;
  const defaultThreadEnvMode: string | null | undefined =
    rawMode === 'local' ? 'local' : (rawMode === 'worktree' ? 'worktree' : (rawMode === null ? null : undefined));
  const defaultModelSelection = row.defaultModelSelection === undefined ? undefined :
    row.defaultModelSelection === null ? null : parseModelSelection(row.defaultModelSelection);
  const trackedFolders = parseProjectTrackedFolders(row.trackedFolders);
  const id = cleanId(row.id, '项目标识');
  return {
    defaultThreadEnvMode,
    defaultModelSelection,
    id,
    label: cleanDisplayText(row.title, '项目名称', id),
    projectId: id,
    workspaceRoot: optionalRawPath(row.workspaceRoot),
    repository: repositoryIdentity(row.repositoryIdentity),
    ...(trackedFolders !== undefined ? { trackedFolders } : {}),
    faviconPath: parseProjectFaviconPath(row.faviconPath),
    projectIcon: parseProjectIcon(row.projectIcon),
    pinnedAt: optionalIso(row.pinnedAt, '项目固定时间'),
    archivedAt: optionalIso(row.archivedAt, '项目归档时间'),
    createdAt: optionalIso(row.createdAt, '项目创建时间'),
    updatedAt: optionalIso(row.updatedAt, '项目更新时间'),
    hasCustomTitle: optionalBoolean(row.hasCustomTitle)
  };
}

function modelSelection(value: Object | undefined): { instanceId: string; model: string } {
  if (value === undefined || value === null) return { instanceId: '', model: '' };
  const row = record(value);
  return { instanceId: optionalText(row.instanceId, 'Provider 实例'), model: optionalText(row.model, '模型') };
}

function optionalSafeId(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  if (!value || value.length > MAX_ENTITY_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) return '';
  return value;
}

function optionalSafeIso(value: Object | undefined): string {
  if (typeof value !== 'string' || !value) return '';
  if (!Number.isFinite(Date.parse(value))) return '';
  return value;
}

export function parseThreadHandoff(value: Object | undefined): ThreadHandoffView | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  const rawState = typeof row.state === 'string'
    ? row.state.trim().toLowerCase()
    : (typeof row.status === 'string' ? row.status.trim().toLowerCase() : '');
  if (!rawState || !THREAD_HANDOFF_STATUSES.includes(rawState)) {
    return undefined;
  }
  return {
    handoffId: optionalSafeId(row.handoffId) || optionalSafeId(row.id),
    status: rawState,
    targetEnvironmentId: optionalSafeId(row.environmentId) || optionalSafeId(row.targetEnvironmentId),
    targetEnvironmentLabel: optionalDisplayText(row.label) || optionalDisplayText(row.targetEnvironmentLabel),
    targetThreadId: optionalSafeId(row.threadId) || optionalSafeId(row.targetThreadId),
    failure: optionalDisplayText(row.lastError) || optionalDisplayText(row.failure),
    startedAt: optionalSafeIso(row.startedAt) || optionalSafeIso(row.acceptedAt),
    updatedAt: optionalSafeIso(row.updatedAt)
  };
}

export function parseThreadLinkOrigin(value: Object | undefined): ThreadLinkOriginView | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  const environmentId = optionalSafeId(row.environmentId);
  const linkId = optionalSafeId(row.sessionId) || optionalSafeId(row.linkId);
  const label = optionalDisplayText(row.label);
  const adopted = row.adopted === true;
  if (!environmentId && !linkId && !label) {
    return undefined;
  }
  return {
    environmentId,
    label,
    linkId,
    adopted
  };
}

export function threadHandoffClosesComposer(thread: ThreadHandoffLike | undefined): boolean {
  if (thread === undefined || thread.handoff === undefined) return false;
  return thread.handoff.status === 'departing' || thread.handoff.status === 'departed';
}

export function isProviderNativeReadOnlySubagent(thread: ThreadNativeSubagentLike | undefined): boolean {
  if (thread === undefined) return false;
  if (thread.isProviderNativeSubagent === true) return true;
  return thread.creationSource === 'provider' && thread.lineageRelationship === 'subagent';
}

export function threadComposerReadOnlyReason(thread: ThreadView | undefined): string {
  if (thread === undefined) return '';
  if (thread.handoff !== undefined) {
    if (thread.handoff.status === 'departing') {
      return '此会话正在迁移至目标机器，暂不可发送新消息（未发送草稿已保留）';
    }
    if (thread.handoff.status === 'departed') {
      return '此会话已迁移至目标机器，请前往目标会话继续';
    }
  }
  if (isProviderNativeReadOnlySubagent(thread)) {
    return '此子智能体由 Provider 原生管理，仅支持只读查看';
  }
  return '';
}

function parseThreadGroupIconRaw(raw: Object | null | undefined): ThreadGroupIcon | undefined {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, Object>;
  const kind = typeof row.kind === 'string' ? row.kind.trim() : '';
  const rawColor = typeof row.color === 'string' ? row.color.trim().toLowerCase() : '';
  const validColor = PROJECT_ICON_COLORS.includes(rawColor) ? rawColor : '';
  if (kind === 'emoji') {
    if (typeof row.emoji !== 'string') return undefined;
    const emoji = row.emoji.trim();
    if (!emoji || emoji.length > 32 || /[\u0000-\u001f\u007f-\u009f]/.test(emoji)) return undefined;
    return { kind: 'emoji', emoji };
  }
  if (kind === 'lucide') {
    if (typeof row.name !== 'string') return undefined;
    const name = row.name.trim().toLowerCase();
    if (!name || name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return undefined;
    return { kind: 'lucide', name, color: validColor || 'gray' };
  }
  if (kind === 'monogram') {
    if (typeof row.text !== 'string') return undefined;
    const mono = row.text.trim();
    if (!mono || mono.length > 32 || /[\u0000-\u001f\u007f-\u009f]/.test(mono)) return undefined;
    return { kind: 'monogram', text: mono, color: validColor || 'blue' };
  }
  return undefined;
}

function parseThreadGroupFromWire(raw: Object | null | undefined): ThreadGroup | null {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, Object>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  const id = row.id.trim();
  if (!id || id.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(id)) return null;
  const name = row.name.trim();
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f-\u009f]/.test(name)) return null;
  const group: ThreadGroup = { id, name };
  const icon = parseThreadGroupIconRaw(row.icon);
  if (icon !== undefined) group.icon = icon;
  return group;
}

function extractUrlHostname(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const match = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/?#@]*@)?(\[[^\]]+\]|[^/?#:]+)/.exec(trimmed);
  if (!match || !match[1]) return '';
  return match[1].trim().toLowerCase();
}

function normalizePullRequestEntryKey(entry: Object | null | undefined): string {
  if (entry === undefined || entry === null || typeof entry !== 'object' || Array.isArray(entry)) return '';
  const row = entry as Record<string, Object>;
  if (row.dismissedAt !== undefined && row.dismissedAt !== null && row.dismissedAt !== '') return '';
  if (typeof row.source === 'string' && row.source === 'stack-dismissed') return '';
  const url = typeof row.url === 'string' ? row.url.trim() : '';
  const rawAuthority = typeof row.authority === 'string' ? row.authority.trim().toLowerCase() : '';
  const rawHost = typeof row.host === 'string' ? row.host.trim().toLowerCase() : '';
  const host = rawAuthority || rawHost || extractUrlHostname(url);
  const rawRepo = typeof row.repository === 'string'
    ? row.repository.trim().replace(/^\/+|\/+$/g, '').toLowerCase()
    : '';
  const num = typeof row.number === 'number' && Number.isFinite(row.number) && row.number > 0
    ? String(Math.floor(row.number))
    : '';
  if (rawRepo && num) return (host || 'unknown') + '/' + rawRepo + '#' + num;
  if (url) return url.toLowerCase();
  return num ? '#' + num : '';
}

function parseThreadPullRequestKeys(row: Record<string, Object>): string[] {
  const keys: string[] = [];
  if (Array.isArray(row.pullRequests)) {
    const list = row.pullRequests as Object[];
    for (let i = 0; i < list.length; i += 1) {
      const k = normalizePullRequestEntryKey(list[i]);
      if (k && !keys.includes(k)) keys.push(k);
    }
  }
  if (keys.length === 0) {
    const legacy = row.linkedPullRequest !== undefined && row.linkedPullRequest !== null
      ? row.linkedPullRequest
      : row.branchPullRequest;
    const k = normalizePullRequestEntryKey(legacy);
    if (k) keys.push(k);
  }
  if (keys.length > 1) keys.sort();
  return keys;
}

export function threadView(value: Object): ThreadView {
  const row = record(value);
  const model = modelSelection(row.modelSelection);
  const pending = row.pendingRuntimeRequest === undefined || row.pendingRuntimeRequest === null ? undefined : record(row.pendingRuntimeRequest);
  const lineage = row.lineage === undefined || row.lineage === null ? undefined : record(row.lineage);
  const delegatedFrom = row.delegatedFrom === undefined || row.delegatedFrom === null ? undefined : record(row.delegatedFrom);
  const titleRegeneration = row.titleRegeneration === undefined || row.titleRegeneration === null ? undefined : record(row.titleRegeneration);
  const creationSource = typeof row.creationSource === 'string' ? row.creationSource : '';
  const lineageRelationship = lineage === undefined ? '' : optionalText(lineage.relationshipToParent, '会话关系');
  const handoff = parseThreadHandoff(row.handoff);
  const linkOrigin = parseThreadLinkOrigin(row.linkOrigin);
  const handoffBlocked = optionalBoolean(row.handoffBlocked);
  const isProviderNativeSubagent = creationSource === 'provider' && lineageRelationship === 'subagent';
  const group = parseThreadGroupFromWire(row.group);
  const pullRequestKeys = parseThreadPullRequestKeys(row);
  return {
    id: cleanId(row.id, '会话标识'),
    label: cleanDisplayText(row.title, '会话名称', '新会话'),
    projectId: cleanId(row.projectId, '会话项目'),
    providerInstanceId: (typeof row.providerInstanceId === 'string' ? row.providerInstanceId : '') || model.instanceId,
    model: model.model,
    interactionMode: typeof row.interactionMode === 'string' ? row.interactionMode : '',
    creationSource,
    branch: optionalDisplayText(row.branch),
    worktreePath: optionalRawPath(row.worktreePath),
    status: typeof row.status === 'string' ? row.status : '',
    activityRunStatus: typeof row.activityRunStatus === 'string' ? row.activityRunStatus : '',
    activityRunStartedAt: optionalIso(row.activityRunStartedAt, '活动运行开始时间'),
    blockedOnThreadWait: optionalBoolean(row.blockedOnThreadWait),
    activeRunId: optionalText(row.activeRunId, '活动运行'),
    latestRunId: optionalText(row.latestRunId, '最近运行'),
    latestRunRequestedAt: optionalIso(row.latestRunRequestedAt, '运行请求时间'),
    latestRunStartedAt: optionalIso(row.latestRunStartedAt, '运行开始时间'),
    latestRunCompletedAt: optionalIso(row.latestRunCompletedAt, '运行完成时间'),
    latestRunStopRequested: optionalBoolean(row.latestRunStopRequested),
    latestRunBackgroundWake: optionalBoolean(row.latestRunBackgroundWake),
    latestRunQuiet: optionalBoolean(row.latestRunQuiet),
    lastError: typeof row.lastError === 'string' ? row.lastError : '',
    lastErrorClass: typeof row.lastErrorClass === 'string' ? row.lastErrorClass : '',
    createdAt: optionalIso(row.createdAt, '会话创建时间'),
    updatedAt: optionalIso(row.updatedAt, '会话更新时间'),
    archivedAt: optionalIso(row.archivedAt, '会话归档时间'),
    settledOverride: typeof row.settledOverride === 'string' ? row.settledOverride : '',
    settledAt: optionalIso(row.settledAt, '会话 settle 时间'),
    unsettledAt: optionalIso(row.unsettledAt, '会话 unsettle 时间'),
    snoozedUntil: optionalIso(row.snoozedUntil, '暂缓截止时间'),
    snoozedAt: optionalIso(row.snoozedAt, '暂缓时间'),
    pinnedAt: optionalIso(row.pinnedAt, '会话固定时间'),
    pinOrderKey: optionalDisplayText(row.pinOrderKey),
    activeOrderKey: optionalDisplayText(row.activeOrderKey),
    activeOrderAt: optionalSafeIso(row.activeOrderAt),
    autoSettleDisabledAt: optionalIso(row.autoSettleDisabledAt, '自动 settle 设置时间'),
    latestUserMessageAt: optionalIso(row.latestUserMessageAt, '最近用户消息时间'),
    latestUserAuthoredMessageAt: optionalIso(row.latestUserAuthoredMessageAt, '最近用户编写消息时间'),
    hasLatestUserAuthoredMessageAt: row.latestUserAuthoredMessageAt !== undefined,
    lastVisitedAt: optionalIso(row.lastVisitedAt, '最近访问时间'),
    pendingRequestId: pending === undefined ? '' : optionalText(pending.id, '请求标识'),
    pendingKind: pending !== undefined && typeof pending.kind === 'string' ? pending.kind : '',
    pendingAt: pending === undefined ? '' : optionalIso(pending.createdAt, '请求时间'),
    pendingUserOnly: pending !== undefined && optionalBoolean(pending.userOnly),
    pendingGuestMessageCount: typeof row.pendingGuestMessageCount === 'number' && Number.isFinite(row.pendingGuestMessageCount) ?
      row.pendingGuestMessageCount as number : 0,
    hasActionableProposedPlan: optionalBoolean(row.hasActionableProposedPlan),
    titleRegenerationRequestId: titleRegeneration === undefined ? '' : optionalText(titleRegeneration.requestId, '重生成请求'),
    titleRegenerationStartedAt: titleRegeneration === undefined ? '' : optionalIso(titleRegeneration.startedAt, '重生成时间'),
    lineageRelationship,
    lineageParentThreadId: lineage === undefined ? '' : optionalText(lineage.parentThreadId, '父会话'),
    lineageSideChat: lineage !== undefined && optionalBoolean(lineage.sideChat),
    lineageWorkflowStep: lineage !== undefined && optionalBoolean(lineage.workflowStep),
    delegatedFromEnvironmentId: delegatedFrom === undefined ? '' : optionalText(delegatedFrom.environmentId, '委派来源环境'),
    delegatedFromThreadId: delegatedFrom === undefined ? '' : optionalText(delegatedFrom.threadId, '委派来源会话'),
    lastSnoozeWakeAt: optionalIso(row.lastSnoozeWakeAt, '暂缓唤醒时间'),
    pendingBackgroundTasks: compactObjects(row.pendingBackgroundTasks),
    goal: row.goal !== undefined && row.goal !== null && typeof row.goal === 'object' && !Array.isArray(row.goal)
      ? row.goal as Record<string, Object> : undefined,
    deletedAt: optionalIso(row.deletedAt, '会话删除时间'),
    handoff,
    linkOrigin,
    handoffBlocked,
    isProviderNativeSubagent,
    group,
    pullRequestKeys
  };
}

export function isListedThread(thread: ThreadView): boolean {
  return thread.lineageRelationship !== 'subagent' && !thread.lineageSideChat && !thread.lineageWorkflowStep;
}

export function hasPendingApprovals(thread: ThreadView): boolean {
  return !!thread.pendingKind && thread.pendingKind !== 'user_input' && thread.pendingKind !== 'auth_refresh';
}

export function hasPendingUserInput(thread: ThreadView): boolean {
  return thread.pendingKind === 'user_input';
}

export function threadBackgroundWorkHoldsCompletion(tasks: Record<string, Object>[] | undefined): boolean {
  if (!tasks || !tasks.length) return false;
  return tasks.some((task: Record<string, Object>) => {
    if (task.awaited === true) return true;
    const kind = typeof task.kind === 'string' ? task.kind : '';
    return kind === 'subagent' || kind === 'background_task';
  });
}

export function threadParkedOnBackgroundWork(thread: ThreadView): boolean {
  return threadBackgroundWorkHoldsCompletion(thread.pendingBackgroundTasks) && thread.status !== 'failed';
}

function threadPendingSubagentRequest(thread: ThreadView): string {
  const scoped = thread as ScopedThread;
  return typeof scoped.pendingSubagentRequest === 'string' ? scoped.pendingSubagentRequest : '';
}

function runtimeStatus(thread: ThreadView): string {
  if (threadParkedOnBackgroundWork(thread)) return 'idle';
  return thread.activityRunStatus || thread.status;
}

export function threadIsSettled(thread: ThreadView, caps?: ThreadCapabilities): boolean {
  return (caps === undefined || caps.settlement) && thread.settledOverride === 'settled';
}

export function threadHasUnseenCompletion(thread: ThreadView): boolean {
  if (thread.settledOverride === 'settled') return false;
  if (thread.latestRunQuiet === true) return false;
  if (!thread.latestRunCompletedAt || !thread.lastVisitedAt) return false;
  const status = thread.activityRunStatus || thread.status;
  if (status === 'interrupted' || status === 'cancelled' || status === 'failed') return false;
  const completedAtMs = Date.parse(thread.latestRunCompletedAt);
  if (!Number.isFinite(completedAtMs)) return false;
  const lastVisitedAtMs = Date.parse(thread.lastVisitedAt);
  if (!Number.isFinite(lastVisitedAtMs)) return true;
  return completedAtMs > lastVisitedAtMs;
}

export function hasUnseenRunFailure(thread: ThreadView): boolean {
  if (!thread.latestRunCompletedAt || !thread.lastVisitedAt) return true;
  const failedAtMs = Date.parse(thread.latestRunCompletedAt);
  const visitedAtMs = Date.parse(thread.lastVisitedAt);
  if (!Number.isFinite(failedAtMs) || !Number.isFinite(visitedAtMs)) return true;
  return failedAtMs > visitedAtMs;
}

export function threadIsWorking(thread: ThreadView): boolean {
  if (hasPendingApprovals(thread) || hasPendingUserInput(thread)) return false;
  if (threadPendingSubagentRequest(thread) !== '') return false;
  if (thread.pendingGuestMessageCount > 0) return false;
  const parked = threadParkedOnBackgroundWork(thread);
  const status = parked ? 'idle' : (thread.activityRunStatus || thread.status);
  const active = ['preparing', 'queued', 'starting', 'running', 'waiting'].includes(status);
  if (!active && !parked) return false;
  const runSettled =
    thread.latestRunId !== '' &&
    !['preparing', 'queued', 'starting', 'running', 'waiting'].includes(thread.status) &&
    thread.activeRunId !== thread.latestRunId;
  if (thread.interactionMode === 'plan' && thread.hasActionableProposedPlan && runSettled) {
    return false;
  }
  return true;
}

// Upstream threadRuntimeCanArchive: queued may archive only without an active run.
export function threadCanArchive(thread: ThreadView): boolean {
  const status = runtimeStatus(thread);
  if (status === 'queued') return thread.activeRunId === '';
  return status !== 'preparing' && status !== 'starting' && status !== 'running';
}

export function threadCanSnooze(thread: ThreadView, nowMs: number): boolean {
  if (hasPendingApprovals(thread)) return false;
  if (thread.pendingKind && thread.pendingKind !== 'user_input') return false;
  if (threadPendingSubagentRequest(thread) !== '') return false;
  if (thread.pendingGuestMessageCount > 0) return false;
  if (['preparing', 'queued', 'starting'].includes(runtimeStatus(thread))) return false;
  const messageAt = Date.parse(thread.latestUserMessageAt);
  if (Number.isFinite(messageAt) && Math.abs(nowMs - messageAt) <= 2 * 60 * 1000) {
    const requested = Date.parse(thread.latestRunRequestedAt);
    const started = Date.parse(thread.latestRunStartedAt);
    const completed = Date.parse(thread.latestRunCompletedAt);
    return [requested, started, completed].some((value: number) => Number.isFinite(value) && value >= messageAt);
  }
  return true;
}

function pendingQuestionAt(thread: ThreadView): number {
  if (!hasPendingUserInput(thread) || !thread.pendingAt) return NaN;
  return Date.parse(thread.pendingAt);
}

function failedAt(thread: ThreadView): number {
  if (thread.status !== 'failed' && thread.lastErrorClass === '' && thread.lastError === '') return NaN;
  if (thread.latestRunCompletedAt) return Date.parse(thread.latestRunCompletedAt);
  return NaN;
}

export function threadRaisedHand(thread: ThreadView): boolean {
  if (hasPendingApprovals(thread)) return true;
  if (threadPendingSubagentRequest(thread) !== '') return true;
  const snoozedAt = Date.parse(thread.snoozedAt);
  const questionAt = pendingQuestionAt(thread);
  if (hasPendingUserInput(thread) && (!Number.isFinite(snoozedAt) || !Number.isFinite(questionAt) || questionAt > snoozedAt)) return true;
  if (thread.pendingGuestMessageCount > 0) return true;
  const failureAt = failedAt(thread);
  return Number.isFinite(failureAt) && (!Number.isFinite(snoozedAt) || failureAt > snoozedAt);
}

export function effectiveSnoozed(thread: ThreadView, nowMs: number): boolean {
  const wake = Date.parse(thread.snoozedUntil);
  return Number.isFinite(wake) && wake > nowMs && !threadRaisedHand(thread);
}

export function snoozeWakeLabel(thread: ThreadView, nowMs: number): string {
  const wake = Date.parse(thread.snoozedUntil);
  if (!Number.isFinite(wake) || wake <= nowMs) return '';
  const minutes = Math.max(1, Math.floor(wake / 60000) - Math.floor(nowMs / 60000));
  if (minutes < 60) return minutes + ' 分钟';
  if (minutes < 1440) return Math.ceil(minutes / 60) + ' 小时';
  return Math.ceil(minutes / 1440) + ' 天';
}

export function threadSortTimestamp(thread: ThreadView, sortOrder: string): number {
  if (sortOrder === 'created_at') {
    const created = Date.parse(thread.createdAt);
    return Number.isFinite(created) ? created : Date.parse(thread.updatedAt);
  }
  const authored = Date.parse(thread.latestUserAuthoredMessageAt);
  if (Number.isFinite(authored)) return authored;
  const user = Date.parse(thread.latestUserMessageAt);
  if (Number.isFinite(user)) return user;
  const updated = Date.parse(thread.updatedAt);
  return Number.isFinite(updated) ? updated : Date.parse(thread.createdAt);
}

function settledTimestamp(thread: ThreadView): number {
  const settled = Date.parse(thread.settledAt);
  if (Number.isFinite(settled)) return settled;
  for (const value of [thread.latestUserMessageAt, thread.latestRunRequestedAt, thread.latestRunStartedAt,
    thread.latestRunCompletedAt, thread.updatedAt]) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function identityTiebreak(left: ScopedThread, right: ScopedThread): number {
  return left.id.localeCompare(right.id) || (left.environmentId || '').localeCompare(right.environmentId || '');
}

const LEADING_ORDER_TIER: string = '0';
const IMPLIED_KEY_WIDTH: number = 10;
const IMPLIED_KEY_MAX_MS: number = Math.pow(26, IMPLIED_KEY_WIDTH) - 1;
const ORDER_CLOCK_SKEW_MS: number = 60000;

interface OwnedGroupOrderEntry {
  thread: ScopedThread;
  key: string;
  at: number;
}

interface ActiveSortSpec {
  key: (thread: ScopedThread) => string;
  arrangedKey: (thread: ScopedThread, since: number) => string | null;
  originAt?: (thread: ScopedThread, formedAt: number) => number;
}

function toSortableTimestamp(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function activeOrderKeyAt(timestamp: number): string {
  const clamped = Math.min(Math.max(timestamp, 0), IMPLIED_KEY_MAX_MS);
  let value = IMPLIED_KEY_MAX_MS - clamped;
  const chars: number[] = [];
  for (let i = 0; i < IMPLIED_KEY_WIDTH; i += 1) {
    chars.push(97 + (value % 26));
    value = Math.floor(value / 26);
  }
  let body = '';
  for (let i = IMPLIED_KEY_WIDTH - 1; i >= 0; i -= 1) {
    body += String.fromCharCode(chars[i]);
  }
  return LEADING_ORDER_TIER + body + 'n';
}

function activeAnchorTimestampMs(thread: ScopedThread): number {
  return Math.max(
    toSortableTimestamp(thread.createdAt) ?? 0,
    toSortableTimestamp(thread.unsettledAt) ?? 0
  );
}

function groupMemberKeys(
  threads: ScopedThread[],
  context: ScopedThread[],
  ownKey: (thread: ScopedThread, formedAt?: number) => string | null,
  firstKey: (thread: ScopedThread, formedAt: number) => string | null,
  ownKeyAt: (thread: ScopedThread) => number
): Map<ScopedThread, string | null> {
  const keys = new Map<ScopedThread, string | null>();
  let anyGrouped = false;
  for (let i = 0; i < threads.length; i += 1) {
    if (threads[i].group && threads[i].group?.id) {
      anyGrouped = true;
      break;
    }
  }
  if (!anyGrouped) return keys;
  const rowKey = (thread: ScopedThread): string => (thread.environmentId || thread.localId || '') + ':' + thread.id;
  const rows = new Map<string, ScopedThread>();
  if (context !== threads) {
    for (let i = 0; i < context.length; i += 1) {
      const t = context[i];
      if (t.group && t.group.id && !t.archivedAt) {
        rows.set(rowKey(t), t);
      }
    }
  }
  for (let i = 0; i < threads.length; i += 1) {
    rows.set(rowKey(threads[i]), threads[i]);
  }
  const groups = new Map<string, ScopedThread[]>();
  rows.forEach((thread: ScopedThread) => {
    const g = thread.group;
    if (!g || !g.id) return;
    const members = groups.get(g.id);
    if (members !== undefined) members.push(thread);
    else groups.set(g.id, [thread]);
  });
  const listed = new Set<ScopedThread>(threads);
  const createdAtMs = new Map<ScopedThread, number>();
  groups.forEach((members: ScopedThread[]) => {
    let hasListed = false;
    for (let i = 0; i < members.length; i += 1) {
      if (listed.has(members[i])) {
        hasListed = true;
        break;
      }
    }
    if (!hasListed) return;
    for (let i = 0; i < members.length; i += 1) {
      createdAtMs.set(members[i], toSortableTimestamp(members[i].createdAt) ?? 0);
    }
    if (members.length > 1) {
      members.sort((left: ScopedThread, right: ScopedThread): number =>
        ((createdAtMs.get(left) ?? 0) - (createdAtMs.get(right) ?? 0)) || identityTiebreak(left, right));
    }
    const first = members[0];
    const formedAt = members.length > 1 ? (createdAtMs.get(members[1]) ?? 0) : Number.POSITIVE_INFINITY;
    const own: OwnedGroupOrderEntry[] = [];
    const memberOwnKeys: Array<string | null> = [];
    let firstHasOwn = false;
    for (let i = 0; i < members.length; i += 1) {
      const thread = members[i];
      const key = i === 0 ? ownKey(thread, formedAt) : ownKey(thread);
      memberOwnKeys.push(key);
      if (key !== null) {
        if (i === 0) firstHasOwn = true;
        own.push({ thread, key, at: ownKeyAt(thread) });
      }
    }
    const firstPlace = firstHasOwn ? memberOwnKeys[0] : firstKey(first, formedAt);
    let floor = firstPlace;
    if (firstHasOwn && floor !== null) {
      for (let i = 0; i < own.length; i += 1) {
        if (own[i].key < floor) floor = own[i].key;
      }
    }
    for (let i = 0; i < members.length; i += 1) {
      const thread = members[i];
      let key = i === 0 ? firstPlace : memberOwnKeys[i];
      if (key === null) {
        const threadCreatedAt = createdAtMs.get(thread) ?? 0;
        let base = floor;
        for (let j = 0; j < own.length; j += 1) {
          const row = own[j];
          if (row.at < threadCreatedAt && (base === null || row.key > base)) {
            base = row.key;
          }
        }
        key = base === null ? null : base + 'n';
        floor = key;
      }
      if (listed.has(thread)) {
        keys.set(thread, key);
      }
    }
  });
  return keys;
}

export function sortPinned(threads: ScopedThread[]): ScopedThread[] {
  if (threads.length < 2) return threads.slice();
  const pinOwnKey = (thread: ScopedThread): string | null => (thread.pinOrderKey ? thread.pinOrderKey : null);
  const memberKeys = groupMemberKeys(
    threads,
    threads,
    pinOwnKey,
    (thread: ScopedThread): string | null => pinOwnKey(thread),
    (): number => Number.NEGATIVE_INFINITY
  );
  const keyed: ScopedThread[] = [];
  const keyless: ScopedThread[] = [];
  const keys = new Map<ScopedThread, string>();
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const resolved = memberKeys.has(thread) ? memberKeys.get(thread) : pinOwnKey(thread);
    if (resolved === null || resolved === undefined) {
      keyless.push(thread);
    } else {
      keys.set(thread, resolved);
      keyed.push(thread);
    }
  }
  keyed.sort((left: ScopedThread, right: ScopedThread): number => {
    const leftKey = keys.get(left) || '';
    const rightKey = keys.get(right) || '';
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : identityTiebreak(left, right);
  });
  const timestamps = new Map<ScopedThread, number>();
  const groupTimes = new Map<string, number>();
  for (let i = 0; i < keyless.length; i += 1) {
    const thread = keyless[i];
    const ts = toSortableTimestamp(thread.createdAt) ?? 0;
    timestamps.set(thread, ts);
    if (thread.group && thread.group.id) {
      const prev = groupTimes.get(thread.group.id);
      if (prev === undefined || ts < prev) groupTimes.set(thread.group.id, ts);
    }
  }
  const placeOf = (thread: ScopedThread): number =>
    thread.group && thread.group.id ? (groupTimes.get(thread.group.id) ?? 0) : (timestamps.get(thread) ?? 0);
  keyless.sort((left: ScopedThread, right: ScopedThread): number =>
    (placeOf(right) - placeOf(left)) ||
    (left.group?.id || '').localeCompare(right.group?.id || '') ||
    ((timestamps.get(left) ?? 0) - (timestamps.get(right) ?? 0)) ||
    identityTiebreak(left, right));
  return keyed.concat(keyless);
}

function sortActiveWithOrder(
  threads: ScopedThread[],
  order: ActiveSortSpec,
  context: ScopedThread[]
): ScopedThread[] {
  if (threads.length < 2) return threads.slice();
  const placedAt = (thread: ScopedThread, formedAt?: number): number =>
    Math.max(
      activeAnchorTimestampMs(thread),
      formedAt !== undefined && order.originAt !== undefined ? order.originAt(thread, formedAt) : 0
    );
  const arranged = (thread: ScopedThread, formedAt?: number): string | null =>
    order.arrangedKey(thread, placedAt(thread, formedAt));
  const memberKeys = groupMemberKeys(
    threads,
    context,
    arranged,
    (thread: ScopedThread, formedAt: number): string | null =>
      arranged(thread, formedAt) ?? activeOrderKeyAt(placedAt(thread, formedAt)),
    (thread: ScopedThread): number => toSortableTimestamp(thread.activeOrderAt) ?? Number.NEGATIVE_INFINITY
  );
  const keys = new Map<ScopedThread, string>();
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const resolved = memberKeys.get(thread);
    keys.set(thread, resolved !== undefined && resolved !== null ? resolved : order.key(thread));
  }
  return threads.slice().sort((left: ScopedThread, right: ScopedThread): number => {
    const leftKey = keys.get(left) || '';
    const rightKey = keys.get(right) || '';
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : identityTiebreak(left, right);
  });
}

const DEFAULT_ACTIVE_ORDER: ActiveSortSpec = {
  key: (thread: ScopedThread): string =>
    thread.activeOrderKey ? thread.activeOrderKey : activeOrderKeyAt(activeAnchorTimestampMs(thread)),
  arrangedKey: (thread: ScopedThread): string | null => (thread.activeOrderKey ? thread.activeOrderKey : null)
};

function arrangedInboxKey(thread: ScopedThread, returnedAt: number): string | null {
  if (!thread.activeOrderKey) return null;
  const orderedAt = toSortableTimestamp(thread.activeOrderAt);
  if (orderedAt === null || returnedAt > orderedAt) return null;
  const top = activeOrderKeyAt(orderedAt + ORDER_CLOCK_SKEW_MS);
  return thread.activeOrderKey < top ? top : thread.activeOrderKey;
}

const originReturns: Map<string, number> = new Map();

function inboxOriginAt(thread: ScopedThread, formedAt: number): number {
  const requestedAt = toSortableTimestamp(thread.latestRunRequestedAt) ?? 0;
  const completedAt = toSortableTimestamp(thread.latestRunCompletedAt) ?? 0;
  const envId = thread.environmentId || thread.localId || '';
  const key = envId + ':' + thread.id + ':' + String(formedAt);
  if (requestedAt > formedAt || completedAt > formedAt) {
    const remembered = originReturns.get(key);
    return remembered !== undefined ? remembered : formedAt;
  }
  const returnedAt = requestedAt > completedAt ? requestedAt : completedAt;
  if (formedAt !== Number.POSITIVE_INFINITY) {
    originReturns.set(key, returnedAt);
  }
  return returnedAt;
}

const INBOX_ACTIVE_ORDER: ActiveSortSpec = {
  key: (thread: ScopedThread): string => {
    const returnedAt = Math.max(
      toSortableTimestamp(thread.createdAt) ?? 0,
      toSortableTimestamp(thread.unsettledAt) ?? 0,
      toSortableTimestamp(thread.latestRunRequestedAt) ?? 0,
      toSortableTimestamp(thread.latestRunCompletedAt) ?? 0,
      toSortableTimestamp(thread.pendingAt) ?? 0
    );
    return arrangedInboxKey(thread, returnedAt) ?? activeOrderKeyAt(returnedAt);
  },
  arrangedKey: arrangedInboxKey,
  originAt: inboxOriginAt
};

export function sortActive(threads: ScopedThread[], context?: ScopedThread[]): ScopedThread[] {
  return sortActiveWithOrder(threads, DEFAULT_ACTIVE_ORDER, context ?? threads);
}

export function sortInboxThreadsByReturn(threads: ScopedThread[], context?: ScopedThread[]): ScopedThread[] {
  return sortActiveWithOrder(threads, INBOX_ACTIVE_ORDER, context ?? threads);
}

export function sortWorkingThreadsBySend(threads: ScopedThread[]): ScopedThread[] {
  if (threads.length < 2) return threads.slice();
  const timestamps = new Map<ScopedThread, number>();
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const authoredOrRequested = thread.latestUserAuthoredMessageAt
      ? thread.latestUserAuthoredMessageAt
      : (thread.hasLatestUserAuthoredMessageAt === true ? '' : thread.latestRunRequestedAt);
    timestamps.set(
      thread,
      Math.max(
        toSortableTimestamp(thread.createdAt) ?? 0,
        toSortableTimestamp(authoredOrRequested) ?? 0
      )
    );
  }
  return threads.slice().sort((left: ScopedThread, right: ScopedThread): number =>
    ((timestamps.get(right) ?? 0) - (timestamps.get(left) ?? 0)) || identityTiebreak(left, right));
}

function adjacentGroupedThreads(threads: ScopedThread[], groupsFirst: boolean): ScopedThread[] {
  const groups = new Map<string, ScopedThread[]>();
  for (let i = 0; i < threads.length; i += 1) {
    const g = threads[i].group;
    if (!g || !g.id) continue;
    const list = groups.get(g.id);
    if (list !== undefined) list.push(threads[i]);
    else groups.set(g.id, [threads[i]]);
  }
  if (groups.size === 0) return threads.slice();
  const result: ScopedThread[] = [];
  if (groupsFirst) {
    groups.forEach((members: ScopedThread[]) => {
      for (let i = 0; i < members.length; i += 1) result.push(members[i]);
    });
    for (let i = 0; i < threads.length; i += 1) {
      if (!threads[i].group || !threads[i].group?.id) result.push(threads[i]);
    }
    return result;
  }
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    if (!thread.group || !thread.group.id) {
      result.push(thread);
    } else {
      const members = groups.get(thread.group.id);
      if (members !== undefined) {
        for (let j = 0; j < members.length; j += 1) result.push(members[j]);
        groups.delete(thread.group.id);
      }
    }
  }
  return result;
}

function promotePinnedGroupMembers(pinned: ScopedThread[], active: ScopedThread[]): void {
  const pinnedGroups = new Set<string>();
  for (let i = 0; i < pinned.length; i += 1) {
    const g = pinned[i].group;
    if (g && g.id) pinnedGroups.add(g.id);
  }
  if (pinnedGroups.size === 0) return;
  const stay: ScopedThread[] = [];
  const moving = active.splice(0, active.length);
  for (let i = 0; i < moving.length; i += 1) {
    const thread = moving[i];
    if (thread.group && pinnedGroups.has(thread.group.id)) {
      pinned.push(thread);
    } else {
      stay.push(thread);
    }
  }
  for (let i = 0; i < stay.length; i += 1) active.push(stay[i]);
}

export function sortSettled(threads: ScopedThread[]): ScopedThread[] {
  return threads.slice().sort((left: ScopedThread, right: ScopedThread) =>
    settledTimestamp(right) - settledTimestamp(left) || identityTiebreak(left, right));
}

export function sortSnoozed(threads: ScopedThread[]): ScopedThread[] {
  return threads.slice().sort((left: ScopedThread, right: ScopedThread) =>
    Date.parse(left.snoozedUntil) - Date.parse(right.snoozedUntil) || identityTiebreak(left, right));
}

export function searchText(value: string): string {
  return value.trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function threadMatchesQuery(thread: ScopedThread, query: string, snippet: string = ''): boolean {
  const needle = searchText(query);
  if (!needle) return true;
  return [thread.label, thread.projectLabel, thread.environmentLabel, thread.branch, snippet]
    .some((value: string) => searchText(value).includes(needle));
}

export function threadSearchScore(thread: ScopedThread, query: string, snippet: string = ''): number {
  const needle = searchText(query);
  if (!needle) return 0;
  const title = searchText(thread.label);
  if (title === needle) return 100;
  if (title.startsWith(needle)) return 80;
  if (title.includes(needle)) return 60;
  if ([thread.projectLabel, thread.branch, thread.environmentLabel]
    .some((value: string) => searchText(value).includes(needle))) return 40;
  if (searchText(snippet).includes(needle)) return 20;
  return 10;
}

export function projectMatchesQuery(project: ScopedProject, query: string): boolean {
  const needle = searchText(query);
  return !needle || [project.label, project.workspaceRoot, project.environmentLabel]
    .some((value: string) => searchText(value).includes(needle));
}

function isWindowsPlatform(platform?: string): boolean {
  return typeof platform === 'string' && /^win/i.test(platform);
}

function isWindowsStylePath(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\');
}

function usesWindowsPathSemantics(value: string, platform?: string): boolean {
  if (isWindowsPlatform(platform)) return true;
  if (typeof platform === 'string' && platform.length > 0) return false;
  return isWindowsStylePath(value);
}

function stripTrailingPathSeparators(value: string, windows: boolean): string {
  if (!value) return '';
  if (windows) {
    const normalized = value.replace(/\\/g, '/');
    if (/^[a-zA-Z]:\/+$/.test(normalized)) {
      return normalized.slice(0, 2) + '/';
    }
    if (/^\/+$/.test(normalized)) {
      return '/';
    }
    return normalized.replace(/\/+$/, '');
  }
  if (/^\/+$/.test(value)) {
    return '/';
  }
  return value.replace(/\/+$/, '');
}

export function pathIdentity(value: string, platform?: string): string {
  if (!value) return '';
  const windows = usesWindowsPathSemantics(value, platform);
  const stripped = stripTrailingPathSeparators(value, windows);
  return windows ? stripped.toLowerCase() : stripped;
}

export function normalizePathForComparison(value: string, platform?: string): string {
  return pathIdentity(value, platform);
}

export function samePath(left: string, right: string, platform?: string): boolean {
  return pathIdentity(left, platform) === pathIdentity(right, platform);
}

function projectPlatform(project: ScopedProject, platforms?: Record<string, string>): string | undefined {
  if (platforms === undefined) return undefined;
  return platforms[project.localId] || platforms[project.environmentId];
}

function relativeToRoot(project: ScopedProject, platform?: string): string {
  const identity = project.repository;
  if (identity === undefined || !identity.rootPath) return '';
  const root = pathIdentity(identity.rootPath, platform);
  const path = pathIdentity(project.workspaceRoot, platform);
  if (path === root) return '';
  const prefix = root === '/' || /^[a-z]:\/$/.test(root) ? root : root + '/';
  return path.startsWith(prefix) ? path.slice(prefix.length) : '';
}

function physicalKey(project: ScopedProject, platform?: string): string {
  return project.localId + ':' + pathIdentity(project.workspaceRoot, platform);
}

function logicalKey(project: ScopedProject, mode: string, platform?: string): string {
  if (project.isScratch) return '\u0000no-project';
  if (mode === 'separate') return physicalKey(project, platform);
  const identity = project.repository;
  if (identity === undefined) return physicalKey(project, platform);
  if (mode === 'repository_path') {
    const relative = relativeToRoot(project, platform);
    return relative ? identity.groupingKey + '::' + relative : identity.groupingKey;
  }
  return identity.groupingKey;
}

function uniqueStrings(values: string[]): string[] {
  const result: string[] = [];
  for (const value of values) if (value && !result.includes(value)) result.push(value);
  return result;
}

function projectUpdatedAt(project: ScopedProject): number {
  const updated = Date.parse(project.updatedAt);
  return Number.isFinite(updated) ? updated : Date.parse(project.createdAt);
}

function groupLabel(groupKey: string, representative: ScopedProject, members: ScopedProject[]): string {
  if (members.length === 1) return representative.isScratch ? 'No project' : representative.label;
  const titles = uniqueStrings(members.map((member: ScopedProject) => member.label));
  const displayNames = uniqueStrings(members.map((member: ScopedProject) =>
    member.repository === undefined ? '' : member.repository.displayName));
  const names = uniqueStrings(members.map((member: ScopedProject) =>
    member.repository === undefined ? '' : member.repository.name));
  if (titles.length === 1 && (members.some((member: ScopedProject) => member.hasCustomTitle) ||
    (!displayNames.includes(titles[0]) && !names.includes(titles[0])))) return titles[0];
  if (displayNames.length === 1) return displayNames[0];
  if (names.length === 1) return names[0];
  const identity = representative.repository;
  if (identity !== undefined && groupKey === identity.groupingKey) {
    return identity.displayName || identity.name || representative.label;
  }
  return representative.label;
}

export function buildProjectGroups(
  projects: ScopedProject[],
  mode: string,
  platforms?: Record<string, string>
): ProjectGroup[] {
  const winners = new Map<string, ScopedProject>();
  for (const project of projects) {
    const key = physicalKey(project, projectPlatform(project, platforms));
    const current = winners.get(key);
    if (current === undefined || projectUpdatedAt(project) > projectUpdatedAt(current) ||
      (projectUpdatedAt(project) === projectUpdatedAt(current) && project.id > current.id)) winners.set(key, project);
  }
  const members = new Map<string, ScopedProject[]>();
  const refs = new Map<string, ProjectRef[]>();
  for (const winner of winners.values()) {
    const key = logicalKey(winner, mode, projectPlatform(winner, platforms));
    const existing = members.get(key);
    if (existing === undefined) members.set(key, [winner]); else existing.push(winner);
  }
  for (const project of projects) {
    const plat = projectPlatform(project, platforms);
    const winner = winners.get(physicalKey(project, plat)) || project;
    const key = logicalKey(winner, mode, projectPlatform(winner, platforms));
    const existing = refs.get(key);
    const ref: ProjectRef = { localId: project.localId, environmentId: project.environmentId, projectId: project.id };
    if (existing === undefined) refs.set(key, [ref]); else existing.push(ref);
  }
  const result: ProjectGroup[] = [];
  members.forEach((groupMembers: ScopedProject[], key: string) => {
    const representative = groupMembers[0];
    result.push({
      key,
      label: groupLabel(key, representative, groupMembers),
      representative,
      projects: groupMembers,
      projectRefs: refs.get(key) || [],
      pinned: groupMembers.some((project: ScopedProject) => !!project.pinnedAt),
      archived: groupMembers.every((project: ScopedProject) => !!project.archivedAt)
    });
  });
  return result;
}

export function pickableProjectGroups(groups: ProjectGroup[]): ProjectGroup[] {
  const open = groups.filter((group: ProjectGroup) => !group.archived && !group.representative.isScratch);
  return open.filter((group: ProjectGroup) => group.pinned)
    .concat(open.filter((group: ProjectGroup) => !group.pinned));
}

export function sortProjectGroups(groups: ProjectGroup[], threads: ScopedThread[]): ProjectGroup[] {
  const activity = new Map<string, number>();
  for (const group of groups) {
    for (const ref of group.projectRefs) activity.set(ref.localId + ':' + ref.projectId, 0);
  }
  const underParent = delegatedUnderParentKeys(threads);
  for (const thread of threads) {
    const key = thread.localId + ':' + thread.projectId;
    if (!activity.has(key) || thread.archivedAt || isShownUnderParent(thread, underParent)) continue;
    activity.set(key, Math.max(activity.get(key) || 0, threadSortTimestamp(thread, 'updated_at')));
  }
  return groups.slice().sort((left: ProjectGroup, right: ProjectGroup) => {
    const leftTime = Math.max(0, ...left.projectRefs.map((ref: ProjectRef) => activity.get(ref.localId + ':' + ref.projectId) || 0));
    const rightTime = Math.max(0, ...right.projectRefs.map((ref: ProjectRef) => activity.get(ref.localId + ':' + ref.projectId) || 0));
    return rightTime - leftTime || left.label.localeCompare(right.label) || left.key.localeCompare(right.key);
  });
}

export function projectGroupRefs(group: ProjectGroup | undefined): string[] {
  if (group === undefined) return [];
  return group.projectRefs.map((ref: ProjectRef) => ref.localId + '\u0000' + ref.projectId);
}

export function threadInProjectRefs(thread: ScopedThread, refs: string[]): boolean {
  return refs.length === 0 || refs.includes(thread.localId + '\u0000' + thread.projectId);
}

function threadScopeKey(environmentId: string, threadId: string): string {
  return environmentId + '\u0000' + threadId;
}

function isChildRunLiveForRollup(thread: ThreadView): boolean {
  if (thread.activityRunStatus) return true;
  return ['preparing', 'starting', 'running', 'waiting'].includes(thread.status);
}

function threadBackgroundNeedsUserAction(tasks: Record<string, Object>[] | undefined): boolean {
  if (!tasks || !tasks.length) return false;
  return tasks.some((task: Record<string, Object>) => task.needsUserAction === true);
}

function ownSubagentRollupRequest(thread: ThreadView): string {
  if (thread.lineageRelationship !== 'subagent' && !thread.delegatedFromThreadId) return '';
  if (thread.creationSource === 'provider' && thread.lineageRelationship === 'subagent') return '';
  if (thread.pendingKind && thread.pendingKind !== 'auth_refresh') {
    const allowsCrossRun = thread.pendingKind === 'user_input' && thread.pendingUserOnly === true;
    if (isChildRunLiveForRollup(thread) || allowsCrossRun) {
      if (thread.pendingKind !== 'user_input') return 'approval';
      return thread.pendingUserOnly ? 'user_only_input' : 'user_input';
    }
  }
  if (threadBackgroundNeedsUserAction(thread.pendingBackgroundTasks)) return 'user_only_input';
  return '';
}

function ownSideChatRollupRequest(thread: ThreadView): string {
  if (!thread.lineageSideChat) return '';
  return threadBackgroundNeedsUserAction(thread.pendingBackgroundTasks) ? 'user_only_input' : '';
}

export function attachPendingSubagentRequests(threads: ScopedThread[]): ScopedThread[] {
  if (!threads.length) return threads;
  const byKey = new Map<string, ScopedThread>();
  for (const thread of threads) {
    if (thread.archivedAt || thread.deletedAt) continue;
    const env = thread.environmentId || thread.localId;
    byKey.set(threadScopeKey(env, thread.id), thread);
  }
  const rolledUp = new Map<string, string>();
  const mergeFlag = (targetKey: string, req: string): boolean => {
    if (!targetKey || !req) return false;
    const current = rolledUp.get(targetKey) || '';
    if (current === 'approval' || current === req) return false;
    if (current === 'user_only_input' && req === 'user_input') return false;
    rolledUp.set(targetKey, req);
    return true;
  };
  const propagateUpLineage = (firstParentKey: string, req: string, startChildKey: string): boolean => {
    if (req === 'user_input') return false;
    let changed = false;
    const seen = new Set<string>(startChildKey ? [startChildKey] : []);
    let parentKey = firstParentKey;
    while (parentKey && !seen.has(parentKey)) {
      seen.add(parentKey);
      if (mergeFlag(parentKey, req)) changed = true;
      const parent = byKey.get(parentKey);
      if (parent && (parent.lineageRelationship === 'subagent' || parent.lineageSideChat) && parent.lineageParentThreadId) {
        parentKey = threadScopeKey(parent.environmentId || parent.localId, parent.lineageParentThreadId);
      } else {
        parentKey = '';
      }
    }
    return changed;
  };
  for (const child of threads) {
    if (child.archivedAt || child.deletedAt) continue;
    const env = child.environmentId || child.localId;
    if (child.lineageSideChat) {
      const req = ownSideChatRollupRequest(child);
      if (req && child.lineageParentThreadId) {
        mergeFlag(threadScopeKey(env, child.lineageParentThreadId), req);
      }
      continue;
    }
    if (child.lineageRelationship !== 'subagent' || !child.lineageParentThreadId) continue;
    const req = ownSubagentRollupRequest(child);
    if (req) {
      propagateUpLineage(threadScopeKey(env, child.lineageParentThreadId), req, threadScopeKey(env, child.id));
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const child of threads) {
      if (child.archivedAt || child.deletedAt) continue;
      if (!child.delegatedFromThreadId || !child.delegatedFromEnvironmentId) continue;
      const env = child.environmentId || child.localId;
      if (child.delegatedFromEnvironmentId === env) continue;
      const childKey = threadScopeKey(env, child.id);
      const own = ownSubagentRollupRequest(child);
      const nested = rolledUp.get(childKey) || '';
      const req = own === 'approval' ? own : (nested || own);
      if (req && req !== 'user_input') {
        if (propagateUpLineage(threadScopeKey(child.delegatedFromEnvironmentId, child.delegatedFromThreadId), req, childKey)) {
          changed = true;
        }
      }
    }
  }
  if (rolledUp.size === 0) return threads;
  return threads.map((thread: ScopedThread): ScopedThread => {
    const key = threadScopeKey(thread.environmentId || thread.localId, thread.id);
    const rawDerived = rolledUp.get(key) || '';
    const derived = rawDerived === 'user_only_input' ? 'user_input' : rawDerived;
    const existing = typeof thread.pendingSubagentRequest === 'string' ? thread.pendingSubagentRequest : '';
    const effective = derived === 'approval' || existing === 'approval' ? 'approval' : (derived || existing);
    if (effective === existing) return thread;
    return { ...thread, pendingSubagentRequest: effective };
  });
}

export function delegatedUnderParentKeys(threads: ScopedThread[]): Set<string> {
  const activeByKey = new Set<string>();
  for (const thread of threads) {
    if (thread.archivedAt || thread.deletedAt) continue;
    activeByKey.add(threadScopeKey(thread.environmentId || thread.localId, thread.id));
  }
  const hidden = new Set<string>();
  for (const thread of threads) {
    if (!thread.delegatedFromEnvironmentId || !thread.delegatedFromThreadId) continue;
    if (activeByKey.has(threadScopeKey(thread.delegatedFromEnvironmentId, thread.delegatedFromThreadId))) {
      hidden.add(threadScopeKey(thread.environmentId || thread.localId, thread.id));
    }
  }
  return hidden;
}

export function isShownUnderParent(thread: ScopedThread, delegatedUnderParent: Set<string>): boolean {
  if (!isListedThread(thread)) return true;
  return delegatedUnderParent.has(threadScopeKey(thread.environmentId || thread.localId, thread.id));
}

export interface BuildThreadShelvesInput {
  threads: ScopedThread[];
  environmentId: string;
  projectRefs: string[];
  query: string;
  searchHits: Record<string, string>;
  nowMs: number;
  capabilities: Record<string, ThreadCapabilities>;
  sortOrder: string;
  selectedKey: string;
  workingShelfEnabled?: boolean;
  boringSidebarEnabled?: boolean;
  threadGroupsEnabledByLocalId?: Record<string, boolean>;
}

function envThreadGroupsAllowed(
  localId: string,
  capabilities: Record<string, ThreadCapabilities>,
  enabledByLocalId?: Record<string, boolean>
): boolean {
  if (enabledByLocalId !== undefined && Object.prototype.hasOwnProperty.call(enabledByLocalId, localId)) {
    return enabledByLocalId[localId] === true;
  }
  const caps = capabilities[localId];
  return caps !== undefined && caps.threadGroups === true;
}

function threadWithoutGroup(thread: ScopedThread): ScopedThread {
  return {
    id: thread.id,
    label: thread.label,
    projectId: thread.projectId,
    providerInstanceId: thread.providerInstanceId,
    model: thread.model,
    interactionMode: thread.interactionMode,
    creationSource: thread.creationSource,
    branch: thread.branch,
    worktreePath: thread.worktreePath,
    status: thread.status,
    activityRunStatus: thread.activityRunStatus,
    activityRunStartedAt: thread.activityRunStartedAt,
    blockedOnThreadWait: thread.blockedOnThreadWait,
    activeRunId: thread.activeRunId,
    latestRunId: thread.latestRunId,
    latestRunRequestedAt: thread.latestRunRequestedAt,
    latestRunStartedAt: thread.latestRunStartedAt,
    latestRunCompletedAt: thread.latestRunCompletedAt,
    latestRunStopRequested: thread.latestRunStopRequested,
    latestRunBackgroundWake: thread.latestRunBackgroundWake,
    latestRunQuiet: thread.latestRunQuiet,
    lastError: thread.lastError,
    lastErrorClass: thread.lastErrorClass,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    archivedAt: thread.archivedAt,
    settledOverride: thread.settledOverride,
    settledAt: thread.settledAt,
    unsettledAt: thread.unsettledAt,
    snoozedUntil: thread.snoozedUntil,
    snoozedAt: thread.snoozedAt,
    pinnedAt: thread.pinnedAt,
    pinOrderKey: thread.pinOrderKey,
    activeOrderKey: thread.activeOrderKey,
    activeOrderAt: thread.activeOrderAt,
    autoSettleDisabledAt: thread.autoSettleDisabledAt,
    latestUserMessageAt: thread.latestUserMessageAt,
    latestUserAuthoredMessageAt: thread.latestUserAuthoredMessageAt,
    hasLatestUserAuthoredMessageAt: thread.hasLatestUserAuthoredMessageAt,
    lastVisitedAt: thread.lastVisitedAt,
    pendingRequestId: thread.pendingRequestId,
    pendingKind: thread.pendingKind,
    pendingAt: thread.pendingAt,
    pendingUserOnly: thread.pendingUserOnly,
    pendingGuestMessageCount: thread.pendingGuestMessageCount,
    hasActionableProposedPlan: thread.hasActionableProposedPlan,
    titleRegenerationRequestId: thread.titleRegenerationRequestId,
    titleRegenerationStartedAt: thread.titleRegenerationStartedAt,
    lineageRelationship: thread.lineageRelationship,
    lineageParentThreadId: thread.lineageParentThreadId,
    lineageSideChat: thread.lineageSideChat,
    lineageWorkflowStep: thread.lineageWorkflowStep,
    delegatedFromEnvironmentId: thread.delegatedFromEnvironmentId,
    delegatedFromThreadId: thread.delegatedFromThreadId,
    lastSnoozeWakeAt: thread.lastSnoozeWakeAt,
    pendingBackgroundTasks: thread.pendingBackgroundTasks,
    goal: thread.goal,
    deletedAt: thread.deletedAt,
    handoff: thread.handoff,
    linkOrigin: thread.linkOrigin,
    handoffBlocked: thread.handoffBlocked,
    isProviderNativeSubagent: thread.isProviderNativeSubagent,
    group: null,
    pullRequestKeys: thread.pullRequestKeys,
    localId: thread.localId,
    environmentId: thread.environmentId,
    environmentLabel: thread.environmentLabel,
    projectLabel: thread.projectLabel,
    projectIcon: thread.projectIcon,
    projectWorkspaceRoot: thread.projectWorkspaceRoot,
    projectFaviconPath: thread.projectFaviconPath,
    pendingSubagentRequest: thread.pendingSubagentRequest
  };
}

export function buildThreadShelves(input: BuildThreadShelvesInput): ThreadShelfState {
  const boringMode = input.boringSidebarEnabled === true;
  const workingShelfEnabled = input.workingShelfEnabled !== false && !boringMode;
  const annotatedThreads = attachPendingSubagentRequests(input.threads);
  const underParent = delegatedUnderParentKeys(annotatedThreads);
  const visibleThreads: ScopedThread[] = [];
  const matching: ScopedThread[] = [];
  const pinned: ScopedThread[] = [];
  const active: ScopedThread[] = [];
  const working: ScopedThread[] = [];
  const snoozed: ScopedThread[] = [];
  const settled: ScopedThread[] = [];
  const hasQuery = input.query.trim().length > 0;
  for (const rawThread of annotatedThreads) {
    if (rawThread.archivedAt || isShownUnderParent(rawThread, underParent)) continue;
    if (input.environmentId && rawThread.localId !== input.environmentId) continue;
    if (!threadInProjectRefs(rawThread, input.projectRefs)) continue;
    const thread = rawThread.group && !envThreadGroupsAllowed(rawThread.localId, input.capabilities, input.threadGroupsEnabledByLocalId)
      ? threadWithoutGroup(rawThread)
      : rawThread;
    visibleThreads.push(thread);
    const hitKey = thread.localId + ':' + thread.id;
    const snippet = input.searchHits[hitKey] || '';
    const hasHit = input.searchHits[hitKey] !== undefined;
    if (!hasHit && !threadMatchesQuery(thread, input.query, snippet)) continue;
    if (hasQuery) { matching.push(thread); continue; }
    const caps = input.capabilities[thread.localId] || {
      settlement: false, snooze: false, pinning: false, pinReorder: false,
      activeReorder: false, autoSettleOptOut: false, titleRegeneration: false, threadGroups: false
    };
    if (caps.snooze && effectiveSnoozed(thread, input.nowMs)) { snoozed.push(thread); continue; }
    if (threadIsSettled(thread, caps)) { settled.push(thread); continue; }
    if (thread.pinnedAt) { pinned.push(thread); continue; }
    if (workingShelfEnabled && !(thread.group && thread.group.id) && threadIsWorking(thread)) {
      working.push(thread);
      continue;
    }
    active.push(thread);
  }
  matching.sort((left: ScopedThread, right: ScopedThread) => {
    const leftKey = left.localId + ':' + left.id;
    const rightKey = right.localId + ':' + right.id;
    return threadSearchScore(right, input.query, input.searchHits[rightKey] || '') -
      threadSearchScore(left, input.query, input.searchHits[leftKey] || '') ||
      threadSortTimestamp(right, input.sortOrder) - threadSortTimestamp(left, input.sortOrder) ||
      identityTiebreak(left, right);
  });
  promotePinnedGroupMembers(pinned, active);
  const pinnedOrdered = adjacentGroupedThreads(sortPinned(pinned), false);
  const activeOrdered = boringMode
    ? sortWorkingThreadsBySend(active)
    : adjacentGroupedThreads(
        workingShelfEnabled
          ? sortInboxThreadsByReturn(active, visibleThreads)
          : sortActive(active, visibleThreads),
        true
      );
  const workingOrdered = adjacentGroupedThreads(sortWorkingThreadsBySend(working), true);
  const snoozedOrdered = adjacentGroupedThreads(sortSnoozed(snoozed), true);
  const settledOrdered = sortSettled(settled);
  return {
    workingShelfEnabled,
    pinned: pinnedOrdered,
    active: activeOrdered,
    working: workingOrdered,
    snoozed: snoozedOrdered,
    settled: settledOrdered,
    matches: matching,
    workingCount: workingOrdered.length,
    snoozedCount: snoozedOrdered.length,
    settledCount: settledOrdered.length
  };
}

// ---------------------------------------------------------------------------
// Boring Sidebar (group active threads by logical project folders)
// ---------------------------------------------------------------------------

export const PROJECT_FOLDER_PREVIEW_COUNT: number = 6;

export type ProjectFolderDot = 'attention' | 'failed' | 'working' | 'unread';

export interface ProjectFolderGroup {
  key: string;
  scope: ProjectGroup;
  threads: ScopedThread[];
  visibleThreads: ScopedThread[];
  collapsed: boolean;
  showAll: boolean;
  hiddenCount: number;
  canShowLess: boolean;
  dot: ProjectFolderDot | null;
}

export interface BuildBoringProjectFolderScopesInput {
  projectGroups: ProjectGroup[];
  threads: ScopedThread[];
  filterGroup?: ProjectGroup | null;
}

export interface BuildProjectFolderSectionsInput {
  scopes: ProjectGroup[];
  activeThreads: ScopedThread[];
  collapsedKeys: string[] | Set<string>;
  showAllKeys: string[] | Set<string>;
  selectedKey: string;
  filterActive: boolean;
  nowMs?: number;
  previewCount?: number;
}

export interface PreferredProjectRefInput {
  localId?: string;
  environmentId?: string;
  projectId: string;
}

export interface ResolveProjectFolderNewThreadInput {
  scope: ProjectGroup;
  preferredProjectRef?: PreferredProjectRefInput | null;
  canOperate: (localId: string, environmentId: string) => boolean;
}

/**
 * Resolves the most urgent dot state across hidden/collapsed threads (attention > failed > working > unread).
 */
export function resolveProjectFolderDot(
  threads: ScopedThread[],
  nowMs: number = Date.now()
): ProjectFolderDot | null {
  let hasFailed = false;
  let hasWorking = false;
  let hasUnread = false;
  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const status = threadStatus(thread, nowMs);
    if (
      status === '等待批准' ||
      status === '等待回答' ||
      status === '访客消息' ||
      status === '用量受限' ||
      threadBackgroundNeedsUserAction(thread.pendingBackgroundTasks) ||
      (thread.interactionMode === 'plan' && thread.hasActionableProposedPlan && !threadIsWorking(thread))
    ) {
      return 'attention';
    }
    if (status === '失败') {
      hasFailed = true;
    } else if (status === '运行中' || status === '等待') {
      hasWorking = true;
    } else if (threadHasUnseenCompletion(thread)) {
      hasUnread = true;
    }
  }
  return hasFailed ? 'failed' : (hasWorking ? 'working' : (hasUnread ? 'unread' : null));
}

/**
 * Boring Sidebar project folder order: pinned open projects first, then remaining open projects by
 * latest activity, then archived projects last (only rendered if they still hold active threads).
 */
export function buildBoringProjectFolderScopes(input: BuildBoringProjectFolderScopesInput): ProjectGroup[] {
  if (input.filterGroup !== undefined && input.filterGroup !== null) {
    return [input.filterGroup];
  }
  const sorted = sortProjectGroups(input.projectGroups, input.threads);
  const pinnedOpen: ProjectGroup[] = [];
  const otherOpen: ProjectGroup[] = [];
  const archived: ProjectGroup[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const group = sorted[i];
    if (group.archived) {
      archived.push(group);
    } else if (group.pinned) {
      pinnedOpen.push(group);
    } else {
      otherOpen.push(group);
    }
  }
  return pinnedOpen.concat(otherOpen).concat(archived);
}

function keySetFrom(keys: string[] | Set<string>): Set<string> {
  if (Array.isArray(keys)) return new Set<string>(keys);
  return keys;
}

/**
 * Buckets active threads into Boring Sidebar project folders, applying collapse, 6-row preview cap,
 * selected-row exposure, keepEmpty for pinned/filtered folders, and urgent dot rollup.
 */
export function buildProjectFolderSections(input: BuildProjectFolderSectionsInput): ProjectFolderGroup[] {
  const scopes = input.scopes;
  const collapsedSet = keySetFrom(input.collapsedKeys);
  const showAllSet = keySetFrom(input.showAllKeys);
  const previewLimit = input.previewCount !== undefined ? Math.max(0, input.previewCount) : PROJECT_FOLDER_PREVIEW_COUNT;
  const nowMs = input.nowMs !== undefined ? input.nowMs : Date.now();

  const indexByLocalProject = new Map<string, number>();
  const indexByEnvProject = new Map<string, number>();
  const buckets: ScopedThread[][] = [];
  for (let i = 0; i < scopes.length; i += 1) {
    buckets.push([]);
    const refs = scopes[i].projectRefs;
    for (let j = 0; j < refs.length; j += 1) {
      const ref = refs[j];
      if (ref.localId) indexByLocalProject.set(ref.localId + '\u0000' + ref.projectId, i);
      if (ref.environmentId) indexByEnvProject.set(ref.environmentId + '\u0000' + ref.projectId, i);
    }
  }

  for (let i = 0; i < input.activeThreads.length; i += 1) {
    const thread = input.activeThreads[i];
    let idx = indexByLocalProject.get(thread.localId + '\u0000' + thread.projectId);
    if (idx === undefined && thread.environmentId) {
      idx = indexByEnvProject.get(thread.environmentId + '\u0000' + thread.projectId);
    }
    if (idx !== undefined) {
      buckets[idx].push(thread);
    }
  }

  const folders: ProjectFolderGroup[] = [];
  for (let i = 0; i < scopes.length; i += 1) {
    const scope = scopes[i];
    const threads = buckets[i];
    const keepEmpty = input.filterActive || (scope.pinned && !scope.archived && !scope.representative.isScratch);
    if (threads.length === 0 && !keepEmpty) continue;
    const collapsed = collapsedSet.has(scope.key);
    const showAll = !collapsed && showAllSet.has(scope.key);
    const previewCount = collapsed ? 0 : previewLimit;
    const tail = threads.slice(previewCount);
    const hidden: ScopedThread[] = [];
    const selectedTail: ScopedThread[] = [];
    for (let j = 0; j < tail.length; j += 1) {
      const t = tail[j];
      const isSelected = input.selectedKey.length > 0 && (t.localId + ':' + t.id) === input.selectedKey;
      if (isSelected) selectedTail.push(t);
      else hidden.push(t);
    }
    const listsAll = showAll || hidden.length === 0;
    const visibleThreads = listsAll ? threads.slice() : threads.slice(0, previewCount).concat(selectedTail);
    const hiddenThreads = listsAll ? [] : hidden;
    folders.push({
      key: scope.key,
      scope,
      threads,
      visibleThreads,
      collapsed,
      showAll,
      hiddenCount: hiddenThreads.length,
      canShowLess: showAll && hidden.length > 0,
      dot: resolveProjectFolderDot(hiddenThreads, nowMs)
    });
  }
  return folders;
}

export function resolveProjectFolderNewThreadProject(
  input: ResolveProjectFolderNewThreadInput
): ScopedProject | undefined {
  if (input.scope.archived) return undefined;
  const eligible = (project: ScopedProject): boolean =>
    !project.isScratch && !project.archivedAt && input.canOperate(project.localId, project.environmentId);
  const preferred = input.preferredProjectRef;
  if (preferred !== undefined && preferred !== null) {
    for (let i = 0; i < input.scope.projects.length; i += 1) {
      const candidate = input.scope.projects[i];
      const matchEnv = preferred.localId
        ? candidate.localId === preferred.localId
        : (preferred.environmentId ? candidate.environmentId === preferred.environmentId : true);
      if (matchEnv && candidate.id === preferred.projectId && eligible(candidate)) {
        return candidate;
      }
    }
  }
  if (eligible(input.scope.representative)) return input.scope.representative;
  for (let i = 0; i < input.scope.projects.length; i += 1) {
    if (eligible(input.scope.projects[i])) return input.scope.projects[i];
  }
  return undefined;
}

export function flattenSearchResults(shelves: ThreadShelfState, query: string): ScopedThread[] {
  if (!query.trim()) return [];
  return shelves.matches;
}

export function buildArchiveGroups(input: {
  snapshots: Record<string, Object>;
  entries: ArchiveEnvironmentEntry[];
  environmentId: string;
  query: string;
  sortOrder: string;
  scratchRoots: Record<string, string>;
}): ArchiveProjectGroup[] {
  const query = input.query.trim();
  const groups: ArchiveProjectGroup[] = [];
  for (const localId of Object.keys(input.snapshots)) {
    const entry = input.entries.find((candidate) => candidate.localId === localId);
    if (entry === undefined || (input.environmentId && input.environmentId !== entry.environmentId)) continue;
    const snapshot = record(input.snapshots[localId]);
    const projects: ScopedProject[] = compactArray(snapshot.projects, (value: Object): ScopedProject => {
      const project = projectView(value);
      return scopedProjectView(project, localId, entry.environmentId, entry.label,
        !!input.scratchRoots[localId] && samePath(project.workspaceRoot, input.scratchRoots[localId], entry.platform));
    });
    const archived: ScopedThread[] = compactArray(snapshot.threads, (value: Object): ScopedThread => {
      const thread = threadView(value);
      const project = projects.find((candidate: ScopedProject) => candidate.id === thread.projectId);
      return scopedThreadView(thread, localId, entry.environmentId, entry.label,
        project?.label || '项目', project?.projectIcon, project?.workspaceRoot, project?.faviconPath);
    }).filter((thread: ScopedThread) => !!thread.archivedAt);
    const byProject = new Map<string, ScopedThread[]>();
    for (const thread of archived) {
      const list = byProject.get(thread.projectId);
      if (list === undefined) byProject.set(thread.projectId, [thread]); else list.push(thread);
    }
    for (const project of projects) {
      const projectThreads = byProject.get(project.id) || [];
      if (!projectThreads.length) continue;
      const projectMatches = projectMatchesQuery(project, query);
      const matching = projectMatches ? projectThreads : projectThreads.filter((thread: ScopedThread) =>
        threadMatchesQuery(thread, query));
      if (!matching.length) continue;
      matching.sort((left: ScopedThread, right: ScopedThread) =>
        (input.sortOrder === 'oldest' ? 1 : -1) * (Date.parse(left.archivedAt) - Date.parse(right.archivedAt)) ||
        left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
      groups.push({ key: localId + ':' + project.id, project, threads: matching });
    }
  }
  return groups.sort((left: ArchiveProjectGroup, right: ArchiveProjectGroup) => {
    const leftTime = Date.parse(left.threads[0]?.archivedAt || '');
    const rightTime = Date.parse(right.threads[0]?.archivedAt || '');
    return (input.sortOrder === 'oldest' ? 1 : -1) * (leftTime - rightTime) ||
      left.project.label.localeCompare(right.project.label) || left.key.localeCompare(right.key);
  });
}

export function scopedProjectView(project: ProjectView, localId: string, environmentId: string,
  environmentLabel: string, isScratch: boolean): ScopedProject {
  return {
    id: project.id, label: project.label, projectId: project.projectId,
    defaultThreadEnvMode: project.defaultThreadEnvMode,
    defaultModelSelection: project.defaultModelSelection,
    workspaceRoot: project.workspaceRoot, repository: project.repository,
    ...(project.trackedFolders !== undefined ? { trackedFolders: project.trackedFolders } : {}),
    faviconPath: project.faviconPath || '',
    projectIcon: project.projectIcon,
    pinnedAt: project.pinnedAt, archivedAt: project.archivedAt,
    createdAt: project.createdAt, updatedAt: project.updatedAt, hasCustomTitle: project.hasCustomTitle,
    localId, environmentId, environmentLabel, isScratch
  };
}

export function scopedThreadView(thread: ThreadView, localId: string, environmentId: string,
  environmentLabel: string, projectLabel: string, projectIcon?: ProjectIconView,
  projectWorkspaceRoot?: string, projectFaviconPath?: string): ScopedThread {
  return {
    id: thread.id, label: thread.label, projectId: thread.projectId,
    providerInstanceId: thread.providerInstanceId, model: thread.model,
    interactionMode: thread.interactionMode, creationSource: thread.creationSource,
    branch: thread.branch, worktreePath: thread.worktreePath,
    status: thread.status, activityRunStatus: thread.activityRunStatus,
    activityRunStartedAt: thread.activityRunStartedAt, blockedOnThreadWait: thread.blockedOnThreadWait,
    activeRunId: thread.activeRunId, latestRunId: thread.latestRunId,
    latestRunRequestedAt: thread.latestRunRequestedAt, latestRunStartedAt: thread.latestRunStartedAt,
    latestRunCompletedAt: thread.latestRunCompletedAt,
    latestRunStopRequested: thread.latestRunStopRequested,
    latestRunBackgroundWake: thread.latestRunBackgroundWake,
    latestRunQuiet: thread.latestRunQuiet === true,
    lastError: thread.lastError,
    lastErrorClass: thread.lastErrorClass, createdAt: thread.createdAt, updatedAt: thread.updatedAt,
    archivedAt: thread.archivedAt, settledOverride: thread.settledOverride,
    settledAt: thread.settledAt, unsettledAt: thread.unsettledAt,
    snoozedUntil: thread.snoozedUntil, snoozedAt: thread.snoozedAt,
    pinnedAt: thread.pinnedAt, pinOrderKey: thread.pinOrderKey,
    activeOrderKey: thread.activeOrderKey, activeOrderAt: thread.activeOrderAt,
    autoSettleDisabledAt: thread.autoSettleDisabledAt,
    latestUserMessageAt: thread.latestUserMessageAt,
    latestUserAuthoredMessageAt: thread.latestUserAuthoredMessageAt,
    hasLatestUserAuthoredMessageAt: thread.hasLatestUserAuthoredMessageAt,
    lastVisitedAt: thread.lastVisitedAt, pendingRequestId: thread.pendingRequestId,
    pendingKind: thread.pendingKind,
    pendingAt: thread.pendingAt, pendingUserOnly: thread.pendingUserOnly,
    pendingGuestMessageCount: thread.pendingGuestMessageCount,
    hasActionableProposedPlan: thread.hasActionableProposedPlan,
    titleRegenerationRequestId: thread.titleRegenerationRequestId,
    titleRegenerationStartedAt: thread.titleRegenerationStartedAt,
    lineageRelationship: thread.lineageRelationship,
    lineageParentThreadId: thread.lineageParentThreadId,
    lineageSideChat: thread.lineageSideChat,
    lineageWorkflowStep: thread.lineageWorkflowStep,
    delegatedFromEnvironmentId: thread.delegatedFromEnvironmentId,
    delegatedFromThreadId: thread.delegatedFromThreadId,
    lastSnoozeWakeAt: thread.lastSnoozeWakeAt,
    pendingBackgroundTasks: thread.pendingBackgroundTasks,
    goal: thread.goal,
    deletedAt: thread.deletedAt,
    handoff: thread.handoff,
    linkOrigin: thread.linkOrigin,
    handoffBlocked: thread.handoffBlocked === true,
    isProviderNativeSubagent: isProviderNativeReadOnlySubagent(thread),
    group: thread.group ?? null,
    pullRequestKeys: thread.pullRequestKeys ? thread.pullRequestKeys.slice() : [],
    localId, environmentId, environmentLabel, projectLabel, projectIcon,
    projectWorkspaceRoot: projectWorkspaceRoot || '',
    projectFaviconPath: projectFaviconPath || '',
    pendingSubagentRequest: ''
  };
}

export function threadStatus(thread: ScopedThread, nowMs: number): string {
  const subagentReq = threadPendingSubagentRequest(thread);
  if (hasPendingApprovals(thread) || subagentReq === 'approval') return '等待批准';
  if (hasPendingUserInput(thread) || subagentReq === 'user_input') return '等待回答';
  if (thread.pendingGuestMessageCount > 0) return '访客消息';
  if (threadParkedOnBackgroundWork(thread)) return '等待';
  const status = runtimeStatus(thread);
  if (status === 'running' && thread.blockedOnThreadWait) return '等待';
  if (status === 'running' || status === 'starting' || status === 'preparing' || status === 'queued') return '运行中';
  if (status === 'waiting') return '等待';
  if (status === 'failed') {
    if (thread.lastErrorClass === 'usage_limit') return '用量受限';
    return hasUnseenRunFailure(thread) ? '失败' : '';
  }
  if (effectiveSnoozed(thread, nowMs)) return '暂缓 ' + snoozeWakeLabel(thread, nowMs);
  if (threadHasUnseenCompletion(thread)) return '已回复';
  return '';
}

export function relativeTime(iso: string, nowMs: number): string {
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return '';
  const seconds = Math.max(0, Math.floor((nowMs - value) / 1000));
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' 分钟前';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' 小时前';
  const days = Math.floor(hours / 24);
  if (days < 30) return days + ' 天前';
  return new Date(value).toLocaleDateString();
}

function two(value: number): string {
  return value < 10 ? '0' + value : String(value);
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function presetLabel(setting: SnoozePresetSetting, daysAhead: number, wake: Date): string {
  if (setting.kind === 'after') {
    if (setting.minutes % 1440 === 0) return setting.minutes / 1440 + ' 天后';
    if (setting.minutes % 60 === 0) return setting.minutes / 60 + ' 小时后';
    return setting.minutes + ' 分钟后';
  }
  if (daysAhead === 0) return '今天 ' + setting.time;
  if (daysAhead === 1) return '明天 ' + setting.time;
  return '周' + ['日', '一', '二', '三', '四', '五', '六'][wake.getDay()] + ' ' + setting.time;
}

export function resolveSnoozePresets(now: Date, settings: SnoozePresetSetting[]): SnoozePreset[] {
  const result: SnoozePreset[] = [];
  for (const setting of settings) {
    if (setting.kind !== 'after' && setting.kind !== 'at') continue;
    let wake: Date;
    let daysAhead = 0;
    if (setting.kind === 'after') {
      if (!Number.isFinite(setting.minutes) || setting.minutes <= 0 || setting.minutes > 43200) continue;
      wake = new Date(now.getTime() + setting.minutes * 60000);
    } else {
      const time = /^([01]\d|2[0-3]):[0-5]\d$/.exec(setting.time);
      if (!time) continue;
      if (setting.day === 'today') daysAhead = 0;
      else if (setting.day === 'tomorrow') daysAhead = 1;
      else {
        const weekday = WEEKDAYS.indexOf(setting.day);
        if (weekday < 0) continue;
        daysAhead = (weekday - now.getDay() + 7) % 7 || 7;
      }
      wake = addDays(now, daysAhead);
      wake.setHours(Number(setting.time.slice(0, 2)), Number(setting.time.slice(3)), 0, 0);
      if (wake.getTime() <= now.getTime()) continue;
    }
    const minute = Math.floor(wake.getTime() / 60000);
    if (result.some((preset: SnoozePreset) => Math.floor(Date.parse(preset.snoozedUntil) / 60000) === minute)) continue;
    result.push({
      id: setting.kind === 'after' ? 'after:' + setting.minutes : 'at:' + setting.day + ':' + setting.time,
      label: presetLabel(setting, daysAhead, wake),
      whenLabel: two(wake.getHours()) + ':' + two(wake.getMinutes()),
      snoozedUntil: wake.toISOString()
    });
  }
  return result.sort((left: SnoozePreset, right: SnoozePreset) =>
    Date.parse(left.snoozedUntil) - Date.parse(right.snoozedUntil));
}

export function resolveCustomSnooze(input: CustomSnoozeInput, now: Date): string {
  let wake: Date;
  if (input.mode === 'duration') {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) return '';
    const unit = input.unit === 'minutes' ? 60000 : input.unit === 'days' ? 86400000 : 3600000;
    wake = new Date(now.getTime() + amount * unit);
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.time)) return '';
    wake = new Date(input.date + 'T' + input.time + ':00');
    if (wake.getFullYear() !== Number(input.date.slice(0, 4)) ||
      wake.getMonth() + 1 !== Number(input.date.slice(5, 7)) ||
      wake.getDate() !== Number(input.date.slice(8, 10))) return '';
  }
  return wake.getTime() > now.getTime() ? wake.toISOString() : '';
}

export function inferProjectTitle(path: string, platform?: string): string {
  const windows = usesWindowsPathSemantics(path, platform);
  const stripped = stripTrailingPathSeparators(path, windows);
  const parts = stripped.split('/');
  const rawLast = parts[parts.length - 1] || stripped;
  return rawLast.trim() || rawLast;
}

export function resolveProjectPath(rawPath: string, platform: string = ''): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) throw new Error('请输入项目目录');
  if (rawPath.length > MAX_RAW_PATH_LENGTH || /[\u0000-\u001f\u007f]/.test(rawPath)) {
    throw new Error('项目目录路径无效');
  }
  const windows = isWindowsPlatform(platform);
  if (windows) {
    const path = rawPath.trim();
    if (/^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\') || path === '~' || path.startsWith('~/') || path.startsWith('~\\') || path.startsWith('/')) {
      if (/^[A-Za-z]:[/\\]+$/.test(path)) return path.slice(0, 3);
      if (/^[/\\]+$/.test(path)) return path.charAt(0);
      return path.replace(/[/\\]+$/, '') || path;
    }
    if (/^(\.\.?[/\\]|[A-Za-z0-9._-]+[/\\])/.test(path)) {
      throw new Error('相对路径需要当前项目目录，请填写完整路径');
    }
    return path.replace(/[/\\]+$/, '') || path;
  }
  // POSIX path identity: never trim leading/trailing spaces and never fold or strip backslashes.
  if (/^[A-Za-z]:[/\\]/.test(rawPath.trim())) {
    throw new Error('Windows 路径仅适用于 Windows 环境');
  }
  if (!rawPath.startsWith('/') && !rawPath.startsWith('~/') && rawPath !== '~') {
    if (/^(\.\.?[/\\]|[A-Za-z0-9._-]+[/\\])/.test(rawPath.trim())) {
      throw new Error('相对路径需要当前项目目录，请填写完整路径');
    }
  }
  if (/^\/+$/.test(rawPath)) return '/';
  if (/^~\/+$/.test(rawPath)) return '~/';
  return rawPath.replace(/\/+$/, '') || rawPath;
}

export function newProjectFolderName(name: string): string {
  const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 64).replace(/-+$/, '');
  if (!slug) return 'project';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug) ? slug + '-project' : slug;
}

export function newProjectPathPreview(root: string, name: string, platform?: string): string {
  const folder = newProjectFolderName(name);
  if (!root) return folder;
  const windows = usesWindowsPathSemantics(root, platform);
  if (windows) {
    const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/';
    const base = root.replace(/[/\\]+$/, '');
    return (base || sep) + (base && !base.endsWith(sep) ? sep : '') + folder;
  }
  if (/^\/+$/.test(root)) return '/' + folder;
  return root.replace(/\/+$/, '') + '/' + folder;
}

export function cloneDirectoryName(value: string): string {
  const withoutQuery = value.trim().split(/[?#]/)[0];
  const parts = withoutQuery.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '').split(/[/\\:]+/).filter(Boolean);
  if (parts.length < 2) return '';
  const last = parts[parts.length - 1];
  return /^\d+$/.test(last) && parts.length === 2 ? '' : last.replace(/\.git$/, '');
}

export function normalizeCloneUrl(value: string): string {
  const trimmed = value.trim();
  if (/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+(?:\.git)?$/.test(trimmed)) {
    return 'https://github.com/' + (trimmed.endsWith('.git') ? trimmed : trimmed + '.git');
  }
  if (/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+$/.test(trimmed)) return trimmed + '.git';
  return trimmed;
}

export function cloneDirectoryPath(remoteUrl: string, ghq: boolean): string {
  const name = cloneDirectoryName(remoteUrl);
  if (!ghq) return name;
  const withoutQuery = remoteUrl.trim().split(/[?#]/)[0];
  const match = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/]+)\/(.+)$/.exec(withoutQuery);
  if (!match) return name;
  const segments = match[2].split(/[/\\]/).filter(Boolean);
  if (segments.length < 2) return name;
  const repo = segments[segments.length - 1].replace(/\.git$/, '');
  return match[1] + '/' + segments.slice(0, -1).join('/') + '/' + repo;
}

export function cloneDestination(base: string, name: string, platform?: string): string {
  if (!base || !base.trim()) return name;
  const windows = usesWindowsPathSemantics(base, platform);
  if (windows) {
    const trimmed = base.trim();
    const sep = trimmed.includes('\\') && !trimmed.includes('/') ? '\\' : '/';
    const dir = trimmed.replace(/[/\\]+$/, '');
    const child = sep === '\\' ? name.replace(/\//g, '\\') : name;
    return (dir || sep) + (dir && !dir.endsWith(sep) ? sep : '') + child;
  }
  if (/^\/+$/.test(base)) return '/' + name;
  return base.replace(/\/+$/, '') + '/' + name;
}

export function projectCreateCommand(commandId: string, projectId: string, workspaceRoot: string, platform?: string): Object {
  return {
    type: 'project.create', commandId, projectId,
    title: inferProjectTitle(workspaceRoot, platform), workspaceRoot,
    createWorkspaceRootIfMissing: true, defaultModelSelection: null
  };
}

export function projectUpdateCommand(commandId: string, projectId: string, patch: Object): Object {
  return { type: 'project.update', commandId, projectId, ...patch };
}

export interface ProjectDeleteCommandPayload {
  type: string;
  commandId: string;
  projectId: string;
  force: boolean;
  expectedThreadIds: string[];
  snapshotSequence: number;
}

export function projectDeleteCommand(
  commandId: string,
  projectId: string,
  expectedThreadIds?: string[],
  snapshotSequence?: number
): Object {
  if (
    !Array.isArray(expectedThreadIds) ||
    expectedThreadIds.some((id: string) => typeof id !== 'string') ||
    typeof snapshotSequence !== 'number' ||
    !Number.isSafeInteger(snapshotSequence) ||
    snapshotSequence < 0
  ) {
    throw new Error('缺少同步游标或线程快照，已阻止无并发保护的强制项目删除，请等待同步完成后重试');
  }
  const cmd: ProjectDeleteCommandPayload = {
    type: 'project.delete',
    commandId,
    projectId,
    force: true,
    expectedThreadIds: expectedThreadIds.slice(),
    snapshotSequence
  };
  return cmd;
}

export function threadCommand(commandId: string, type: string, threadId: string, extra: Object = {}): Object {
  return { type, commandId, threadId, ...extra };
}

export function threadMetadataCommand(commandId: string, threadId: string, title: string): Object {
  return { type: 'thread.metadata.update', commandId, threadId, title };
}

export function threadRegenerateCommand(commandId: string, threadId: string): Object {
  return { type: 'thread.metadata.update', commandId, threadId, regenerateTitle: true };
}

export function canMoveBeforeActiveNeighbor(threads: ScopedThread[], afterIndex: number): boolean {
  // shortcut: moving above an unkeyed row needs a multi-row reorder, extend when the arrangement editor supports it.
  return afterIndex >= threads.length || !!threads[afterIndex].activeOrderKey;
}

export function threadMovePayload(threads: ScopedThread[], moved: ScopedThread, up: boolean, section: string): Object {
  const key = section === 'pinned' ? 'pinOrderKey' : 'activeOrderKey';
  const index = threads.findIndex((item: ScopedThread) => item.id === moved.id && item.localId === moved.localId);
  if (index < 0) throw new Error('会话不在当前分组');
  const target = index + (up ? -1 : 1);
  if (target < 0 || target >= threads.length) throw new Error(up ? '已在顶部' : '已到底部');
  const beforeIndex = up ? index - 2 : index + 1;
  const afterIndex = up ? index - 1 : index + 2;
  if (section === 'active' && !canMoveBeforeActiveNeighbor(threads, afterIndex)) {
    throw new Error('此位置需要同时调整多个会话的顺序');
  }
  const before = beforeIndex >= 0 && beforeIndex < threads.length ? text((threads[beforeIndex] as Object)[key] as Object) : '';
  const after = afterIndex >= 0 && afterIndex < threads.length ? text((threads[afterIndex] as Object)[key] as Object) : '';
  const orderKey = pinOrderKeyBetween(before, after);
  if (!orderKey) throw new Error('会话顺序已损坏，请刷新后重试');
  return { orderKey };
}

const PIN_ORDER_DIGITS = 'abcdefghijklmnopqrstuvwxyz';

function validOrderKey(key: string): boolean {
  let body = key;
  if (body.startsWith(LEADING_ORDER_TIER)) body = body.slice(LEADING_ORDER_TIER.length);
  if (!body) return false;
  for (const char of body) if (!PIN_ORDER_DIGITS.includes(char)) return false;
  return body.charAt(body.length - 1) !== PIN_ORDER_DIGITS.charAt(0);
}

function orderMidpoint(a: string, b: string): string {
  if (b && a >= b) throw new Error('会话顺序边界无效');
  if (b) {
    let n = 0;
    while ((a.charAt(n) || PIN_ORDER_DIGITS.charAt(0)) === b.charAt(n)) n += 1;
    if (n > 0) return b.slice(0, n) + orderMidpoint(a.slice(n), b.slice(n));
  }
  const digitA = a ? PIN_ORDER_DIGITS.indexOf(a.charAt(0)) : 0;
  const digitB = b ? PIN_ORDER_DIGITS.indexOf(b.charAt(0)) : PIN_ORDER_DIGITS.length;
  if (digitB - digitA > 1) return PIN_ORDER_DIGITS.charAt(Math.round((digitA + digitB) / 2));
  if (b.length > 1) return b.charAt(0);
  return PIN_ORDER_DIGITS.charAt(digitA) + orderMidpoint(a.slice(1), '');
}

export function pinOrderKeyBetween(before: string, after: string): string {
  if ((before && !validOrderKey(before)) || (after && !validOrderKey(after)) ||
    (after && before >= after)) return '';
  if (after.startsWith(LEADING_ORDER_TIER)) {
    return LEADING_ORDER_TIER + orderMidpoint(before.slice(LEADING_ORDER_TIER.length), after.slice(LEADING_ORDER_TIER.length));
  }
  if (before.startsWith(LEADING_ORDER_TIER)) {
    return LEADING_ORDER_TIER + orderMidpoint(before.slice(LEADING_ORDER_TIER.length), '');
  }
  return orderMidpoint(before || '', after || '');
}

export function topOfPinnedRun(threads: ScopedThread[]): string {
  let first = '';
  for (const thread of threads) {
    if (!thread.pinOrderKey) continue;
    if (!first || thread.pinOrderKey < first) first = thread.pinOrderKey;
  }
  return pinOrderKeyBetween('', first);
}

export function sessionAllows(session: Object | undefined, scope: string): boolean | undefined {
  if (session === undefined) return undefined;
  const row = record(session);
  if (row.authenticated !== true) return false;
  if (row.permissions !== undefined) {
    const permissions = objects(row.permissions);
    return permissions.some((permission: Object) => text(permission) === scope);
  }
  if (row.scopes === undefined) return false;
  const scopes = objects(row.scopes);
  if (scopes.some((value: Object) => text(value) === scope)) return true;
  const legacy = scope === 'filesystem:read' || scope === 'diagnostics:read' ? 'orchestration:read' :
    ['settings:write', 'providers:manage', 'environment:maintain', 'preview:operate',
      'source-control:write', 'filesystem:write'].includes(scope) ? 'orchestration:operate' :
      scope === 'terminal:read' ? 'terminal:operate' : '';
  return !!legacy && scopes.some((value: Object) => text(value) === legacy);
}

export function capability(row: Object, name: string): boolean {
  const capabilities = record(row).capabilities;
  return capabilities !== undefined && capabilities !== null && record(capabilities)[name] === true;
}

export function objectText(row: Object, key: string): string {
  const value = record(row)[key];
  return value === undefined || value === null ? '' : typeof value === 'string' ? value : '';
}

export function objectBool(row: Object, key: string): boolean {
  return record(row)[key] === true;
}

export function textArray(value: Object | undefined): string[] {
  if (value === undefined || value === null) return [];
  return objects(value).map((item: Object) => text(item));
}

export function objectRecords(value: Object | undefined): Record<string, Object>[] {
  if (value === undefined || value === null) return [];
  return objects(value).map((item: Object) => record(item));
}

export function sequenceOr(value: Object | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  return sequence(value);
}

// ---------------------------------------------------------------------------
// Upstream OrchestrationV2SearchThreadInput `near` parameter, snippet highlight,
// and historical message jump target resolver (max 256 UTF-16 chars each).
// ---------------------------------------------------------------------------

export const THREAD_SEARCH_NEAR_MAX_CHARS: number = 256;

export interface ThreadSearchNear {
  before: string;
  after: string;
}

export interface ThreadSearchStartTarget {
  entryId: string;
  occurrence: number;
  near?: ThreadSearchNear;
}

export interface SearchSnippetSegment {
  text: string;
  highlighted: boolean;
}

export interface ThreadSearchHitInput {
  threadId: string;
  entryId?: string;
  messageId?: string;
  occurrence?: number;
  snippet?: string;
  near?: ThreadSearchNear;
}

export interface HistoricalMessageJumpTarget {
  threadId: string;
  entryId: string;
  messageId: string;
  occurrence: number;
  query: string;
  near?: ThreadSearchNear;
  snippet: string;
}

function clampBeforeNear(value: string, maxChars: number): string {
  if (!value) return '';
  if (value.length <= maxChars) return value;
  let start = value.length - maxChars;
  if (start > 0 && start < value.length) {
    const prev = value.charCodeAt(start - 1);
    const curr = value.charCodeAt(start);
    if (prev >= 0xd800 && prev <= 0xdbff && curr >= 0xdc00 && curr <= 0xdfff) {
      start += 1;
    }
  }
  return value.slice(start);
}

function clampAfterNear(value: string, maxChars: number): string {
  if (!value) return '';
  if (value.length <= maxChars) return value;
  let end = maxChars;
  if (end > 0 && end < value.length) {
    const prev = value.charCodeAt(end - 1);
    const curr = value.charCodeAt(end);
    if (prev >= 0xd800 && prev <= 0xdbff && curr >= 0xdc00 && curr <= 0xdfff) {
      end -= 1;
    }
  }
  return value.slice(0, end);
}

/**
 * Builds an upstream-compliant `start.near` payload clamping `before` (from the tail
 * closest to the hit) and `after` (from the head closest to the hit) to max 256 chars each.
 */
export function buildThreadSearchNear(before: string = '', after: string = ''): ThreadSearchNear {
  const safeBefore = typeof before === 'string' ? before : '';
  const safeAfter = typeof after === 'string' ? after : '';
  return {
    before: clampBeforeNear(safeBefore, THREAD_SEARCH_NEAR_MAX_CHARS),
    after: clampAfterNear(safeAfter, THREAD_SEARCH_NEAR_MAX_CHARS)
  };
}

export function isValidThreadSearchNear(value: Object | null | undefined): boolean {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const row = value as Record<string, Object>;
  if (typeof row.before !== 'string' || typeof row.after !== 'string') return false;
  return (
    row.before.length <= THREAD_SEARCH_NEAR_MAX_CHARS &&
    row.after.length <= THREAD_SEARCH_NEAR_MAX_CHARS
  );
}

function escapeSearchRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface HighlightSpan {
  start: number;
  end: number;
}

function collectHighlightSpans(source: string, pattern: RegExp): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(source);
  while (match !== null) {
    const matched = match[0];
    if (matched.length === 0) {
      pattern.lastIndex += 1;
    } else {
      spans.push({ start: match.index, end: match.index + matched.length });
    }
    match = pattern.exec(source);
  }
  return spans;
}

function mergeHighlightSpans(spans: HighlightSpan[]): HighlightSpan[] {
  if (spans.length <= 1) return spans;
  const sorted = spans.slice().sort((a: HighlightSpan, b: HighlightSpan) =>
    a.start !== b.start ? a.start - b.start : b.end - a.end);
  const merged: HighlightSpan[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      if (current.end > last.end) last.end = current.end;
    } else {
      merged.push({ start: current.start, end: current.end });
    }
  }
  return merged;
}

/**
 * Splits a search snippet into plain and highlighted segments preserving every character verbatim.
 * Prefers full phrase matches and falls back to multi-token matching when phrase does not occur contiguously.
 */
export function buildSearchSnippetSegments(textValue: string, query: string): SearchSnippetSegment[] {
  if (!textValue) return [];
  const trimmedQuery = typeof query === 'string' ? query.trim() : '';
  if (!trimmedQuery) return [{ text: textValue, highlighted: false }];

  let spans = collectHighlightSpans(textValue, new RegExp(escapeSearchRegex(trimmedQuery), 'gi'));
  if (spans.length === 0) {
    const uniqueTokens: string[] = [];
    for (const rawToken of trimmedQuery.split(/\s+/)) {
      const token = rawToken.trim();
      if (!token) continue;
      if (!uniqueTokens.some((existing: string) => existing.toLowerCase() === token.toLowerCase())) {
        uniqueTokens.push(token);
      }
    }
    if (uniqueTokens.length > 1) {
      uniqueTokens.sort((a: string, b: string) => b.length - a.length);
      const tokenPattern = new RegExp(uniqueTokens.map(escapeSearchRegex).join('|'), 'gi');
      spans = mergeHighlightSpans(collectHighlightSpans(textValue, tokenPattern));
    }
  }

  if (spans.length === 0) {
    return [{ text: textValue, highlighted: false }];
  }

  const segments: SearchSnippetSegment[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      segments.push({ text: textValue.slice(cursor, span.start), highlighted: false });
    }
    segments.push({ text: textValue.slice(span.start, span.end), highlighted: true });
    cursor = span.end;
  }
  if (cursor < textValue.length) {
    segments.push({ text: textValue.slice(cursor), highlighted: false });
  }
  return segments;
}

/**
 * Derives a `ThreadSearchNear` context window around the matched query occurrence in a snippet.
 */
export function extractThreadSearchNearFromSnippet(
  snippet: string,
  query: string,
  occurrence: number = 0
): ThreadSearchNear | undefined {
  if (!snippet) return undefined;
  const segments = buildSearchSnippetSegments(snippet, query);
  const hitIndices: number[] = [];
  let offset = 0;
  const offsets: number[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    offsets.push(offset);
    if (segments[i].highlighted) hitIndices.push(i);
    offset += segments[i].text.length;
  }
  if (hitIndices.length === 0) return undefined;
  const safeOcc = Number.isSafeInteger(occurrence) && occurrence >= 0 ? occurrence : 0;
  const targetSegIdx = hitIndices[Math.min(safeOcc, hitIndices.length - 1)];
  const matchStart = offsets[targetSegIdx];
  const matchEnd = matchStart + segments[targetSegIdx].text.length;
  const before = snippet.slice(0, matchStart);
  const after = snippet.slice(matchEnd);
  if (!before && !after) return undefined;
  return buildThreadSearchNear(before, after);
}

/**
 * Resolves a historical message jump target from a thread search hit, ensuring `occurrence`
 * is a non-negative integer and `near` is clamped to upstream's 256-char limit per side.
 */
export function resolveHistoricalMessageJumpTarget(
  hit: ThreadSearchHitInput,
  query: string
): HistoricalMessageJumpTarget | undefined {
  const threadId = typeof hit.threadId === 'string' ? hit.threadId.trim() : '';
  if (!threadId) return undefined;
  const cleanQuery = typeof query === 'string' ? query.trim() : '';
  const entryId = typeof hit.entryId === 'string' && hit.entryId.trim()
    ? hit.entryId.trim()
    : (typeof hit.messageId === 'string' ? hit.messageId.trim() : '');
  const messageId = typeof hit.messageId === 'string' && hit.messageId.trim()
    ? hit.messageId.trim()
    : entryId;
  const snippet = typeof hit.snippet === 'string' ? hit.snippet : '';
  if (!entryId && !snippet && !cleanQuery) return undefined;
  const occurrence = typeof hit.occurrence === 'number' && Number.isSafeInteger(hit.occurrence) && hit.occurrence >= 0
    ? hit.occurrence
    : 0;
  let near: ThreadSearchNear | undefined = undefined;
  if (hit.near !== undefined) {
    const clamped = buildThreadSearchNear(hit.near.before, hit.near.after);
    if (clamped.before.length > 0 || clamped.after.length > 0) {
      near = clamped;
    }
  } else if (snippet && cleanQuery) {
    near = extractThreadSearchNearFromSnippet(snippet, cleanQuery, occurrence);
  }
  const target: HistoricalMessageJumpTarget = {
    threadId,
    entryId,
    messageId,
    occurrence,
    query: cleanQuery,
    snippet
  };
  if (near !== undefined) target.near = near;
  return target;
}

/**
 * Builds an upstream `OrchestrationV2SearchThreadInput` RPC payload with optional `start.near`.
 */
export function buildThreadSearchInput(
  threadId: string,
  query: string,
  target?: HistoricalMessageJumpTarget
): Record<string, Object> {
  const cleanThreadId = threadId.trim();
  const cleanQuery = query.trim();
  if (!cleanThreadId) throw new Error('会话标识无效');
  const payload: Record<string, Object> = {
    threadId: cleanThreadId,
    query: cleanQuery
  };
  if (target !== undefined && typeof target.entryId === 'string' && target.entryId.trim().length > 0) {
    const startObj: Record<string, Object> = {
      entryId: target.entryId.trim(),
      occurrence: Number.isSafeInteger(target.occurrence) && target.occurrence >= 0 ? target.occurrence : 0
    };
    if (target.near !== undefined) {
      const clamped = buildThreadSearchNear(target.near.before, target.near.after);
      if (clamped.before.length > 0 || clamped.after.length > 0) {
        startObj.near = clamped;
      }
    }
    payload.start = startObj;
  }
  return payload;
}
