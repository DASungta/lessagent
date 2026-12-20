import { optionalRecord, record } from './Wire';
import { isAuthMcpClientAccess, peerLinkMcpScopes } from './Capabilities';

// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/clientRpcPermissions.ts
// - packages/contracts/src/settings.ts
// - packages/contracts/src/settingsSecretValue.ts
// - packages/contracts/src/secretReference.ts
// - apps/server/src/auth/RpcAuthorization.ts

const SCOPE_ORCHESTRATION_READ = 'orchestration:read';
const SCOPE_ORCHESTRATION_OPERATE = 'orchestration:operate';
const SCOPE_SETTINGS_WRITE = 'settings:write';
const SCOPE_PROVIDERS_MANAGE = 'providers:manage';
const SCOPE_ENVIRONMENT_MAINTAIN = 'environment:maintain';
const SCOPE_PREVIEW_OPERATE = 'preview:operate';
const SCOPE_DIAGNOSTICS_READ = 'diagnostics:read';
const SCOPE_TERMINAL_OPERATE = 'terminal:operate';
const SCOPE_SOURCE_CONTROL_WRITE = 'source-control:write';
const SCOPE_FILESYSTEM_READ = 'filesystem:read';
const SCOPE_FILESYSTEM_WRITE = 'filesystem:write';
const SCOPE_ACCESS_WRITE = 'access:write';

const SECRET_PROVIDER_SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const SECRET_REFERENCE_PATH_PATTERN = /^[^\r\n]+$/;

export const CLIENT_GUARDED_RPC_SCOPES: Record<string, string> = {
  // Upstream CLIENT_GUARDED_RPC_SCOPES (packages/contracts/src/clientRpcPermissions.ts)
  'provider.auth.removeMethod': SCOPE_PROVIDERS_MANAGE,
  'provider.mcpSignIn.start': SCOPE_PROVIDERS_MANAGE,
  'mcpGateway.signIn.start': SCOPE_PROVIDERS_MANAGE,
  'mcpGateway.signIn.complete': SCOPE_PROVIDERS_MANAGE,
  'mcpGateway.signOut': SCOPE_PROVIDERS_MANAGE,
  'provider.mcpSignIn.complete': SCOPE_PROVIDERS_MANAGE,
  'preview.close': SCOPE_PREVIEW_OPERATE,
  'preview.stopLocalServer': SCOPE_TERMINAL_OPERATE,
  'server.runStorageCleanup': SCOPE_SETTINGS_WRITE,
  'server.reclaimDatabaseSpace': SCOPE_ENVIRONMENT_MAINTAIN,
  'server.checkOtlpEndpoint': SCOPE_SETTINGS_WRITE,
  'server.checkSecretSource': SCOPE_SETTINGS_WRITE,
  'secrets.storePasted': SCOPE_ORCHESTRATION_OPERATE,
  'server.listTextGeneratorModels': SCOPE_SETTINGS_WRITE,
  'server.refreshProviders': SCOPE_ORCHESTRATION_READ,
  'pullRequests.runAction': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.update': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.comment': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.updateComment': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.submitReview': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.replyToThread': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.setThreadResolution': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.setReaction': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.setFilesViewed': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.requestReviewers': SCOPE_SOURCE_CONTROL_WRITE,
  'pullRequests.setLabels': SCOPE_SOURCE_CONTROL_WRITE,
  'issues.create': SCOPE_SOURCE_CONTROL_WRITE,
  'issues.comment': SCOPE_SOURCE_CONTROL_WRITE,
  'issues.update': SCOPE_SOURCE_CONTROL_WRITE,
  'issues.setState': SCOPE_SOURCE_CONTROL_WRITE,
  'issues.react': SCOPE_SOURCE_CONTROL_WRITE,
  'issueTrackers.connect': SCOPE_SETTINGS_WRITE,
  'issueTrackers.bindProject': SCOPE_SETTINGS_WRITE,
  'pullRequests.generateReviewGuide': SCOPE_ORCHESTRATION_OPERATE,
  'projects.createFromThread': SCOPE_ORCHESTRATION_OPERATE,
  'threads.moveWorkspace': SCOPE_ORCHESTRATION_OPERATE,
  'sourceControl.cloneRepository': SCOPE_SOURCE_CONTROL_WRITE,
  'sourceControl.publishRepository': SCOPE_SOURCE_CONTROL_WRITE,
  'sourceControl.star': SCOPE_SOURCE_CONTROL_WRITE,
  'sourceControl.signInStart': SCOPE_SETTINGS_WRITE,
  'sourceControl.signInWait': SCOPE_SETTINGS_WRITE,
  'sourceControl.signInCancel': SCOPE_SETTINGS_WRITE,
  'projectClone.start': SCOPE_SOURCE_CONTROL_WRITE,
  'projectClone.cancel': SCOPE_SOURCE_CONTROL_WRITE,
  'projectClone.retry': SCOPE_SOURCE_CONTROL_WRITE,
  'vcs.pull': SCOPE_SOURCE_CONTROL_WRITE,
  'git.runStackedAction': SCOPE_SOURCE_CONTROL_WRITE,
  'git.preparePullRequestThread': SCOPE_SOURCE_CONTROL_WRITE,
  'vcs.createWorktree': SCOPE_SOURCE_CONTROL_WRITE,
  'vcs.removeWorktree': SCOPE_SOURCE_CONTROL_WRITE,
  'workspace.addTaskFolderRepository': SCOPE_SOURCE_CONTROL_WRITE,
  'workspace.approveLayoutCommands': SCOPE_TERMINAL_OPERATE,
  'vcs.createRef': SCOPE_SOURCE_CONTROL_WRITE,
  'vcs.switchRef': SCOPE_SOURCE_CONTROL_WRITE,
  'vcs.init': SCOPE_SOURCE_CONTROL_WRITE,
  'server.prepareTriage': SCOPE_ORCHESTRATION_OPERATE,
  'scheduledTasks.upsert': SCOPE_ORCHESTRATION_OPERATE,
  'scheduledTasks.setEnabled': SCOPE_ORCHESTRATION_OPERATE,
  'scheduledTasks.delete': SCOPE_ORCHESTRATION_OPERATE,
  'homeWidgets.delete': SCOPE_ORCHESTRATION_OPERATE,
  'homeWidgets.applyEdits': SCOPE_ORCHESTRATION_OPERATE,
  'scheduledTasks.runNow': SCOPE_ORCHESTRATION_OPERATE,
  'scheduledTasks.rotateWebhookToken': SCOPE_ORCHESTRATION_OPERATE,
  'orchestration.stopWorkflow': SCOPE_ORCHESTRATION_OPERATE,
  'workflows.answer': SCOPE_ORCHESTRATION_OPERATE,
  'workflows.resume': SCOPE_ORCHESTRATION_OPERATE,
  'workflows.cancel': SCOPE_ORCHESTRATION_OPERATE,
  'workflows.saveDefinition': SCOPE_TERMINAL_OPERATE,
  'workflows.deleteDefinition': SCOPE_TERMINAL_OPERATE,
  'orchestration.forceStopThread': SCOPE_ORCHESTRATION_OPERATE,
  'guestShare.create': SCOPE_ACCESS_WRITE,
  'peerLinks.link': SCOPE_ACCESS_WRITE,
  'peerLinks.unlink': SCOPE_ACCESS_WRITE,
  'peerLinks.answerRequest': SCOPE_ACCESS_WRITE,
  'peerLinks.pairClient': SCOPE_ACCESS_WRITE,
  'peerLinks.pairLink': SCOPE_ACCESS_WRITE,
  'threadHandoff.start': SCOPE_ORCHESTRATION_OPERATE,
  'threadHandoff.cancel': SCOPE_ORCHESTRATION_OPERATE,
  'threadHandoff.adopt': SCOPE_ORCHESTRATION_OPERATE,
  'agentFeedback.answerRequest': SCOPE_ORCHESTRATION_OPERATE,

  // Additional server-authorized RPCs enforced on client (apps/server/src/auth/RpcAuthorization.ts)
  'projects.writeFile': SCOPE_FILESYSTEM_WRITE,
  'tools.agentMcpServers': SCOPE_PROVIDERS_MANAGE,
  'secrets.answerRequest': SCOPE_ORCHESTRATION_OPERATE,
  'server.updateSettings': SCOPE_SETTINGS_WRITE,
  'projects.mutate': SCOPE_ORCHESTRATION_OPERATE,
  'server.retryResourceTelemetry': SCOPE_DIAGNOSTICS_READ,
  'assets.createUrl': SCOPE_ORCHESTRATION_READ,
  'device.simlockIdentity': SCOPE_SETTINGS_WRITE,
  'device.easAccount': SCOPE_SETTINGS_WRITE,
  'device.configure': SCOPE_SETTINGS_WRITE,
  'device.testHost': SCOPE_SETTINGS_WRITE,
  'orchestration.dispatchCommand': SCOPE_ORCHESTRATION_OPERATE,
  'orchestration.launchThread': SCOPE_ORCHESTRATION_OPERATE
};

function dedupeScopes(scopes: string[]): string[] {
  const result: string[] = [];
  for (const scope of scopes) {
    if (scope && !result.includes(scope)) {
      result.push(scope);
    }
  }
  return result;
}

function isSecretReferenceObject(row: Record<string, Object>): boolean {
  if (typeof row.provider !== 'string' || typeof row.reference !== 'string') {
    return false;
  }
  const provider = row.provider.trim();
  const reference = row.reference.trim();
  if (!provider || provider.length > 64 || !SECRET_PROVIDER_SLUG_PATTERN.test(provider)) {
    return false;
  }
  if (!reference || reference.length > 1024 || !SECRET_REFERENCE_PATH_PATTERN.test(reference)) {
    return false;
  }
  return true;
}

function containsSecretReferenceVisited(value: Object | undefined, visited: Set<Object>): boolean {
  if (value === undefined || value === null || typeof value !== 'object') {
    return false;
  }
  if (visited.has(value)) {
    return false;
  }
  visited.add(value);
  if (Array.isArray(value)) {
    for (const item of value as Object[]) {
      if (containsSecretReferenceVisited(item, visited)) {
        return true;
      }
    }
    return false;
  }
  const row = value as Record<string, Object>;
  if (isSecretReferenceObject(row)) {
    return true;
  }
  for (const key of Object.keys(row)) {
    if (containsSecretReferenceVisited(row[key], visited)) {
      return true;
    }
  }
  return false;
}

export function containsSecretReference(value: Object | undefined): boolean {
  return containsSecretReferenceVisited(value, new Set<Object>());
}

export function carriesProjectScripts(patch: Record<string, Object>): boolean {
  if (patch.defaultProjectScripts !== undefined) {
    return true;
  }
  const scriptOverrides = optionalRecord(patch.projectScriptOverrides);
  if (scriptOverrides !== undefined) {
    for (const projectId of Object.keys(scriptOverrides)) {
      const scripts = scriptOverrides[projectId];
      if (scripts !== null && scripts !== undefined) {
        return true;
      }
    }
  }
  const projectOverrides = optionalRecord(patch.projectSettingsOverrides);
  if (projectOverrides !== undefined) {
    for (const projectId of Object.keys(projectOverrides)) {
      const overrides = optionalRecord(projectOverrides[projectId]);
      if (overrides !== undefined && overrides.defaultProjectScripts !== undefined) {
        return true;
      }
    }
  }
  return false;
}

function hasNullEntry(map: Record<string, Object> | undefined): boolean {
  if (map === undefined) return false;
  for (const key of Object.keys(map)) {
    if (map[key] === null) {
      return true;
    }
  }
  return false;
}

function hasProjectOwnMcpServer(patch: Record<string, Object>): boolean {
  const projectOverrides = optionalRecord(patch.projectSettingsOverrides);
  if (projectOverrides === undefined) return false;
  for (const projectId of Object.keys(projectOverrides)) {
    const entry = optionalRecord(projectOverrides[projectId]);
    const mcpServers = optionalRecord(entry !== undefined ? entry.mcpServers : undefined);
    if (mcpServers === undefined) continue;
    for (const name of Object.keys(mcpServers)) {
      const server = optionalRecord(mcpServers[name]);
      if (server !== undefined && server.transport !== undefined) {
        return true;
      }
    }
  }
  return false;
}

export function requiredScopesForServerSettingsPatch(patch: Record<string, Object>): string[] {
  let changesProviders = patch.removeProjectMcpServer !== undefined;
  let changesSettings = false;
  let changesAccess = false;

  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value === undefined) continue;
    if (key === 'requireConnectDeviceApproval' || key === 'enablePreviewTunnel') {
      changesAccess = true;
    } else if (
      key === 'providers' ||
      key === 'providerInstances' ||
      key === 'usageLimitSources' ||
      key === 'textGenerators' ||
      key === 'secretProviders' ||
      key === 'autoUpdateProviders' ||
      key === 'mcpServers'
    ) {
      changesProviders = true;
    } else {
      changesSettings = true;
    }
  }

  if (containsSecretReference(patch)) {
    changesProviders = true;
  }
  if (hasNullEntry(optionalRecord(patch.secretProviders))) {
    changesSettings = true;
  }
  if (hasProjectOwnMcpServer(patch)) {
    changesProviders = true;
  }

  const scopes: string[] = [];
  if (changesSettings || (!changesProviders && !changesAccess)) {
    scopes.push(SCOPE_SETTINGS_WRITE);
  }
  if (changesProviders) {
    scopes.push(SCOPE_PROVIDERS_MANAGE);
  }
  if (changesAccess) {
    scopes.push(SCOPE_ACCESS_WRITE);
  }
  if (carriesProjectScripts(patch)) {
    scopes.push(SCOPE_ORCHESTRATION_OPERATE);
  }
  return scopes;
}

export function requiredScopesForSettingsUpdate(payload: Object | undefined): string[] {
  const input = optionalRecord(payload);
  if (input === undefined) {
    return [SCOPE_SETTINGS_WRITE];
  }
  const patch = optionalRecord(input.patch) ?? ({} as Record<string, Object>);
  const scopes = requiredScopesForServerSettingsPatch(patch);
  if (input.providerInstanceMutation === undefined || input.providerInstanceMutation === null) {
    return scopes;
  }
  // Upstream apps/server/src/auth/RpcAuthorization.ts:300-306:
  // providerInstanceMutation with an empty patch only requires providers:manage.
  const patchIsEmpty = Object.keys(patch).every((key: string) => patch[key] === undefined);
  if (patchIsEmpty) {
    return [SCOPE_PROVIDERS_MANAGE];
  }
  return dedupeScopes(scopes.concat([SCOPE_PROVIDERS_MANAGE]));
}

export function requiredScopesForProjectMutation(mutation: Record<string, Object>): string[] {
  if (mutation.type === 'project.delete' || mutation.scripts === undefined) {
    return [SCOPE_ORCHESTRATION_OPERATE];
  }
  const syntheticPatch: Record<string, Object> = {
    'defaultProjectScripts': mutation.scripts
  };
  return dedupeScopes(
    [SCOPE_ORCHESTRATION_OPERATE].concat(requiredScopesForServerSettingsPatch(syntheticPatch))
  );
}

function isProviderSignOutMessage(message: Object | undefined): boolean {
  const row = optionalRecord(message);
  if (row === undefined) return false;
  if (typeof row.text !== 'string') return false;
  if (!Array.isArray(row.attachments) || (row.attachments as Object[]).length > 0) return false;
  return row.text.trim().toLowerCase() === '/logout';
}

function sendsProviderSignOutPrompt(method: string, input: Object | undefined): boolean {
  const row = optionalRecord(input);
  if (row === undefined) return false;
  if (method === 'orchestration.launchThread') {
    return isProviderSignOutMessage(row.initialMessage);
  }
  if (method !== 'orchestration.dispatchCommand') return false;
  if (row.type === 'message.dispatch') {
    return isProviderSignOutMessage(row);
  }
  if (row.type === 'queued-run.edit') {
    if (!Array.isArray(row.attachments)) return false;
    return isProviderSignOutMessage(row);
  }
  if (row.type === 'delegated_task.request') {
    return typeof row.task === 'string' && row.task.trim().toLowerCase() === '/logout';
  }
  return false;
}

export function clientRpcRequiredScopes(method: string, input?: Object): string[] {
  if (method === 'server.retryResourceTelemetry') {
    return [SCOPE_ENVIRONMENT_MAINTAIN, SCOPE_DIAGNOSTICS_READ];
  }
  if (method === 'assets.createUrl') {
    const row = optionalRecord(input);
    const resource = optionalRecord(row !== undefined ? row.resource : undefined);
    if (resource !== undefined) {
      const tag = typeof resource._tag === 'string' ? resource._tag : '';
      const app = optionalRecord(resource.app);
      const appTag = app !== undefined && typeof app._tag === 'string' ? app._tag : '';
      if (
        tag === 'workspace-file' ||
        tag === 'media-file' ||
        tag === 'draft-workspace-file' ||
        (tag === 'native-app-icon' && appTag === 'app-path')
      ) {
        return [SCOPE_FILESYSTEM_READ];
      }
    }
    return [SCOPE_ORCHESTRATION_READ];
  }
  if (method === 'server.updateSettings') {
    return requiredScopesForSettingsUpdate(input);
  }
  if (
    (method === 'device.simlockIdentity' ||
      method === 'device.easAccount' ||
      method === 'server.listTextGeneratorModels') &&
    containsSecretReference(input)
  ) {
    return [SCOPE_SETTINGS_WRITE, SCOPE_PROVIDERS_MANAGE];
  }
  if (method === 'secrets.answerRequest') {
    const row = optionalRecord(input);
    const answer = optionalRecord(row !== undefined ? row.answer : undefined);
    if (answer !== undefined && answer.type === 'reference') {
      return [SCOPE_ORCHESTRATION_OPERATE, SCOPE_PROVIDERS_MANAGE];
    }
    return [SCOPE_ORCHESTRATION_OPERATE];
  }
  if (method === 'secrets.storePasted') {
    const row = optionalRecord(input);
    if (row !== undefined && row.reference !== undefined && row.reference !== null) {
      return [SCOPE_ORCHESTRATION_OPERATE, SCOPE_PROVIDERS_MANAGE];
    }
    return [SCOPE_ORCHESTRATION_OPERATE];
  }
  if (method === 'projects.mutate') {
    if (input === undefined) {
      return [SCOPE_ORCHESTRATION_OPERATE];
    }
    return requiredScopesForProjectMutation(record(input));
  }
  if (method === 'git.preparePullRequestThread') {
    const row = optionalRecord(input);
    if (
      row !== undefined &&
      row.mode === 'worktree' &&
      typeof row.threadId === 'string' &&
      row.threadId.trim().length > 0
    ) {
      return [SCOPE_SOURCE_CONTROL_WRITE, SCOPE_ORCHESTRATION_OPERATE];
    }
    return [SCOPE_SOURCE_CONTROL_WRITE];
  }
  if (method === 'git.runStackedAction') {
    const row = optionalRecord(input);
    if (
      row !== undefined &&
      typeof row.threadId === 'string' &&
      row.threadId.trim().length > 0 &&
      (row.action === 'create_pr' || row.action === 'commit_push_pr')
    ) {
      return [SCOPE_SOURCE_CONTROL_WRITE, SCOPE_ORCHESTRATION_READ];
    }
    return [SCOPE_SOURCE_CONTROL_WRITE];
  }
  if (method === 'peerLinks.pairLink') {
    const row = optionalRecord(input);
    if (row !== undefined && typeof row.access === 'string' && isAuthMcpClientAccess(row.access)) {
      return dedupeScopes([SCOPE_ACCESS_WRITE].concat(peerLinkMcpScopes(row.access)));
    }
    return [SCOPE_ACCESS_WRITE];
  }
  if (method === 'guestShare.create') {
    return [SCOPE_ACCESS_WRITE, SCOPE_ORCHESTRATION_READ];
  }
  if (method === 'server.checkSecretSource') {
    return [SCOPE_SETTINGS_WRITE, SCOPE_PROVIDERS_MANAGE];
  }
  if (Object.prototype.hasOwnProperty.call(CLIENT_GUARDED_RPC_SCOPES, method)) {
    const baseScope = CLIENT_GUARDED_RPC_SCOPES[method];
    if (sendsProviderSignOutPrompt(method, input)) {
      return dedupeScopes([baseScope, SCOPE_PROVIDERS_MANAGE]);
    }
    return [baseScope];
  }
  return [];
}

export type PermissionCheckStatus = 'allowed' | 'denied' | 'unknown';

export interface RpcPermissionVerdict {
  status: PermissionCheckStatus;
  requiredScopes: string[];
  missingScopes: string[];
  unknownScopes: string[];
}

export function evaluateRpcPermission(
  method: string,
  input: Object | undefined,
  checkScope: (scope: string) => boolean | undefined
): RpcPermissionVerdict {
  const requiredScopes = clientRpcRequiredScopes(method, input);
  const missingScopes: string[] = [];
  const unknownScopes: string[] = [];
  for (const scope of requiredScopes) {
    const granted = checkScope(scope);
    if (granted === false) {
      missingScopes.push(scope);
    } else if (granted !== true) {
      unknownScopes.push(scope);
    }
  }
  const status: PermissionCheckStatus =
    missingScopes.length > 0
      ? 'denied'
      : unknownScopes.length > 0
        ? 'unknown'
        : 'allowed';
  return {
    status,
    requiredScopes,
    missingScopes,
    unknownScopes
  };
}
