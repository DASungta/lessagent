// Issue tracking protocol subset aligned with upstream packages/contracts/src/issue.ts (73cfeaa6d59).
import { compactArray, optionalRecord, record, RpcFailure } from './Wire';

export const ISSUE_TRACKER_KIND_MAX: number = 64;
export const ISSUE_TRACKER_ACCOUNT_ID_MAX: number = 64;
export const ISSUE_SUMMARY_BATCH_LIMIT: number = 64;
export const ISSUE_SUMMARY_KEY_MAX: number = 128;
export const ISSUE_LIST_MAX_EXCLUDED_PROJECTS: number = 1000;
export const ISSUE_LIST_MAX_LIMIT: number = 200;
export const ISSUE_LIST_DEFAULT_LIMIT: number = 50;
export const ISSUE_LIST_MAX_QUERY: number = 200;
export const ISSUE_LIST_MAX_LABELS: number = 20;
export const ISSUE_LIST_MAX_ASSIGNEE: number = 320;
export const ISSUE_CREATE_MAX_TITLE: number = 1024;
export const ISSUE_CREATE_MAX_BODY: number = 65536;
export const ISSUE_CREATE_MAX_LABELS: number = 50;
export const ISSUE_CREATE_MAX_ASSIGNEES: number = 25;
export const ISSUE_COMMENT_MAX_BODY: number = 65536;
export const ISSUE_CURSOR_MAX_LENGTH: number = 4096;
export const ISSUE_CANDIDATES_MAX_QUERY: number = 320;
export const MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES: number = 250;
export const ISSUE_TRACKER_TOKEN_MAX: number = 4096;
export const ISSUE_TRACKER_FIELD_MAX: number = 512;
export const ISSUE_SAVED_VIEW_MAX_NAME: number = 80;
export const ISSUE_SAVED_VIEWS_MAX: number = 32;
export const ISSUE_REACTION_CONTENTS: readonly string[] = [
  'thumbs-up',
  'thumbs-down',
  'laugh',
  'hooray',
  'confused',
  'heart',
  'rocket',
  'eyes'
];

const ISSUE_TRACKER_KIND_PATTERN = /^[a-z][a-z0-9-]*$/;
const ISSUE_TRACKER_ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const MAX_OPAQUE_ID_LENGTH: number = 512;
const MAX_OPAQUE_SCOPE_LENGTH: number = 1024;

const IDN_LABEL_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?$/u;
const IDN_DOT_PATTERN = /[\u3002\uFF0E\uFF61]/g;
const IPV4_OCTET_PATTERN = /^(?:0|[1-9]\d{0,2})$/;

export type IssueStateCategory = 'open' | 'closed';
export type IssueListState = 'all' | 'open' | 'closed';
export type IssueInvolvement = 'all' | 'assigned' | 'authored' | 'mentioned';
export type IssueListSort = 'updated' | 'created';
export type IssueCommentAudience = 'internal' | 'public';
export type IssueAgentTask = 'solve' | 'investigate' | 'plan';

export interface IssueRef {
  projectId: string;
  tracker: string;
  host?: string;
  scope: string;
  key: string;
}

export interface IssueSummaryRef extends IssueRef {
  localId?: string;
  environmentId?: string;
}

export interface IssueSummaryEntry extends IssueSummary {
  projectId?: string;
  projectTitle?: string;
  localId?: string;
  environmentId?: string;
  environmentLabel?: string;
}

export interface IssueSummaryError {
  key: string;
  message: string;
  reason?: string;
}

export interface IssueSummariesResult {
  summaries: IssueSummaryEntry[];
  byKey: Record<string, IssueSummaryEntry>;
  missing: string[];
  errors: IssueSummaryError[];
}

export interface IssueScopeRef {
  projectId: string;
  tracker: string;
  host?: string;
  scope: string;
}

export interface ThreadIssueKey {
  tracker: string;
  host: string;
  scope: string;
  key: string;
}

export interface ThreadIssueLink {
  tracker: string;
  host: string;
  scope: string;
  key: string;
  projectId: string;
  url: string;
  source: 'manual' | 'agent';
  linkedAt: string;
  displayKey: string;
  title: string;
}

export interface ThreadIssueLinkInput {
  tracker: string;
  host: string;
  scope: string;
  key: string;
  projectId: string;
  url: string;
  displayKey: string;
  title: string;
  source: 'manual' | 'agent';
}

export interface IssueState {
  category: string;
  name: string;
  closeReason?: string;
}

export interface IssueActor {
  isBot?: boolean;
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface IssueLabel {
  name: string;
  color: string | null;
  description?: string | null;
}

export interface IssueReaction {
  content: string;
  count: number;
  actors: string[];
  viewerHasReacted: boolean;
}

export interface IssueSummary {
  tracker: string;
  host: string;
  scope: string;
  key: string;
  displayKey: string;
  title: string;
  url: string;
  author: IssueActor | null;
  state: IssueState;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  assignees: IssueActor[];
  labels: IssueLabel[];
  commentCount: number;
}

export interface IssueListEntry extends IssueSummary {
  projectId: string;
  projectTitle: string;
  localId?: string;
  environmentId?: string;
  environmentLabel?: string;
}

export interface IssueCapabilities {
  create: boolean;
  edit: boolean;
  comment: boolean;
  labels: boolean;
  assignees: boolean;
  reactions: boolean;
  templates: boolean;
  linkedPullRequests: boolean;
  events: boolean;
  search: boolean;
  internalComments?: boolean;
}

export interface IssueViewerPermissions {
  setState: boolean;
  comment: boolean;
  edit: boolean;
  labels: boolean;
  assignees: boolean;
}

export interface IssueComment {
  id: string;
  author: IssueActor | null;
  body: string;
  createdAt: string;
  url: string | null;
  reactions?: IssueReaction[];
  internal?: boolean;
}

export interface IssueEventReference {
  repository: string;
  number: number;
  kind: string;
  url: string;
}

export interface IssueEvent {
  id: string;
  kind: string;
  actor: IssueActor | null;
  createdAt: string;
  detail: string | null;
  reference?: IssueEventReference;
}

export interface IssueLinkedPullRequest {
  repository: string;
  number: number;
  title: string;
  url: string;
  state: string;
  isDraft: boolean;
  closesIssue: boolean;
}

export interface IssueDetail extends IssueSummary {
  projectId: string;
  projectTitle: string;
  writable: boolean;
  capabilities: IssueCapabilities;
  viewerPermissions: IssueViewerPermissions;
  states: IssueState[];
  viewer: string | null;
  body: string;
  reactions?: IssueReaction[];
  comments: IssueComment[];
  commentAudiences?: boolean;
  commentsCursor: string | null;
  commentsUnavailable?: boolean;
  events: IssueEvent[];
  linkedPullRequests: IssueLinkedPullRequest[];
}

export interface IssueCommentsPage {
  comments: IssueComment[];
  nextCursor: string | null;
}

export interface IssueTrackerSummary {
  tracker: string;
  host: string;
  projectCount: number;
  capabilities: IssueCapabilities | null;
  configured: boolean;
  detail: string | null;
}

export interface IssueListProjectError {
  projectId: string;
  projectTitle: string;
  message: string;
}

export interface IssueListResult {
  viewers: Record<string, string>;
  trackers: IssueTrackerSummary[];
  entries: IssueListEntry[];
  errors: IssueListProjectError[];
  nextCursors: Record<string, string>;
  scopes: IssueScopeRef[];
}

export interface IssueTemplate {
  key: string;
  name: string;
  about: string;
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
}

export interface IssueExternalTemplate {
  name: string;
  about: string;
  url: string;
}

export interface IssueTemplateList {
  templates: IssueTemplate[];
  externalTemplates: IssueExternalTemplate[];
  blankIssuesEnabled: boolean;
}

export interface IssueLabelCandidate {
  name: string;
  color: string | null;
  description: string | null;
}

export interface IssueAssigneeCandidate {
  isBot?: boolean;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  id: string;
}

export interface IssueCandidates {
  labels: IssueLabelCandidate[];
  assignees: IssueAssigneeCandidate[];
  assigneeSearch: boolean;
  truncated: boolean;
}

export interface IssueLinkedThread {
  id: string;
  projectId: string;
  title: string;
  archivedAt: string | null;
  settled: boolean;
}

export interface IssueLinkedThreadsResult {
  threads: IssueLinkedThread[];
}

export interface IssueCreateRequest {
  projectId: string;
  tracker: string;
  host?: string;
  scope: string;
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
}

export interface IssueCreateResult {
  key: string;
  displayKey: string;
  url: string;
}

export interface IssueUpdatePatch {
  title?: string;
  body?: string;
  labels?: string[];
  assignees?: string[];
}

export interface IssueListRequest {
  state: IssueListState;
  involvement?: IssueInvolvement;
  projectId?: string;
  excludeProjectIds?: string[];
  host?: string;
  limit?: number;
  cursors?: Record<string, string>;
  refresh?: boolean;
  query?: string;
  labels?: string[];
  assignee?: string;
  sort?: IssueListSort;
}

export interface IssueTrackerCredentialField {
  key: string;
  label: string;
  placeholder: string | null;
}

export interface IssueTrackerCredentialSpec {
  label: string;
  helpUrl: string | null;
  fields: IssueTrackerCredentialField[];
}

export interface IssueTrackerScope {
  key: string;
  name: string;
}

export interface IssueTrackerProjectBinding {
  tracker: string;
  accountId?: string;
  scope: string;
  additionalScopes?: string[];
}

export interface IssueTrackerConnection {
  tracker: string;
  displayName: string;
  host: string;
  scopeNoun: string;
  credential: IssueTrackerCredentialSpec;
  accountId?: string;
  connected: boolean;
  account: string | null;
  detail: string | null;
  workspace?: string;
  scopes: IssueTrackerScope[];
  fields: Record<string, string>;
}

export interface IssueTrackerConnectionList {
  trackers: IssueTrackerConnection[];
  accounts: IssueTrackerConnection[];
  bindings: Record<string, IssueTrackerProjectBinding>;
  accountBindings: Record<string, IssueTrackerProjectBinding>;
}

export interface IssueTrackerConnectRequest {
  tracker: string;
  accountId?: string;
  addAccount?: boolean;
  token: string | null;
  fields?: Record<string, string>;
}

export interface IssueTrackerBindProjectRequest {
  projectId: string;
  binding: IssueTrackerProjectBinding | null;
  accountId?: string;
}

export interface IssueSavedViewAssignee {
  login: string;
  name: string | null;
}

export interface IssueSavedViewOwner {
  localId: string;
  environmentId: string;
  principal: string;
}

export interface IssueSavedViewLabelOwnerEntry {
  label: string;
  owners: IssueSavedViewOwner[];
}

export interface IssueSavedView {
  id: string;
  name: string;
  query: string;
  state: IssueListState;
  involvement: IssueInvolvement;
  sort: IssueListSort;
  labels: string[];
  assignee: IssueSavedViewAssignee | null;
  owners?: IssueSavedViewOwner[];
  nameOwners?: IssueSavedViewOwner[];
  queryOwners?: IssueSavedViewOwner[];
  labelOwners?: IssueSavedViewLabelOwnerEntry[];
  assigneeOwners?: IssueSavedViewOwner[];
}

export interface IssueWriteAccess {
  blocked: string;
  comment: boolean;
  edit: boolean;
  labels: boolean;
  assignees: boolean;
  react: boolean;
  states: IssueState[];
}

export interface IssueStatusPresentation {
  label: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
  closedNotPlanned: boolean;
}

export interface IssueAgentTaskOption {
  task: IssueAgentTask;
  title: string;
  subtitle: string;
  disabled: boolean;
}

export interface IssueErrorInfo {
  tag: string;
  reason: string;
  message: string;
}

export interface IssueTrackerScopeOption {
  key: string;
  name: string;
  addable: boolean;
}

interface ParsedHttpUrl {
  url: string;
  host: string;
}

export function requireOpaqueValue(value: string, label: string, maxLen: number): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.trim().length === 0 ||
    CONTROL_CHAR_PATTERN.test(value) ||
    value.length > maxLen
  ) {
    throw new Error(label + '无效');
  }
  return value;
}

export function isValidIssueTrackerKind(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= ISSUE_TRACKER_KIND_MAX &&
    !CONTROL_CHAR_PATTERN.test(value) &&
    ISSUE_TRACKER_KIND_PATTERN.test(value)
  );
}

export function requireTrackerKind(value: string): string {
  if (!isValidIssueTrackerKind(value)) {
    throw new Error('Issue Tracker 类型无效');
  }
  return value;
}

export function requireAccountId(value: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > ISSUE_TRACKER_ACCOUNT_ID_MAX ||
    CONTROL_CHAR_PATTERN.test(value) ||
    !ISSUE_TRACKER_ACCOUNT_ID_PATTERN.test(value)
  ) {
    throw new Error('Tracker 账号标识无效');
  }
  return value;
}

function requireIssueTitle(value: string): string {
  if (typeof value !== 'string' || CONTROL_CHAR_PATTERN.test(value)) {
    throw new Error('Issue 标题包含无效控制字符');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > ISSUE_CREATE_MAX_TITLE) {
    throw new Error('Issue 标题无效或过长');
  }
  return trimmed;
}

function nonEmptyVerbatim(value: Object | undefined | null): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function nonNegativeInt(value: Object | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return fallback;
}

function parseNonEmptyStringArray(raw: Object | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  const items: string[] = [];
  const list = raw as Object[];
  for (let i = 0; i < list.length; i += 1) {
    const val = list[i];
    if (typeof val === 'string' && val.trim().length > 0) {
      items.push(val);
    }
  }
  return items;
}

function parseStringRecord(raw: Object | undefined): Record<string, string> {
  const row = optionalRecord(raw);
  const result: Record<string, string> = {};
  if (row === undefined) return result;
  const keys = Object.keys(row);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const v = row[k];
    if (k.trim().length > 0 && typeof v === 'string') {
      result[k] = v;
    }
  }
  return result;
}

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
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 4096 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(raw) ||
    /^\s|\s$/.test(raw) ||
    /\s/.test(raw)
  ) {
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

export function issueSafeWebUrl(raw: string | null | undefined): string | null {
  const parsed = parseHttpUrl(raw);
  return parsed !== null ? parsed.url : null;
}

function parseIssueActor(raw: Object | undefined | null): IssueActor | null {
  const row = optionalRecord(raw);
  if (row === undefined) return null;
  const login = nonEmptyVerbatim(row.login);
  if (login === null) return null;
  const actor: IssueActor = {
    login,
    name: typeof row.name === 'string' ? row.name : null,
    avatarUrl: typeof row.avatarUrl === 'string' ? row.avatarUrl : null
  };
  if (typeof row.isBot === 'boolean') {
    actor.isBot = row.isBot;
  }
  return actor;
}

function parseIssueActorStrict(raw: Object): IssueActor {
  const actor = parseIssueActor(raw);
  if (actor === null) throw new Error('无效 Issue 成员');
  return actor;
}

function parseIssueLabel(raw: Object): IssueLabel {
  const row = record(raw);
  const name = nonEmptyVerbatim(row.name);
  if (name === null) throw new Error('无效 Issue 标签');
  const label: IssueLabel = {
    name,
    color: typeof row.color === 'string' ? row.color : null
  };
  if (row.description !== undefined) {
    label.description = typeof row.description === 'string' ? row.description : null;
  }
  return label;
}

function parseIssueReaction(raw: Object): IssueReaction {
  const row = record(raw);
  const content = nonEmptyVerbatim(row.content);
  if (content === null) throw new Error('无效 Issue 回应');
  return {
    content,
    count: nonNegativeInt(row.count, 0),
    actors: parseNonEmptyStringArray(row.actors),
    viewerHasReacted: row.viewerHasReacted === true
  };
}

function parseIssueState(raw: Object | undefined): IssueState {
  const row = optionalRecord(raw);
  if (row === undefined) return { category: 'open', name: 'Open' };
  const category = nonEmptyVerbatim(row.category) ?? 'open';
  const name = nonEmptyVerbatim(row.name) ?? category;
  const state: IssueState = { category, name };
  const closeReason = nonEmptyVerbatim(row.closeReason);
  if (closeReason !== null) {
    state.closeReason = closeReason;
  }
  return state;
}

function parseIssueStateStrict(raw: Object): IssueState {
  const row = record(raw);
  const category = nonEmptyVerbatim(row.category);
  const name = nonEmptyVerbatim(row.name);
  if (category === null || name === null) throw new Error('无效 Issue 状态');
  const state: IssueState = { category, name };
  const closeReason = nonEmptyVerbatim(row.closeReason);
  if (closeReason !== null) {
    state.closeReason = closeReason;
  }
  return state;
}

function parseIssueCapabilities(raw: Object | undefined): IssueCapabilities {
  const row = optionalRecord(raw);
  const caps: IssueCapabilities = {
    create: row !== undefined && row.create === true,
    edit: row !== undefined && row.edit === true,
    comment: row !== undefined && row.comment === true,
    labels: row !== undefined && row.labels === true,
    assignees: row !== undefined && row.assignees === true,
    reactions: row !== undefined && row.reactions === true,
    templates: row !== undefined && row.templates === true,
    linkedPullRequests: row !== undefined && row.linkedPullRequests === true,
    events: row !== undefined && row.events === true,
    search: row !== undefined && row.search === true
  };
  if (row !== undefined && typeof row.internalComments === 'boolean') {
    caps.internalComments = row.internalComments;
  }
  return caps;
}

function parseIssueViewerPermissions(raw: Object | undefined): IssueViewerPermissions {
  const row = optionalRecord(raw);
  return {
    setState: row !== undefined && row.setState === true,
    comment: row !== undefined && row.comment === true,
    edit: row !== undefined && row.edit === true,
    labels: row !== undefined && row.labels === true,
    assignees: row !== undefined && row.assignees === true
  };
}

function parseIssueComment(raw: Object): IssueComment {
  const row = record(raw);
  const id = nonEmptyVerbatim(row.id);
  if (id === null) throw new Error('评论缺少标识');
  const comment: IssueComment = {
    id,
    author: parseIssueActor(row.author),
    body: typeof row.body === 'string' ? row.body : '',
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : '',
    url: typeof row.url === 'string' ? row.url : null
  };
  if (Array.isArray(row.reactions)) {
    comment.reactions = compactArray(row.reactions, parseIssueReaction);
  }
  if (typeof row.internal === 'boolean') {
    comment.internal = row.internal;
  }
  return comment;
}

function parseIssueEventReference(raw: Object | undefined): IssueEventReference | undefined {
  const row = optionalRecord(raw);
  if (row === undefined) return undefined;
  const repository = nonEmptyVerbatim(row.repository);
  const kind = nonEmptyVerbatim(row.kind);
  const url = nonEmptyVerbatim(row.url);
  if (
    repository === null ||
    kind === null ||
    url === null ||
    typeof row.number !== 'number' ||
    !Number.isSafeInteger(row.number) ||
    row.number <= 0
  ) {
    return undefined;
  }
  return { repository, number: row.number, kind, url };
}

function parseIssueEvent(raw: Object): IssueEvent {
  const row = record(raw);
  const id = nonEmptyVerbatim(row.id);
  const kind = nonEmptyVerbatim(row.kind);
  if (id === null || kind === null) throw new Error('无效 Issue 事件');
  const event: IssueEvent = {
    id,
    kind,
    actor: parseIssueActor(row.actor),
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : '',
    detail: typeof row.detail === 'string' && row.detail.length > 0 ? row.detail : null
  };
  const reference = parseIssueEventReference(row.reference);
  if (reference !== undefined) {
    event.reference = reference;
  }
  return event;
}

function parseIssueLinkedPullRequest(raw: Object): IssueLinkedPullRequest {
  const row = record(raw);
  const repository = nonEmptyVerbatim(row.repository);
  const title = nonEmptyVerbatim(row.title);
  const url = nonEmptyVerbatim(row.url);
  if (
    repository === null ||
    title === null ||
    url === null ||
    typeof row.number !== 'number' ||
    !Number.isSafeInteger(row.number) ||
    row.number <= 0
  ) {
    throw new Error('无效关联 PR');
  }
  return {
    repository,
    number: row.number,
    title,
    url,
    state: nonEmptyVerbatim(row.state) ?? 'open',
    isDraft: row.isDraft === true,
    closesIssue: row.closesIssue === true
  };
}

function parseIssueScopeRef(raw: Object): IssueScopeRef {
  const row = record(raw);
  const projectId = nonEmptyVerbatim(row.projectId);
  const tracker = nonEmptyVerbatim(row.tracker);
  const scope = nonEmptyVerbatim(row.scope);
  if (projectId === null || tracker === null || scope === null) {
    throw new Error('无效 Issue 范围');
  }
  const ref: IssueScopeRef = { projectId, tracker, scope };
  const host = nonEmptyVerbatim(row.host);
  if (host !== null) {
    ref.host = host;
  }
  return ref;
}

function parseIssueTrackerSummary(raw: Object): IssueTrackerSummary {
  const row = record(raw);
  const tracker = nonEmptyVerbatim(row.tracker);
  const host = nonEmptyVerbatim(row.host);
  if (tracker === null || host === null) {
    throw new Error('无效 Tracker 摘要');
  }
  const capObj = optionalRecord(row.capabilities);
  return {
    tracker,
    host,
    projectCount: nonNegativeInt(row.projectCount, 0),
    capabilities: capObj !== undefined ? parseIssueCapabilities(capObj) : null,
    configured: row.configured === true,
    detail: nonEmptyVerbatim(row.detail)
  };
}

function parseIssueListProjectError(raw: Object): IssueListProjectError {
  const row = record(raw);
  const projectId = nonEmptyVerbatim(row.projectId);
  const message = nonEmptyVerbatim(row.message);
  if (projectId === null || message === null) {
    throw new Error('无效项目错误条目');
  }
  return {
    projectId,
    projectTitle: nonEmptyVerbatim(row.projectTitle) ?? projectId,
    message
  };
}

export function parseIssueSummary(raw: Object): IssueSummaryEntry {
  const row = record(raw);
  const tracker = nonEmptyVerbatim(row.tracker);
  const scope = nonEmptyVerbatim(row.scope);
  const key = nonEmptyVerbatim(row.key);
  const title = nonEmptyVerbatim(row.title);
  if (tracker === null || scope === null || key === null || title === null) {
    throw new Error('无效 Issue 摘要条目');
  }
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt : '';
  const updatedAt = typeof row.updatedAt === 'string' && row.updatedAt.length > 0 ? row.updatedAt : createdAt;
  const entry: IssueSummaryEntry = {
    tracker,
    host: typeof row.host === 'string' ? row.host : '',
    scope,
    key,
    displayKey: nonEmptyVerbatim(row.displayKey) ?? key,
    title,
    url: typeof row.url === 'string' ? row.url : '',
    author: parseIssueActor(row.author),
    state: parseIssueState(row.state),
    createdAt,
    updatedAt,
    closedAt: nonEmptyVerbatim(row.closedAt),
    assignees: compactArray(row.assignees, parseIssueActorStrict),
    labels: compactArray(row.labels, parseIssueLabel),
    commentCount: nonNegativeInt(row.commentCount, 0)
  };
  const projectId = nonEmptyVerbatim(row.projectId);
  if (projectId !== null) entry.projectId = projectId;
  const projectTitle = nonEmptyVerbatim(row.projectTitle);
  if (projectTitle !== null) entry.projectTitle = projectTitle;
  if (typeof row.localId === 'string' && row.localId.length > 0) entry.localId = row.localId;
  if (typeof row.environmentId === 'string' && row.environmentId.length > 0) entry.environmentId = row.environmentId;
  if (typeof row.environmentLabel === 'string' && row.environmentLabel.length > 0) {
    entry.environmentLabel = row.environmentLabel;
  }
  return entry;
}

function parseIssueSummaryErrorEntry(raw: Object, fallbackKey?: string): IssueSummaryError | null {
  const row = optionalRecord(raw);
  if (row === undefined) {
    if (typeof raw === 'string' && raw.trim().length > 0 && fallbackKey !== undefined && fallbackKey.trim().length > 0) {
      return { key: fallbackKey.trim(), message: raw.trim() };
    }
    return null;
  }
  const key = nonEmptyVerbatim(row.key) ?? (fallbackKey !== undefined && fallbackKey.trim().length > 0 ? fallbackKey.trim() : null);
  const message = nonEmptyVerbatim(row.message) ?? nonEmptyVerbatim(row.error) ?? nonEmptyVerbatim(row.detail);
  if (key === null || message === null) return null;
  const err: IssueSummaryError = { key: key.trim(), message: message.trim() };
  const reason = nonEmptyVerbatim(row.reason);
  if (reason !== null) err.reason = reason.trim();
  return err;
}

export function parseIssueSummariesResult(
  raw: Object | undefined,
  requestedKeys?: string[]
): IssueSummariesResult {
  const summaries: IssueSummaryEntry[] = [];
  const byKey: Record<string, IssueSummaryEntry> = {};
  const missing: string[] = [];
  const errors: IssueSummaryError[] = [];
  const seenSummaryCanon: Set<string> = new Set();
  const seenMissingCanon: Set<string> = new Set();
  const seenErrorCanon: Set<string> = new Set();

  const addSummary = (entry: IssueSummaryEntry): void => {
    const canon = canonicalIssueKey(entry.key);
    if (seenSummaryCanon.has(canon)) return;
    seenSummaryCanon.add(canon);
    summaries.push(entry);
    byKey[entry.key] = entry;
  };

  const addMissing = (rawKey: string): void => {
    const trimmed = rawKey.trim();
    if (trimmed.length === 0) return;
    const canon = canonicalIssueKey(trimmed);
    if (seenSummaryCanon.has(canon) || seenMissingCanon.has(canon) || seenErrorCanon.has(canon)) return;
    seenMissingCanon.add(canon);
    missing.push(trimmed);
  };

  const addError = (err: IssueSummaryError): void => {
    const canon = canonicalIssueKey(err.key);
    if (seenErrorCanon.has(canon)) return;
    seenErrorCanon.add(canon);
    errors.push(err);
  };

  const consumeArray = (rawList: Object | undefined): void => {
    const parsed = compactArray(rawList, parseIssueSummary);
    for (let i = 0; i < parsed.length; i += 1) {
      addSummary(parsed[i]);
    }
  };

  const consumeRecordMap = (mapRow: Record<string, Object>): void => {
    const keys = Object.keys(mapRow);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const val = mapRow[k];
      if (val === null) {
        addMissing(k);
        continue;
      }
      const valRow = optionalRecord(val);
      if (valRow === undefined) continue;
      if (
        nonEmptyVerbatim(valRow.tracker) === null &&
        nonEmptyVerbatim(valRow.title) === null &&
        (nonEmptyVerbatim(valRow.error) !== null || nonEmptyVerbatim(valRow.message) !== null)
      ) {
        const err = parseIssueSummaryErrorEntry(valRow, k);
        if (err !== null) addError(err);
        continue;
      }
      try {
        addSummary(parseIssueSummary(valRow));
      } catch (_) {
        // Ignore malformed map entry while preserving valid sibling entries.
      }
    }
  };

  if (Array.isArray(raw)) {
    consumeArray(raw);
  } else {
    const row = optionalRecord(raw);
    if (row !== undefined) {
      const hasEnvelope =
        Object.prototype.hasOwnProperty.call(row, 'summaries') ||
        Object.prototype.hasOwnProperty.call(row, 'entries') ||
        Object.prototype.hasOwnProperty.call(row, 'items') ||
        Object.prototype.hasOwnProperty.call(row, 'missing') ||
        Object.prototype.hasOwnProperty.call(row, 'errors');
      if (hasEnvelope) {
        if (Array.isArray(row.summaries)) {
          consumeArray(row.summaries);
        } else {
          const summaryMap = optionalRecord(row.summaries);
          if (summaryMap !== undefined) {
            consumeRecordMap(summaryMap);
          }
        }
        if (Array.isArray(row.entries)) {
          consumeArray(row.entries);
        }
        if (Array.isArray(row.items)) {
          consumeArray(row.items);
        }
        if (Array.isArray(row.errors)) {
          const rawErrors = row.errors as Object[];
          for (let i = 0; i < rawErrors.length; i += 1) {
            const parsedErr = parseIssueSummaryErrorEntry(rawErrors[i]);
            if (parsedErr !== null) addError(parsedErr);
          }
        } else {
          const errMap = optionalRecord(row.errors);
          if (errMap !== undefined) {
            const errKeys = Object.keys(errMap);
            for (let i = 0; i < errKeys.length; i += 1) {
              const parsedErr = parseIssueSummaryErrorEntry(errMap[errKeys[i]], errKeys[i]);
              if (parsedErr !== null) addError(parsedErr);
            }
          }
        }
        if (Array.isArray(row.missing)) {
          const rawMissing = row.missing as Object[];
          for (let i = 0; i < rawMissing.length; i += 1) {
            const item = rawMissing[i];
            if (typeof item === 'string') addMissing(item);
          }
        }
      } else {
        consumeRecordMap(row);
      }
    }
  }

  if (requestedKeys !== undefined) {
    for (let i = 0; i < requestedKeys.length; i += 1) {
      if (typeof requestedKeys[i] === 'string') {
        addMissing(requestedKeys[i]);
      }
    }
  }

  return { summaries, byKey, missing, errors };
}

function parseIssueListEntry(raw: Object): IssueListEntry {
  const row = record(raw);
  const tracker = nonEmptyVerbatim(row.tracker);
  const scope = nonEmptyVerbatim(row.scope);
  const key = nonEmptyVerbatim(row.key);
  const title = nonEmptyVerbatim(row.title);
  const projectId = nonEmptyVerbatim(row.projectId);
  if (tracker === null || scope === null || key === null || title === null || projectId === null) {
    throw new Error('无效 Issue 列表条目');
  }
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt : '';
  const updatedAt = typeof row.updatedAt === 'string' && row.updatedAt.length > 0 ? row.updatedAt : createdAt;
  const entry: IssueListEntry = {
    tracker,
    host: typeof row.host === 'string' ? row.host : '',
    scope,
    key,
    displayKey: nonEmptyVerbatim(row.displayKey) ?? key,
    title,
    url: typeof row.url === 'string' ? row.url : '',
    author: parseIssueActor(row.author),
    state: parseIssueState(row.state),
    createdAt,
    updatedAt,
    closedAt: nonEmptyVerbatim(row.closedAt),
    assignees: compactArray(row.assignees, parseIssueActorStrict),
    labels: compactArray(row.labels, parseIssueLabel),
    commentCount: nonNegativeInt(row.commentCount, 0),
    projectId,
    projectTitle: nonEmptyVerbatim(row.projectTitle) ?? projectId
  };
  if (typeof row.localId === 'string' && row.localId.length > 0) entry.localId = row.localId;
  if (typeof row.environmentId === 'string' && row.environmentId.length > 0) entry.environmentId = row.environmentId;
  if (typeof row.environmentLabel === 'string' && row.environmentLabel.length > 0) {
    entry.environmentLabel = row.environmentLabel;
  }
  return entry;
}

export function parseIssueCursors(raw: Object | undefined): Record<string, string> {
  const row = optionalRecord(raw);
  const result: Record<string, string> = {};
  if (row === undefined) return result;
  const keys = Object.keys(row);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const v = row[k];
    if (
      k.trim().length > 0 &&
      !CONTROL_CHAR_PATTERN.test(k) &&
      typeof v === 'string' &&
      v.trim().length > 0 &&
      v.length <= ISSUE_CURSOR_MAX_LENGTH &&
      !CONTROL_CHAR_PATTERN.test(v)
    ) {
      result[k] = v;
    }
  }
  return result;
}

export function parseIssueListResult(raw: Object | undefined): IssueListResult {
  const row = optionalRecord(raw);
  if (row === undefined) {
    return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
  return {
    viewers: parseStringRecord(row.viewers),
    trackers: compactArray(row.trackers, parseIssueTrackerSummary),
    entries: compactArray(row.entries, parseIssueListEntry),
    errors: compactArray(row.errors, parseIssueListProjectError),
    nextCursors: parseIssueCursors(row.nextCursors),
    scopes: compactArray(row.scopes, parseIssueScopeRef)
  };
}

export function parseIssueDetail(raw: Object | undefined): IssueDetail {
  const row = optionalRecord(raw);
  if (row === undefined) throw new Error('Issue 详情格式无效');
  const tracker = nonEmptyVerbatim(row.tracker);
  const scope = nonEmptyVerbatim(row.scope);
  const key = nonEmptyVerbatim(row.key);
  const projectId = nonEmptyVerbatim(row.projectId);
  const title = nonEmptyVerbatim(row.title);
  if (tracker === null || scope === null || key === null || projectId === null || title === null) {
    throw new Error('Issue 详情缺少必要字段');
  }
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt : '';
  const updatedAt = typeof row.updatedAt === 'string' && row.updatedAt.length > 0 ? row.updatedAt : createdAt;
  const detail: IssueDetail = {
    tracker,
    host: typeof row.host === 'string' ? row.host : '',
    scope,
    key,
    displayKey: nonEmptyVerbatim(row.displayKey) ?? key,
    title,
    url: typeof row.url === 'string' ? row.url : '',
    author: parseIssueActor(row.author),
    state: parseIssueState(row.state),
    createdAt,
    updatedAt,
    closedAt: nonEmptyVerbatim(row.closedAt),
    assignees: compactArray(row.assignees, parseIssueActorStrict),
    labels: compactArray(row.labels, parseIssueLabel),
    commentCount: nonNegativeInt(row.commentCount, 0),
    projectId,
    projectTitle: nonEmptyVerbatim(row.projectTitle) ?? projectId,
    writable: row.writable === true,
    capabilities: parseIssueCapabilities(row.capabilities),
    viewerPermissions: parseIssueViewerPermissions(row.viewerPermissions),
    states: compactArray(row.states, parseIssueStateStrict),
    viewer: nonEmptyVerbatim(row.viewer),
    body: typeof row.body === 'string' ? row.body : '',
    comments: compactArray(row.comments, parseIssueComment),
    commentsCursor: nonEmptyVerbatim(row.commentsCursor),
    commentsUnavailable: row.commentsUnavailable === true,
    events: compactArray(row.events, parseIssueEvent),
    linkedPullRequests: compactArray(row.linkedPullRequests, parseIssueLinkedPullRequest)
  };
  if (Array.isArray(row.reactions)) {
    detail.reactions = compactArray(row.reactions, parseIssueReaction);
  }
  if (typeof row.commentAudiences === 'boolean') {
    detail.commentAudiences = row.commentAudiences;
  }
  return detail;
}

export function parseIssueCommentsPage(raw: Object | undefined): IssueCommentsPage {
  const row = optionalRecord(raw);
  if (row === undefined) return { comments: [], nextCursor: null };
  return {
    comments: compactArray(row.comments, parseIssueComment),
    nextCursor: nonEmptyVerbatim(row.nextCursor)
  };
}

function parseIssueTemplate(raw: Object): IssueTemplate {
  const row = record(raw);
  const key = nonEmptyVerbatim(row.key);
  const name = nonEmptyVerbatim(row.name);
  if (key === null || name === null) throw new Error('无效 Issue 模板');
  return {
    key,
    name,
    about: typeof row.about === 'string' ? row.about : '',
    title: typeof row.title === 'string' ? row.title : '',
    body: typeof row.body === 'string' ? row.body : '',
    labels: parseNonEmptyStringArray(row.labels),
    assignees: parseNonEmptyStringArray(row.assignees)
  };
}

function parseIssueExternalTemplate(raw: Object): IssueExternalTemplate {
  const row = record(raw);
  const name = nonEmptyVerbatim(row.name);
  const url = nonEmptyVerbatim(row.url);
  if (name === null || url === null) throw new Error('无效外部 Issue 模板');
  return {
    name,
    about: typeof row.about === 'string' ? row.about : '',
    url
  };
}

export function parseIssueTemplateList(raw: Object | undefined): IssueTemplateList {
  const row = optionalRecord(raw);
  if (row === undefined) {
    return { templates: [], externalTemplates: [], blankIssuesEnabled: true };
  }
  return {
    templates: compactArray(row.templates, parseIssueTemplate),
    externalTemplates: compactArray(row.externalTemplates, parseIssueExternalTemplate),
    blankIssuesEnabled: row.blankIssuesEnabled !== false
  };
}

function parseIssueLabelCandidate(raw: Object): IssueLabelCandidate {
  const row = record(raw);
  const name = nonEmptyVerbatim(row.name);
  if (name === null) throw new Error('无效标签候选');
  return {
    name,
    color: typeof row.color === 'string' ? row.color : null,
    description: typeof row.description === 'string' ? row.description : null
  };
}

function parseIssueAssigneeCandidate(raw: Object): IssueAssigneeCandidate {
  const row = record(raw);
  const login = nonEmptyVerbatim(row.login);
  if (login === null) throw new Error('无效成员候选');
  const id = nonEmptyVerbatim(row.id) ?? login;
  const candidate: IssueAssigneeCandidate = {
    login,
    name: typeof row.name === 'string' ? row.name : null,
    avatarUrl: typeof row.avatarUrl === 'string' ? row.avatarUrl : null,
    id
  };
  if (typeof row.isBot === 'boolean') {
    candidate.isBot = row.isBot;
  }
  return candidate;
}

export function parseIssueCandidates(raw: Object | undefined): IssueCandidates {
  const row = optionalRecord(raw);
  if (row === undefined) {
    return { labels: [], assignees: [], assigneeSearch: false, truncated: false };
  }
  return {
    labels: compactArray(row.labels, parseIssueLabelCandidate),
    assignees: compactArray(row.assignees, parseIssueAssigneeCandidate),
    assigneeSearch: row.assigneeSearch === true,
    truncated: row.truncated === true
  };
}

export function parseIssueCreateResult(raw: Object | undefined): IssueCreateResult {
  const row = optionalRecord(raw);
  if (row === undefined) throw new Error('创建 Issue 响应格式无效');
  const key = nonEmptyVerbatim(row.key);
  const url = nonEmptyVerbatim(row.url);
  if (key === null || url === null) throw new Error('创建 Issue 响应缺少必要字段');
  return {
    key,
    displayKey: nonEmptyVerbatim(row.displayKey) ?? key,
    url
  };
}

function parseIssueLinkedThread(raw: Object): IssueLinkedThread {
  const row = record(raw);
  const id = nonEmptyVerbatim(row.id);
  const projectId = nonEmptyVerbatim(row.projectId);
  if (id === null || projectId === null) throw new Error('无效关联会话');
  return {
    id,
    projectId,
    title: typeof row.title === 'string' ? row.title : '',
    archivedAt: nonEmptyVerbatim(row.archivedAt),
    settled: row.settled === true
  };
}

export function parseIssueLinkedThreadsResult(raw: Object | undefined): IssueLinkedThreadsResult {
  const row = optionalRecord(raw);
  if (row === undefined) return { threads: [] };
  const parsed = compactArray(row.threads, parseIssueLinkedThread);
  const seen: Set<string> = new Set();
  const threads: IssueLinkedThread[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    threads.push(item);
  }
  return { threads };
}

function parseIssueTrackerCredentialField(raw: Object): IssueTrackerCredentialField {
  const row = record(raw);
  const key = nonEmptyVerbatim(row.key);
  const label = nonEmptyVerbatim(row.label);
  if (key === null || label === null) throw new Error('无效凭据字段定义');
  return {
    key,
    label,
    placeholder: nonEmptyVerbatim(row.placeholder)
  };
}

function parseIssueTrackerScope(raw: Object): IssueTrackerScope {
  const row = record(raw);
  const key = nonEmptyVerbatim(row.key);
  if (key === null) throw new Error('无效 Tracker 范围');
  return {
    key,
    name: nonEmptyVerbatim(row.name) ?? key
  };
}

export function parseIssueTrackerConnection(raw: Object | undefined): IssueTrackerConnection {
  const row = optionalRecord(raw);
  if (row === undefined) throw new Error('Tracker 连接信息格式无效');
  const tracker = nonEmptyVerbatim(row.tracker);
  const host = nonEmptyVerbatim(row.host);
  if (tracker === null || host === null) throw new Error('Tracker 连接信息缺少必要字段');
  const credRow = optionalRecord(row.credential);
  const credential: IssueTrackerCredentialSpec = {
    label: credRow !== undefined ? (nonEmptyVerbatim(credRow.label) ?? 'API Token') : 'API Token',
    helpUrl: credRow !== undefined ? nonEmptyVerbatim(credRow.helpUrl) : null,
    fields: credRow !== undefined ? compactArray(credRow.fields, parseIssueTrackerCredentialField) : []
  };
  const connection: IssueTrackerConnection = {
    tracker,
    displayName: nonEmptyVerbatim(row.displayName) ?? tracker,
    host,
    scopeNoun: nonEmptyVerbatim(row.scopeNoun) ?? 'scope',
    credential,
    connected: row.connected === true,
    account: nonEmptyVerbatim(row.account),
    detail: nonEmptyVerbatim(row.detail),
    scopes: compactArray(row.scopes, parseIssueTrackerScope),
    fields: parseStringRecord(row.fields)
  };
  const accountId = nonEmptyVerbatim(row.accountId);
  if (accountId !== null) {
    connection.accountId = accountId;
  }
  const workspace = nonEmptyVerbatim(row.workspace);
  if (workspace !== null) {
    connection.workspace = workspace;
  }
  return connection;
}

function parseIssueTrackerBinding(raw: Object | undefined): IssueTrackerProjectBinding | undefined {
  const row = optionalRecord(raw);
  if (row === undefined) return undefined;
  const tracker = nonEmptyVerbatim(row.tracker);
  const scope = nonEmptyVerbatim(row.scope);
  if (tracker === null || scope === null) return undefined;
  const additionalScopes = parseNonEmptyStringArray(row.additionalScopes).slice(0, MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES);
  const binding: IssueTrackerProjectBinding = {
    tracker,
    scope,
    additionalScopes
  };
  const accountId = nonEmptyVerbatim(row.accountId);
  if (accountId !== null) {
    binding.accountId = accountId;
  }
  return binding;
}

function parseIssueTrackerBindingRecord(raw: Object | undefined): Record<string, IssueTrackerProjectBinding> {
  const row = optionalRecord(raw);
  const result: Record<string, IssueTrackerProjectBinding> = {};
  if (row === undefined) return result;
  const keys = Object.keys(row);
  for (let i = 0; i < keys.length; i += 1) {
    const projectId = keys[i];
    if (projectId.trim().length === 0) continue;
    const binding = parseIssueTrackerBinding(row[projectId]);
    if (binding !== undefined) {
      result[projectId] = binding;
    }
  }
  return result;
}

export function parseIssueTrackerConnectionList(raw: Object | undefined): IssueTrackerConnectionList {
  const row = optionalRecord(raw);
  if (row === undefined) {
    return { trackers: [], accounts: [], bindings: {}, accountBindings: {} };
  }
  return {
    trackers: compactArray(row.trackers, parseIssueTrackerConnection),
    accounts: compactArray(row.accounts, parseIssueTrackerConnection),
    bindings: parseIssueTrackerBindingRecord(row.bindings),
    accountBindings: parseIssueTrackerBindingRecord(row.accountBindings)
  };
}

function parseIssueSavedViewOwners(raw: Object | undefined): IssueSavedViewOwner[] {
  if (!Array.isArray(raw)) return [];
  const out: IssueSavedViewOwner[] = [];
  const seen: Set<string> = new Set();
  const list = raw as Object[];
  for (let i = 0; i < list.length && out.length < 32; i += 1) {
    const row = optionalRecord(list[i]);
    if (row === undefined) continue;
    const localId = typeof row.localId === 'string' ? row.localId.trim() : '';
    const environmentId = typeof row.environmentId === 'string' ? row.environmentId.trim() : '';
    const principal = typeof row.principal === 'string' ? row.principal.trim() : '';
    if (
      environmentId.length === 0 ||
      principal.length === 0 ||
      localId.length > MAX_OPAQUE_ID_LENGTH ||
      environmentId.length > MAX_OPAQUE_ID_LENGTH ||
      principal.length > 512 ||
      CONTROL_CHAR_PATTERN.test(localId) ||
      CONTROL_CHAR_PATTERN.test(environmentId) ||
      CONTROL_CHAR_PATTERN.test(principal)
    ) {
      continue;
    }
    const key = localId + '\u0000' + environmentId + '\u0000' + principal;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ localId, environmentId, principal });
  }
  return out;
}

export function findIssueSavedViewLabelOwners(
  entries: IssueSavedViewLabelOwnerEntry[] | undefined,
  label: string
): IssueSavedViewOwner[] | undefined {
  if (entries === undefined) return undefined;
  for (let i = 0; i < entries.length; i += 1) {
    if (entries[i].label === label) {
      return entries[i].owners;
    }
  }
  return undefined;
}

function parseIssueSavedViewLabelOwners(
  raw: Object | undefined,
  allowedLabels: string[]
): IssueSavedViewLabelOwnerEntry[] | undefined {
  if (raw === undefined || raw === null || allowedLabels.length === 0) return undefined;
  const allowedSet: Set<string> = new Set(allowedLabels);
  const out: IssueSavedViewLabelOwnerEntry[] = [];
  const seen: Set<string> = new Set();
  if (Array.isArray(raw)) {
    const list = raw as Object[];
    for (let i = 0; i < list.length && out.length < ISSUE_LIST_MAX_LABELS; i += 1) {
      const entry = optionalRecord(list[i]);
      if (entry === undefined || typeof entry.label !== 'string') continue;
      const label = entry.label;
      if (!allowedSet.has(label) || seen.has(label)) continue;
      const parsed = parseIssueSavedViewOwners(entry.owners);
      if (parsed.length > 0) {
        seen.add(label);
        out.push({ label, owners: parsed });
      }
    }
    return out.length > 0 ? out : undefined;
  }
  const row = optionalRecord(raw);
  if (row === undefined) return undefined;
  for (let i = 0; i < allowedLabels.length; i += 1) {
    const name = allowedLabels[i];
    if (!Object.prototype.hasOwnProperty.call(row, name) || seen.has(name)) continue;
    const parsed = parseIssueSavedViewOwners(row[name]);
    if (parsed.length > 0) {
      seen.add(name);
      out.push({ label: name, owners: parsed });
    }
  }
  return out.length > 0 ? out : undefined;
}

export function parseIssueSavedViews(raw: Object | undefined): IssueSavedView[] {
  if (!Array.isArray(raw)) return [];
  const result: IssueSavedView[] = [];
  const seen: Set<string> = new Set();
  const list = raw as Object[];
  for (let i = 0; i < list.length; i += 1) {
    const row = optionalRecord(list[i]);
    if (row === undefined) continue;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const state: IssueListState = row.state === 'all' ? 'all' : (row.state === 'closed' ? 'closed' : 'open');
    const involvement: IssueInvolvement =
      row.involvement === 'assigned' ? 'assigned' :
        (row.involvement === 'authored' ? 'authored' :
          (row.involvement === 'mentioned' ? 'mentioned' : 'all'));
    const sort: IssueListSort = row.sort === 'created' ? 'created' : 'updated';
    const labels: string[] = [];
    const seenLabels: Set<string> = new Set();
    if (Array.isArray(row.labels)) {
      const rawLabels = row.labels as Object[];
      for (let j = 0; j < rawLabels.length && labels.length < ISSUE_LIST_MAX_LABELS; j += 1) {
        const entry = rawLabels[j];
        if (
          typeof entry === 'string' &&
          entry.trim().length > 0 &&
          entry.length <= ISSUE_LIST_MAX_QUERY &&
          !CONTROL_CHAR_PATTERN.test(entry) &&
          !seenLabels.has(entry)
        ) {
          seenLabels.add(entry);
          labels.push(entry);
        }
      }
    }
    let assignee: IssueSavedViewAssignee | null = null;
    const assigneeRow = optionalRecord(row.assignee);
    if (assigneeRow !== undefined) {
      const login = nonEmptyVerbatim(assigneeRow.login);
      if (login !== null && login.length <= ISSUE_LIST_MAX_ASSIGNEE && !CONTROL_CHAR_PATTERN.test(login)) {
        assignee = {
          login,
          name: typeof assigneeRow.name === 'string' && assigneeRow.name.trim().length > 0 ? assigneeRow.name : null
        };
      }
    }
    const parsedView: IssueSavedView = {
      id,
      name: name.slice(0, ISSUE_SAVED_VIEW_MAX_NAME),
      query: typeof row.query === 'string' ? row.query.slice(0, ISSUE_LIST_MAX_QUERY) : '',
      state,
      involvement,
      sort,
      labels,
      assignee
    };
    const owners = parseIssueSavedViewOwners(row.owners);
    if (owners.length > 0) {
      parsedView.owners = owners;
    }
    const nameOwners = parseIssueSavedViewOwners(row.nameOwners);
    if (nameOwners.length > 0) {
      parsedView.nameOwners = nameOwners;
    }
    const queryOwners = parseIssueSavedViewOwners(row.queryOwners);
    if (queryOwners.length > 0 && parsedView.query.trim().length > 0) {
      parsedView.queryOwners = queryOwners;
    }
    const labelOwners = parseIssueSavedViewLabelOwners(row.labelOwners, labels);
    if (labels.includes('__proto__') && findIssueSavedViewLabelOwners(labelOwners, '__proto__') === undefined) {
      parsedView.labels = labels.filter((label: string) => label !== '__proto__');
    }
    if (labelOwners !== undefined) {
      parsedView.labelOwners = labelOwners;
    }
    const assigneeOwners = parseIssueSavedViewOwners(row.assigneeOwners);
    if (assigneeOwners.length > 0 && assignee !== null) {
      parsedView.assigneeOwners = assigneeOwners;
    }
    result.push(parsedView);
    if (result.length >= ISSUE_SAVED_VIEWS_MAX) break;
  }
  return result;
}

export function issueScopeRefPayload(ref: IssueScopeRef): Record<string, Object> {
  const payload: Record<string, Object> = {
    projectId: requireOpaqueValue(ref.projectId, '项目标识', MAX_OPAQUE_ID_LENGTH),
    tracker: requireTrackerKind(ref.tracker),
    scope: requireOpaqueValue(ref.scope, '范围标识', MAX_OPAQUE_SCOPE_LENGTH)
  };
  if (ref.host !== undefined) {
    payload.host = requireOpaqueValue(ref.host, '主机地址', MAX_OPAQUE_ID_LENGTH);
  }
  return payload;
}

export function issueRefPayload(ref: IssueRef): Record<string, Object> {
  const payload = issueScopeRefPayload({
    projectId: ref.projectId,
    tracker: ref.tracker,
    host: ref.host,
    scope: ref.scope
  });
  payload.key = requireOpaqueValue(ref.key, 'Issue 标识', MAX_OPAQUE_ID_LENGTH);
  return payload;
}

export function issueListPayload(input: IssueListRequest): Record<string, Object> {
  if (input.state !== 'all' && input.state !== 'open' && input.state !== 'closed') {
    throw new Error('Issue 状态筛选无效');
  }
  const payload: Record<string, Object> = { state: input.state };
  if (input.involvement !== undefined) {
    if (
      input.involvement !== 'all' &&
      input.involvement !== 'assigned' &&
      input.involvement !== 'authored' &&
      input.involvement !== 'mentioned'
    ) {
      throw new Error('Issue 参与筛选无效');
    }
    payload.involvement = input.involvement;
  }
  if (input.projectId !== undefined) {
    payload.projectId = requireOpaqueValue(input.projectId, '项目标识', MAX_OPAQUE_ID_LENGTH);
  }
  if (input.excludeProjectIds !== undefined) {
    if (!Array.isArray(input.excludeProjectIds) || input.excludeProjectIds.length > ISSUE_LIST_MAX_EXCLUDED_PROJECTS) {
      throw new Error('排除项目数量超出上限');
    }
    if (input.excludeProjectIds.length > 0) {
      const excluded: string[] = [];
      for (let i = 0; i < input.excludeProjectIds.length; i += 1) {
        excluded.push(requireOpaqueValue(input.excludeProjectIds[i], '排除项目标识', MAX_OPAQUE_ID_LENGTH));
      }
      payload.excludeProjectIds = excluded;
    }
  }
  if (input.host !== undefined) {
    payload.host = requireOpaqueValue(input.host, '主机地址', MAX_OPAQUE_ID_LENGTH);
  }
  if (input.limit !== undefined) {
    if (
      typeof input.limit !== 'number' ||
      !Number.isSafeInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > ISSUE_LIST_MAX_LIMIT
    ) {
      throw new Error('分页条数必须在 1 至 200 之间');
    }
    payload.limit = input.limit;
  }
  if (input.cursors !== undefined) {
    const cursorObj = record(input.cursors as Object);
    const cleanCursors: Record<string, string> = {};
    const keys = Object.keys(cursorObj);
    for (let i = 0; i < keys.length; i += 1) {
      const k = requireOpaqueValue(keys[i], '分页游标键', MAX_OPAQUE_SCOPE_LENGTH);
      const rawVal = cursorObj[keys[i]];
      if (typeof rawVal !== 'string') throw new Error('分页游标无效');
      cleanCursors[k] = requireOpaqueValue(rawVal, '分页游标', ISSUE_CURSOR_MAX_LENGTH);
    }
    payload['cursors'] = cleanCursors;
  }
  if (input.refresh !== undefined) {
    if (typeof input.refresh !== 'boolean') throw new Error('刷新参数无效');
    payload.refresh = input.refresh;
  }
  if (input.query !== undefined) {
    if (typeof input.query !== 'string' || CONTROL_CHAR_PATTERN.test(input.query)) {
      throw new Error('搜索关键词包含无效字符');
    }
    const trimmed = input.query.trim();
    if (trimmed.length > ISSUE_LIST_MAX_QUERY) {
      throw new Error('搜索关键词过长');
    }
    if (trimmed.length > 0) {
      payload.query = trimmed;
    }
  }
  if (input.labels !== undefined) {
    if (!Array.isArray(input.labels) || input.labels.length > ISSUE_LIST_MAX_LABELS) {
      throw new Error('标签筛选数量超出上限');
    }
    if (input.labels.length > 0) {
      const labels: string[] = [];
      for (let i = 0; i < input.labels.length; i += 1) {
        labels.push(requireOpaqueValue(input.labels[i], '标签筛选', ISSUE_LIST_MAX_QUERY));
      }
      payload.labels = labels;
    }
  }
  if (input.assignee !== undefined) {
    payload.assignee = requireOpaqueValue(input.assignee, '负责人筛选', ISSUE_LIST_MAX_ASSIGNEE);
  }
  if (input.sort !== undefined) {
    if (input.sort !== 'updated' && input.sort !== 'created') {
      throw new Error('排序方式无效');
    }
    payload.sort = input.sort;
  }
  return payload;
}

function summaryScopeGroupKey(ref: IssueScopeRef): string {
  const hostNorm = ref.host !== undefined ? ref.host.trim().toLowerCase() : '';
  return (
    ref.projectId + '\u0000' +
    ref.tracker.trim().toLowerCase() + '\u0000' +
    hostNorm + '\u0000' +
    ref.scope.trim().toLowerCase()
  );
}

function summaryChunkGroupKey(ref: IssueSummaryRef): string {
  const localNorm = typeof ref.localId === 'string' ? ref.localId.trim() : '';
  const envNorm = typeof ref.environmentId === 'string' ? ref.environmentId.trim() : '';
  return localNorm + '\u0000' + envNorm + '\u0000' + summaryScopeGroupKey(ref);
}

function requireSummaryKey(raw: string): string {
  if (typeof raw !== 'string' || CONTROL_CHAR_PATTERN.test(raw)) {
    throw new Error('Issue 摘要标识包含无效字符');
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > ISSUE_SUMMARY_KEY_MAX) {
    throw new Error('Issue 摘要标识无效或过长');
  }
  return trimmed;
}

export function chunkIssueSummaryRefs(
  refs: IssueSummaryRef[],
  limit: number = ISSUE_SUMMARY_BATCH_LIMIT
): IssueSummaryRef[][] {
  if (!Array.isArray(refs) || refs.length === 0) return [];
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 1) {
    throw new Error('Issue 摘要分批上限必须为正整数');
  }
  const batchLimit = Math.min(Math.floor(limit), ISSUE_SUMMARY_BATCH_LIMIT);
  const scopeOrder: string[] = [];
  const buckets: Map<string, IssueSummaryRef[]> = new Map();
  const seenKeysByScope: Map<string, Set<string>> = new Map();

  for (let i = 0; i < refs.length; i += 1) {
    const ref = refs[i];
    if (
      ref === undefined ||
      ref === null ||
      typeof ref.projectId !== 'string' || ref.projectId.trim().length === 0 ||
      typeof ref.tracker !== 'string' || ref.tracker.trim().length === 0 ||
      typeof ref.scope !== 'string' || ref.scope.trim().length === 0 ||
      typeof ref.key !== 'string' || ref.key.trim().length === 0
    ) {
      continue;
    }
    const groupKey = summaryChunkGroupKey(ref);
    let bucket = buckets.get(groupKey);
    let seen = seenKeysByScope.get(groupKey);
    if (bucket === undefined || seen === undefined) {
      bucket = [];
      seen = new Set<string>();
      scopeOrder.push(groupKey);
      buckets.set(groupKey, bucket);
      seenKeysByScope.set(groupKey, seen);
    }
    const canonKey = canonicalIssueKey(ref.key);
    if (seen.has(canonKey)) continue;
    seen.add(canonKey);
    bucket.push(ref);
  }

  const result: IssueSummaryRef[][] = [];
  for (let i = 0; i < scopeOrder.length; i += 1) {
    const bucket = buckets.get(scopeOrder[i]);
    if (bucket === undefined) continue;
    for (let offset = 0; offset < bucket.length; offset += batchLimit) {
      result.push(bucket.slice(offset, offset + batchLimit));
    }
  }
  return result;
}

export function issueSummariesPayload(scopeRef: IssueScopeRef, keys: string[]): Record<string, Object> {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error('批量摘要至少需要一个 Issue 标识');
  }
  const payload = issueScopeRefPayload(scopeRef);
  const cleanKeys: string[] = [];
  const seen: Set<string> = new Set();
  for (let i = 0; i < keys.length; i += 1) {
    const key = requireSummaryKey(keys[i]);
    const canon = canonicalIssueKey(key);
    if (seen.has(canon)) continue;
    seen.add(canon);
    cleanKeys.push(key);
  }
  if (cleanKeys.length === 0 || cleanKeys.length > ISSUE_SUMMARY_BATCH_LIMIT) {
    throw new Error('单次批量摘要最多支持 64 条 Issue');
  }
  payload.keys = cleanKeys;
  return payload;
}

export function issueSummariesInput(refs: IssueSummaryRef[]): Record<string, Object> {
  if (!Array.isArray(refs) || refs.length === 0) {
    throw new Error('批量摘要至少需要一个 Issue 标识');
  }
  const first = refs[0];
  const expectedScopeKey = summaryScopeGroupKey(first);
  const keys: string[] = [];
  for (let i = 0; i < refs.length; i += 1) {
    const ref = refs[i];
    if (summaryScopeGroupKey(ref) !== expectedScopeKey) {
      throw new Error('单次批量摘要请求必须属于同一项目和范围');
    }
    keys.push(ref.key);
  }
  const scopeRef: IssueScopeRef = {
    projectId: first.projectId,
    tracker: first.tracker,
    scope: first.scope
  };
  if (first.host !== undefined && first.host.length > 0) {
    scopeRef.host = first.host;
  }
  return issueSummariesPayload(scopeRef, keys);
}

export function issueDetailPayload(ref: IssueRef, refresh?: boolean): Record<string, Object> {
  const payload = issueRefPayload(ref);
  if (refresh !== undefined) {
    if (typeof refresh !== 'boolean') throw new Error('刷新参数无效');
    payload.refresh = refresh;
  }
  return payload;
}

export function issueCommentsPagePayload(ref: IssueRef, cursor: string): Record<string, Object> {
  const payload = issueRefPayload(ref);
  payload.cursor = requireOpaqueValue(cursor, '评论分页游标', ISSUE_CURSOR_MAX_LENGTH);
  return payload;
}

export function issueTemplatesPayload(scopeRef: IssueScopeRef): Record<string, Object> {
  return issueScopeRefPayload(scopeRef);
}

export function issueCandidatesPayload(scopeRef: IssueScopeRef, query?: string): Record<string, Object> {
  const payload = issueScopeRefPayload(scopeRef);
  if (query !== undefined) {
    if (typeof query !== 'string' || CONTROL_CHAR_PATTERN.test(query) || query.length > ISSUE_CANDIDATES_MAX_QUERY) {
      throw new Error('候选人搜索关键词无效或过长');
    }
    const trimmed = query.trim();
    if (trimmed.length > 0) {
      payload.query = trimmed;
    }
  }
  return payload;
}

export function issueLinkedThreadsPayload(key: ThreadIssueKey): Record<string, Object> {
  return {
    tracker: requireTrackerKind(key.tracker),
    host: requireOpaqueValue(key.host, '主机地址', MAX_OPAQUE_ID_LENGTH),
    scope: requireOpaqueValue(key.scope, '范围标识', MAX_OPAQUE_SCOPE_LENGTH),
    key: requireOpaqueValue(key.key, 'Issue 标识', MAX_OPAQUE_ID_LENGTH)
  };
}

export function issueCreatePayload(input: IssueCreateRequest): Record<string, Object> {
  const payload = issueScopeRefPayload({
    projectId: input.projectId,
    tracker: input.tracker,
    host: input.host,
    scope: input.scope
  });
  payload.title = requireIssueTitle(input.title);
  if (typeof input.body !== 'string' || input.body.length > ISSUE_CREATE_MAX_BODY) {
    throw new Error('Issue 正文无效或过长');
  }
  if (!Array.isArray(input.labels) || input.labels.length > ISSUE_CREATE_MAX_LABELS) {
    throw new Error('标签数量超出上限');
  }
  if (!Array.isArray(input.assignees) || input.assignees.length > ISSUE_CREATE_MAX_ASSIGNEES) {
    throw new Error('负责人数量超出上限');
  }
  const labels: string[] = [];
  for (let i = 0; i < input.labels.length; i += 1) {
    labels.push(requireOpaqueValue(input.labels[i], '标签', MAX_OPAQUE_ID_LENGTH));
  }
  const assignees: string[] = [];
  for (let i = 0; i < input.assignees.length; i += 1) {
    assignees.push(requireOpaqueValue(input.assignees[i], '负责人', MAX_OPAQUE_ID_LENGTH));
  }
  payload.body = input.body;
  payload.labels = labels;
  payload.assignees = assignees;
  return payload;
}

export function issueCommentPayload(
  ref: IssueRef,
  body: string,
  audience?: IssueCommentAudience
): Record<string, Object> {
  const payload = issueRefPayload(ref);
  if (typeof body !== 'string' || body.trim().length === 0 || body.length > ISSUE_COMMENT_MAX_BODY) {
    throw new Error('评论内容无效或过长');
  }
  payload.body = body;
  if (audience !== undefined) {
    if (audience !== 'internal' && audience !== 'public') {
      throw new Error('评论可见范围无效');
    }
    payload.audience = audience;
  }
  return payload;
}

export function issueUpdatePayload(ref: IssueRef, patch: IssueUpdatePatch): Record<string, Object> {
  const payload = issueRefPayload(ref);
  let hasField = false;
  if (patch.title !== undefined) {
    payload.title = requireIssueTitle(patch.title);
    hasField = true;
  }
  if (patch.body !== undefined) {
    if (typeof patch.body !== 'string' || patch.body.length > ISSUE_CREATE_MAX_BODY) {
      throw new Error('Issue 正文无效或过长');
    }
    payload.body = patch.body;
    hasField = true;
  }
  if (patch.labels !== undefined) {
    if (!Array.isArray(patch.labels) || patch.labels.length > ISSUE_CREATE_MAX_LABELS) {
      throw new Error('标签数量超出上限');
    }
    const labels: string[] = [];
    for (let i = 0; i < patch.labels.length; i += 1) {
      labels.push(requireOpaqueValue(patch.labels[i], '标签', MAX_OPAQUE_ID_LENGTH));
    }
    payload.labels = labels;
    hasField = true;
  }
  if (patch.assignees !== undefined) {
    if (!Array.isArray(patch.assignees) || patch.assignees.length > ISSUE_CREATE_MAX_ASSIGNEES) {
      throw new Error('负责人数量超出上限');
    }
    const assignees: string[] = [];
    for (let i = 0; i < patch.assignees.length; i += 1) {
      assignees.push(requireOpaqueValue(patch.assignees[i], '负责人', MAX_OPAQUE_ID_LENGTH));
    }
    payload.assignees = assignees;
    hasField = true;
  }
  if (!hasField) {
    throw new Error('至少需要更新一项 Issue 字段');
  }
  return payload;
}

export function issueSetStatePayload(ref: IssueRef, state: string): Record<string, Object> {
  const payload = issueRefPayload(ref);
  payload.state = requireOpaqueValue(state, '目标状态', MAX_OPAQUE_ID_LENGTH);
  return payload;
}

export function issueReactPayload(
  ref: IssueRef,
  content: string,
  reacted: boolean,
  subjectId?: string
): Record<string, Object> {
  const payload = issueRefPayload(ref);
  if (typeof content !== 'string' || !ISSUE_REACTION_CONTENTS.includes(content)) {
    throw new Error('不支持的回应表情');
  }
  if (typeof reacted !== 'boolean') {
    throw new Error('回应状态无效');
  }
  if (subjectId !== undefined) {
    payload.subjectId = requireOpaqueValue(subjectId, '回应对象标识', MAX_OPAQUE_ID_LENGTH);
  }
  payload.content = content;
  payload.reacted = reacted;
  return payload;
}

export function issueTrackerConnectPayload(input: IssueTrackerConnectRequest): Record<string, Object | null> {
  const tracker = requireTrackerKind(input.tracker);
  if (input.addAccount !== undefined && typeof input.addAccount !== 'boolean') {
    throw new Error('新增账号参数无效');
  }
  if (input.addAccount === true && input.token === null) {
    throw new Error('新增账号必须提供凭据');
  }
  if (input.addAccount === true && input.accountId !== undefined) {
    throw new Error('新增账号不能同时指定已有账号标识');
  }
  const payload: Record<string, Object | null> = { tracker };
  if (input.accountId !== undefined) {
    payload.accountId = requireAccountId(input.accountId);
  }
  if (input.addAccount !== undefined) {
    payload.addAccount = input.addAccount;
  }
  if (input.token === null) {
    payload.token = null;
    return payload;
  }
  if (typeof input.token !== 'string' || CONTROL_CHAR_PATTERN.test(input.token)) {
    throw new Error('凭据包含无效字符');
  }
  const token = input.token.trim();
  if (token.length === 0 || token.length > ISSUE_TRACKER_TOKEN_MAX) {
    throw new Error('凭据无效或过长');
  }
  payload.token = token;
  if (input.fields !== undefined) {
    const fieldObj = record(input.fields as Object);
    const cleanFields: Record<string, string> = {};
    const keys = Object.keys(fieldObj);
    let count = 0;
    for (let i = 0; i < keys.length; i += 1) {
      const k = requireOpaqueValue(keys[i], '凭据字段名', 128);
      const rawVal = fieldObj[keys[i]];
      if (typeof rawVal !== 'string' || CONTROL_CHAR_PATTERN.test(rawVal)) {
        throw new Error('凭据字段值包含无效字符');
      }
      const trimmedVal = rawVal.trim();
      if (trimmedVal.length === 0 || trimmedVal.length > ISSUE_TRACKER_FIELD_MAX) {
        throw new Error('凭据字段值无效或过长');
      }
      cleanFields[k] = trimmedVal;
      count += 1;
    }
    if (count > 0) {
      payload.fields = cleanFields;
    }
  }
  return payload;
}

export function issueTrackerBindProjectPayload(input: IssueTrackerBindProjectRequest): Record<string, Object | null> {
  const projectId = requireOpaqueValue(input.projectId, '项目标识', MAX_OPAQUE_ID_LENGTH);
  if (input.binding === null) {
    const payload: Record<string, Object | null> = { projectId, binding: null };
    if (input.accountId !== undefined) {
      payload.accountId = requireAccountId(input.accountId);
    }
    return payload;
  }
  const tracker = requireTrackerKind(input.binding.tracker);
  const scope = requireOpaqueValue(input.binding.scope, '绑定范围', MAX_OPAQUE_SCOPE_LENGTH);
  const additionalScopes: string[] = [];
  if (input.binding.additionalScopes !== undefined) {
    const rawAdditional = input.binding.additionalScopes;
    if (!Array.isArray(rawAdditional) || rawAdditional.length > MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES) {
      throw new Error('附加范围数量超出上限');
    }
    for (let i = 0; i < rawAdditional.length; i += 1) {
      additionalScopes.push(requireOpaqueValue(rawAdditional[i], '附加范围', MAX_OPAQUE_SCOPE_LENGTH));
    }
  }
  const bindingObj: Record<string, Object> = { tracker, scope };
  if (input.binding.accountId !== undefined) {
    bindingObj['accountId'] = requireAccountId(input.binding.accountId);
  }
  if (additionalScopes.length > 0) {
    bindingObj['additionalScopes'] = additionalScopes;
  }
  return { projectId, binding: bindingObj };
}

export function threadIssueLinkCommand(
  commandId: string,
  threadId: string,
  link: ThreadIssueLinkInput
): Record<string, Object> {
  if (link.source !== 'manual' && link.source !== 'agent') {
    throw new Error('关联来源无效');
  }
  const url = requireOpaqueValue(link.url, 'Issue 链接', 4096);
  if (issueSafeWebUrl(url) === null) {
    throw new Error('Issue 链接格式无效');
  }
  return {
    type: 'thread.issue.link',
    commandId: requireOpaqueValue(commandId, '命令标识', MAX_OPAQUE_ID_LENGTH),
    threadId: requireOpaqueValue(threadId, '会话标识', MAX_OPAQUE_ID_LENGTH),
    tracker: requireTrackerKind(link.tracker),
    host: requireOpaqueValue(link.host, '主机地址', MAX_OPAQUE_ID_LENGTH),
    scope: requireOpaqueValue(link.scope, '范围标识', MAX_OPAQUE_SCOPE_LENGTH),
    key: requireOpaqueValue(link.key, 'Issue 标识', MAX_OPAQUE_ID_LENGTH),
    projectId: requireOpaqueValue(link.projectId, '项目标识', MAX_OPAQUE_ID_LENGTH),
    url,
    displayKey: requireOpaqueValue(link.displayKey, '显示编号', MAX_OPAQUE_ID_LENGTH),
    title: requireOpaqueValue(link.title, 'Issue 标题', ISSUE_CREATE_MAX_TITLE),
    source: link.source
  };
}

export function threadIssueUnlinkCommand(
  commandId: string,
  threadId: string,
  key: ThreadIssueKey
): Record<string, Object> {
  return {
    type: 'thread.issue.unlink',
    commandId: requireOpaqueValue(commandId, '命令标识', MAX_OPAQUE_ID_LENGTH),
    threadId: requireOpaqueValue(threadId, '会话标识', MAX_OPAQUE_ID_LENGTH),
    tracker: requireTrackerKind(key.tracker),
    host: requireOpaqueValue(key.host, '主机地址', MAX_OPAQUE_ID_LENGTH),
    scope: requireOpaqueValue(key.scope, '范围标识', MAX_OPAQUE_SCOPE_LENGTH),
    key: requireOpaqueValue(key.key, 'Issue 标识', MAX_OPAQUE_ID_LENGTH)
  };
}

export function canonicalIssueKey(key: string): string {
  return key.trim().toLowerCase();
}

export function issueIdentityKey(tracker: string, host: string, scope: string, key: string): string {
  return (
    tracker.trim().toLowerCase() + '\u0000' +
    host.trim().toLowerCase() + '\u0000' +
    scope.trim().toLowerCase() + '\u0000' +
    canonicalIssueKey(key)
  );
}

export function issueKeysEqual(left: ThreadIssueKey, right: ThreadIssueKey): boolean {
  return (
    issueIdentityKey(left.tracker, left.host, left.scope, left.key) ===
    issueIdentityKey(right.tracker, right.host, right.scope, right.key)
  );
}

export function issueRowIdentity(entry: IssueListEntry): string {
  return (entry.localId || '') + '\u0000' + entry.projectId + '\u0000' +
    issueIdentityKey(entry.tracker, entry.host, entry.scope, entry.key);
}

function sessionIdentityField(value: Object | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function sessionSortedStrings(value: Object | undefined): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = value as Object[];
  const seen: Set<string> = new Set();
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (typeof item === 'string' && item.length > 0) {
      seen.add(item);
    }
  }
  return Array.from(seen).sort();
}

export function issueSessionIdentityKey(sessionAccess: Object | undefined): string {
  if (
    sessionAccess === undefined ||
    sessionAccess === null ||
    typeof sessionAccess !== 'object' ||
    Array.isArray(sessionAccess)
  ) {
    return '';
  }
  const row = sessionAccess as Record<string, Object>;
  if (row.authenticated !== true) {
    return '';
  }
  const parts: (boolean | string | string[] | null)[] = [
    true,
    sessionIdentityField(row.sessionId),
    sessionIdentityField(row.subject),
    sessionIdentityField(row.userId),
    sessionIdentityField(row.deviceId),
    sessionIdentityField(row.role),
    sessionSortedStrings(row.permissions),
    sessionSortedStrings(row.scopes)
  ];
  return JSON.stringify(parts);
}

function sessionPrincipalField(value: Object | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function issueSessionPrincipalKey(sessionAccess: Object | undefined): string {
  if (
    sessionAccess === undefined ||
    sessionAccess === null ||
    typeof sessionAccess !== 'object' ||
    Array.isArray(sessionAccess)
  ) {
    return '';
  }
  const row = sessionAccess as Record<string, Object>;
  if (row.authenticated !== true) {
    return '';
  }
  const sessionId = sessionPrincipalField(row.sessionId);
  const subject = sessionPrincipalField(row.subject);
  const userId = sessionPrincipalField(row.userId);
  const deviceId = sessionPrincipalField(row.deviceId);
  if (
    sessionId.length === 0 &&
    subject.length === 0 &&
    userId.length === 0 &&
    deviceId.length === 0
  ) {
    return '';
  }
  return JSON.stringify([true, sessionId, subject, userId, deviceId]);
}

export function issueHasVerifiedSessionPrincipal(sessionAccess: Object | undefined): boolean {
  return issueSessionPrincipalKey(sessionAccess).length > 0;
}

export function isSystemGeneratedSavedViewName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed === '指派给我的议题' || trimmed === '我创建的议题') {
    return true;
  }
  const match = /^视图 ([1-9]\d*)$/.exec(trimmed);
  if (match === null) return false;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num >= 1 && num <= ISSUE_SAVED_VIEWS_MAX;
}

const SHA256_K: number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function utf8EncodeBytes(value: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const low = value.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        i += 1;
        const cp = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        continue;
      }
    }
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
  }
  return bytes;
}

function sha256Hex(value: string): string {
  const msg = utf8EncodeBytes(value);
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) {
    msg.push(0);
  }
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  msg.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  msg.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w: number[] = new Array<number>(64);

  for (let offset = 0; offset < msg.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const p = offset + i * 4;
      w[i] = ((msg[p] << 24) | (msg[p + 1] << 16) | (msg[p + 2] << 8) | msg[p + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  const words: number[] = [h0, h1, h2, h3, h4, h5, h6, h7];
  let hex = '';
  for (let i = 0; i < words.length; i += 1) {
    hex += words[i].toString(16).padStart(8, '0');
  }
  return hex;
}

function decodeBase64UrlUtf8(segment: string): string | undefined {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  if (!segment || segment.length > 16384 || !/^[A-Za-z0-9_-]+$/.test(segment) || segment.length % 4 === 1) {
    return undefined;
  }
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < segment.length; i += 1) {
    const idx = alphabet.indexOf(segment[i]);
    if (idx < 0) return undefined;
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) return undefined;
  let result = '';
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    let cp = 0;
    if (first < 0x80) {
      cp = first;
    } else if ((first & 0xe0) === 0xc0 && i < bytes.length) {
      cp = ((first & 31) << 6) | (bytes[i++] & 63);
    } else if ((first & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      cp = ((first & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    } else if ((first & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      cp = ((first & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    } else {
      return undefined;
    }
    if (cp <= 0xffff) {
      result += String.fromCharCode(cp);
    } else {
      cp -= 0x10000;
      result += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    }
  }
  return result;
}

interface DecodedServerSessionClaims {
  sessionId: string;
  subject: string;
  deviceId: string;
}

function decodeServerSessionTokenClaims(token: string): DecodedServerSessionClaims | undefined {
  const trimmed = token.trim();
  const dot = trimmed.indexOf('.');
  if (dot <= 0 || dot !== trimmed.lastIndexOf('.') || dot === trimmed.length - 1) {
    return undefined;
  }
  const decoded = decodeBase64UrlUtf8(trimmed.slice(0, dot));
  if (decoded === undefined) return undefined;
  try {
    const parsed = optionalRecord(JSON.parse(decoded) as Object);
    if (parsed === undefined || parsed.kind !== 'session') return undefined;
    const sid = sessionPrincipalField(parsed.sid);
    if (sid.length === 0) return undefined;
    return {
      sessionId: sid,
      subject: sessionPrincipalField(parsed.sub),
      deviceId: sessionPrincipalField(parsed.jkt)
    };
  } catch (_) {
    return undefined;
  }
}

export function enrichVerifiedSessionAccess(
  access: Object | undefined,
  environmentId: string,
  bearerOrDpopToken: string,
  cloudAccountId: string
): Object | undefined {
  const row = optionalRecord(access);
  if (row === undefined || row.authenticated !== true) {
    return access;
  }
  if (issueSessionPrincipalKey(access).length > 0) {
    return access;
  }
  const cloudAccount = cloudAccountId.trim();
  const token = bearerOrDpopToken.trim();
  if (cloudAccount.length === 0 && token.length === 0) {
    return access;
  }
  const copy: Record<string, Object> = {};
  const keys = Object.keys(row);
  for (let i = 0; i < keys.length; i += 1) {
    copy[keys[i]] = row[keys[i]];
  }
  if (cloudAccount.length > 0) {
    copy['userId'] = 'cloud:' + cloudAccount;
    return copy;
  }
  const claims = decodeServerSessionTokenClaims(token);
  if (claims !== undefined) {
    copy['sessionId'] = claims.sessionId;
    if (claims.subject.length > 0) {
      copy['subject'] = claims.subject;
    }
    if (claims.deviceId.length > 0) {
      copy['deviceId'] = claims.deviceId;
    }
    return copy;
  }
  copy['sessionId'] = 'tok:' + sha256Hex('t3-session:' + environmentId.trim() + ':' + token);
  return copy;
}

export function tagIssueEntries(
  entries: IssueListEntry[],
  localId: string,
  environmentId: string,
  environmentLabel: string
): IssueListEntry[] {
  const result: IssueListEntry[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const src = entries[i];
    const tagged: IssueListEntry = {
      tracker: src.tracker,
      host: src.host,
      scope: src.scope,
      key: src.key,
      displayKey: src.displayKey,
      title: src.title,
      url: src.url,
      author: src.author,
      state: src.state,
      createdAt: src.createdAt,
      updatedAt: src.updatedAt,
      closedAt: src.closedAt,
      assignees: src.assignees,
      labels: src.labels,
      commentCount: src.commentCount,
      projectId: src.projectId,
      projectTitle: src.projectTitle,
      localId,
      environmentId,
      environmentLabel
    };
    result.push(tagged);
  }
  return result;
}

function issueMergeIdentityKey(entry: IssueListEntry): string {
  return 'id:' + issueIdentityKey(entry.tracker, entry.host, entry.scope, entry.key);
}

function issueMergeUrlKey(entry: IssueListEntry): string {
  const trimmed = entry.url.trim();
  return trimmed.length > 0 ? 'url:' + trimmed.toLowerCase() : '';
}

function issueSortTimestamp(entry: IssueListEntry, sort: IssueListSort): number {
  const parsed = Date.parse(sort === 'created' ? entry.createdAt : entry.updatedAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeIssueEntries(
  existing: IssueListEntry[],
  incoming: IssueListEntry[],
  sort?: IssueListSort
): IssueListEntry[] {
  const effectiveSort: IssueListSort = sort === 'created' ? 'created' : 'updated';
  const bySlot: Map<string, IssueListEntry> = new Map();
  const idToSlot: Map<string, string> = new Map();
  const urlToSlot: Map<string, string> = new Map();
  const upsert = (entry: IssueListEntry): void => {
    const idKey = issueMergeIdentityKey(entry);
    const urlKey = issueMergeUrlKey(entry);
    const existingById = idToSlot.get(idKey);
    const existingByUrl = urlKey.length > 0 ? urlToSlot.get(urlKey) : undefined;
    const slot = existingByUrl ?? existingById ?? (urlKey.length > 0 ? urlKey : idKey);
    if (existingById !== undefined && existingById !== slot) {
      bySlot.delete(existingById);
    }
    if (existingByUrl !== undefined && existingByUrl !== slot) {
      bySlot.delete(existingByUrl);
    }
    bySlot.set(slot, entry);
    idToSlot.set(idKey, slot);
    if (urlKey.length > 0) {
      urlToSlot.set(urlKey, slot);
    }
  };
  for (let i = 0; i < existing.length; i += 1) {
    upsert(existing[i]);
  }
  for (let i = 0; i < incoming.length; i += 1) {
    upsert(incoming[i]);
  }
  const merged = Array.from(bySlot.values());
  merged.sort((left: IssueListEntry, right: IssueListEntry): number =>
    issueSortTimestamp(right, effectiveSort) - issueSortTimestamp(left, effectiveSort)
  );
  return merged;
}

export function filterIssueEntriesFallback(
  entries: IssueListEntry[],
  trackers: IssueTrackerSummary[],
  query: string
): IssueListEntry[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return entries.slice();
  const canSearchMap: Map<string, boolean> = new Map();
  for (let i = 0; i < trackers.length; i += 1) {
    const t = trackers[i];
    const mapKey = t.tracker.toLowerCase() + '\u0000' + t.host.toLowerCase();
    const supportsSearch = t.capabilities !== null && t.capabilities.search === true;
    const prev = canSearchMap.get(mapKey);
    canSearchMap.set(mapKey, prev === true || supportsSearch);
  }
  const result: IssueListEntry[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const mapKey = entry.tracker.toLowerCase() + '\u0000' + entry.host.toLowerCase();
    if (canSearchMap.get(mapKey) === true) {
      result.push(entry);
      continue;
    }
    if (
      entry.title.toLowerCase().includes(needle) ||
      entry.displayKey.toLowerCase().includes(needle) ||
      entry.key.toLowerCase().includes(needle)
    ) {
      result.push(entry);
    }
  }
  return result;
}

export function hasIssueCursors(cursors: Record<string, string> | undefined): boolean {
  if (cursors === undefined) return false;
  const keys = Object.keys(cursors);
  for (let i = 0; i < keys.length; i += 1) {
    const val = cursors[keys[i]];
    if (typeof val === 'string' && val.trim().length > 0) return true;
  }
  return false;
}

export function mergeIssueComments(older: IssueComment[], current: IssueComment[]): IssueComment[] {
  if (older.length === 0) return current.slice();
  const seen: Set<string> = new Set();
  for (let i = 0; i < current.length; i += 1) {
    seen.add(current[i].id);
  }
  const prepended: IssueComment[] = [];
  for (let i = 0; i < older.length; i += 1) {
    const comment = older[i];
    if (!seen.has(comment.id)) {
      seen.add(comment.id);
      prepended.push(comment);
    }
  }
  return prepended.concat(current);
}

export function issueWriteAccess(
  detail: IssueDetail,
  canWrite: boolean,
  connected?: boolean
): IssueWriteAccess {
  let blocked = '';
  if (connected === false) {
    blocked = '当前环境未连接，暂为只读。';
  } else if (!canWrite) {
    blocked = '当前会话缺少源代码写入权限，无法修改此 Issue。';
  } else if (!detail.writable) {
    blocked = '此 Issue 不在已绑定项目范围内，仅支持只读查看。';
  }
  const allowed = blocked === '';
  const states: IssueState[] = allowed && detail.viewerPermissions.setState
    ? detail.states.filter((state: IssueState) => state.name !== detail.state.name)
    : [];
  return {
    blocked,
    comment: allowed && detail.capabilities.comment && detail.viewerPermissions.comment,
    edit: allowed && detail.capabilities.edit && detail.viewerPermissions.edit,
    labels: allowed && detail.capabilities.labels && detail.viewerPermissions.labels,
    assignees: allowed && detail.capabilities.assignees && detail.viewerPermissions.assignees,
    react: allowed && detail.capabilities.reactions,
    states
  };
}

export function issueStatusPresentation(state: IssueState): IssueStatusPresentation {
  if (state.category === 'open') {
    return {
      label: state.name || 'Open',
      tone: 'success',
      closedNotPlanned: false
    };
  }
  if (state.category === 'closed') {
    const closedNotPlanned =
      state.closeReason !== undefined &&
      state.closeReason.length > 0 &&
      state.closeReason !== 'completed';
    if (closedNotPlanned) {
      return {
        label: state.name || 'Closed',
        tone: 'neutral',
        closedNotPlanned: true
      };
    }
    return {
      label: state.name || 'Closed',
      tone: 'info',
      closedNotPlanned: false
    };
  }
  return {
    label: state.name || state.category,
    tone: 'neutral',
    closedNotPlanned: false
  };
}

export function issueReactionEmoji(content: string): string {
  if (content === 'thumbs-up') return '👍';
  if (content === 'thumbs-down') return '👎';
  if (content === 'laugh') return '😄';
  if (content === 'hooray') return '🎉';
  if (content === 'confused') return '😕';
  if (content === 'heart') return '❤️';
  if (content === 'rocket') return '🚀';
  if (content === 'eyes') return '👀';
  return content;
}

export function issueEventSentence(event: IssueEvent): string {
  if (event.kind === 'closed') {
    return event.detail ? '关闭了此 Issue（' + event.detail + '）' : '关闭了此 Issue';
  }
  if (event.kind === 'reopened') {
    return '重新打开了此 Issue';
  }
  if (event.kind === 'labeled') {
    return event.detail ? '添加了标签「' + event.detail + '」' : '添加了标签';
  }
  if (event.kind === 'unlabeled') {
    return event.detail ? '移除了标签「' + event.detail + '」' : '移除了标签';
  }
  if (event.kind === 'assigned') {
    return event.detail ? '指派了 ' + event.detail : '指派了负责人';
  }
  if (event.kind === 'unassigned') {
    return event.detail ? '取消了 ' + event.detail + ' 的指派' : '取消了负责人指派';
  }
  if (event.kind === 'renamed') {
    return event.detail ? '将标题修改为「' + event.detail + '」' : '修改了标题';
  }
  if (event.kind === 'referenced') {
    return event.detail ? '在 ' + event.detail + ' 中引用了此 Issue' : '引用了此 Issue';
  }
  if (event.kind === 'state-changed') {
    return event.detail ? '将状态更改为「' + event.detail + '」' : '更改了状态';
  }
  return event.detail
    ? '更新了 Issue（' + event.kind + '：' + event.detail + '）'
    : '更新了 Issue（' + event.kind + '）';
}

export function issueDisplayScopeKey(scope: string, displayKey: string): string {
  if (!scope) return displayKey;
  if (!displayKey) return scope;
  if (
    displayKey.startsWith(scope + '-') ||
    displayKey.toLowerCase().startsWith(scope.toLowerCase() + '-')
  ) {
    return displayKey;
  }
  if (displayKey.startsWith('#')) {
    return scope + displayKey;
  }
  return scope + ' · ' + displayKey;
}

export function issueLabelsAfterPicks(current: IssueLabel[], selectedNames: string[]): string[] {
  const selectedSet: Set<string> = new Set();
  for (let i = 0; i < selectedNames.length; i += 1) {
    const name = selectedNames[i];
    if (name.trim().length > 0) selectedSet.add(name);
  }
  const result: string[] = [];
  const emitted: Set<string> = new Set();
  for (let i = 0; i < current.length; i += 1) {
    const name = current[i].name;
    if (selectedSet.has(name) && !emitted.has(name)) {
      emitted.add(name);
      result.push(name);
    }
  }
  for (let i = 0; i < selectedNames.length; i += 1) {
    const name = selectedNames[i];
    if (name.trim().length > 0 && !emitted.has(name)) {
      emitted.add(name);
      result.push(name);
    }
  }
  return result;
}

export function issueAssigneesAfterPicks(
  current: IssueActor[],
  selectedLogins: string[],
  candidates: IssueAssigneeCandidate[]
): string[] {
  const selectedLower: Set<string> = new Set();
  for (let i = 0; i < selectedLogins.length; i += 1) {
    const login = selectedLogins[i];
    if (login.trim().length > 0) selectedLower.add(login.toLowerCase());
  }
  const currentLower: Set<string> = new Set();
  const result: string[] = [];
  for (let i = 0; i < current.length; i += 1) {
    const login = current[i].login;
    const lower = login.toLowerCase();
    currentLower.add(lower);
    if (selectedLower.has(lower)) {
      result.push(login);
    }
  }
  const candidateIdByLogin: Map<string, string> = new Map();
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const lower = candidate.login.toLowerCase();
    if (!candidateIdByLogin.has(lower)) {
      candidateIdByLogin.set(lower, candidate.id);
    }
  }
  const addedLower: Set<string> = new Set();
  for (let i = 0; i < selectedLogins.length; i += 1) {
    const login = selectedLogins[i];
    if (login.trim().length === 0) continue;
    const lower = login.toLowerCase();
    if (currentLower.has(lower) || addedLower.has(lower)) continue;
    addedLower.add(lower);
    const candidateId = candidateIdByLogin.get(lower);
    result.push(candidateId !== undefined && candidateId.trim().length > 0 ? candidateId : login);
  }
  return result;
}

export function mergeIssueCandidates(lists: IssueCandidates[]): IssueCandidates {
  const labelsMap: Map<string, IssueLabelCandidate> = new Map();
  const assigneesMap: Map<string, IssueAssigneeCandidate> = new Map();
  let assigneeSearch = false;
  let truncated = false;
  for (let i = 0; i < lists.length; i += 1) {
    const list = lists[i];
    if (list.assigneeSearch) assigneeSearch = true;
    if (list.truncated) truncated = true;
    for (let j = 0; j < list.labels.length; j += 1) {
      const label = list.labels[j];
      if (!labelsMap.has(label.name)) {
        labelsMap.set(label.name, label);
      }
    }
    for (let j = 0; j < list.assignees.length; j += 1) {
      const actor = list.assignees[j];
      if (!assigneesMap.has(actor.login)) {
        assigneesMap.set(actor.login, actor);
      }
    }
  }
  const labels = Array.from(labelsMap.values()).sort((a: IssueLabelCandidate, b: IssueLabelCandidate): number =>
    a.name.localeCompare(b.name)
  );
  const assignees = Array.from(assigneesMap.values()).sort(
    (a: IssueAssigneeCandidate, b: IssueAssigneeCandidate): number => a.login.localeCompare(b.login)
  );
  return { labels, assignees, assigneeSearch, truncated };
}

export function issueSavedViewSignature(
  state: IssueListState,
  involvement: IssueInvolvement,
  sort: IssueListSort,
  query: string,
  labels: string[],
  assigneeLogin: string
): string {
  const labelSet: Set<string> = new Set();
  for (let i = 0; i < labels.length; i += 1) {
    const label = labels[i];
    if (label.trim().length > 0) labelSet.add(label);
  }
  const sortedLabels = Array.from(labelSet).sort();
  return JSON.stringify([
    state,
    involvement,
    sort,
    query.trim().toLowerCase(),
    sortedLabels,
    assigneeLogin.trim().toLowerCase()
  ]);
}

export function issueSavedViewMatches(
  view: IssueSavedView,
  state: IssueListState,
  involvement: IssueInvolvement,
  sort: IssueListSort,
  query: string,
  labels: string[],
  assigneeLogin: string
): boolean {
  const viewAssignee = view.assignee !== null ? view.assignee.login : '';
  return (
    issueSavedViewSignature(view.state, view.involvement, view.sort, view.query, view.labels, viewAssignee) ===
    issueSavedViewSignature(state, involvement, sort, query, labels, assigneeLogin)
  );
}

export function issueAgentTaskOptions(detail: IssueDetail): IssueAgentTaskOption[] {
  const isOpen = detail.state.category === 'open';
  return [
    {
      task: 'solve',
      title: '解决此 Issue',
      subtitle: isOpen ? '分析需求或缺陷、实现改动并完成验证' : '此 Issue 已关闭，仍可基于上下文复现或补修',
      disabled: false
    },
    {
      task: 'investigate',
      title: '排查根因与影响',
      subtitle: '定位相关代码路径、复现条件和潜在影响面',
      disabled: false
    },
    {
      task: 'plan',
      title: '制定实现方案',
      subtitle: '拆解改动步骤、边界条件与测试计划后再动手',
      disabled: false
    }
  ];
}

export function issueAgentPrompt(task: IssueAgentTask, detail: IssueDetail): string {
  const keyText = issueDisplayScopeKey(detail.scope, detail.displayKey);
  const ref = keyText + (detail.title ? '（' + detail.title + '）' : '');
  const safeUrl = issueSafeWebUrl(detail.url);
  const urlLine = safeUrl !== null ? '\nIssue 链接：' + safeUrl : (detail.url ? '\nIssue 链接：' + detail.url : '');
  if (task === 'solve') {
    return '请帮我解决 Issue ' + ref + '：先确认问题背景与代码上下文，提出并实现最小可行修复，然后补充必要的验证。' + urlLine;
  }
  if (task === 'investigate') {
    return '请帮我排查 Issue ' + ref + ' 的根本原因，定位涉及的模块与边界条件，先不要直接修改代码。' + urlLine;
  }
  return '请针对 Issue ' + ref + ' 制定详细的实现方案，说明涉及的文件、关键设计取舍以及测试验证计划。' + urlLine;
}

const GIT_HOST_ISSUE_TRACKERS: readonly string[] = [
  'github', 'gitlab', 'azure-devops', 'forgejo', 'gitea', 'gitcafe', 'tanstack-source'
];

const KNOWN_ISSUE_TRACKER_LABELS: Record<string, string> = {
  'github': 'GitHub',
  'gitlab': 'GitLab',
  'gitcafe': 'GitCafe',
  'gitea': 'Gitea',
  'forgejo': 'Forgejo',
  'azure-devops': 'Azure DevOps',
  'bitbucket': 'Bitbucket',
  'linear': 'Linear',
  'jira': 'Jira',
  'tanstack-source': 'TanStack Source'
};

export function isGitHostIssueTracker(tracker: string): boolean {
  return typeof tracker === 'string' && GIT_HOST_ISSUE_TRACKERS.includes(tracker.trim().toLowerCase());
}

export function issueTrackerLabel(tracker: string): string {
  if (typeof tracker !== 'string') return '';
  const trimmed = tracker.trim();
  if (trimmed.length === 0) return '';
  const lower = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(KNOWN_ISSUE_TRACKER_LABELS, lower)) {
    return KNOWN_ISSUE_TRACKER_LABELS[lower];
  }
  const parts = lower.split('-');
  const words: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.length > 0) {
      words.push(part.charAt(0).toUpperCase() + part.slice(1));
    }
  }
  return words.length > 0 ? words.join(' ') : trimmed;
}

export function issueTrackerFlatAccounts(list: IssueTrackerConnectionList): IssueTrackerConnection[] {
  return list.trackers.concat(list.accounts);
}

export function issueTrackerAllBindings(list: IssueTrackerConnectionList): Record<string, IssueTrackerProjectBinding> {
  const merged: Record<string, IssueTrackerProjectBinding> = {};
  const firstKeys = Object.keys(list.bindings);
  for (let i = 0; i < firstKeys.length; i += 1) {
    const key = firstKeys[i];
    merged[key] = list.bindings[key];
  }
  const accountKeys = Object.keys(list.accountBindings);
  for (let i = 0; i < accountKeys.length; i += 1) {
    const key = accountKeys[i];
    merged[key] = list.accountBindings[key];
  }
  return merged;
}

export function issueTrackerAccountKey(tracker: string, accountId?: string): string {
  return accountId !== undefined && accountId.length > 0 ? tracker + ':' + accountId : tracker;
}

export function issueTrackerBoundScopes(
  tracker: IssueTrackerConnection,
  binding: IssueTrackerProjectBinding | undefined
): string[] {
  if (binding === undefined) return [];
  const bindingAccount = binding.accountId !== undefined ? binding.accountId : '';
  const trackerAccount = tracker.accountId !== undefined ? tracker.accountId : '';
  if (binding.tracker !== tracker.tracker || bindingAccount !== trackerAccount) {
    return [];
  }
  const result: string[] = [];
  const seen: Set<string> = new Set();
  if (binding.scope.length > 0) {
    seen.add(binding.scope);
    result.push(binding.scope);
  }
  const extras: string[] = binding.additionalScopes ?? [];
  for (let i = 0; i < extras.length; i += 1) {
    const extra = extras[i];
    if (extra.length > 0 && !seen.has(extra)) {
      seen.add(extra);
      result.push(extra);
    }
  }
  return result;
}

export function issueTrackerBindingFor(
  tracker: IssueTrackerConnection,
  currentScopes: string[],
  nextScopes: string[]
): IssueTrackerProjectBinding | null {
  const nextSet: Set<string> = new Set();
  for (let i = 0; i < nextScopes.length; i += 1) {
    const key = nextScopes[i];
    if (key.trim().length > 0) nextSet.add(key);
  }
  const combined: string[] = [];
  const seen: Set<string> = new Set();
  for (let i = 0; i < currentScopes.length; i += 1) {
    const key = currentScopes[i];
    if (nextSet.has(key) && !seen.has(key)) {
      seen.add(key);
      combined.push(key);
    }
  }
  for (let i = 0; i < nextScopes.length; i += 1) {
    const key = nextScopes[i];
    if (key.trim().length > 0 && !seen.has(key)) {
      seen.add(key);
      combined.push(key);
    }
  }
  if (combined.length === 0) return null;
  const binding: IssueTrackerProjectBinding = {
    tracker: tracker.tracker,
    scope: combined[0],
    additionalScopes: combined.slice(1, 1 + MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES)
  };
  if (tracker.accountId !== undefined && tracker.accountId.length > 0) {
    binding.accountId = tracker.accountId;
  }
  return binding;
}

export function issueTrackerScopeOptions(
  tracker: IssueTrackerConnection,
  boundScopes: string[]
): IssueTrackerScopeOption[] {
  const offered: Set<string> = new Set();
  const boundSet: Set<string> = new Set();
  for (let i = 0; i < boundScopes.length; i += 1) {
    boundSet.add(boundScopes[i]);
  }
  const full = boundScopes.length > MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES;
  const result: IssueTrackerScopeOption[] = [];
  for (let i = 0; i < tracker.scopes.length; i += 1) {
    const scope = tracker.scopes[i];
    offered.add(scope.key);
    result.push({
      key: scope.key,
      name: scope.name,
      addable: !full || boundSet.has(scope.key)
    });
  }
  for (let i = 0; i < boundScopes.length; i += 1) {
    const key = boundScopes[i];
    if (key.trim().length > 0 && !offered.has(key)) {
      offered.add(key);
      result.push({
        key,
        name: key,
        addable: true
      });
    }
  }
  return result;
}

export function issueTrackerSummaryText(tracker: IssueTrackerConnection, boundProjectCount: number): string {
  if (!tracker.connected) {
    return '未连接 · 添加 ' + tracker.credential.label + ' 后即可浏览 Issue';
  }
  if (tracker.account === null) {
    return tracker.detail !== null ? tracker.detail : '已保存的凭据被拒绝，请重新连接';
  }
  if (boundProjectCount <= 0) {
    return '已连接（' + tracker.account + '）· 尚未绑定项目，请为项目绑定 ' +
      tracker.displayName + ' ' + tracker.scopeNoun;
  }
  return '已连接（' + tracker.account + '）· 已绑定 ' + boundProjectCount + ' 个项目';
}

const ISSUE_AUTH_MESSAGE_PATTERN =
  /缺少.*权限|没有.*权限|权限不足|无权(?:访问|查看|操作)|\bmissing\s+(?:required\s+)?scope\b|\binsufficient\s+scope\b|\baccess\s+denied\b|\bpermission\s+denied\b|\bnot\s+authorized\b|\bhttp\s*(?:401|403)\b/i;

function isIssueDomainTag(tag: string): boolean {
  return tag === 'IssueOperationError' ||
    tag === 'IssueUnavailableError' ||
    tag === 'IssueTrackerConnectionError';
}

function isIssueDomainReason(reason: string): boolean {
  return reason === 'tool-missing' ||
    reason === 'unauthenticated' ||
    reason === 'tracker-unsupported' ||
    reason === 'read-only' ||
    reason === 'not-found' ||
    reason === 'rate-limited' ||
    reason === 'unknown-tracker' ||
    reason === 'rejected' ||
    reason === 'failed';
}

export function extractIssueErrorInfo(error: Object | undefined): IssueErrorInfo {
  if (error === undefined || error === null) {
    return { tag: '', reason: '', message: '' };
  }
  if (typeof error === 'string') {
    return { tag: '', reason: '', message: error.trim() };
  }
  if (error instanceof RpcFailure) {
    const detail = typeof error.errorMessage === 'string' && error.errorMessage.trim().length > 0
      ? error.errorMessage.trim()
      : (typeof error.message === 'string' ? error.message.trim() : '');
    return {
      tag: error.errorTag,
      reason: error.errorReason,
      message: detail
    };
  }
  let tag = '';
  let reason = '';
  let message = '';
  const row = optionalRecord(error);
  if (row !== undefined) {
    if (typeof row.errorTag === 'string' && row.errorTag.length > 0) tag = row.errorTag;
    else if (typeof row._tag === 'string' && row._tag.length > 0) tag = row._tag;
    if (typeof row.errorReason === 'string' && row.errorReason.length > 0) reason = row.errorReason;
    else if (typeof row.reason === 'string' && row.reason.length > 0) reason = row.reason;
    if (typeof row.errorMessage === 'string' && row.errorMessage.trim().length > 0) {
      message = row.errorMessage.trim();
    } else if (typeof row.detail === 'string' && row.detail.trim().length > 0) {
      message = row.detail.trim();
    } else if (typeof row.message === 'string' && row.message.trim().length > 0) {
      message = row.message.trim();
    }
  }
  if (!message && error instanceof Error && typeof error.message === 'string') {
    message = error.message.trim();
  }
  return { tag, reason, message };
}

export function isIssueAuthorizationError(error: Object | undefined): boolean {
  const info = extractIssueErrorInfo(error);
  if (isIssueDomainTag(info.tag)) {
    return false;
  }
  if (
    info.tag === 'EnvironmentAuthorizationError' ||
    info.tag === 'AuthorizationError' ||
    info.tag === 'UnauthorizedError' ||
    info.tag === 'ForbiddenError' ||
    info.tag === 'Forbidden' ||
    info.tag === 'Unauthorized' ||
    info.tag === 'MissingScope'
  ) {
    return true;
  }
  const reasonLower = info.reason.toLowerCase();
  if (isIssueDomainReason(reasonLower)) {
    return false;
  }
  if (
    reasonLower === 'unauthorized' ||
    reasonLower === 'forbidden' ||
    reasonLower === 'permission_denied' ||
    reasonLower === 'permission-denied' ||
    reasonLower === 'scope_denied' ||
    reasonLower === 'scope-denied' ||
    reasonLower === 'missing_scope' ||
    reasonLower === 'missing-scope'
  ) {
    return true;
  }
  const msgLower = info.message.trim().toLowerCase();
  if (msgLower === 'forbidden' || msgLower === 'unauthorized') {
    return true;
  }
  return ISSUE_AUTH_MESSAGE_PATTERN.test(info.message);
}

export function isIssueUnavailableError(error: Object | undefined): boolean {
  const info = extractIssueErrorInfo(error);
  return (
    info.tag === 'IssueUnavailableError' ||
    info.reason === 'tool-missing' ||
    info.reason === 'unauthenticated' ||
    info.reason === 'tracker-unsupported'
  );
}

export function isIssueReadOnlyError(error: Object | undefined): boolean {
  const info = extractIssueErrorInfo(error);
  return info.tag === 'IssueOperationError' && info.reason === 'read-only';
}

export function isIssueNotFoundError(error: Object | undefined): boolean {
  const info = extractIssueErrorInfo(error);
  return info.tag === 'IssueOperationError' && info.reason === 'not-found';
}

export function isIssueRateLimitedError(error: Object | undefined): boolean {
  const info = extractIssueErrorInfo(error);
  return info.tag === 'IssueOperationError' && info.reason === 'rate-limited';
}

export function issueErrorMessage(error: Object | undefined, fallback?: string): string {
  const info = extractIssueErrorInfo(error);
  if (isIssueAuthorizationError(error)) {
    return '当前会话缺少访问或写入 Issue 的权限，请在服务端授权后重试。';
  }
  if (isIssueUnavailableError(error)) {
    if (info.reason === 'tool-missing') {
      return '服务端尚未安装或配置该 Tracker 所需的命令行工具。';
    }
    if (info.reason === 'unauthenticated') {
      return '该 Tracker 缺少有效凭据，请先在设置中完成认证或连接。';
    }
    if (info.reason === 'tracker-unsupported') {
      return '当前项目所用的托管平台暂不支持浏览 Issue。';
    }
    return info.message || '当前项目暂无法访问 Issue Tracker。';
  }
  if (isIssueReadOnlyError(error)) {
    return '此 Issue 当前为只读状态，无法在客户端修改。';
  }
  if (isIssueNotFoundError(error)) {
    return '未找到该 Issue，可能已被删除或无权访问。';
  }
  if (isIssueRateLimitedError(error)) {
    return '请求触发了 Tracker 频率限制，请稍后再试。';
  }
  if (info.tag === 'IssueTrackerConnectionError') {
    if (info.reason === 'unknown-tracker') {
      return '服务端不支持该 Issue Tracker。';
    }
    if (info.reason === 'rejected') {
      return info.message ? '凭据被拒绝：' + info.message : 'Tracker 拒绝了此凭据，请检查后重试。';
    }
    return info.message ? '连接 Tracker 失败：' + info.message : '无法连接到该 Issue Tracker，请稍后重试。';
  }
  if (info.message.length > 0) {
    return info.message;
  }
  return fallback !== undefined && fallback.length > 0 ? fallback : 'Issue 请求失败，请稍后重试。';
}
