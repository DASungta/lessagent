import { compactArray, record, text } from './Wire';
import { PROJECT_TRACKED_FOLDERS_MAX, ProjectTrackedFolder } from './Projects';

// Upstream 60863edc41 multi-repository project contracts & threadRepositories logic.

export const TASK_FOLDER_DEFAULT_REPOSITORIES_MAX = 8;
export const THREAD_REPOSITORY_SECTIONS_VISIBLE = 4;
export const FOLDER_PATH_MAX_LENGTH = 4096;

export interface WorkspaceFolder {
  name: string;
  path: string;
  state: string; // 'git' | 'plain' | 'missing'
  discovered?: boolean;
  hasCommits?: boolean;
  baseBranch?: string | null;
}

export interface WorkspaceScannedFolder {
  path: string;
  name: string;
  isGitRepository: boolean;
  source: string; // 'child' | 'code-workspace'
}

export interface WorkspaceScanResult {
  workspaceRoot: string;
  isGitRepository: boolean;
  codeWorkspaceFile: string;
  folders: WorkspaceScannedFolder[];
}

export interface TaskFolderRepository {
  repositoryPath: string;
  worktreePath: string;
  name: string;
  hasCommits?: boolean;
  baseBranch?: string | null;
}

export interface TaskFolder {
  root: string;
  projectId: string;
  projectRoot: string;
  anchor: string;
  projectPath: string;
  projectIsWorktree: boolean;
  repositories: TaskFolderRepository[];
}

export interface ThreadRepositoryScope {
  scopeId: string;
  name: string;
  repositoryPath: string;
  cwd: string;
  relativePath?: string;
}

export interface ThreadGitRepository {
  repositoryPath: string;
  name: string;
  cwd: string;
  hasCommits?: boolean;
  baseBranch?: string | null;
}

export interface PinnedThreadRepository {
  repositoryPath: string;
  name: string;
}

export interface ThreadRepositorySection {
  key: string;
  name: string;
  cwd: string;
  origin: string; // 'pinned' | 'changed' | 'worktree' | 'tracked'
  hasCommits?: boolean;
  baseBranch?: string | null;
}

export interface ThreadRepositorySections {
  visible: ThreadRepositorySection[];
  hidden: ThreadRepositorySection[];
}

export interface WorktreeRepositoryChoice {
  repositoryPath: string;
  name: string;
  relativePath?: string;
  hasCommits?: boolean;
  baseBranch?: string | null;
}

export interface RepositoryCommitHint {
  hasCommits?: boolean;
}

export interface WorktreeSetupEventView {
  attemptId: string;
  threadId: string;
  phase: string;
  branch: string;
  baseBranch?: string | null;
  worktreePath: string;
  error: string;
  hasCommits?: boolean;
  sequence?: number;
}

export interface WorktreeSetupSnapshotDecision {
  accept: boolean;
  snapshot: Record<string, Object> | undefined;
  attemptId: string;
  released: boolean;
}

export interface WorktreeSetupMatchState {
  threadId: string;
  activeAttemptId: string;
  latest: WorktreeSetupEventView | undefined;
}

export interface WorktreeRepositoryPath {
  path: string;
}

export interface WorktreeRepositorySelection {
  selected: string[];
  label: string;
  needsChoice: boolean;
  strategyRepositories?: WorktreeRepositoryPath[];
}

function optionalStr(value: Object | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function optionalBaseBranch(item: Record<string, Object>): string | null | undefined {
  const raw = item.baseBranch !== undefined ? item.baseBranch : item.baseRef;
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/** Backward-compatible helper: omitted `hasCommits` defaults to true on older servers. */
export function repositoryHasCommits(repo: RepositoryCommitHint | undefined): boolean {
  if (repo === undefined) return true;
  return repo.hasCommits !== false;
}

function safeFolderPath(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  if (value.trim().length === 0 || value.length > FOLDER_PATH_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) {
    return '';
  }
  return value;
}

function safeFolderName(value: Object | undefined, fallback: string): string {
  const raw = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
  const chosen = raw || fallback;
  return chosen.length > 128 ? chosen.slice(0, 128) : chosen;
}

export function folderStateLabel(state: string): string {
  if (state === 'git') return 'Git 仓库';
  if (state === 'missing') return '目录缺失';
  if (state === 'plain') return '普通目录';
  return '';
}

export function parseWorkspaceFolders(value: Object): WorkspaceFolder[] {
  const row = record(value);
  const seen = new Set<string>();
  const parsed = compactArray(row.folders, (entry: Object): WorkspaceFolder => {
    const item = record(entry);
    const folderPath = safeFolderPath(item.path);
    const name = safeFolderName(item.name, folderPath);
    const state = text(item.state);
    if (!folderPath || !name || !['git', 'plain', 'missing'].includes(state)) {
      throw new Error('工作区目录项无效');
    }
    const folder: WorkspaceFolder = { name, path: folderPath, state };
    if (item.discovered === true) folder.discovered = true;
    if (typeof item.hasCommits === 'boolean') folder.hasCommits = item.hasCommits;
    const baseBranch = optionalBaseBranch(item);
    if (baseBranch !== undefined) folder.baseBranch = baseBranch;
    return folder;
  });
  const result: WorkspaceFolder[] = [];
  for (const folder of parsed) {
    if (seen.has(folder.path)) continue;
    seen.add(folder.path);
    result.push(folder);
  }
  return result;
}

export function parseWorkspaceScan(value: Object): WorkspaceScanResult {
  const row = record(value);
  const workspaceRoot = safeFolderPath(row.workspaceRoot);
  if (!workspaceRoot) throw new Error('扫描工作区路径无效');
  const folders = compactArray(row.folders, (entry: Object): WorkspaceScannedFolder => {
    const item = record(entry);
    const folderPath = safeFolderPath(item.path);
    const name = safeFolderName(item.name, folderPath);
    const source = text(item.source);
    if (!folderPath || !name || (source !== 'child' && source !== 'code-workspace')) {
      throw new Error('扫描目录项无效');
    }
    return {
      path: folderPath,
      name,
      isGitRepository: item.isGitRepository === true,
      source
    };
  });
  return {
    workspaceRoot,
    isGitRepository: row.isGitRepository === true,
    codeWorkspaceFile: safeFolderPath(row.codeWorkspaceFile),
    folders
  };
}

export function parseTaskFolder(value: Object): TaskFolder {
  const row = record(value);
  const root = safeFolderPath(row.root);
  const projectId = optionalStr(row.projectId);
  const projectRoot = safeFolderPath(row.projectRoot);
  const anchor = safeFolderPath(row.anchor);
  const projectPath = safeFolderPath(row.projectPath);
  if (!root || !projectId || !projectRoot || !anchor || !projectPath) {
    throw new Error('任务目录结构无效');
  }
  const repositories = compactArray(row.repositories, (entry: Object): TaskFolderRepository => {
    const item = record(entry);
    const repositoryPath = safeFolderPath(item.repositoryPath);
    const worktreePath = safeFolderPath(item.worktreePath);
    const name = safeFolderName(item.name, repositoryPath);
    if (!repositoryPath || !worktreePath || !name) throw new Error('任务仓库项无效');
    const repo: TaskFolderRepository = { repositoryPath, worktreePath, name };
    if (typeof item.hasCommits === 'boolean') repo.hasCommits = item.hasCommits;
    const baseBranch = optionalBaseBranch(item);
    if (baseBranch !== undefined) repo.baseBranch = baseBranch;
    return repo;
  });
  return {
    root,
    projectId,
    projectRoot,
    anchor,
    projectPath,
    projectIsWorktree: row.projectIsWorktree === true,
    repositories
  };
}

export function parseTaskFolderResult(value: Object): TaskFolder | undefined {
  const row = record(value);
  if (row.taskFolder === null || row.taskFolder === undefined) return undefined;
  return parseTaskFolder(row.taskFolder);
}

/**
 * Folders a project's `.code-workspace` file lists that the project does not cover yet.
 */
export function suggestedTrackedFolders(
  tracked: ProjectTrackedFolder[],
  scanned: WorkspaceScannedFolder[]
): ProjectTrackedFolder[] {
  const seen = new Set<string>(tracked.map((folder: ProjectTrackedFolder) => folder.path));
  const result: ProjectTrackedFolder[] = [];
  for (const folder of scanned) {
    if (folder.source !== 'code-workspace' || seen.has(folder.path)) continue;
    seen.add(folder.path);
    const name = folder.name.slice(0, 128).trim() || folder.path;
    result.push({ path: folder.path, name });
  }
  return result;
}

/**
 * The list to send as a project's `trackedFolders` after adding folders; null when exceeding limit.
 */
export function appendTrackedFolders(
  tracked: ProjectTrackedFolder[],
  added: ProjectTrackedFolder[]
): ProjectTrackedFolder[] | null {
  const seen = new Set<string>(tracked.map((folder: ProjectTrackedFolder) => folder.path));
  const next: ProjectTrackedFolder[] = tracked.slice();
  for (const folder of added) {
    if (seen.has(folder.path)) continue;
    seen.add(folder.path);
    next.push({ path: folder.path, name: folder.name });
  }
  return next.length > PROJECT_TRACKED_FOLDERS_MAX ? null : next;
}

function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path);
}

function pathSegments(path: string): { root: string; segments: string[] } | undefined {
  if (path.startsWith('/')) {
    const segments = path.split('/').filter((segment: string) => segment.length > 0);
    return { root: '/', segments };
  }
  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/').filter((segment: string) => segment.length > 0);
  const drive = segments[0];
  if (drive === undefined || !/^[a-zA-Z]:$/.test(drive)) return undefined;
  return { root: drive.toLowerCase(), segments: segments.slice(1) };
}

export function relativeFolderPath(from: string, to: string): string | undefined {
  const source = pathSegments(from);
  const target = pathSegments(to);
  if (source === undefined || target === undefined || source.root !== target.root) {
    return undefined;
  }
  const same = (left: string, right: string): boolean =>
    source.root === '/' ? left === right : left.toLowerCase() === right.toLowerCase();
  let shared = 0;
  while (
    shared < source.segments.length &&
    shared < target.segments.length &&
    same(source.segments[shared], target.segments[shared])
  ) {
    shared += 1;
  }
  const up: string[] = [];
  for (let i = shared; i < source.segments.length; i += 1) up.push('..');
  return up.concat(target.segments.slice(shared)).join('/');
}

export function isRelativePathInsideFolder(relativePath: string): boolean {
  return relativePath !== '..' && !relativePath.startsWith('../') && !isAbsolutePath(relativePath);
}

export function repositoryFilePath(relativePath: string, filePath: string): string {
  return relativePath === '' || relativePath === '.' ? filePath : relativePath + '/' + filePath;
}

export function isRepositoryCheckpointScope(scope: Record<string, Object>): boolean {
  return safeFolderPath(scope.repositoryPath).length > 0;
}

export function repositoryCheckpointScopeIds(scopes: Record<string, Object>[]): Set<string> {
  const result = new Set<string>();
  for (const scope of scopes) {
    if (isRepositoryCheckpointScope(scope) && typeof scope.id === 'string' && scope.id) {
      result.add(scope.id);
    }
  }
  return result;
}

function lastPathName(cwd: string): string {
  const normalized = cwd.startsWith('/') ? cwd : cwd.replace(/\\/g, '/');
  const parts = normalized.split('/').filter((part: string) => part.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : cwd;
}

function byNameThenPath(left: ThreadRepositoryScope, right: ThreadRepositoryScope): number {
  return left.name.localeCompare(right.name) || left.repositoryPath.localeCompare(right.repositoryPath);
}

export function threadRepositoryScopes(scopes: Record<string, Object>[]): ThreadRepositoryScope[] {
  const result: ThreadRepositoryScope[] = [];
  for (const scope of scopes) {
    if (!isRepositoryCheckpointScope(scope)) continue;
    const scopeId = optionalStr(scope.id);
    const repositoryPath = safeFolderPath(scope.repositoryPath);
    const cwd = safeFolderPath(scope.cwd);
    if (!scopeId || !repositoryPath || !cwd) continue;
    const parentId = optionalStr(scope.parentScopeId);
    const parent = parentId ? scopes.find((candidate: Record<string, Object>) => candidate.id === parentId) : undefined;
    const parentCwd = parent ? (safeFolderPath(parent.cwd) || undefined) : undefined;
    const relativePath = parentCwd !== undefined ? relativeFolderPath(parentCwd, cwd) : undefined;
    const label = optionalStr(scope.label);
    const entry: ThreadRepositoryScope = {
      scopeId,
      name: label || lastPathName(cwd),
      repositoryPath,
      cwd
    };
    if (relativePath !== undefined) entry.relativePath = relativePath;
    result.push(entry);
  }
  return result.sort(byNameThenPath);
}

export function threadChangedRepositories(
  checkpoints: Record<string, Object>[],
  checkpointScopes: Record<string, Object>[]
): ThreadRepositoryScope[] {
  const scopes = threadRepositoryScopes(checkpointScopes);
  if (scopes.length < 2) return scopes;
  const lastChange = new Map<string, number>();
  for (const checkpoint of checkpoints) {
    if (checkpoint.runId === null || checkpoint.runId === undefined || checkpoint.runId === '') continue;
    const scopeId = optionalStr(checkpoint.scopeId);
    if (!scopeId) continue;
    const ordinal = typeof checkpoint.ordinalWithinScope === 'number' ? checkpoint.ordinalWithinScope as number : -1;
    const latest = lastChange.get(scopeId);
    if (latest === undefined || ordinal > latest) lastChange.set(scopeId, ordinal);
  }
  return scopes.slice().sort((left: ThreadRepositoryScope, right: ThreadRepositoryScope): number => {
    const rightOrd = lastChange.get(right.scopeId);
    const leftOrd = lastChange.get(left.scopeId);
    return (rightOrd !== undefined ? rightOrd : -1) - (leftOrd !== undefined ? leftOrd : -1);
  });
}

export function threadGitRepositories(
  changed: ThreadGitRepository[],
  taskFolder: TaskFolder | undefined,
  folders: WorkspaceFolder[] | undefined,
  threadCwd: string
): ThreadGitRepository[] {
  const reached: ThreadGitRepository[] = [];
  if (taskFolder !== undefined) {
    for (const repo of taskFolder.repositories) {
      const entry: ThreadGitRepository = {
        repositoryPath: repo.repositoryPath, name: repo.name, cwd: repo.worktreePath
      };
      if (repo.hasCommits !== undefined) entry.hasCommits = repo.hasCommits;
      if (repo.baseBranch !== undefined) entry.baseBranch = repo.baseBranch;
      reached.push(entry);
    }
  } else if (folders !== undefined) {
    for (const folder of folders) {
      if (folder.state === 'git' && folder.path !== threadCwd) {
        const entry: ThreadGitRepository = {
          repositoryPath: folder.path, name: folder.name, cwd: folder.path
        };
        if (folder.hasCommits !== undefined) entry.hasCommits = folder.hasCommits;
        if (folder.baseBranch !== undefined) entry.baseBranch = folder.baseBranch;
        reached.push(entry);
      }
    }
  }
  if (reached.length === 0) return changed.slice();
  const reachedByPath = new Map<string, ThreadGitRepository>();
  for (const repo of reached) reachedByPath.set(repo.repositoryPath, repo);
  const listed = new Set<string>(changed.map((repo: ThreadGitRepository) => repo.repositoryPath));
  const result: ThreadGitRepository[] = [];
  for (const repo of changed) {
    const updated = reachedByPath.get(repo.repositoryPath);
    result.push(updated !== undefined ? updated : repo);
  }
  for (const repo of reached) {
    if (!listed.has(repo.repositoryPath)) result.push(repo);
  }
  return result;
}

export function threadRepositorySections(
  changed: ThreadRepositoryScope[],
  pinned: PinnedThreadRepository[],
  threadCwd: string,
  showAll: boolean,
  taskFolder: TaskFolder | undefined,
  reachesTracked: boolean = true
): ThreadRepositorySections {
  const sections: ThreadRepositorySection[] = [];
  if (taskFolder !== undefined) {
    const byPath = new Map<string, TaskFolderRepository>();
    for (const repo of taskFolder.repositories) byPath.set(repo.repositoryPath, repo);
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const scope of changed) {
      if (byPath.has(scope.repositoryPath) && !seen.has(scope.repositoryPath)) {
        seen.add(scope.repositoryPath);
        ordered.push(scope.repositoryPath);
      }
    }
    for (const repo of taskFolder.repositories) {
      if (!seen.has(repo.repositoryPath)) {
        seen.add(repo.repositoryPath);
        ordered.push(repo.repositoryPath);
      }
    }
    for (const repoPath of ordered) {
      const repo = byPath.get(repoPath)!;
      const section: ThreadRepositorySection = {
        key: repoPath, name: repo.name, cwd: repo.worktreePath, origin: 'worktree'
      };
      if (repo.hasCommits !== undefined) section.hasCommits = repo.hasCommits;
      if (repo.baseBranch !== undefined) section.baseBranch = repo.baseBranch;
      sections.push(section);
    }
    for (const scope of changed) {
      if (byPath.has(scope.repositoryPath)) continue;
      const relative = relativeFolderPath(taskFolder.root, scope.cwd);
      if (relative !== undefined && isRelativePathInsideFolder(relative)) {
        sections.push({ key: scope.repositoryPath, name: scope.name, cwd: scope.cwd, origin: 'changed' });
      }
    }
  } else {
    const seen = new Set<string>(threadCwd ? [threadCwd] : []);
    const add = (section: ThreadRepositorySection): void => {
      if (seen.has(section.key)) return;
      seen.add(section.key);
      sections.push(section);
    };
    if (reachesTracked) {
      for (const pin of pinned) {
        add({ key: pin.repositoryPath, name: pin.name, cwd: pin.repositoryPath, origin: 'pinned' });
      }
    }
    for (const scope of changed) {
      add({ key: scope.repositoryPath, name: scope.name, cwd: scope.cwd, origin: 'changed' });
    }
  }
  if (sections.length === 0) return { visible: [], hidden: [] };
  if (showAll || sections.length <= THREAD_REPOSITORY_SECTIONS_VISIBLE) {
    return { visible: sections, hidden: [] };
  }
  return {
    visible: sections.slice(0, THREAD_REPOSITORY_SECTIONS_VISIBLE),
    hidden: sections.slice(THREAD_REPOSITORY_SECTIONS_VISIBLE)
  };
}

export function pinThreadRepository(
  pinned: PinnedThreadRepository[],
  repository: PinnedThreadRepository
): PinnedThreadRepository[] {
  if (pinned.some((entry: PinnedThreadRepository) => entry.repositoryPath === repository.repositoryPath)) {
    return pinned;
  }
  return pinned.concat([repository]);
}

export function unpinThreadRepository(
  pinned: PinnedThreadRepository[],
  repositoryPath: string
): PinnedThreadRepository[] {
  return pinned.filter((entry: PinnedThreadRepository) => entry.repositoryPath !== repositoryPath);
}

export function otherTaskFolderRepositories(
  folders: WorkspaceFolder[],
  taskFolder: TaskFolder
): PinnedThreadRepository[] {
  const present = new Set<string>(taskFolder.repositories.map((repo: TaskFolderRepository) => repo.repositoryPath));
  const result: PinnedThreadRepository[] = [];
  for (const folder of folders) {
    if (folder.state !== 'git' || folder.path === taskFolder.projectRoot || present.has(folder.path)) continue;
    result.push({ repositoryPath: folder.path, name: folder.name });
  }
  return result;
}

export function worktreeRepositoryChoices(
  folders: WorkspaceFolder[],
  projectRoot: string
): WorktreeRepositoryChoice[] {
  const result: WorktreeRepositoryChoice[] = [];
  for (const folder of folders) {
    if (folder.state !== 'git') continue;
    const relative = relativeFolderPath(projectRoot, folder.path);
    const choice: WorktreeRepositoryChoice = { repositoryPath: folder.path, name: folder.name };
    if (relative !== undefined && relative !== '' && isRelativePathInsideFolder(relative)) {
      choice.relativePath = relative;
    }
    if (folder.hasCommits !== undefined) choice.hasCommits = folder.hasCommits;
    if (folder.baseBranch !== undefined) choice.baseBranch = folder.baseBranch;
    result.push(choice);
  }
  return result;
}

export function resolveWorktreeRepositorySelection(
  choices: WorktreeRepositoryChoice[] | null,
  chosen: string[] | undefined
): WorktreeRepositorySelection {
  if (choices === null) {
    const selected = chosen !== undefined ? chosen.slice() : [];
    const result: WorktreeRepositorySelection = { selected, label: '关联仓库', needsChoice: false };
    if (chosen !== undefined) {
      result.strategyRepositories = chosen.map((path: string): WorktreeRepositoryPath => ({ path }));
    }
    return result;
  }
  const takesAllByDefault = choices.length <= TASK_FOLDER_DEFAULT_REPOSITORIES_MAX;
  const wanted = chosen === undefined ? null : new Set<string>(chosen);
  const selected: string[] = [];
  for (const choice of choices) {
    if (wanted === null ? takesAllByDefault : wanted.has(choice.repositoryPath)) {
      selected.push(choice.repositoryPath);
    }
  }
  const needsChoice = chosen === undefined && !takesAllByDefault;
  let label: string;
  if (needsChoice) label = '选择仓库';
  else if (selected.length === 0) label = '不创建仓库工作树';
  else if (selected.length !== 1 && selected.length === choices.length) label = '全部仓库（' + selected.length + '）';
  else label = selected.length + ' 个仓库';
  const result: WorktreeRepositorySelection = { selected, label, needsChoice };
  if (chosen !== undefined) {
    result.strategyRepositories = selected.map((path: string): WorktreeRepositoryPath => ({ path }));
  }
  return result;
}

export function filterPathsToRepositoryFolder<T>(
  items: T[],
  pathOf: (item: T) => string,
  folder: string,
  folders: string[]
): T[] {
  return items.filter((item: T): boolean => {
    const filePath = pathOf(item);
    let owner = '';
    for (const candidate of folders) {
      if (candidate.length > owner.length && filePath.startsWith(candidate + '/')) {
        owner = candidate;
      }
    }
    return owner === folder;
  });
}

function cloneTaskFolderRepository(repo: TaskFolderRepository): TaskFolderRepository {
  const copy: TaskFolderRepository = {
    repositoryPath: repo.repositoryPath,
    worktreePath: repo.worktreePath,
    name: repo.name
  };
  if (repo.hasCommits !== undefined) copy.hasCommits = repo.hasCommits;
  if (repo.baseBranch !== undefined) copy.baseBranch = repo.baseBranch;
  return copy;
}

/**
 * Deduplicates task folder repositories by `repositoryPath` while preserving first-seen order
 * and updating metadata from newer entries.
 */
export function normalizeTaskFolderRepositories(
  repositories: TaskFolderRepository[]
): TaskFolderRepository[] {
  const order: string[] = [];
  const byPath = new Map<string, TaskFolderRepository>();
  for (const repo of repositories) {
    const repositoryPath = safeFolderPath(repo.repositoryPath);
    const worktreePath = safeFolderPath(repo.worktreePath);
    const name = safeFolderName(repo.name, repositoryPath);
    if (!repositoryPath || !worktreePath || !name) continue;
    const normalized: TaskFolderRepository = { repositoryPath, worktreePath, name };
    if (typeof repo.hasCommits === 'boolean') normalized.hasCommits = repo.hasCommits;
    if (repo.baseBranch !== undefined) normalized.baseBranch = repo.baseBranch;
    if (!byPath.has(repositoryPath)) order.push(repositoryPath);
    byPath.set(repositoryPath, normalized);
  }
  const result: TaskFolderRepository[] = [];
  for (const key of order) {
    const entry = byPath.get(key);
    if (entry !== undefined) result.push(entry);
  }
  return result;
}

/**
 * Merges a refreshed task folder with the existing one so late-added repositories are appended
 * cleanly without reshuffling existing repositories or dropping metadata.
 */
export function mergeTaskFolderRepositories(
  current: TaskFolder | undefined,
  incoming: TaskFolder | undefined
): TaskFolder | undefined {
  if (incoming === undefined) return undefined;
  const incomingRepos = normalizeTaskFolderRepositories(incoming.repositories);
  if (
    current === undefined ||
    current.root !== incoming.root ||
    current.projectId !== incoming.projectId
  ) {
    return {
      root: incoming.root,
      projectId: incoming.projectId,
      projectRoot: incoming.projectRoot,
      anchor: incoming.anchor,
      projectPath: incoming.projectPath,
      projectIsWorktree: incoming.projectIsWorktree,
      repositories: incomingRepos
    };
  }
  const incomingByPath = new Map<string, TaskFolderRepository>();
  for (const repo of incomingRepos) incomingByPath.set(repo.repositoryPath, repo);
  const merged: TaskFolderRepository[] = [];
  const seen = new Set<string>();
  for (const existing of current.repositories) {
    const updated = incomingByPath.get(existing.repositoryPath);
    if (updated === undefined || seen.has(updated.repositoryPath)) continue;
    seen.add(updated.repositoryPath);
    const combined = cloneTaskFolderRepository(updated);
    if (combined.hasCommits === undefined && existing.hasCommits !== undefined) {
      combined.hasCommits = existing.hasCommits;
    }
    if (combined.baseBranch === undefined && existing.baseBranch !== undefined) {
      combined.baseBranch = existing.baseBranch;
    }
    merged.push(combined);
  }
  for (const repo of incomingRepos) {
    if (seen.has(repo.repositoryPath)) continue;
    seen.add(repo.repositoryPath);
    merged.push(cloneTaskFolderRepository(repo));
  }
  return {
    root: incoming.root,
    projectId: incoming.projectId,
    projectRoot: incoming.projectRoot,
    anchor: incoming.anchor,
    projectPath: incoming.projectPath,
    projectIsWorktree: incoming.projectIsWorktree,
    repositories: merged
  };
}

export function appendTaskFolderRepository(
  taskFolder: TaskFolder,
  repository: TaskFolderRepository
): TaskFolder {
  const nextRepos = normalizeTaskFolderRepositories(taskFolder.repositories.concat([repository]));
  return {
    root: taskFolder.root,
    projectId: taskFolder.projectId,
    projectRoot: taskFolder.projectRoot,
    anchor: taskFolder.anchor,
    projectPath: taskFolder.projectPath,
    projectIsWorktree: taskFolder.projectIsWorktree,
    repositories: nextRepos
  };
}

export function lateAddedTaskFolderRepositories(
  previous: TaskFolder | undefined,
  next: TaskFolder | undefined
): TaskFolderRepository[] {
  if (next === undefined) return [];
  const existing = new Set<string>(
    previous !== undefined
      ? previous.repositories.map((repo: TaskFolderRepository) => repo.repositoryPath)
      : []
  );
  const added: TaskFolderRepository[] = [];
  for (const repo of normalizeTaskFolderRepositories(next.repositories)) {
    if (!existing.has(repo.repositoryPath)) added.push(repo);
  }
  return added;
}

export function mergeWorkspaceFolders(
  current: WorkspaceFolder[],
  incoming: WorkspaceFolder[]
): WorkspaceFolder[] {
  const byPath = new Map<string, WorkspaceFolder>();
  const order: string[] = [];
  for (const folder of current) {
    if (!safeFolderPath(folder.path)) continue;
    if (!byPath.has(folder.path)) order.push(folder.path);
    byPath.set(folder.path, folder);
  }
  const incomingPaths = new Set<string>();
  for (const folder of incoming) {
    if (!safeFolderPath(folder.path)) continue;
    incomingPaths.add(folder.path);
    if (!byPath.has(folder.path)) order.push(folder.path);
    byPath.set(folder.path, folder);
  }
  const result: WorkspaceFolder[] = [];
  for (const folderPath of order) {
    if (!incomingPaths.has(folderPath)) continue;
    const item = byPath.get(folderPath);
    if (item !== undefined) result.push(item);
  }
  return result;
}

/**
 * Computes all repository sections (including hidden and tracked Git repositories)
 * for repo switcher rendering and active-selection reconciliation.
 */
export function allThreadRepositorySections(
  changed: ThreadRepositoryScope[],
  pinned: PinnedThreadRepository[],
  threadCwd: string,
  taskFolder: TaskFolder | undefined,
  reachesTracked: boolean = true,
  folders?: WorkspaceFolder[]
): ThreadRepositorySection[] {
  const full = threadRepositorySections(changed, pinned, threadCwd, true, taskFolder, reachesTracked);
  const combined = full.visible.slice();
  if (taskFolder === undefined && reachesTracked && folders !== undefined) {
    const seen = new Set<string>(combined.map((section: ThreadRepositorySection) => section.key));
    if (threadCwd) seen.add(threadCwd);
    const gitRepos = threadGitRepositories(changed, undefined, folders, threadCwd);
    for (const repo of gitRepos) {
      if (seen.has(repo.repositoryPath)) continue;
      seen.add(repo.repositoryPath);
      const section: ThreadRepositorySection = {
        key: repo.repositoryPath,
        name: repo.name,
        cwd: repo.cwd,
        origin: 'tracked'
      };
      if (repo.hasCommits !== undefined) section.hasCommits = repo.hasCommits;
      if (repo.baseBranch !== undefined) section.baseBranch = repo.baseBranch;
      combined.push(section);
    }
  }
  return combined;
}

/**
 * Reconciles the currently selected repository against the updated section list so newly
 * discovered or late-added repositories never drop an active selection.
 */
export function reconcileActiveRepository(
  active: ThreadRepositorySection | undefined,
  sections: ThreadRepositorySection[]
): ThreadRepositorySection | undefined {
  if (active === undefined) return undefined;
  const byKey = sections.find((section: ThreadRepositorySection) => section.key === active.key);
  if (byKey !== undefined) return byKey;
  const byCwd = sections.find((section: ThreadRepositorySection) => section.cwd === active.cwd);
  if (byCwd !== undefined) return byCwd;
  return undefined;
}

function safeAttemptId(value: Object | undefined | null): string {
  if (typeof value !== 'string') return '';
  if (/[\u0000-\u001f\u007f]/.test(value)) return '';
  return value.trim();
}

export function extractWorktreeSetupAttemptId(value: Object | undefined | null): string {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return '';
  }
  const row = value as Record<string, Object>;
  return safeAttemptId(row.attemptId);
}

function safeSetupSequence(value: Object | undefined | null): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return undefined;
  return value;
}

export function parseWorktreeSetupEvent(
  value: Object | undefined | null
): WorktreeSetupEventView | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  const phase = optionalStr(row.phase);
  const attemptId = safeAttemptId(row.attemptId);
  const threadId = optionalStr(row.threadId);
  const branch = typeof row.branch === 'string' && !/[\u0000-\u001f\u007f]/.test(row.branch)
    ? row.branch.trim() : '';
  const worktreePath = safeFolderPath(row.worktreePath);
  const error = typeof row.error === 'string' ? row.error.trim() : '';
  const seq = safeSetupSequence(row.sequence);
  if (!phase && !attemptId && !branch && !worktreePath && !error && seq === undefined) return undefined;
  const parsed: WorktreeSetupEventView = {
    attemptId,
    threadId,
    phase,
    branch,
    worktreePath,
    error
  };
  const baseBranch = optionalBaseBranch(row);
  if (baseBranch !== undefined) parsed.baseBranch = baseBranch;
  if (typeof row.hasCommits === 'boolean') parsed.hasCommits = row.hasCommits;
  if (seq !== undefined) parsed.sequence = seq;
  return parsed;
}

/**
 * Matches a worktree setup event/result strictly by `attemptId` (and optionally `threadId`)
 * so stale setup attempt events never overwrite a newer worktree setup run.
 */
export function worktreeSetupAttemptMatches(
  event: Object | WorktreeSetupEventView | undefined | null,
  expectedAttemptId: string | null | undefined,
  expectedThreadId?: string
): boolean {
  const expectedAttempt = safeAttemptId(expectedAttemptId);
  if (!expectedAttempt) return false;
  if (event === undefined || event === null || typeof event !== 'object' || Array.isArray(event)) {
    return false;
  }
  const row = event as Record<string, Object>;
  const eventThreadId = optionalStr(row.threadId);
  const wantedThreadId = expectedThreadId ? expectedThreadId.trim() : '';
  if (wantedThreadId && eventThreadId && eventThreadId !== wantedThreadId) {
    return false;
  }
  const eventAttemptId = safeAttemptId(row.attemptId);
  return eventAttemptId.length > 0 && eventAttemptId === expectedAttempt;
}

export function beginWorktreeSetupAttempt(
  threadId: string,
  attemptId: string
): WorktreeSetupMatchState {
  return {
    threadId: threadId.trim(),
    activeAttemptId: safeAttemptId(attemptId),
    latest: undefined
  };
}

export function acceptWorktreeSetupEvent(
  state: WorktreeSetupMatchState,
  rawEvent: Object
): WorktreeSetupMatchState {
  const parsed = parseWorktreeSetupEvent(rawEvent);
  if (parsed === undefined) return state;
  if (state.threadId && parsed.threadId && parsed.threadId !== state.threadId) {
    return state;
  }
  if (state.activeAttemptId) {
    if (!worktreeSetupAttemptMatches(parsed, state.activeAttemptId, state.threadId)) {
      return state;
    }
    return {
      threadId: state.threadId || parsed.threadId,
      activeAttemptId: state.activeAttemptId,
      latest: parsed
    };
  }
  return {
    threadId: state.threadId || parsed.threadId,
    activeAttemptId: parsed.attemptId,
    latest: parsed
  };
}

/**
 * Applies upstream `WorktreeSetupSnapshot` ordering semantics:
 * - Rejects snapshots belonging to a different thread or a retired/mismatched `attemptId`.
 * - Within the same attempt (and while not released by a server `null` drop), prevents
 *   sequence regression (`incoming.sequence < current.sequence`).
 * - A `null` drop clears stale `running` snapshots while releasing terminal (`done`/`failed`)
 *   snapshots so a subsequent new attempt (whose sequence restarts at 0) is accepted cleanly.
 */
export function evaluateWorktreeSetupSnapshot(
  current: Record<string, Object> | undefined,
  currentReleased: boolean,
  incoming: Object | null | undefined,
  expectedThreadId: string,
  pinnedAttemptId: string = '',
  retiredAttemptIds?: Set<string>
): WorktreeSetupSnapshotDecision {
  const currentAttemptId = current !== undefined ? extractWorktreeSetupAttemptId(current) : '';
  const wantedThreadId = expectedThreadId.trim();
  const pinnedAttempt = safeAttemptId(pinnedAttemptId);

  if (incoming === undefined || incoming === null || typeof incoming !== 'object' || Array.isArray(incoming)) {
    if (current === undefined) {
      return { accept: false, snapshot: undefined, attemptId: '', released: false };
    }
    const currentPhase = optionalStr(current.phase);
    if (currentPhase === 'running') {
      if (currentAttemptId && retiredAttemptIds !== undefined) retiredAttemptIds.add(currentAttemptId);
      return { accept: true, snapshot: undefined, attemptId: '', released: false };
    }
    if (currentReleased) {
      return { accept: false, snapshot: current, attemptId: currentAttemptId, released: true };
    }
    return { accept: true, snapshot: current, attemptId: currentAttemptId, released: true };
  }

  const row = incoming as Record<string, Object>;
  const incomingThreadId = optionalStr(row.threadId);
  if (wantedThreadId && incomingThreadId && incomingThreadId !== wantedThreadId) {
    return { accept: false, snapshot: current, attemptId: currentAttemptId, released: currentReleased };
  }

  const incomingAttemptId = safeAttemptId(row.attemptId);
  if (pinnedAttempt) {
    if (!worktreeSetupAttemptMatches(row, pinnedAttempt, wantedThreadId)) {
      return { accept: false, snapshot: current, attemptId: currentAttemptId, released: currentReleased };
    }
  }

  if (incomingAttemptId && retiredAttemptIds !== undefined && retiredAttemptIds.has(incomingAttemptId)) {
    return { accept: false, snapshot: current, attemptId: currentAttemptId, released: currentReleased };
  }

  const incomingSeq = safeSetupSequence(row.sequence);
  const currentSeq = current !== undefined ? safeSetupSequence(current.sequence) : undefined;

  if (current !== undefined && !currentReleased) {
    const sameAttempt = currentAttemptId === incomingAttemptId;
    if (sameAttempt && currentSeq !== undefined && incomingSeq !== undefined && incomingSeq < currentSeq) {
      return { accept: false, snapshot: current, attemptId: currentAttemptId, released: false };
    }
    if (!sameAttempt && currentAttemptId && incomingAttemptId && retiredAttemptIds !== undefined) {
      retiredAttemptIds.add(currentAttemptId);
    }
  } else if (current !== undefined && currentReleased) {
    if (currentAttemptId && incomingAttemptId && currentAttemptId !== incomingAttemptId && retiredAttemptIds !== undefined) {
      retiredAttemptIds.add(currentAttemptId);
    }
  }

  return {
    accept: true,
    snapshot: row,
    attemptId: incomingAttemptId || currentAttemptId,
    released: false
  };
}
