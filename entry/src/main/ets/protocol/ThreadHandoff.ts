import { compactObjects, objects, optionalRecord, record, serverBase, text } from './Wire';

// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/orchestrationV2.ts:565-579 (missing workspace recovery)
// - packages/contracts/src/rpc.ts (threads.moveWorkspace, threadHandoff.*)
// - packages/contracts/src/auth.ts (sessionKeyPairing + accessTokenRenewal + bindToSessionKey)

const MAX_ID_LENGTH = 2048;
const MAX_PATH_LENGTH = 4096;
const MAX_LABEL_LENGTH = 1024;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const CONTROL_CHAR_PATTERN_GLOBAL = /[\u0000-\u001f\u007f]+/g;

function requireCleanId(value: string, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(label + '无效');
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ID_LENGTH || CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new Error(label + '无效');
  }
  return trimmed;
}

function optionalCleanId(value: string | undefined, label: string): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') {
    throw new Error(label + '无效');
  }
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_ID_LENGTH || CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new Error(label + '无效');
  }
  return trimmed;
}

function requireCleanPath(value: string | undefined, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(label + '无效');
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_PATH_LENGTH || CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new Error(label + '无效');
  }
  return trimmed;
}

function parseSafeId(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ID_LENGTH || CONTROL_CHAR_PATTERN.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function parseSafePath(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_PATH_LENGTH || CONTROL_CHAR_PATTERN.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function parseOptionalDisplayText(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(CONTROL_CHAR_PATTERN_GLOBAL, ' ').trim();
  return cleaned.length > MAX_LABEL_LENGTH ? cleaned.slice(0, MAX_LABEL_LENGTH) : cleaned;
}

// ---------------------------------------------------------------------------
// 1. Missing workspace recovery (packages/contracts/src/orchestrationV2.ts:565-579)
// ---------------------------------------------------------------------------

export const WORKSPACE_MISSING_ERROR_CODE = 't3_workspace_missing';
export const MISSING_WORKSPACE_MESSAGE_PREFIX =
  "This thread's workspace folder no longer exists or is not a directory: ";
export const LEGACY_MISSING_WORKSPACE_MESSAGE_SUFFIX =
  '. Restore the folder at this path before retrying.';

export function missingWorkspaceMessage(cwd: string): string {
  return MISSING_WORKSPACE_MESSAGE_PREFIX + cwd;
}

export function missingWorkspacePath(message: string | null | undefined): string | undefined {
  if (typeof message !== 'string' || !message.startsWith(MISSING_WORKSPACE_MESSAGE_PREFIX)) {
    return undefined;
  }
  const cwd = message.slice(MISSING_WORKSPACE_MESSAGE_PREFIX.length);
  return cwd.endsWith(LEGACY_MISSING_WORKSPACE_MESSAGE_SUFFIX)
    ? cwd.slice(0, cwd.length - LEGACY_MISSING_WORKSPACE_MESSAGE_SUFFIX.length)
    : cwd;
}

export interface ThreadWorkspaceErrorProjectionLike {
  details?: Record<string, Object>;
  providerSessions?: Record<string, Object>[];
  runs?: Record<string, Object>[];
  items?: Record<string, Object>[];
}

interface ExtractedErrorDetail {
  message: string;
  code: string;
}

function parseIsoMillis(value: Object | undefined): number {
  if (typeof value !== 'string' || value.length === 0) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function parseNumberOrdinal(value: Object | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function runEndedAfter(
  candidate: Record<string, Object>,
  other: Record<string, Object>
): boolean {
  const endMs = (run: Record<string, Object>): number => {
    const completed = run.completedAt;
    if (completed === null || completed === undefined || completed === '') {
      return Number.POSITIVE_INFINITY;
    }
    return parseIsoMillis(completed);
  };
  const aEnd = endMs(candidate);
  const bEnd = endMs(other);
  if (aEnd === bEnd) {
    return parseNumberOrdinal(candidate.ordinal) > parseNumberOrdinal(other.ordinal);
  }
  return aEnd > bEnd;
}

function extractErrorDetailFromValue(value: Object | undefined): ExtractedErrorDetail {
  if (typeof value === 'string') {
    return { message: value, code: '' };
  }
  const row = optionalRecord(value);
  if (row === undefined) return { message: '', code: '' };
  const message = typeof row.message === 'string'
    ? row.message
    : (typeof row.lastError === 'string' ? row.lastError : '');
  const code = typeof row.code === 'string'
    ? row.code.trim()
    : (typeof row.lastErrorCode === 'string' ? row.lastErrorCode.trim() : '');
  return { message, code };
}

function normalizeWorkspacePathForCompare(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 1) return trimmed;
  let end = trimmed.length;
  while (end > 1 && (trimmed.charAt(end - 1) === '/' || trimmed.charAt(end - 1) === '\\')) {
    end -= 1;
  }
  return trimmed.slice(0, end);
}

function latestExecutedRunRecord(runs: Record<string, Object>[]): Record<string, Object> | undefined {
  let latest: Record<string, Object> | undefined = undefined;
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    const status = typeof run.status === 'string' ? run.status : '';
    if (status === 'queued' || status === 'held') continue;
    if (status === 'cancelled' && (run.startedAt === null || run.startedAt === undefined || run.startedAt === '')) {
      continue;
    }
    if (latest === undefined || runEndedAfter(run, latest)) {
      latest = run;
    }
  }
  return latest;
}

function latestRootFailureForRun(
  run: Record<string, Object> | undefined,
  items: Record<string, Object>[]
): ExtractedErrorDetail {
  if (run === undefined || run.status !== 'failed') {
    return { message: '', code: '' };
  }
  const runId = typeof run.id === 'string' ? run.id : '';
  const rootNodeId = typeof run.rootNodeId === 'string' ? run.rootNodeId : '';
  let latestItem: Record<string, Object> | undefined = undefined;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.type !== 'error' || item.status !== 'failed') continue;
    if (runId.length > 0 && item.runId !== runId) continue;
    if (rootNodeId.length > 0 && typeof item.nodeId === 'string' && item.nodeId !== rootNodeId) continue;
    if (latestItem === undefined) {
      latestItem = item;
      continue;
    }
    const itemUpdated = parseIsoMillis(item.updatedAt);
    const latestUpdated = parseIsoMillis(latestItem.updatedAt);
    if (itemUpdated > latestUpdated) {
      latestItem = item;
    } else if (itemUpdated === latestUpdated) {
      const itemOrd = parseNumberOrdinal(item.ordinal);
      const latestOrd = parseNumberOrdinal(latestItem.ordinal);
      const itemId = typeof item.id === 'string' ? item.id : '';
      const latestId = typeof latestItem.id === 'string' ? latestItem.id : '';
      if (itemOrd > latestOrd || (itemOrd === latestOrd && itemId > latestId)) {
        latestItem = item;
      }
    }
  }
  if (latestItem !== undefined) {
    const fromFailure = extractErrorDetailFromValue(latestItem.failure);
    if (fromFailure.message.length > 0 || fromFailure.code.length > 0) return fromFailure;
    const fromError = extractErrorDetailFromValue(latestItem.error);
    if (fromError.message.length > 0 || fromError.code.length > 0) return fromError;
    if (typeof latestItem.message === 'string' && latestItem.message.length > 0) {
      return {
        message: latestItem.message,
        code: typeof latestItem.code === 'string' ? latestItem.code.trim() : ''
      };
    }
  }
  const fromRunFailure = extractErrorDetailFromValue(run.failure);
  if (fromRunFailure.message.length > 0 || fromRunFailure.code.length > 0) return fromRunFailure;
  const fromRunError = extractErrorDetailFromValue(run.error);
  if (fromRunError.message.length > 0 || fromRunError.code.length > 0) return fromRunError;
  return extractErrorDetailFromValue(run.lastError);
}

function latestProviderSessionError(
  details: Record<string, Object>,
  providerSessions: Record<string, Object>[]
): ExtractedErrorDetail {
  const providerInstanceId = typeof details.providerInstanceId === 'string'
    ? details.providerInstanceId.trim()
    : '';
  let matched: Record<string, Object> | undefined = undefined;
  if (providerInstanceId.length > 0) {
    // Upstream threadExecution.ts:523-525: match ONLY sessions for the thread's active providerInstanceId;
    // never fall back to an unrelated provider's session error.
    for (let i = providerSessions.length - 1; i >= 0; i -= 1) {
      if (providerSessions[i].providerInstanceId === providerInstanceId) {
        matched = providerSessions[i];
        break;
      }
    }
  } else if (providerSessions.length > 0) {
    matched = providerSessions[providerSessions.length - 1];
  }
  if (matched === undefined) return { message: '', code: '' };

  const fromFailure = extractErrorDetailFromValue(matched.failure);
  const fromLastError = extractErrorDetailFromValue(matched.lastError);
  const fromError = extractErrorDetailFromValue(matched.error);
  const explicitCode = typeof matched.lastErrorCode === 'string' ? matched.lastErrorCode.trim() : '';

  const message = fromLastError.message || fromFailure.message || fromError.message;
  const code = explicitCode || fromLastError.code || fromFailure.code || fromError.code;
  return { message, code };
}

/**
 * Derives the active missing-workspace path from a ThreadState projection matching upstream
 * `deriveThreadStructureRuntime` + `threadErrorSummary` + `useMissingWorkspace`:
 * inspects `providerSessions`, latest executed failed `runs` + root `error` turn items,
 * and falls back to `details.runtime.lastError` / `details.lastError`.
 * When `currentCwd` is known and differs from the parsed missing path (e.g. after `threads.moveWorkspace`),
 * returns `''` so the recovery banner clears immediately.
 */
export function extractThreadMissingWorkspacePath(
  projection: ThreadWorkspaceErrorProjectionLike | undefined,
  currentCwd: string = ''
): string {
  if (projection === undefined) return '';
  const details = projection.details || {};
  const providerSessions = Array.isArray(projection.providerSessions) ? projection.providerSessions : [];
  const runs = Array.isArray(projection.runs) ? projection.runs : [];
  const items = Array.isArray(projection.items) ? projection.items : [];

  const sessionErr = latestProviderSessionError(details, providerSessions);
  const latestRun = latestExecutedRunRecord(runs);
  const failureErr = latestRootFailureForRun(latestRun, items);

  let effectiveMessage = '';
  let effectiveCode = '';
  if (sessionErr.message.length > 0 || sessionErr.code.length > 0) {
    effectiveMessage = sessionErr.message;
    effectiveCode = sessionErr.code ||
      (failureErr.message.length > 0 && failureErr.message === sessionErr.message ? failureErr.code : '');
  } else if (failureErr.message.length > 0 || failureErr.code.length > 0) {
    effectiveMessage = failureErr.message;
    effectiveCode = failureErr.code;
  } else if (latestRun === undefined || latestRun.status === 'failed') {
    const runtimeRow = optionalRecord(details.runtime);
    const runtimeErr = runtimeRow !== undefined ? extractErrorDetailFromValue(runtimeRow) : { message: '', code: '' };
    if (runtimeErr.message.length > 0 || runtimeErr.code.length > 0) {
      effectiveMessage = runtimeErr.message;
      effectiveCode = runtimeErr.code;
    } else {
      const detailErr = extractErrorDetailFromValue(details.lastError);
      effectiveMessage = detailErr.message;
      effectiveCode = detailErr.code ||
        (typeof details.lastErrorCode === 'string' ? details.lastErrorCode.trim() : '');
    }
  }

  const parsedPath = missingWorkspacePath(effectiveMessage);
  const trimmedParsed = parsedPath !== undefined ? parsedPath.trim() : '';
  const trimmedCurrent = typeof currentCwd === 'string' ? currentCwd.trim() : '';

  if (trimmedParsed.length > 0) {
    if (trimmedCurrent.length > 0 &&
      normalizeWorkspacePathForCompare(trimmedParsed) !== normalizeWorkspacePathForCompare(trimmedCurrent)) {
      return '';
    }
    return trimmedParsed;
  }

  if (effectiveCode === WORKSPACE_MISSING_ERROR_CODE && trimmedCurrent.length > 0) {
    return trimmedCurrent;
  }
  return '';
}

// ---------------------------------------------------------------------------
// 2. Move Workspace (`threads.moveWorkspace`)
// ---------------------------------------------------------------------------

export interface ThreadWorkspaceDestination {
  type: 'project' | 'scratch' | 'directory' | 'project-directory';
  projectId?: string;
  path?: string;
}

export interface MoveWorkspaceResult {
  projectId: string;
  cwd: string;
}

export function buildMoveWorkspacePayload(
  threadId: string,
  target: ThreadWorkspaceDestination
): Record<string, Object> {
  const cleanThreadId = requireCleanId(threadId, '会话标识');
  if (target === undefined || target === null || typeof target !== 'object' || Array.isArray(target)) {
    throw new Error('工作区目标无效');
  }

  let targetPayload: Record<string, Object>;
  if (target.type === 'project') {
    const cleanProjectId = requireCleanId(target.projectId === undefined ? '' : target.projectId, '目标项目标识');
    targetPayload = {
      'type': 'project',
      'projectId': cleanProjectId
    };
  } else if (target.type === 'scratch') {
    targetPayload = {
      'type': 'scratch'
    };
  } else if (target.type === 'directory' || target.type === 'project-directory') {
    const cleanPath = requireCleanPath(target.path, '目标目录路径');
    targetPayload = {
      'type': target.type,
      'path': cleanPath
    };
  } else {
    throw new Error('工作区目标类型无效');
  }

  const payload: Record<string, Object> = {
    'threadId': cleanThreadId,
    'target': targetPayload
  };
  return payload;
}

export function parseMoveWorkspaceResult(raw: Object): MoveWorkspaceResult {
  const row = record(raw);
  const projectId = requireCleanId(text(row.projectId), '目标项目标识');
  const cwd = requireCleanPath(text(row.cwd), '工作区目录');
  return { projectId, cwd };
}

// ---------------------------------------------------------------------------
// 3. Thread Handoff (`threadHandoff.options|start|cancel|adopt`)
// ---------------------------------------------------------------------------

export interface ThreadHandoffProjectChoice {
  projectId: string;
  label: string;
  cwd: string;
}

export interface ThreadHandoffOptionView {
  environmentId: string;
  label: string;
  projectId: string;
  reason: string;
  projectSelectionRequired: boolean;
  projectChoices: ThreadHandoffProjectChoice[];
}

export interface ThreadHandoffOptionsResult {
  options: ThreadHandoffOptionView[];
  scratch: boolean;
}

function parseProjectChoices(raw: Object | undefined): ThreadHandoffProjectChoice[] {
  const rows = compactObjects(raw);
  const choices: ThreadHandoffProjectChoice[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const projectId = parseSafeId(row.projectId) || parseSafeId(row.id);
    if (!projectId || seen.has(projectId)) continue;
    seen.add(projectId);
    const label = parseOptionalDisplayText(row.label) || parseOptionalDisplayText(row.title);
    const cwd = parseSafePath(row.cwd) || parseSafePath(row.workspaceRoot);
    choices.push({ projectId, label, cwd });
  }
  return choices;
}

export function parseThreadHandoffOptions(raw: Object): ThreadHandoffOptionsResult {
  const row = record(raw);
  const rawOptions = objects(row.options);
  const options: ThreadHandoffOptionView[] = [];
  for (let i = 0; i < rawOptions.length; i += 1) {
    const opt = optionalRecord(rawOptions[i]);
    if (opt === undefined) continue;
    const environmentId = parseSafeId(opt.environmentId);
    if (!environmentId) continue;
    const label = parseOptionalDisplayText(opt.label);
    const projectId = parseSafeId(opt.projectId);
    const reason = parseOptionalDisplayText(opt.reason);
    const projectSelectionRequired = opt.projectSelectionRequired === true;
    const projectChoices = parseProjectChoices(opt.projectChoices);
    options.push({
      environmentId,
      label,
      projectId,
      reason,
      projectSelectionRequired,
      projectChoices
    });
  }
  return {
    options,
    scratch: row.scratch === true
  };
}

export function isSelectableHandoffOption(option: ThreadHandoffOptionView | undefined): boolean {
  if (option === undefined || option.environmentId.trim().length === 0) return false;
  return option.reason.trim().length === 0 || option.projectSelectionRequired === true;
}

/**
 * Matches upstream `handoffRequestTarget(options, wanted)`:
 * returns the matched option only when it is selectable (`reason === ''` or `projectSelectionRequired`).
 */
export function selectHandoffTargetOption(
  options: ThreadHandoffOptionView[],
  pickedEnvironmentId: string,
  suggestedEnvironmentId: string
): ThreadHandoffOptionView | undefined {
  const wanted = pickedEnvironmentId.trim() || suggestedEnvironmentId.trim();
  if (!wanted) return undefined;
  for (let i = 0; i < options.length; i += 1) {
    const opt = options[i];
    if (opt.environmentId === wanted && isSelectableHandoffOption(opt)) {
      return opt;
    }
  }
  return undefined;
}

export function buildThreadHandoffOptionsPayload(threadId: string): Record<string, Object> {
  const cleanThreadId = requireCleanId(threadId, '会话标识');
  const payload: Record<string, Object> = {
    'threadId': cleanThreadId
  };
  return payload;
}

export function buildThreadHandoffStartPayload(
  threadId: string,
  environmentId: string,
  projectId?: string,
  turnItemId?: string
): Record<string, Object> {
  const cleanThreadId = requireCleanId(threadId, '会话标识');
  const cleanEnvironmentId = requireCleanId(environmentId, '目标环境标识');
  const cleanProjectId = optionalCleanId(projectId, '目标项目标识');
  const cleanTurnItemId = optionalCleanId(turnItemId, '请求项标识');

  const payload: Record<string, Object> = {
    'threadId': cleanThreadId,
    'environmentId': cleanEnvironmentId
  };
  if (cleanProjectId.length > 0) {
    payload['projectId'] = cleanProjectId;
  }
  if (cleanTurnItemId.length > 0) {
    payload['turnItemId'] = cleanTurnItemId;
  }
  return payload;
}

export function buildThreadHandoffCancelPayload(
  threadId: string,
  turnItemId?: string,
  handoffId?: string
): Record<string, Object> {
  const cleanThreadId = requireCleanId(threadId, '会话标识');
  const cleanTurnItemId = optionalCleanId(turnItemId, '请求项标识');
  const cleanHandoffId = optionalCleanId(handoffId, '迁移标识');

  const payload: Record<string, Object> = {
    'threadId': cleanThreadId
  };
  if (cleanTurnItemId.length > 0) {
    payload['turnItemId'] = cleanTurnItemId;
  }
  if (cleanHandoffId.length > 0) {
    payload['handoffId'] = cleanHandoffId;
  }
  return payload;
}

export function buildThreadHandoffAdoptPayload(threadId: string): Record<string, Object> {
  const cleanThreadId = requireCleanId(threadId, '会话标识');
  const payload: Record<string, Object> = {
    'threadId': cleanThreadId
  };
  return payload;
}

// ---------------------------------------------------------------------------
// 4. Safe Direct Pairing from T3 Connect (`sessionKeyPairing` + `accessTokenRenewal`)
// ---------------------------------------------------------------------------

export interface DirectEndpointCandidate {
  httpBaseUrl: string;
  network: string;
  label: string;
}

function extractCapabilities(descriptorOrCapabilities: Object | undefined): Record<string, Object> | undefined {
  const root = optionalRecord(descriptorOrCapabilities);
  if (root === undefined) return undefined;
  if (root.sessionKeyPairing !== undefined || root.accessTokenRenewal !== undefined) {
    return root;
  }
  const directCaps = optionalRecord(root.capabilities);
  if (directCaps !== undefined) {
    return directCaps;
  }
  const environment = optionalRecord(root.environment);
  const envCaps = optionalRecord(environment !== undefined ? environment.capabilities : undefined);
  if (envCaps !== undefined) {
    return envCaps;
  }
  const descriptor = optionalRecord(root.descriptor);
  const descCaps = optionalRecord(descriptor !== undefined ? descriptor.capabilities : undefined);
  if (descCaps !== undefined) {
    return descCaps;
  }
  return undefined;
}

export function supportsDirectPairing(descriptorOrCapabilities: Object | undefined): boolean {
  const caps = extractCapabilities(descriptorOrCapabilities);
  if (caps === undefined) return false;
  return caps.sessionKeyPairing === true && caps.accessTokenRenewal === true;
}

function isValidDirectHost(host: string): boolean {
  if (!host || host.length > 253) return false;
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1);
    if (!inner || !inner.includes(':') || !/^[a-fA-F0-9:]+$/.test(inner)) return false;
    if (inner.includes(':::')) return false;
    if ((inner.startsWith(':') && !inner.startsWith('::')) || (inner.endsWith(':') && !inner.endsWith('::'))) {
      return false;
    }
    const doubleColons = inner.split('::').length - 1;
    if (doubleColons > 1) return false;
    const groups = inner.split(':').filter((part: string) => part.length > 0);
    if (doubleColons === 0 && groups.length !== 8) return false;
    if (doubleColons === 1 && groups.length > 7) return false;
    for (let i = 0; i < groups.length; i += 1) {
      if (groups[i].length > 4) return false;
    }
    return true;
  }
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return false;
  const labels = host.split('.');
  let allNumeric = true;
  for (let i = 0; i < labels.length; i += 1) {
    const seg = labels[i];
    if (!seg || seg.length > 63 || seg.startsWith('-') || seg.endsWith('-')) return false;
    if (!/^[a-zA-Z0-9-]+$/.test(seg)) return false;
    if (!/^\d+$/.test(seg)) {
      allNumeric = false;
    }
  }
  if (allNumeric) {
    if (labels.length !== 4) return false;
    for (let i = 0; i < labels.length; i += 1) {
      const seg = labels[i];
      if (seg.length > 1 && seg.startsWith('0')) return false;
      const octet = Number(seg);
      if (!Number.isSafeInteger(octet) || octet < 0 || octet > 255) return false;
    }
    return true;
  }
  return /[a-zA-Z]/.test(labels[labels.length - 1]);
}

function normalizeDirectBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed)) return '';
  const stripped = trimmed.replace(/\/+$/, '');
  const match = /^(https?):\/\/([a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::(\d+))?$/i.exec(stripped);
  if (!match) return '';
  const scheme = match[1].toLowerCase();
  const host = match[2];
  const portStr = match[3];
  if (!isValidDirectHost(host)) return '';
  if (portStr !== undefined && portStr.length > 0) {
    const port = Number(portStr);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return '';
  }
  const normalized = scheme + '://' + host.toLowerCase() + (portStr ? ':' + portStr : '');
  try {
    return serverBase(normalized);
  } catch (_) {
    return '';
  }
}

export function parseDirectEndpoints(config: Object | undefined): DirectEndpointCandidate[] {
  const root = optionalRecord(config);
  if (root === undefined) return [];
  let rawList: Object[] | undefined = undefined;
  if (Array.isArray(root.directEndpoints)) {
    rawList = root.directEndpoints as Object[];
  } else {
    const env = optionalRecord(root.environment);
    if (env !== undefined && Array.isArray(env.directEndpoints)) {
      rawList = env.directEndpoints as Object[];
    }
  }
  if (rawList === undefined) return [];

  const result: DirectEndpointCandidate[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawList.length; i += 1) {
    const entry = rawList[i];
    let rawUrl = '';
    let network = '';
    let label = '';
    if (typeof entry === 'string') {
      rawUrl = entry;
    } else {
      const row = optionalRecord(entry);
      if (row === undefined) continue;
      if (typeof row.httpBaseUrl === 'string') {
        rawUrl = row.httpBaseUrl;
      } else if (typeof row.url === 'string') {
        rawUrl = row.url;
      }
      network = parseOptionalDisplayText(row.network) || parseOptionalDisplayText(row.kind);
      label = parseOptionalDisplayText(row.label);
    }
    const normalized = normalizeDirectBaseUrl(rawUrl);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push({
      httpBaseUrl: normalized,
      network,
      label
    });
  }
  return result;
}

export function buildSessionKeyPairingPayload(label?: string): Record<string, Object> {
  const payload: Record<string, Object> = {
    'bindToSessionKey': true
  };
  if (typeof label === 'string') {
    const cleaned = label.replace(CONTROL_CHAR_PATTERN_GLOBAL, ' ').trim();
    if (cleaned.length > 0) {
      payload['label'] = cleaned.length > 256 ? cleaned.slice(0, 256) : cleaned;
    }
  }
  return payload;
}

export function isSafeSessionKeyPairingPayload(payload: Object | undefined): boolean {
  const row = optionalRecord(payload);
  if (row === undefined) return false;
  return row.bindToSessionKey === true && row.purpose === undefined;
}

// ---------------------------------------------------------------------------
// 5. Handoff draft/attachment survival helpers
// ---------------------------------------------------------------------------

export interface HandoffAttachmentPlan {
  preserveDraftText: boolean;
  keepText: string;
  attachmentCount: number;
  needsTargetReupload: boolean;
}

export function planHandoffDraftTransfer(
  handoffStatus: string,
  draftText: string,
  attachmentCount: number
): HandoffAttachmentPlan {
  const status = typeof handoffStatus === 'string' ? handoffStatus.trim().toLowerCase() : '';
  const keepText = typeof draftText === 'string' ? draftText : '';
  const safeCount =
    typeof attachmentCount === 'number' && Number.isFinite(attachmentCount) && attachmentCount > 0
      ? Math.floor(attachmentCount)
      : 0;
  const preserveDraftText = keepText.length > 0;
  const needsTargetReupload = status === 'departed' && safeCount > 0;
  return {
    preserveDraftText,
    keepText,
    attachmentCount: safeCount,
    needsTargetReupload
  };
}
