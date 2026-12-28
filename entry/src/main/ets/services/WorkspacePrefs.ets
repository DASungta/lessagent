import { fileIo } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import type { ThreadProjectRef } from '../protocol/Projects';
import { ModelFavoriteEntry, modelFavoriteKey } from '../protocol/Composer';
import {
  findIssueSavedViewLabelOwners,
  ISSUE_SAVED_VIEWS_MAX,
  IssueSavedView,
  IssueSavedViewLabelOwnerEntry,
  IssueSavedViewOwner,
  parseIssueSavedViews
} from '../protocol/Issues';
import { parsePullRequestSavedViews, PullRequestSavedView } from '../protocol/R5';
import { HostPressureDismissal, parseHostPressureDismissals } from '../protocol/HostPressure';
import { DEFAULT_TERMINAL_FONT_SIZE, validTerminalFontSize } from '../protocol/Terminal';

export const DEFAULT_CODE_FONT_SIZE = 13;
export const MIN_CODE_FONT_SIZE = 8;
export const MAX_CODE_FONT_SIZE = 18;
export const MAX_SIDEBAR_TOGGLE_KEYS = 200;

export interface WorkspacePreferences {
  schemaVersion: number;
  projectGroupingMode: string;
  environmentFilter: string;
  projectFilterKey: string;
  projectFilterGroupingMode?: string;
  threadSortOrder: string;
  archivedSortOrder: string;
  workingShelfEnabled: boolean;
  useLastProjectForNewThreads: boolean;
  lastThreadProject?: ThreadProjectRef;
  workingShelfExpanded: boolean;
  snoozedShelfExpanded: boolean;
  settledShelfExpanded: boolean;
  followUpBehavior: string;
  terminalFontSize: number;
  codeFontSize: number | null;
  codeWordBreak: boolean;
  pullRequestHideTestFiles: boolean;
  sideThreadOpenTarget: string;
  modelFavorites?: ModelFavoriteEntry[];
  pullRequestSavedViews?: PullRequestSavedView[];
  issueSavedViews?: IssueSavedView[];
  homeReviewSubTab?: string;
  displayOrientation?: string;
  splitSidebarCollapsed?: boolean;
  hostPressureDismissals?: HostPressureDismissal[];
  boringSidebarEnabled: boolean;
  sidebarThreadGroupTint: boolean;
  collapsedProjectFolders: string[];
  toggledThreadGroups: string[];
}

export function defaultWorkspacePreferences(): WorkspacePreferences {
  return {
    schemaVersion: 1, projectGroupingMode: 'repository', environmentFilter: '', projectFilterKey: '',
    threadSortOrder: 'updated_at', archivedSortOrder: 'newest', workingShelfEnabled: true,
    useLastProjectForNewThreads: true,
    workingShelfExpanded: false, snoozedShelfExpanded: false, settledShelfExpanded: true, followUpBehavior: 'steer', terminalFontSize: DEFAULT_TERMINAL_FONT_SIZE, codeFontSize: null, codeWordBreak: false, pullRequestHideTestFiles: false, sideThreadOpenTarget: 'panel', modelFavorites: [], pullRequestSavedViews: [], issueSavedViews: [], homeReviewSubTab: 'pulls', displayOrientation: 'auto', splitSidebarCollapsed: false, hostPressureDismissals: [],
    boringSidebarEnabled: false, sidebarThreadGroupTint: false, collapsedProjectFolders: [], toggledThreadGroups: []
  };
}

function parseBoundedToggleKeys(value: Object | undefined, maxCount: number = MAX_SIDEBAR_TOGGLE_KEYS): string[] {
  if (!Array.isArray(value)) return [];
  const raw = value as Object[];
  const seen: Set<string> = new Set();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 512 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.length > maxCount ? out.slice(out.length - maxCount) : out;
}

function parseLocalModelFavorites(value: Object | undefined): ModelFavoriteEntry[] {
  if (!Array.isArray(value)) return [];
  const seen: Set<string> = new Set();
  const result: ModelFavoriteEntry[] = [];
  for (const item of value as Object[]) {
    if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, Object>;
    const provider = typeof row.provider === 'string' ? row.provider.trim() : '';
    const model = typeof row.model === 'string' ? row.model.trim() : '';
    if (!provider || !model) continue;
    const key = modelFavoriteKey(provider, model);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ provider, model });
  }
  return result;
}

function threadProjectRef(value: Object | undefined): ThreadProjectRef | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const project = value as Record<string, Object>;
  const environmentId = project.environmentId;
  const projectId = project.projectId;
  if (typeof environmentId !== 'string' || !environmentId.trim() || environmentId.length > 256 ||
    typeof projectId !== 'string' || !projectId.trim() || projectId.length > 256) return undefined;
  return { environmentId, projectId };
}

export function workspacePreferences(value: Object): WorkspacePreferences {
  const row = value as Record<string, Object>;
  if (row === null || typeof row !== 'object' || Array.isArray(value) || row.schemaVersion !== 1) {
    throw new Error('R3 偏好版本无效');
  }
  const mode = typeof row.projectGroupingMode === 'string' ? row.projectGroupingMode : '';
  if (!['repository', 'repository_path', 'separate'].includes(mode)) throw new Error('项目分组方式无效');
  const sort = typeof row.threadSortOrder === 'string' ? row.threadSortOrder : '';
  if (!['updated_at', 'created_at'].includes(sort)) throw new Error('会话排序方式无效');
  const archived = typeof row.archivedSortOrder === 'string' ? row.archivedSortOrder : '';
  if (!['newest', 'oldest'].includes(archived)) throw new Error('归档排序方式无效');
  const env = typeof row.environmentFilter === 'string' ? row.environmentFilter : '';
  const project = typeof row.projectFilterKey === 'string' ? row.projectFilterKey : '';
  const filterMode = typeof row.projectFilterGroupingMode === 'string' &&
    ['repository', 'repository_path', 'separate'].includes(row.projectFilterGroupingMode) ? row.projectFilterGroupingMode : mode;
  if (env.length > 256 || project.length > 512) throw new Error('列表过滤条件无效');
  const followUp = row.followUpBehavior === undefined ? 'steer' : row.followUpBehavior;
  if (followUp !== 'queue' && followUp !== 'steer') throw new Error('后续消息方式无效');
  const sideTarget = row.sideThreadOpenTarget === undefined ? 'panel' : row.sideThreadOpenTarget;
  if (sideTarget !== 'panel' && sideTarget !== 'main') throw new Error('子会话打开方式无效');
  const reviewSubTab = row.homeReviewSubTab === 'issues' ? 'issues' : 'pulls';
  const displayOrientation = row.displayOrientation === undefined ? 'auto' : row.displayOrientation;
  if (displayOrientation !== 'auto' && displayOrientation !== 'landscape' && displayOrientation !== 'portrait') {
    throw new Error('屏幕方向设置无效');
  }
  return {
    schemaVersion: 1, projectGroupingMode: mode, environmentFilter: env, projectFilterKey: project,
    projectFilterGroupingMode: project ? filterMode : undefined,
    threadSortOrder: sort, archivedSortOrder: archived,
    workingShelfEnabled: row.workingShelfEnabled !== false,
    useLastProjectForNewThreads: row.useLastProjectForNewThreads !== false,
    lastThreadProject: threadProjectRef(row.lastThreadProject),
    workingShelfExpanded: row.workingShelfExpanded === true,
    snoozedShelfExpanded: row.snoozedShelfExpanded === true,
    settledShelfExpanded: row.settledShelfExpanded !== false,
    followUpBehavior: followUp as string,
    terminalFontSize: validTerminalFontSize(row.terminalFontSize) ? row.terminalFontSize as number : DEFAULT_TERMINAL_FONT_SIZE,
    codeFontSize: typeof row.codeFontSize === 'number' && Number.isFinite(row.codeFontSize)
      ? Math.min(MAX_CODE_FONT_SIZE, Math.max(MIN_CODE_FONT_SIZE, Math.round(row.codeFontSize))) : null,
    codeWordBreak: row.codeWordBreak === true,
    pullRequestHideTestFiles: row.pullRequestHideTestFiles === true,
    sideThreadOpenTarget: sideTarget as string,
    modelFavorites: parseLocalModelFavorites(row.modelFavorites),
    pullRequestSavedViews: parsePullRequestSavedViews(row.pullRequestSavedViews),
    issueSavedViews: parseIssueSavedViews(row.issueSavedViews),
    homeReviewSubTab: reviewSubTab,
    displayOrientation: displayOrientation as string,
    splitSidebarCollapsed: row.splitSidebarCollapsed === true,
    hostPressureDismissals: parseHostPressureDismissals(row.hostPressureDismissals),
    boringSidebarEnabled: row.boringSidebarEnabled === true,
    sidebarThreadGroupTint: row.sidebarThreadGroupTint === true,
    collapsedProjectFolders: parseBoundedToggleKeys(row.collapsedProjectFolders, MAX_SIDEBAR_TOGGLE_KEYS),
    toggledThreadGroups: parseBoundedToggleKeys(row.toggledThreadGroups, MAX_SIDEBAR_TOGGLE_KEYS)
  };
}

export class WorkspacePrefsStore {
  private path: string;
  constructor(filesDir: string) { this.path = filesDir + '/r3-preferences.json'; }
  async load(): Promise<WorkspacePreferences> {
    try {
      return workspacePreferences(JSON.parse(fileIo.readTextSync(this.path)) as Object);
    } catch (error) {
      if ((error as BusinessError).code === 13900002) return defaultWorkspacePreferences();
      throw new Error('R3 偏好记录不可读或损坏，已使用默认值');
    }
  }
  async save(value: WorkspacePreferences): Promise<void> {
    const checked = workspacePreferences(value);
    const content = JSON.stringify(checked);
    const temporary = this.path + '.tmp';
    const file = fileIo.openSync(temporary, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    try {
      fileIo.writeSync(file.fd, content);
      fileIo.fsyncSync(file.fd);
    } finally { fileIo.closeSync(file); }
    if (fileIo.readTextSync(temporary) !== content) throw new Error('R3 偏好回读校验失败');
    fileIo.renameSync(temporary, this.path);
  }
}

export let workspacePrefs: WorkspacePreferences = defaultWorkspacePreferences();
export let workspacePrefsStore: WorkspacePrefsStore | undefined = undefined;
let workspacePrefsLoaded: boolean = true;
let workspacePrefsInitPromise: Promise<void> | undefined = undefined;
let workspacePrefsWriteQueue: Promise<void> = Promise.resolve();
const workspacePrefsListeners: Set<() => void> = new Set();

export function subscribeWorkspacePrefs(listener: () => void): () => void {
  workspacePrefsListeners.add(listener);
  return (): void => {
    workspacePrefsListeners.delete(listener);
  };
}

function notifyWorkspacePrefsListeners(): void {
  const snapshot = Array.from(workspacePrefsListeners);
  for (const listener of snapshot) {
    try {
      listener();
    } catch (_) {}
  }
}

function runSerializedPrefsWrite<T>(action: () => Promise<T>): Promise<T> {
  const next = workspacePrefsWriteQueue.then(action, action);
  workspacePrefsWriteQueue = next.then(() => undefined, () => undefined);
  return next;
}

export interface WorkspacePrefsPatch {
  projectGroupingMode?: string;
  environmentFilter?: string;
  projectFilterKey?: string;
  projectFilterGroupingMode?: string;
  hasProjectFilterGroupingMode?: boolean;
  threadSortOrder?: string;
  archivedSortOrder?: string;
  workingShelfExpanded?: boolean;
  snoozedShelfExpanded?: boolean;
  settledShelfExpanded?: boolean;
  lastThreadProject?: ThreadProjectRef;
  boringSidebarEnabled?: boolean;
  sidebarThreadGroupTint?: boolean;
  collapsedProjectFolders?: string[];
  toggledThreadGroups?: string[];
}

function applyWorkspacePrefsPatch(target: WorkspacePreferences, patch: WorkspacePrefsPatch): void {
  if (patch.projectGroupingMode !== undefined) target.projectGroupingMode = patch.projectGroupingMode;
  if (patch.environmentFilter !== undefined) target.environmentFilter = patch.environmentFilter;
  if (patch.projectFilterKey !== undefined) target.projectFilterKey = patch.projectFilterKey;
  if (patch.hasProjectFilterGroupingMode) {
    target.projectFilterGroupingMode = patch.projectFilterGroupingMode;
  } else if (patch.projectFilterGroupingMode !== undefined) {
    target.projectFilterGroupingMode = patch.projectFilterGroupingMode;
  }
  if (patch.threadSortOrder !== undefined) target.threadSortOrder = patch.threadSortOrder;
  if (patch.archivedSortOrder !== undefined) target.archivedSortOrder = patch.archivedSortOrder;
  if (patch.workingShelfExpanded !== undefined) target.workingShelfExpanded = patch.workingShelfExpanded;
  if (patch.snoozedShelfExpanded !== undefined) target.snoozedShelfExpanded = patch.snoozedShelfExpanded;
  if (patch.settledShelfExpanded !== undefined) target.settledShelfExpanded = patch.settledShelfExpanded;
  if (patch.lastThreadProject !== undefined) target.lastThreadProject = patch.lastThreadProject;
  if (patch.boringSidebarEnabled !== undefined) target.boringSidebarEnabled = patch.boringSidebarEnabled;
  if (patch.sidebarThreadGroupTint !== undefined) target.sidebarThreadGroupTint = patch.sidebarThreadGroupTint;
  if (patch.collapsedProjectFolders !== undefined) {
    target.collapsedProjectFolders = parseBoundedToggleKeys(patch.collapsedProjectFolders, MAX_SIDEBAR_TOGGLE_KEYS);
  }
  if (patch.toggledThreadGroups !== undefined) {
    target.toggledThreadGroups = parseBoundedToggleKeys(patch.toggledThreadGroups, MAX_SIDEBAR_TOGGLE_KEYS);
  }
}

function publishDisplayPreferences(): void {
  AppStorage.setOrCreate('t3CodeFontSize', effectiveCodeFontSize());
  AppStorage.setOrCreate('t3CodeWordBreak', workspacePrefs.codeWordBreak);
  AppStorage.setOrCreate('t3HideTestFiles', workspacePrefs.pullRequestHideTestFiles);
  AppStorage.setOrCreate('t3DisplayOrientation', workspacePrefs.displayOrientation || 'auto');
  AppStorage.setOrCreate('t3SplitSidebarCollapsed', workspacePrefs.splitSidebarCollapsed === true);
  AppStorage.setOrCreate('t3BoringSidebarEnabled', workspacePrefs.boringSidebarEnabled === true);
  AppStorage.setOrCreate('t3SidebarThreadGroupTint', workspacePrefs.sidebarThreadGroupTint === true);
}

async function ensureWorkspacePrefsLoadedForWrite(notifyOnReload: boolean = true): Promise<boolean> {
  if (workspacePrefsInitPromise !== undefined) {
    await workspacePrefsInitPromise;
  }
  if (workspacePrefsStore !== undefined && !workspacePrefsLoaded) {
    workspacePrefs = await workspacePrefsStore.load();
    workspacePrefsLoaded = true;
    if (notifyOnReload) {
      publishDisplayPreferences();
      notifyWorkspacePrefsListeners();
    }
    return true;
  }
  return false;
}

export function prepareWorkspacePreferences(filesDir: string): Promise<void> {
  const store = new WorkspacePrefsStore(filesDir);
  workspacePrefsStore = store;
  workspacePrefsLoaded = false;
  const run = (async (): Promise<void> => {
    try {
      const loaded = await store.load();
      if (workspacePrefsStore === store) {
        workspacePrefs = loaded;
        workspacePrefsLoaded = true;
      }
    } catch (_) {
      if (workspacePrefsStore === store) {
        workspacePrefs = defaultWorkspacePreferences();
        workspacePrefsLoaded = false;
      }
    }
    publishDisplayPreferences();
    if (workspacePrefsStore === store && workspacePrefsLoaded) {
      notifyWorkspacePrefsListeners();
    }
  })();
  workspacePrefsInitPromise = run;
  return run.finally(() => {
    if (workspacePrefsInitPromise === run) {
      workspacePrefsInitPromise = undefined;
    }
  });
}

export function saveWorkspacePreferences(patch?: WorkspacePrefsPatch): void {
  if (!workspacePrefsStore) return;
  if (patch === undefined && !workspacePrefsLoaded) return;
  void runSerializedPrefsWrite(async (): Promise<void> => {
    if (!workspacePrefsStore) return;
    if (patch !== undefined) {
      const reloaded = await ensureWorkspacePrefsLoadedForWrite(false);
      if (!workspacePrefsStore) return;
      const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
      applyWorkspacePrefsPatch(snapshot, patch);
      try {
        await workspacePrefsStore.save(snapshot);
        applyWorkspacePrefsPatch(workspacePrefs, patch);
      } finally {
        if (reloaded) {
          publishDisplayPreferences();
          notifyWorkspacePrefsListeners();
        }
      }
      return;
    }
    if (!workspacePrefsLoaded) return;
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    await workspacePrefsStore.save(snapshot);
  }).catch(() => {});
}

export async function setFollowUpBehavior(value: string): Promise<void> {
  if (!['queue', 'steer'].includes(value)) throw new Error('后续消息方式无效');
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.followUpBehavior = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.followUpBehavior = value;
  });
}

export async function setWorkingShelfEnabled(value: boolean): Promise<void> {
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.workingShelfEnabled = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.workingShelfEnabled = value;
  });
}

export async function setUseLastProjectForNewThreads(value: boolean): Promise<void> {
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.useLastProjectForNewThreads = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.useLastProjectForNewThreads = value;
  });
}

export function rememberThreadProject(project: ThreadProjectRef): void {
  const next = threadProjectRef(project);
  const current = workspacePrefs.lastThreadProject;
  if (!next || (current?.environmentId === next.environmentId && current.projectId === next.projectId)) return;
  workspacePrefs.lastThreadProject = next;
  saveWorkspacePreferences({ lastThreadProject: next });
}

export async function setTerminalFontSize(value: number): Promise<void> {
  if (!validTerminalFontSize(value)) throw new Error('终端字号无效');
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.terminalFontSize = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.terminalFontSize = value;
  });
}

export function effectiveCodeFontSize(): number { return workspacePrefs.codeFontSize ?? DEFAULT_CODE_FONT_SIZE; }

export async function setCodeFontSize(value: number | null): Promise<void> {
  if (value !== null && (!Number.isInteger(value) || value < MIN_CODE_FONT_SIZE || value > MAX_CODE_FONT_SIZE)) {
    throw new Error('代码字号无效');
  }
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.codeFontSize = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.codeFontSize = value;
    AppStorage.setOrCreate('t3CodeFontSize', effectiveCodeFontSize());
  });
}

export async function setCodeWordBreak(value: boolean): Promise<void> {
  if (typeof value !== 'boolean') throw new Error('代码换行设置无效');
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.codeWordBreak = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.codeWordBreak = value;
    AppStorage.setOrCreate('t3CodeWordBreak', value);
  });
}

export async function setPullRequestHideTestFiles(value: boolean): Promise<void> {
  if (typeof value !== 'boolean') throw new Error('测试文件筛选设置无效');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.pullRequestHideTestFiles = value;
      AppStorage.setOrCreate('t3HideTestFiles', value);
      return;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.pullRequestHideTestFiles = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.pullRequestHideTestFiles = value;
    AppStorage.setOrCreate('t3HideTestFiles', value);
  });
}

export async function setSideThreadOpenTarget(value: string): Promise<void> {
  if (value !== 'panel' && value !== 'main') throw new Error('子会话打开方式无效');
  if (!workspacePrefsStore) throw new Error('设置尚未初始化');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) throw new Error('设置尚未初始化');
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.sideThreadOpenTarget = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.sideThreadOpenTarget = value;
  });
}

export function localModelFavorites(): ModelFavoriteEntry[] {
  return workspacePrefs.modelFavorites ? workspacePrefs.modelFavorites.slice() : [];
}

export async function setLocalModelFavorite(provider: string, model: string, favorite: boolean): Promise<ModelFavoriteEntry[]> {
  return runSerializedPrefsWrite(async (): Promise<ModelFavoriteEntry[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const p = provider.trim();
    const m = model.trim();
    const key = modelFavoriteKey(p, m);
    const current = localModelFavorites();
    const next = current.filter((item: ModelFavoriteEntry) => modelFavoriteKey(item.provider, item.model) !== key);
    if (favorite && p && m) next.push({ provider: p, model: m });
    if (!workspacePrefsStore) {
      workspacePrefs.modelFavorites = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.modelFavorites = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.modelFavorites = next;
    return next;
  });
}

export function localPullRequestSavedViews(): PullRequestSavedView[] {
  return workspacePrefs.pullRequestSavedViews ? workspacePrefs.pullRequestSavedViews.slice() : [];
}

export async function savePullRequestSavedView(view: PullRequestSavedView): Promise<PullRequestSavedView[]> {
  return runSerializedPrefsWrite(async (): Promise<PullRequestSavedView[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const current = localPullRequestSavedViews().filter((item: PullRequestSavedView) => item.id !== view.id);
    const next = parsePullRequestSavedViews(current.concat([view]) as Object);
    if (!workspacePrefsStore) {
      workspacePrefs.pullRequestSavedViews = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.pullRequestSavedViews = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.pullRequestSavedViews = next;
    return next;
  });
}

export async function deletePullRequestSavedView(id: string): Promise<PullRequestSavedView[]> {
  return runSerializedPrefsWrite(async (): Promise<PullRequestSavedView[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const next = localPullRequestSavedViews().filter((item: PullRequestSavedView) => item.id !== id);
    if (!workspacePrefsStore) {
      workspacePrefs.pullRequestSavedViews = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.pullRequestSavedViews = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.pullRequestSavedViews = next;
    return next;
  });
}

export function localIssueSavedViews(): IssueSavedView[] {
  return workspacePrefs.issueSavedViews ? workspacePrefs.issueSavedViews.slice() : [];
}

export async function saveIssueSavedView(view: IssueSavedView): Promise<IssueSavedView[]> {
  return runSerializedPrefsWrite(async (): Promise<IssueSavedView[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const existing = localIssueSavedViews();
    const viewId = typeof view.id === 'string' ? view.id.trim() : '';
    const updating = viewId.length > 0 && existing.some((item: IssueSavedView) => item.id === viewId);
    if (!updating && existing.length >= ISSUE_SAVED_VIEWS_MAX) {
      throw new Error('最多只能保存 ' + ISSUE_SAVED_VIEWS_MAX + ' 个议题视图，请先删除旧视图');
    }
    const current = existing.filter((item: IssueSavedView) => item.id !== viewId);
    const next = parseIssueSavedViews(current.concat([view]) as Object);
    const normalized = next.find((item: IssueSavedView) => item.id === viewId);
    if (normalized === undefined) {
      throw new Error('议题视图信息无效，无法保存');
    }
    let lostExplicitOwners =
      (view.owners !== undefined && view.owners.length > 0 && (normalized.owners === undefined || normalized.owners.length === 0)) ||
      (view.nameOwners !== undefined && view.nameOwners.length > 0 && (normalized.nameOwners === undefined || normalized.nameOwners.length === 0)) ||
      (view.queryOwners !== undefined && view.queryOwners.length > 0 && view.query.trim().length > 0 && (normalized.queryOwners === undefined || normalized.queryOwners.length === 0)) ||
      (view.assigneeOwners !== undefined && view.assigneeOwners.length > 0 && view.assignee !== null && (normalized.assigneeOwners === undefined || normalized.assigneeOwners.length === 0));
    if (!lostExplicitOwners && view.labelOwners !== undefined) {
      for (let i = 0; i < view.labelOwners.length; i += 1) {
        const entry = view.labelOwners[i];
        const normOwners = findIssueSavedViewLabelOwners(normalized.labelOwners, entry.label);
        if (
          entry.owners.length > 0 &&
          normalized.labels.includes(entry.label) &&
          (normOwners === undefined || normOwners.length === 0)
        ) {
          lostExplicitOwners = true;
          break;
        }
      }
    }
    if (lostExplicitOwners) {
      throw new Error('议题视图归属信息无效，无法保存');
    }
    if (!workspacePrefsStore) {
      workspacePrefs.issueSavedViews = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.issueSavedViews = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.issueSavedViews = next;
    return next;
  });
}

export async function deleteIssueSavedView(id: string): Promise<IssueSavedView[]> {
  return runSerializedPrefsWrite(async (): Promise<IssueSavedView[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const next = localIssueSavedViews().filter((item: IssueSavedView) => item.id !== id);
    if (!workspacePrefsStore) {
      workspacePrefs.issueSavedViews = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.issueSavedViews = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.issueSavedViews = next;
    return next;
  });
}

export async function pruneIssueSavedViews(
  shouldKeep: (view: IssueSavedView) => boolean
): Promise<IssueSavedView[]> {
  return runSerializedPrefsWrite(async (): Promise<IssueSavedView[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const existing = localIssueSavedViews();
    const next = existing.filter((item: IssueSavedView) => shouldKeep(item));
    if (next.length === existing.length) {
      return next;
    }
    if (!workspacePrefsStore) {
      workspacePrefs.issueSavedViews = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.issueSavedViews = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.issueSavedViews = next;
    return next;
  });
}

function filterSurvivingSavedViewOwners(
  owners: IssueSavedViewOwner[] | undefined,
  removedLocalId: string,
  remainingSet: Set<string> | undefined
): IssueSavedViewOwner[] {
  if (owners === undefined || owners.length === 0) return [];
  const kept: IssueSavedViewOwner[] = [];
  for (let i = 0; i < owners.length; i += 1) {
    const owner = owners[i];
    const ownerId = owner.localId.trim();
    if (ownerId === removedLocalId) continue;
    if (remainingSet !== undefined && ownerId.length > 0 && !remainingSet.has(ownerId)) continue;
    kept.push(owner);
  }
  return kept;
}

export async function pruneIssueSavedViewsForRemovedEnvironment(
  removedLocalId: string,
  remainingLocalIds?: string[],
  filesDir?: string
): Promise<IssueSavedView[]> {
  const targetId = removedLocalId.trim();
  if (targetId.length === 0) {
    return localIssueSavedViews();
  }
  return runSerializedPrefsWrite(async (): Promise<IssueSavedView[]> => {
    if (workspacePrefsStore === undefined && filesDir !== undefined && filesDir.trim().length > 0) {
      workspacePrefsStore = new WorkspacePrefsStore(filesDir);
      workspacePrefsLoaded = false;
    }
    await ensureWorkspacePrefsLoadedForWrite();
    const remainingSet: Set<string> | undefined = remainingLocalIds !== undefined
      ? new Set(remainingLocalIds.map((id: string) => id.trim()).filter((id: string) => id.length > 0))
      : undefined;
    const existing = localIssueSavedViews();
    const next: IssueSavedView[] = [];
    let changed = false;
    for (let i = 0; i < existing.length; i += 1) {
      const view = existing[i];
      const hadViewOwners = view.owners !== undefined && view.owners.length > 0;
      const hadNameOwners = view.nameOwners !== undefined && view.nameOwners.length > 0;
      if (!hadViewOwners && !hadNameOwners) {
        next.push(view);
        continue;
      }
      const nextOwners = filterSurvivingSavedViewOwners(view.owners, targetId, remainingSet);
      const nextNameOwners = filterSurvivingSavedViewOwners(view.nameOwners, targetId, remainingSet);
      const primarySurvives = hadNameOwners ? nextNameOwners.length > 0 : nextOwners.length > 0;
      if (!primarySurvives) {
        changed = true;
        continue;
      }
      const ownersChanged =
        (hadViewOwners && nextOwners.length !== (view.owners ? view.owners.length : 0)) ||
        (hadNameOwners && nextNameOwners.length !== (view.nameOwners ? view.nameOwners.length : 0));
      const hadQueryOwners = view.queryOwners !== undefined && view.queryOwners.length > 0;
      const nextQueryOwners = filterSurvivingSavedViewOwners(view.queryOwners, targetId, remainingSet);
      const queryOwnersChanged = hadQueryOwners && nextQueryOwners.length !== (view.queryOwners ? view.queryOwners.length : 0);

      const hadAssigneeOwners = view.assigneeOwners !== undefined && view.assigneeOwners.length > 0;
      const nextAssigneeOwners = filterSurvivingSavedViewOwners(view.assigneeOwners, targetId, remainingSet);
      const assigneeOwnersChanged = hadAssigneeOwners && nextAssigneeOwners.length !== (view.assigneeOwners ? view.assigneeOwners.length : 0);

      let labelOwnersChanged = false;
      const nextLabels: string[] = [];
      const nextLabelOwners: IssueSavedViewLabelOwnerEntry[] = [];
      if (view.labelOwners !== undefined) {
        for (let j = 0; j < view.labels.length; j += 1) {
          const lbl = view.labels[j];
          const rawLblOwners = findIssueSavedViewLabelOwners(view.labelOwners, lbl);
          if (rawLblOwners !== undefined && rawLblOwners.length > 0) {
            const keptLblOwners = filterSurvivingSavedViewOwners(rawLblOwners, targetId, remainingSet);
            if (keptLblOwners.length !== rawLblOwners.length) {
              labelOwnersChanged = true;
            }
            if (keptLblOwners.length > 0) {
              nextLabels.push(lbl);
              nextLabelOwners.push({ label: lbl, owners: keptLblOwners });
            }
          } else {
            nextLabels.push(lbl);
          }
        }
      } else {
        for (let j = 0; j < view.labels.length; j += 1) {
          nextLabels.push(view.labels[j]);
        }
      }

      if (!ownersChanged && !queryOwnersChanged && !assigneeOwnersChanged && !labelOwnersChanged) {
        next.push(view);
        continue;
      }
      changed = true;
      const updated: IssueSavedView = {
        id: view.id,
        name: view.name,
        query: hadQueryOwners && nextQueryOwners.length === 0 ? '' : view.query,
        state: view.state,
        involvement: view.involvement,
        sort: view.sort,
        labels: nextLabels,
        assignee: hadAssigneeOwners && nextAssigneeOwners.length === 0 ? null : view.assignee
      };
      if (nextOwners.length > 0) {
        updated.owners = nextOwners;
      }
      if (nextNameOwners.length > 0) {
        updated.nameOwners = nextNameOwners;
      }
      if (nextQueryOwners.length > 0 && updated.query.trim().length > 0) {
        updated.queryOwners = nextQueryOwners;
      }
      if (nextLabelOwners.length > 0) {
        updated.labelOwners = nextLabelOwners;
      }
      if (nextAssigneeOwners.length > 0 && updated.assignee !== null) {
        updated.assigneeOwners = nextAssigneeOwners;
      }
      next.push(updated);
    }
    if (!changed) {
      return next;
    }
    if (!workspacePrefsStore) {
      workspacePrefs.issueSavedViews = next;
      return next;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.issueSavedViews = next;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.issueSavedViews = next;
    return next;
  });
}

export async function setHomeReviewSubTab(tab: 'pulls' | 'issues'): Promise<void> {
  if (tab !== 'pulls' && tab !== 'issues') throw new Error('审阅子标签无效');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.homeReviewSubTab = tab;
      return;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.homeReviewSubTab = tab;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.homeReviewSubTab = tab;
  });
}

export async function setDisplayOrientation(mode: string): Promise<void> {
  if (mode !== 'auto' && mode !== 'landscape' && mode !== 'portrait') {
    throw new Error('屏幕方向设置无效');
  }
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.displayOrientation = mode;
      AppStorage.setOrCreate('t3DisplayOrientation', mode);
      return;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.displayOrientation = mode;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.displayOrientation = mode;
    AppStorage.setOrCreate('t3DisplayOrientation', mode);
  });
}

export async function setSplitSidebarCollapsed(collapsed: boolean): Promise<void> {
  if (typeof collapsed !== 'boolean') throw new Error('侧边栏折叠状态无效');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.splitSidebarCollapsed = collapsed;
      AppStorage.setOrCreate('t3SplitSidebarCollapsed', collapsed);
      return;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.splitSidebarCollapsed = collapsed;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.splitSidebarCollapsed = collapsed;
    AppStorage.setOrCreate('t3SplitSidebarCollapsed', collapsed);
  });
}

export function localHostPressureDismissals(): HostPressureDismissal[] {
  return workspacePrefs.hostPressureDismissals ? workspacePrefs.hostPressureDismissals.slice() : [];
}

export async function saveHostPressureDismissals(dismissals: HostPressureDismissal[]): Promise<HostPressureDismissal[]> {
  const sanitized = parseHostPressureDismissals(dismissals);
  return await runSerializedPrefsWrite(async (): Promise<HostPressureDismissal[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.hostPressureDismissals = sanitized;
      notifyWorkspacePrefsListeners();
      return sanitized.slice();
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.hostPressureDismissals = sanitized;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.hostPressureDismissals = sanitized;
    notifyWorkspacePrefsListeners();
    return sanitized.slice();
  });
}

export async function setBoringSidebarEnabled(value: boolean): Promise<void> {
  if (typeof value !== 'boolean') throw new Error('侧栏项目文件夹设置无效');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.boringSidebarEnabled = value;
      AppStorage.setOrCreate('t3BoringSidebarEnabled', value);
      notifyWorkspacePrefsListeners();
      return;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.boringSidebarEnabled = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.boringSidebarEnabled = value;
    AppStorage.setOrCreate('t3BoringSidebarEnabled', value);
    notifyWorkspacePrefsListeners();
  });
}

export async function setSidebarThreadGroupTint(value: boolean): Promise<void> {
  if (typeof value !== 'boolean') throw new Error('分组配色背景设置无效');
  await runSerializedPrefsWrite(async (): Promise<void> => {
    await ensureWorkspacePrefsLoadedForWrite();
    if (!workspacePrefsStore) {
      workspacePrefs.sidebarThreadGroupTint = value;
      AppStorage.setOrCreate('t3SidebarThreadGroupTint', value);
      notifyWorkspacePrefsListeners();
      return;
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.sidebarThreadGroupTint = value;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.sidebarThreadGroupTint = value;
    AppStorage.setOrCreate('t3SidebarThreadGroupTint', value);
    notifyWorkspacePrefsListeners();
  });
}

export type ToggleKeysUpdater = string[] | ((current: string[]) => string[]);

export async function setCollapsedProjectFolders(keysOrUpdater: ToggleKeysUpdater): Promise<string[]> {
  return await runSerializedPrefsWrite(async (): Promise<string[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const raw = typeof keysOrUpdater === 'function'
      ? keysOrUpdater(workspacePrefs.collapsedProjectFolders.slice())
      : keysOrUpdater;
    const sanitized = parseBoundedToggleKeys(raw, MAX_SIDEBAR_TOGGLE_KEYS);
    if (!workspacePrefsStore) {
      workspacePrefs.collapsedProjectFolders = sanitized;
      notifyWorkspacePrefsListeners();
      return sanitized.slice();
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.collapsedProjectFolders = sanitized;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.collapsedProjectFolders = sanitized;
    notifyWorkspacePrefsListeners();
    return sanitized.slice();
  });
}

export async function setToggledThreadGroups(keysOrUpdater: ToggleKeysUpdater): Promise<string[]> {
  return await runSerializedPrefsWrite(async (): Promise<string[]> => {
    await ensureWorkspacePrefsLoadedForWrite();
    const raw = typeof keysOrUpdater === 'function'
      ? keysOrUpdater(workspacePrefs.toggledThreadGroups.slice())
      : keysOrUpdater;
    const sanitized = parseBoundedToggleKeys(raw, MAX_SIDEBAR_TOGGLE_KEYS);
    if (!workspacePrefsStore) {
      workspacePrefs.toggledThreadGroups = sanitized;
      notifyWorkspacePrefsListeners();
      return sanitized.slice();
    }
    const snapshot = workspacePreferences(JSON.parse(JSON.stringify(workspacePrefs)) as Object);
    snapshot.toggledThreadGroups = sanitized;
    await workspacePrefsStore.save(snapshot);
    workspacePrefs.toggledThreadGroups = sanitized;
    notifyWorkspacePrefsListeners();
    return sanitized.slice();
  });
}
