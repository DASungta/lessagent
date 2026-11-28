import { optionalRecord, record } from './Wire';

export const BRANCH_NAMING_MODES: string[] = ['static', 'semantic', 'custom'];

export interface WorktreeDefaults {
  environmentId: string;
  remote: boolean;
  submodules: string;
  remoteLocked: boolean;
  submodulesLocked: boolean;
  managedBy: string;
  branchNamingMode: string | undefined;
  branchNamePrefix: string | undefined;
  branchNameInstructions: string | undefined;
  lockedPaths: string[];
}
export interface WorktreeSettingsConnection {
  ready: boolean;
  canScope(scope: string): boolean | undefined;
  rpcRequest(method: string, payload: Object, timeoutMs?: number, fatalTimeout?: boolean): Promise<Object>;
}

export function worktreeDefaults(config: Object, expectedEnvironment: string): WorktreeDefaults {
  const root = record(config);
  const environment = record(root.environment);
  if (!expectedEnvironment || environment.environmentId !== expectedEnvironment) throw new Error('环境身份变化，请重新打开设置');
  const settings = record(root.settings);
  if (typeof settings.newWorktreesStartFromOrigin !== 'boolean') throw new Error('服务端未提供工作树默认设置');
  const modules = settings.worktreeSubmodules;
  if (modules !== null && modules !== 'recursive' && modules !== 'top-level' && modules !== 'none') {
    throw new Error('服务端子模块设置尚不受此客户端支持');
  }
  const managed = root.managedPolicy ? record(root.managedPolicy) : {} as Record<string, Object>;
  const locked = Array.isArray(managed.lockedSettings)
    ? (managed.lockedSettings as Object[]).filter(item => typeof item === 'string') as string[] : [];
  const mode = settings.branchNamingMode;
  return {
    environmentId: expectedEnvironment, remote: settings.newWorktreesStartFromOrigin,
    submodules: modules === null ? 'inherit' : modules as string,
    remoteLocked: worktreeSettingLocked(locked, 'newWorktreesStartFromOrigin'),
    submodulesLocked: worktreeSettingLocked(locked, 'worktreeSubmodules'),
    branchNamingMode: typeof mode === 'string' && BRANCH_NAMING_MODES.includes(mode) ? mode : undefined,
    branchNamePrefix: typeof settings.branchNamePrefix === 'string' ? settings.branchNamePrefix : undefined,
    branchNameInstructions: typeof settings.branchNameInstructions === 'string' ? settings.branchNameInstructions : undefined,
    lockedPaths: locked,
    managedBy: typeof managed.organization === 'string' ? managed.organization : '组织'
  };
}

export function worktreeSettingLocked(paths: string[], key: string): boolean {
  return paths.some(path => path === key || path.startsWith(key + '.') || key.startsWith(path + '.'));
}
export function worktreeValue(current: WorktreeDefaults, key: string): string | undefined {
  if (key === 'newWorktreesStartFromOrigin') return String(current.remote);
  if (key === 'worktreeSubmodules') return current.submodules;
  if (key === 'branchNamingMode') return current.branchNamingMode;
  if (key === 'branchNamePrefix') return current.branchNamingMode === 'static' ? current.branchNamePrefix : undefined;
  if (key === 'branchNameInstructions') return current.branchNamingMode === 'custom' ? current.branchNameInstructions : undefined;
  return undefined;
}

export function worktreePatch(current: WorktreeDefaults, key: string, value: string): Object {
  if (key === 'newWorktreesStartFromOrigin') {
    if (current.remoteLocked) throw new Error('此设置由组织管理');
    if (value !== 'true' && value !== 'false') throw new Error('工作树起点无效');
    return { newWorktreesStartFromOrigin: value === 'true' };
  }
  if (key === 'worktreeSubmodules') {
    if (current.submodulesLocked) throw new Error('此设置由组织管理');
    if (!['inherit', 'recursive', 'top-level', 'none'].includes(value)) throw new Error('子模块选项无效');
    return { worktreeSubmodules: value === 'inherit' ? null : value };
  }
  if (worktreeSettingLocked(current.lockedPaths, key)) throw new Error('此设置由组织管理');
  if (worktreeValue(current, key) !== undefined) {
    if (key === 'branchNamingMode' && BRANCH_NAMING_MODES.includes(value)) return { branchNamingMode: value };
    if (key === 'branchNamePrefix') return { branchNamePrefix: value.trim() };
    if (key === 'branchNameInstructions') return { branchNameInstructions: value.trim() };
  }
  throw new Error('不支持此设置项');
}

export async function readWorktreeDefaults(connection: WorktreeSettingsConnection, expectedEnvironment: string): Promise<WorktreeDefaults> {
  if (!connection.ready) throw new Error('环境未连接');
  const config = await connection.rpcRequest('server.getConfig', {}, 15000, false);
  if (!connection.ready) throw new Error('环境已断开');
  return worktreeDefaults(config, expectedEnvironment);
}

function hasWriteScope(connection: WorktreeSettingsConnection, key: string): boolean {
  const scope = connection.canScope('settings:write');
  if (key === 'newWorktreesStartFromOrigin' || key === 'worktreeSubmodules') return scope !== false;
  return scope === true;
}

export async function writeWorktreeDefault(connection: WorktreeSettingsConnection,
  expectedEnvironment: string, key: string, value: string, stillSelected: () => boolean = () => true): Promise<WorktreeDefaults> {
  if (!hasWriteScope(connection, key)) throw new Error('此连接没有修改设置的权限');
  // Re-read policy and identity immediately before writing; never replay a failed mutation.
  const current = await readWorktreeDefaults(connection, expectedEnvironment);
  if (!hasWriteScope(connection, key) || !stillSelected()) throw new Error('修改的环境或权限已变化');
  const patch = worktreePatch(current, key, value);
  await connection.rpcRequest('server.updateSettings', { patch }, 15000, false);
  const result = await readWorktreeDefaults(connection, expectedEnvironment);
  const expected = key === 'branchNamePrefix' || key === 'branchNameInstructions' ? value.trim() : value;
  if (worktreeValue(result, key) !== expected) {
    throw new Error('回读结果与修改不一致，请刷新核对');
  }
  return result;
}

export interface WorktreeLayoutPolicy {
  allowed: boolean;
  organization: string;
}

export interface WorktreeLayoutCommandView {
  kind: string;
  command: string;
  approved: boolean;
}

const WORKTREE_LAYOUT_APPROVAL_MESSAGE =
  '此项目在 t3.json 中配置了尚未批准的工作树布局命令。请在 T3 Code 桌面端或网页端的项目设置（工作树布局）中审阅并批准后再创建工作树，或改用当前工作区启动。';
const WORKTREE_LAYOUT_PERMISSION_MESSAGE =
  '当前连接或权限模式无权运行该项目的工作树布局命令（t3.json），请在桌面端/网页端调整权限或改用当前工作区启动。';
const WORKTREE_LAYOUT_CHANGED_MESSAGE =
  '项目工作树布局命令在等待期间发生了变更，请确认后重试。';

export function worktreeLayoutPolicy(config: Object | undefined): WorktreeLayoutPolicy {
  const root = optionalRecord(config);
  const managed = optionalRecord(root ? root.managedPolicy : undefined);
  const limits = optionalRecord(managed ? managed.limits : undefined);
  const allowed = limits ? limits.worktreeLayoutCommands !== false : true;
  const org = managed && typeof managed.organization === 'string' ? managed.organization.trim() : '';
  return { allowed, organization: org || '组织' };
}

function worktreeLayoutPolicyMessage(config: Object | undefined): string {
  const policy = worktreeLayoutPolicy(config);
  return policy.organization +
    ' 的组织策略已禁用项目工作树布局命令（t3.json worktreeLayout）。请改用当前工作区启动，或联系管理员调整策略。';
}

export function parseWorktreeLayoutCommands(value: Object | undefined): WorktreeLayoutCommandView[] {
  const root = optionalRecord(value);
  if (!root || !Array.isArray(root.commands)) return [];
  const result: WorktreeLayoutCommandView[] = [];
  for (const entry of root.commands as Object[]) {
    const row = optionalRecord(entry);
    if (!row) continue;
    const command = typeof row.command === 'string' ? row.command.trim() : '';
    if (!command) continue;
    const kind = typeof row.kind === 'string' ? row.kind.trim() : '';
    result.push({
      kind: kind || 'command',
      command,
      approved: row.approved === true
    });
  }
  return result;
}

export function worktreeLayoutBlockMessage(commands: WorktreeLayoutCommandView[], config: Object | undefined): string {
  const createCommands = commands.filter((cmd: WorktreeLayoutCommandView) => cmd.kind === 'create');
  if (createCommands.length === 0) return '';
  if (!worktreeLayoutPolicy(config).allowed) {
    return worktreeLayoutPolicyMessage(config);
  }
  if (createCommands.some((command: WorktreeLayoutCommandView) => !command.approved)) {
    return WORKTREE_LAYOUT_APPROVAL_MESSAGE;
  }
  return '';
}

export function formatWorktreeLayoutError(rawError: string, config?: Object): string {
  const message = (rawError || '').trim();
  if (!message) return '';
  const lower = message.toLowerCase();
  if (!lower.includes('worktreelayout') && !lower.includes('t3.json') && !lower.includes('worktree layout')) {
    return '';
  }
  if (lower.includes('policy does not allow')) {
    return worktreeLayoutPolicyMessage(config);
  }
  if (lower.includes('nobody has approved')) {
    return WORKTREE_LAYOUT_APPROVAL_MESSAGE;
  }
  if (lower.includes('not permitted to run') || lower.includes('full access')) {
    return WORKTREE_LAYOUT_PERMISSION_MESSAGE;
  }
  if (lower.includes('changed while')) {
    return WORKTREE_LAYOUT_CHANGED_MESSAGE;
  }
  return '';
}
