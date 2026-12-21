import { compactArray, optionalRecord, record, RpcFailure, text } from './Wire';

export const WORKFLOW_RPC_SUBSCRIBE: string = 'workflows.subscribe';
export const WORKFLOW_RPC_COUNTS: string = 'workflows.counts';
export const WORKFLOW_RPC_GET: string = 'workflows.get';
export const WORKFLOW_RPC_ABOUT: string = 'workflows.about';
export const WORKFLOW_RPC_ANSWER: string = 'workflows.answer';
export const WORKFLOW_RPC_RESUME: string = 'workflows.resume';
export const WORKFLOW_RPC_CANCEL: string = 'workflows.cancel';

export const WORKFLOW_RUN_STATUSES: string[] = [
  'running',
  'waiting',
  'paused',
  'completed',
  'stopped',
  'skipped',
  'cancelled'
];

export type WorkflowRunStatus =
  | 'running'
  | 'waiting'
  | 'paused'
  | 'completed'
  | 'stopped'
  | 'skipped'
  | 'cancelled'
  | string;

export type WorkflowStepKind = 'step' | 'wait' | 'agent' | 'ask' | 'sleep' | 'queue';
export type WorkflowStepStatus = 'running' | 'completed' | 'failed';
export type WorkflowBeatKind = WorkflowStepKind | 'run';
export type WorkflowListTab = 'needs-you' | 'running' | 'all';
export type WorkflowRunTone = 'input' | 'failed' | 'working' | 'quiet' | 'done';

export const WORKFLOW_OTHER_KIND: string = '';
export const WORKFLOW_QUICK_STEP_MS: number = 1000;

export const WORKFLOW_REFERENCE_KIND_ISSUE: string = 'issue';
export const WORKFLOW_REFERENCE_KIND_PULL_REQUEST: string = 'pullRequest';
export const WORKFLOW_REFERENCE_KIND_THREAD: string = 'thread';
export const WORKFLOW_REFERENCE_KIND_URL: string = 'url';

const VALID_STEP_KINDS: string[] = ['step', 'wait', 'agent', 'ask', 'sleep', 'queue'];
const VALID_STEP_STATUSES: string[] = ['running', 'completed', 'failed'];
const CHIP_TONES: number = 5;
const FACT_LENGTH: number = 48;
const FACTS_SHOWN: number = 6;
const PROSE_LENGTH: number = 80;

export interface WorkflowRunSubject {
  kind: string;
  key: string;
  address: Object | null;
  title: string;
  url: string | null;
}

export interface WorkflowRunProgressStep {
  name: string;
  kind: string;
  status: string;
  startedAt: string;
}

export interface WorkflowRunProgress {
  done: number;
  failed: number;
  step: WorkflowRunProgressStep | null;
}

export interface WorkflowRun {
  runId: string;
  workflow: string;
  version: number;
  title: string;
  status: WorkflowRunStatus;
  detail: string | null;
  result: Object | null;
  pauses: number;
  retired: boolean;
  resumesAt: string | null;
  parentRunId: string | null;
  parentStep: string | null;
  tags?: string[];
  subject?: WorkflowRunSubject;
  progress?: WorkflowRunProgress;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
}

export interface WorkflowStep {
  name: string;
  kind: WorkflowStepKind;
  status: WorkflowStepStatus;
  attempts: number;
  detail: string | null;
  threadId: string | null;
  environmentId: string | null;
  result: Object | null;
  said: string | null;
  ahead?: number;
  rawKind?: string;
  startedAt: string;
  endedAt: string | null;
}

export interface WorkflowThreadRef {
  threadId: string;
  environmentId: string | null;
}

export interface WorkflowQuestion {
  runId: string;
  name: string;
  request: Object | null;
  kind?: string;
  askedAt: string;
  thread: WorkflowThreadRef | null;
}

export interface WorkflowAskKindSpec {
  kind: string;
  label: string;
}

export interface WorkflowSummary {
  name: string;
  version: number;
  triggers: string[];
  asks: WorkflowAskKindSpec[];
}

export interface WorkflowDefinitionState {
  revision: number;
  problem: string | null;
}

export interface WorkflowCounts {
  needsYou: number;
  active: number;
  total: number;
}

export interface WorkflowRunsUnlisted {
  runs: number;
  questions: number;
}

export interface WorkflowRunsSnapshot {
  workflows: WorkflowSummary[];
  runs: WorkflowRun[];
  questions: WorkflowQuestion[];
  definition?: WorkflowDefinitionState;
  unlisted?: WorkflowRunsUnlisted;
}

export interface WorkflowClosedQuestion {
  runId: string;
  name: string;
}

export interface WorkflowRunsChange {
  _tag: 'changed';
  runs: WorkflowRun[];
  removed: string[];
  questions: WorkflowQuestion[];
  closed: WorkflowClosedQuestion[];
  unlisted?: WorkflowRunsUnlisted;
}

export type WorkflowRunsUpdate = WorkflowRunsSnapshot | WorkflowRunsChange;

export interface WorkflowRunReference extends WorkflowRunSubject {
  state: string | null;
  steps: string[];
  origin: 'trigger' | 'step' | string;
}

export interface WorkflowRunDetail {
  run: WorkflowRun;
  steps: WorkflowStep[];
  references: WorkflowRunReference[];
  questions: WorkflowQuestion[];
  children: WorkflowRun[];
}

export interface WorkflowRunsAboutResult {
  runs: WorkflowRun[];
  questions: WorkflowQuestion[];
}

export interface WorkflowQuestionChoice {
  value: string;
  description: string | null;
  requireReason: boolean;
}

export interface WorkflowQuestionLink {
  label: string;
  url: string;
}

export interface WorkflowQuestionView {
  title: string;
  choices: WorkflowQuestionChoice[];
  body: string | null;
  links: WorkflowQuestionLink[];
}

export interface WorkflowAnswerView {
  choice: string;
  reason: string | null;
  answeredBy: string | null;
  answeredBySession: string | null;
  answeredAt: string | null;
}

export interface WorkflowWithdrawalView {
  by: string;
  reason: string | null;
}

export interface WorkflowRunNode {
  run: WorkflowRun;
  children: WorkflowRunNode[];
  questions: WorkflowQuestion[];
}

export interface WorkflowSection {
  name: string;
  triggers: string[] | null;
  active: WorkflowRunNode[];
  finished: WorkflowRunNode[];
  invokedOnly: boolean;
  neverRan: boolean;
}

export interface WorkflowRunGroups {
  needsYou: WorkflowRunNode[];
  workflows: WorkflowSection[];
}

export interface ListedWorkflowRuns {
  runs: WorkflowRun[];
  skipped: number;
}

export type WorkflowRunLists = Record<WorkflowListTab, WorkflowRunNode[]>;

export interface WorkflowQuestionKindSource {
  workflows: WorkflowSummary[];
  nodes: WorkflowRunNode[];
}

export interface WorkflowQuestionKind {
  kind: string;
  label: string | null;
  count: number;
}

export interface WorkflowChipView {
  letters: string;
  tone: number;
}

export interface WorkflowRunStateView {
  word: string;
  tone: WorkflowRunTone;
}

export interface WorkflowResultLine {
  label: string | null;
  value: string;
}

export interface WorkflowTimelineRunInput {
  runId: string;
  startedAt: string;
  endedAt: string | null;
}

export interface WorkflowBeat {
  kind: WorkflowBeatKind;
  name: string;
  status: WorkflowStepStatus;
  attempts: number;
  detail: string | null;
  result: Object | null;
  said: string | null;
  ahead: number | undefined;
  startMs: number;
  endMs: number;
  thread: WorkflowThreadRef | null;
  childRun: WorkflowRun | null;
  parallel: boolean;
}

export interface WorkflowQuickSteps {
  kind: 'quick';
  steps: WorkflowStep[];
  startMs: number;
  endMs: number;
}

export interface WorkflowTogether {
  kind: 'together';
  beats: WorkflowBeat[];
}

export type WorkflowTimelineRow = WorkflowBeat | WorkflowQuickSteps;
export type WorkflowFeedRow = WorkflowTimelineRow | WorkflowTogether;

export interface WorkflowTimeline {
  rows: WorkflowTimelineRow[];
  startMs: number;
  endMs: number;
}

export interface WorkflowAgentSummaryInput {
  result: Object | null;
  said: string | null;
}

export interface WorkflowAgentFact {
  label: string;
  value: string;
}

export interface WorkflowAgentSummaryView {
  said: string | null;
  facts: WorkflowAgentFact[];
}

export interface WorkflowPullRequestRef {
  projectId: string;
  repository: string;
  number: number;
  host?: string;
}

export interface WorkflowIssueRef {
  projectId: string;
  tracker: string;
  scope: string;
  key: string;
  host?: string;
}

interface ParsedHttpUrl {
  url: string;
  host: string;
}

interface SectionBucket {
  active: WorkflowRunNode[];
  finished: WorkflowRunNode[];
}

function nonEmptyText(value: Object | undefined | null): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function trimmedNonEmpty(value: Object | undefined | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed !== '' ? trimmed : null;
}

function requiredNonEmptyString(value: Object | undefined, errorMessage: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(errorMessage);
  return value;
}

function nonEmptyStringOrNull(value: Object | undefined | null): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function requiredText(value: Object | undefined, errorMessage: string): string {
  const cleaned = trimmedNonEmpty(value);
  if (cleaned === null) throw new Error(errorMessage);
  return cleaned;
}

function nonNegativeInt(value: Object | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return fallback;
}

const IDN_LABEL_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?$/u;
const IDN_DOT_PATTERN = /[\u3002\uFF0E\uFF61]/g;
const IPV4_OCTET_PATTERN = /^(?:0|[1-9]\d{0,2})$/;

function isValidDomainOrIpv4Host(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  const labels: string[] = host.split('.');
  if (labels.length === 0) return false;
  let allDigits = true;
  for (let i = 0; i < labels.length; i += 1) {
    const label = labels[i];
    if (label.length === 0 || label.length > 63) return false;
    if (!/^\d+$/.test(label)) {
      allDigits = false;
    }
  }
  if (allDigits) {
    if (labels.length !== 4) return false;
    for (let i = 0; i < 4; i += 1) {
      if (!IPV4_OCTET_PATTERN.test(labels[i]) || Number(labels[i]) > 255) return false;
    }
    return true;
  }
  if (/^\d+$/.test(labels[labels.length - 1])) return false;
  for (let i = 0; i < labels.length; i += 1) {
    if (!IDN_LABEL_PATTERN.test(labels[i])) return false;
  }
  return true;
}

function parseHttpUrl(raw: string | null | undefined): ParsedHttpUrl | null {
  if (typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 4096 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(raw) ||
    /^\s|\s$/.test(raw) ||
    /\s/.test(raw)) {
    return null;
  }
  const match = /^(https?):\/\/([^/?#]+)(.*)$/i.exec(raw);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const authority = match[2];
  const tail = match[3];
  if (!authority || authority.includes('@') || authority.includes('\\')) return null;
  let hostOnly = '';
  let normalizedUrlHost = '';
  let portStr = '';
  if (authority.startsWith('[')) {
    const closeIdx = authority.indexOf(']');
    if (closeIdx <= 1) return null;
    const ipv6 = authority.slice(1, closeIdx);
    if (!/^[0-9a-fA-F:]+$/.test(ipv6) || !ipv6.includes(':')) return null;
    const rest = authority.slice(closeIdx + 1);
    if (rest !== '') {
      if (!/^:\d{1,5}$/.test(rest)) return null;
      portStr = rest.slice(1);
    }
    hostOnly = '[' + ipv6.toLowerCase() + ']';
    normalizedUrlHost = authority.slice(0, closeIdx + 1);
  } else {
    const colonIdx = authority.lastIndexOf(':');
    if (colonIdx >= 0) {
      if (authority.indexOf(':') !== colonIdx) return null;
      hostOnly = authority.slice(0, colonIdx);
      portStr = authority.slice(colonIdx + 1);
      if (!/^\d{1,5}$/.test(portStr)) return null;
    } else {
      hostOnly = authority;
    }
    const normalizedHostRaw = hostOnly.replace(IDN_DOT_PATTERN, '.');
    if (!isValidDomainOrIpv4Host(normalizedHostRaw)) return null;
    normalizedUrlHost = normalizedHostRaw;
    hostOnly = normalizedHostRaw.toLowerCase();
  }
  if (portStr !== '') {
    const port = Number(portStr);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return null;
  }
  const isDefaultPort = (scheme === 'http' && portStr === '80') || (scheme === 'https' && portStr === '443');
  const host = portStr !== '' && !isDefaultPort ? hostOnly + ':' + portStr : hostOnly;
  const normalizedAuthority = portStr !== '' ? normalizedUrlHost + ':' + portStr : normalizedUrlHost;
  const url = match[1] === scheme && normalizedAuthority === authority
    ? raw
    : scheme + '://' + normalizedAuthority + tail;
  return { url, host };
}

export function workflowSafeWebUrl(url: string | null | undefined): string | null {
  const parsed = parseHttpUrl(url);
  return parsed !== null ? parsed.url : null;
}

interface WorkflowErrorInfo {
  tag: string;
  reason: string;
  messages: string[];
}

const WORKFLOWS_OFF_PATTERN = /workflows?\s+(?:are\s+off|(?:is|are)\s+(?:disabled|turned\s+off)|disabled|turned\s+off)/i;
const WORKFLOW_ENTITY_ERROR_PREFIX_PATTERN =
  /^(?:workflow run [\s\S]|no workflow named [\s\S]|version \d+ of workflow [\s\S]|hook [\s\S])/i;
const WORKFLOW_AUTH_MESSAGE_PATTERN =
  /没有查看工作流的权限|没有操作工作流的权限|会话权限尚未确认|无权查看|无权操作|权限不足|无权限|\bpermission\s+denied\b|\binsufficient\s+permissions?\b|\bmissing\s+permissions?\b|\blacks\s+permissions?\b|\bforbidden\b|\bunauthorized\b|\bnot\s+authorized\b|\baccess\s+denied\b|\bmissing\s+(?:required\s+)?scope\b|\binsufficient\s+scope\b/i;

function isWorkflowDomainTag(tag: string): boolean {
  return tag === 'WorkflowRequestError' ||
    tag === 'WorkflowInputError' ||
    tag === 'WorkflowNotRegisteredError' ||
    tag === 'WorkflowRunNotFoundError' ||
    tag === 'WorkflowHookBusyError';
}

function isWorkflowEntityDomainError(tag: string, message: string): boolean {
  if (tag === 'WorkflowNotRegisteredError' ||
    tag === 'WorkflowRunNotFoundError' ||
    tag === 'WorkflowHookBusyError') {
    return true;
  }
  return WORKFLOW_ENTITY_ERROR_PREFIX_PATTERN.test(message.trimStart());
}

function extractWorkflowErrorInfo(error: Object | undefined | null): WorkflowErrorInfo {
  let tag = '';
  let reason = '';
  const messages: string[] = [];
  const pushMsg = (value: Object | undefined): void => {
    if (typeof value === 'string' && value.length > 0) {
      messages.push(value);
    }
  };
  if (error === undefined || error === null) {
    return { tag, reason, messages };
  }
  if (error instanceof RpcFailure) {
    tag = error.errorTag;
    reason = error.errorReason;
    pushMsg(error.errorMessage);
    pushMsg(error.message);
    return { tag, reason, messages };
  }
  if (error instanceof Error) {
    pushMsg(error.message);
  }
  const row = optionalRecord(error);
  if (row !== undefined) {
    if (typeof row.errorTag === 'string') {
      tag = row.errorTag;
    } else if (typeof row._tag === 'string') {
      tag = row._tag;
    }
    if (typeof row.errorReason === 'string') {
      reason = row.errorReason;
    } else if (typeof row.reason === 'string') {
      reason = row.reason;
    }
    pushMsg(row.errorMessage);
    pushMsg(row.message);
    pushMsg(row.detail);
    pushMsg(row.problem);
  }
  return { tag, reason, messages };
}

export function isWorkflowDisabledError(error: Object | undefined | null): boolean {
  const info = extractWorkflowErrorInfo(error);
  const reason = info.reason.toLowerCase();
  if (reason === 'disabled' || reason === 'workflows_disabled' || reason === 'workflow_disabled') {
    return true;
  }
  if (info.tag === 'WorkflowNotRegisteredError' ||
    info.tag === 'WorkflowRunNotFoundError' ||
    info.tag === 'WorkflowHookBusyError') {
    return false;
  }
  for (let i = 0; i < info.messages.length; i += 1) {
    const raw = info.messages[i];
    if (isWorkflowEntityDomainError(info.tag, raw)) {
      continue;
    }
    if (WORKFLOWS_OFF_PATTERN.test(raw)) {
      return true;
    }
    if (raw.includes('工作流未开启') ||
      raw.includes('未开启工作流') ||
      raw.includes('工作流已关闭') ||
      raw.includes('已关闭工作流') ||
      raw.includes('工作流功能已关闭')) {
      return true;
    }
  }
  return false;
}

export function isWorkflowAuthorizationError(error: Object | undefined | null): boolean {
  const info = extractWorkflowErrorInfo(error);
  if (info.tag === 'EnvironmentAuthorizationError' ||
    info.tag === 'AuthorizationError' ||
    info.tag === 'UnauthorizedError' ||
    info.tag === 'ForbiddenError') {
    return true;
  }
  const reason = info.reason.toLowerCase();
  if (reason === 'unauthorized' ||
    reason === 'forbidden' ||
    reason === 'permission_denied' ||
    reason === 'scope_denied' ||
    reason === 'missing_scope') {
    return true;
  }
  if (isWorkflowDomainTag(info.tag)) {
    return false;
  }
  for (let i = 0; i < info.messages.length; i += 1) {
    const raw = info.messages[i];
    if (isWorkflowEntityDomainError(info.tag, raw)) {
      continue;
    }
    if (WORKFLOW_AUTH_MESSAGE_PATTERN.test(raw)) {
      return true;
    }
  }
  return false;
}

export function isWorkflowAccessDeniedOrDisabledError(error: Object | undefined | null): boolean {
  return isWorkflowAuthorizationError(error) || isWorkflowDisabledError(error);
}

function parseWorkflowRunSubject(raw: Object): WorkflowRunSubject {
  const row = record(raw);
  const kind = requiredText(row.kind, '工作流主题缺少类型');
  if (typeof row.key !== 'string') throw new Error('工作流主题缺少标识');
  return {
    kind,
    key: row.key,
    address: row.address === undefined || row.address === null ? null : row.address,
    title: typeof row.title === 'string' ? row.title : '',
    url: typeof row.url === 'string' ? row.url : null
  };
}

function parseOptionalSubject(raw: Object | undefined): WorkflowRunSubject | undefined {
  if (raw === undefined || raw === null) return undefined;
  try {
    return parseWorkflowRunSubject(raw);
  } catch (_) {
    return undefined;
  }
}

function parseWorkflowRunProgressStep(raw: Object | undefined): WorkflowRunProgressStep | null {
  const row = optionalRecord(raw);
  if (!row) return null;
  const name = nonEmptyStringOrNull(row.name);
  const kind = trimmedNonEmpty(row.kind);
  const status = trimmedNonEmpty(row.status);
  const startedAt = trimmedNonEmpty(row.startedAt);
  if (name === null || kind === null || status === null || startedAt === null) {
    return null;
  }
  return { name, kind, status, startedAt };
}

function parseOptionalProgress(raw: Object | undefined): WorkflowRunProgress | undefined {
  const row = optionalRecord(raw);
  if (!row) return undefined;
  if (typeof row.done !== 'number' || !Number.isFinite(row.done) || row.done < 0) return undefined;
  if (typeof row.failed !== 'number' || !Number.isFinite(row.failed) || row.failed < 0) return undefined;
  return {
    done: Math.floor(row.done),
    failed: Math.floor(row.failed),
    step: parseWorkflowRunProgressStep(row.step)
  };
}

function parseOptionalUnlisted(raw: Object | undefined): WorkflowRunsUnlisted | undefined {
  const row = optionalRecord(raw);
  if (!row) return undefined;
  const hasRuns = typeof row.runs === 'number' && Number.isFinite(row.runs) && row.runs >= 0;
  const hasQuestions = typeof row.questions === 'number' && Number.isFinite(row.questions) && row.questions >= 0;
  if (!hasRuns && !hasQuestions) return undefined;
  return {
    runs: hasRuns ? Math.floor(row.runs as number) : 0,
    questions: hasQuestions ? Math.floor(row.questions as number) : 0
  };
}

function parseStringList(raw: Object | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  const items: string[] = [];
  const list = raw as Object[];
  for (let i = 0; i < list.length; i += 1) {
    if (typeof list[i] === 'string') {
      items.push(list[i] as string);
    }
  }
  return items;
}

function parseWorkflowRun(raw: Object): WorkflowRun {
  const row = record(raw);
  const runId = requiredNonEmptyString(row.runId, '工作流运行缺少 runId');
  const workflow = requiredText(row.workflow, '工作流运行缺少 workflow');
  const status = requiredText(row.status, '工作流运行缺少 status');
  const startedAt = requiredText(row.startedAt, '工作流运行缺少 startedAt');
  const updatedAt = trimmedNonEmpty(row.updatedAt) ?? startedAt;
  const version = typeof row.version === 'number' && Number.isFinite(row.version) ? row.version : 1;
  const run: WorkflowRun = {
    runId,
    workflow,
    version,
    title: typeof row.title === 'string' ? row.title : runId,
    status,
    detail: typeof row.detail === 'string' ? row.detail : null,
    result: row.result === undefined || row.result === null ? null : row.result,
    pauses: nonNegativeInt(row.pauses, 0),
    retired: row.retired === true,
    resumesAt: typeof row.resumesAt === 'string' && row.resumesAt.trim() !== '' ? row.resumesAt : null,
    parentRunId: nonEmptyStringOrNull(row.parentRunId),
    parentStep: nonEmptyStringOrNull(row.parentStep),
    startedAt,
    updatedAt,
    endedAt: typeof row.endedAt === 'string' && row.endedAt.trim() !== '' ? row.endedAt : null
  };
  if (Array.isArray(row.tags)) {
    run.tags = parseStringList(row.tags);
  }
  const subject = parseOptionalSubject(row.subject);
  if (subject !== undefined) {
    run.subject = subject;
  }
  const progress = parseOptionalProgress(row.progress);
  if (progress !== undefined) {
    run.progress = progress;
  }
  return run;
}

function parseWorkflowStep(raw: Object): WorkflowStep {
  const row = record(raw);
  const name = requiredNonEmptyString(row.name, '工作流步骤缺少名称');
  const rawKindStr = requiredText(row.kind, '工作流步骤缺少类型');
  const rawStatusStr = requiredText(row.status, '工作流步骤缺少状态');
  const startedAt = requiredText(row.startedAt, '工作流步骤缺少开始时间');
  const endedAt = typeof row.endedAt === 'string' && row.endedAt.trim() !== '' ? row.endedAt : null;
  const kindKnown = VALID_STEP_KINDS.includes(rawKindStr);
  const kind: WorkflowStepKind = kindKnown ? rawKindStr as WorkflowStepKind : 'step';
  const status: WorkflowStepStatus = VALID_STEP_STATUSES.includes(rawStatusStr)
    ? rawStatusStr as WorkflowStepStatus
    : (endedAt === null ? 'running' : 'completed');
  const step: WorkflowStep = {
    name,
    kind,
    status,
    attempts: nonNegativeInt(row.attempts, 1),
    detail: typeof row.detail === 'string' ? row.detail : null,
    threadId: trimmedNonEmpty(row.threadId),
    environmentId: trimmedNonEmpty(row.environmentId),
    result: row.result === undefined || row.result === null ? null : row.result,
    said: typeof row.said === 'string' ? row.said : null,
    startedAt,
    endedAt
  };
  if (typeof row.ahead === 'number' && Number.isFinite(row.ahead) && row.ahead >= 0) {
    step.ahead = Math.floor(row.ahead);
  }
  if (!kindKnown) {
    step.rawKind = rawKindStr;
  }
  return step;
}

function parseWorkflowQuestion(raw: Object): WorkflowQuestion {
  const row = record(raw);
  const runId = requiredNonEmptyString(row.runId, '工作流提问缺少 runId');
  const name = requiredNonEmptyString(row.name, '工作流提问缺少 name');
  const askedAt = requiredText(row.askedAt, '工作流提问缺少 askedAt');
  const threadRow = optionalRecord(row.thread);
  const threadId = threadRow ? trimmedNonEmpty(threadRow.threadId) : null;
  const thread: WorkflowThreadRef | null = threadId !== null
    ? {
        threadId,
        environmentId: threadRow ? trimmedNonEmpty(threadRow.environmentId) : null
      }
    : null;
  const question: WorkflowQuestion = {
    runId,
    name,
    request: row.request === undefined || row.request === null ? null : row.request,
    askedAt,
    thread
  };
  const kind = trimmedNonEmpty(row.kind);
  if (kind !== null) {
    question.kind = kind;
  }
  return question;
}

function parseWorkflowAskKindSpec(raw: Object): WorkflowAskKindSpec {
  const row = record(raw);
  const kind = requiredText(row.kind, '提问类型缺少 kind');
  const label = text(row.label);
  return { kind, label };
}

function parseWorkflowSummary(raw: Object): WorkflowSummary {
  const row = record(raw);
  const name = requiredText(row.name, '工作流定义缺少名称');
  const version = typeof row.version === 'number' && Number.isFinite(row.version) ? row.version : 1;
  return {
    name,
    version,
    triggers: parseStringList(row.triggers),
    asks: compactArray(row.asks, parseWorkflowAskKindSpec)
  };
}

function parseWorkflowDefinitionState(raw: Object | undefined): WorkflowDefinitionState | undefined {
  const row = optionalRecord(raw);
  if (!row) return undefined;
  if (typeof row.revision !== 'number' || !Number.isFinite(row.revision)) return undefined;
  return {
    revision: Math.floor(row.revision),
    problem: typeof row.problem === 'string' ? row.problem : null
  };
}

function parseClosedQuestion(raw: Object): WorkflowClosedQuestion {
  const row = record(raw);
  return {
    runId: requiredNonEmptyString(row.runId, '关闭提问缺少 runId'),
    name: requiredNonEmptyString(row.name, '关闭提问缺少 name')
  };
}

function parseWorkflowRunReference(raw: Object): WorkflowRunReference {
  const subject = parseWorkflowRunSubject(raw);
  const row = record(raw);
  const origin = trimmedNonEmpty(row.origin) ?? 'step';
  return {
    kind: subject.kind,
    key: subject.key,
    address: subject.address,
    title: subject.title,
    url: subject.url,
    state: typeof row.state === 'string' ? row.state : null,
    steps: parseStringList(row.steps),
    origin
  };
}

export function workflowQuestionKey(runId: string, name: string): string {
  return JSON.stringify([runId, name]);
}

export function parseWorkflowRunsSnapshot(raw: Object): WorkflowRunsSnapshot {
  const root = record(raw);
  const snapshot: WorkflowRunsSnapshot = {
    workflows: compactArray(root.workflows, parseWorkflowSummary),
    runs: compactArray(root.runs, parseWorkflowRun),
    questions: compactArray(root.questions, parseWorkflowQuestion)
  };
  const definition = parseWorkflowDefinitionState(root.definition);
  if (definition !== undefined) {
    snapshot.definition = definition;
  }
  const unlisted = parseOptionalUnlisted(root.unlisted);
  if (unlisted !== undefined) {
    snapshot.unlisted = unlisted;
  }
  return snapshot;
}

export function parseWorkflowRunsUpdate(raw: Object): WorkflowRunsUpdate {
  const root = record(raw);
  if (root._tag === 'changed') {
    const removedRaw = parseStringList(root.removed);
    const removed: string[] = [];
    for (let i = 0; i < removedRaw.length; i += 1) {
      const id = removedRaw[i];
      if (id.length > 0) removed.push(id);
    }
    const change: WorkflowRunsChange = {
      _tag: 'changed',
      runs: compactArray(root.runs, parseWorkflowRun),
      removed,
      questions: compactArray(root.questions, parseWorkflowQuestion),
      closed: compactArray(root.closed, parseClosedQuestion)
    };
    const unlisted = parseOptionalUnlisted(root.unlisted);
    if (unlisted !== undefined) {
      change.unlisted = unlisted;
    }
    return change;
  }
  if (root._tag !== undefined) {
    throw new Error('不支持的工作流更新类型');
  }
  return parseWorkflowRunsSnapshot(raw);
}

function isWorkflowRunsChange(update: WorkflowRunsUpdate): update is WorkflowRunsChange {
  return (update as WorkflowRunsChange)._tag === 'changed';
}

function mergeByKey<A>(
  held: A[],
  changed: A[],
  gone: string[],
  keyOf: (entry: A) => string
): A[] {
  const fresh = new Map<string, A>();
  for (let i = 0; i < changed.length; i += 1) {
    fresh.set(keyOf(changed[i]), changed[i]);
  }
  const left = new Set<string>(gone);
  const kept: A[] = [];
  for (let i = 0; i < held.length; i += 1) {
    const entry = held[i];
    const id = keyOf(entry);
    if (left.has(id)) continue;
    const next = fresh.get(id);
    if (next !== undefined) {
      fresh.delete(id);
      kept.push(next);
    } else {
      kept.push(entry);
    }
  }
  return Array.from(fresh.values()).concat(kept);
}

function byText(left: string, right: string): number {
  return left === right ? 0 : (left < right ? -1 : 1);
}

export function applyWorkflowRunsUpdate(
  snapshot: WorkflowRunsSnapshot | undefined,
  update: WorkflowRunsUpdate
): WorkflowRunsSnapshot {
  if (!isWorkflowRunsChange(update)) {
    return update;
  }
  const base: WorkflowRunsSnapshot = snapshot ?? { workflows: [], runs: [], questions: [] };
  const runs = mergeByKey(
    base.runs,
    update.runs,
    update.removed,
    (run: WorkflowRun): string => run.runId
  );
  runs.sort((left: WorkflowRun, right: WorkflowRun): number =>
    left.startedAt === right.startedAt ? 0 : (left.startedAt < right.startedAt ? 1 : -1)
  );
  // Questions are closed solely via explicit `update.closed`, never inferred from bounded `runs`/`removed`.
  const closedKeys: string[] = [];
  for (let i = 0; i < update.closed.length; i += 1) {
    closedKeys.push(workflowQuestionKey(update.closed[i].runId, update.closed[i].name));
  }
  const questions = mergeByKey(
    base.questions,
    update.questions,
    closedKeys,
    (question: WorkflowQuestion): string => workflowQuestionKey(question.runId, question.name)
  );
  questions.sort((left: WorkflowQuestion, right: WorkflowQuestion): number =>
    byText(left.askedAt, right.askedAt) ||
    byText(left.runId, right.runId) ||
    byText(left.name, right.name)
  );
  const next: WorkflowRunsSnapshot = {
    workflows: base.workflows,
    runs,
    questions
  };
  if (base.definition !== undefined) {
    next.definition = base.definition;
  }
  // Upstream WorkflowEngine sends current `unlisted` on every changed frame and omits it when 0.
  if (update.unlisted !== undefined) {
    next.unlisted = update.unlisted;
  }
  return next;
}

export function parseWorkflowCounts(raw: Object): WorkflowCounts {
  const row = record(raw);
  return {
    needsYou: nonNegativeInt(row.needsYou, 0),
    active: nonNegativeInt(row.active, 0),
    total: nonNegativeInt(row.total, 0)
  };
}

export function parseWorkflowRunDetail(raw: Object): WorkflowRunDetail {
  const root = record(raw);
  return {
    run: parseWorkflowRun(root.run),
    steps: compactArray(root.steps, parseWorkflowStep),
    references: compactArray(root.references, parseWorkflowRunReference),
    questions: compactArray(root.questions, parseWorkflowQuestion),
    children: compactArray(root.children, parseWorkflowRun)
  };
}

export function withWorkflowRun(
  snapshot: WorkflowRunsSnapshot,
  detail: WorkflowRunDetail | null | undefined
): WorkflowRunsSnapshot {
  if (detail === null || detail === undefined ||
    snapshot.runs.some((run: WorkflowRun) => run.runId === detail.run.runId)) {
    return snapshot;
  }
  const detailQuestions = Array.isArray(detail.questions) ? detail.questions : [];
  const existingKeys = new Set<string>();
  for (let i = 0; i < snapshot.questions.length; i += 1) {
    existingKeys.add(workflowQuestionKey(snapshot.questions[i].runId, snapshot.questions[i].name));
  }
  const addedQuestions: WorkflowQuestion[] = [];
  for (let i = 0; i < detailQuestions.length; i += 1) {
    const q = detailQuestions[i];
    const key = workflowQuestionKey(q.runId, q.name);
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      addedQuestions.push(q);
    }
  }
  const next: WorkflowRunsSnapshot = {
    workflows: snapshot.workflows,
    runs: snapshot.runs.concat([detail.run]),
    questions: snapshot.questions.concat(addedQuestions)
  };
  if (snapshot.definition !== undefined) {
    next.definition = snapshot.definition;
  }
  if (snapshot.unlisted !== undefined) {
    next.unlisted = snapshot.unlisted;
  }
  return next;
}

export function workflowRunChildren(
  node: WorkflowRunNode,
  detail: WorkflowRunDetail | null | undefined
): WorkflowRun[] {
  const byId = new Map<string, WorkflowRun>();
  if (detail !== null && detail !== undefined && Array.isArray(detail.children)) {
    for (let i = 0; i < detail.children.length; i += 1) {
      byId.set(detail.children[i].runId, detail.children[i]);
    }
  }
  for (let i = 0; i < node.children.length; i += 1) {
    byId.set(node.children[i].run.runId, node.children[i].run);
  }
  return Array.from(byId.values());
}

export function hasUnlistedWorkflowItems(unlisted: WorkflowRunsUnlisted | undefined): boolean {
  return unlisted !== undefined && (unlisted.runs > 0 || unlisted.questions > 0);
}

export function workflowUnlistedNotice(unlisted: WorkflowRunsUnlisted | undefined): string {
  if (unlisted === undefined || (unlisted.runs <= 0 && unlisted.questions <= 0)) {
    return '';
  }
  if (unlisted.runs > 0 && unlisted.questions > 0) {
    return '当前仅展示最近有界列表，另有 ' + String(unlisted.runs) + ' 个待处理运行（' +
      String(unlisted.questions) + ' 个未回答提问）超出列表上限。';
  }
  if (unlisted.runs > 0) {
    return '当前仅展示最近有界列表，另有 ' + String(unlisted.runs) + ' 个待处理运行超出列表上限。';
  }
  return '当前仅展示最近有界列表，另有 ' + String(unlisted.questions) + ' 个未回答提问超出列表上限。';
}

export function workflowRunProgressSummary(progress: WorkflowRunProgress | undefined): string {
  if (progress === undefined) return '';
  const parts: string[] = [];
  if (progress.done > 0) {
    parts.push('已完成 ' + String(progress.done) + ' 步');
  }
  if (progress.failed > 0) {
    parts.push('失败 ' + String(progress.failed) + ' 步');
  }
  if (progress.step !== null) {
    const stepName = progress.step.name.replace(/[-_]/g, ' ').trim() || progress.step.name;
    const prefix = progress.step.status === 'running' ? '当前：' : '最近：';
    parts.push(prefix + stepName);
  }
  return parts.join(' · ');
}

export function parseWorkflowRunsAbout(raw: Object): WorkflowRunsAboutResult {
  const root = record(raw);
  return {
    runs: compactArray(root.runs, parseWorkflowRun),
    questions: compactArray(root.questions, parseWorkflowQuestion)
  };
}

const snapshotTokens: WeakMap<Object, number> = new WeakMap<Object, number>();
let nextSnapshotToken: number = 0;

function snapshotRevision(snapshot: WorkflowRunsSnapshot): number {
  const existing = snapshotTokens.get(snapshot);
  if (existing !== undefined) return existing;
  nextSnapshotToken += 1;
  snapshotTokens.set(snapshot, nextSnapshotToken);
  return nextSnapshotToken;
}

export function workflowRunRefreshKey(
  snapshot: WorkflowRunsSnapshot | undefined,
  runId: string
): string {
  if (snapshot === undefined) return 'empty:' + runId;
  const run = snapshot.runs.find((candidate: WorkflowRun) => candidate.runId === runId);
  if (run !== undefined && run.endedAt !== null) {
    return 'ended:' + run.runId + ':' + run.updatedAt;
  }
  const rev = snapshotRevision(snapshot);
  if (run === undefined) return 'live:' + runId + ':missing:' + String(rev);
  return 'live:' + run.runId + ':' + run.updatedAt + ':' + String(rev);
}

export function readWorkflowQuestion(question: WorkflowQuestion): WorkflowQuestionView {
  const req = optionalRecord(question.request);
  const rawChoices = req ? req.choices : undefined;
  const rawDetails = req ? req.choiceDetails : undefined;
  const rawLinks = req ? req.links : undefined;
  const detailRows: Record<string, Object>[] = [];
  if (Array.isArray(rawDetails)) {
    const arr = rawDetails as Object[];
    for (let i = 0; i < arr.length; i += 1) {
      const item = optionalRecord(arr[i]);
      if (item) detailRows.push(item);
    }
  }
  const findDetail = (value: string): Record<string, Object> | undefined => {
    for (let i = 0; i < detailRows.length; i += 1) {
      if (detailRows[i].value === value) return detailRows[i];
    }
    return undefined;
  };
  const choices: WorkflowQuestionChoice[] = [];
  if (Array.isArray(rawChoices)) {
    const arr = rawChoices as Object[];
    for (let i = 0; i < arr.length; i += 1) {
      if (typeof arr[i] !== 'string') continue;
      const value = arr[i] as string;
      const detail = findDetail(value);
      choices.push({
        value,
        description: detail ? nonEmptyText(detail.description) : null,
        requireReason: detail !== undefined && detail.requireReason === true
      });
    }
  }
  const dataObj = optionalRecord(req ? req.data : undefined);
  const links: WorkflowQuestionLink[] = [];
  if (Array.isArray(rawLinks)) {
    const arr = rawLinks as Object[];
    for (let i = 0; i < arr.length; i += 1) {
      const linkObj = optionalRecord(arr[i]);
      if (!linkObj) continue;
      const label = nonEmptyText(linkObj.label);
      const safeUrl = typeof linkObj.url === 'string' ? workflowSafeWebUrl(linkObj.url) : null;
      if (label !== null && safeUrl !== null) {
        links.push({ label, url: safeUrl });
      }
    }
  }
  return {
    title: nonEmptyText(req ? req.title : undefined) ?? question.name,
    choices,
    body: dataObj ? nonEmptyText(dataObj.body) : null,
    links
  };
}

export function workflowAnswer(result: Object | null | undefined): WorkflowAnswerView | null {
  const row = optionalRecord(result);
  if (!row || typeof row.choice !== 'string') return null;
  return {
    choice: row.choice,
    reason: nonEmptyText(row.reason),
    answeredBy: nonEmptyText(row.answeredBy),
    answeredBySession: nonEmptyText(row.answeredBySession),
    answeredAt: nonEmptyText(row.answeredAt)
  };
}

export function workflowWithdrawal(result: Object | null | undefined): WorkflowWithdrawalView | null {
  const row = optionalRecord(result);
  const withdrawn = optionalRecord(row ? row.withdrawn : undefined);
  if (!withdrawn || typeof withdrawn.by !== 'string') return null;
  return {
    by: withdrawn.by,
    reason: nonEmptyText(withdrawn.reason)
  };
}

export function isOwnWorkflowAnswer(
  answer: WorkflowAnswerView,
  sessionId: string | null | undefined
): boolean {
  return answer.answeredBySession !== null &&
    sessionId !== null &&
    sessionId !== undefined &&
    answer.answeredBySession === sessionId;
}

export function workflowNeedsYouCount(
  snapshot: WorkflowRunsSnapshot | undefined,
  counts?: WorkflowCounts | undefined
): number {
  if (counts !== undefined) {
    return nonNegativeInt(counts.needsYou, 0);
  }
  if (snapshot === undefined) return 0;
  let pausedRunsCount = 0;
  for (let i = 0; i < snapshot.runs.length; i += 1) {
    if (snapshot.runs[i].status === 'paused') {
      pausedRunsCount += 1;
    }
  }
  const unlistedCount = snapshot.unlisted !== undefined
    ? Math.max(
        nonNegativeInt(snapshot.unlisted.runs, 0),
        nonNegativeInt(snapshot.unlisted.questions, 0)
      )
    : 0;
  return snapshot.questions.length + pausedRunsCount + unlistedCount;
}

function needsPerson(node: WorkflowRunNode): boolean {
  if (node.questions.length > 0 || node.run.status === 'paused') return true;
  for (let i = 0; i < node.children.length; i += 1) {
    if (needsPerson(node.children[i])) return true;
  }
  return false;
}

export function listedWorkflowRuns(runs: WorkflowRun[], showSkipped: boolean): ListedWorkflowRuns {
  let skipped = 0;
  const visible: WorkflowRun[] = [];
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    const hidden = run.status === 'skipped' && run.parentRunId === null;
    if (hidden) skipped += 1;
    if (showSkipped || !hidden) visible.push(run);
  }
  return { runs: visible, skipped };
}

export function groupWorkflowRuns(
  workflows: WorkflowSummary[],
  runs: WorkflowRun[],
  questions: WorkflowQuestion[]
): WorkflowRunGroups {
  const listed = new Set<string>();
  for (let i = 0; i < runs.length; i += 1) {
    listed.add(runs[i].runId);
  }
  const childrenOf = new Map<string, WorkflowRun[]>();
  const roots: WorkflowRun[] = [];
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    if (run.parentRunId === null || !listed.has(run.parentRunId) || run.parentRunId === run.runId) {
      roots.push(run);
      continue;
    }
    const siblings = childrenOf.get(run.parentRunId);
    if (siblings) siblings.push(run);
    else childrenOf.set(run.parentRunId, [run]);
  }
  const buildNode = (run: WorkflowRun, visiting: Set<string>): WorkflowRunNode => {
    const runQuestions: WorkflowQuestion[] = [];
    for (let i = 0; i < questions.length; i += 1) {
      if (questions[i].runId === run.runId) runQuestions.push(questions[i]);
    }
    const rawChildren = childrenOf.get(run.runId);
    const children: WorkflowRunNode[] = [];
    if (rawChildren && rawChildren.length > 0) {
      const sorted = rawChildren.slice().sort((left: WorkflowRun, right: WorkflowRun): number =>
        left.startedAt.localeCompare(right.startedAt)
      );
      visiting.add(run.runId);
      for (let i = 0; i < sorted.length; i += 1) {
        if (!visiting.has(sorted[i].runId)) {
          children.push(buildNode(sorted[i], visiting));
        }
      }
      visiting.delete(run.runId);
    }
    return { run, questions: runQuestions, children };
  };
  const needsYou: WorkflowRunNode[] = [];
  const sections = new Map<string, SectionBucket>();
  const sectionOf = (name: string): SectionBucket => {
    const known = sections.get(name);
    if (known) return known;
    const made: SectionBucket = { active: [], finished: [] };
    sections.set(name, made);
    return made;
  };
  for (let i = 0; i < roots.length; i += 1) {
    const rootNode = buildNode(roots[i], new Set<string>());
    if (needsPerson(rootNode)) {
      needsYou.push(rootNode);
    } else if (rootNode.run.endedAt === null) {
      sectionOf(rootNode.run.workflow).active.push(rootNode);
    } else {
      sectionOf(rootNode.run.workflow).finished.push(rootNode);
    }
  }
  const registered = new Map<string, WorkflowSummary>();
  for (let i = 0; i < workflows.length; i += 1) {
    registered.set(workflows[i].name, workflows[i]);
  }
  const hasRuns = new Set<string>();
  for (let i = 0; i < runs.length; i += 1) {
    hasRuns.add(runs[i].workflow);
  }
  const hasRootRuns = new Set<string>();
  for (let i = 0; i < roots.length; i += 1) {
    hasRootRuns.add(roots[i].workflow);
  }
  const nameSet = new Set<string>();
  for (const name of Array.from(sections.keys())) nameSet.add(name);
  for (const name of Array.from(registered.keys())) nameSet.add(name);
  for (const name of Array.from(hasRuns.values())) nameSet.add(name);
  const rank = (name: string): number => {
    const bucket = sections.get(name);
    if (bucket !== undefined && bucket.active.length > 0) return 0;
    return bucket !== undefined && bucket.finished.length > 0 ? 1 : 2;
  };
  const workflowSections: WorkflowSection[] = [];
  for (const name of Array.from(nameSet.values())) {
    const reg = registered.get(name);
    const bucket = sections.get(name);
    workflowSections.push({
      name,
      triggers: reg ? reg.triggers : null,
      active: bucket ? bucket.active : [],
      finished: bucket ? bucket.finished : [],
      invokedOnly: hasRuns.has(name) && !hasRootRuns.has(name),
      neverRan: !hasRuns.has(name)
    });
  }
  workflowSections.sort((left: WorkflowSection, right: WorkflowSection): number => {
    const diff = rank(left.name) - rank(right.name);
    return diff !== 0 ? diff : left.name.localeCompare(right.name);
  });
  return { needsYou, workflows: workflowSections };
}

function flattenWorkflowRunNodes(nodes: WorkflowRunNode[]): WorkflowRunNode[] {
  const result: WorkflowRunNode[] = [];
  const visit = (list: WorkflowRunNode[]): void => {
    for (let i = 0; i < list.length; i += 1) {
      result.push(list[i]);
      if (list[i].children.length > 0) visit(list[i].children);
    }
  };
  visit(nodes);
  return result;
}

export function allWorkflowRunNodes(groups: WorkflowRunGroups): WorkflowRunNode[] {
  const roots: WorkflowRunNode[] = groups.needsYou.slice();
  for (let i = 0; i < groups.workflows.length; i += 1) {
    const section = groups.workflows[i];
    for (let j = 0; j < section.active.length; j += 1) roots.push(section.active[j]);
    for (let j = 0; j < section.finished.length; j += 1) roots.push(section.finished[j]);
  }
  return flattenWorkflowRunNodes(roots);
}

export function defaultWorkflowRunId(groups: WorkflowRunGroups): string | null {
  const waitingNodes = flattenWorkflowRunNodes(groups.needsYou);
  for (let i = 0; i < waitingNodes.length; i += 1) {
    const node = waitingNodes[i];
    if (node.questions.length > 0 || node.run.status === 'paused') {
      return node.run.runId;
    }
  }
  for (let i = 0; i < groups.workflows.length; i += 1) {
    const section = groups.workflows[i];
    if (section.active.length > 0) return section.active[0].run.runId;
  }
  const finished: WorkflowRunNode[] = [];
  for (let i = 0; i < groups.workflows.length; i += 1) {
    const section = groups.workflows[i];
    for (let j = 0; j < section.finished.length; j += 1) {
      finished.push(section.finished[j]);
    }
  }
  if (finished.length === 0) return null;
  finished.sort((left: WorkflowRunNode, right: WorkflowRunNode): number =>
    right.run.updatedAt.localeCompare(left.run.updatedAt)
  );
  return finished[0].run.runId;
}

export function workflowTriggerLine(section: WorkflowSection): string {
  if (section.triggers === null) return '此服务端已取消注册';
  if (section.invokedOnly) return '由其他工作流调用';
  return section.triggers.length === 0
    ? '手动启动'
    : '触发条件：' + section.triggers.join('、');
}

function sortNodesByUpdatedDesc(nodes: WorkflowRunNode[]): WorkflowRunNode[] {
  return nodes.slice().sort((left: WorkflowRunNode, right: WorkflowRunNode): number =>
    right.run.updatedAt.localeCompare(left.run.updatedAt)
  );
}

export function workflowRunLists(groups: WorkflowRunGroups): WorkflowRunLists {
  const needsYou = sortNodesByUpdatedDesc(groups.needsYou);
  const runningRaw: WorkflowRunNode[] = [];
  const finishedRaw: WorkflowRunNode[] = [];
  for (let i = 0; i < groups.workflows.length; i += 1) {
    const section = groups.workflows[i];
    for (let j = 0; j < section.active.length; j += 1) runningRaw.push(section.active[j]);
    for (let j = 0; j < section.finished.length; j += 1) finishedRaw.push(section.finished[j]);
  }
  const running = sortNodesByUpdatedDesc(runningRaw);
  const finished = sortNodesByUpdatedDesc(finishedRaw);
  const result: WorkflowRunLists = {
    'needs-you': needsYou,
    'running': running,
    'all': needsYou.concat(running, finished)
  };
  return result;
}

export function workflowRunsForTab(lists: WorkflowRunLists, tab: WorkflowListTab): WorkflowRunNode[] {
  if (tab === 'needs-you') return lists['needs-you'];
  if (tab === 'running') return lists['running'];
  return lists['all'];
}

export function workflowRunInvolves(node: WorkflowRunNode, workflow: string): boolean {
  if (node.run.workflow === workflow) return true;
  for (let i = 0; i < node.children.length; i += 1) {
    if (workflowRunInvolves(node.children[i], workflow)) return true;
  }
  return false;
}

export function defaultWorkflowListTab(groups: WorkflowRunGroups): WorkflowListTab {
  if (groups.needsYou.length > 0) return 'needs-you';
  for (let i = 0; i < groups.workflows.length; i += 1) {
    if (groups.workflows[i].active.length > 0) return 'running';
  }
  return 'all';
}

function workflowListedKind(
  workflows: WorkflowSummary[],
  node: WorkflowRunNode,
  question: WorkflowQuestion
): string {
  const kind = question.kind;
  if (kind === undefined || kind === WORKFLOW_OTHER_KIND) {
    return WORKFLOW_OTHER_KIND;
  }
  const workflow = workflows.find((item: WorkflowSummary) => item.name === node.run.workflow);
  const declared = workflow && Array.isArray(workflow.asks) ? workflow.asks : [];
  for (let i = 0; i < declared.length; i += 1) {
    if (declared[i].kind === kind) return kind;
  }
  return WORKFLOW_OTHER_KIND;
}

export function workflowRunAskingKind(
  workflows: WorkflowSummary[],
  nodes: WorkflowRunNode[],
  kind: string
): WorkflowRunNode | null {
  const flat = flattenWorkflowRunNodes(nodes);
  for (let i = 0; i < flat.length; i += 1) {
    const node = flat[i];
    for (let j = 0; j < node.questions.length; j += 1) {
      if (workflowListedKind(workflows, node, node.questions[j]) === kind) {
        return node;
      }
    }
  }
  return null;
}

export function workflowQuestionKinds(
  sources: WorkflowQuestionKindSource[],
  picked: string | null = null
): WorkflowQuestionKind[] {
  const pickedKind: string | null = picked !== null && picked !== undefined ? picked : null;
  const counts = new Map<string, number>();
  const labels = new Map<string, string>();
  for (let s = 0; s < sources.length; s += 1) {
    const source = sources[s];
    const flat = flattenWorkflowRunNodes(source.nodes);
    for (let i = 0; i < flat.length; i += 1) {
      const node = flat[i];
      for (let j = 0; j < node.questions.length; j += 1) {
        const kind = workflowListedKind(source.workflows, node, node.questions[j]);
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
      }
    }
    for (let i = 0; i < source.workflows.length; i += 1) {
      const asks = Array.isArray(source.workflows[i].asks) ? source.workflows[i].asks : [];
      for (let j = 0; j < asks.length; j += 1) {
        if (asks[j].kind !== WORKFLOW_OTHER_KIND && !labels.has(asks[j].kind)) {
          labels.set(asks[j].kind, asks[j].label);
        }
      }
    }
  }
  if (pickedKind !== null && !counts.has(pickedKind)) {
    counts.set(pickedKind, 0);
  }
  const other = counts.get(WORKFLOW_OTHER_KIND);
  counts.delete(WORKFLOW_OTHER_KIND);
  if (counts.size === 0 && pickedKind === null) return [];
  const orderSet = new Set<string>();
  for (const key of Array.from(labels.keys())) orderSet.add(key);
  for (const key of Array.from(counts.keys())) orderSet.add(key);
  const result: WorkflowQuestionKind[] = [];
  for (const kind of Array.from(orderSet.values())) {
    const count = counts.get(kind);
    if (count !== undefined) {
      result.push({ kind, label: labels.get(kind) ?? kind, count });
    }
  }
  if (other !== undefined) {
    result.push({ kind: WORKFLOW_OTHER_KIND, label: null, count: other });
  }
  return result;
}

export function workflowRunAsksKind(
  workflows: WorkflowSummary[],
  node: WorkflowRunNode,
  kind: string
): boolean {
  return workflowRunAskingKind(workflows, [node], kind) !== null;
}

export function workflowChip(name: string): WorkflowChipView {
  const parts = name.split(/[^\p{L}\p{N}]+/u).filter((part: string) => part !== '');
  let letters = '';
  if (parts.length > 1) {
    const first = Array.from(parts[0]);
    const second = Array.from(parts[1]);
    letters = (first[0] ?? '') + (second[0] ?? '');
  } else {
    const chars = Array.from(parts.length === 1 ? parts[0] : name);
    letters = chars.slice(0, 2).join('');
  }
  let hash = 0;
  const nameChars = Array.from(name);
  for (let i = 0; i < nameChars.length; i += 1) {
    const cp = nameChars[i].codePointAt(0) ?? 0;
    hash = (hash * 31 + cp) % 9973;
  }
  return { letters: letters.toUpperCase(), tone: hash % CHIP_TONES };
}

export function workflowRunState(node: WorkflowRunNode): WorkflowRunStateView {
  if (node.questions.length > 0) {
    return { word: '待处理', tone: 'input' };
  }
  const run = node.run;
  if (run.status === 'paused') {
    return { word: '已暂停', tone: 'failed' };
  }
  if (run.status === 'running') {
    return { word: '运行中', tone: 'working' };
  }
  if (run.status === 'waiting') {
    const detail = run.detail ?? '';
    if (detail.startsWith('agent ')) {
      return { word: '运行中', tone: 'working' };
    }
    if (detail.startsWith('sleep ')) {
      return { word: '休眠中', tone: 'quiet' };
    }
    if (detail.startsWith('queue ')) {
      return { word: '排队中', tone: 'quiet' };
    }
    for (let i = 0; i < node.children.length; i += 1) {
      if (needsPerson(node.children[i])) {
        return { word: '待处理', tone: 'input' };
      }
    }
    return { word: '等待中', tone: 'quiet' };
  }
  if (run.status === 'completed') {
    return { word: '已完成', tone: 'done' };
  }
  if (run.status === 'stopped') {
    return { word: '已停止', tone: 'quiet' };
  }
  if (run.status === 'skipped') {
    return { word: '已跳过', tone: 'quiet' };
  }
  if (run.status === 'cancelled') {
    return { word: '已取消', tone: 'quiet' };
  }
  for (let i = 0; i < node.children.length; i += 1) {
    if (needsPerson(node.children[i])) {
      return { word: '待处理', tone: 'input' };
    }
  }
  return { word: run.status || '等待中', tone: 'quiet' };
}

export function workflowQueueAheadText(ahead: number | undefined): string {
  if (ahead === undefined || !Number.isFinite(ahead) || ahead <= 0) {
    return '排队中，即将执行';
  }
  return '排队中，前方 ' + String(Math.floor(ahead)) + ' 项';
}

function firstLine(raw: string): string {
  const trimmed = raw.trim();
  const idx = trimmed.indexOf('\n');
  return (idx >= 0 ? trimmed.slice(0, idx) : trimmed).trim();
}

export function workflowResultLines(result: Object | null | undefined): WorkflowResultLine[] {
  if (result === null || result === undefined) return [];
  if (typeof result !== 'object') {
    return [{ label: null, value: String(result) }];
  }
  if (Array.isArray(result)) {
    return [{ label: null, value: JSON.stringify(result) }];
  }
  const obj = result as Record<string, Object>;
  const keys = Object.keys(obj);
  const lines: WorkflowResultLine[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const value = obj[key];
    lines.push({
      label: key,
      value: typeof value === 'string' ? value : JSON.stringify(value)
    });
  }
  return lines;
}

export function workflowRunNow(node: WorkflowRunNode, queueAhead?: number): string {
  const run = node.run;
  const detail = run.detail !== null ? run.detail.trim() : '';
  if (node.questions.length > 0) {
    const title = readWorkflowQuestion(node.questions[0]).title;
    const more = node.questions.length - 1;
    return more > 0
      ? '提问：' + title + ' 等 ' + String(node.questions.length) + ' 项'
      : '提问：' + title;
  }
  const below = flattenWorkflowRunNodes(node.children);
  let holding: WorkflowRunNode | undefined = undefined;
  for (let i = 0; i < below.length; i += 1) {
    if (below[i].questions.length > 0 || below[i].run.status === 'paused') {
      holding = below[i];
      break;
    }
  }
  if (run.status === 'paused') {
    if (detail !== '') return firstLine(detail);
    if (run.resumesAt !== null && run.resumesAt.trim() !== '') {
      return '步骤失败，将于 ' + run.resumesAt + ' 自动恢复';
    }
    return '某个步骤执行失败';
  }
  if (run.status === 'running') {
    return '正在执行步骤';
  }
  if (run.status === 'waiting') {
    if (holding !== undefined) {
      return holding.run.title + '：' + workflowRunNow(holding);
    }
    if (detail.startsWith('agent ')) {
      return detail.slice(6) + ' 正在处理';
    }
    if (detail.startsWith('sleep ')) {
      const stepName = detail.slice(6);
      if (run.resumesAt !== null && run.resumesAt.trim() !== '') {
        return '休眠于 ' + stepName + '（唤醒：' + run.resumesAt + '）';
      }
      return '休眠于 ' + stepName;
    }
    if (detail.startsWith('queue ')) {
      const pool = detail.slice(6);
      if (queueAhead !== undefined && Number.isFinite(queueAhead)) {
        const count = Math.floor(queueAhead);
        return count > 0
          ? '排队等待 ' + pool + '（前方 ' + String(count) + ' 项）'
          : '排队等待 ' + pool + '（即将执行）';
      }
      return '排队等待 ' + pool;
    }
    const openChildren: WorkflowRunNode[] = [];
    for (let i = 0; i < below.length; i += 1) {
      if (below[i].run.endedAt === null) openChildren.push(below[i]);
    }
    if (openChildren.length === 1) {
      return '正在运行 ' + openChildren[0].run.title;
    }
    if (openChildren.length > 1) {
      return String(openChildren.length) + ' 个子运行进行中';
    }
    return detail === '' ? '等待中' : '等待 ' + detail;
  }
  if (run.status === 'completed') {
    const lines = workflowResultLines(run.result);
    if (lines.length === 0) return '已完成';
    const first = lines[0];
    return firstLine(first.label === null ? first.value : first.label + '：' + first.value);
  }
  if (run.status === 'stopped' || run.status === 'skipped' || run.status === 'cancelled') {
    return detail === '' ? '已提前结束' : firstLine(detail);
  }
  return detail === '' ? (run.status || '等待中') : firstLine(detail);
}

function parseTimeMs(iso: string, fallback: number): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : fallback;
}

function openEnd(beat: WorkflowBeat): number {
  return beat.status === 'running' ? Number.POSITIVE_INFINITY : beat.endMs;
}

function beatsOverlap(left: WorkflowBeat, right: WorkflowBeat): boolean {
  return left !== right && left.startMs < openEnd(right) && right.startMs < openEnd(left);
}

export function buildWorkflowTimeline(
  run: WorkflowTimelineRunInput,
  steps: WorkflowStep[],
  children: WorkflowRun[],
  nowMs: number = Date.now()
): WorkflowTimeline {
  const childByStep = new Map<string, WorkflowRun>();
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.parentRunId === run.runId && child.parentStep !== null) {
      childByStep.set(child.parentStep, child);
    }
  }
  const safeNowInput = Number.isFinite(nowMs) ? nowMs : 0;
  const startMs = parseTimeMs(run.startedAt, safeNowInput);
  let effectiveNow = Math.max(safeNowInput, startMs);
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const point = parseTimeMs(step.endedAt ?? step.startedAt, startMs);
    if (point > effectiveNow) effectiveNow = point;
  }
  const runEndMs = run.endedAt === null ? effectiveNow : parseTimeMs(run.endedAt, effectiveNow);
  const rows: WorkflowTimelineRow[] = [];
  const beats: WorkflowBeat[] = [];
  let quick: WorkflowStep[] = [];

  const flushQuick = (): void => {
    if (quick.length === 0) return;
    const first = quick[0];
    const last = quick[quick.length - 1];
    const qStart = parseTimeMs(first.startedAt, startMs);
    const qEnd = Math.max(qStart, parseTimeMs(last.endedAt ?? last.startedAt, qStart));
    rows.push({
      kind: 'quick',
      steps: quick,
      startMs: qStart,
      endMs: qEnd
    });
    quick = [];
  };

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (step.kind === 'step' && step.rawKind === undefined && step.name.endsWith('/start')) {
      const waitName = step.name.slice(0, step.name.length - '/start'.length);
      if (childByStep.has(waitName)) continue;
    }
    const stepStart = parseTimeMs(step.startedAt, startMs);
    const stepEnd = step.endedAt === null ? effectiveNow : parseTimeMs(step.endedAt, stepStart);
    const childRun = step.kind === 'wait' ? (childByStep.get(step.name) ?? null) : null;
    const isBeat =
      step.rawKind !== undefined ||
      (step.kind !== 'step' && step.kind !== 'queue') ||
      step.status !== 'completed' ||
      step.attempts > 1 ||
      stepEnd - stepStart >= WORKFLOW_QUICK_STEP_MS;
    if (!isBeat) {
      quick.push(step);
      continue;
    }
    flushQuick();
    const beat: WorkflowBeat = {
      kind: childRun === null ? step.kind : 'run',
      name: step.name,
      status: step.status,
      attempts: step.attempts,
      detail: step.detail,
      result: step.result,
      said: step.said,
      ahead: step.ahead,
      startMs: stepStart,
      endMs: Math.max(stepStart, stepEnd),
      thread: step.threadId === null
        ? null
        : { threadId: step.threadId, environmentId: step.environmentId },
      childRun,
      parallel: false
    };
    beats.push(beat);
    rows.push(beat);
  }
  flushQuick();

  const finalRows: WorkflowTimelineRow[] = [];
  let maxEndMs = Math.max(runEndMs, startMs + 1);
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.kind === 'quick') {
      finalRows.push(row);
      continue;
    }
    if (row.endMs > maxEndMs) maxEndMs = row.endMs;
    let parallel = false;
    for (let j = 0; j < beats.length; j += 1) {
      if (beatsOverlap(row, beats[j])) {
        parallel = true;
        break;
      }
    }
    finalRows.push({
      kind: row.kind,
      name: row.name,
      status: row.status,
      attempts: row.attempts,
      detail: row.detail,
      result: row.result,
      said: row.said,
      ahead: row.ahead,
      startMs: row.startMs,
      endMs: row.endMs,
      thread: row.thread,
      childRun: row.childRun,
      parallel
    });
  }
  return { rows: finalRows, startMs, endMs: maxEndMs };
}

export function buildWorkflowFeed(timeline: WorkflowTimeline): WorkflowFeedRow[] {
  const rows: WorkflowFeedRow[] = [];
  let together: WorkflowBeat[] = [];
  let until = 0;
  const flush = (): void => {
    if (together.length === 1) {
      rows.push(together[0]);
    } else if (together.length > 1) {
      rows.push({ kind: 'together', beats: together });
    }
    together = [];
  };
  for (let i = 0; i < timeline.rows.length; i += 1) {
    const row = timeline.rows[i];
    if (row.kind === 'quick') {
      flush();
      rows.push(row);
      continue;
    }
    if (together.length > 0 && row.parallel && row.startMs < until) {
      together.push(row);
      until = Math.max(until, openEnd(row));
      continue;
    }
    flush();
    together = [row];
    until = openEnd(row);
  }
  flush();
  return rows;
}

function beatsOf(rows: WorkflowFeedRow[]): WorkflowBeat[] {
  const result: WorkflowBeat[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.kind === 'quick') continue;
    if (row.kind === 'together') {
      for (let j = 0; j < row.beats.length; j += 1) result.push(row.beats[j]);
    } else {
      result.push(row);
    }
  }
  return result;
}

export function workflowPausedBeat(
  rows: WorkflowFeedRow[],
  status: WorkflowRunStatus
): WorkflowBeat | null {
  if (status !== 'paused') return null;
  const beats = beatsOf(rows);
  let failed: WorkflowBeat | undefined = undefined;
  for (let i = beats.length - 1; i >= 0; i -= 1) {
    if (beats[i].status === 'failed') {
      failed = beats[i];
      break;
    }
  }
  if (failed === undefined) return null;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.kind === 'together') {
      for (let j = 0; j < row.beats.length; j += 1) {
        const beat = row.beats[j];
        if (beat !== failed && beat.startMs >= failed.endMs) return null;
      }
    } else if (row !== failed && row.startMs >= failed.endMs) {
      return null;
    }
  }
  return failed;
}

export function workflowFlowFocus(
  rows: WorkflowFeedRow[],
  status: WorkflowRunStatus,
  ended: boolean,
  questions: string[]
): string | null {
  const beats = beatsOf(rows);
  if (questions.length > 0) {
    for (let i = 0; i < beats.length; i += 1) {
      const beat = beats[i];
      if (beat.kind === 'ask' && beat.status === 'running' && questions.includes(beat.name)) {
        return 'step:' + beat.name;
      }
    }
    return 'question:' + questions[0];
  }
  if (status === 'paused') {
    const failed = workflowPausedBeat(rows, status);
    return failed === null ? 'pause' : 'step:' + failed.name;
  }
  if (ended) return 'end';
  for (let i = beats.length - 1; i >= 0; i -= 1) {
    if (beats[i].status === 'running') {
      return 'step:' + beats[i].name;
    }
  }
  if (beats.length === 0) return null;
  return 'step:' + beats[beats.length - 1].name;
}

function keyToWords(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
}

function factValue(value: Object | null | undefined): string | null {
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') {
    const cleaned = value.trim();
    return cleaned !== '' && cleaned.length <= FACT_LENGTH && !cleaned.includes('\n') ? cleaned : null;
  }
  if (Array.isArray(value)) {
    const arr = value as Object[];
    if (arr.length === 0 || arr.length > 4) return null;
    const parts: string[] = [];
    for (let i = 0; i < arr.length; i += 1) {
      const part = factValue(arr[i]);
      if (part === null) return null;
      parts.push(part);
    }
    const joined = parts.join(', ');
    return joined.length <= FACT_LENGTH ? joined : null;
  }
  return null;
}

export function workflowAgentSummary(beat: WorkflowAgentSummaryInput): WorkflowAgentSummaryView {
  const result = beat.result;
  const kept = beat.said !== null ? beat.said.trim() : '';
  if (typeof result === 'string') {
    const trimmed = result.trim();
    return { said: kept !== '' ? kept : (trimmed === '' ? null : trimmed), facts: [] };
  }
  const obj = optionalRecord(result);
  if (!obj) {
    return { said: kept === '' ? null : kept, facts: [] };
  }
  const keys = Object.keys(obj);
  let longestProse: string | null = null;
  if (kept === '') {
    let bestLen = -1;
    for (let i = 0; i < keys.length; i += 1) {
      const val = obj[keys[i]];
      if (typeof val === 'string' && val.trim().length >= PROSE_LENGTH && val.length > bestLen) {
        bestLen = val.length;
        longestProse = val.trim();
      }
    }
  }
  const facts: WorkflowAgentFact[] = [];
  for (let i = 0; i < keys.length && facts.length < FACTS_SHOWN; i += 1) {
    const key = keys[i];
    const textVal = factValue(obj[key]);
    if (textVal !== null) {
      facts.push({ label: keyToWords(key), value: textVal });
    }
  }
  return {
    said: kept !== '' ? kept : longestProse,
    facts
  };
}

export function workflowSaidStart(said: string, limit: number): string | null {
  if (!Number.isFinite(limit) || limit <= 0) return '';
  const maxLen = Math.floor(limit);
  if (said.length <= maxLen) return null;
  const paragraphs = said.split(/\n{2,}/);
  let kept = paragraphs[0];
  for (let i = 1; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    if (kept.length + paragraph.length + 2 > maxLen) break;
    kept = kept + '\n\n' + paragraph;
  }
  if (kept.length > maxLen * 2) {
    const space = kept.lastIndexOf(' ', maxLen);
    const before = kept.charCodeAt(maxLen - 1);
    const highSurrogateLast = before >= 0xd800 && before <= 0xdbff;
    const end = space > 0 ? space : (highSurrogateLast ? maxLen - 1 : maxLen);
    kept = kept.slice(0, end) + '…';
  }
  return kept === said ? null : kept;
}

export function workflowStepTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0s';
  if (ms < 9950 && ms % 1000 !== 0) {
    return (Math.max(ms, 100) / 1000).toFixed(1) + 's';
  }
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return String(totalSeconds) + 's';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours === 0) return String(minutes) + 'm ' + String(seconds) + 's';
  if (minutes > 0) return String(hours) + 'h ' + String(minutes) + 'm ' + String(seconds) + 's';
  return seconds > 0 ? String(hours) + 'h ' + String(seconds) + 's' : String(hours) + 'h';
}

export function workflowOneLine(rawText: string): string {
  let fence: string | null = null;
  let fenceQuoteDepth = 0;
  let indented: string | undefined = undefined;
  let picked: string | undefined = undefined;
  const lines = rawText.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const candidate = lines[i];
    const quoteMatch = /^(?: {0,3}>[ \t]?)+/.exec(candidate);
    const quote = quoteMatch ? quoteMatch[0] : '';
    const quoteDepth = quote.replace(/[^>]/g, '').length;
    const content = candidate.slice(quote.length);
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/.exec(content);
    const marker = fenceMatch ? fenceMatch[1] : undefined;
    const rest = fenceMatch ? fenceMatch[2] : undefined;
    if (quoteDepth < fenceQuoteDepth) fence = null;
    if (fence !== null) {
      if (
        quoteDepth === fenceQuoteDepth &&
        marker !== undefined &&
        marker.startsWith(fence) &&
        /^[ \t]*\r?$/.test(rest ?? '')
      ) {
        fence = null;
      }
      continue;
    }
    if (marker !== undefined && !(marker[0] === '`' && rest !== undefined && rest.includes('`'))) {
      fence = marker;
      fenceQuoteDepth = quoteDepth;
      continue;
    }
    if (
      /^\s*$/.test(content) ||
      /^ {0,3}#{1,6}(?:[ \t]|\r?$)/.test(content) ||
      /^[ \t]*\|/.test(candidate)
    ) {
      continue;
    }
    if (!/^(?: {4}| {0,3}\t)/.test(content)) {
      picked = candidate.trim();
      break;
    }
    if (indented === undefined) indented = candidate.trim();
  }
  const line = picked ?? indented ?? '';
  const code: string[] = [];
  const plain = line
    .replace(/^(?:>\s*)+/, '')
    .replace(/^([-*]|\d+\.)\s+/, '')
    .replace(/(`+)(.+?)\1(?!`)/g, (_m: string, _ticks: string, inner: string): string => {
      code.push(inner);
      return '\0' + String(code.length - 1) + '\0';
    })
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(?<![\p{L}\p{M}\p{N}_/])(__|_)(\S(?:.*?\S)?)\1(?![\p{L}\p{M}\p{N}_/])/gu, '$2')
    .replace(/(\*\*|\*)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/\0(\d+)\0/g, (match: string, index: string): string => {
      const idx = Number(index);
      return idx >= 0 && idx < code.length ? code[idx] : match;
    });
  const end = plain.search(/[.!?](\s|$)/);
  return end === -1 ? plain : plain.slice(0, end + 1);
}

export function workflowReferencePullRequest(ref: WorkflowRunSubject): WorkflowPullRequestRef | null {
  if (ref.kind !== WORKFLOW_REFERENCE_KIND_PULL_REQUEST) return null;
  const addr = optionalRecord(ref.address);
  if (!addr) return null;
  const projectId = trimmedNonEmpty(addr.projectId);
  const repository = trimmedNonEmpty(addr.repository);
  const num = addr.number;
  if (projectId === null || repository === null ||
    typeof num !== 'number' || !Number.isSafeInteger(num) || num <= 0) {
    return null;
  }
  const result: WorkflowPullRequestRef = { projectId, repository, number: num };
  if (addr.host !== undefined && addr.host !== null) {
    const host = trimmedNonEmpty(addr.host);
    if (host === null) return null;
    result.host = host;
  }
  return result;
}

export function workflowReferenceIssue(ref: WorkflowRunSubject): WorkflowIssueRef | null {
  if (ref.kind !== WORKFLOW_REFERENCE_KIND_ISSUE) return null;
  const addr = optionalRecord(ref.address);
  if (!addr) return null;
  const projectId = trimmedNonEmpty(addr.projectId);
  const tracker = trimmedNonEmpty(addr.tracker);
  const scope = trimmedNonEmpty(addr.scope);
  const key = trimmedNonEmpty(addr.key);
  if (projectId === null || tracker === null || scope === null || key === null) return null;
  if (tracker.length > 64 || !/^[a-z][a-z0-9-]*$/.test(tracker)) return null;
  const result: WorkflowIssueRef = { projectId, tracker, scope, key };
  if (addr.host !== undefined && addr.host !== null) {
    const host = trimmedNonEmpty(addr.host);
    if (host === null) return null;
    result.host = host;
  }
  return result;
}

export function workflowReferenceThreadId(ref: WorkflowRunSubject): string | null {
  if (ref.kind !== WORKFLOW_REFERENCE_KIND_THREAD) return null;
  const addr = optionalRecord(ref.address);
  return addr ? trimmedNonEmpty(addr.threadId) : null;
}

export function workflowReferenceLabel(ref: WorkflowRunSubject): string {
  const pullRequest = workflowReferencePullRequest(ref);
  if (pullRequest !== null) return '#' + String(pullRequest.number);
  const issue = workflowReferenceIssue(ref);
  if (issue !== null) return /^\d+$/.test(issue.key) ? '#' + issue.key : issue.key;
  if (ref.title !== '') return ref.title;
  const parsed = parseHttpUrl(ref.url);
  return parsed !== null ? parsed.host : ref.kind;
}

export function workflowSubjectLine(subject: WorkflowRunSubject): string {
  const label = workflowReferenceLabel(subject);
  return subject.title === '' || subject.title === label ? label : label + ' ' + subject.title;
}

export function workflowStepReferences(
  references: WorkflowRunReference[],
  step: string
): WorkflowRunReference[] {
  const matched: WorkflowRunReference[] = [];
  for (let i = 0; i < references.length; i += 1) {
    if (references[i].steps.includes(step)) matched.push(references[i]);
  }
  return matched;
}

function requireTrimmedContractString(value: Object | undefined, message: string): string {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(message);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(message);
  }
  return trimmed;
}

export function workflowAnswerPayload(
  runId: string,
  name: string,
  choice: string,
  reason?: string
): Object {
  const exactRunId = requiredNonEmptyString(runId, '缺少有效的工作流运行标识');
  const exactName = requiredNonEmptyString(name, '缺少有效的提问名称');
  const exactChoice = requiredNonEmptyString(choice, '请选择有效的答复选项');
  const payload: Record<string, Object> = {
    runId: exactRunId,
    name: exactName,
    choice: exactChoice
  };
  if (reason !== undefined && reason !== null) {
    if (typeof reason !== 'string') throw new Error('答复原因格式无效');
    const cleanReason = reason.trim();
    if (cleanReason.length > 0) {
      payload.reason = cleanReason;
    }
  }
  return payload;
}

export function workflowResumePayload(runId: string): Object {
  const exactRunId = requiredNonEmptyString(runId, '缺少有效的工作流运行标识');
  const payload: Record<string, Object> = { runId: exactRunId };
  return payload;
}

export function workflowCancelPayload(runId: string, reason?: string): Object {
  const exactRunId = requiredNonEmptyString(runId, '缺少有效的工作流运行标识');
  const payload: Record<string, Object> = { runId: exactRunId };
  if (reason !== undefined && reason !== null) {
    if (typeof reason !== 'string') throw new Error('取消原因格式无效');
    const cleanReason = reason.trim();
    if (cleanReason.length > 0) {
      payload.reason = cleanReason;
    }
  }
  return payload;
}

export function workflowRunsAboutPayload(
  subject: string,
  pullRequest?: Record<string, Object>,
  issue?: Record<string, Object>
): Object {
  const cleanSubject = requireTrimmedContractString(subject, '缺少有效的查询主题');
  const payload: Record<string, Object> = { subject: cleanSubject };
  if (pullRequest !== undefined && pullRequest !== null) {
    const prRow = record(pullRequest);
    const projectId = requireTrimmedContractString(prRow.projectId, 'PR 缺少有效 projectId');
    const repository = requireTrimmedContractString(prRow.repository, 'PR 缺少有效 repository');
    if (typeof prRow.number !== 'number' || !Number.isSafeInteger(prRow.number) || prRow.number <= 0) {
      throw new Error('PR 编号无效');
    }
    const cleanPr: Record<string, Object> = {
      projectId,
      repository,
      number: prRow.number
    };
    if (prRow.host !== undefined) {
      cleanPr.host = requireTrimmedContractString(prRow.host, 'PR host 无效');
    }
    if (prRow.expectedAccountId !== undefined) {
      cleanPr.expectedAccountId = requireTrimmedContractString(prRow.expectedAccountId, 'PR 账号标识无效');
    }
    if (prRow.allowStale !== undefined) {
      if (typeof prRow.allowStale !== 'boolean') throw new Error('PR allowStale 无效');
      cleanPr.allowStale = prRow.allowStale;
    }
    payload.pullRequest = cleanPr;
  }
  if (issue !== undefined && issue !== null) {
    const issueRow = record(issue);
    const projectId = requireTrimmedContractString(issueRow.projectId, 'Issue 缺少有效 projectId');
    const tracker = requireTrimmedContractString(issueRow.tracker, 'Issue 缺少有效 tracker');
    if (tracker.length > 64 || !/^[a-z][a-z0-9-]*$/.test(tracker)) {
      throw new Error('Issue tracker 无效');
    }
    const scope = requireTrimmedContractString(issueRow.scope, 'Issue 缺少有效 scope');
    const key = requireTrimmedContractString(issueRow.key, 'Issue 缺少有效 key');
    const cleanIssue: Record<string, Object> = {
      projectId,
      tracker,
      scope,
      key
    };
    if (issueRow.host !== undefined) {
      cleanIssue.host = requireTrimmedContractString(issueRow.host, 'Issue host 无效');
    }
    payload.issue = cleanIssue;
  }
  return payload;
}
