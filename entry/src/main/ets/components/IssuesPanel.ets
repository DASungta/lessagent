import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { EnvironmentEntry } from '../protocol/Environment';
import {
  chunkIssueSummaryRefs,
  filterIssueEntriesFallback,
  findIssueSavedViewLabelOwners,
  hasIssueCursors,
  isIssueAuthorizationError,
  isIssueUnavailableError,
  isSystemGeneratedSavedViewName,
  ISSUE_CREATE_MAX_BODY,
  ISSUE_CREATE_MAX_TITLE,
  ISSUE_LIST_DEFAULT_LIMIT,
  ISSUE_LIST_MAX_LABELS,
  ISSUE_SAVED_VIEW_MAX_NAME,
  ISSUE_SUMMARY_BATCH_LIMIT,
  IssueAssigneeCandidate,
  issueAssigneesAfterPicks,
  IssueCandidates,
  IssueCreateRequest,
  issueDisplayScopeKey,
  issueErrorMessage,
  issueIdentityKey,
  IssueExternalTemplate,
  IssueInvolvement,
  IssueLabel,
  IssueLabelCandidate,
  IssueListEntry,
  IssueListProjectError,
  IssueListRequest,
  IssueListResult,
  IssueListSort,
  IssueListState,
  issueRowIdentity,
  issueSafeWebUrl,
  IssueSavedView,
  IssueSavedViewAssignee,
  IssueSavedViewLabelOwnerEntry,
  issueSavedViewMatches,
  IssueSavedViewOwner,
  IssueScopeRef,
  issueSessionIdentityKey,
  issueSessionPrincipalKey,
  issueStatusPresentation,
  IssueSummaryEntry,
  IssueSummaryRef,
  IssueTemplate,
  IssueTemplateList,
  issueTrackerLabel,
  IssueTrackerSummary,
  mergeIssueCandidates,
  mergeIssueEntries,
  tagIssueEntries
} from '../protocol/Issues';
import { relativeTime, ScopedProject } from '../protocol/Projects';
import {
  PullRequestProjectChoice,
  pullRequestProjectChoices,
  PullRequestProjectSource
} from '../protocol/R5';
import { configEnvironmentId } from '../protocol/Wire';
import { T3Client } from '../services/T3Client';
import {
  deleteIssueSavedView,
  localIssueSavedViews,
  pruneIssueSavedViews,
  saveIssueSavedView,
  subscribeWorkspacePrefs
} from '../services/WorkspacePrefs';
import { IssueDetailPanel, IssueDetailPanelController, IssueSummaryProvenance } from './IssueDetailPanel';
import { AppButton } from './ui/AppButton';
import { GroupCard } from './ui/GroupCard';
import { IconButton } from './ui/IconButton';
import { StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

export class IssuesPanelController {
  handleBack: () => boolean = (): boolean => false;
}

export interface IssueOpenTarget {
  localId: string;
  environmentId: string;
  projectId: string;
  tracker: string;
  scope: string;
  key: string;
  host?: string;
  title?: string;
  url?: string;
  nonce: number;
}

interface IssueListTarget {
  key: string;
  localId: string;
  environmentId: string;
  clientEnvironmentId: string;
  label: string;
  client: T3Client;
  generation: number;
  sessionSig: string;
  sessionPrincipal: string;
  sessionRef: Object | undefined;
  projectId: string;
}

interface IssueTargetCacheMeta {
  localId: string;
  environmentId: string;
  clientEnvironmentId: string;
  generation: number;
  sessionSig: string;
  sessionRef: Object | undefined;
  projectId: string;
  appliedQuery: boolean;
  appliedLabels: boolean;
  appliedAssignee: boolean;
}

interface IssueSummaryBatchPair {
  projectId: string;
  summary: IssueSummaryEntry;
}

interface IssueSummaryLiveAuthSnapshot {
  localId: string;
  environmentId: string;
  clientEnvironmentId: string;
  client: T3Client;
  generation: number;
  sessionRef: Object | undefined;
  sessionSig: string;
  sessionPrincipal: string;
  hadMeta: boolean;
}

interface IssueTargetFetchResult {
  target: IssueListTarget;
  result?: IssueListResult;
  errorMessage: string;
  accessRevoked: boolean;
  appliedQuery: boolean;
  appliedLabels: boolean;
  appliedAssignee: boolean;
}

interface CachedIssueEntryMatch {
  entry: IssueListEntry;
  owner: IssueSummaryProvenance;
}

interface IssueStateOption {
  value: IssueListState;
  label: string;
}

interface IssueInvolvementOption {
  value: IssueInvolvement;
  label: string;
}

interface IssueSortOption {
  value: IssueListSort;
  label: string;
}

interface IssueSavedViewChip {
  view: IssueSavedView;
  active: boolean;
  modified: boolean;
  displayLabel: string;
}

interface IssueTrackerNotice {
  key: string;
  text: string;
}

interface IssueCreateScopeOption {
  key: string;
  localId: string;
  environmentId: string;
  environmentLabel: string;
  projectId: string;
  projectTitle: string;
  tracker: string;
  host: string;
  scope: string;
  displayLabel: string;
}

interface IssueFilterScopeTarget {
  scopeKey: string;
  localId: string;
  environmentId: string;
  clientEnvironmentId: string;
  client: T3Client;
  generation: number;
  sessionSig: string;
  sessionPrincipal: string;
  sessionRef: Object | undefined;
  viaConnectionFor: boolean;
  scopeRef: IssueScopeRef;
}

interface IssueEnvFilterCandidatesCache {
  scopeKey: string;
  localId: string;
  environmentId: string;
  clientEnvironmentId: string;
  generation: number;
  sessionSig: string;
  sessionRef: Object | undefined;
  candidates: IssueCandidates;
}

interface IssueFilterScopeSearchResult {
  item: IssueFilterScopeTarget;
  candidates?: IssueCandidates;
  errorMessage: string;
}

interface IssueDetailLocator {
  localId: string;
  environmentId: string;
  environmentLabel: string;
  projectId: string;
  tracker: string;
  host: string;
  scope: string;
  key: string;
  displayKey: string;
}

interface IssueFilterSnapshot {
  envLocalId: string;
  projectKey: string;
  state: IssueListState;
  involvement: IssueInvolvement;
  sort: IssueListSort;
  labels: string[];
  labelOwners: Map<string, IssueListTarget[]>;
  assigneeLogin: string;
  assigneeName: string | null;
  assigneeOwners: IssueListTarget[];
  query: string;
  queryOwners: IssueListTarget[];
  requestedQuery: string;
  submittedQueryOwners: IssueListTarget[];
  activeSavedViewId: string;
}

const STATE_OPTIONS: IssueStateOption[] = [
  { value: 'open', label: '开放' },
  { value: 'closed', label: '关闭' },
  { value: 'all', label: '全部' }
];

const INVOLVEMENT_OPTIONS: IssueInvolvementOption[] = [
  { value: 'all', label: '全部' },
  { value: 'assigned', label: '指派给我' },
  { value: 'authored', label: '我创建' },
  { value: 'mentioned', label: '提及我' }
];

const SORT_OPTIONS: IssueSortOption[] = [
  { value: 'updated', label: '最近更新' },
  { value: 'created', label: '最新创建' }
];

function safeLabelHexColor(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#' + cleaned;
  }
  return '';
}

function safeJsonKey(parts: Object[], fallbackIndex: number): string {
  try {
    return JSON.stringify(parts);
  } catch (_) {
    return String(fallbackIndex);
  }
}

function labelNamesSignature(labels: IssueLabel[]): Object[] {
  const out: Object[] = [];
  for (let i = 0; i < labels.length; i += 1) {
    out.push([labels[i].name, labels[i].color ?? '']);
  }
  return out;
}

function assigneeLoginsSignature(entry: IssueListEntry): string[] {
  const out: string[] = [];
  for (let i = 0; i < entry.assignees.length; i += 1) {
    out.push(entry.assignees[i].login);
  }
  return out;
}

function canonicalCachedIssueKey(tracker: string, host: string, scope: string, key: string): string {
  if (typeof issueIdentityKey === 'function') {
    return issueIdentityKey(tracker, host, scope, key);
  }
  const fallbackEntry: IssueListEntry = {
    tracker,
    host,
    scope,
    key,
    displayKey: key,
    title: '',
    url: '',
    author: null,
    state: { category: 'open', name: 'Open' },
    createdAt: '',
    updatedAt: '',
    closedAt: null,
    assignees: [],
    labels: [],
    commentCount: 0,
    projectId: '',
    projectTitle: ''
  };
  return issueRowIdentity(fallbackEntry);
}

function scopedCachedIssueKey(
  targetKey: string,
  sessionSig: string,
  projectId: string,
  tracker: string,
  host: string,
  scope: string,
  key: string
): string {
  return (
    targetKey + '\u0000' +
    sessionSig + '\u0000' +
    projectId + '\u0000' +
    canonicalCachedIssueKey(tracker, host, scope, key)
  );
}

const FALLBACK_TRACKER_LABELS: Record<string, string> = {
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

function resolveTrackerDisplayLabel(tracker: string): string {
  if (typeof issueTrackerLabel === 'function') {
    return issueTrackerLabel(tracker);
  }
  if (typeof tracker !== 'string') return '';
  const trimmed = tracker.trim();
  if (trimmed.length === 0) return '';
  const lower = trimmed.toLowerCase();
  const knownLabel = FALLBACK_TRACKER_LABELS[lower];
  if (typeof knownLabel === 'string' && knownLabel.length > 0) {
    return knownLabel;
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

function chunkSummaryRefsSafe(refs: IssueSummaryRef[], limit: number): IssueSummaryRef[][] {
  if (typeof chunkIssueSummaryRefs === 'function') {
    return chunkIssueSummaryRefs(refs, limit);
  }
  if (!Array.isArray(refs) || refs.length === 0) return [];
  const batchLimit = Math.min(Math.max(1, Math.floor(limit)), 64);
  const scopeOrder: string[] = [];
  const buckets: Map<string, IssueSummaryRef[]> = new Map();
  const seenByScope: Map<string, Set<string>> = new Map();
  for (let i = 0; i < refs.length; i += 1) {
    const ref = refs[i];
    if (!ref || !ref.projectId || !ref.tracker || !ref.scope || !ref.key) continue;
    const scopeKey = ref.projectId + '\u0000' + ref.tracker.trim().toLowerCase() + '\u0000' +
      (ref.host !== undefined ? ref.host.trim().toLowerCase() : '') + '\u0000' + ref.scope.trim().toLowerCase();
    let bucket = buckets.get(scopeKey);
    let seen = seenByScope.get(scopeKey);
    if (bucket === undefined || seen === undefined) {
      bucket = [];
      seen = new Set<string>();
      scopeOrder.push(scopeKey);
      buckets.set(scopeKey, bucket);
      seenByScope.set(scopeKey, seen);
    }
    const canon = ref.key.trim().toLowerCase();
    if (seen.has(canon)) continue;
    seen.add(canon);
    bucket.push(ref);
  }
  const out: IssueSummaryRef[][] = [];
  for (let i = 0; i < scopeOrder.length; i += 1) {
    const bucket = buckets.get(scopeOrder[i]);
    if (bucket === undefined) continue;
    for (let offset = 0; offset < bucket.length; offset += batchLimit) {
      out.push(bucket.slice(offset, offset + batchLimit));
    }
  }
  return out;
}

@Component
export struct IssuesPanel {
  controller: IssuesPanelController | undefined = undefined;
  connection: T3Client | undefined = undefined;
  @Prop @Watch('scopeChanged') environments: EnvironmentEntry[] = [];
  @Prop @Watch('scopeChanged') projects: ScopedProject[] = [];
  @Prop activeLocalId: string = '';
  connectionFor: (localId: string) => T3Client | undefined = () => undefined;
  @Prop @Watch('scopeChanged') projectId: string = '';
  @Prop projectLabel: string = '';
  @Prop embedded: boolean = false;
  @Prop bottomInset: number = 0;
  @Prop @Watch('onRefreshTick') refreshTick: number = 0;
  @Prop @Watch('openTargetChanged') openTarget: IssueOpenTarget | undefined = undefined;
  onConsumeOpenTarget: (token: number) => void = () => {};
  onDetailChange: (open: boolean) => void = () => {};
  onDetailNavigate: () => void = () => {};
  onSwitchToPulls: () => void = () => {};
  onOpenTrackerSettings: () => void = () => {};
  onBack: () => void = () => {};
  onStatus: (value: string) => void = () => {};
  onCopy: (value: string) => void = () => {};
  onOpenExternalLink: (url: string) => void = () => {};
  onStartAgentTask: (localId: string, projectId: string, prompt: string, environmentId?: string) => void = () => {};
  onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => void = () => {};
  onOpenThread: (localId: string, environmentId: string, threadId: string) => void = () => {};
  onOpenPullRequest: (
    localId: string,
    environmentId: string,
    projectId: string,
    repository: string,
    number: number,
    host: string,
    url: string
  ) => void = () => {};
  onAccessDeniedOrDisabled: (
    localId: string,
    sourceClient: T3Client,
    clientGen: number,
    error: Object
  ) => void = () => {};
  fetchIssueSummaries: ((refs: IssueSummaryRef[]) => Promise<IssueSummaryEntry[]>) | undefined = undefined;

  @State stateFilter: IssueListState = 'open';
  @State involvementFilter: IssueInvolvement = 'all';
  @State sortOrder: IssueListSort = 'updated';
  @State query: string = '';
  @State requestedQuery: string = '';
  @State labelFilters: string[] = [];
  @State assigneeFilter: IssueSavedViewAssignee | null = null;
  @State selectedEnvLocalId: string = '';
  @State selectedProjectKey: string = '';

  @State savedViews: IssueSavedView[] = [];
  @State activeSavedViewId: string = '';
  @State saveViewName: string = '';
  @State savedViewChips: IssueSavedViewChip[] = [];
  @State hiddenLegacySavedViewCount: number = 0;
  @State activeSavedViewModified: boolean = false;

  @State filteredEntries: IssueListEntry[] = [];
  @State trackerNotices: IssueTrackerNotice[] = [];
  @State partialErrors: string[] = [];
  @State loading: boolean = false;
  @State loadingMore: boolean = false;
  @State summariesLoading: boolean = false;
  @State error: string = '';
  @State hasMorePages: boolean = false;

  @State selected: IssueListEntry | undefined = undefined;
  @State selectedInitialSummary: IssueListEntry | undefined = undefined;
  private selectedInitialSummaryOwner: IssueSummaryProvenance | undefined = undefined;
  @State detailNavNonce: number = 0;
  @State filterSheetOpen: boolean = false;
  @State creating: boolean = false;

  @State canFilterScopeFlag: boolean = false;
  @State hasActiveFilter: boolean = false;
  @State hasActiveAdvancedFilter: boolean = false;
  @State scopeSummaryText: string = '所有项目';
  @State envFilterChipText: string = '全部环境';
  @State projectFilterChipText: string = '所有项目';
  @State advancedFilterSummaryText: string = '';
  @State enabledEnvs: EnvironmentEntry[] = [];
  @State projectChoiceRows: PullRequestProjectChoice[] = [];
  @State multiEnvironmentMode: boolean = false;
  @State emptyTitleText: string = '没有符合当前筛选条件的议题';
  @State emptyDetailText: string = '';
  @State canCreateIssue: boolean = false;

  @State filterCandidatesLoading: boolean = false;
  @State filterCandidatesError: string = '';
  @State filterNotice: string = '';
  @State filterCandidateLabels: IssueLabelCandidate[] = [];
  @State filterCandidateAssignees: IssueAssigneeCandidate[] = [];
  @State filteredFilterAssignees: IssueAssigneeCandidate[] = [];
  @State filterAssigneeServerSearch: boolean = false;
  @State filterAssigneeSearchQuery: string = '';

  @State createScopeOptions: IssueCreateScopeOption[] = [];
  @State createSelectedScopeKey: string = '';
  @State createPinnedTargetLabel: string = '';
  @State createTargetInvalid: boolean = false;
  @State createTargetReadable: boolean = true;
  @State createTemplatesLoading: boolean = false;
  @State createTemplatesLoaded: boolean = false;
  @State createTemplatesError: string = '';
  @State createTemplates: IssueTemplate[] = [];
  @State createExternalTemplates: IssueExternalTemplate[] = [];
  @State createBlankIssuesEnabled: boolean = true;
  @State createSelectedTemplateKey: string = '';
  @State createSelectedTemplateTargetKey: string = '';
  @State createTitle: string = '';
  @State createBody: string = '';
  @State createSelectedLabels: string[] = [];
  @State createSelectedAssignees: string[] = [];
  @State createCandidateLabels: IssueLabelCandidate[] = [];
  @State createCandidateAssignees: IssueAssigneeCandidate[] = [];
  @State filteredCreateAssignees: IssueAssigneeCandidate[] = [];
  @State createAssigneeServerSearch: boolean = false;
  @State createAssigneeSearchQuery: string = '';
  @State createCandidatesLoading: boolean = false;
  @State createSubmitting: boolean = false;
  @State createError: string = '';

  @State nowMs: number = Date.now();
  @State nowMinute: number = Math.floor(Date.now() / 60000);

  private detailController: IssueDetailPanelController = new IssueDetailPanelController();
  private alive: boolean = false;
  private listSeq: number = 0;
  private summariesSeq: number = 0;
  private filterCandidatesSeq: number = 0;
  private filterAssigneeSearchSeq: number = 0;
  private createMetaSeq: number = 0;
  private createCandSeq: number = 0;
  private createSubmitSeq: number = 0;
  private createSheetInstanceId: number = 0;
  private createAuthorLocalId: string = '';
  private createAuthorEnvId: string = '';
  private createAuthorGen: number = -1;
  private createAuthorSessionRef: Object | undefined = undefined;
  private createAuthorSessionSig: string = '';
  private createAuthorPrincipalKey: string = '';
  private lastTargetsSignature: string = '';
  private lastFilterScopesSig: string = '';
  private lastOpenTargetNonce: number = 0;
  private clockTimer: number = -1;
  private filterAssigneeTimer: number = -1;
  private createAssigneeTimer: number = -1;
  private listNeedsRefreshOnDetailClose: boolean = false;
  private listStaleWhileDetailOpen: boolean = false;
  private discardedListDuringFilterSheet: boolean = false;
  private detailStack: IssueDetailLocator[] = [];
  private filterBackup: IssueFilterSnapshot | undefined = undefined;
  private createPinnedTarget: IssueCreateScopeOption | undefined = undefined;
  private createMetaLoadedKey: string = '';
  private createMetaLoadedGen: number = -1;
  private createMetaLoadedSessionSig: string = '';
  private createMetaLoadedSessionRef: Object | undefined = undefined;
  private createMetaInFlightKey: string = '';
  private createMetaInFlightGen: number = -1;
  private createMetaInFlightSessionSig: string = '';
  private createMetaInFlightSessionRef: Object | undefined = undefined;
  private createMetaAttemptedKey: string = '';
  private createMetaAttemptedGen: number = -1;
  private createMetaAttemptedSessionSig: string = '';
  private createMetaAttemptedSessionRef: Object | undefined = undefined;

  private entriesByTarget: Map<string, IssueListEntry[]> = new Map();
  private summaryCache: Map<string, IssueSummaryEntry> = new Map();
  private summaryCacheSessionRefs: Map<string, Object | undefined> = new Map();
  private cursorsByTarget: Map<string, Record<string, string>> = new Map();
  private trackersByTarget: Map<string, IssueTrackerSummary[]> = new Map();
  private errorsByTarget: Map<string, string[]> = new Map();
  private scopesByTarget: Map<string, IssueScopeRef[]> = new Map();
  private targetLocalByKey: Map<string, string> = new Map();
  private targetMetaByKey: Map<string, IssueTargetCacheMeta> = new Map();
  private lastLoadedTargetSessionRefs: Map<string, Object | undefined> = new Map();
  private inFlightListTargetSessionRefs: Map<string, Object | undefined> = new Map();
  private envFilterCandidates: Map<string, IssueEnvFilterCandidatesCache> = new Map();
  private createKnownAssignees: Map<string, IssueAssigneeCandidate> = new Map();
  private queryOwnerTargets: IssueListTarget[] = [];
  private submittedQueryOwnerTargets: IssueListTarget[] = [];
  private labelOwnersByName: Map<string, IssueListTarget[]> = new Map();
  private assigneeFilterOwnerTargets: IssueListTarget[] = [];
  private saveViewNameOwnerTargets: IssueListTarget[] = [];
  private panelSessionTargets: IssueListTarget[] = [];
  private filterCandidatesErrorOwners: IssueFilterScopeTarget[] = [];
  private filterAssigneeSearchOwners: IssueFilterScopeTarget[] = [];
  private filterAssigneeSearchOwnerTargets: IssueListTarget[] = [];
  private filterCandidateLabelOwners: Map<string, IssueListTarget[]> = new Map();
  private filterCandidateAssigneeOwners: Map<string, IssueListTarget[]> = new Map();
  private filterCandidatesPurgedSinceOpen: boolean = false;

  private unsubscribeWorkspacePrefs: (() => void) | undefined = undefined;

  aboutToAppear(): void {
    this.alive = true;
    if (this.controller !== undefined) {
      this.controller.handleBack = (): boolean => this.handleSystemBack();
    }
    this.nowMs = Date.now();
    this.nowMinute = Math.floor(this.nowMs / 60000);
    this.savedViews = localIssueSavedViews();
    this.panelSessionTargets = this.listTargets(true);
    this.syncViewState();
    if (this.unsubscribeWorkspacePrefs !== undefined) {
      this.unsubscribeWorkspacePrefs();
    }
    this.unsubscribeWorkspacePrefs = subscribeWorkspacePrefs(() => {
      if (!this.alive) return;
      this.savedViews = localIssueSavedViews();
      this.syncViewState();
    });
    this.clockTimer = setInterval(() => {
      if (!this.alive) return;
      this.nowMs = Date.now();
      this.nowMinute = Math.floor(this.nowMs / 60000);
    }, 60000) as number;
    if (this.consumePendingOpenTarget()) {
      return;
    }
    void this.loadList(false);
  }

  aboutToDisappear(): void {
    this.alive = false;
    if (this.unsubscribeWorkspacePrefs !== undefined) {
      this.unsubscribeWorkspacePrefs();
      this.unsubscribeWorkspacePrefs = undefined;
    }
    if (this.controller !== undefined) {
      this.controller.handleBack = (): boolean => false;
    }
    this.listSeq += 1;
    this.summariesSeq = (this.summariesSeq || 0) + 1;
    this.summariesLoading = false;
    if (this.summaryCache !== undefined) {
      this.summaryCache.clear();
    }
    if (this.summaryCacheSessionRefs !== undefined) {
      this.summaryCacheSessionRefs.clear();
    }
    this.filterCandidatesSeq += 1;
    this.filterAssigneeSearchSeq += 1;
    this.createMetaSeq += 1;
    this.createCandSeq += 1;
    this.createSubmitSeq += 1;
    this.createSheetInstanceId += 1;
    this.createMetaInFlightKey = '';
    this.createMetaInFlightGen = -1;
    this.createMetaInFlightSessionSig = '';
    this.createMetaInFlightSessionRef = undefined;
    this.inFlightListTargetSessionRefs.clear();
    if (this.clockTimer !== -1) {
      clearInterval(this.clockTimer);
      this.clockTimer = -1;
    }
    if (this.filterAssigneeTimer !== -1) {
      clearTimeout(this.filterAssigneeTimer);
      this.filterAssigneeTimer = -1;
    }
    if (this.createAssigneeTimer !== -1) {
      clearTimeout(this.createAssigneeTimer);
      this.createAssigneeTimer = -1;
    }
  }

  private handleSystemBack(): boolean {
    if (this.creating) {
      this.closeCreateSheet();
      return true;
    }
    if (this.filterSheetOpen) {
      this.cancelFilterSheet();
      return true;
    }
    if (this.selected !== undefined) {
      if (this.detailController.handleBack()) {
        return true;
      }
      this.handleDetailBack();
      return true;
    }
    return false;
  }

  private notifyDetailVisibility(): void {
    this.onDetailChange(this.selected !== undefined || this.creating || this.filterSheetOpen);
  }

  private enabledEnvironments(): EnvironmentEntry[] {
    const entries = this.environments || [];
    const result: EnvironmentEntry[] = [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (entry.enabled && !entry.deleting && !entry.pendingBase) {
        result.push(entry);
      }
    }
    return result;
  }

  private clientEnvironmentId(client: T3Client | undefined): string {
    if (!client) return '';
    if (typeof client.currentEnvironmentId === 'function') {
      const live = client.currentEnvironmentId();
      if (live) return live.trim();
    }
    return configEnvironmentId(client.config).trim();
  }

  private resolveClient(localId: string): T3Client | undefined {
    if (localId && this.connectionFor) {
      const found = this.connectionFor(localId);
      if (found) return found;
    }
    if (!localId || localId === (this.activeLocalId || '')) {
      return this.connection;
    }
    return undefined;
  }

  private environmentLabelFor(localId: string): string {
    if (!localId) return '';
    const list = this.enabledEnvironments();
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].localId === localId) {
        return list[i].label || list[i].environmentId || localId;
      }
    }
    return '';
  }

  private environmentIdFor(localId: string, client: T3Client | undefined): string {
    const live = this.clientEnvironmentId(client);
    if (live.length > 0) return live;
    if (localId) {
      const list = this.enabledEnvironments();
      for (let i = 0; i < list.length; i += 1) {
        if (list[i].localId === localId && list[i].environmentId) {
          return list[i].environmentId;
        }
      }
    }
    return localId;
  }

  private projectTitleFor(localId: string, projectId: string): string {
    const raw = this.projects || [];
    for (let i = 0; i < raw.length; i += 1) {
      if (raw[i].id === projectId && (!localId || raw[i].localId === localId)) {
        return raw[i].label || projectId;
      }
    }
    if (this.projectId === projectId && this.projectLabel) {
      return this.projectLabel;
    }
    return projectId;
  }

  private buildProjectChoices(envLocalId?: string): PullRequestProjectChoice[] {
    const enabled = this.enabledEnvironments();
    const enabledIds: Set<string> = new Set();
    for (let i = 0; i < enabled.length; i += 1) {
      enabledIds.add(enabled[i].localId);
    }
    const rawProjects = this.projects || [];
    const sources: PullRequestProjectSource[] = [];
    for (let i = 0; i < rawProjects.length; i += 1) {
      const project = rawProjects[i];
      if (enabled.length > 0 && !enabledIds.has(project.localId)) continue;
      sources.push({
        localId: project.localId,
        environmentId: project.environmentId,
        environmentLabel: project.environmentLabel,
        id: project.id,
        label: project.label,
        workspaceRoot: project.workspaceRoot,
        archivedAt: project.archivedAt,
        pinnedAt: project.pinnedAt,
        isScratch: project.isScratch,
        repository: project.repository !== undefined ? {
          canonicalKey: project.repository.canonicalKey,
          displayName: project.repository.displayName
        } : undefined
      });
    }
    const targetEnv = envLocalId !== undefined ? envLocalId : (this.selectedEnvLocalId || '');
    return pullRequestProjectChoices(sources, targetEnv, this.selectedProjectKey || '');
  }

  private selectedProjectChoiceFor(projectKey: string): PullRequestProjectChoice | undefined {
    if (!projectKey) return undefined;
    const all = this.buildProjectChoices('');
    for (let i = 0; i < all.length; i += 1) {
      if (all[i].key === projectKey) return all[i];
    }
    return undefined;
  }

  private selectedProjectChoice(): PullRequestProjectChoice | undefined {
    return this.selectedProjectChoiceFor(this.selectedProjectKey || '');
  }

  private selectedEnvironmentEntryFor(envLocalId: string): EnvironmentEntry | undefined {
    if (!envLocalId) return undefined;
    const list = this.enabledEnvironments();
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].localId === envLocalId) return list[i];
    }
    return undefined;
  }

  private selectedEnvironmentEntry(): EnvironmentEntry | undefined {
    return this.selectedEnvironmentEntryFor(this.selectedEnvLocalId || '');
  }

  private listTargets(useApplied: boolean = false): IssueListTarget[] {
    const enabled = this.enabledEnvironments();
    const canListClient = (client: T3Client | undefined): boolean =>
      client !== undefined &&
      client.ready === true &&
      client.supportsIssues() === true &&
      client.canScope('orchestration:read') === true;

    if (this.projectId || enabled.length === 0) {
      if (!canListClient(this.connection)) return [];
      const localId = this.activeLocalId || '';
      return [{
        key: localId || 'default',
        localId,
        environmentId: this.environmentIdFor(localId, this.connection),
        clientEnvironmentId: this.clientEnvironmentId(this.connection),
        label: this.environmentLabelFor(localId),
        client: this.connection!,
        generation: this.connection!.generationValue(),
        sessionSig: issueSessionIdentityKey(this.connection!.sessionAccess),
        sessionPrincipal: issueSessionPrincipalKey(this.connection!.sessionAccess),
        sessionRef: this.connection!.sessionAccess,
        projectId: this.projectId
      }];
    }

    const useBackup = useApplied && this.filterSheetOpen && this.filterBackup !== undefined;
    const effProjectKey = useBackup ? this.filterBackup!.projectKey : (this.selectedProjectKey || '');
    const effEnvLocalId = useBackup ? this.filterBackup!.envLocalId : (this.selectedEnvLocalId || '');

    const choice = this.selectedProjectChoiceFor(effProjectKey);
    if (choice !== undefined) {
      const client = this.resolveClient(choice.localId);
      if (canListClient(client)) {
        return [{
          key: choice.localId,
          localId: choice.localId,
          environmentId: this.environmentIdFor(choice.localId, client),
          clientEnvironmentId: this.clientEnvironmentId(client),
          label: choice.environmentLabel || this.environmentLabelFor(choice.localId),
          client: client!,
          generation: client!.generationValue(),
          sessionSig: issueSessionIdentityKey(client!.sessionAccess),
          sessionPrincipal: issueSessionPrincipalKey(client!.sessionAccess),
          sessionRef: client!.sessionAccess,
          projectId: choice.projectId
        }];
      }
      return [];
    }

    const envEntry = this.selectedEnvironmentEntryFor(effEnvLocalId);
    if (envEntry !== undefined) {
      const client = this.resolveClient(envEntry.localId);
      if (canListClient(client)) {
        return [{
          key: envEntry.localId,
          localId: envEntry.localId,
          environmentId: this.environmentIdFor(envEntry.localId, client),
          clientEnvironmentId: this.clientEnvironmentId(client),
          label: envEntry.label || envEntry.environmentId,
          client: client!,
          generation: client!.generationValue(),
          sessionSig: issueSessionIdentityKey(client!.sessionAccess),
          sessionPrincipal: issueSessionPrincipalKey(client!.sessionAccess),
          sessionRef: client!.sessionAccess,
          projectId: ''
        }];
      }
      return [];
    }

    const targets: IssueListTarget[] = [];
    const seen: Set<string> = new Set();
    for (let i = 0; i < enabled.length; i += 1) {
      const entry = enabled[i];
      if (seen.has(entry.localId)) continue;
      seen.add(entry.localId);
      const client = this.resolveClient(entry.localId);
      if (canListClient(client)) {
        targets.push({
          key: entry.localId,
          localId: entry.localId,
          environmentId: this.environmentIdFor(entry.localId, client),
          clientEnvironmentId: this.clientEnvironmentId(client),
          label: entry.label || entry.environmentId,
          client: client!,
          generation: client!.generationValue(),
          sessionSig: issueSessionIdentityKey(client!.sessionAccess),
          sessionPrincipal: issueSessionPrincipalKey(client!.sessionAccess),
          sessionRef: client!.sessionAccess,
          projectId: ''
        });
      }
    }
    if (targets.length === 0 && canListClient(this.connection)) {
      const fallbackLocal = this.activeLocalId || '';
      targets.push({
        key: fallbackLocal || 'default',
        localId: fallbackLocal,
        environmentId: this.environmentIdFor(fallbackLocal, this.connection),
        clientEnvironmentId: this.clientEnvironmentId(this.connection),
        label: this.environmentLabelFor(fallbackLocal),
        client: this.connection!,
        generation: this.connection!.generationValue(),
        sessionSig: issueSessionIdentityKey(this.connection!.sessionAccess),
        sessionPrincipal: issueSessionPrincipalKey(this.connection!.sessionAccess),
        sessionRef: this.connection!.sessionAccess,
        projectId: ''
      });
    }
    return targets;
  }

  private targetsSignature(targets: IssueListTarget[]): string {
    const parts: string[] = [];
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      const canWrite = t.client.canScope('source-control:write') === true ? '1' : '0';
      parts.push(
        t.key + ':' + t.environmentId + ':' + t.projectId + ':' + String(t.generation) + ':' + canWrite + ':' + t.sessionSig
      );
    }
    return parts.join('|');
  }

  private sameSessionAccess(
    liveAccess: Object | undefined,
    expectedSig: string,
    expectedRef: Object | undefined,
    expectedPrincipal?: string
  ): boolean {
    if (issueSessionIdentityKey(liveAccess) !== expectedSig) {
      return false;
    }
    const principal = expectedPrincipal !== undefined
      ? expectedPrincipal
      : issueSessionPrincipalKey(expectedRef);
    if (principal.length > 0) {
      return issueSessionPrincipalKey(liveAccess) === principal;
    }
    return liveAccess === expectedRef;
  }

  private hasPrincipalLessSessionRefChanged(targets: IssueListTarget[]): boolean {
    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      if (issueSessionPrincipalKey(target.client.sessionAccess).length === 0) {
        if (
          this.inFlightListTargetSessionRefs.has(target.key) &&
          this.inFlightListTargetSessionRefs.get(target.key) !== target.client.sessionAccess
        ) {
          return true;
        }
        if (
          this.lastLoadedTargetSessionRefs.has(target.key) &&
          this.lastLoadedTargetSessionRefs.get(target.key) !== target.client.sessionAccess
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private isEnvCacheAuthorized(
    localId: string,
    expectedConn: T3Client | undefined,
    expectedEnvId: string,
    expectedClientEnvId: string,
    expectedGen: number,
    expectedSessionSig: string,
    expectedSessionRef: Object | undefined
  ): boolean {
    const enabled = this.enabledEnvironments();
    let conn: T3Client | undefined = undefined;
    if (enabled.length > 0 && !(this.projectId.length > 0 && localId.length === 0)) {
      const entry = enabled.find((e: EnvironmentEntry) => e.localId === localId);
      if (entry === undefined) {
        return false;
      }
      if (
        expectedEnvId.length > 0 &&
        entry.environmentId.length > 0 &&
        entry.environmentId !== expectedEnvId
      ) {
        return false;
      }
      conn = this.connectionFor ? this.connectionFor(localId) : this.resolveClient(localId);
      if (conn === undefined && localId === (this.activeLocalId || '')) {
        conn = this.connection;
      }
    } else {
      conn = this.resolveClient(localId);
    }
    if (conn === undefined) return false;
    if (expectedConn !== undefined && conn !== expectedConn) return false;
    if (
      conn.ready !== true ||
      conn.supportsIssues() !== true ||
      conn.canScope('orchestration:read') !== true
    ) {
      return false;
    }
    if (conn.generationValue() !== expectedGen) return false;
    const liveClientEnvId = this.clientEnvironmentId(conn);
    if (liveClientEnvId !== expectedClientEnvId) {
      return false;
    }
    if (expectedEnvId.length > 0) {
      if (liveClientEnvId.length > 0 && liveClientEnvId !== expectedEnvId) {
        return false;
      }
      if (this.environmentIdFor(localId, conn) !== expectedEnvId) {
        return false;
      }
    }
    if (!this.sameSessionAccess(conn.sessionAccess, expectedSessionSig, expectedSessionRef)) {
      return false;
    }
    return true;
  }

  private isTargetMetaAuthorized(meta: IssueTargetCacheMeta): boolean {
    return this.isEnvCacheAuthorized(
      meta.localId,
      undefined,
      meta.environmentId,
      meta.clientEnvironmentId,
      meta.generation,
      meta.sessionSig,
      meta.sessionRef
    );
  }

  private pruneUnauthorizedCaches(): boolean {
    const enabled = this.enabledEnvironments();
    const allKeys: Set<string> = new Set();
    this.entriesByTarget.forEach((_v: IssueListEntry[], k: string) => {
      allKeys.add(k);
    });
    this.cursorsByTarget.forEach((_v: Record<string, string>, k: string) => {
      allKeys.add(k);
    });
    this.trackersByTarget.forEach((_v: IssueTrackerSummary[], k: string) => {
      allKeys.add(k);
    });
    this.scopesByTarget.forEach((_v: IssueScopeRef[], k: string) => {
      allKeys.add(k);
    });
    this.targetLocalByKey.forEach((_v: string, k: string) => {
      allKeys.add(k);
    });
    this.targetMetaByKey.forEach((_v: IssueTargetCacheMeta, k: string) => {
      allKeys.add(k);
    });
    this.errorsByTarget.forEach((_v: string[], k: string) => {
      allKeys.add(k);
    });

    let purged = false;
    allKeys.forEach((targetKey: string) => {
      const meta = this.targetMetaByKey.get(targetKey);
      let authorized = false;
      if (meta !== undefined) {
        authorized = this.isTargetMetaAuthorized(meta);
      } else {
        const localId = this.targetLocalByKey.get(targetKey) ?? (targetKey === 'default' ? '' : targetKey);
        let conn: T3Client | undefined = undefined;
        let entryOk = true;
        if (enabled.length > 0 && !(this.projectId.length > 0 && localId.length === 0)) {
          const entry = enabled.find((e: EnvironmentEntry) => e.localId === localId);
          if (entry === undefined) {
            entryOk = false;
          } else {
            conn = this.connectionFor ? this.connectionFor(localId) : this.resolveClient(localId);
            if (conn === undefined && localId === (this.activeLocalId || '')) {
              conn = this.connection;
            }
          }
        } else {
          conn = this.resolveClient(localId);
        }
        authorized =
          entryOk &&
          conn !== undefined &&
          conn.ready === true &&
          conn.supportsIssues() === true &&
          conn.canScope('orchestration:read') === true;
      }

      if (!authorized) {
        this.entriesByTarget.delete(targetKey);
        this.cursorsByTarget.delete(targetKey);
        this.trackersByTarget.delete(targetKey);
        this.errorsByTarget.delete(targetKey);
        this.scopesByTarget.delete(targetKey);
        this.targetLocalByKey.delete(targetKey);
        this.targetMetaByKey.delete(targetKey);
        purged = true;
      }
    });

    if (purged) {
      this.error = '';
      this.summariesSeq = (this.summariesSeq || 0) + 1;
      if (this.summaryCache !== undefined) {
        this.summaryCache.clear();
      }
      if (this.summaryCacheSessionRefs !== undefined) {
        this.summaryCacheSessionRefs.clear();
      }
    }

    let filterCandidatesPurged = false;
    const candEnvKeys: string[] = [];
    this.envFilterCandidates.forEach((_v: IssueEnvFilterCandidatesCache, k: string) => {
      candEnvKeys.push(k);
    });
    for (let i = 0; i < candEnvKeys.length; i += 1) {
      const envKey = candEnvKeys[i];
      const meta = this.envFilterCandidates.get(envKey);
      if (meta === undefined) continue;
      if (!this.isEnvCacheAuthorized(
        meta.localId,
        undefined,
        meta.environmentId,
        meta.clientEnvironmentId,
        meta.generation,
        meta.sessionSig,
        meta.sessionRef
      )) {
        this.envFilterCandidates.delete(envKey);
        filterCandidatesPurged = true;
      }
    }

    if (this.filterCandidatesError.length > 0) {
      let errorOwnerInvalid = this.filterCandidatesErrorOwners.length === 0;
      if (!errorOwnerInvalid) {
        for (let i = 0; i < this.filterCandidatesErrorOwners.length; i += 1) {
          if (!this.isFilterScopeTargetStillValid(this.filterCandidatesErrorOwners[i])) {
            errorOwnerInvalid = true;
            break;
          }
        }
      }
      if (errorOwnerInvalid) {
        this.filterCandidatesError = '';
        this.filterCandidatesErrorOwners = [];
        filterCandidatesPurged = true;
      }
    }

    const sessionOwnerChanged = this.detectPanelSessionOwnershipChange();
    const ownedFilterPruned = this.pruneInvalidOwnedFilterState();

    if (purged || filterCandidatesPurged || sessionOwnerChanged) {
      this.filterCandidatesPurgedSinceOpen = true;
      this.filterCandidatesSeq += 1;
      this.filterAssigneeSearchSeq += 1;
      this.lastFilterScopesSig = '';
      this.filterCandidatesLoading = false;
      if (this.filterAssigneeTimer !== -1) {
        clearTimeout(this.filterAssigneeTimer);
        this.filterAssigneeTimer = -1;
      }
      this.rebuildMergedFilterCandidates();
    } else if (ownedFilterPruned) {
      this.rebuildFilterAssigneeRows();
    }

    return purged || filterCandidatesPurged || sessionOwnerChanged || ownedFilterPruned;
  }

  private areAllOwnersValid(owners: IssueListTarget[], revokedLocalId?: string): boolean {
    if (owners.length === 0) return false;
    for (let i = 0; i < owners.length; i += 1) {
      if (revokedLocalId !== undefined && owners[i].localId === revokedLocalId) {
        return false;
      }
      if (!this.isListTargetOwnerStillValid(owners[i])) {
        return false;
      }
    }
    return true;
  }

  private pruneInvalidOwnedFilterState(revokedLocalId?: string): boolean {
    let changed = false;
    if (this.query.length > 0 && !this.areAllOwnersValid(this.queryOwnerTargets, revokedLocalId)) {
      this.query = '';
      this.queryOwnerTargets = [];
      changed = true;
    } else if (this.query.length === 0 && this.queryOwnerTargets.length > 0) {
      this.queryOwnerTargets = [];
    }
    if (this.requestedQuery.length > 0 && !this.areAllOwnersValid(this.submittedQueryOwnerTargets, revokedLocalId)) {
      this.requestedQuery = '';
      this.submittedQueryOwnerTargets = [];
      changed = true;
    } else if (this.requestedQuery.length === 0 && this.submittedQueryOwnerTargets.length > 0) {
      this.submittedQueryOwnerTargets = [];
    }

    if (this.labelFilters.length > 0) {
      const keptLabels: string[] = [];
      for (let i = 0; i < this.labelFilters.length; i += 1) {
        const name = this.labelFilters[i];
        const owners = this.labelOwnersByName.get(name);
        if (owners !== undefined && this.areAllOwnersValid(owners, revokedLocalId)) {
          keptLabels.push(name);
        } else {
          this.labelOwnersByName.delete(name);
          changed = true;
        }
      }
      if (keptLabels.length !== this.labelFilters.length) {
        this.labelFilters = keptLabels;
        this.activeSavedViewId = '';
      }
    } else if (this.labelOwnersByName.size > 0) {
      this.labelOwnersByName.clear();
    }

    if (this.assigneeFilter !== null && !this.areAllOwnersValid(this.assigneeFilterOwnerTargets, revokedLocalId)) {
      this.assigneeFilter = null;
      this.assigneeFilterOwnerTargets = [];
      this.activeSavedViewId = '';
      changed = true;
    } else if (this.assigneeFilter === null && this.assigneeFilterOwnerTargets.length > 0) {
      this.assigneeFilterOwnerTargets = [];
    }

    if (this.filterBackup !== undefined) {
      if (
        this.filterBackup.query.length > 0 &&
        !this.areAllOwnersValid(this.filterBackup.queryOwners, revokedLocalId)
      ) {
        this.filterBackup.query = '';
        this.filterBackup.queryOwners = [];
        changed = true;
      }
      if (
        this.filterBackup.requestedQuery.length > 0 &&
        !this.areAllOwnersValid(this.filterBackup.submittedQueryOwners, revokedLocalId)
      ) {
        this.filterBackup.requestedQuery = '';
        this.filterBackup.submittedQueryOwners = [];
        changed = true;
      }
      if (this.filterBackup.labels.length > 0) {
        const keptBackupLabels: string[] = [];
        for (let i = 0; i < this.filterBackup.labels.length; i += 1) {
          const name = this.filterBackup.labels[i];
          const owners = this.filterBackup.labelOwners.get(name);
          if (owners !== undefined && this.areAllOwnersValid(owners, revokedLocalId)) {
            keptBackupLabels.push(name);
          } else {
            this.filterBackup.labelOwners.delete(name);
            changed = true;
          }
        }
        if (keptBackupLabels.length !== this.filterBackup.labels.length) {
          this.filterBackup.labels = keptBackupLabels;
          this.filterBackup.activeSavedViewId = '';
        }
      }
      if (
        this.filterBackup.assigneeLogin.length > 0 &&
        !this.areAllOwnersValid(this.filterBackup.assigneeOwners, revokedLocalId)
      ) {
        this.filterBackup.assigneeLogin = '';
        this.filterBackup.assigneeName = null;
        this.filterBackup.assigneeOwners = [];
        this.filterBackup.activeSavedViewId = '';
        changed = true;
      }
    }

    if (this.filterAssigneeSearchQuery.trim().length > 0) {
      let searchOwnerInvalid =
        this.filterAssigneeSearchOwners.length === 0 && this.filterAssigneeSearchOwnerTargets.length === 0;
      if (!searchOwnerInvalid) {
        for (let i = 0; i < this.filterAssigneeSearchOwners.length; i += 1) {
          const item = this.filterAssigneeSearchOwners[i];
          if (
            (revokedLocalId !== undefined && item.localId === revokedLocalId) ||
            !this.isFilterScopeTargetStillValid(item)
          ) {
            searchOwnerInvalid = true;
            break;
          }
        }
      }
      if (!searchOwnerInvalid && this.filterAssigneeSearchOwnerTargets.length > 0) {
        if (!this.areAllOwnersValid(this.filterAssigneeSearchOwnerTargets, revokedLocalId)) {
          searchOwnerInvalid = true;
        }
      }
      if (searchOwnerInvalid) {
        if (this.filterAssigneeTimer !== -1) {
          clearTimeout(this.filterAssigneeTimer);
          this.filterAssigneeTimer = -1;
        }
        this.filterAssigneeSearchSeq += 1;
        this.filterAssigneeSearchQuery = '';
        this.filterAssigneeSearchOwners = [];
        this.filterAssigneeSearchOwnerTargets = [];
        changed = true;
      }
    }

    if (this.saveViewName.length > 0 && !this.areAllOwnersValid(this.saveViewNameOwnerTargets, revokedLocalId)) {
      this.saveViewName = '';
      this.saveViewNameOwnerTargets = [];
      this.filterNotice = '';
      changed = true;
    } else if (this.saveViewName.length === 0 && this.saveViewNameOwnerTargets.length > 0) {
      this.saveViewNameOwnerTargets = [];
    }

    return changed;
  }

  private cloneLabelOwnersMap(src: Map<string, IssueListTarget[]>): Map<string, IssueListTarget[]> {
    const out: Map<string, IssueListTarget[]> = new Map();
    src.forEach((owners: IssueListTarget[], name: string) => {
      out.set(name, owners.slice());
    });
    return out;
  }

  private isListTargetOwnerStillValid(owner: IssueListTarget): boolean {
    const liveClient = this.resolveClient(owner.localId);
    if (
      liveClient !== owner.client ||
      liveClient.ready !== true ||
      liveClient.supportsIssues() !== true ||
      liveClient.canScope('orchestration:read') !== true ||
      liveClient.generationValue() !== owner.generation
    ) {
      return false;
    }
    const liveEnv = this.clientEnvironmentId(liveClient);
    if (owner.clientEnvironmentId.length > 0 && liveEnv !== owner.clientEnvironmentId) {
      return false;
    }
    if (owner.environmentId.length > 0 && liveEnv.length > 0 && liveEnv !== owner.environmentId) {
      return false;
    }
    return this.sameSessionAccess(
      liveClient.sessionAccess,
      owner.sessionSig,
      owner.sessionRef,
      owner.sessionPrincipal
    );
  }

  private detectPanelSessionOwnershipChange(): boolean {
    const liveTargets = this.listTargets(true);
    let changed = false;
    for (let i = 0; i < this.panelSessionTargets.length; i += 1) {
      if (!this.isListTargetOwnerStillValid(this.panelSessionTargets[i])) {
        changed = true;
        break;
      }
    }
    if (liveTargets.length > 0 || changed) {
      this.panelSessionTargets = liveTargets;
    }
    return changed;
  }

  private targetMatchesOwnerList(target: IssueListTarget, owners: IssueListTarget[]): boolean {
    if (owners.length === 0) return false;
    for (let i = 0; i < owners.length; i += 1) {
      const owner = owners[i];
      if (
        owner.localId === target.localId &&
        owner.environmentId === target.environmentId &&
        owner.client === target.client &&
        owner.generation === target.generation &&
        this.sameSessionAccess(target.sessionRef, owner.sessionSig, owner.sessionRef, owner.sessionPrincipal)
      ) {
        return true;
      }
    }
    return false;
  }

  private allowedLabelsForTarget(
    labels: string[],
    target: IssueListTarget,
    ownersMap: Map<string, IssueListTarget[]>
  ): string[] {
    const out: string[] = [];
    for (let i = 0; i < labels.length; i += 1) {
      const name = labels[i];
      const owners = ownersMap.get(name);
      if (owners !== undefined && this.targetMatchesOwnerList(target, owners)) {
        out.push(name);
      }
    }
    return out;
  }

  private hasFilterAssigneeSearchOwnerChanged(): boolean {
    if (this.filterAssigneeSearchQuery.trim().length === 0) {
      this.filterAssigneeSearchOwners = [];
      this.filterAssigneeSearchOwnerTargets = [];
      return false;
    }
    if (this.filterAssigneeSearchOwners.length === 0 && this.filterAssigneeSearchOwnerTargets.length === 0) {
      return true;
    }
    for (let i = 0; i < this.filterAssigneeSearchOwners.length; i += 1) {
      if (!this.isFilterScopeTargetStillValid(this.filterAssigneeSearchOwners[i])) {
        return true;
      }
    }
    for (let i = 0; i < this.filterAssigneeSearchOwnerTargets.length; i += 1) {
      if (!this.isListTargetOwnerStillValid(this.filterAssigneeSearchOwnerTargets[i])) {
        return true;
      }
    }
    return false;
  }

  private onSearchQueryChange(value: string): void {
    if (value.length > 0 && this.query.length > 0 && !this.areAllOwnersValid(this.queryOwnerTargets)) {
      this.query = '';
      this.queryOwnerTargets = [];
      this.pruneUnauthorizedCaches();
      this.pruneInvalidOwnedFilterState();
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    if (value.length === 0) {
      this.query = '';
      this.queryOwnerTargets = [];
      this.pruneUnauthorizedCaches();
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    const hadPreviousDraft = this.query.length > 0;
    if (!hadPreviousDraft) {
      this.pruneUnauthorizedCaches();
    }
    const liveTargets = this.listTargets(true);
    this.query = value;
    if (!hadPreviousDraft) {
      if (liveTargets.length > 0) {
        this.panelSessionTargets = liveTargets;
      }
      this.queryOwnerTargets = liveTargets;
    } else if (this.queryOwnerTargets.length > 0) {
      const narrowed: IssueListTarget[] = [];
      for (let i = 0; i < this.queryOwnerTargets.length; i += 1) {
        if (this.targetMatchesOwnerList(this.queryOwnerTargets[i], liveTargets)) {
          narrowed.push(this.queryOwnerTargets[i]);
        }
      }
      this.queryOwnerTargets = narrowed;
    }
    this.rebuildEntriesFromCache();
    this.syncViewState();
  }

  private submitSearchQuery(): void {
    if (this.query.length > 0 && !this.areAllOwnersValid(this.queryOwnerTargets)) {
      this.query = '';
      this.queryOwnerTargets = [];
      this.pruneUnauthorizedCaches();
      this.pruneInvalidOwnedFilterState();
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    this.requestedQuery = this.query;
    this.submittedQueryOwnerTargets = this.requestedQuery.length > 0 ? this.queryOwnerTargets.slice() : [];
    void this.loadList(false);
  }

  private hasRecordedFilterOwners(): boolean {
    return (
      this.saveViewNameOwnerTargets.length > 0 ||
      this.queryOwnerTargets.length > 0 ||
      this.submittedQueryOwnerTargets.length > 0 ||
      this.labelOwnersByName.size > 0 ||
      this.assigneeFilterOwnerTargets.length > 0 ||
      this.targetMetaByKey.size > 0 ||
      this.panelSessionTargets.length > 0
    );
  }

  private onSaveViewNameChange(val: string): void {
    if (val.length > 0 && this.saveViewName.length > 0 && !this.areAllOwnersValid(this.saveViewNameOwnerTargets)) {
      this.saveViewName = '';
      this.saveViewNameOwnerTargets = [];
      this.filterNotice = '';
      this.pruneUnauthorizedCaches();
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    const hadPreviousName = this.saveViewName.length > 0;
    if (val.length > 0 && !hadPreviousName) {
      if (this.pruneUnauthorizedCaches()) {
        this.rebuildEntriesFromCache();
      }
    }
    this.saveViewName = val;
    if (val.length === 0) {
      this.saveViewNameOwnerTargets = [];
    } else if (!hadPreviousName) {
      const liveTargets = this.listTargets(false);
      if (liveTargets.length > 0) {
        this.panelSessionTargets = liveTargets;
      }
      this.saveViewNameOwnerTargets = liveTargets;
    }
    if (this.filterNotice.length > 0) {
      this.filterNotice = '';
    }
  }

  private scopeChanged(): void {
    if (!this.alive) return;
    let filterSelectionCleared = false;
    if (this.selectedEnvLocalId && this.selectedEnvironmentEntry() === undefined) {
      this.selectedEnvLocalId = '';
      filterSelectionCleared = true;
    }
    if (this.selectedProjectKey && this.selectedProjectChoice() === undefined) {
      this.selectedProjectKey = '';
      filterSelectionCleared = true;
    }
    if (filterSelectionCleared) {
      this.saveViewName = '';
      this.saveViewNameOwnerTargets = [];
    }
    const purged = this.pruneUnauthorizedCaches();
    const currentTargets = this.listTargets(true);
    const principalLessChanged = this.hasPrincipalLessSessionRefChanged(currentTargets);
    const extraPruned = this.pruneInvalidOwnedFilterState();
    if (purged || extraPruned) {
      this.rebuildEntriesFromCache();
      this.listStaleWhileDetailOpen = true;
    } else if (filterSelectionCleared && this.filterSheetOpen) {
      this.rebuildMergedFilterCandidates();
    }
    this.syncViewState();
    if (this.selected !== undefined) {
      this.listStaleWhileDetailOpen = true;
      return;
    }
    const sig = this.targetsSignature(currentTargets);
    if (purged || principalLessChanged || sig !== this.lastTargetsSignature) {
      void this.loadList(false);
    }
  }

  private onRefreshTick(): void {
    if (!this.alive) return;
    const purged = this.pruneUnauthorizedCaches();
    const currentTargets = this.listTargets(true);
    const principalLessChanged = this.hasPrincipalLessSessionRefChanged(currentTargets);
    const extraPruned = this.pruneInvalidOwnedFilterState();
    const sig = this.targetsSignature(currentTargets);
    const targetsDrifted = purged || principalLessChanged || sig !== this.lastTargetsSignature;
    if (targetsDrifted) {
      this.summariesSeq = (this.summariesSeq || 0) + 1;
      this.summariesLoading = false;
      if (this.summaryCache !== undefined) {
        this.summaryCache.clear();
      }
      if (this.summaryCacheSessionRefs !== undefined) {
        this.summaryCacheSessionRefs.clear();
      }
    }
    if (this.selectedInitialSummaryOwner !== undefined) {
      const owner = this.selectedInitialSummaryOwner;
      const selLocal = this.selected?.localId || this.activeLocalId || '';
      const ownerValid =
        owner.client.ready === true &&
        owner.client.supportsIssues() === true &&
        owner.client.canScope('orchestration:read') === true &&
        owner.client.generationValue() === owner.generation &&
        this.sameSessionAccess(owner.client.sessionAccess, owner.sessionSig, owner.sessionRef, owner.sessionPrincipal) &&
        this.isEnvCacheAuthorized(
          selLocal,
          owner.client,
          owner.environmentId,
          this.clientEnvironmentId(owner.client),
          owner.generation,
          owner.sessionSig,
          owner.sessionRef
        );
      if (!ownerValid) {
        this.selectedInitialSummary = undefined;
        this.selectedInitialSummaryOwner = undefined;
      }
    }
    if (purged || extraPruned) {
      this.rebuildEntriesFromCache();
      this.listStaleWhileDetailOpen = true;
    }
    this.syncViewState();
    if (this.selected !== undefined) {
      this.listStaleWhileDetailOpen = true;
      return;
    }
    if (targetsDrifted) {
      void this.loadList(false);
    }
  }

  private openTargetChanged(): void {
    this.consumePendingOpenTarget();
  }

  private consumePendingOpenTarget(): boolean {
    const target = this.openTarget;
    if (!this.alive || target === undefined || target.nonce === this.lastOpenTargetNonce) {
      return false;
    }
    this.lastOpenTargetNonce = target.nonce;
    this.onConsumeOpenTarget(target.nonce);
    this.openFromTarget(target);
    return true;
  }

  private resolveStrictTargetClient(
    localId: string,
    expectedEnvId: string
  ): T3Client | undefined {
    const cleanLocal = localId.trim();
    const cleanEnv = expectedEnvId.trim();
    if (!cleanLocal || !cleanEnv || !this.connectionFor) return undefined;
    const enabled = this.enabledEnvironments();
    if (enabled.length > 0) {
      const entry = enabled.find((item: EnvironmentEntry) => item.localId === cleanLocal);
      if (entry === undefined) return undefined;
      if (!entry.environmentId || entry.environmentId !== cleanEnv) return undefined;
    }
    const conn = this.connectionFor(cleanLocal);
    if (conn === undefined || conn.ready !== true) return undefined;
    const actualEnvId = this.clientEnvironmentId(conn);
    if (!actualEnvId || actualEnvId !== cleanEnv) return undefined;
    if (conn.supportsIssues() !== true) return undefined;
    return conn;
  }

  private locatorFromEntry(entry: IssueListEntry): IssueDetailLocator {
    const localId = entry.localId || this.activeLocalId || '';
    const client = this.resolveClient(localId);
    return {
      localId,
      environmentId: entry.environmentId || this.environmentIdFor(localId, client),
      environmentLabel: entry.environmentLabel || this.environmentLabelFor(localId),
      projectId: entry.projectId || this.projectId,
      tracker: entry.tracker,
      host: (entry.host || '').trim(),
      scope: entry.scope,
      key: entry.key,
      displayKey: entry.displayKey || (/^\d+$/.test(entry.key) ? '#' + entry.key : entry.key)
    };
  }

  private minimalShellEntry(loc: IssueDetailLocator, title: string, url: string): IssueListEntry {
    return {
      tracker: loc.tracker,
      host: loc.host,
      scope: loc.scope,
      key: loc.key,
      displayKey: loc.displayKey || (/^\d+$/.test(loc.key) ? '#' + loc.key : loc.key),
      title,
      url,
      author: null,
      state: { category: 'open', name: 'Open' },
      createdAt: '',
      updatedAt: '',
      closedAt: null,
      assignees: [],
      labels: [],
      commentCount: 0,
      projectId: loc.projectId,
      projectTitle: this.projectTitleFor(loc.localId, loc.projectId),
      localId: loc.localId,
      environmentId: loc.environmentId,
      environmentLabel: loc.environmentLabel || this.environmentLabelFor(loc.localId)
    };
  }

  private openFromTarget(target: IssueOpenTarget): void {
    const expectedEnvId = (target.environmentId || '').trim();
    if (!expectedEnvId || !target.projectId || !target.tracker || !target.scope || !target.key) {
      const msg = '目标议题缺少必要标识，已取消打开。';
      this.error = msg;
      this.onStatus(msg);
      return;
    }
    const strictClient = this.resolveStrictTargetClient(target.localId || '', expectedEnvId);
    if (strictClient === undefined) {
      const msg = '目标议题所属环境不可用、身份不匹配或不支持议题功能，已取消打开。';
      this.error = msg;
      this.onStatus(msg);
      return;
    }
    if (this.filterSheetOpen) {
      this.cancelFilterSheet();
    }
    if (this.pruneUnauthorizedCaches()) {
      this.rebuildEntriesFromCache();
    }
    const targetHost = (target.host || '').trim();
    const matched = targetHost.length > 0
      ? this.findCachedEntryWithProvenance(
          target.localId,
          expectedEnvId,
          target.projectId,
          target.tracker,
          target.scope,
          target.key,
          targetHost
        )
      : undefined;
    const loc: IssueDetailLocator = {
      localId: target.localId,
      environmentId: expectedEnvId,
      environmentLabel: this.environmentLabelFor(target.localId),
      projectId: target.projectId,
      tracker: target.tracker,
      host: targetHost,
      scope: target.scope,
      key: target.key,
      displayKey: /^\d+$/.test(target.key) ? '#' + target.key : target.key
    };
    const ownTitle = (target.title || '').trim();
    const safeUrl = issueSafeWebUrl(target.url) ?? '';
    const entry: IssueListEntry = matched !== undefined
      ? matched.entry
      : this.minimalShellEntry(loc, ownTitle, safeUrl);
    this.detailStack = [];
    if (this.creating) {
      this.createSheetInstanceId += 1;
      this.createSubmitSeq += 1;
      this.createSubmitting = false;
    }
    this.creating = false;
    this.filterSheetOpen = false;
    this.listNeedsRefreshOnDetailClose = false;
    this.listStaleWhileDetailOpen = false;
    this.selected = entry;
    this.selectedInitialSummary = matched !== undefined ? matched.entry : undefined;
    this.selectedInitialSummaryOwner = matched !== undefined ? matched.owner : undefined;
    this.detailNavNonce += 1;
    this.onDetailNavigate();
    this.notifyDetailVisibility();
    this.syncViewState();
  }

  private findCachedEntryWithProvenance(
    localId: string,
    environmentId: string,
    projectId: string,
    tracker: string,
    scope: string,
    key: string,
    host: string
  ): CachedIssueEntryMatch | undefined {
    const normalizedHost = host.trim().toLowerCase();
    if (normalizedHost.length === 0) {
      return undefined;
    }
    const targetIdentity = canonicalCachedIssueKey(tracker, host, scope, key);
    let matched: CachedIssueEntryMatch | undefined = undefined;
    this.entriesByTarget.forEach((list: IssueListEntry[], targetKey: string) => {
      if (matched !== undefined) return;
      const meta = this.targetMetaByKey.get(targetKey);
      if (meta === undefined || !this.isTargetMetaAuthorized(meta)) {
        return;
      }
      const ownerClient = this.resolveClient(meta.localId);
      if (ownerClient === undefined || ownerClient.ready !== true) {
        return;
      }
      const ownerEnvId = meta.clientEnvironmentId || this.clientEnvironmentId(ownerClient);
      if (ownerEnvId.length === 0) {
        return;
      }
      for (let j = 0; j < list.length; j += 1) {
        const item = list[j];
        if (
          (item.localId || '') === localId &&
          (environmentId.length === 0 || (item.environmentId || '') === environmentId) &&
          item.projectId === projectId &&
          (item.host || '').trim().toLowerCase() === normalizedHost &&
          canonicalCachedIssueKey(item.tracker, item.host || '', item.scope, item.key) === targetIdentity
        ) {
          const owner: IssueSummaryProvenance = {
            client: ownerClient,
            generation: meta.generation,
            environmentId: ownerEnvId,
            sessionRef: meta.sessionRef,
            sessionSig: meta.sessionSig,
            sessionPrincipal: issueSessionPrincipalKey(meta.sessionRef)
          };
          const found: CachedIssueEntryMatch = { entry: item, owner };
          matched = found;
          return;
        }
      }
    });
    return matched;
  }

  private findCachedEntry(
    localId: string,
    environmentId: string,
    projectId: string,
    tracker: string,
    scope: string,
    key: string,
    host: string
  ): IssueListEntry | undefined {
    const found = this.findCachedEntryWithProvenance(localId, environmentId, projectId, tracker, scope, key, host);
    return found !== undefined ? found.entry : undefined;
  }

  private clearCacheForLocalId(targetLocalId: string): void {
    const keysToDelete: string[] = [];
    this.targetLocalByKey.forEach((mappedLocalId: string, targetKey: string) => {
      if (mappedLocalId === targetLocalId || targetKey === targetLocalId) {
        keysToDelete.push(targetKey);
      }
    });
    if (keysToDelete.length === 0) {
      keysToDelete.push(targetLocalId || 'default');
    }
    for (let i = 0; i < keysToDelete.length; i += 1) {
      const k = keysToDelete[i];
      this.entriesByTarget.delete(k);
      this.cursorsByTarget.delete(k);
      this.trackersByTarget.delete(k);
      this.errorsByTarget.delete(k);
      this.scopesByTarget.delete(k);
      this.targetLocalByKey.delete(k);
      this.targetMetaByKey.delete(k);
    }
    this.summariesSeq = (this.summariesSeq || 0) + 1;
    if (this.summaryCache !== undefined) {
      this.summaryCache.clear();
    }
    if (this.summaryCacheSessionRefs !== undefined) {
      this.summaryCacheSessionRefs.clear();
    }
    const candKeysToDelete: string[] = [];
    this.envFilterCandidates.forEach((cached: IssueEnvFilterCandidatesCache, k: string) => {
      if (cached.localId === targetLocalId) {
        candKeysToDelete.push(k);
      }
    });
    for (let i = 0; i < candKeysToDelete.length; i += 1) {
      this.envFilterCandidates.delete(candKeysToDelete[i]);
    }
    this.filterCandidatesSeq += 1;
    this.filterAssigneeSearchSeq += 1;
    this.lastFilterScopesSig = '';
    this.filterCandidatesLoading = false;
    if (
      this.filterCandidatesError.length > 0 &&
      (this.filterCandidatesErrorOwners.length === 0 ||
        this.filterCandidatesErrorOwners.some((o: IssueFilterScopeTarget) => o.localId === targetLocalId))
    ) {
      this.filterCandidatesError = '';
      this.filterCandidatesErrorOwners = [];
    }
    this.pruneInvalidOwnedFilterState(targetLocalId);
    this.panelSessionTargets = this.listTargets(true);
    if (this.filterAssigneeTimer !== -1) {
      clearTimeout(this.filterAssigneeTimer);
      this.filterAssigneeTimer = -1;
    }
    if (this.selected !== undefined) {
      this.listStaleWhileDetailOpen = true;
    }
    if (this.alive) {
      this.rebuildMergedFilterCandidates();
      this.rebuildEntriesFromCache();
      this.syncViewState();
    }
  }

  private handleChildAccessOrUnavailable(
    targetLocalId: string,
    sourceClient: T3Client,
    clientGen: number,
    error: Object
  ): void {
    const liveClient = this.resolveClient(targetLocalId);
    if (liveClient === sourceClient && sourceClient.generationValue() === clientGen) {
      this.clearCacheForLocalId(targetLocalId);
      this.onAccessDeniedOrDisabled(targetLocalId, sourceClient, clientGen, error);
    }
  }

  private handleTargetRpcAccessError(
    targetLocalId: string,
    sourceClient: T3Client,
    clientGen: number,
    error: Object,
    capturedEnvId?: string,
    capturedSessionRef?: Object | undefined,
    capturedSessionSig?: string,
    capturedPrincipal?: string
  ): boolean {
    const authErr = isIssueAuthorizationError(error);
    const unavailErr = isIssueUnavailableError(error);
    if (!authErr && !unavailErr) return false;
    // Check client generation, environment, and session BEFORE checking this.alive.
    if (sourceClient.generationValue() !== clientGen) {
      return true;
    }
    if (capturedEnvId !== undefined && this.clientEnvironmentId(sourceClient) !== capturedEnvId) {
      return true;
    }
    if (
      capturedSessionRef !== undefined ||
      capturedSessionSig !== undefined ||
      capturedPrincipal !== undefined
    ) {
      const expectedSig = capturedSessionSig !== undefined
        ? capturedSessionSig
        : issueSessionIdentityKey(capturedSessionRef);
      const expectedPrincipal = capturedPrincipal !== undefined
        ? capturedPrincipal
        : issueSessionPrincipalKey(capturedSessionRef);
      if (
        !this.sameSessionAccess(
          sourceClient.sessionAccess,
          expectedSig,
          capturedSessionRef,
          expectedPrincipal
        )
      ) {
        return true;
      }
    }
    if (authErr) {
      void sourceClient.refreshSessionAccess().catch(() => {});
    }
    if (this.resolveClient(targetLocalId) === sourceClient) {
      this.clearCacheForLocalId(targetLocalId);
    }
    this.onAccessDeniedOrDisabled(targetLocalId, sourceClient, clientGen, error);
    return true;
  }

  private rebuildEntriesFromCache(): void {
    const useBackup = this.filterSheetOpen && this.filterBackup !== undefined;
    const activeSort = useBackup ? this.filterBackup!.sort : this.sortOrder;
    const activeQuery = useBackup ? this.filterBackup!.query : this.query;
    const activeRequestedQuery = (useBackup ? this.filterBackup!.requestedQuery : this.requestedQuery).trim();
    const activeLabels = useBackup ? this.filterBackup!.labels : this.labelFilters;
    const activeAssignee = (
      useBackup
        ? this.filterBackup!.assigneeLogin
        : (this.assigneeFilter !== null ? this.assigneeFilter.login : '')
    ).trim();
    let merged: IssueListEntry[] = [];
    const excludedTargets: Set<string> = new Set();
    const unauthorizedKeys: string[] = [];
    this.entriesByTarget.forEach((list: IssueListEntry[], targetKey: string) => {
      const meta = this.targetMetaByKey.get(targetKey);
      if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) {
        unauthorizedKeys.push(targetKey);
        return;
      }
      if (meta !== undefined) {
        if (
          (activeRequestedQuery.length > 0 && !meta.appliedQuery) ||
          (activeLabels.length > 0 && !meta.appliedLabels) ||
          (activeAssignee.length > 0 && !meta.appliedAssignee)
        ) {
          excludedTargets.add(targetKey);
          return;
        }
      }
      const targetTrackers = this.trackersByTarget.get(targetKey) ?? [];
      const filteredForTarget = filterIssueEntriesFallback(list, targetTrackers, activeQuery);
      merged = mergeIssueEntries(merged, filteredForTarget, activeSort);
    });
    for (let i = 0; i < unauthorizedKeys.length; i += 1) {
      const uk = unauthorizedKeys[i];
      this.entriesByTarget.delete(uk);
      this.cursorsByTarget.delete(uk);
      this.trackersByTarget.delete(uk);
      this.errorsByTarget.delete(uk);
      this.scopesByTarget.delete(uk);
      this.targetLocalByKey.delete(uk);
      this.targetMetaByKey.delete(uk);
    }
    const seenTrackerKey: Set<string> = new Set();
    const notices: IssueTrackerNotice[] = [];
    this.trackersByTarget.forEach((list: IssueTrackerSummary[], targetKey: string) => {
      const meta = this.targetMetaByKey.get(targetKey);
      if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) return;
      for (let i = 0; i < list.length; i += 1) {
        const t = list[i];
        if (!t.configured) {
          const nKey = targetKey + ':' + t.tracker + ':' + t.host;
          if (!seenTrackerKey.has(nKey)) {
            seenTrackerKey.add(nKey);
            const envLabel = this.environmentLabelFor(this.targetLocalByKey.get(targetKey) || '');
            const prefix = this.multiEnvironmentMode && envLabel ? envLabel + ' · ' : '';
            const trackerLabel = resolveTrackerDisplayLabel(t.tracker);
            const hostText = trackerLabel.length > 0 && t.host.toLowerCase() !== trackerLabel.toLowerCase()
              ? trackerLabel + ' · ' + t.host
              : t.host;
            notices.push({
              key: nKey,
              text: prefix + hostText + '：' + (t.detail || '该追踪器尚未完成配置。')
            });
          }
        }
      }
    });
    const flatErrors: string[] = [];
    this.errorsByTarget.forEach((list: string[], targetKey: string) => {
      const meta = this.targetMetaByKey.get(targetKey);
      if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) return;
      for (let i = 0; i < list.length; i += 1) {
        flatErrors.push(list[i]);
      }
    });
    let more = false;
    this.cursorsByTarget.forEach((cursors: Record<string, string>, targetKey: string) => {
      const meta = this.targetMetaByKey.get(targetKey);
      if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) return;
      if (!excludedTargets.has(targetKey) && hasIssueCursors(cursors)) more = true;
    });

    this.filteredEntries = merged;
    this.trackerNotices = notices;
    this.partialErrors = flatErrors;
    this.hasMorePages = more && activeQuery === this.requestedQuery;
  }

  private buildCreateScopeOptions(): IssueCreateScopeOption[] {
    const result: IssueCreateScopeOption[] = [];
    const seen: Set<string> = new Set();
    const targets = this.listTargets();
    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      if (target.client.canScope('source-control:write') !== true) continue;
      const cacheMeta = this.targetMetaByKey.get(target.key);
      if (
        cacheMeta !== undefined &&
        (cacheMeta.environmentId !== target.environmentId ||
          cacheMeta.generation !== target.generation ||
          !this.sameSessionAccess(target.sessionRef, cacheMeta.sessionSig, cacheMeta.sessionRef))
      ) {
        continue;
      }
      const scopes = this.scopesByTarget.get(target.key) ?? [];
      for (let j = 0; j < scopes.length; j += 1) {
        const s = scopes[j];
        const host = s.host || '';
        const optKey = safeJsonKey([
          target.localId,
          target.environmentId,
          s.projectId,
          s.tracker,
          host,
          s.scope
        ], result.length);
        if (seen.has(optKey)) continue;
        seen.add(optKey);
        const projTitle = this.projectTitleFor(target.localId, s.projectId);
        const envPrefix = this.multiEnvironmentMode && target.label ? target.label + ' · ' : '';
        const option: IssueCreateScopeOption = {
          key: optKey,
          localId: target.localId,
          environmentId: target.environmentId,
          environmentLabel: target.label,
          projectId: s.projectId,
          projectTitle: projTitle,
          tracker: s.tracker,
          host,
          scope: s.scope,
          displayLabel: envPrefix + projTitle + ' (' + s.scope + ')'
        };
        if (this.isTrackerCreateUnsupported(option)) continue;
        result.push(option);
      }
      const entries = this.entriesByTarget.get(target.key) ?? [];
      for (let j = 0; j < entries.length; j += 1) {
        const e = entries[j];
        const host = e.host || '';
        const optKey = safeJsonKey([
          target.localId,
          target.environmentId,
          e.projectId,
          e.tracker,
          host,
          e.scope
        ], result.length);
        if (seen.has(optKey)) continue;
        seen.add(optKey);
        const projTitle = e.projectTitle || this.projectTitleFor(target.localId, e.projectId);
        const envPrefix = this.multiEnvironmentMode && target.label ? target.label + ' · ' : '';
        const option: IssueCreateScopeOption = {
          key: optKey,
          localId: target.localId,
          environmentId: target.environmentId,
          environmentLabel: target.label,
          projectId: e.projectId,
          projectTitle: projTitle,
          tracker: e.tracker,
          host,
          scope: e.scope,
          displayLabel: envPrefix + projTitle + ' (' + e.scope + ')'
        };
        if (this.isTrackerCreateUnsupported(option)) continue;
        result.push(option);
      }
    }
    return result;
  }

  private syncViewState(): void {
    const enabled = this.enabledEnvironments();
    this.enabledEnvs = enabled;
    this.multiEnvironmentMode = !this.projectId && enabled.length > 1;
    this.canFilterScopeFlag = !this.projectId && (enabled.length > 0 || (this.projects || []).length > 0);
    this.projectChoiceRows = this.buildProjectChoices();

    const choice = this.selectedProjectChoice();
    const envEntry = this.selectedEnvironmentEntry();

    this.envFilterChipText = envEntry !== undefined ? (envEntry.label || envEntry.environmentId) : '全部环境';
    this.projectFilterChipText = choice !== undefined ? choice.title : '所有项目';

    if (this.projectLabel) {
      this.scopeSummaryText = this.projectLabel;
    } else if (this.projectId) {
      this.scopeSummaryText = this.projectTitleFor(this.activeLocalId, this.projectId);
    } else if (choice !== undefined) {
      this.scopeSummaryText = choice.title;
    } else if (envEntry !== undefined) {
      this.scopeSummaryText = (envEntry.label || envEntry.environmentId) + ' · 所有项目';
    } else {
      this.scopeSummaryText = '所有项目';
    }

    const advParts: string[] = [];
    if (this.involvementFilter === 'assigned') advParts.push('指派给我');
    else if (this.involvementFilter === 'authored') advParts.push('我创建');
    else if (this.involvementFilter === 'mentioned') advParts.push('提及我');
    if (this.sortOrder === 'created') advParts.push('最新创建');
    if (this.labelFilters.length === 1) advParts.push('标签:' + this.labelFilters[0]);
    else if (this.labelFilters.length > 1) advParts.push('标签:' + String(this.labelFilters.length));
    if (this.assigneeFilter !== null) {
      advParts.push('经办:' + (this.assigneeFilter.name || this.assigneeFilter.login));
    }
    this.advancedFilterSummaryText = advParts.join(' · ');
    this.hasActiveAdvancedFilter = advParts.length > 0;
    this.hasActiveFilter =
      this.selectedEnvLocalId.length > 0 ||
      this.selectedProjectKey.length > 0 ||
      this.stateFilter !== 'open' ||
      this.hasActiveAdvancedFilter;

    // Saved view chips with active matching + modified `*` indicator
    const savedViewTargets = this.listTargets(false);
    const assigneeLogin = this.assigneeFilter !== null ? this.assigneeFilter.login : '';
    const chips: IssueSavedViewChip[] = [];
    let activeMod = false;
    let hiddenLegacyCount = 0;
    for (let i = 0; i < this.savedViews.length; i += 1) {
      const view = this.savedViews[i];
      if (!this.isSavedViewVisibleForTargets(view, savedViewTargets)) {
        if (this.isPrunableInaccessibleSavedView(view, savedViewTargets)) {
          hiddenLegacyCount += 1;
        }
        continue;
      }
      const matches = issueSavedViewMatches(
        view,
        this.stateFilter,
        this.involvementFilter,
        this.sortOrder,
        this.query,
        this.labelFilters,
        assigneeLogin
      );
      const modified = this.activeSavedViewId === view.id && !matches;
      if (modified) activeMod = true;
      chips.push({
        view,
        active: matches,
        modified,
        displayLabel: modified ? view.name + ' *' : view.name
      });
    }
    this.savedViewChips = chips;
    this.hiddenLegacySavedViewCount = hiddenLegacyCount;
    this.activeSavedViewModified = activeMod;
    if (
      this.activeSavedViewId.length > 0 &&
      !chips.some((chip: IssueSavedViewChip) => chip.view.id === this.activeSavedViewId)
    ) {
      this.activeSavedViewId = '';
    }

    // Create issue capability
    const createOpts = this.buildCreateScopeOptions();
    this.createScopeOptions = createOpts;
    this.canCreateIssue = createOpts.length > 0;
    if (this.creating) {
      const wasInvalid = this.createTargetInvalid;
      const pinnedEnvId = this.createPinnedTarget !== undefined ? this.createPinnedTarget.environmentId : '';
      const currentValid = createOpts.find(
        (o: IssueCreateScopeOption) =>
          o.key === this.createSelectedScopeKey &&
          (pinnedEnvId.length === 0 || o.environmentId === pinnedEnvId)
      );
      this.createTargetInvalid = currentValid === undefined;
      if (currentValid !== undefined) {
        this.createTargetReadable = true;
        if (
          this.createPinnedTarget === undefined ||
          this.createPinnedTarget.environmentId === currentValid.environmentId
        ) {
          this.createPinnedTarget = currentValid;
          this.createPinnedTargetLabel = currentValid.displayLabel;
        }
        const liveConn = this.resolveClient(currentValid.localId);
        let authorSwitched = false;
        if (liveConn !== undefined) {
          if (this.createAuthorEnvId.length > 0 && !this.matchesCreateAuthor(currentValid, liveConn)) {
            this.clearCreateDraftFields();
            this.bindCreateAuthor(currentValid, liveConn);
            authorSwitched = true;
          } else if (this.createAuthorEnvId.length === 0) {
            this.bindCreateAuthor(currentValid, liveConn);
          }
        }
        const liveGen = liveConn !== undefined ? liveConn.generationValue() : -1;
        const liveSessionRef = liveConn !== undefined ? liveConn.sessionAccess : undefined;
        const loadedForCurrent =
          this.createTemplatesLoaded &&
          this.createMetaLoadedKey === currentValid.key &&
          this.createMetaLoadedGen === liveGen &&
          this.sameSessionAccess(liveSessionRef, this.createMetaLoadedSessionSig, this.createMetaLoadedSessionRef);
        const inFlightForCurrent =
          this.createMetaInFlightKey === currentValid.key &&
          this.createMetaInFlightGen === liveGen &&
          this.sameSessionAccess(liveSessionRef, this.createMetaInFlightSessionSig, this.createMetaInFlightSessionRef);
        const failedForCurrent =
          !this.createTemplatesLoaded &&
          this.createTemplatesError.length > 0 &&
          this.createMetaAttemptedKey === currentValid.key &&
          this.createMetaAttemptedGen === liveGen &&
          this.sameSessionAccess(liveSessionRef, this.createMetaAttemptedSessionSig, this.createMetaAttemptedSessionRef);
        if (
          liveConn !== undefined &&
          !loadedForCurrent &&
          !inFlightForCurrent &&
          (wasInvalid || authorSwitched || !failedForCurrent)
        ) {
          if (wasInvalid) {
            this.createError = '';
          }
          this.createMetaLoadedKey = '';
          this.createMetaLoadedGen = -1;
          this.createMetaLoadedSessionSig = '';
          this.createMetaLoadedSessionRef = undefined;
          void this.loadCreateScopeMetadata(currentValid);
        }
      } else {
        if (this.hasCreateAuthorSwitchedOnOfflineOrDowngradedTarget()) {
          this.clearCreateDraftFields();
          this.clearCreateAuthor();
          this.clearCreatePinnedTarget();
        } else if (!this.canReadPinnedCreateTarget()) {
          this.clearCreateReadMetadata();
        } else {
          this.createTargetReadable = true;
          if (!wasInvalid) {
            this.createMetaSeq += 1;
            this.createCandSeq += 1;
            this.createTemplatesLoading = false;
            this.createCandidatesLoading = false;
            this.createTemplatesLoaded = false;
            this.createMetaLoadedKey = '';
            this.createMetaLoadedGen = -1;
            this.createMetaLoadedSessionSig = '';
            this.createMetaLoadedSessionRef = undefined;
            this.createMetaInFlightKey = '';
            this.createMetaInFlightGen = -1;
            this.createMetaInFlightSessionSig = '';
            this.createMetaInFlightSessionRef = undefined;
            this.createMetaAttemptedKey = '';
            this.createMetaAttemptedGen = -1;
            this.createMetaAttemptedSessionSig = '';
            this.createMetaAttemptedSessionRef = undefined;
          }
        }
        if (this.createTargetReadable && this.createPinnedTarget !== undefined && this.createPinnedTargetLabel.length === 0) {
          this.createPinnedTargetLabel = this.createPinnedTarget.displayLabel;
        }
      }
    } else {
      if (this.createAuthorEnvId.length > 0) {
        const pinnedEnvId = this.createPinnedTarget !== undefined ? this.createPinnedTarget.environmentId : '';
        const currentValid = createOpts.find(
          (o: IssueCreateScopeOption) =>
            o.key === this.createSelectedScopeKey &&
            (pinnedEnvId.length === 0 || o.environmentId === pinnedEnvId)
        );
        if (currentValid !== undefined) {
          const liveConn = this.resolveClient(currentValid.localId);
          if (!this.matchesCreateAuthor(currentValid, liveConn)) {
            this.clearCreateDraftFields();
            this.clearCreateAuthor();
            this.clearCreatePinnedTarget();
          }
        } else if (this.hasCreateAuthorSwitchedOnOfflineOrDowngradedTarget()) {
          this.clearCreateDraftFields();
          this.clearCreateAuthor();
          this.clearCreatePinnedTarget();
        } else if (!this.canReadPinnedCreateTarget()) {
          this.clearCreateReadMetadata();
        }
      }
      const hasDraft = this.hasCreateDraft();
      if (!hasDraft) {
        this.createTargetInvalid = false;
        if (createOpts.length > 0 && !createOpts.some((o: IssueCreateScopeOption) => o.key === this.createSelectedScopeKey)) {
          const preferred = this.pickDefaultCreateScopeOption(createOpts);
          this.createSelectedScopeKey = preferred.key;
          this.createPinnedTarget = preferred;
          this.createPinnedTargetLabel = preferred.displayLabel;
        }
      }
    }

    // Empty state copy diagnostics
    const targets = this.listTargets();
    if (targets.length > 0) {
      this.emptyTitleText = this.query.trim().length > 0 ? '没有匹配的议题' : '没有符合当前筛选条件的议题';
      this.emptyDetailText = this.stateFilter !== 'all'
        ? '可切换到“全部”查看已关闭议题，或检查项目的追踪器绑定。'
        : '已绑定项目的议题将展示在这里。';
    } else if (enabled.length === 0 && !this.connection) {
      this.emptyTitleText = '请先连接环境';
      this.emptyDetailText = '在设置中添加并连接环境后即可浏览议题。';
    } else {
      let anyReady = false;
      let anySupports = false;
      let anyDenied = false;
      let anyPending = false;
      const clientsToCheck: T3Client[] = [];
      if (this.projectId || enabled.length === 0) {
        if (this.connection) clientsToCheck.push(this.connection);
      } else {
        for (let i = 0; i < enabled.length; i += 1) {
          const c = this.resolveClient(enabled[i].localId);
          if (c) clientsToCheck.push(c);
        }
      }
      for (let i = 0; i < clientsToCheck.length; i += 1) {
        const c = clientsToCheck[i];
        if (c.ready === true) {
          anyReady = true;
          if (c.supportsIssues() === true) {
            anySupports = true;
            const perm = c.canScope('orchestration:read');
            if (perm === false) anyDenied = true;
            else if (perm === undefined) anyPending = true;
          }
        }
      }
      if (!anyReady) {
        this.emptyTitleText = '环境离线';
        this.emptyDetailText = '所选环境当前未连接，恢复连接后将自动刷新议题。';
      } else if (!anySupports) {
        this.emptyTitleText = '议题功能暂不可用';
        this.emptyDetailText = '请更新对应环境的 T3 Code 服务端以启用议题浏览。';
      } else if (anyPending) {
        this.emptyTitleText = '正在确认读取权限…';
        this.emptyDetailText = '会话权限确认完成后将自动加载议题列表。';
      } else if (anyDenied) {
        this.emptyTitleText = '缺少读取议题权限';
        this.emptyDetailText = '当前会话没有查看议题的权限，请在服务端授权后重试。';
      } else {
        this.emptyTitleText = '没有可查询的环境';
        this.emptyDetailText = '请确认环境连接状态后重试。';
      }
    }
  }

  private appliedListFilterSignature(): string {
    if (this.filterSheetOpen && this.filterBackup !== undefined) {
      const b = this.filterBackup;
      return safeJsonKey([
        b.envLocalId,
        b.projectKey,
        this.projectId,
        b.state,
        b.involvement,
        b.sort,
        b.labels,
        b.assigneeLogin,
        b.requestedQuery
      ], 0);
    }
    return safeJsonKey([
      this.selectedEnvLocalId,
      this.selectedProjectKey,
      this.projectId,
      this.stateFilter,
      this.involvementFilter,
      this.sortOrder,
      this.labelFilters,
      this.assigneeFilter !== null ? this.assigneeFilter.login : '',
      this.requestedQuery
    ], 0);
  }

  private buildListRequest(
    projectId: string,
    cursors: Record<string, string> | undefined,
    refresh: boolean,
    useApplied: boolean = false,
    includeQuery: boolean = true,
    labelsOverride?: string[],
    includeAssignee: boolean = true
  ): IssueListRequest {
    const useBackup = useApplied && this.filterSheetOpen && this.filterBackup !== undefined;
    const state = useBackup ? this.filterBackup!.state : this.stateFilter;
    const involvement = useBackup ? this.filterBackup!.involvement : this.involvementFilter;
    const sort = useBackup ? this.filterBackup!.sort : this.sortOrder;
    const rawQuery = useBackup ? this.filterBackup!.requestedQuery : this.requestedQuery;
    const labels = labelsOverride !== undefined
      ? labelsOverride
      : (useBackup ? this.filterBackup!.labels : this.labelFilters);
    const assigneeLogin = useBackup
      ? this.filterBackup!.assigneeLogin
      : (this.assigneeFilter !== null ? this.assigneeFilter.login : '');
    const req: IssueListRequest = {
      state,
      involvement,
      sort,
      limit: ISSUE_LIST_DEFAULT_LIMIT
    };
    if (projectId.length > 0) {
      req.projectId = projectId;
    }
    const trimmedQuery = rawQuery.trim();
    if (includeQuery && trimmedQuery.length > 0) {
      req.query = trimmedQuery;
    }
    if (labels.length > 0) {
      req.labels = labels.slice(0, ISSUE_LIST_MAX_LABELS);
    }
    if (includeAssignee && assigneeLogin.trim().length > 0) {
      req.assignee = assigneeLogin;
    }
    if (cursors !== undefined && hasIssueCursors(cursors)) {
      req.cursors = cursors;
    }
    if (refresh) {
      req.refresh = true;
    }
    return req;
  }

  private async loadList(manualRefresh: boolean): Promise<void> {
    await this.readListPage(false, manualRefresh);
  }

  private async loadMore(): Promise<void> {
    if (this.loading || this.loadingMore || !this.hasMorePages || this.query !== this.requestedQuery) {
      return;
    }
    await this.readListPage(true, false);
  }

  private doesTargetCacheSessionMatch(t: IssueListTarget): boolean {
    const meta = this.targetMetaByKey.get(t.key);
    if (meta === undefined) return false;
    return (
      meta.localId === t.localId &&
      meta.environmentId === t.environmentId &&
      meta.clientEnvironmentId === t.clientEnvironmentId &&
      meta.generation === t.generation &&
      this.sameSessionAccess(t.sessionRef, meta.sessionSig, meta.sessionRef, t.sessionPrincipal)
    );
  }

  private doesTargetCacheMatch(t: IssueListTarget): boolean {
    const meta = this.targetMetaByKey.get(t.key);
    if (meta === undefined) return false;
    return meta.projectId === t.projectId && this.doesTargetCacheSessionMatch(t);
  }

  private async readListPage(append: boolean, manualRefresh: boolean): Promise<void> {
    if (!this.alive) return;
    const targets = this.listTargets(true);
    this.lastTargetsSignature = this.targetsSignature(targets);
    if (targets.length === 0) {
      this.listSeq += 1;
      this.summariesSeq = (this.summariesSeq || 0) + 1;
      this.summariesLoading = false;
      if (this.summaryCache !== undefined) {
        this.summaryCache.clear();
      }
      if (this.summaryCacheSessionRefs !== undefined) {
        this.summaryCacheSessionRefs.clear();
      }
      this.inFlightListTargetSessionRefs.clear();
      this.lastLoadedTargetSessionRefs.clear();
      this.entriesByTarget.clear();
      this.cursorsByTarget.clear();
      this.trackersByTarget.clear();
      this.errorsByTarget.clear();
      this.scopesByTarget.clear();
      this.targetLocalByKey.clear();
      this.targetMetaByKey.clear();
      this.pruneUnauthorizedCaches();
      if (this.hasRecordedFilterOwners()) {
        this.pruneInvalidOwnedFilterState();
      }
      this.filteredEntries = [];
      this.trackerNotices = [];
      this.partialErrors = [];
      this.hasMorePages = false;
      this.loading = false;
      this.loadingMore = false;
      this.error = '';
      this.syncViewState();
      if (this.alive && this.filterSheetOpen) {
        const nextScopeSig = this.activeFilterScopesSignature();
        if (nextScopeSig !== this.lastFilterScopesSig) {
          void this.loadFilterCandidates();
        }
      }
      return;
    }

    const resetTargetKeys: Set<string> = new Set();
    let cacheInvalidated = false;
    let ownerPurged = false;
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      const hasCached =
        this.targetMetaByKey.has(t.key) ||
        this.entriesByTarget.has(t.key) ||
        this.cursorsByTarget.has(t.key) ||
        this.errorsByTarget.has(t.key);
      if (hasCached && !this.doesTargetCacheMatch(t)) {
        const sessionChanged = !this.doesTargetCacheSessionMatch(t);
        this.entriesByTarget.delete(t.key);
        this.cursorsByTarget.delete(t.key);
        this.trackersByTarget.delete(t.key);
        this.scopesByTarget.delete(t.key);
        this.errorsByTarget.delete(t.key);
        this.targetLocalByKey.delete(t.key);
        this.targetMetaByKey.delete(t.key);
        resetTargetKeys.add(t.key);
        cacheInvalidated = true;
        if (sessionChanged) {
          ownerPurged = true;
        }
      }
    }
    if (this.pruneUnauthorizedCaches()) {
      cacheInvalidated = true;
      ownerPurged = true;
    }
    if (ownerPurged) {
      this.summariesSeq = (this.summariesSeq || 0) + 1;
      if (this.summaryCache !== undefined) {
        this.summaryCache.clear();
      }
      if (this.summaryCacheSessionRefs !== undefined) {
        this.summaryCacheSessionRefs.clear();
      }
    }
    const ownedPruned = this.pruneInvalidOwnedFilterState();
    if (ownerPurged) {
      this.error = '';
    }
    if (cacheInvalidated || ownerPurged || ownedPruned) {
      this.rebuildEntriesFromCache();
      this.syncViewState();
    }
    if (targets.length > 0) {
      this.panelSessionTargets = targets;
    }

    const useBackup = this.filterSheetOpen && this.filterBackup !== undefined;
    const activeRequestedQuery = (useBackup ? this.filterBackup!.requestedQuery : this.requestedQuery).trim();
    const activeLabels = useBackup ? this.filterBackup!.labels : this.labelFilters;
    const activeAssignee = (
      useBackup
        ? this.filterBackup!.assigneeLogin
        : (this.assigneeFilter !== null ? this.assigneeFilter.login : '')
    ).trim();
    const activeSubmittedQueryOwners = useBackup
      ? this.filterBackup!.submittedQueryOwners
      : this.submittedQueryOwnerTargets;
    const activeLabelOwners = useBackup
      ? this.filterBackup!.labelOwners
      : this.labelOwnersByName;
    const activeAssigneeOwners = useBackup
      ? this.filterBackup!.assigneeOwners
      : this.assigneeFilterOwnerTargets;

    const fetchTargets = append
      ? targets.filter((t: IssueListTarget) => {
          if (resetTargetKeys.has(t.key)) return true;
          if (!this.doesTargetCacheMatch(t) || !hasIssueCursors(this.cursorsByTarget.get(t.key))) {
            return false;
          }
          const meta = this.targetMetaByKey.get(t.key);
          if (meta !== undefined) {
            if (
              (activeRequestedQuery.length > 0 && !meta.appliedQuery) ||
              (activeLabels.length > 0 && !meta.appliedLabels) ||
              (activeAssignee.length > 0 && !meta.appliedAssignee)
            ) {
              return false;
            }
          }
          return true;
        })
      : targets;
    if (fetchTargets.length === 0) {
      this.hasMorePages = false;
      return;
    }

    const seq = ++this.listSeq;
    this.inFlightListTargetSessionRefs.clear();
    if (!append) {
      this.lastLoadedTargetSessionRefs.clear();
    }
    for (let i = 0; i < fetchTargets.length; i += 1) {
      const ft = fetchTargets[i];
      this.inFlightListTargetSessionRefs.set(ft.key, ft.sessionRef);
      if (!append || resetTargetKeys.has(ft.key)) {
        this.lastLoadedTargetSessionRefs.set(ft.key, ft.sessionRef);
      }
    }
    const reqFilterSig = this.appliedListFilterSignature();
    const snapSort: IssueListSort = useBackup ? this.filterBackup!.sort : this.sortOrder;

    const cursorSnapshot: Map<string, Record<string, string>> = new Map();
    if (append) {
      for (let i = 0; i < fetchTargets.length; i += 1) {
        const ft = fetchTargets[i];
        if (resetTargetKeys.has(ft.key) || !this.doesTargetCacheMatch(ft)) continue;
        const saved = this.cursorsByTarget.get(ft.key);
        if (saved !== undefined) {
          cursorSnapshot.set(ft.key, saved);
        }
      }
      this.loadingMore = true;
      this.error = '';
    } else {
      this.loading = true;
      this.error = '';
    }

    const stillCurrent = (): boolean => {
      if (!this.alive || this.listSeq !== seq) return false;
      if (this.appliedListFilterSignature() !== reqFilterSig) {
        return false;
      }
      for (let i = 0; i < fetchTargets.length; i += 1) {
        if (
          fetchTargets[i].client.generationValue() !== fetchTargets[i].generation ||
          !this.sameSessionAccess(
            fetchTargets[i].client.sessionAccess,
            fetchTargets[i].sessionSig,
            fetchTargets[i].sessionRef,
            fetchTargets[i].sessionPrincipal
          )
        ) {
          return false;
        }
      }
      return true;
    };

    const multiTarget = targets.length > 1;
    try {
      const results: IssueTargetFetchResult[] = await Promise.all(
        fetchTargets.map(async (target: IssueListTarget): Promise<IssueTargetFetchResult> => {
          const allowQuery = activeRequestedQuery.length === 0 ||
            this.targetMatchesOwnerList(target, activeSubmittedQueryOwners);
          const allowedLabels = activeLabels.length > 0
            ? this.allowedLabelsForTarget(activeLabels, target, activeLabelOwners)
            : [];
          const appliedLabels = activeLabels.length === 0 || allowedLabels.length === activeLabels.length;
          const allowAssignee = activeAssignee.length === 0 ||
            this.targetMatchesOwnerList(target, activeAssigneeOwners);
          try {
            const cursorsArg = append ? cursorSnapshot.get(target.key) : undefined;
            const req = this.buildListRequest(
              target.projectId,
              cursorsArg,
              manualRefresh,
              true,
              allowQuery,
              allowedLabels,
              allowAssignee
            );
            const result = await target.client.listIssues(req);
            return {
              target,
              result,
              errorMessage: '',
              accessRevoked: false,
              appliedQuery: allowQuery,
              appliedLabels,
              appliedAssignee: allowAssignee
            };
          } catch (err) {
            const errObj = err as Object;
            const revoked = this.handleTargetRpcAccessError(
              target.localId,
              target.client,
              target.generation,
              errObj,
              target.clientEnvironmentId,
              target.sessionRef,
              target.sessionSig,
              target.sessionPrincipal
            );
            const msg = issueErrorMessage(errObj, '读取议题失败');
            return {
              target,
              errorMessage: multiTarget && target.label ? target.label + '：' + msg : msg,
              accessRevoked: revoked,
              appliedQuery: allowQuery,
              appliedLabels,
              appliedAssignee: allowAssignee
            };
          }
        })
      );
      if (!stillCurrent()) {
        if (this.alive && this.filterSheetOpen && this.listSeq === seq) {
          this.discardedListDuringFilterSheet = true;
        }
        return;
      }

      this.discardedListDuringFilterSheet = false;
      if (!append) {
        this.entriesByTarget.clear();
        this.cursorsByTarget.clear();
        this.trackersByTarget.clear();
        this.errorsByTarget.clear();
        this.scopesByTarget.clear();
        this.targetLocalByKey.clear();
        this.targetMetaByKey.clear();
      }

      let succeeded = 0;
      const failureMessages: string[] = [];
      const enabledNow = this.enabledEnvironments();
      const loadedSummaryRefs: IssueSummaryRef[] = [];

      for (let i = 0; i < results.length; i += 1) {
        const item = results[i];
        const t = item.target;
        const liveClientEnvId = this.clientEnvironmentId(t.client);
        const matchedEnabled = enabledNow.find((e: EnvironmentEntry) => e.localId === t.localId);
        const envEntryValid =
          enabledNow.length === 0 ||
          (this.projectId.length > 0 && t.localId.length === 0) ||
          (matchedEnabled !== undefined &&
            (t.environmentId.length === 0 ||
              matchedEnabled.environmentId.length === 0 ||
              matchedEnabled.environmentId === t.environmentId));
        const identityValid =
          t.environmentId.length === 0 ||
          liveClientEnvId.length === 0 ||
          liveClientEnvId === t.environmentId;
        const stillAuthorized =
          this.resolveClient(t.localId) === t.client &&
          t.client.ready === true &&
          t.client.supportsIssues() === true &&
          t.client.canScope('orchestration:read') === true &&
          t.client.generationValue() === t.generation &&
          this.sameSessionAccess(t.client.sessionAccess, t.sessionSig, t.sessionRef, t.sessionPrincipal) &&
          envEntryValid &&
          identityValid;
        if (item.result !== undefined && stillAuthorized) {
          succeeded += 1;
          const existingMatchesOwner =
            append && !resetTargetKeys.has(t.key) && this.doesTargetCacheMatch(t);
          this.lastLoadedTargetSessionRefs.set(t.key, t.sessionRef);
          this.targetLocalByKey.set(t.key, t.localId);
          this.targetMetaByKey.set(t.key, {
            localId: t.localId,
            environmentId: t.environmentId,
            clientEnvironmentId: liveClientEnvId,
            generation: t.generation,
            sessionSig: t.sessionSig,
            sessionRef: t.sessionRef,
            projectId: t.projectId,
            appliedQuery: item.appliedQuery,
            appliedLabels: item.appliedLabels,
            appliedAssignee: item.appliedAssignee
          });
          const tagged = tagIssueEntries(item.result.entries, t.localId, t.environmentId, t.label);
          const existing = existingMatchesOwner ? (this.entriesByTarget.get(t.key) ?? []) : [];
          this.entriesByTarget.set(t.key, mergeIssueEntries(existing, tagged, snapSort));
          if (
            this.fetchIssueSummaries !== undefined &&
            typeof t.client.supports === 'function' &&
            t.client.supports('gitLabIssueSummaries') === true
          ) {
            for (let j = 0; j < tagged.length; j += 1) {
              const entry = tagged[j];
              if (entry.tracker.trim().toLowerCase() === 'gitlab' && entry.projectId && entry.scope && entry.key) {
                const ref: IssueSummaryRef = {
                  projectId: entry.projectId,
                  tracker: entry.tracker,
                  scope: entry.scope,
                  key: entry.key,
                  localId: t.localId,
                  environmentId: t.environmentId
                };
                if (entry.host) ref.host = entry.host;
                loadedSummaryRefs.push(ref);
              }
            }
          }
          this.trackersByTarget.set(t.key, item.result.trackers.slice());
          this.scopesByTarget.set(t.key, item.result.scopes.slice());
          const errs: string[] = [];
          for (let j = 0; j < item.result.errors.length; j += 1) {
            const pe: IssueListProjectError = item.result.errors[j];
            const prefix = multiTarget && t.label ? t.label + ' · ' : '';
            errs.push(prefix + pe.projectTitle + '：' + pe.message);
          }
          this.errorsByTarget.set(t.key, errs);
          if (hasIssueCursors(item.result.nextCursors)) {
            this.cursorsByTarget.set(t.key, item.result.nextCursors);
          } else {
            this.cursorsByTarget.delete(t.key);
          }
        } else if (!stillAuthorized) {
          this.entriesByTarget.delete(t.key);
          this.cursorsByTarget.delete(t.key);
          this.trackersByTarget.delete(t.key);
          this.scopesByTarget.delete(t.key);
          this.errorsByTarget.delete(t.key);
          this.targetLocalByKey.delete(t.key);
          this.targetMetaByKey.delete(t.key);
        } else if (item.errorMessage.length > 0) {
          failureMessages.push(item.errorMessage);
          if (!append || item.accessRevoked) {
            this.entriesByTarget.delete(t.key);
            this.cursorsByTarget.delete(t.key);
            this.trackersByTarget.delete(t.key);
            this.scopesByTarget.delete(t.key);
          }
          if (item.accessRevoked) {
            this.errorsByTarget.delete(t.key);
            this.targetLocalByKey.delete(t.key);
            this.targetMetaByKey.delete(t.key);
          } else {
            const existingMatchesOwner =
              append && !resetTargetKeys.has(t.key) && this.doesTargetCacheMatch(t);
            this.lastLoadedTargetSessionRefs.set(t.key, t.sessionRef);
            this.targetLocalByKey.set(t.key, t.localId);
            this.targetMetaByKey.set(t.key, {
              localId: t.localId,
              environmentId: t.environmentId,
              clientEnvironmentId: liveClientEnvId,
              generation: t.generation,
              sessionSig: t.sessionSig,
              sessionRef: t.sessionRef,
              projectId: t.projectId,
              appliedQuery: item.appliedQuery,
              appliedLabels: item.appliedLabels,
              appliedAssignee: item.appliedAssignee
            });
            const prevErrs = existingMatchesOwner ? (this.errorsByTarget.get(t.key) ?? []) : [];
            const nextErrs = prevErrs.includes(item.errorMessage)
              ? prevErrs
              : prevErrs.concat([item.errorMessage]);
            this.errorsByTarget.set(t.key, nextErrs);
          }
        }
      }

      if (succeeded === 0 && failureMessages.length > 0) {
        this.error = failureMessages.join('\n');
        for (let i = 0; i < results.length; i += 1) {
          const item = results[i];
          if (item.result === undefined && item.errorMessage.length > 0) {
            this.errorsByTarget.delete(item.target.key);
          }
        }
      } else {
        this.error = '';
      }

      this.rebuildEntriesFromCache();
      this.syncViewState();
      if (this.alive && this.listSeq === seq && loadedSummaryRefs.length > 0 && this.fetchIssueSummaries !== undefined) {
        void this.refreshIssueSummaries(loadedSummaryRefs).catch(() => {});
      }
      if (this.alive && this.filterSheetOpen) {
        const nextScopeSig = this.activeFilterScopesSignature();
        if (nextScopeSig !== this.lastFilterScopesSig) {
          void this.loadFilterCandidates();
        }
      }
    } catch (err) {
      if (stillCurrent()) {
        this.error = issueErrorMessage(err as Object, '加载议题列表失败');
      }
    } finally {
      if (this.listSeq === seq) {
        this.inFlightListTargetSessionRefs.clear();
      }
      if (this.alive && this.listSeq === seq) {
        this.loading = false;
        this.loadingMore = false;
      }
    }
  }

  private openIssueEntry(entry: IssueListEntry): void {
    const purged = this.pruneUnauthorizedCaches();
    if (purged) {
      this.rebuildEntriesFromCache();
    }
    const loc = this.locatorFromEntry(entry);
    const verified = loc.host.length > 0
      ? this.findCachedEntryWithProvenance(
          loc.localId,
          loc.environmentId,
          loc.projectId,
          loc.tracker,
          loc.scope,
          loc.key,
          loc.host
        )
      : undefined;
    this.detailStack = [];
    this.listNeedsRefreshOnDetailClose = false;
    this.listStaleWhileDetailOpen = purged;
    if (verified !== undefined) {
      this.selected = verified.entry;
      this.selectedInitialSummary = verified.entry;
      this.selectedInitialSummaryOwner = verified.owner;
    } else {
      this.selected = this.minimalShellEntry(loc, '', '');
      this.selectedInitialSummary = undefined;
      this.selectedInitialSummaryOwner = undefined;
    }
    this.detailNavNonce += 1;
    this.onDetailNavigate();
    this.notifyDetailVisibility();
    this.syncViewState();
  }

  private openReferencedIssue(
    localId: string,
    environmentId: string,
    projectId: string,
    tracker: string,
    scope: string,
    key: string,
    host: string,
    url: string
  ): void {
    const strictClient = this.resolveStrictTargetClient(localId, environmentId);
    if (strictClient === undefined) {
      this.onStatus('目标议题所属环境不可用或身份不匹配。');
      return;
    }
    if (this.pruneUnauthorizedCaches()) {
      this.rebuildEntriesFromCache();
    }
    if (this.selected !== undefined) {
      this.detailStack = this.detailStack.slice(-15).concat([this.locatorFromEntry(this.selected)]);
    }
    const targetHost = (host || '').trim();
    const cached = targetHost.length > 0
      ? this.findCachedEntryWithProvenance(localId, environmentId, projectId, tracker, scope, key, targetHost)
      : undefined;
    const loc: IssueDetailLocator = {
      localId,
      environmentId,
      environmentLabel: this.environmentLabelFor(localId),
      projectId,
      tracker,
      host: targetHost,
      scope,
      key,
      displayKey: /^\d+$/.test(key) ? '#' + key : key
    };
    const safeUrl = issueSafeWebUrl(url) ?? '';
    const nextEntry: IssueListEntry = cached !== undefined
      ? cached.entry
      : this.minimalShellEntry(loc, '', safeUrl);
    this.selected = nextEntry;
    this.selectedInitialSummary = cached !== undefined ? cached.entry : undefined;
    this.selectedInitialSummaryOwner = cached !== undefined ? cached.owner : undefined;
    this.detailNavNonce += 1;
    this.onDetailNavigate();
    this.notifyDetailVisibility();
    this.syncViewState();
    if (
      cached === undefined &&
      this.fetchIssueSummaries !== undefined &&
      typeof strictClient.supports === 'function' &&
      strictClient.supports('gitLabIssueSummaries') === true &&
      tracker.trim().toLowerCase() === 'gitlab' &&
      projectId.trim().length > 0 &&
      scope.trim().length > 0 &&
      key.trim().length > 0
    ) {
      const ref: IssueSummaryRef = {
        projectId,
        tracker,
        scope,
        key,
        localId,
        environmentId
      };
      if (targetHost.length > 0) ref.host = targetHost;
      void this.refreshIssueSummaries([ref], localId || 'default').catch(() => {});
    }
  }

  private hasMissingCachedTarget(): boolean {
    const targets = this.listTargets();
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      const meta = this.targetMetaByKey.get(t.key);
      if (
        meta === undefined ||
        meta.generation !== t.generation ||
        !this.sameSessionAccess(t.sessionRef, meta.sessionSig, meta.sessionRef) ||
        meta.projectId !== t.projectId ||
        (t.environmentId.length > 0 && meta.environmentId !== t.environmentId)
      ) {
        return true;
      }
    }
    return false;
  }

  private closeDetail(): void {
    this.detailStack = [];
    this.selected = undefined;
    this.selectedInitialSummary = undefined;
    this.selectedInitialSummaryOwner = undefined;
    const purged = this.pruneUnauthorizedCaches();
    if (purged) {
      this.rebuildEntriesFromCache();
    }
    this.onDetailNavigate();
    this.notifyDetailVisibility();
    this.syncViewState();
    const currentTargets = this.listTargets();
    const sig = this.targetsSignature(currentTargets);
    const needsReload =
      this.listNeedsRefreshOnDetailClose ||
      this.listStaleWhileDetailOpen ||
      purged ||
      sig !== this.lastTargetsSignature ||
      this.hasMissingCachedTarget() ||
      this.hasPrincipalLessSessionRefChanged(currentTargets);
    this.listNeedsRefreshOnDetailClose = false;
    this.listStaleWhileDetailOpen = false;
    if (needsReload) {
      void this.loadList(false);
    }
  }

  private handleDetailBack(): void {
    const purged = this.pruneUnauthorizedCaches();
    if (purged) {
      this.rebuildEntriesFromCache();
      this.listStaleWhileDetailOpen = true;
    }
    const enabled = this.enabledEnvironments();
    while (this.detailStack.length > 0) {
      const loc = this.detailStack[this.detailStack.length - 1];
      this.detailStack = this.detailStack.slice(0, this.detailStack.length - 1);
      const prevLocal = loc.localId || this.activeLocalId || '';
      const prevClient = this.resolveClient(prevLocal);
      const liveEnvId = this.clientEnvironmentId(prevClient);
      const envMatches =
        loc.environmentId.length === 0 ||
        (liveEnvId.length > 0 && liveEnvId === loc.environmentId);
      let enabledValid = true;
      if (enabled.length > 0 && !(this.projectId.length > 0 && prevLocal.length === 0)) {
        const entry = enabled.find((e: EnvironmentEntry) => e.localId === prevLocal);
        if (
          entry === undefined ||
          (loc.environmentId.length > 0 &&
            entry.environmentId.length > 0 &&
            entry.environmentId !== loc.environmentId)
        ) {
          enabledValid = false;
        }
      }
      if (
        enabledValid &&
        envMatches &&
        prevClient !== undefined &&
        prevClient.ready === true &&
        prevClient.supportsIssues() === true &&
        prevClient.canScope('orchestration:read') === true
      ) {
        const cached = loc.host.length > 0
          ? this.findCachedEntryWithProvenance(
              prevLocal,
              loc.environmentId,
              loc.projectId,
              loc.tracker,
              loc.scope,
              loc.key,
              loc.host
            )
          : undefined;
        if (cached !== undefined) {
          this.selected = cached.entry;
          this.selectedInitialSummary = cached.entry;
          this.selectedInitialSummaryOwner = cached.owner;
        } else {
          this.selected = this.minimalShellEntry(loc, '', '');
          this.selectedInitialSummary = undefined;
          this.selectedInitialSummaryOwner = undefined;
        }
        this.detailNavNonce += 1;
        this.onDetailNavigate();
        this.syncViewState();
        return;
      }
    }
    this.closeDetail();
  }

  private filterCandidateScopeKey(
    localId: string,
    projectId: string,
    tracker: string,
    host: string,
    scope: string
  ): string {
    return safeJsonKey([localId, projectId, tracker, host, scope], 0);
  }

  private activeFilterScopes(): IssueFilterScopeTarget[] {
    let effectiveProjectLocalId = '';
    let effectiveProjectId = '';
    if (this.projectId.length > 0) {
      effectiveProjectId = this.projectId;
      effectiveProjectLocalId = this.activeLocalId || '';
    } else if (this.selectedProjectKey.length > 0) {
      const choice = this.selectedProjectChoice();
      if (choice === undefined) {
        return [];
      }
      effectiveProjectId = choice.projectId;
      effectiveProjectLocalId = choice.localId;
    }

    const scopes: IssueFilterScopeTarget[] = [];
    const seen: Set<string> = new Set();
    const targets = this.listTargets();
    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      if (
        effectiveProjectId.length > 0 &&
        effectiveProjectLocalId.length > 0 &&
        target.localId !== effectiveProjectLocalId
      ) {
        continue;
      }
      const cacheMeta = this.targetMetaByKey.get(target.key);
      if (
        cacheMeta !== undefined &&
        (cacheMeta.environmentId !== target.environmentId ||
          cacheMeta.generation !== target.generation ||
          !this.sameSessionAccess(target.sessionRef, cacheMeta.sessionSig, cacheMeta.sessionRef))
      ) {
        continue;
      }
      const list = this.scopesByTarget.get(target.key) ?? [];
      const liveClientEnvId = this.clientEnvironmentId(target.client);
      const viaConnectionFor =
        target.localId.length > 0 &&
        this.connectionFor !== undefined &&
        this.connectionFor(target.localId) === target.client;
      for (let j = 0; j < list.length; j += 1) {
        const s = list[j];
        if (
          effectiveProjectId.length > 0 &&
          (s.projectId !== effectiveProjectId ||
            (effectiveProjectLocalId.length > 0 && target.localId !== effectiveProjectLocalId))
        ) {
          continue;
        }
        const host = s.host ?? '';
        const scopeKey = this.filterCandidateScopeKey(target.localId, s.projectId, s.tracker, host, s.scope);
        const dedupKey = safeJsonKey([
          target.localId,
          target.environmentId,
          s.projectId,
          s.tracker,
          host,
          s.scope
        ], j);
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        scopes.push({
          scopeKey,
          localId: target.localId,
          environmentId: target.environmentId,
          clientEnvironmentId: liveClientEnvId,
          client: target.client,
          generation: target.generation,
          sessionSig: target.sessionSig,
          sessionPrincipal: target.sessionPrincipal,
          sessionRef: target.sessionRef,
          viaConnectionFor,
          scopeRef: s
        });
      }
    }
    return scopes;
  }

  private activeFilterScopesSignature(scopes?: IssueFilterScopeTarget[]): string {
    const list = scopes !== undefined ? scopes : this.activeFilterScopes();
    const parts: Object[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      parts.push([
        item.scopeKey,
        String(item.generation),
        item.environmentId,
        item.clientEnvironmentId,
        item.sessionSig
      ]);
    }
    return safeJsonKey(parts, list.length);
  }

  private isFilterScopeTargetStillValid(item: IssueFilterScopeTarget): boolean {
    if (item.viaConnectionFor) {
      if (!this.connectionFor || this.connectionFor(item.localId) !== item.client) {
        return false;
      }
    } else if (this.resolveClient(item.localId) !== item.client) {
      return false;
    }
    return this.isEnvCacheAuthorized(
      item.localId,
      item.client,
      item.environmentId,
      item.clientEnvironmentId,
      item.generation,
      item.sessionSig,
      item.sessionRef
    );
  }

  private rebuildMergedFilterCandidates(): void {
    const activeScopes = this.activeFilterScopes();
    const activeScopeKeys: Set<string> = new Set();
    for (let i = 0; i < activeScopes.length; i += 1) {
      activeScopeKeys.add(activeScopes[i].scopeKey);
    }
    const liveTargets = this.listTargets();
    const hasAssigneeQuery = this.filterAssigneeSearchQuery.trim().length > 0;
    const validLists: IssueCandidates[] = [];
    const invalidKeys: string[] = [];
    const nextLabelOwners: Map<string, IssueListTarget[]> = new Map();
    const nextAssigneeOwners: Map<string, IssueListTarget[]> = new Map();
    this.envFilterCandidates.forEach((cached: IssueEnvFilterCandidatesCache, scopeKey: string) => {
      if (!this.isEnvCacheAuthorized(
        cached.localId,
        undefined,
        cached.environmentId,
        cached.clientEnvironmentId,
        cached.generation,
        cached.sessionSig,
        cached.sessionRef
      )) {
        invalidKeys.push(scopeKey);
        return;
      }
      if (!activeScopeKeys.has(scopeKey)) {
        return;
      }
      let ownerTarget: IssueListTarget | undefined = undefined;
      for (let i = 0; i < liveTargets.length; i += 1) {
        const lt = liveTargets[i];
        if (
          lt.localId === cached.localId &&
          lt.environmentId === cached.environmentId &&
          lt.clientEnvironmentId === cached.clientEnvironmentId &&
          lt.generation === cached.generation &&
          this.sameSessionAccess(lt.sessionRef, cached.sessionSig, cached.sessionRef)
        ) {
          ownerTarget = lt;
          break;
        }
      }
      const includeAssignees =
        !hasAssigneeQuery ||
        (ownerTarget !== undefined &&
          this.targetMatchesOwnerList(ownerTarget, this.filterAssigneeSearchOwnerTargets) &&
          this.scopeMatchesAssigneeSearchOwners(
            scopeKey,
            cached.localId,
            cached.environmentId,
            cached.generation,
            ownerTarget.sessionRef
          ));
      if (includeAssignees) {
        validLists.push(cached.candidates);
      } else {
        validLists.push({
          labels: cached.candidates.labels,
          assignees: [],
          assigneeSearch: cached.candidates.assigneeSearch,
          truncated: cached.candidates.truncated
        });
      }
      if (ownerTarget !== undefined) {
        for (let i = 0; i < cached.candidates.labels.length; i += 1) {
          const lblName = cached.candidates.labels[i].name;
          const prev = nextLabelOwners.get(lblName) ?? [];
          if (!this.targetMatchesOwnerList(ownerTarget, prev)) {
            nextLabelOwners.set(lblName, prev.concat([ownerTarget]));
          }
        }
        if (includeAssignees) {
          for (let i = 0; i < cached.candidates.assignees.length; i += 1) {
            const asgKey = cached.candidates.assignees[i].login.toLowerCase();
            const prev = nextAssigneeOwners.get(asgKey) ?? [];
            if (!this.targetMatchesOwnerList(ownerTarget, prev)) {
              nextAssigneeOwners.set(asgKey, prev.concat([ownerTarget]));
            }
          }
        }
      }
    });
    for (let i = 0; i < invalidKeys.length; i += 1) {
      this.envFilterCandidates.delete(invalidKeys[i]);
    }
    this.filterCandidateLabelOwners = nextLabelOwners;
    this.filterCandidateAssigneeOwners = nextAssigneeOwners;
    if (validLists.length === 0) {
      this.filterCandidateLabels = [];
      this.filterCandidateAssignees = [];
      this.filteredFilterAssignees = [];
      this.filterAssigneeServerSearch = false;
      return;
    }
    const merged = mergeIssueCandidates(validLists);
    this.filterCandidateLabels = merged.labels;
    this.filterCandidateAssignees = merged.assignees;
    this.filterAssigneeServerSearch = merged.assigneeSearch;
    this.rebuildFilterAssigneeRows();
  }

  private openFilterSheet(): void {
    const hadRecordedOwners = this.hasRecordedFilterOwners();
    const purgedBeforeOpen = this.pruneUnauthorizedCaches();
    const liveTargets = this.listTargets(true);
    const prunedBeforeOpen =
      liveTargets.length > 0 || purgedBeforeOpen || hadRecordedOwners
        ? this.pruneInvalidOwnedFilterState()
        : false;
    if (purgedBeforeOpen || prunedBeforeOpen) {
      this.rebuildEntriesFromCache();
      this.listStaleWhileDetailOpen = true;
    }
    if (liveTargets.length > 0) {
      this.panelSessionTargets = liveTargets;
    }
    this.filterBackup = {
      envLocalId: this.selectedEnvLocalId,
      projectKey: this.selectedProjectKey,
      state: this.stateFilter,
      involvement: this.involvementFilter,
      sort: this.sortOrder,
      labels: this.labelFilters.slice(),
      labelOwners: this.cloneLabelOwnersMap(this.labelOwnersByName),
      assigneeLogin: this.assigneeFilter !== null ? this.assigneeFilter.login : '',
      assigneeName: this.assigneeFilter !== null ? this.assigneeFilter.name : null,
      assigneeOwners: this.assigneeFilterOwnerTargets.slice(),
      query: this.query,
      queryOwners: this.queryOwnerTargets.slice(),
      requestedQuery: this.requestedQuery,
      submittedQueryOwners: this.submittedQueryOwnerTargets.slice(),
      activeSavedViewId: this.activeSavedViewId
    };
    this.filterAssigneeSearchQuery = '';
    this.filterAssigneeSearchOwners = [];
    this.filterAssigneeSearchOwnerTargets = [];
    this.saveViewName = '';
    this.saveViewNameOwnerTargets = [];
    this.filterCandidatesError = '';
    this.filterCandidatesErrorOwners = [];
    this.filterCandidatesPurgedSinceOpen = false;
    this.discardedListDuringFilterSheet = false;
    this.filterNotice = '';
    this.filterSheetOpen = true;
    this.notifyDetailVisibility();
    this.syncViewState();
    this.rebuildMergedFilterCandidates();
    void this.loadFilterCandidates();
  }

  private cancelFilterSheet(): void {
    if (this.filterAssigneeTimer !== -1) {
      clearTimeout(this.filterAssigneeTimer);
      this.filterAssigneeTimer = -1;
    }
    const purgedBeforeCancel = this.pruneUnauthorizedCaches();
    this.filterCandidatesSeq += 1;
    this.filterAssigneeSearchSeq += 1;
    this.filterCandidatesLoading = false;
    this.filterCandidatesError = '';
    this.filterCandidatesErrorOwners = [];
    this.saveViewName = '';
    this.saveViewNameOwnerTargets = [];
    this.filterNotice = '';
    if (this.filterBackup !== undefined) {
      const backup = this.filterBackup;
      this.selectedEnvLocalId = backup.envLocalId;
      this.selectedProjectKey = backup.projectKey;
      this.stateFilter = backup.state;
      this.involvementFilter = backup.involvement;
      this.sortOrder = backup.sort;
      this.labelFilters = backup.labels.slice();
      this.labelOwnersByName = this.cloneLabelOwnersMap(backup.labelOwners);
      this.assigneeFilter = backup.assigneeLogin.length > 0
        ? { login: backup.assigneeLogin, name: backup.assigneeName }
        : null;
      this.assigneeFilterOwnerTargets = backup.assigneeOwners.slice();
      this.query = backup.query;
      this.queryOwnerTargets = backup.queryOwners.slice();
      this.requestedQuery = backup.requestedQuery;
      this.submittedQueryOwnerTargets = backup.submittedQueryOwners.slice();
      const liveSavedViewTargets = this.listTargets(true);
      this.activeSavedViewId =
        backup.activeSavedViewId.length > 0 &&
        this.savedViews.some(
          (v: IssueSavedView) =>
            v.id === backup.activeSavedViewId && this.isSavedViewVisibleForTargets(v, liveSavedViewTargets)
        )
          ? backup.activeSavedViewId
          : '';
      if (this.selectedEnvLocalId && this.selectedEnvironmentEntry() === undefined) {
        this.selectedEnvLocalId = '';
      }
      if (this.selectedProjectKey && this.selectedProjectChoice() === undefined) {
        this.selectedProjectKey = '';
      }
      this.filterBackup = undefined;
    }
    this.pruneInvalidOwnedFilterState();
    if (purgedBeforeCancel) {
      this.listStaleWhileDetailOpen = true;
    }
    if (this.labelFilters.length === 0) {
      this.labelOwnersByName.clear();
    }
    if (this.assigneeFilter === null) {
      this.assigneeFilterOwnerTargets = [];
    }
    this.filterAssigneeSearchQuery = '';
    this.filterAssigneeSearchOwners = [];
    this.filterAssigneeSearchOwnerTargets = [];
    this.lastFilterScopesSig = '';
    this.filterSheetOpen = false;
    this.notifyDetailVisibility();
    this.rebuildEntriesFromCache();
    this.syncViewState();
    const currentTargets = this.listTargets();
    const shouldReload =
      this.discardedListDuringFilterSheet ||
      (this.listStaleWhileDetailOpen &&
        (this.targetsSignature(currentTargets) !== this.lastTargetsSignature ||
          this.hasMissingCachedTarget() ||
          this.hasPrincipalLessSessionRefChanged(currentTargets)));
    this.discardedListDuringFilterSheet = false;
    if (this.selected === undefined) {
      this.listStaleWhileDetailOpen = false;
      if (shouldReload) {
        void this.loadList(false);
      }
    }
  }

  private applyFilterSheet(): void {
    if (this.filterAssigneeTimer !== -1) {
      clearTimeout(this.filterAssigneeTimer);
      this.filterAssigneeTimer = -1;
    }
    this.filterCandidatesSeq += 1;
    this.filterAssigneeSearchSeq += 1;
    this.filterCandidatesLoading = false;
    this.filterCandidatesError = '';
    this.filterCandidatesErrorOwners = [];
    this.filterAssigneeSearchQuery = '';
    this.filterAssigneeSearchOwners = [];
    this.filterAssigneeSearchOwnerTargets = [];
    this.saveViewName = '';
    this.saveViewNameOwnerTargets = [];
    this.filterBackup = undefined;
    this.discardedListDuringFilterSheet = false;
    this.filterNotice = '';
    this.lastFilterScopesSig = '';
    this.filterSheetOpen = false;
    const liveTargets = this.listTargets();
    if (liveTargets.length > 0) {
      this.panelSessionTargets = liveTargets;
    }
    if (
      this.query.length > 0 &&
      this.queryOwnerTargets.length > 0 &&
      !liveTargets.some((t: IssueListTarget) => this.targetMatchesOwnerList(t, this.queryOwnerTargets))
    ) {
      this.query = '';
      this.queryOwnerTargets = [];
    }
    if (
      this.requestedQuery.length > 0 &&
      this.submittedQueryOwnerTargets.length > 0 &&
      !liveTargets.some((t: IssueListTarget) => this.targetMatchesOwnerList(t, this.submittedQueryOwnerTargets))
    ) {
      this.requestedQuery = '';
      this.submittedQueryOwnerTargets = [];
    }
    if (this.labelFilters.length === 0) {
      this.labelOwnersByName.clear();
    }
    if (this.assigneeFilter === null) {
      this.assigneeFilterOwnerTargets = [];
    }
    this.cursorsByTarget.clear();
    this.hasMorePages = false;
    this.listStaleWhileDetailOpen = false;
    this.notifyDetailVisibility();
    this.syncViewState();
    void this.loadList(false);
  }

  private scopeMatchesAssigneeSearchOwners(
    scopeKey: string,
    localId: string,
    environmentId: string,
    generation: number,
    sessionRef: Object | undefined,
    allowedOwners?: IssueFilterScopeTarget[]
  ): boolean {
    const owners = allowedOwners !== undefined ? allowedOwners : this.filterAssigneeSearchOwners;
    if (owners.length === 0) return false;
    for (let i = 0; i < owners.length; i += 1) {
      const o = owners[i];
      if (
        o.scopeKey === scopeKey &&
        o.localId === localId &&
        o.environmentId === environmentId &&
        o.generation === generation &&
        this.sameSessionAccess(sessionRef, o.sessionSig, o.sessionRef, o.sessionPrincipal)
      ) {
        return true;
      }
    }
    return false;
  }

  private doesFilterAssigneeSearchOwnerMatch(currentScopes: IssueFilterScopeTarget[]): boolean {
    if (this.filterAssigneeSearchOwners.length === 0 && this.filterAssigneeSearchOwnerTargets.length === 0) {
      return false;
    }
    for (let i = 0; i < this.filterAssigneeSearchOwners.length; i += 1) {
      if (!this.isFilterScopeTargetStillValid(this.filterAssigneeSearchOwners[i])) {
        return false;
      }
    }
    for (let i = 0; i < this.filterAssigneeSearchOwnerTargets.length; i += 1) {
      if (!this.isListTargetOwnerStillValid(this.filterAssigneeSearchOwnerTargets[i])) {
        return false;
      }
    }
    if (currentScopes.length > 0 && this.filterAssigneeSearchOwners.length === 0) {
      return false;
    }
    if (this.filterAssigneeSearchOwners.length > 0) {
      for (let i = 0; i < currentScopes.length; i += 1) {
        const sc = currentScopes[i];
        if (!this.scopeMatchesAssigneeSearchOwners(sc.scopeKey, sc.localId, sc.environmentId, sc.generation, sc.sessionRef)) {
          return false;
        }
      }
    }
    if (this.filterAssigneeSearchOwnerTargets.length > 0) {
      for (let i = 0; i < currentScopes.length; i += 1) {
        const sc = currentScopes[i];
        let matched = false;
        for (let j = 0; j < this.filterAssigneeSearchOwnerTargets.length; j += 1) {
          const owner = this.filterAssigneeSearchOwnerTargets[j];
          if (
            owner.localId === sc.localId &&
            owner.client === sc.client &&
            owner.generation === sc.generation &&
            owner.environmentId === sc.environmentId &&
            this.sameSessionAccess(sc.sessionRef, owner.sessionSig, owner.sessionRef, owner.sessionPrincipal)
          ) {
            matched = true;
            break;
          }
        }
        if (!matched) {
          return false;
        }
      }
    }
    return true;
  }

  private async loadFilterCandidates(): Promise<void> {
    if (this.filterAssigneeTimer !== -1) {
      clearTimeout(this.filterAssigneeTimer);
      this.filterAssigneeTimer = -1;
    }
    const seq = ++this.filterCandidatesSeq;
    this.filterAssigneeSearchSeq += 1;
    const scopeTargets = this.activeFilterScopes();
    this.lastFilterScopesSig = this.activeFilterScopesSignature(scopeTargets);
    if (scopeTargets.length === 0) {
      if (this.hasFilterAssigneeSearchOwnerChanged()) {
        this.filterAssigneeSearchQuery = '';
        this.filterAssigneeSearchOwners = [];
        this.filterAssigneeSearchOwnerTargets = [];
      }
      this.rebuildMergedFilterCandidates();
      this.filterCandidatesLoading = false;
      this.filterCandidatesError = '';
      this.filterCandidatesErrorOwners = [];
      return;
    }
    this.filterCandidatesLoading = true;
    this.filterCandidatesError = '';
    this.filterCandidatesErrorOwners = [];
    try {
      const settled: (IssueFilterScopeSearchResult | undefined)[] = await Promise.all(
        scopeTargets.map(async (item: IssueFilterScopeTarget): Promise<IssueFilterScopeSearchResult | undefined> => {
          try {
            const c = await item.client.issueCandidates(item.scopeRef, undefined);
            if (!this.alive || seq !== this.filterCandidatesSeq || !this.isFilterScopeTargetStillValid(item)) {
              return undefined;
            }
            const fetched: IssueFilterScopeSearchResult = { item, candidates: c, errorMessage: '' };
            return fetched;
          } catch (err) {
            const errObj = err as Object;
            this.handleTargetRpcAccessError(
              item.localId,
              item.client,
              item.generation,
              errObj,
              item.clientEnvironmentId,
              item.sessionRef,
              item.sessionSig,
              item.sessionPrincipal
            );
            if (!this.alive || seq !== this.filterCandidatesSeq || !this.isFilterScopeTargetStillValid(item)) {
              return undefined;
            }
            const failed: IssueFilterScopeSearchResult = {
              item,
              candidates: undefined,
              errorMessage: issueErrorMessage(errObj, '加载筛选候选项失败')
            };
            return failed;
          }
        })
      );
      if (!this.alive || seq !== this.filterCandidatesSeq) return;
      const succeededKeys: Set<string> = new Set();
      const loadErrors: string[] = [];
      const failedOwners: IssueFilterScopeTarget[] = [];
      for (let i = 0; i < settled.length; i += 1) {
        const res = settled[i];
        if (res === undefined) continue;
        if (!this.isFilterScopeTargetStillValid(res.item)) continue;
        const item = res.item;
        if (res.candidates === undefined) {
          if (res.errorMessage.length > 0) {
            loadErrors.push(res.errorMessage);
            failedOwners.push(item);
          }
          continue;
        }
        succeededKeys.add(item.scopeKey);
        this.envFilterCandidates.set(item.scopeKey, {
          scopeKey: item.scopeKey,
          localId: item.localId,
          environmentId: item.environmentId,
          clientEnvironmentId: item.clientEnvironmentId,
          generation: item.generation,
          sessionSig: item.sessionSig,
          sessionRef: item.sessionRef,
          candidates: res.candidates
        });
      }
      for (let i = 0; i < scopeTargets.length; i += 1) {
        if (!succeededKeys.has(scopeTargets[i].scopeKey)) {
          this.envFilterCandidates.delete(scopeTargets[i].scopeKey);
        }
      }
      this.filterCandidatesError = loadErrors.length > 0 ? loadErrors[0] : '';
      this.filterCandidatesErrorOwners = loadErrors.length > 0 ? failedOwners : [];
      if (
        this.filterAssigneeSearchQuery.trim().length > 0 &&
        !this.doesFilterAssigneeSearchOwnerMatch(scopeTargets)
      ) {
        this.filterAssigneeSearchQuery = '';
        this.filterAssigneeSearchOwners = [];
        this.filterAssigneeSearchOwnerTargets = [];
      }
      this.rebuildMergedFilterCandidates();
      if (
        this.alive &&
        seq === this.filterCandidatesSeq &&
        this.filterSheetOpen &&
        succeededKeys.size > 0 &&
        this.filterAssigneeServerSearch &&
        this.filterAssigneeSearchQuery.trim().length > 0
      ) {
        if (!this.doesFilterAssigneeSearchOwnerMatch(scopeTargets)) {
          this.filterAssigneeSearchQuery = '';
          this.filterAssigneeSearchOwners = [];
          this.filterAssigneeSearchOwnerTargets = [];
          this.rebuildMergedFilterCandidates();
        } else {
          this.filteredFilterAssignees = [];
          await this.searchFilterAssignees(
            this.filterAssigneeSearchQuery,
            this.filterAssigneeSearchOwnerTargets.slice(),
            this.filterAssigneeSearchOwners.slice()
          );
          if (
            this.alive &&
            seq === this.filterCandidatesSeq &&
            this.filterCandidatesError.length === 0 &&
            loadErrors.length > 0
          ) {
            this.filterCandidatesError = loadErrors[0];
            this.filterCandidatesErrorOwners = failedOwners;
          }
        }
      }
    } catch (err) {
      if (this.alive && seq === this.filterCandidatesSeq) {
        this.filterCandidatesError = issueErrorMessage(err as Object, '加载筛选候选项失败');
        this.filterCandidatesErrorOwners = scopeTargets;
      }
    } finally {
      if (this.alive && seq === this.filterCandidatesSeq) {
        this.filterCandidatesLoading = false;
      }
    }
  }

  private scopeTargetMatchesOwnerTargets(sc: IssueFilterScopeTarget, owners: IssueListTarget[]): boolean {
    for (let i = 0; i < owners.length; i += 1) {
      const o = owners[i];
      if (
        o.localId === sc.localId &&
        o.environmentId === sc.environmentId &&
        o.client === sc.client &&
        o.generation === sc.generation &&
        this.sameSessionAccess(sc.sessionRef, o.sessionSig, o.sessionRef, o.sessionPrincipal)
      ) {
        return true;
      }
    }
    return false;
  }

  private async searchFilterAssignees(
    query: string,
    allowedOwnerTargets?: IssueListTarget[],
    allowedOwnerScopes?: IssueFilterScopeTarget[]
  ): Promise<void> {
    const seq = ++this.filterAssigneeSearchSeq;
    const baseCandSeq = this.filterCandidatesSeq;
    const allScopeTargets = this.activeFilterScopes();
    if (allScopeTargets.length === 0) {
      this.rebuildMergedFilterCandidates();
      this.filterCandidatesLoading = false;
      return;
    }
    const trimmed = query.trim();
    const enforceOwners =
      trimmed.length > 0 &&
      (allowedOwnerTargets !== undefined ||
        allowedOwnerScopes !== undefined ||
        this.filterAssigneeSearchOwnerTargets.length > 0 ||
        this.filterAssigneeSearchOwners.length > 0);
    const ownerList =
      allowedOwnerTargets !== undefined ? allowedOwnerTargets : this.filterAssigneeSearchOwnerTargets;
    const scopeOwnerList =
      allowedOwnerScopes !== undefined ? allowedOwnerScopes : this.filterAssigneeSearchOwners;
    const scopeTargets: IssueFilterScopeTarget[] = [];
    for (let i = 0; i < allScopeTargets.length; i += 1) {
      const item = allScopeTargets[i];
      const matchesTarget = ownerList.length === 0 || this.scopeTargetMatchesOwnerTargets(item, ownerList);
      const matchesScope = this.scopeMatchesAssigneeSearchOwners(
        item.scopeKey,
        item.localId,
        item.environmentId,
        item.generation,
        item.sessionRef,
        scopeOwnerList
      );
      if (!enforceOwners || (matchesTarget && matchesScope)) {
        scopeTargets.push(item);
      } else {
        const existing = this.envFilterCandidates.get(item.scopeKey);
        if (existing !== undefined) {
          this.envFilterCandidates.set(item.scopeKey, {
            scopeKey: existing.scopeKey,
            localId: existing.localId,
            environmentId: existing.environmentId,
            clientEnvironmentId: existing.clientEnvironmentId,
            generation: existing.generation,
            sessionSig: existing.sessionSig,
            sessionRef: existing.sessionRef,
            candidates: {
              labels: existing.candidates.labels,
              assignees: [],
              assigneeSearch: existing.candidates.assigneeSearch,
              truncated: existing.candidates.truncated
            }
          });
        }
      }
    }
    if (scopeTargets.length === 0) {
      this.rebuildMergedFilterCandidates();
      this.filterCandidatesLoading = false;
      return;
    }
    const queryArg: string | undefined = trimmed.length > 0 ? trimmed : undefined;
    this.filterCandidatesLoading = true;
    this.filterCandidatesError = '';
    this.filterCandidatesErrorOwners = [];
    this.filteredFilterAssignees = [];
    try {
      const settled: (IssueFilterScopeSearchResult | undefined)[] = await Promise.all(
        scopeTargets.map(async (item: IssueFilterScopeTarget): Promise<IssueFilterScopeSearchResult | undefined> => {
          try {
            const c = await item.client.issueCandidates(item.scopeRef, queryArg);
            if (
              !this.alive ||
              seq !== this.filterAssigneeSearchSeq ||
              baseCandSeq !== this.filterCandidatesSeq ||
              !this.isFilterScopeTargetStillValid(item)
            ) {
              return undefined;
            }
            const fetched: IssueFilterScopeSearchResult = { item, candidates: c, errorMessage: '' };
            return fetched;
          } catch (err) {
            const errObj = err as Object;
            this.handleTargetRpcAccessError(
              item.localId,
              item.client,
              item.generation,
              errObj,
              item.clientEnvironmentId,
              item.sessionRef,
              item.sessionSig,
              item.sessionPrincipal
            );
            if (
              !this.alive ||
              seq !== this.filterAssigneeSearchSeq ||
              baseCandSeq !== this.filterCandidatesSeq ||
              !this.isFilterScopeTargetStillValid(item)
            ) {
              return undefined;
            }
            const failed: IssueFilterScopeSearchResult = {
              item,
              candidates: undefined,
              errorMessage: issueErrorMessage(errObj, '搜索经办人失败')
            };
            return failed;
          }
        })
      );
      if (!this.alive || seq !== this.filterAssigneeSearchSeq || baseCandSeq !== this.filterCandidatesSeq) {
        return;
      }
      const searchErrors: string[] = [];
      const failedSearchOwners: IssueFilterScopeTarget[] = [];
      for (let i = 0; i < settled.length; i += 1) {
        const res = settled[i];
        if (res === undefined) continue;
        if (!this.isFilterScopeTargetStillValid(res.item)) continue;
        const item = res.item;
        const existing = this.envFilterCandidates.get(item.scopeKey);
        const existingMatches =
          existing !== undefined &&
          existing.environmentId === item.environmentId &&
          existing.clientEnvironmentId === item.clientEnvironmentId &&
          existing.generation === item.generation &&
          this.sameSessionAccess(item.sessionRef, existing.sessionSig, existing.sessionRef);
        if (res.candidates === undefined) {
          if (res.errorMessage.length > 0) {
            searchErrors.push(res.errorMessage);
            failedSearchOwners.push(item);
          }
          if (existingMatches && existing !== undefined) {
            const clearedAssignees: IssueCandidates = {
              labels: existing.candidates.labels,
              assignees: [],
              assigneeSearch: existing.candidates.assigneeSearch,
              truncated: existing.candidates.truncated
            };
            this.envFilterCandidates.set(item.scopeKey, {
              scopeKey: item.scopeKey,
              localId: item.localId,
              environmentId: item.environmentId,
              clientEnvironmentId: item.clientEnvironmentId,
              generation: item.generation,
              sessionSig: item.sessionSig,
              sessionRef: item.sessionRef,
              candidates: clearedAssignees
            });
          } else {
            this.envFilterCandidates.delete(item.scopeKey);
          }
          continue;
        }
        const preserveLabels = queryArg !== undefined && existingMatches;
        const nextCandidates: IssueCandidates = {
          labels: preserveLabels ? existing!.candidates.labels : res.candidates.labels,
          assignees: res.candidates.assignees,
          assigneeSearch: res.candidates.assigneeSearch,
          truncated: res.candidates.truncated
        };
        this.envFilterCandidates.set(item.scopeKey, {
          scopeKey: item.scopeKey,
          localId: item.localId,
          environmentId: item.environmentId,
          clientEnvironmentId: item.clientEnvironmentId,
          generation: item.generation,
          sessionSig: item.sessionSig,
          sessionRef: item.sessionRef,
          candidates: nextCandidates
        });
      }
      this.filterCandidatesError = searchErrors.length > 0 ? searchErrors[0] : '';
      this.filterCandidatesErrorOwners = searchErrors.length > 0 ? failedSearchOwners : [];
      this.rebuildMergedFilterCandidates();
    } catch (err) {
      if (this.alive && seq === this.filterAssigneeSearchSeq && baseCandSeq === this.filterCandidatesSeq) {
        this.filterCandidatesError = issueErrorMessage(err as Object, '搜索经办人失败');
        this.filterCandidatesErrorOwners = scopeTargets;
      }
    } finally {
      if (this.alive && seq === this.filterAssigneeSearchSeq && baseCandSeq === this.filterCandidatesSeq) {
        this.filterCandidatesLoading = false;
      }
    }
  }

  private onFilterAssigneeSearchChange(value: string): void {
    const trimmed = value.trim();
    if (
      trimmed.length > 0 &&
      this.filterAssigneeSearchQuery.trim().length > 0 &&
      this.hasFilterAssigneeSearchOwnerChanged()
    ) {
      if (this.filterAssigneeTimer !== -1) {
        clearTimeout(this.filterAssigneeTimer);
        this.filterAssigneeTimer = -1;
      }
      this.filterAssigneeSearchSeq += 1;
      this.filterAssigneeSearchQuery = '';
      this.filterAssigneeSearchOwners = [];
      this.filterAssigneeSearchOwnerTargets = [];
      this.filterCandidatesLoading = false;
      this.pruneUnauthorizedCaches();
      this.rebuildEntriesFromCache();
      this.rebuildMergedFilterCandidates();
      this.syncViewState();
      return;
    }
    const hadPreviousQuery = this.filterAssigneeSearchQuery.trim().length > 0;
    if (trimmed.length === 0) {
      this.filterAssigneeSearchQuery = value;
      this.filterAssigneeSearchOwners = [];
      this.filterAssigneeSearchOwnerTargets = [];
      this.pruneUnauthorizedCaches();
    } else if (!hadPreviousQuery) {
      this.pruneUnauthorizedCaches();
      this.filterAssigneeSearchQuery = value;
      this.filterAssigneeSearchOwners = this.activeFilterScopes();
      const liveTargets = this.listTargets();
      if (liveTargets.length > 0) {
        this.panelSessionTargets = liveTargets;
      }
      this.filterAssigneeSearchOwnerTargets = liveTargets;
    } else {
      this.filterAssigneeSearchQuery = value;
      const currentScopes = this.activeFilterScopes();
      const liveTargets = this.listTargets();
      const narrowedTargets: IssueListTarget[] = [];
      for (let i = 0; i < this.filterAssigneeSearchOwnerTargets.length; i += 1) {
        if (this.targetMatchesOwnerList(this.filterAssigneeSearchOwnerTargets[i], liveTargets)) {
          narrowedTargets.push(this.filterAssigneeSearchOwnerTargets[i]);
        }
      }
      this.filterAssigneeSearchOwnerTargets = narrowedTargets;
      const narrowedScopes: IssueFilterScopeTarget[] = [];
      for (let i = 0; i < this.filterAssigneeSearchOwners.length; i += 1) {
        const prev = this.filterAssigneeSearchOwners[i];
        const stillSelected = currentScopes.some((sc: IssueFilterScopeTarget) =>
          sc.scopeKey === prev.scopeKey &&
          sc.localId === prev.localId &&
          sc.environmentId === prev.environmentId &&
          sc.generation === prev.generation &&
          this.sameSessionAccess(sc.sessionRef, prev.sessionSig, prev.sessionRef, prev.sessionPrincipal)
        );
        if (stillSelected) {
          narrowedScopes.push(prev);
        }
      }
      this.filterAssigneeSearchOwners = narrowedScopes;
    }
    if (this.filterAssigneeServerSearch) {
      this.filterAssigneeSearchSeq += 1;
      if (this.filterAssigneeTimer !== -1) {
        clearTimeout(this.filterAssigneeTimer);
        this.filterAssigneeTimer = -1;
      }
      this.filteredFilterAssignees = [];
      this.filterCandidatesError = '';
      this.filterCandidatesErrorOwners = [];
      const capturedOwnerTargets: IssueListTarget[] | undefined =
        trimmed.length > 0 ? this.filterAssigneeSearchOwnerTargets.slice() : undefined;
      const capturedOwnerScopes: IssueFilterScopeTarget[] | undefined =
        trimmed.length > 0 ? this.filterAssigneeSearchOwners.slice() : undefined;
      const allTimerScopes = this.activeFilterScopes();
      const timerScopes: IssueFilterScopeTarget[] = [];
      for (let i = 0; i < allTimerScopes.length; i += 1) {
        const sc = allTimerScopes[i];
        const targetOk =
          capturedOwnerTargets === undefined ||
          this.scopeTargetMatchesOwnerTargets(sc, capturedOwnerTargets);
        const scopeOk =
          capturedOwnerScopes === undefined ||
          this.scopeMatchesAssigneeSearchOwners(
            sc.scopeKey,
            sc.localId,
            sc.environmentId,
            sc.generation,
            sc.sessionRef,
            capturedOwnerScopes
          );
        if (targetOk && scopeOk) {
          timerScopes.push(sc);
        }
      }
      if (timerScopes.length === 0) {
        this.filterCandidatesLoading = false;
        return;
      }
      const timerScopeSig = this.activeFilterScopesSignature(timerScopes);
      this.filterCandidatesLoading = true;
      const captured = value;
      const pendingSeq = this.filterAssigneeSearchSeq;
      const baseCandSeq = this.filterCandidatesSeq;
      this.filterAssigneeTimer = setTimeout(() => {
        this.filterAssigneeTimer = -1;
        const currentAllowedScopes: IssueFilterScopeTarget[] = [];
        const liveScopes = this.activeFilterScopes();
        for (let i = 0; i < liveScopes.length; i += 1) {
          const sc = liveScopes[i];
          const targetOk =
            capturedOwnerTargets === undefined ||
            this.scopeTargetMatchesOwnerTargets(sc, capturedOwnerTargets);
          const scopeOk =
            capturedOwnerScopes === undefined ||
            this.scopeMatchesAssigneeSearchOwners(
              sc.scopeKey,
              sc.localId,
              sc.environmentId,
              sc.generation,
              sc.sessionRef,
              capturedOwnerScopes
            );
          if (targetOk && scopeOk) {
            currentAllowedScopes.push(sc);
          }
        }
        if (
          !this.alive ||
          !this.filterSheetOpen ||
          pendingSeq !== this.filterAssigneeSearchSeq ||
          baseCandSeq !== this.filterCandidatesSeq ||
          this.activeFilterScopesSignature(currentAllowedScopes) !== timerScopeSig
        ) {
          if (this.alive && pendingSeq === this.filterAssigneeSearchSeq && baseCandSeq === this.filterCandidatesSeq) {
            this.filterCandidatesLoading = false;
          }
          return;
        }
        for (let i = 0; i < timerScopes.length; i += 1) {
          if (!this.isFilterScopeTargetStillValid(timerScopes[i])) {
            this.filterCandidatesLoading = false;
            return;
          }
        }
        void this.searchFilterAssignees(captured, capturedOwnerTargets, capturedOwnerScopes);
      }, 300) as number;
      return;
    }
    this.rebuildFilterAssigneeRows();
  }

  private rebuildFilterAssigneeRows(): void {
    let hasUnauthorized = false;
    this.envFilterCandidates.forEach((cached: IssueEnvFilterCandidatesCache) => {
      if (
        !this.isEnvCacheAuthorized(
          cached.localId,
          undefined,
          cached.environmentId,
          cached.clientEnvironmentId,
          cached.generation,
          cached.sessionSig,
          cached.sessionRef
        )
      ) {
        hasUnauthorized = true;
      }
    });
    if (hasUnauthorized) {
      this.rebuildMergedFilterCandidates();
      return;
    }
    if (this.filterAssigneeServerSearch && this.filterAssigneeTimer !== -1) {
      this.filteredFilterAssignees = [];
      return;
    }
    const needle = this.filterAssigneeSearchQuery.trim().toLowerCase();
    if (this.filterAssigneeServerSearch || needle.length === 0) {
      this.filteredFilterAssignees = this.filterCandidateAssignees.slice();
      return;
    }
    const out: IssueAssigneeCandidate[] = [];
    for (let i = 0; i < this.filterCandidateAssignees.length; i += 1) {
      const a = this.filterCandidateAssignees[i];
      if (
        a.login.toLowerCase().includes(needle) ||
        (a.name !== null && a.name.toLowerCase().includes(needle))
      ) {
        out.push(a);
      }
    }
    this.filteredFilterAssignees = out;
  }

  private toggleFilterLabel(name: string): void {
    const idx = this.labelFilters.indexOf(name);
    if (idx >= 0) {
      this.labelFilters = this.labelFilters.filter((item: string) => item !== name);
      this.labelOwnersByName.delete(name);
      this.syncViewState();
      return;
    }
    if (this.labelFilters.length >= ISSUE_LIST_MAX_LABELS) {
      return;
    }
    const recordedOwners = this.filterCandidateLabelOwners.get(name);
    if (recordedOwners !== undefined) {
      const validOwners: IssueListTarget[] = [];
      for (let i = 0; i < recordedOwners.length; i += 1) {
        if (this.isListTargetOwnerStillValid(recordedOwners[i])) {
          validOwners.push(recordedOwners[i]);
        }
      }
      if (validOwners.length === 0) {
        this.pruneUnauthorizedCaches();
        this.rebuildEntriesFromCache();
        this.syncViewState();
        return;
      }
      this.labelFilters = this.labelFilters.concat([name]);
      this.labelOwnersByName.set(name, validOwners);
      this.syncViewState();
      return;
    }
    if (
      this.pruneUnauthorizedCaches() ||
      this.filterCandidatesPurgedSinceOpen ||
      this.filterCandidateLabelOwners.size > 0
    ) {
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    const liveTargets = this.listTargets();
    if (liveTargets.length > 0) {
      this.panelSessionTargets = liveTargets;
    }
    this.labelFilters = this.labelFilters.concat([name]);
    this.labelOwnersByName.set(name, liveTargets);
    this.syncViewState();
  }

  private pickFilterAssignee(actor: IssueAssigneeCandidate | null): void {
    if (actor === null) {
      this.assigneeFilter = null;
      this.assigneeFilterOwnerTargets = [];
      this.syncViewState();
      return;
    }
    const recordedOwners = this.filterCandidateAssigneeOwners.get(actor.login.toLowerCase());
    if (recordedOwners !== undefined) {
      const validOwners: IssueListTarget[] = [];
      for (let i = 0; i < recordedOwners.length; i += 1) {
        if (this.isListTargetOwnerStillValid(recordedOwners[i])) {
          validOwners.push(recordedOwners[i]);
        }
      }
      if (validOwners.length === 0) {
        this.pruneUnauthorizedCaches();
        this.rebuildEntriesFromCache();
        this.syncViewState();
        return;
      }
      this.assigneeFilter = { login: actor.login, name: actor.name };
      this.assigneeFilterOwnerTargets = validOwners;
      this.syncViewState();
      return;
    }
    if (
      this.pruneUnauthorizedCaches() ||
      this.filterCandidatesPurgedSinceOpen ||
      this.filterCandidateAssigneeOwners.size > 0
    ) {
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    const liveTargets = this.listTargets();
    if (liveTargets.length > 0) {
      this.panelSessionTargets = liveTargets;
    }
    this.assigneeFilter = { login: actor.login, name: actor.name };
    this.assigneeFilterOwnerTargets = liveTargets;
    this.syncViewState();
  }

  private resetAllFilters(): void {
    this.selectedEnvLocalId = '';
    this.selectedProjectKey = '';
    this.stateFilter = 'open';
    this.involvementFilter = 'all';
    this.sortOrder = 'updated';
    this.labelFilters = [];
    this.labelOwnersByName.clear();
    this.assigneeFilter = null;
    this.assigneeFilterOwnerTargets = [];
    this.saveViewName = '';
    this.saveViewNameOwnerTargets = [];
    this.activeSavedViewId = '';
    this.syncViewState();
  }

  private serializeSavedViewOwners(targets: IssueListTarget[]): IssueSavedViewOwner[] {
    const out: IssueSavedViewOwner[] = [];
    const seen: Set<string> = new Set();
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      const envId = (t.environmentId || t.clientEnvironmentId || '').trim();
      const principal = (t.sessionPrincipal || '').trim();
      const localId = (t.localId || '').trim();
      if (
        envId.length === 0 ||
        principal.length === 0 ||
        localId.length > 512 ||
        envId.length > 512 ||
        principal.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(localId) ||
        /[\u0000-\u001f\u007f]/.test(envId) ||
        /[\u0000-\u001f\u007f]/.test(principal)
      ) {
        continue;
      }
      const key = t.localId + '\u0000' + envId + '\u0000' + principal;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        localId: t.localId,
        environmentId: envId,
        principal
      });
    }
    return out;
  }

  private savedViewOwnerMatchesTarget(owner: IssueSavedViewOwner, target: IssueListTarget): boolean {
    const targetEnvId = (target.environmentId || target.clientEnvironmentId || '').trim();
    return (
      owner.principal.length > 0 &&
      owner.environmentId.length > 0 &&
      owner.localId === target.localId &&
      owner.environmentId === targetEnvId &&
      owner.principal === target.sessionPrincipal
    );
  }

  private resolveLiveTargetsForSavedViewOwners(
    owners: IssueSavedViewOwner[] | undefined,
    liveTargets: IssueListTarget[]
  ): IssueListTarget[] {
    if (owners === undefined || owners.length === 0 || liveTargets.length === 0) {
      return [];
    }
    const matched: IssueListTarget[] = [];
    for (let i = 0; i < liveTargets.length; i += 1) {
      const lt = liveTargets[i];
      for (let j = 0; j < owners.length; j += 1) {
        if (this.savedViewOwnerMatchesTarget(owners[j], lt)) {
          matched.push(lt);
          break;
        }
      }
    }
    return matched;
  }

  private savedViewHasSensitiveFields(view: IssueSavedView): boolean {
    return (
      view.query.trim().length > 0 ||
      view.labels.length > 0 ||
      view.assignee !== null
    );
  }

  private savedViewOwnerListMatchesTargets(
    owners: IssueSavedViewOwner[],
    liveTargets: IssueListTarget[]
  ): boolean {
    if (owners.length === 0 || liveTargets.length === 0) return false;
    let matchedAny = false;
    for (let i = 0; i < owners.length; i += 1) {
      const owner = owners[i];
      for (let j = 0; j < liveTargets.length; j += 1) {
        const lt = liveTargets[j];
        const targetEnvId = (lt.environmentId || lt.clientEnvironmentId || '').trim();
        const sameSlot = owner.localId.length > 0
          ? owner.localId === lt.localId
          : (owner.environmentId.length > 0 && owner.environmentId === targetEnvId);
        if (this.savedViewOwnerMatchesTarget(owner, lt)) {
          matchedAny = true;
        } else if (sameSlot) {
          return false;
        }
      }
    }
    return matchedAny;
  }

  private isInaccessibleLegacySavedView(view: IssueSavedView): boolean {
    const hasOwners = view.owners !== undefined && view.owners.length > 0;
    const hasNameOwners = view.nameOwners !== undefined && view.nameOwners.length > 0;
    if (!isSystemGeneratedSavedViewName(view.name) && !hasNameOwners) {
      return true;
    }
    if (hasOwners || hasNameOwners) return false;
    return this.savedViewHasSensitiveFields(view);
  }

  private ownerListRetiredOnLiveSlots(
    owners: IssueSavedViewOwner[] | undefined,
    liveTargets: IssueListTarget[]
  ): boolean {
    if (owners === undefined || owners.length === 0 || liveTargets.length === 0) return false;
    for (let i = 0; i < owners.length; i += 1) {
      const owner = owners[i];
      let matchedSlot = false;
      for (let j = 0; j < liveTargets.length; j += 1) {
        const lt = liveTargets[j];
        const targetEnvId = (lt.environmentId || lt.clientEnvironmentId || '').trim();
        const sameSlot =
          owner.localId.length > 0 &&
          owner.localId === lt.localId &&
          (owner.environmentId.length === 0 || owner.environmentId === targetEnvId);
        if (this.savedViewOwnerMatchesTarget(owner, lt)) {
          return false;
        }
        if (sameSlot && lt.sessionPrincipal.length > 0) {
          matchedSlot = true;
        }
      }
      if (!matchedSlot) {
        return false;
      }
    }
    return true;
  }

  private isPrunableInaccessibleSavedView(view: IssueSavedView, liveTargets: IssueListTarget[]): boolean {
    if (this.isInaccessibleLegacySavedView(view)) {
      return true;
    }
    if (this.isSavedViewVisibleForTargets(view, liveTargets)) {
      return false;
    }
    const primaryOwners =
      view.nameOwners !== undefined && view.nameOwners.length > 0 ? view.nameOwners : view.owners;
    return this.ownerListRetiredOnLiveSlots(primaryOwners, liveTargets);
  }

  private isSavedViewVisibleForTargets(view: IssueSavedView, liveTargets: IssueListTarget[]): boolean {
    const viewOwners = view.owners;
    const nameOwners = view.nameOwners;
    const hasViewOwners = viewOwners !== undefined && viewOwners.length > 0;
    const hasNameOwners = nameOwners !== undefined && nameOwners.length > 0;
    if (!isSystemGeneratedSavedViewName(view.name) && !hasNameOwners) {
      return false;
    }
    if (hasViewOwners && !this.savedViewOwnerListMatchesTargets(viewOwners, liveTargets)) {
      return false;
    }
    if (hasNameOwners && !this.savedViewOwnerListMatchesTargets(nameOwners, liveTargets)) {
      return false;
    }
    if (hasViewOwners || hasNameOwners) {
      return true;
    }
    if (this.savedViewHasSensitiveFields(view)) {
      return false;
    }
    return true;
  }

  private selectFilterEnvironment(localId: string): void {
    if (this.pruneUnauthorizedCaches()) {
      this.rebuildEntriesFromCache();
    }
    if (this.selectedEnvLocalId !== localId) {
      this.saveViewName = '';
      this.saveViewNameOwnerTargets = [];
    }
    this.selectedEnvLocalId = localId;
    if (localId.length > 0) {
      const chosenProj = this.selectedProjectChoice();
      if (chosenProj !== undefined && chosenProj.localId !== localId) {
        this.selectedProjectKey = '';
      }
    }
    this.syncViewState();
    this.rebuildMergedFilterCandidates();
    void this.loadFilterCandidates();
  }

  private selectFilterProject(projectKey: string, choiceLocalId?: string): void {
    if (this.pruneUnauthorizedCaches()) {
      this.rebuildEntriesFromCache();
    }
    const envWillChange =
      projectKey.length > 0 &&
      choiceLocalId !== undefined &&
      this.selectedEnvLocalId.length > 0 &&
      this.selectedEnvLocalId !== choiceLocalId;
    if (this.selectedProjectKey !== projectKey || envWillChange) {
      this.saveViewName = '';
      this.saveViewNameOwnerTargets = [];
    }
    this.selectedProjectKey = projectKey;
    if (envWillChange && choiceLocalId !== undefined) {
      this.selectedEnvLocalId = choiceLocalId;
    }
    this.syncViewState();
    this.rebuildMergedFilterCandidates();
    void this.loadFilterCandidates();
  }

  private applySavedView(view: IssueSavedView): void {
    const purgedBeforeApply = this.pruneUnauthorizedCaches();
    const liveTargets = this.listTargets(false);
    if (!this.isSavedViewVisibleForTargets(view, liveTargets)) {
      this.pruneInvalidOwnedFilterState();
      if (purgedBeforeApply) {
        this.listStaleWhileDetailOpen = true;
      }
      this.rebuildEntriesFromCache();
      this.syncViewState();
      return;
    }
    if (this.filterAssigneeTimer !== -1) {
      clearTimeout(this.filterAssigneeTimer);
      this.filterAssigneeTimer = -1;
    }
    this.filterCandidatesSeq += 1;
    this.filterAssigneeSearchSeq += 1;
    this.filterCandidatesLoading = false;
    this.filterCandidatesError = '';
    this.filterCandidatesErrorOwners = [];
    this.filterAssigneeSearchQuery = '';
    this.filterAssigneeSearchOwners = [];
    this.filterAssigneeSearchOwnerTargets = [];
    this.saveViewName = '';
    this.saveViewNameOwnerTargets = [];
    this.lastFilterScopesSig = '';
    if (liveTargets.length > 0) {
      this.panelSessionTargets = liveTargets;
    }
    this.stateFilter = view.state;
    this.involvementFilter = view.involvement;
    this.sortOrder = view.sort;

    const trimmedQuery = view.query.trim();
    const matchedQueryOwners = trimmedQuery.length > 0
      ? this.resolveLiveTargetsForSavedViewOwners(
          view.queryOwners !== undefined && view.queryOwners.length > 0 ? view.queryOwners : view.owners,
          liveTargets
        )
      : [];
    if (trimmedQuery.length > 0 && matchedQueryOwners.length > 0) {
      this.query = view.query;
      this.requestedQuery = view.query;
      this.queryOwnerTargets = matchedQueryOwners;
      this.submittedQueryOwnerTargets = matchedQueryOwners.slice();
    } else {
      this.query = '';
      this.requestedQuery = '';
      this.queryOwnerTargets = [];
      this.submittedQueryOwnerTargets = [];
    }

    const nextLabels: string[] = [];
    this.labelOwnersByName.clear();
    for (let i = 0; i < view.labels.length; i += 1) {
      const lbl = view.labels[i];
      const explicitLabelOwners = findIssueSavedViewLabelOwners(view.labelOwners, lbl);
      const fieldOwners =
        explicitLabelOwners !== undefined && explicitLabelOwners.length > 0
          ? explicitLabelOwners
          : view.owners;
      const matchedLabelOwners = this.resolveLiveTargetsForSavedViewOwners(fieldOwners, liveTargets);
      if (matchedLabelOwners.length > 0) {
        nextLabels.push(lbl);
        this.labelOwnersByName.set(lbl, matchedLabelOwners);
      }
    }
    this.labelFilters = nextLabels;

    const matchedAssigneeOwners = view.assignee !== null
      ? this.resolveLiveTargetsForSavedViewOwners(
          view.assigneeOwners !== undefined && view.assigneeOwners.length > 0 ? view.assigneeOwners : view.owners,
          liveTargets
        )
      : [];
    if (view.assignee !== null && matchedAssigneeOwners.length > 0) {
      this.assigneeFilter = { login: view.assignee.login, name: view.assignee.name };
      this.assigneeFilterOwnerTargets = matchedAssigneeOwners;
    } else {
      this.assigneeFilter = null;
      this.assigneeFilterOwnerTargets = [];
    }

    this.activeSavedViewId = view.id;
    this.filterBackup = undefined;
    this.discardedListDuringFilterSheet = false;
    this.filterNotice = '';
    this.filterSheetOpen = false;
    this.cursorsByTarget.clear();
    this.hasMorePages = false;
    this.listStaleWhileDetailOpen = false;
    this.notifyDetailVisibility();
    this.syncViewState();
    void this.loadList(false);
  }

  private async saveCurrentAsView(updateExistingId?: string): Promise<void> {
    const liveTargets = this.listTargets(false);
    const hasLiveTargets = liveTargets.length > 0;
    const hasRecordedOwners = this.hasRecordedFilterOwners();
    if (hasLiveTargets || hasRecordedOwners) {
      const purgedBeforeSave = this.pruneUnauthorizedCaches();
      if (purgedBeforeSave || this.pruneInvalidOwnedFilterState()) {
        this.rebuildEntriesFromCache();
        this.syncViewState();
        return;
      }
    }
    const freshLiveTargets = this.listTargets(false);
    const existing = updateExistingId !== undefined
      ? this.savedViews.find(
          (v: IssueSavedView) =>
            v.id === updateExistingId && this.isSavedViewVisibleForTargets(v, freshLiveTargets)
        )
      : undefined;
    if (updateExistingId !== undefined && existing === undefined) {
      this.syncViewState();
      return;
    }
    const trimmedQuery = this.query.trim();
    const customName = this.saveViewName.trim();
    const hasSensitive =
      trimmedQuery.length > 0 ||
      this.labelFilters.length > 0 ||
      this.assigneeFilter !== null;
    const serializedNameOwners: IssueSavedViewOwner[] = customName.length > 0
      ? this.serializeSavedViewOwners(this.saveViewNameOwnerTargets)
      : (existing !== undefined && existing.nameOwners !== undefined && existing.nameOwners.length > 0
          ? existing.nameOwners.slice()
          : []);
    const serializedViewOwners = serializedNameOwners.length > 0
      ? serializedNameOwners.slice()
      : this.serializeSavedViewOwners(freshLiveTargets);
    const serializedQueryOwners = trimmedQuery.length > 0
      ? this.serializeSavedViewOwners(this.queryOwnerTargets)
      : [];
    const serializedLabelOwners: IssueSavedViewLabelOwnerEntry[] = [];
    let labelOwnerCount = 0;
    let missingLabelOwner = false;
    for (let i = 0; i < this.labelFilters.length; i += 1) {
      const lbl = this.labelFilters[i];
      const lblOwners = this.serializeSavedViewOwners(this.labelOwnersByName.get(lbl) ?? []);
      if (lblOwners.length === 0) {
        missingLabelOwner = true;
      } else {
        serializedLabelOwners.push({ label: lbl, owners: lblOwners });
        labelOwnerCount += 1;
      }
    }
    const serializedAssigneeOwners = this.assigneeFilter !== null
      ? this.serializeSavedViewOwners(this.assigneeFilterOwnerTargets)
      : [];
    if (
      (customName.length > 0 && serializedNameOwners.length === 0) ||
      (hasSensitive && (
        (trimmedQuery.length > 0 && serializedQueryOwners.length === 0) ||
        missingLabelOwner ||
        (this.assigneeFilter !== null && serializedAssigneeOwners.length === 0)
      )) ||
      (freshLiveTargets.length > 0 && serializedViewOwners.length === 0 && (hasSensitive || customName.length > 0))
    ) {
      const msg = customName.length > 0 && serializedNameOwners.length === 0
        ? '当前会话缺少可验证账号身份，无法保存自定义名称视图'
        : '当前会话缺少可验证账号身份，无法保存含敏感筛选条件的视图';
      this.filterNotice = msg;
      this.onStatus(msg);
      return;
    }
    const visibleCount = this.savedViewChips.length;
    const suggested = this.involvementFilter === 'assigned'
      ? '指派给我的议题'
      : this.involvementFilter === 'authored'
        ? '我创建的议题'
        : '视图 ' + String(visibleCount + 1);
    const rawName = existing !== undefined
      ? (customName || existing.name)
      : (customName || suggested);
    const view: IssueSavedView = {
      id: existing !== undefined ? existing.id : 'iv_' + Date.now().toString(36) + '_' + String(this.savedViews.length),
      name: rawName.slice(0, ISSUE_SAVED_VIEW_MAX_NAME),
      query: trimmedQuery,
      state: this.stateFilter,
      involvement: this.involvementFilter,
      sort: this.sortOrder,
      labels: this.labelFilters.slice(),
      assignee: this.assigneeFilter !== null
        ? { login: this.assigneeFilter.login, name: this.assigneeFilter.name }
        : null
    };
    if (serializedViewOwners.length > 0) {
      view.owners = serializedViewOwners;
    }
    if (serializedNameOwners.length > 0) {
      view.nameOwners = serializedNameOwners;
    }
    if (serializedQueryOwners.length > 0) {
      view.queryOwners = serializedQueryOwners;
    }
    if (labelOwnerCount > 0) {
      view.labelOwners = serializedLabelOwners;
    }
    if (serializedAssigneeOwners.length > 0) {
      view.assigneeOwners = serializedAssigneeOwners;
    }
    const prevActiveSavedViewId = this.activeSavedViewId;
    this.filterNotice = '';
    try {
      const updated = await saveIssueSavedView(view);
      if (!this.alive) return;
      this.savedViews = updated;
      this.activeSavedViewId = view.id;
      this.saveViewName = '';
      this.saveViewNameOwnerTargets = [];
      this.filterNotice = '';
      this.syncViewState();
      this.onStatus(existing !== undefined ? '已更新视图' : '已保存视图');
    } catch (err) {
      if (!this.alive) return;
      this.activeSavedViewId = prevActiveSavedViewId;
      const errObj = err as Object;
      const directMsg = err instanceof Error ? err.message.trim() : '';
      const msg = directMsg.length > 0 ? directMsg : (issueErrorMessage(errObj, '保存视图失败') || '保存视图失败');
      this.filterNotice = msg;
      this.onStatus(msg);
    }
  }

  private async clearHiddenLegacySavedViews(): Promise<void> {
    const liveTargets = this.listTargets(false);
    let prunableCount = 0;
    for (let i = 0; i < this.savedViews.length; i += 1) {
      if (this.isPrunableInaccessibleSavedView(this.savedViews[i], liveTargets)) {
        prunableCount += 1;
      }
    }
    if (prunableCount === 0) {
      this.syncViewState();
      return;
    }
    try {
      this.savedViews = await pruneIssueSavedViews(
        (v: IssueSavedView) => !this.isPrunableInaccessibleSavedView(v, liveTargets)
      );
      this.filterNotice = '';
      this.syncViewState();
      this.onStatus('已清理 ' + String(prunableCount) + ' 个不可访问旧视图');
    } catch (err) {
      const errObj = err as Object;
      const directMsg = err instanceof Error ? err.message.trim() : '';
      const msg = directMsg.length > 0 ? directMsg : issueErrorMessage(errObj, '清理旧版视图失败');
      this.filterNotice = msg;
      this.onStatus('清理旧版视图失败：' + msg);
    }
  }

  private async removeSavedView(id: string): Promise<void> {
    const liveTargets = this.listTargets(false);
    const targetView = this.savedViews.find((v: IssueSavedView) => v.id === id);
    if (targetView !== undefined && !this.isSavedViewVisibleForTargets(targetView, liveTargets)) {
      this.syncViewState();
      return;
    }
    try {
      this.savedViews = await deleteIssueSavedView(id);
      if (this.activeSavedViewId === id) {
        this.activeSavedViewId = '';
      }
      this.filterNotice = '';
      this.syncViewState();
      this.onStatus('已删除筛选视图');
    } catch (err) {
      const errObj = err as Object;
      const directMsg = err instanceof Error ? err.message.trim() : '';
      const msg = directMsg.length > 0 ? directMsg : issueErrorMessage(errObj, '删除视图失败');
      this.filterNotice = msg;
      this.onStatus('删除视图失败：' + msg);
    }
  }

  private pickDefaultCreateScopeOption(options: IssueCreateScopeOption[]): IssueCreateScopeOption {
    if (this.projectId.length > 0) {
      const matchProject = options.find((o: IssueCreateScopeOption) =>
        o.projectId === this.projectId && (!this.activeLocalId || o.localId === this.activeLocalId)
      );
      if (matchProject !== undefined) return matchProject;
    }
    const choice = this.selectedProjectChoice();
    if (choice !== undefined) {
      const matchChoice = options.find((o: IssueCreateScopeOption) =>
        o.localId === choice.localId && o.projectId === choice.projectId
      );
      if (matchChoice !== undefined) return matchChoice;
    }
    const envEntry = this.selectedEnvironmentEntry();
    if (envEntry !== undefined) {
      const matchEnv = options.find((o: IssueCreateScopeOption) => o.localId === envEntry.localId);
      if (matchEnv !== undefined) return matchEnv;
    }
    if (this.activeLocalId.length > 0) {
      const matchActive = options.find((o: IssueCreateScopeOption) => o.localId === this.activeLocalId);
      if (matchActive !== undefined) return matchActive;
    }
    return options[0];
  }

  private hasCreateDraft(): boolean {
    return (
      this.createTitle.length > 0 ||
      this.createBody.length > 0 ||
      this.createSelectedLabels.length > 0 ||
      this.createSelectedAssignees.length > 0 ||
      this.createSelectedTemplateKey.length > 0
    );
  }

  private clearCreateAuthor(): void {
    this.createAuthorLocalId = '';
    this.createAuthorEnvId = '';
    this.createAuthorGen = -1;
    this.createAuthorSessionRef = undefined;
    this.createAuthorSessionSig = '';
    this.createAuthorPrincipalKey = '';
  }

  private clearCreateDraftFields(): void {
    if (this.createAssigneeTimer !== -1) {
      clearTimeout(this.createAssigneeTimer);
      this.createAssigneeTimer = -1;
    }
    this.createSubmitSeq += 1;
    this.createSubmitting = false;
    this.createTitle = '';
    this.createBody = '';
    this.createSelectedLabels = [];
    this.createSelectedAssignees = [];
    this.createSelectedTemplateKey = '';
    this.createSelectedTemplateTargetKey = '';
    this.createCandidateLabels = [];
    this.createCandidateAssignees = [];
    this.createKnownAssignees.clear();
    this.filteredCreateAssignees = [];
    this.createAssigneeSearchQuery = '';
    this.createAssigneeServerSearch = false;
    this.createTemplates = [];
    this.createExternalTemplates = [];
    this.createBlankIssuesEnabled = true;
    this.createTemplatesLoaded = false;
    this.createTemplatesLoading = false;
    this.createCandidatesLoading = false;
    this.createTemplatesError = '';
    this.createError = '';
    this.createMetaLoadedKey = '';
    this.createMetaLoadedGen = -1;
    this.createMetaLoadedSessionSig = '';
    this.createMetaLoadedSessionRef = undefined;
    this.createMetaInFlightKey = '';
    this.createMetaInFlightGen = -1;
    this.createMetaInFlightSessionSig = '';
    this.createMetaInFlightSessionRef = undefined;
    this.createMetaAttemptedKey = '';
    this.createMetaAttemptedGen = -1;
    this.createMetaAttemptedSessionSig = '';
    this.createMetaAttemptedSessionRef = undefined;
    this.createMetaSeq += 1;
    this.createCandSeq += 1;
  }

  private clearCreatePinnedTarget(): void {
    this.createSelectedScopeKey = '';
    this.createPinnedTarget = undefined;
    this.createPinnedTargetLabel = '';
    this.createTargetReadable = false;
  }

  private canReadPinnedCreateTarget(): boolean {
    const localId = this.createPinnedTarget !== undefined
      ? this.createPinnedTarget.localId
      : this.createAuthorLocalId;
    const expectedEnv = this.createPinnedTarget !== undefined
      ? this.createPinnedTarget.environmentId
      : this.createAuthorEnvId;
    if (localId.length === 0 && expectedEnv.length === 0) {
      return false;
    }
    const conn = this.resolveClient(localId);
    if (
      conn === undefined ||
      conn.ready !== true ||
      conn.supportsIssues() !== true ||
      conn.canScope('orchestration:read') !== true
    ) {
      return false;
    }
    const liveEnv = this.clientEnvironmentId(conn);
    if (expectedEnv.length > 0 && liveEnv.length > 0 && liveEnv !== expectedEnv) {
      return false;
    }
    return true;
  }

  private clearCreateReadMetadata(): void {
    if (this.createAssigneeTimer !== -1) {
      clearTimeout(this.createAssigneeTimer);
      this.createAssigneeTimer = -1;
    }
    this.createMetaSeq += 1;
    this.createCandSeq += 1;
    this.createTemplatesLoading = false;
    this.createCandidatesLoading = false;
    this.createTemplatesLoaded = false;
    this.createTemplatesError = '';
    this.createError = '';
    this.createPinnedTargetLabel = '';
    this.createTargetReadable = false;
    this.createTemplates = [];
    this.createExternalTemplates = [];
    this.createBlankIssuesEnabled = true;
    this.createSelectedTemplateKey = '';
    this.createSelectedTemplateTargetKey = '';
    this.createCandidateLabels = [];
    this.createCandidateAssignees = [];
    this.filteredCreateAssignees = [];
    this.createKnownAssignees.clear();
    this.createAssigneeServerSearch = false;
    this.createAssigneeSearchQuery = '';
    this.createMetaLoadedKey = '';
    this.createMetaLoadedGen = -1;
    this.createMetaLoadedSessionSig = '';
    this.createMetaLoadedSessionRef = undefined;
    this.createMetaInFlightKey = '';
    this.createMetaInFlightGen = -1;
    this.createMetaInFlightSessionSig = '';
    this.createMetaInFlightSessionRef = undefined;
    this.createMetaAttemptedKey = '';
    this.createMetaAttemptedGen = -1;
    this.createMetaAttemptedSessionSig = '';
    this.createMetaAttemptedSessionRef = undefined;
  }

  private bindCreateAuthor(opt: IssueCreateScopeOption, conn: T3Client): void {
    this.createAuthorLocalId = opt.localId;
    this.createAuthorEnvId = this.clientEnvironmentId(conn) || opt.environmentId;
    this.createAuthorGen = conn.generationValue();
    this.createAuthorSessionRef = conn.sessionAccess;
    this.createAuthorSessionSig = issueSessionIdentityKey(conn.sessionAccess);
    this.createAuthorPrincipalKey = issueSessionPrincipalKey(conn.sessionAccess);
  }

  private matchesCreateAuthor(opt: IssueCreateScopeOption, conn: T3Client | undefined): boolean {
    if (conn === undefined || this.createAuthorEnvId.length === 0) {
      return false;
    }
    const liveEnv = this.clientEnvironmentId(conn);
    if (
      opt.localId !== this.createAuthorLocalId ||
      liveEnv.length === 0 ||
      liveEnv !== this.createAuthorEnvId
    ) {
      return false;
    }
    const livePrincipal = issueSessionPrincipalKey(conn.sessionAccess);
    if (this.createAuthorPrincipalKey.length > 0) {
      return livePrincipal === this.createAuthorPrincipalKey;
    }
    const liveSig = issueSessionIdentityKey(conn.sessionAccess);
    return (
      liveSig.length > 0 &&
      liveSig === this.createAuthorSessionSig &&
      conn.sessionAccess === this.createAuthorSessionRef &&
      conn.generationValue() === this.createAuthorGen
    );
  }

  private hasCreateAuthorSwitchedOnOfflineOrDowngradedTarget(): boolean {
    if (this.createAuthorEnvId.length === 0) return false;
    const enabled = this.enabledEnvironments();
    if (enabled.length > 0 && this.createAuthorLocalId.length > 0) {
      const entry = enabled.find((e: EnvironmentEntry) => e.localId === this.createAuthorLocalId);
      if (
        entry === undefined ||
        (entry.environmentId.length > 0 && entry.environmentId !== this.createAuthorEnvId)
      ) {
        return true;
      }
    }
    const authorConn = this.resolveClient(this.createAuthorLocalId);
    if (authorConn === undefined || authorConn.ready !== true) {
      return false;
    }
    const liveEnv = this.clientEnvironmentId(authorConn);
    if (liveEnv.length > 0 && liveEnv !== this.createAuthorEnvId) {
      return true;
    }
    const liveSig = issueSessionIdentityKey(authorConn.sessionAccess);
    if (liveSig.length === 0) {
      return false;
    }
    if (this.createAuthorPrincipalKey.length > 0) {
      return issueSessionPrincipalKey(authorConn.sessionAccess) !== this.createAuthorPrincipalKey;
    }
    return (
      authorConn.sessionAccess !== this.createAuthorSessionRef ||
      authorConn.generationValue() !== this.createAuthorGen
    );
  }

  private openCreateSheet(): void {
    this.createSheetInstanceId += 1;
    this.syncViewState();
    if (this.createAuthorEnvId.length > 0) {
      const pinnedEnvId = this.createPinnedTarget !== undefined ? this.createPinnedTarget.environmentId : '';
      const pinnedOpt = this.createScopeOptions.find(
        (o: IssueCreateScopeOption) =>
          o.key === this.createSelectedScopeKey &&
          (pinnedEnvId.length === 0 || o.environmentId === pinnedEnvId)
      );
      if (pinnedOpt !== undefined) {
        const pinnedConn = this.resolveClient(pinnedOpt.localId);
        if (!this.matchesCreateAuthor(pinnedOpt, pinnedConn)) {
          this.clearCreateDraftFields();
          this.clearCreateAuthor();
          this.clearCreatePinnedTarget();
        }
      } else if (this.hasCreateAuthorSwitchedOnOfflineOrDowngradedTarget()) {
        this.clearCreateDraftFields();
        this.clearCreateAuthor();
        this.clearCreatePinnedTarget();
      }
    }
    const hasDraft = this.hasCreateDraft();
    if (this.createScopeOptions.length === 0 && !(hasDraft && this.createSelectedScopeKey.length > 0)) {
      this.onStatus('当前没有可创建议题的已绑定项目或缺少写入权限。');
      return;
    }
    const prevKey = this.createSelectedScopeKey;
    if (hasDraft && this.createSelectedScopeKey.length > 0) {
      const pinnedEnvId = this.createPinnedTarget !== undefined ? this.createPinnedTarget.environmentId : '';
      const pinnedValid = this.createScopeOptions.find(
        (o: IssueCreateScopeOption) =>
          o.key === this.createSelectedScopeKey &&
          (pinnedEnvId.length === 0 || o.environmentId === pinnedEnvId)
      );
      if (pinnedValid !== undefined) {
        const pinnedConn = this.resolveClient(pinnedValid.localId);
        if (this.createAuthorEnvId.length > 0 && !this.matchesCreateAuthor(pinnedValid, pinnedConn)) {
          this.clearCreateDraftFields();
        }
        if (
          this.createPinnedTarget === undefined ||
          this.createPinnedTarget.environmentId === pinnedValid.environmentId
        ) {
          this.createPinnedTarget = pinnedValid;
          this.createPinnedTargetLabel = pinnedValid.displayLabel;
        }
        this.createTargetInvalid = false;
        this.createTargetReadable = true;
        if (pinnedConn !== undefined) {
          this.bindCreateAuthor(pinnedValid, pinnedConn);
        }
      } else {
        this.createTargetInvalid = true;
        this.createTargetReadable = this.canReadPinnedCreateTarget();
        if (!this.createTargetReadable) {
          this.clearCreateReadMetadata();
        } else if (this.createPinnedTarget !== undefined && this.createPinnedTargetLabel.length === 0) {
          this.createPinnedTargetLabel = this.createPinnedTarget.displayLabel;
        }
      }
    } else {
      const chosen = this.pickDefaultCreateScopeOption(this.createScopeOptions);
      const chosenConn = this.resolveClient(chosen.localId);
      const needsClear =
        chosen.key !== prevKey ||
        (this.createAuthorEnvId.length > 0 && !this.matchesCreateAuthor(chosen, chosenConn));
      if (needsClear) {
        this.clearCreateDraftFields();
      }
      this.createSelectedScopeKey = chosen.key;
      this.createPinnedTarget = chosen;
      this.createPinnedTargetLabel = chosen.displayLabel;
      this.createTargetInvalid = false;
      this.createTargetReadable = true;
      if (chosenConn !== undefined) {
        this.bindCreateAuthor(chosen, chosenConn);
      } else {
        this.clearCreateAuthor();
      }
    }
    this.createError = '';
    this.creating = true;
    this.notifyDetailVisibility();
    if (!this.createTargetInvalid) {
      const opt = this.selectedCreateScopeOption();
      const liveClient = opt !== undefined ? this.resolveClient(opt.localId) : undefined;
      const liveGen = liveClient !== undefined ? liveClient.generationValue() : -1;
      const liveSessionRef = liveClient !== undefined ? liveClient.sessionAccess : undefined;
      const loadedForCurrent =
        opt !== undefined &&
        liveClient !== undefined &&
        this.createTemplatesLoaded &&
        this.createTemplatesError.length === 0 &&
        this.createMetaLoadedKey === opt.key &&
        this.createMetaLoadedGen === liveGen &&
        this.sameSessionAccess(liveSessionRef, this.createMetaLoadedSessionSig, this.createMetaLoadedSessionRef);
      const inFlightForCurrent =
        opt !== undefined &&
        liveClient !== undefined &&
        this.createMetaInFlightKey === opt.key &&
        this.createMetaInFlightGen === liveGen &&
        this.sameSessionAccess(liveSessionRef, this.createMetaInFlightSessionSig, this.createMetaInFlightSessionRef);
      if (!loadedForCurrent && !inFlightForCurrent) {
        void this.loadCreateScopeMetadata(opt);
      }
    }
  }

  private closeCreateSheet(): void {
    this.createSheetInstanceId += 1;
    this.createSubmitSeq += 1;
    this.createCandSeq += 1;
    this.createSubmitting = false;
    this.createCandidatesLoading = false;
    if (this.createAssigneeTimer !== -1) {
      clearTimeout(this.createAssigneeTimer);
      this.createAssigneeTimer = -1;
    }
    this.creating = false;
    this.notifyDetailVisibility();
    this.syncViewState();
  }

  private selectedCreateScopeOption(): IssueCreateScopeOption | undefined {
    if (this.createSelectedScopeKey.length === 0) return undefined;
    for (let i = 0; i < this.createScopeOptions.length; i += 1) {
      if (this.createScopeOptions[i].key === this.createSelectedScopeKey) {
        return this.createScopeOptions[i];
      }
    }
    return undefined;
  }

  private selectCreateScope(key: string): void {
    if (this.createSubmitting) return;
    if (this.createAuthorEnvId.length > 0) {
      const authorConn = this.resolveClient(this.createAuthorLocalId);
      let authorSwitched = this.hasCreateAuthorSwitchedOnOfflineOrDowngradedTarget();
      if (!authorSwitched && authorConn !== undefined && authorConn.ready === true) {
        const liveEnv = this.clientEnvironmentId(authorConn);
        const liveSig = issueSessionIdentityKey(authorConn.sessionAccess);
        const livePrincipal = issueSessionPrincipalKey(authorConn.sessionAccess);
        if (
          liveEnv.length === 0 ||
          liveEnv !== this.createAuthorEnvId ||
          (this.createAuthorPrincipalKey.length > 0
            ? livePrincipal !== this.createAuthorPrincipalKey
            : (liveSig.length === 0 ||
               liveSig !== this.createAuthorSessionSig ||
               authorConn.sessionAccess !== this.createAuthorSessionRef ||
               authorConn.generationValue() !== this.createAuthorGen))
        ) {
          authorSwitched = true;
        }
      }
      if (authorSwitched) {
        this.clearCreateDraftFields();
        this.clearCreateAuthor();
        this.clearCreatePinnedTarget();
        this.syncViewState();
        return;
      }
    }
    const nextOpt = this.createScopeOptions.find((o: IssueCreateScopeOption) => o.key === key);
    if (nextOpt === undefined) return;
    if (this.createSelectedScopeKey === key && !this.createTargetInvalid) return;
    const nextConn = this.resolveClient(nextOpt.localId);
    if (
      nextConn === undefined ||
      nextConn.ready !== true ||
      nextConn.supportsIssues() !== true ||
      nextConn.canScope('source-control:write') !== true ||
      this.clientEnvironmentId(nextConn) !== nextOpt.environmentId
    ) {
      return;
    }
    if (this.createAuthorEnvId.length > 0 && nextOpt.localId === this.createAuthorLocalId) {
      if (!this.matchesCreateAuthor(nextOpt, nextConn)) {
        this.clearCreateDraftFields();
        this.clearCreateAuthor();
        this.clearCreatePinnedTarget();
        this.syncViewState();
        return;
      }
    }
    if (this.createAssigneeTimer !== -1) {
      clearTimeout(this.createAssigneeTimer);
      this.createAssigneeTimer = -1;
    }
    this.createMetaSeq += 1;
    this.createCandSeq += 1;
    this.createSelectedScopeKey = nextOpt.key;
    this.createPinnedTarget = nextOpt;
    this.createPinnedTargetLabel = nextOpt.displayLabel;
    this.createTargetInvalid = false;
    this.createTargetReadable = true;
    this.bindCreateAuthor(nextOpt, nextConn);
    this.createError = '';
    this.createSelectedLabels = [];
    this.createSelectedAssignees = [];
    this.createKnownAssignees.clear();
    this.createAssigneeSearchQuery = '';
    this.createSelectedTemplateKey = '';
    this.createSelectedTemplateTargetKey = '';
    this.createTemplates = [];
    this.createExternalTemplates = [];
    this.createTemplatesLoaded = false;
    this.createTemplatesError = '';
    this.createBlankIssuesEnabled = true;
    this.createCandidateLabels = [];
    this.createCandidateAssignees = [];
    this.filteredCreateAssignees = [];
    this.createAssigneeServerSearch = false;
    this.createMetaLoadedKey = '';
    this.createMetaLoadedGen = -1;
    this.createMetaLoadedSessionSig = '';
    this.createMetaLoadedSessionRef = undefined;
    this.createMetaInFlightKey = '';
    this.createMetaInFlightGen = -1;
    this.createMetaInFlightSessionSig = '';
    this.createMetaInFlightSessionRef = undefined;
    this.createMetaAttemptedKey = '';
    this.createMetaAttemptedGen = -1;
    this.createMetaAttemptedSessionSig = '';
    this.createMetaAttemptedSessionRef = undefined;
    void this.loadCreateScopeMetadata(nextOpt);
  }

  private trackerSummaryForCreateOption(opt: IssueCreateScopeOption): IssueTrackerSummary | undefined {
    const targetKey = opt.localId || 'default';
    const trackers = this.trackersByTarget.get(targetKey) ?? [];
    const targetHost = opt.host.trim().toLowerCase();
    const matches: IssueTrackerSummary[] = [];
    for (let i = 0; i < trackers.length; i += 1) {
      const t = trackers[i];
      if (t.tracker !== opt.tracker) continue;
      if (targetHost.length > 0) {
        if (t.host.trim().toLowerCase() === targetHost) {
          return t;
        }
      } else {
        matches.push(t);
      }
    }
    if (targetHost.length === 0 && matches.length === 1) {
      return matches[0];
    }
    return undefined;
  }

  private isTrackerCreateUnsupported(opt: IssueCreateScopeOption): boolean {
    const trackerSummary = this.trackerSummaryForCreateOption(opt);
    return (
      trackerSummary !== undefined &&
      trackerSummary.capabilities !== null &&
      trackerSummary.capabilities.create === false
    );
  }

  private isCreateTemplateSelected(templateKey: string): boolean {
    return (
      templateKey.length > 0 &&
      this.createSelectedTemplateKey === templateKey &&
      this.createSelectedTemplateTargetKey === this.createSelectedScopeKey
    );
  }

  private canSubmitCreateIssue(): boolean {
    if (this.createSubmitting) return false;
    if (this.createTargetInvalid) return false;
    const opt = this.selectedCreateScopeOption();
    if (opt === undefined) return false;
    const conn = this.resolveClient(opt.localId);
    if (!this.matchesCreateAuthor(opt, conn)) return false;
    if (this.isTrackerCreateUnsupported(opt)) return false;
    if (this.createTitle.trim().length === 0) return false;
    if (!this.createTemplatesLoaded || this.createTemplatesLoading) return false;
    if (this.createTemplatesError.length > 0) return false;
    if (!this.createBlankIssuesEnabled) {
      const hasTemplate =
        this.createSelectedTemplateKey.length > 0 &&
        this.createSelectedTemplateTargetKey === this.createSelectedScopeKey &&
        this.createTemplates.some((tpl: IssueTemplate) => tpl.key === this.createSelectedTemplateKey);
      if (!hasTemplate) return false;
    }
    return true;
  }

  private async loadCreateScopeMetadata(targetOpt?: IssueCreateScopeOption): Promise<void> {
    const opt = targetOpt !== undefined ? targetOpt : this.selectedCreateScopeOption();
    if (opt === undefined) {
      this.createMetaSeq += 1;
      this.createTargetInvalid = true;
      this.createTemplatesLoading = false;
      this.createCandidatesLoading = false;
      this.createTemplatesLoaded = false;
      this.createMetaInFlightKey = '';
      this.createMetaInFlightGen = -1;
      this.createMetaInFlightSessionSig = '';
      this.createMetaInFlightSessionRef = undefined;
      return;
    }
    const client = this.resolveClient(opt.localId);
    const liveClientEnvId = this.clientEnvironmentId(client);
    if (
      !client ||
      client.ready !== true ||
      client.supportsIssues() !== true ||
      client.canScope('orchestration:read') !== true ||
      (opt.environmentId.length > 0 && liveClientEnvId !== opt.environmentId)
    ) {
      this.createMetaSeq += 1;
      this.createTemplatesLoading = false;
      this.createCandidatesLoading = false;
      this.createTemplatesLoaded = false;
      this.createTemplatesError = '目标环境不可用，无法读取模板策略。';
      this.createMetaLoadedKey = '';
      this.createMetaLoadedGen = -1;
      this.createMetaLoadedSessionSig = '';
      this.createMetaLoadedSessionRef = undefined;
      this.createMetaInFlightKey = '';
      this.createMetaInFlightGen = -1;
      this.createMetaInFlightSessionSig = '';
      this.createMetaInFlightSessionRef = undefined;
      return;
    }
    const seq = ++this.createMetaSeq;
    const clientGen = client.generationValue();
    const sessionSig = issueSessionIdentityKey(client.sessionAccess);
    const sessionPrincipal = issueSessionPrincipalKey(client.sessionAccess);
    const sessionRef = client.sessionAccess;
    this.createMetaInFlightKey = opt.key;
    this.createMetaInFlightGen = clientGen;
    this.createMetaInFlightSessionSig = sessionSig;
    this.createMetaInFlightSessionRef = sessionRef;
    this.createMetaAttemptedKey = opt.key;
    this.createMetaAttemptedGen = clientGen;
    this.createMetaAttemptedSessionSig = sessionSig;
    this.createMetaAttemptedSessionRef = sessionRef;

    const scopeRef: IssueScopeRef = {
      projectId: opt.projectId,
      tracker: opt.tracker,
      scope: opt.scope
    };
    if (opt.host.length > 0) {
      scopeRef.host = opt.host;
    }
    this.createSelectedTemplateKey = '';
    this.createSelectedTemplateTargetKey = '';
    this.createTemplatesError = '';
    this.createTemplatesLoaded = false;
    this.createTemplates = [];
    this.createExternalTemplates = [];
    this.createMetaLoadedKey = '';
    this.createMetaLoadedGen = -1;
    this.createMetaLoadedSessionSig = '';
    this.createMetaLoadedSessionRef = undefined;

    const trackerSummary = this.trackerSummaryForCreateOption(opt);
    const templatesUnsupported =
      trackerSummary !== undefined &&
      trackerSummary.capabilities !== null &&
      trackerSummary.capabilities.templates === false;

    this.createTemplatesLoading = !templatesUnsupported;
    this.createCandidatesLoading = true;
    try {
      let tplError: string = '';
      const templatesPromise: Promise<IssueTemplateList | undefined> = templatesUnsupported
        ? Promise.resolve<IssueTemplateList | undefined>(undefined)
        : client.issueTemplates(scopeRef).then((res: IssueTemplateList): IssueTemplateList | undefined => res)
          .catch((err: Error): IssueTemplateList | undefined => {
            const errObj = err as Object;
            this.handleTargetRpcAccessError(
              opt.localId,
              client,
              clientGen,
              errObj,
              liveClientEnvId,
              sessionRef,
              sessionSig,
              sessionPrincipal
            );
            tplError = issueErrorMessage(errObj, '加载议题模板失败');
            return undefined;
          });
      const candidatesPromise: Promise<IssueCandidates | undefined> = client.issueCandidates(scopeRef)
        .then((res: IssueCandidates): IssueCandidates | undefined => res)
        .catch((err: Error): IssueCandidates | undefined => {
          this.handleTargetRpcAccessError(
            opt.localId,
            client,
            clientGen,
            err as Object,
            liveClientEnvId,
            sessionRef,
            sessionSig,
            sessionPrincipal
          );
          return undefined;
        });
      const tplList: IssueTemplateList | undefined = await templatesPromise;
      const candList: IssueCandidates | undefined = await candidatesPromise;
      if (
        !this.alive ||
        seq !== this.createMetaSeq ||
        this.resolveClient(opt.localId) !== client ||
        client.ready !== true ||
        client.supportsIssues() !== true ||
        client.canScope('orchestration:read') !== true ||
        client.generationValue() !== clientGen ||
        this.clientEnvironmentId(client) !== liveClientEnvId ||
        !this.sameSessionAccess(client.sessionAccess, sessionSig, sessionRef, sessionPrincipal) ||
        this.createSelectedScopeKey !== opt.key
      ) {
        return;
      }
      if (templatesUnsupported) {
        this.createTemplates = [];
        this.createExternalTemplates = [];
        this.createBlankIssuesEnabled = true;
        this.createTemplatesLoaded = true;
        this.createTemplatesError = '';
        this.createMetaLoadedKey = opt.key;
        this.createMetaLoadedGen = clientGen;
        this.createMetaLoadedSessionSig = sessionSig;
        this.createMetaLoadedSessionRef = sessionRef;
      } else if (tplList !== undefined) {
        this.createTemplates = tplList.templates;
        this.createExternalTemplates = tplList.externalTemplates;
        this.createBlankIssuesEnabled = tplList.blankIssuesEnabled;
        this.createTemplatesLoaded = true;
        this.createTemplatesError = '';
        this.createMetaLoadedKey = opt.key;
        this.createMetaLoadedGen = clientGen;
        this.createMetaLoadedSessionSig = sessionSig;
        this.createMetaLoadedSessionRef = sessionRef;
      } else {
        this.createTemplates = [];
        this.createExternalTemplates = [];
        this.createTemplatesLoaded = false;
        this.createTemplatesError = tplError || '加载议题模板失败';
        this.createMetaLoadedKey = '';
        this.createMetaLoadedGen = -1;
        this.createMetaLoadedSessionSig = '';
        this.createMetaLoadedSessionRef = undefined;
      }
      if (candList !== undefined) {
        this.createCandidateLabels = candList.labels;
        this.createCandidateAssignees = candList.assignees;
        this.createAssigneeServerSearch = candList.assigneeSearch;
        for (let i = 0; i < candList.assignees.length; i += 1) {
          const a: IssueAssigneeCandidate = candList.assignees[i];
          this.createKnownAssignees.set(a.login.toLowerCase(), a);
        }
        const pendingCreateQuery = this.createAssigneeSearchQuery.trim();
        if (candList.assigneeSearch && pendingCreateQuery.length > 0) {
          this.createCandidateAssignees = [];
          this.filteredCreateAssignees = [];
          await this.searchCreateAssignees(pendingCreateQuery);
        } else {
          this.rebuildCreateAssigneeRows();
        }
      }
    } finally {
      if (this.alive && seq === this.createMetaSeq) {
        this.createTemplatesLoading = false;
        this.createCandidatesLoading = false;
        this.createMetaInFlightKey = '';
        this.createMetaInFlightGen = -1;
        this.createMetaInFlightSessionSig = '';
        this.createMetaInFlightSessionRef = undefined;
      }
    }
  }

  private ensureCreateSheetAccessStillValid(syncAfter: boolean = true): boolean {
    if (this.createAuthorEnvId.length > 0) {
      const authorConn = this.resolveClient(this.createAuthorLocalId);
      let authorSwitched = this.hasCreateAuthorSwitchedOnOfflineOrDowngradedTarget();
      if (!authorSwitched && authorConn !== undefined && authorConn.ready === true) {
        const liveEnv = this.clientEnvironmentId(authorConn);
        const liveSig = issueSessionIdentityKey(authorConn.sessionAccess);
        const livePrincipal = issueSessionPrincipalKey(authorConn.sessionAccess);
        if (
          liveEnv.length === 0 ||
          liveEnv !== this.createAuthorEnvId ||
          (this.createAuthorPrincipalKey.length > 0
            ? livePrincipal !== this.createAuthorPrincipalKey
            : (liveSig.length === 0 ||
               liveSig !== this.createAuthorSessionSig ||
               authorConn.sessionAccess !== this.createAuthorSessionRef ||
               authorConn.generationValue() !== this.createAuthorGen))
        ) {
          authorSwitched = true;
        }
      }
      if (authorSwitched) {
        this.clearCreateDraftFields();
        this.clearCreateAuthor();
        this.clearCreatePinnedTarget();
        if (syncAfter) {
          this.syncViewState();
        }
        return false;
      }
    }
    if (!this.canReadPinnedCreateTarget()) {
      this.clearCreateReadMetadata();
      if (syncAfter) {
        this.syncViewState();
      }
      return false;
    }
    return true;
  }

  private openCreateExternalTemplateLink(rawUrl: string): void {
    if (!this.ensureCreateSheetAccessStillValid()) return;
    const safe = issueSafeWebUrl(rawUrl);
    if (safe !== null) {
      this.onOpenExternalLink(safe);
    }
  }

  private applyCreateTemplate(template: IssueTemplate): void {
    if (this.createSubmitting) return;
    if (!this.ensureCreateSheetAccessStillValid()) return;
    if (template.title.length > 0) {
      this.createTitle = template.title;
    }
    this.createBody = template.body;
    if (template.labels.length > 0) {
      this.createSelectedLabels = template.labels.slice();
    }
    if (template.assignees.length > 0) {
      this.createSelectedAssignees = template.assignees.slice();
    }
    this.createSelectedTemplateKey = template.key;
    this.createSelectedTemplateTargetKey = this.createSelectedScopeKey;
    if (this.createError.length > 0 && !this.createTargetInvalid) {
      this.createError = '';
    }
    this.onStatus('已应用模板：' + template.name);
  }

  private onCreateAssigneeSearchChange(value: string): void {
    if (!this.ensureCreateSheetAccessStillValid()) return;
    this.createAssigneeSearchQuery = value;
    if (this.createAssigneeServerSearch) {
      this.createCandSeq += 1;
      if (this.createAssigneeTimer !== -1) {
        clearTimeout(this.createAssigneeTimer);
        this.createAssigneeTimer = -1;
      }
      this.filteredCreateAssignees = [];
      const opt = this.selectedCreateScopeOption();
      const timerClient = opt !== undefined ? this.resolveClient(opt.localId) : undefined;
      if (
        opt === undefined ||
        timerClient === undefined ||
        timerClient.ready !== true ||
        timerClient.supportsIssues() !== true ||
        timerClient.canScope('orchestration:read') !== true ||
        (this.createAuthorEnvId.length > 0 && !this.matchesCreateAuthor(opt, timerClient))
      ) {
        this.createCandidatesLoading = false;
        return;
      }
      const timerGen = timerClient.generationValue();
      const timerEnv = this.clientEnvironmentId(timerClient);
      const timerSessionRef = timerClient.sessionAccess;
      const timerSessionSig = issueSessionIdentityKey(timerSessionRef);
      const timerSessionPrincipal = issueSessionPrincipalKey(timerSessionRef);
      const timerScopeKey = opt.key;
      const timerLocalId = opt.localId;
      this.createCandidatesLoading = true;
      const captured = value;
      const pendingSeq = this.createCandSeq;
      this.createAssigneeTimer = setTimeout(() => {
        this.createAssigneeTimer = -1;
        if (
          !this.alive ||
          !this.creating ||
          pendingSeq !== this.createCandSeq ||
          this.createSelectedScopeKey !== timerScopeKey ||
          this.resolveClient(timerLocalId) !== timerClient ||
          timerClient.ready !== true ||
          timerClient.supportsIssues() !== true ||
          timerClient.canScope('orchestration:read') !== true ||
          timerClient.generationValue() !== timerGen ||
          this.clientEnvironmentId(timerClient) !== timerEnv ||
          !this.sameSessionAccess(timerClient.sessionAccess, timerSessionSig, timerSessionRef, timerSessionPrincipal) ||
          (this.createAuthorEnvId.length > 0 && !this.matchesCreateAuthor(opt, timerClient))
        ) {
          if (this.alive && pendingSeq === this.createCandSeq) {
            this.createCandidatesLoading = false;
          }
          return;
        }
        void this.searchCreateAssignees(captured.trim());
      }, 300) as number;
      return;
    }
    this.rebuildCreateAssigneeRows();
  }

  private async searchCreateAssignees(query: string): Promise<void> {
    const opt = this.selectedCreateScopeOption();
    if (!this.alive || !this.creating || opt === undefined) {
      this.createCandidatesLoading = false;
      return;
    }
    const client = this.resolveClient(opt.localId);
    if (
      !client ||
      client.ready !== true ||
      client.supportsIssues() !== true ||
      client.canScope('orchestration:read') !== true ||
      (this.createAuthorEnvId.length > 0 && !this.matchesCreateAuthor(opt, client))
    ) {
      this.createCandidatesLoading = false;
      return;
    }
    const seq = ++this.createCandSeq;
    const clientGen = client.generationValue();
    const liveClientEnvId = this.clientEnvironmentId(client);
    const sessionSig = issueSessionIdentityKey(client.sessionAccess);
    const sessionPrincipal = issueSessionPrincipalKey(client.sessionAccess);
    const sessionRef = client.sessionAccess;
    const scopeRef: IssueScopeRef = {
      projectId: opt.projectId,
      tracker: opt.tracker,
      scope: opt.scope
    };
    if (opt.host.length > 0) scopeRef.host = opt.host;
    this.createCandidatesLoading = true;
    this.filteredCreateAssignees = [];
    try {
      const cands = await client.issueCandidates(scopeRef, query.length > 0 ? query : undefined);
      if (
        !this.alive ||
        seq !== this.createCandSeq ||
        this.resolveClient(opt.localId) !== client ||
        client.ready !== true ||
        client.supportsIssues() !== true ||
        client.canScope('orchestration:read') !== true ||
        client.generationValue() !== clientGen ||
        this.clientEnvironmentId(client) !== liveClientEnvId ||
        !this.sameSessionAccess(client.sessionAccess, sessionSig, sessionRef, sessionPrincipal) ||
        this.createSelectedScopeKey !== opt.key
      ) {
        return;
      }
      this.createCandidateAssignees = cands.assignees;
      for (let i = 0; i < cands.assignees.length; i += 1) {
        const a = cands.assignees[i];
        this.createKnownAssignees.set(a.login.toLowerCase(), a);
      }
      this.rebuildCreateAssigneeRows();
    } catch (err) {
      this.handleTargetRpcAccessError(
        opt.localId,
        client,
        clientGen,
        err as Object,
        liveClientEnvId,
        sessionRef,
        sessionSig,
        sessionPrincipal
      );
      if (
        this.alive &&
        seq === this.createCandSeq &&
        this.resolveClient(opt.localId) === client &&
        client.generationValue() === clientGen &&
        this.clientEnvironmentId(client) === liveClientEnvId &&
        this.sameSessionAccess(client.sessionAccess, sessionSig, sessionRef, sessionPrincipal) &&
        this.createSelectedScopeKey === opt.key
      ) {
        this.createCandidateAssignees = [];
        this.filteredCreateAssignees = [];
      }
    } finally {
      if (this.alive && seq === this.createCandSeq) {
        this.createCandidatesLoading = false;
      }
    }
  }

  private rebuildCreateAssigneeRows(): void {
    if (!this.ensureCreateSheetAccessStillValid(false)) {
      return;
    }
    if (this.createAssigneeServerSearch && this.createAssigneeTimer !== -1) {
      this.filteredCreateAssignees = [];
      return;
    }
    const needle = this.createAssigneeSearchQuery.trim().toLowerCase();
    if (this.createAssigneeServerSearch || needle.length === 0) {
      this.filteredCreateAssignees = this.createCandidateAssignees.slice();
      return;
    }
    const out: IssueAssigneeCandidate[] = [];
    for (let i = 0; i < this.createCandidateAssignees.length; i += 1) {
      const a = this.createCandidateAssignees[i];
      if (
        a.login.toLowerCase().includes(needle) ||
        (a.name !== null && a.name.toLowerCase().includes(needle))
      ) {
        out.push(a);
      }
    }
    this.filteredCreateAssignees = out;
  }

  private toggleCreateLabel(name: string): void {
    if (this.createSubmitting) return;
    if (!this.ensureCreateSheetAccessStillValid()) return;
    if (this.createSelectedLabels.includes(name)) {
      this.createSelectedLabels = this.createSelectedLabels.filter((x: string) => x !== name);
    } else {
      this.createSelectedLabels = this.createSelectedLabels.concat([name]);
    }
  }

  private toggleCreateAssignee(login: string): void {
    if (this.createSubmitting) return;
    if (!this.ensureCreateSheetAccessStillValid()) return;
    const lower = login.toLowerCase();
    const exists = this.createSelectedAssignees.some((x: string) => x.toLowerCase() === lower);
    if (exists) {
      this.createSelectedAssignees = this.createSelectedAssignees.filter((x: string) => x.toLowerCase() !== lower);
    } else {
      this.createSelectedAssignees = this.createSelectedAssignees.concat([login]);
    }
  }

  private isCreateAssigneeSelected(login: string): boolean {
    const lower = login.toLowerCase();
    return this.createSelectedAssignees.some((x: string) => x.toLowerCase() === lower);
  }

  private async submitCreateIssue(): Promise<void> {
    if (!this.alive || this.createSubmitting) return;
    const opt = this.selectedCreateScopeOption();
    if (this.createTargetInvalid || opt === undefined) {
      this.createTargetInvalid = true;
      this.createError = '当前目标环境已离线或无写入权限，已保留草稿，请恢复连接或手动选择其他目标';
      return;
    }
    const client = this.resolveClient(opt.localId);
    if (
      !client ||
      client.ready !== true ||
      client.supportsIssues() !== true ||
      client.canScope('source-control:write') !== true
    ) {
      this.createTargetInvalid = true;
      this.createError = '当前目标环境已离线或无写入权限，已保留草稿，请恢复连接或手动选择其他目标';
      return;
    }
    const liveEnvId = this.clientEnvironmentId(client);
    if (
      liveEnvId.length === 0 ||
      liveEnvId !== opt.environmentId ||
      (this.createPinnedTarget !== undefined && this.createPinnedTarget.environmentId !== opt.environmentId)
    ) {
      this.createTargetInvalid = true;
      this.createError = '当前目标环境已离线、身份不匹配或无写入权限，已保留草稿，请恢复连接或手动选择其他目标';
      return;
    }
    const enabled = this.enabledEnvironments();
    if (enabled.length > 0 && opt.localId.length > 0) {
      const enabledEntry = enabled.find((e: EnvironmentEntry) => e.localId === opt.localId);
      if (
        enabledEntry === undefined ||
        (enabledEntry.environmentId.length > 0 && enabledEntry.environmentId !== opt.environmentId)
      ) {
        this.createTargetInvalid = true;
        this.createError = '当前目标环境已离线、身份不匹配或无写入权限，已保留草稿，请恢复连接或手动选择其他目标';
        return;
      }
    }
    if (this.isTrackerCreateUnsupported(opt)) {
      this.createTargetInvalid = true;
      this.createError = '该追踪器不支持创建议题';
      return;
    }
    if (!this.matchesCreateAuthor(opt, client)) {
      this.clearCreateDraftFields();
      this.bindCreateAuthor(opt, client);
      this.createError = '当前登录身份已变更，已清空旧草稿，请重新填写后再提交。';
      void this.loadCreateScopeMetadata(opt);
      return;
    }
    if (this.createTemplatesLoading) {
      this.createError = '正在加载议题模板策略，请稍候。';
      return;
    }
    if (this.createTemplatesError.length > 0 || !this.createTemplatesLoaded) {
      this.createError = '未能验证该仓库的议题模板策略，请先重试加载模板后再提交。';
      return;
    }
    if (!this.createBlankIssuesEnabled) {
      const hasSelectedTemplate =
        this.createSelectedTemplateKey.length > 0 &&
        this.createSelectedTemplateTargetKey === this.createSelectedScopeKey &&
        this.createTemplates.some((tpl: IssueTemplate) => tpl.key === this.createSelectedTemplateKey);
      if (!hasSelectedTemplate) {
        if (this.createTemplates.length === 0 && this.createExternalTemplates.length > 0) {
          this.createError = '此仓库禁止创建空白议题，请通过上方外部模板链接创建';
        } else if (this.createTemplates.length === 0) {
          this.createError = '此仓库禁止创建空白议题，且当前暂无可用议题模板。';
        } else {
          this.createError = '此仓库禁止创建空白议题，请先选择上方任一议题模板。';
        }
        return;
      }
    }
    const trimmedTitle = this.createTitle.trim();
    if (trimmedTitle.length === 0) {
      this.createError = '请输入议题标题。';
      return;
    }
    const resolvedAssignees = issueAssigneesAfterPicks(
      [],
      this.createSelectedAssignees,
      Array.from(this.createKnownAssignees.values())
    );
    const req: IssueCreateRequest = {
      projectId: opt.projectId,
      tracker: opt.tracker,
      scope: opt.scope,
      title: trimmedTitle,
      // Do NOT trim createBody!
      body: this.createBody,
      labels: this.createSelectedLabels.slice(),
      assignees: resolvedAssignees
    };
    if (opt.host.length > 0) {
      req.host = opt.host;
    }

    const clientGen = client.generationValue();
    const sheetInstance = this.createSheetInstanceId;
    const submitSeq = ++this.createSubmitSeq;
    const capturedEnvId = opt.environmentId;
    const capturedSessionRef = client.sessionAccess;
    const capturedSessionSig = issueSessionIdentityKey(client.sessionAccess);
    const capturedPrincipal = issueSessionPrincipalKey(client.sessionAccess);
    const viaConnectionFor =
      opt.localId.length > 0 &&
      this.connectionFor !== undefined &&
      this.connectionFor(opt.localId) === client;

    const isSameAuthSession = (): boolean => {
      if (!this.alive) return false;
      const enabledNow = this.enabledEnvironments();
      if (enabledNow.length > 0 && opt.localId.length > 0) {
        const entry = enabledNow.find((e: EnvironmentEntry) => e.localId === opt.localId);
        if (entry === undefined || (entry.environmentId.length > 0 && entry.environmentId !== capturedEnvId)) {
          return false;
        }
      }
      const liveClientMatches = viaConnectionFor
        ? (this.connectionFor !== undefined && this.connectionFor(opt.localId) === client)
        : this.resolveClient(opt.localId) === client;
      return (
        liveClientMatches &&
        client.ready === true &&
        client.supportsIssues() === true &&
        client.generationValue() === clientGen &&
        this.clientEnvironmentId(client) === capturedEnvId &&
        this.sameSessionAccess(client.sessionAccess, capturedSessionSig, capturedSessionRef, capturedPrincipal) &&
        issueSessionPrincipalKey(client.sessionAccess) === capturedPrincipal
      );
    };

    this.createSubmitting = true;
    this.createError = '';
    try {
      const created = await client.createIssue(req);
      const sameAuthSession = isSameAuthSession();
      if (!sameAuthSession) {
        return;
      }
      if (
        this.creating &&
        this.createSheetInstanceId === sheetInstance &&
        this.createSubmitSeq === submitSeq
      ) {
        const nowIso = new Date().toISOString();
        const createdEntry: IssueListEntry = {
          tracker: opt.tracker,
          host: opt.host,
          scope: opt.scope,
          key: created.key,
          displayKey: created.displayKey || created.key,
          title: trimmedTitle,
          url: created.url,
          author: null,
          state: { category: 'open', name: 'Open' },
          createdAt: nowIso,
          updatedAt: nowIso,
          closedAt: null,
          assignees: [],
          labels: [],
          commentCount: 0,
          projectId: opt.projectId,
          projectTitle: opt.projectTitle,
          localId: opt.localId,
          environmentId: opt.environmentId,
          environmentLabel: opt.environmentLabel
        };
        const createdOwner: IssueSummaryProvenance = {
          client,
          generation: clientGen,
          environmentId: capturedEnvId,
          sessionRef: capturedSessionRef,
          sessionSig: capturedSessionSig,
          sessionPrincipal: capturedPrincipal
        };
        this.clearCreateDraftFields();
        this.clearCreateAuthor();
        this.createTargetInvalid = false;
        this.creating = false;
        this.detailStack = [];
        this.selected = createdEntry;
        this.selectedInitialSummary = createdEntry;
        this.selectedInitialSummaryOwner = createdOwner;
        this.detailNavNonce += 1;
        this.listNeedsRefreshOnDetailClose = true;
        this.onDetailNavigate();
        this.notifyDetailVisibility();
        this.syncViewState();
        this.onStatus('已创建议题 ' + createdEntry.displayKey);
      } else {
        this.listNeedsRefreshOnDetailClose = true;
        this.onStatus('已创建议题 ' + (created.displayKey || created.key));
      }
      void this.loadList(true);
    } catch (err) {
      const errObj = err as Object;
      const sameSheet =
        isSameAuthSession() &&
        this.creating &&
        this.createSheetInstanceId === sheetInstance &&
        this.createSubmitSeq === submitSeq;
      if (
        this.handleTargetRpcAccessError(
          opt.localId,
          client,
          clientGen,
          errObj,
          capturedEnvId,
          capturedSessionRef,
          capturedSessionSig,
          capturedPrincipal
        )
      ) {
        if (sameSheet) {
          this.createError = issueErrorMessage(errObj);
        }
        return;
      }
      if (sameSheet) {
        this.createError = issueErrorMessage(errObj, '创建议题失败，已保留你的草稿。');
      }
    } finally {
      if (this.alive && this.createSubmitSeq === submitSeq) {
        this.createSubmitting = false;
      }
    }
  }

  private trackerDisplayLabel(tracker: string): string {
    return resolveTrackerDisplayLabel(tracker);
  }

  private resolveSummaryOwnerTargetKey(ref: IssueSummaryRef, targetKeyOverride: string): string {
    const override = targetKeyOverride.trim();
    if (override.length > 0) {
      return override;
    }
    const refLocalId = typeof ref.localId === 'string' ? ref.localId.trim() : '';
    const refEnvId = typeof ref.environmentId === 'string' ? ref.environmentId.trim() : '';
    if (refLocalId.length > 0) {
      let matchedKey = '';
      this.targetMetaByKey.forEach((meta: IssueTargetCacheMeta, key: string) => {
        if (matchedKey.length > 0) return;
        if (meta.localId === refLocalId && (!refEnvId || !meta.environmentId || meta.environmentId === refEnvId)) {
          matchedKey = key;
        }
      });
      if (matchedKey.length > 0) return matchedKey;
      this.targetLocalByKey.forEach((mappedLocal: string, key: string) => {
        if (matchedKey.length > 0) return;
        if (mappedLocal === refLocalId) matchedKey = key;
      });
      if (matchedKey.length > 0) return matchedKey;
      if (this.entriesByTarget.has(refLocalId)) return refLocalId;
      return refLocalId;
    }
    if (this.entriesByTarget.size === 1) {
      let sole = '';
      this.entriesByTarget.forEach((_entries: IssueListEntry[], key: string) => {
        sole = key;
      });
      return sole;
    }
    if (this.targetMetaByKey.size === 1) {
      let sole = '';
      this.targetMetaByKey.forEach((_meta: IssueTargetCacheMeta, key: string) => {
        sole = key;
      });
      return sole;
    }
    const idKey = canonicalCachedIssueKey(ref.tracker, ref.host || '', ref.scope, ref.key);
    const matchingKeys: string[] = [];
    this.entriesByTarget.forEach((entries: IssueListEntry[], targetKey: string) => {
      const meta = this.targetMetaByKey.get(targetKey);
      if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) return;
      if (refEnvId && meta !== undefined && meta.environmentId && meta.environmentId !== refEnvId) return;
      for (let i = 0; i < entries.length; i += 1) {
        const item = entries[i];
        if (
          item.projectId === ref.projectId &&
          canonicalCachedIssueKey(item.tracker, item.host || '', item.scope, item.key) === idKey
        ) {
          matchingKeys.push(targetKey);
          break;
        }
      }
    });
    return matchingKeys.length === 1 ? matchingKeys[0] : '';
  }

  private hasSummaryAuthRuntime(): boolean {
    return (
      typeof this.isEnvCacheAuthorized === 'function' ||
      typeof this.resolveStrictTargetClient === 'function' ||
      typeof this.resolveClient === 'function'
    );
  }

  private resolveLiveSummaryClient(localId: string, envId: string): T3Client | undefined {
    const cleanLocal = localId.trim();
    const cleanEnv = envId.trim();
    if (cleanLocal.length > 0 && cleanEnv.length > 0 && typeof this.resolveStrictTargetClient === 'function') {
      return this.resolveStrictTargetClient(cleanLocal, cleanEnv);
    }
    if (typeof this.resolveClient === 'function') {
      const resolved = this.resolveClient(cleanLocal);
      if (resolved !== undefined) return resolved;
    }
    if (this.connectionFor !== undefined && cleanLocal.length > 0) {
      return this.connectionFor(cleanLocal);
    }
    if (cleanLocal.length === 0 || cleanLocal === (this.activeLocalId || '')) {
      return this.connection;
    }
    return undefined;
  }

  private captureSummaryAuthSnapshot(
    ownerKey: string,
    localId: string,
    envId: string
  ): IssueSummaryLiveAuthSnapshot | undefined {
    const meta = ownerKey ? this.targetMetaByKey.get(ownerKey) : undefined;
    if (meta !== undefined) {
      if (typeof this.isTargetMetaAuthorized === 'function' && !this.isTargetMetaAuthorized(meta)) {
        return undefined;
      }
      const conn = this.resolveLiveSummaryClient(meta.localId, meta.environmentId);
      if (
        conn === undefined ||
        conn.ready !== true ||
        conn.supportsIssues() !== true ||
        conn.canScope('orchestration:read') !== true ||
        conn.generationValue() !== meta.generation
      ) {
        return undefined;
      }
      const sessionPrincipal = issueSessionPrincipalKey(conn.sessionAccess);
      if (
        typeof this.sameSessionAccess === 'function' &&
        !this.sameSessionAccess(conn.sessionAccess, meta.sessionSig, meta.sessionRef, sessionPrincipal)
      ) {
        return undefined;
      }
      return {
        localId: meta.localId,
        environmentId: meta.environmentId,
        clientEnvironmentId: meta.clientEnvironmentId,
        client: conn,
        generation: meta.generation,
        sessionRef: meta.sessionRef,
        sessionSig: meta.sessionSig,
        sessionPrincipal,
        hadMeta: true
      };
    }

    const effectiveLocal = localId.trim() || (ownerKey === 'default' ? '' : ownerKey.trim());
    const effectiveEnv = envId.trim();
    const conn = this.resolveLiveSummaryClient(effectiveLocal, effectiveEnv);
    if (
      conn === undefined ||
      conn.ready !== true ||
      conn.supportsIssues() !== true ||
      conn.canScope('orchestration:read') !== true
    ) {
      return undefined;
    }
    const liveClientEnvId = typeof this.clientEnvironmentId === 'function' ? this.clientEnvironmentId(conn) : '';
    if (effectiveEnv.length > 0 && liveClientEnvId.length > 0 && liveClientEnvId !== effectiveEnv) {
      return undefined;
    }
    const resolvedEnvId = effectiveEnv ||
      (typeof this.environmentIdFor === 'function' ? this.environmentIdFor(effectiveLocal, conn) : '') ||
      liveClientEnvId;
    const sessionRef = conn.sessionAccess;
    const sessionSig = issueSessionIdentityKey(sessionRef);
    const sessionPrincipal = issueSessionPrincipalKey(sessionRef);
    const generation = conn.generationValue();
    if (
      typeof this.isEnvCacheAuthorized === 'function' &&
      !this.isEnvCacheAuthorized(
        effectiveLocal,
        conn,
        resolvedEnvId,
        liveClientEnvId,
        generation,
        sessionSig,
        sessionRef
      )
    ) {
      return undefined;
    }
    return {
      localId: effectiveLocal,
      environmentId: resolvedEnvId,
      clientEnvironmentId: liveClientEnvId,
      client: conn,
      generation,
      sessionRef,
      sessionSig,
      sessionPrincipal,
      hadMeta: false
    };
  }

  private isSummaryAuthSnapshotValid(
    ownerKey: string,
    snap: IssueSummaryLiveAuthSnapshot
  ): boolean {
    if (snap.hadMeta) {
      const liveMeta = ownerKey ? this.targetMetaByKey.get(ownerKey) : undefined;
      if (
        liveMeta === undefined ||
        liveMeta.localId !== snap.localId ||
        liveMeta.environmentId !== snap.environmentId ||
        liveMeta.generation !== snap.generation ||
        liveMeta.sessionSig !== snap.sessionSig ||
        liveMeta.sessionRef !== snap.sessionRef ||
        (typeof this.isTargetMetaAuthorized === 'function' && !this.isTargetMetaAuthorized(liveMeta))
      ) {
        return false;
      }
    }
    const liveConn = this.resolveLiveSummaryClient(snap.localId, snap.environmentId);
    if (
      liveConn === undefined ||
      liveConn !== snap.client ||
      liveConn.ready !== true ||
      liveConn.supportsIssues() !== true ||
      liveConn.canScope('orchestration:read') !== true ||
      liveConn.generationValue() !== snap.generation
    ) {
      return false;
    }
    const liveClientEnvId = typeof this.clientEnvironmentId === 'function' ? this.clientEnvironmentId(liveConn) : '';
    if (snap.clientEnvironmentId.length > 0 && liveClientEnvId !== snap.clientEnvironmentId) {
      return false;
    }
    if (snap.environmentId.length > 0 && liveClientEnvId.length > 0 && liveClientEnvId !== snap.environmentId) {
      return false;
    }
    if (
      typeof this.sameSessionAccess === 'function' &&
      !this.sameSessionAccess(liveConn.sessionAccess, snap.sessionSig, snap.sessionRef, snap.sessionPrincipal)
    ) {
      return false;
    }
    if (
      typeof this.isEnvCacheAuthorized === 'function' &&
      !this.isEnvCacheAuthorized(
        snap.localId,
        snap.client,
        snap.environmentId,
        snap.clientEnvironmentId,
        snap.generation,
        snap.sessionSig,
        snap.sessionRef
      )
    ) {
      return false;
    }
    return true;
  }

  private cachedIssueSummary(
    tracker: string,
    host: string,
    scope: string,
    key: string,
    targetKey: string = '',
    projectId: string = '',
    sessionSig: string = ''
  ): IssueSummaryEntry | undefined {
    if (this.summaryCache === undefined) return undefined;
    const cleanTarget = targetKey.trim();
    const cleanProject = projectId.trim();
    const cleanSession = sessionSig.trim();
    if (cleanTarget.length > 0 || cleanProject.length > 0 || cleanSession.length > 0) {
      const meta = cleanTarget.length > 0 ? this.targetMetaByKey.get(cleanTarget) : undefined;
      if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) return undefined;
      let effectiveSession = cleanSession || (meta !== undefined ? meta.sessionSig : '');
      let expectedSessionRef: Object | undefined = meta !== undefined ? meta.sessionRef : undefined;
      let checkSessionRef = meta !== undefined;
      if (cleanTarget.length > 0 && this.hasSummaryAuthRuntime()) {
        const liveSnap = this.captureSummaryAuthSnapshot(cleanTarget, cleanTarget === 'default' ? '' : cleanTarget, '');
        if (liveSnap === undefined) return undefined;
        if (!effectiveSession) effectiveSession = liveSnap.sessionSig;
        expectedSessionRef = liveSnap.sessionRef;
        checkSessionRef = true;
      }
      const exactKey = scopedCachedIssueKey(cleanTarget, effectiveSession, cleanProject, tracker, host, scope, key);
      if (
        checkSessionRef &&
        this.summaryCacheSessionRefs !== undefined &&
        this.summaryCacheSessionRefs.has(exactKey) &&
        this.summaryCacheSessionRefs.get(exactKey) !== expectedSessionRef
      ) {
        return undefined;
      }
      return this.summaryCache.get(exactKey);
    }
    if (this.entriesByTarget.size > 1 || this.targetMetaByKey.size > 1) {
      return undefined;
    }
    let soleTarget = '';
    this.entriesByTarget.forEach((_entries: IssueListEntry[], tk: string) => {
      soleTarget = tk;
    });
    if (!soleTarget) {
      this.targetMetaByKey.forEach((_meta: IssueTargetCacheMeta, tk: string) => {
        soleTarget = tk;
      });
    }
    const meta = soleTarget ? this.targetMetaByKey.get(soleTarget) : undefined;
    if (meta !== undefined && !this.isTargetMetaAuthorized(meta)) return undefined;
    let expectedSession = meta !== undefined ? meta.sessionSig : '';
    let expectedSessionRef: Object | undefined = meta !== undefined ? meta.sessionRef : undefined;
    let checkSessionRef = meta !== undefined;
    if (this.hasSummaryAuthRuntime()) {
      const liveSnap = this.captureSummaryAuthSnapshot(soleTarget, soleTarget === 'default' ? '' : soleTarget, '');
      if (liveSnap === undefined) return undefined;
      if (!expectedSession) expectedSession = liveSnap.sessionSig;
      expectedSessionRef = liveSnap.sessionRef;
      checkSessionRef = true;
    }
    const suffix = '\u0000' + canonicalCachedIssueKey(tracker, host, scope, key);
    const prefix = soleTarget + '\u0000' + expectedSession + '\u0000';
    let found: IssueSummaryEntry | undefined = undefined;
    this.summaryCache.forEach((val: IssueSummaryEntry, cacheKey: string) => {
      if (found !== undefined) return;
      if (cacheKey.startsWith(prefix) && cacheKey.endsWith(suffix)) {
        if (
          checkSessionRef &&
          this.summaryCacheSessionRefs !== undefined &&
          this.summaryCacheSessionRefs.has(cacheKey) &&
          this.summaryCacheSessionRefs.get(cacheKey) !== expectedSessionRef
        ) {
          return;
        }
        found = val;
      }
    });
    return found;
  }

  private async refreshIssueSummaries(
    refs: IssueSummaryRef[],
    targetKeyOverride: string = ''
  ): Promise<IssueSummaryEntry[]> {
    const fetcher = this.fetchIssueSummaries;
    if (fetcher === undefined || !Array.isArray(refs) || refs.length === 0) {
      return [];
    }
    const authRuntimeActive = this.hasSummaryAuthRuntime();
    const batchLimit = typeof ISSUE_SUMMARY_BATCH_LIMIT === 'number' ? ISSUE_SUMMARY_BATCH_LIMIT : 64;
    const groupedByOwner: Map<string, IssueSummaryRef[]> = new Map();
    const ownerAuthByKey: Map<string, IssueSummaryLiveAuthSnapshot> = new Map();
    const ownerOrder: string[] = [];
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
      const ownerKey = this.resolveSummaryOwnerTargetKey(ref, targetKeyOverride);
      if (!ownerKey && (this.entriesByTarget.size > 1 || this.targetMetaByKey.size > 1)) {
        continue;
      }
      const meta = ownerKey ? this.targetMetaByKey.get(ownerKey) : undefined;
      if (meta !== undefined && typeof this.isTargetMetaAuthorized === 'function' && !this.isTargetMetaAuthorized(meta)) {
        continue;
      }
      const effectiveLocalId = (typeof ref.localId === 'string' && ref.localId.trim().length > 0)
        ? ref.localId.trim()
        : (meta !== undefined ? meta.localId : (ownerKey ? (this.targetLocalByKey.get(ownerKey) || (ownerKey === 'default' ? '' : ownerKey)) : ''));
      const effectiveEnvId = (typeof ref.environmentId === 'string' && ref.environmentId.trim().length > 0)
        ? ref.environmentId.trim()
        : (meta !== undefined ? meta.environmentId : '');

      let ownerAuth = ownerAuthByKey.get(ownerKey);
      if (authRuntimeActive) {
        if (ownerAuth === undefined) {
          ownerAuth = this.captureSummaryAuthSnapshot(ownerKey, effectiveLocalId, effectiveEnvId);
          if (ownerAuth === undefined) {
            continue;
          }
          ownerAuthByKey.set(ownerKey, ownerAuth);
        } else if (
          effectiveEnvId.length > 0 &&
          ownerAuth.environmentId.length > 0 &&
          ownerAuth.environmentId !== effectiveEnvId
        ) {
          continue;
        }
      }

      const taggedRef: IssueSummaryRef = {
        projectId: ref.projectId,
        tracker: ref.tracker,
        scope: ref.scope,
        key: ref.key
      };
      if (ref.host !== undefined && ref.host.length > 0) taggedRef.host = ref.host;
      const finalLocalId = ownerAuth !== undefined ? ownerAuth.localId : effectiveLocalId;
      const finalEnvId = ownerAuth !== undefined ? ownerAuth.environmentId : effectiveEnvId;
      if (finalLocalId.length > 0) taggedRef.localId = finalLocalId;
      if (finalEnvId.length > 0) taggedRef.environmentId = finalEnvId;

      let bucket = groupedByOwner.get(ownerKey);
      if (bucket === undefined) {
        bucket = [];
        groupedByOwner.set(ownerKey, bucket);
        ownerOrder.push(ownerKey);
      }
      bucket.push(taggedRef);
    }
    if (ownerOrder.length === 0) {
      return [];
    }

    const seq = (this.summariesSeq || 0) + 1;
    const capturedDetailNavNonce = this.detailNavNonce;
    this.summariesSeq = seq;
    this.summariesLoading = true;
    const resolved: IssueSummaryEntry[] = [];
    let mutatedEntries = false;
    try {
      for (let o = 0; o < ownerOrder.length; o += 1) {
        if (!this.alive || this.summariesSeq !== seq) {
          return [];
        }
        const ownerKey = ownerOrder[o];
        const ownerRefs = groupedByOwner.get(ownerKey) || [];
        const capturedAuth = ownerAuthByKey.get(ownerKey);
        if (authRuntimeActive) {
          if (capturedAuth === undefined || !this.isSummaryAuthSnapshotValid(ownerKey, capturedAuth)) {
            continue;
          }
        }
        const batches = chunkSummaryRefsSafe(ownerRefs, batchLimit);
        const ownerResolved: IssueSummaryBatchPair[] = [];
        for (let i = 0; i < batches.length; i += 1) {
          if (!this.alive || this.summariesSeq !== seq) {
            return [];
          }
          const batch = batches[i];
          const reqProjectId = batch[0].projectId;
          const batchResult = await fetcher(batch);
          if (!this.alive || this.summariesSeq !== seq) {
            return [];
          }
          if (authRuntimeActive) {
            if (capturedAuth === undefined || !this.isSummaryAuthSnapshotValid(ownerKey, capturedAuth)) {
              ownerResolved.length = 0;
              break;
            }
          }
          if (Array.isArray(batchResult)) {
            for (let j = 0; j < batchResult.length; j += 1) {
              const item = batchResult[j];
              if (item !== undefined && item !== null && typeof item.key === 'string' && item.key.trim().length > 0) {
                if (item.projectId !== undefined && item.projectId.length > 0 && item.projectId !== reqProjectId) {
                  continue;
                }
                ownerResolved.push({ projectId: reqProjectId, summary: item });
                resolved.push(item);
              }
            }
          }
        }
        if (ownerResolved.length === 0 || !this.alive || this.summariesSeq !== seq) {
          continue;
        }
        if (authRuntimeActive && (capturedAuth === undefined || !this.isSummaryAuthSnapshotValid(ownerKey, capturedAuth))) {
          continue;
        }
        if (this.summaryCache === undefined) {
          this.summaryCache = new Map();
        }
        const sessionSig = capturedAuth !== undefined ? capturedAuth.sessionSig : '';
        const byScopedKey: Map<string, IssueSummaryEntry> = new Map();
        for (let i = 0; i < ownerResolved.length; i += 1) {
          const pair = ownerResolved[i];
          const summary = pair.summary;
          const scopedKey = scopedCachedIssueKey(
            ownerKey,
            sessionSig,
            pair.projectId,
            summary.tracker,
            summary.host || '',
            summary.scope,
            summary.key
          );
          this.summaryCache.set(scopedKey, summary);
          if (this.summaryCacheSessionRefs === undefined) {
            this.summaryCacheSessionRefs = new Map();
          }
          if (capturedAuth !== undefined) {
            this.summaryCacheSessionRefs.set(scopedKey, capturedAuth.sessionRef);
          }
          byScopedKey.set(scopedKey, summary);
        }
        const existingEntries = ownerKey ? this.entriesByTarget.get(ownerKey) : undefined;
        if (existingEntries !== undefined) {
          let targetChanged = false;
          const nextEntries: IssueListEntry[] = [];
          for (let i = 0; i < existingEntries.length; i += 1) {
            const existing = existingEntries[i];
            const lookupKey = scopedCachedIssueKey(
              ownerKey,
              sessionSig,
              existing.projectId,
              existing.tracker,
              existing.host || '',
              existing.scope,
              existing.key
            );
            const updated = byScopedKey.get(lookupKey);
            if (updated !== undefined) {
              const mergedEntry: IssueListEntry = {
                tracker: updated.tracker,
                host: updated.host || existing.host,
                scope: updated.scope,
                key: updated.key,
                displayKey: updated.displayKey || existing.displayKey,
                title: updated.title,
                url: updated.url || existing.url,
                author: updated.author,
                state: updated.state,
                createdAt: updated.createdAt || existing.createdAt,
                updatedAt: updated.updatedAt || existing.updatedAt,
                closedAt: updated.closedAt,
                assignees: updated.assignees,
                labels: updated.labels,
                commentCount: updated.commentCount,
                projectId: existing.projectId,
                projectTitle: updated.projectTitle || existing.projectTitle
              };
              if (existing.localId !== undefined) mergedEntry.localId = existing.localId;
              if (existing.environmentId !== undefined) mergedEntry.environmentId = existing.environmentId;
              if (existing.environmentLabel !== undefined) mergedEntry.environmentLabel = existing.environmentLabel;
              nextEntries.push(mergedEntry);
              targetChanged = true;
            } else {
              nextEntries.push(existing);
            }
          }
          if (targetChanged) {
            this.entriesByTarget.set(ownerKey, nextEntries);
            mutatedEntries = true;
          }
        }
        if (this.selected !== undefined && ownerKey && this.detailNavNonce === capturedDetailNavNonce) {
          const sel = this.selected;
          const selLocal = sel.localId || '';
          const selEnv = sel.environmentId || '';
          const ownerLocal = capturedAuth !== undefined
            ? capturedAuth.localId
            : (this.targetLocalByKey.get(ownerKey) || (ownerKey === 'default' ? '' : ownerKey));
          const ownerEnv = capturedAuth !== undefined ? capturedAuth.environmentId : '';
          const envMatches = !ownerEnv || !selEnv || selEnv === ownerEnv;
          if (selLocal === ownerLocal && envMatches) {
            const selLookupKey = scopedCachedIssueKey(
              ownerKey,
              sessionSig,
              sel.projectId,
              sel.tracker,
              sel.host || '',
              sel.scope,
              sel.key
            );
            const updatedSel = byScopedKey.get(selLookupKey);
            if (updatedSel !== undefined) {
              const hydrated: IssueListEntry = {
                tracker: updatedSel.tracker,
                host: updatedSel.host || sel.host,
                scope: updatedSel.scope,
                key: updatedSel.key,
                displayKey: updatedSel.displayKey || sel.displayKey,
                title: updatedSel.title || sel.title,
                url: updatedSel.url || sel.url,
                author: updatedSel.author,
                state: updatedSel.state,
                createdAt: updatedSel.createdAt || sel.createdAt,
                updatedAt: updatedSel.updatedAt || sel.updatedAt,
                closedAt: updatedSel.closedAt,
                assignees: updatedSel.assignees,
                labels: updatedSel.labels,
                commentCount: updatedSel.commentCount,
                projectId: sel.projectId,
                projectTitle: updatedSel.projectTitle || sel.projectTitle
              };
              if (sel.localId !== undefined) hydrated.localId = sel.localId;
              if (sel.environmentId !== undefined) hydrated.environmentId = sel.environmentId;
              if (sel.environmentLabel !== undefined) hydrated.environmentLabel = sel.environmentLabel;
              this.selected = hydrated;
              if (this.selectedInitialSummary === undefined && capturedAuth !== undefined) {
                this.selectedInitialSummary = hydrated;
                this.selectedInitialSummaryOwner = {
                  client: capturedAuth.client,
                  generation: capturedAuth.generation,
                  environmentId: capturedAuth.environmentId || capturedAuth.clientEnvironmentId,
                  sessionRef: capturedAuth.sessionRef,
                  sessionSig: capturedAuth.sessionSig,
                  sessionPrincipal: capturedAuth.sessionPrincipal
                };
              }
            }
          }
        }
      }
      if (mutatedEntries && this.alive && this.summariesSeq === seq) {
        this.rebuildEntriesFromCache();
      }
      return resolved;
    } finally {
      if (this.alive && this.summariesSeq === seq) {
        this.summariesLoading = false;
      }
    }
  }

  private entryMetaText(entry: IssueListEntry): string {
    const parts: string[] = [];
    const trackerText = resolveTrackerDisplayLabel(entry.tracker);
    if (trackerText.length > 0) {
      parts.push(trackerText);
    }
    if (entry.assignees.length > 0) {
      const names: string[] = [];
      for (let i = 0; i < entry.assignees.length && i < 2; i += 1) {
        names.push(entry.assignees[i].login);
      }
      parts.push('指派 ' + names.join('、') + (entry.assignees.length > 2 ? ' +' + String(entry.assignees.length - 2) : ''));
    } else if (entry.author !== null) {
      parts.push(entry.author.login);
    }
    if (entry.commentCount > 0) {
      parts.push(String(entry.commentCount) + ' 评论');
    }
    if (!this.projectId) {
      if (this.multiEnvironmentMode && entry.environmentLabel) {
        parts.push(entry.environmentLabel + ' · ' + entry.projectTitle);
      } else if (entry.projectTitle) {
        parts.push(entry.projectTitle);
      }
    }
    return parts.join(' · ');
  }

  private entryTimeText(entry: IssueListEntry): string {
    const iso = this.sortOrder === 'created' ? entry.createdAt : (entry.updatedAt || entry.createdAt);
    return iso ? relativeTime(iso, this.nowMs) : '';
  }

  private previewLabels(entry: IssueListEntry): IssueLabel[] {
    return entry.labels.slice(0, 2);
  }

  private selectedClient(): T3Client | undefined {
    if (this.selected === undefined) return undefined;
    return this.resolveClient(this.selected.localId || this.activeLocalId || '');
  }

  @Builder
  embeddedHeader() {
    Column({ space: 6 }) {
      Row({ space: Space.xs }) {
        Row({ space: 2 }) {
          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Text('拉取请求')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.muted'))
              .maxLines(1)
          }
          .height(30)
          .padding({ left: 12, right: 12 })
          .borderRadius(Radius.full)
          .backgroundColor(Color.Transparent)
          .accessibilityText('切换到拉取请求')
          .onClick(() => this.onSwitchToPulls())

          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Text('议题')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontWeight(Weight.semibold)
              .fontColor($r('app.color.ink'))
              .maxLines(1)
          }
          .height(30)
          .padding({ left: 12, right: 12 })
          .borderRadius(Radius.full)
          .backgroundColor($r('app.color.card'))
          .accessibilityText('议题，已选中')
        }
        .height(36)
        .padding(3)
        .borderRadius(Radius.full)
        .backgroundColor($r('app.color.tab_bar_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })

        Blank()

        if (this.canCreateIssue) {
          IconButton({
            icon: $r('app.media.ui_plus'),
            label: '新建议题',
            onTap: () => this.openCreateSheet()
          })
        }

        Stack({ alignContent: Alignment.TopEnd }) {
          IconButton({
            icon: $r('app.media.ui_filter'),
            label: this.hasActiveFilter ? '筛选议题（已启用）' : '筛选议题',
            onTap: () => this.openFilterSheet()
          })
          if (this.hasActiveFilter) {
            Circle()
              .width(6)
              .height(6)
              .fill($r('app.color.primary'))
              .margin({ top: 7, right: 7 })
              .hitTestBehavior(HitTestMode.None)
          }
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Row({ space: 4 }) {
        Text(this.scopeSummaryText)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor(this.hasActiveFilter ? $r('app.color.primary_text') : $r('app.color.muted'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .flexShrink(1)
        if (this.canFilterScopeFlag) {
          Image($r('app.media.ui_chevron_down'))
            .width(10)
            .height(10)
            .opacity(0.6)
            .flexShrink(0)
            .accessibilityLevel('no')
        }
      }
      .constraintSize({ maxWidth: '100%' })
      .clip(true)
      .alignItems(VerticalAlign.Center)
      .onClick(() => {
        if (this.canFilterScopeFlag) this.openFilterSheet();
      })
    }
    .width('100%')
    .padding({ left: Space.page, right: Space.xs, top: Space.xs, bottom: Space.xxs })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  standaloneHeader() {
    TopBar({
      title: '议题',
      subtitle: this.scopeSummaryText,
      showBack: true,
      closeStyle: true,
      backLabel: '关闭议题',
      onBack: () => this.onBack()
    }) {
      if (this.canCreateIssue) {
        IconButton({
          icon: $r('app.media.ui_plus'),
          label: '新建议题',
          onTap: () => this.openCreateSheet()
        })
      }
      Stack({ alignContent: Alignment.TopEnd }) {
        IconButton({
          icon: $r('app.media.ui_filter'),
          label: this.hasActiveFilter ? '筛选议题（已启用）' : '筛选议题',
          onTap: () => this.openFilterSheet()
        })
        if (this.hasActiveFilter) {
          Circle()
            .width(6)
            .height(6)
            .fill($r('app.color.primary'))
            .margin({ top: 7, right: 7 })
            .hitTestBehavior(HitTestMode.None)
        }
      }
    }
  }

  @Builder
  listView() {
    Column({ space: Space.xs }) {
      Row({ space: 2 }) {
        ForEach(
          STATE_OPTIONS,
          (opt: IssueStateOption) => {
            Button({ type: ButtonType.Normal, stateEffect: true }) {
              Text(opt.label)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontWeight(this.stateFilter === opt.value ? Weight.semibold : Weight.regular)
                .fontColor(this.stateFilter === opt.value ? $r('app.color.ink') : $r('app.color.muted'))
                .maxLines(1)
            }
            .layoutWeight(1)
            .height(34)
            .borderRadius(7)
            .backgroundColor(this.stateFilter === opt.value ? $r('app.color.card') : Color.Transparent)
            .accessibilityText(opt.label + (this.stateFilter === opt.value ? '，已选中' : ''))
            .onClick(() => {
              if (this.stateFilter === opt.value) return;
              this.stateFilter = opt.value;
              this.syncViewState();
              void this.loadList(false);
            })
          },
          (opt: IssueStateOption, index: number) =>
            safeJsonKey(['state-tab', opt.value, opt.label, this.stateFilter === opt.value ? 1 : 0], index)
        )
      }
      .width('100%')
      .padding(2)
      .backgroundColor($r('app.color.group'))
      .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: 9 })
      .borderRadius(9)

      if (this.savedViewChips.length > 0) {
        Scroll() {
          Row({ space: Space.xs }) {
            ForEach(
              this.savedViewChips,
              (chip: IssueSavedViewChip) => {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Row({ space: 4 }) {
                    Text(chip.displayLabel)
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontWeight(chip.active || chip.modified ? Weight.semibold : Weight.medium)
                      .fontColor(chip.active || chip.modified ? $r('app.color.primary_text') : $r('app.color.ink'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .flexShrink(1)
                  }
                  .constraintSize({ maxWidth: '100%' })
                  .clip(true)
                  .alignItems(VerticalAlign.Center)
                }
                .height(30)
                .padding({ left: 10, right: 10 })
                .constraintSize({ maxWidth: 220 })
                .clip(true)
                .backgroundColor(chip.active || chip.modified ? $r('app.color.info_bg') : $r('app.color.card'))
                .border({
                  width: Sizes.hairline,
                  color: chip.active || chip.modified ? $r('app.color.primary') : $r('app.color.border'),
                  radius: Radius.full
                })
                .borderRadius(Radius.full)
                .onClick(() => this.applySavedView(chip.view))
              },
              (chip: IssueSavedViewChip, index: number) =>
                safeJsonKey([
                  'sv',
                  chip.view.id,
                  chip.view.name,
                  chip.active ? 1 : 0,
                  chip.modified ? 1 : 0
                ], index)
            )
          }
          .alignItems(VerticalAlign.Center)
        }
        .scrollable(ScrollDirection.Horizontal)
        .scrollBar(BarState.Off)
        .align(Alignment.Start)
        .width('100%')
      }

      if (this.canFilterScopeFlag || this.hasActiveAdvancedFilter) {
        Scroll() {
          Row({ space: Space.xs }) {
            if (this.canFilterScopeFlag) {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: 5 }) {
                  Image($r('app.media.ui_folder'))
                    .width(13)
                    .height(13)
                    .opacity(0.75)
                    .flexShrink(0)
                    .accessibilityLevel('no')
                  Text(this.projectFilterChipText)
                    .fontSize(FontSize.caption)
                    .fontWeight(this.selectedProjectKey.length > 0 ? Weight.semibold : Weight.medium)
                    .fontColor(this.selectedProjectKey.length > 0 ? $r('app.color.primary_text') : $r('app.color.ink'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .flexShrink(1)
                  Image($r('app.media.ui_chevron_down'))
                    .width(10)
                    .height(10)
                    .opacity(0.6)
                    .flexShrink(0)
                    .accessibilityLevel('no')
                }
                .constraintSize({ maxWidth: '100%' })
                .clip(true)
                .alignItems(VerticalAlign.Center)
              }
              .height(32)
              .padding({ left: 10, right: 10 })
              .constraintSize({ maxWidth: 220 })
              .clip(true)
              .backgroundColor(this.selectedProjectKey.length > 0 ? $r('app.color.info_bg') : $r('app.color.card'))
              .border({
                width: Sizes.hairline,
                color: this.selectedProjectKey.length > 0 ? $r('app.color.primary') : $r('app.color.border'),
                radius: Radius.full
              })
              .borderRadius(Radius.full)
              .onClick(() => this.openFilterSheet())

              if (this.multiEnvironmentMode) {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Row({ space: 5 }) {
                    Image($r('app.media.ui_env_desktop'))
                      .width(13)
                      .height(13)
                      .opacity(0.75)
                      .flexShrink(0)
                      .accessibilityLevel('no')
                    Text(this.envFilterChipText)
                      .fontSize(FontSize.caption)
                      .fontWeight(this.selectedEnvLocalId.length > 0 ? Weight.semibold : Weight.medium)
                      .fontColor(this.selectedEnvLocalId.length > 0 ? $r('app.color.primary_text') : $r('app.color.ink'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .flexShrink(1)
                    Image($r('app.media.ui_chevron_down'))
                      .width(10)
                      .height(10)
                      .opacity(0.6)
                      .flexShrink(0)
                      .accessibilityLevel('no')
                  }
                  .constraintSize({ maxWidth: '100%' })
                  .clip(true)
                  .alignItems(VerticalAlign.Center)
                }
                .height(32)
                .padding({ left: 10, right: 10 })
                .constraintSize({ maxWidth: 200 })
                .clip(true)
                .backgroundColor(this.selectedEnvLocalId.length > 0 ? $r('app.color.info_bg') : $r('app.color.card'))
                .border({
                  width: Sizes.hairline,
                  color: this.selectedEnvLocalId.length > 0 ? $r('app.color.primary') : $r('app.color.border'),
                  radius: Radius.full
                })
                .borderRadius(Radius.full)
                .onClick(() => this.openFilterSheet())
              }
            }

            if (this.hasActiveAdvancedFilter) {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: 4 }) {
                  Text(this.advancedFilterSummaryText)
                    .fontSize(FontSize.caption)
                    .fontWeight(Weight.semibold)
                    .fontColor($r('app.color.primary_text'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .flexShrink(1)
                }
                .constraintSize({ maxWidth: '100%' })
                .clip(true)
                .alignItems(VerticalAlign.Center)
              }
              .height(32)
              .padding({ left: 10, right: 10 })
              .constraintSize({ maxWidth: 240 })
              .clip(true)
              .backgroundColor($r('app.color.info_bg'))
              .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.full })
              .borderRadius(Radius.full)
              .onClick(() => this.openFilterSheet())
            }

            if (this.hasActiveFilter) {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Text('清除筛选')
                  .fontSize(FontSize.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.muted'))
                  .maxLines(1)
              }
              .height(32)
              .padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
              .borderRadius(Radius.full)
              .onClick(() => {
                this.resetAllFilters();
                this.cursorsByTarget.clear();
                this.hasMorePages = false;
                void this.loadList(false);
              })
            }
          }
          .alignItems(VerticalAlign.Center)
        }
        .scrollable(ScrollDirection.Horizontal)
        .scrollBar(BarState.Off)
        .align(Alignment.Start)
        .width('100%')
      }

      Row({ space: Space.xs }) {
        Image($r('app.media.ui_search'))
          .width(16)
          .height(16)
          .opacity(0.6)
          .accessibilityLevel('no')
        TextInput({ placeholder: '搜索议题标题或编号', text: this.query })
          .layoutWeight(1)
          .height(40)
          .fontSize(FontSize.body)
          .fontColor($r('app.color.ink'))
          .placeholderColor($r('app.color.placeholder'))
          .backgroundColor(Color.Transparent)
          .padding(0)
          .onChange((value: string) => {
            this.onSearchQueryChange(value);
          })
          .onSubmit(() => {
            this.submitSearchQuery();
          })
        if (this.query.length > 0) {
          IconButton({
            icon: $r('app.media.ui_close'),
            label: '清除搜索词',
            iconSize: 16,
            onTap: () => {
              this.onSearchQueryChange('');
              this.submitSearchQuery();
            }
          })
        }
        AppButton({
          label: '搜索',
          kind: 'text',
          compact: true,
          disabled: this.loading && this.query === this.requestedQuery,
          onTap: () => {
            this.submitSearchQuery();
          }
        })
      }
      .width('100%')
      .padding({ left: Space.sm, right: 6, top: 4, bottom: 4 })
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.card)
      .alignItems(VerticalAlign.Center)

      if (this.trackerNotices.length > 0) {
        Column({ space: Space.xs }) {
          ForEach(
            this.trackerNotices,
            (notice: IssueTrackerNotice) => {
              Text(notice.text)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.warning'))
                .width('100%')
            },
            (notice: IssueTrackerNotice, index: number) =>
              safeJsonKey(['tr-notice', notice.key, notice.text], index)
          )
          Row() {
            AppButton({
              label: '去设置配置追踪器',
              kind: 'secondary',
              compact: true,
              onTap: () => this.onOpenTrackerSettings()
            })
          }
          .width('100%')
        }
        .width('100%')
        .padding(Space.sm)
        .backgroundColor($r('app.color.warning_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.card })
        .borderRadius(Radius.card)
        .alignItems(HorizontalAlign.Start)
      }

      if (this.error.length > 0) {
        Row({ space: Space.xs }) {
          Text(this.error)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.danger'))
            .layoutWeight(1)
          AppButton({
            label: '重试',
            kind: 'secondary',
            compact: true,
            onTap: () => {
              void this.loadList(true);
            }
          })
        }
        .width('100%')
        .padding(Space.sm)
        .backgroundColor($r('app.color.danger_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.card })
        .borderRadius(Radius.card)
        .alignItems(VerticalAlign.Center)
      }

      if (this.partialErrors.length > 0) {
        Column({ space: 4 }) {
          ForEach(
            this.partialErrors,
            (msg: string) => {
              Text(msg)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.danger'))
                .width('100%')
            },
            (msg: string, index: number) => safeJsonKey(['err-notice', index, msg], index)
          )
        }
        .width('100%')
        .padding(Space.xs)
        .backgroundColor($r('app.color.danger_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
        .borderRadius(Radius.tool)
      }

      if (this.loading && this.filteredEntries.length > 0) {
        Row({ space: Space.xs }) {
          LoadingProgress().width(14).height(14).color($r('app.color.muted'))
          Text('正在刷新议题…')
            .fontSize(FontSize.caption)
            .fontColor($r('app.color.muted'))
        }
        .width('100%')
        .padding({ left: Space.xxs })
        .alignItems(VerticalAlign.Center)
      }

      if (this.filteredEntries.length > 0 || this.hasMorePages) {
        List({ space: 0 }) {
          ForEach(
            this.filteredEntries,
            (entry: IssueListEntry) => {
              ListItem() {
                Column({ space: 5 }) {
                  Row({ space: Space.xs }) {
                    StatusBadge({
                      text: issueStatusPresentation(entry.state).label,
                      tone: issueStatusPresentation(entry.state).tone
                    })
                    Text(issueDisplayScopeKey(entry.scope, entry.displayKey))
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                    if (this.entryTimeText(entry).length > 0) {
                      Text(this.entryTimeText(entry))
                        .fontSize(FontSize.caption)
                        .lineHeight(LineHeight.caption)
                        .fontColor($r('app.color.muted_tertiary'))
                        .flexShrink(0)
                    }
                  }
                  .width('100%')
                  .alignItems(VerticalAlign.Center)

                  Text(entry.title)
                    .fontSize(FontSize.body)
                    .lineHeight(LineHeight.body)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')

                  if (entry.labels.length > 0) {
                    Flex({ wrap: FlexWrap.Wrap }) {
                      ForEach(
                        this.previewLabels(entry),
                        (lbl: IssueLabel) => {
                          Row({ space: 4 }) {
                            if (safeLabelHexColor(lbl.color).length > 0) {
                              Row()
                                .width(7)
                                .height(7)
                                .borderRadius(Radius.full)
                                .backgroundColor(safeLabelHexColor(lbl.color))
                                .flexShrink(0)
                            }
                            Text(lbl.name)
                              .fontSize(FontSize.badge)
                              .lineHeight(LineHeight.badge)
                              .fontColor($r('app.color.ink'))
                              .maxLines(1)
                              .textOverflow({ overflow: TextOverflow.Ellipsis })
                              .flexShrink(1)
                          }
                          .height(22)
                          .padding({ left: 8, right: 8 })
                          .margin({ right: 5, bottom: 2 })
                          .constraintSize({ maxWidth: '100%' })
                          .clip(true)
                          .backgroundColor($r('app.color.control'))
                          .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
                          .borderRadius(Radius.full)
                          .alignItems(VerticalAlign.Center)
                        },
                        (lbl: IssueLabel, lIndex: number) =>
                          safeJsonKey(['row-lbl', issueRowIdentity(entry), lbl.name, lbl.color ?? ''], lIndex)
                      )

                      if (entry.labels.length > 2) {
                        Row() {
                          Text('+' + String(entry.labels.length - 2))
                            .fontSize(FontSize.badge)
                            .lineHeight(LineHeight.badge)
                            .fontColor($r('app.color.muted'))
                        }
                        .height(22)
                        .padding({ left: 7, right: 7 })
                        .margin({ bottom: 2 })
                        .backgroundColor($r('app.color.control'))
                        .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
                        .borderRadius(Radius.full)
                        .alignItems(VerticalAlign.Center)
                      }
                    }
                    .width('100%')
                  }

                  if (this.entryMetaText(entry).length > 0) {
                    Text(this.entryMetaText(entry))
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .width('100%')
                  }
                }
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                .constraintSize({ minHeight: Sizes.listRowMin })
                .alignItems(HorizontalAlign.Start)
                .onClick(() => this.openIssueEntry(entry))
              }
            },
            (entry: IssueListEntry, index: number) =>
              safeJsonKey([
                'row',
                issueRowIdentity(entry),
                entry.state.category,
                entry.state.name,
                entry.state.closeReason ?? '',
                entry.displayKey,
                entry.title,
                entry.updatedAt,
                entry.createdAt,
                entry.commentCount,
                entry.author?.login ?? '',
                assigneeLoginsSignature(entry),
                labelNamesSignature(entry.labels),
                entry.environmentLabel ?? '',
                entry.projectTitle,
                this.sortOrder,
                this.nowMinute,
                this.refreshTick
              ], index)
          )

          if (this.hasMorePages) {
            ListItem() {
              Column() {
                AppButton({
                  label: this.loadingMore ? '正在加载更多…' : '加载更多',
                  kind: 'secondary',
                  compact: true,
                  fill: true,
                  loading: this.loadingMore,
                  disabled: this.loadingMore || this.loading,
                  onTap: () => {
                    void this.loadMore();
                  }
                })
              }
              .width('100%')
              .padding(Space.sm)
            }
          }
        }
        .width('100%')
        .layoutWeight(1)
        .backgroundColor($r('app.color.card'))
        .borderRadius({ topLeft: Radius.card, topRight: Radius.card })
        .cachedCount(4, true)
        .clipContent(ContentClipMode.SAFE_AREA)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
        .divider({ strokeWidth: Sizes.hairline, color: $r('app.color.separator') })
        .contentEndOffset(this.embedded ? this.bottomInset : Space.md)
      } else if (this.loading) {
        GroupCard() {
          Row({ space: Space.xs }) {
            LoadingProgress().width(18).height(18).color($r('app.color.muted'))
            Text('正在加载议题…')
              .fontSize(FontSize.callout)
              .fontColor($r('app.color.muted'))
          }
          .width('100%')
          .justifyContent(FlexAlign.Center)
          .padding(Space.lg)
        }
      } else if (this.error.length === 0) {
        GroupCard() {
          Column({ space: Space.xs }) {
            Text(this.emptyTitleText)
              .fontSize(FontSize.callout)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.ink'))
              .width('100%')
              .textAlign(TextAlign.Center)
            if (this.emptyDetailText.length > 0) {
              Text(this.emptyDetailText)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .textAlign(TextAlign.Center)
            }
            Row({ space: Space.xs }) {
              AppButton({
                label: '刷新',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  void this.loadList(true);
                }
              })
              AppButton({
                label: '配置追踪器',
                kind: 'text',
                compact: true,
                onTap: () => this.onOpenTrackerSettings()
              })
            }
            .padding({ top: Space.xxs })
          }
          .width('100%')
          .padding(Space.lg)
          .alignItems(HorizontalAlign.Center)
        }
      }
    }
    .width('100%')
    .layoutWeight(1)
    .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: 0 })
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
  }

  @Builder
  filterSheetView() {
    Column({ space: 0 }) {
      TopBar({
        title: '筛选与视图',
        showBack: true,
        closeStyle: true,
        backLabel: '关闭筛选',
        onBack: () => this.cancelFilterSheet()
      }) {
        if (this.hasActiveFilter) {
          AppButton({
            label: '重置',
            kind: 'text',
            compact: true,
            onTap: () => {
              this.resetAllFilters();
              this.rebuildMergedFilterCandidates();
              void this.loadFilterCandidates();
            }
          })
        }
      }

      Scroll() {
        Column({ space: Space.sm }) {
          if (!this.projectId && this.enabledEnvs.length > 1) {
            GroupCard({ title: '环境' }) {
              Row({ space: Space.sm }) {
                Text('全部环境')
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .layoutWeight(1)
                if (this.selectedEnvLocalId.length === 0) {
                  Text('✓')
                    .fontSize(FontSize.headline)
                    .fontWeight(Weight.semibold)
                    .fontColor($r('app.color.primary_text'))
                }
              }
              .width('100%')
              .constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .alignItems(VerticalAlign.Center)
              .onClick(() => {
                this.selectFilterEnvironment('');
              })

              ForEach(
                this.enabledEnvs,
                (env: EnvironmentEntry) => {
                  Row({ space: Space.sm }) {
                    Column({ space: 2 }) {
                      Text(env.label || env.environmentId)
                        .fontSize(FontSize.body)
                        .fontColor($r('app.color.ink'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .width('100%')
                      Text(this.resolveClient(env.localId)?.ready === true ? '已连接' : '未连接')
                        .fontSize(FontSize.caption)
                        .fontColor($r('app.color.muted'))
                        .width('100%')
                    }
                    .layoutWeight(1)
                    .alignItems(HorizontalAlign.Start)

                    if (this.selectedEnvLocalId === env.localId) {
                      Text('✓')
                        .fontSize(FontSize.headline)
                        .fontWeight(Weight.semibold)
                        .fontColor($r('app.color.primary_text'))
                    }
                  }
                  .width('100%')
                  .constraintSize({ minHeight: Sizes.formRowMin })
                  .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
                  .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                  .alignItems(VerticalAlign.Center)
                  .onClick(() => {
                    this.selectFilterEnvironment(env.localId);
                  })
                },
                (env: EnvironmentEntry, index: number) =>
                  safeJsonKey([
                    'f-env',
                    env.localId,
                    env.label,
                    this.selectedEnvLocalId === env.localId ? 1 : 0,
                    this.resolveClient(env.localId)?.ready === true ? 1 : 0
                  ], index)
              )
            }
          }

          if (!this.projectId) {
            GroupCard({ title: '项目' }) {
              Row({ space: Space.sm }) {
                Text('所有项目')
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .layoutWeight(1)
                if (this.selectedProjectKey.length === 0) {
                  Text('✓')
                    .fontSize(FontSize.headline)
                    .fontWeight(Weight.semibold)
                    .fontColor($r('app.color.primary_text'))
                }
              }
              .width('100%')
              .constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .alignItems(VerticalAlign.Center)
              .onClick(() => {
                this.selectFilterProject('');
              })

              ForEach(
                this.projectChoiceRows,
                (choice: PullRequestProjectChoice) => {
                  Row({ space: Space.sm }) {
                    Column({ space: 2 }) {
                      Text(choice.title)
                        .fontSize(FontSize.body)
                        .fontColor($r('app.color.ink'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .width('100%')
                      if (choice.repository.length > 0) {
                        Text(choice.repository)
                          .fontSize(FontSize.caption)
                          .fontColor($r('app.color.muted'))
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .width('100%')
                      }
                    }
                    .layoutWeight(1)
                    .alignItems(HorizontalAlign.Start)

                    if (this.selectedProjectKey === choice.key) {
                      Text('✓')
                        .fontSize(FontSize.headline)
                        .fontWeight(Weight.semibold)
                        .fontColor($r('app.color.primary_text'))
                    }
                  }
                  .width('100%')
                  .constraintSize({ minHeight: Sizes.formRowMin })
                  .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
                  .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                  .alignItems(VerticalAlign.Center)
                  .onClick(() => {
                    this.selectFilterProject(choice.key, choice.localId);
                  })
                },
                (choice: PullRequestProjectChoice, index: number) =>
                  safeJsonKey([
                    'f-proj',
                    choice.key,
                    choice.title,
                    choice.repository,
                    this.selectedProjectKey === choice.key ? 1 : 0
                  ], index)
              )
            }
          }

          GroupCard({ title: '状态、参与与排序' }) {
            Column({ space: Space.xs }) {
              Text('状态')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(
                  STATE_OPTIONS,
                  (opt: IssueStateOption) => {
                    Button({ type: ButtonType.Normal, stateEffect: true }) {
                      Text(opt.label)
                        .fontSize(FontSize.caption)
                        .fontWeight(this.stateFilter === opt.value ? Weight.semibold : Weight.medium)
                        .fontColor(this.stateFilter === opt.value ? $r('app.color.primary_text') : $r('app.color.ink'))
                    }
                    .height(32)
                    .padding({ left: 12, right: 12 })
                    .margin({ right: 6, bottom: 6 })
                    .backgroundColor(this.stateFilter === opt.value ? $r('app.color.info_bg') : $r('app.color.control'))
                    .border({
                      width: Sizes.hairline,
                      color: this.stateFilter === opt.value ? $r('app.color.primary') : $r('app.color.border'),
                      radius: Radius.full
                    })
                    .borderRadius(Radius.full)
                    .onClick(() => {
                      this.stateFilter = opt.value;
                      this.syncViewState();
                    })
                  },
                  (opt: IssueStateOption, index: number) =>
                    safeJsonKey(['f-state', opt.value, this.stateFilter === opt.value ? 1 : 0], index)
                )
              }
              .width('100%')

              Text('参与角色')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(
                  INVOLVEMENT_OPTIONS,
                  (opt: IssueInvolvementOption) => {
                    Button({ type: ButtonType.Normal, stateEffect: true }) {
                      Text(opt.label)
                        .fontSize(FontSize.caption)
                        .fontWeight(this.involvementFilter === opt.value ? Weight.semibold : Weight.medium)
                        .fontColor(
                          this.involvementFilter === opt.value ? $r('app.color.primary_text') : $r('app.color.ink')
                        )
                    }
                    .height(32)
                    .padding({ left: 12, right: 12 })
                    .margin({ right: 6, bottom: 6 })
                    .backgroundColor(
                      this.involvementFilter === opt.value ? $r('app.color.info_bg') : $r('app.color.control')
                    )
                    .border({
                      width: Sizes.hairline,
                      color: this.involvementFilter === opt.value ? $r('app.color.primary') : $r('app.color.border'),
                      radius: Radius.full
                    })
                    .borderRadius(Radius.full)
                    .onClick(() => {
                      this.involvementFilter = opt.value;
                      this.syncViewState();
                    })
                  },
                  (opt: IssueInvolvementOption, index: number) =>
                    safeJsonKey(['f-inv', opt.value, this.involvementFilter === opt.value ? 1 : 0], index)
                )
              }
              .width('100%')

              Text('排序方式')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(
                  SORT_OPTIONS,
                  (opt: IssueSortOption) => {
                    Button({ type: ButtonType.Normal, stateEffect: true }) {
                      Text(opt.label)
                        .fontSize(FontSize.caption)
                        .fontWeight(this.sortOrder === opt.value ? Weight.semibold : Weight.medium)
                        .fontColor(this.sortOrder === opt.value ? $r('app.color.primary_text') : $r('app.color.ink'))
                    }
                    .height(32)
                    .padding({ left: 12, right: 12 })
                    .margin({ right: 6, bottom: 6 })
                    .backgroundColor(this.sortOrder === opt.value ? $r('app.color.info_bg') : $r('app.color.control'))
                    .border({
                      width: Sizes.hairline,
                      color: this.sortOrder === opt.value ? $r('app.color.primary') : $r('app.color.border'),
                      radius: Radius.full
                    })
                    .borderRadius(Radius.full)
                    .onClick(() => {
                      this.sortOrder = opt.value;
                      this.syncViewState();
                    })
                  },
                  (opt: IssueSortOption, index: number) =>
                    safeJsonKey(['f-sort', opt.value, this.sortOrder === opt.value ? 1 : 0], index)
                )
              }
              .width('100%')
            }
            .width('100%')
            .padding(Space.sm)
            .alignItems(HorizontalAlign.Start)
          }

          GroupCard({ title: '按标签与经办人筛选' }) {
            Column({ space: Space.xs }) {
              if (this.filterCandidatesLoading) {
                Row({ space: Space.xs }) {
                  LoadingProgress().width(14).height(14).color($r('app.color.muted'))
                  Text('正在加载标签与经办人候选…')
                    .fontSize(FontSize.caption)
                    .fontColor($r('app.color.muted'))
                }
                .width('100%')
              }
              if (this.filterCandidatesError.length > 0) {
                Text(this.filterCandidatesError)
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.danger'))
                  .width('100%')
              }

              Text('标签（可多选）')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
              if (this.filterCandidateLabels.length === 0 && !this.filterCandidatesLoading && this.filterCandidatesError.length === 0) {
                Text('当前范围暂无可选标签')
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted_tertiary'))
                  .width('100%')
              } else {
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(
                    this.filterCandidateLabels,
                    (cand: IssueLabelCandidate) => {
                      Button({ type: ButtonType.Normal, stateEffect: true }) {
                        Row({ space: 4 }) {
                          if (safeLabelHexColor(cand.color).length > 0) {
                            Row()
                              .width(7)
                              .height(7)
                              .borderRadius(Radius.full)
                              .backgroundColor(safeLabelHexColor(cand.color))
                              .flexShrink(0)
                          }
                          Text(cand.name)
                            .fontSize(FontSize.caption)
                            .fontWeight(this.labelFilters.includes(cand.name) ? Weight.semibold : Weight.medium)
                            .fontColor(
                              this.labelFilters.includes(cand.name) ? $r('app.color.primary_text') : $r('app.color.ink')
                            )
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                            .flexShrink(1)
                        }
                        .constraintSize({ maxWidth: '100%' })
                        .clip(true)
                        .alignItems(VerticalAlign.Center)
                      }
                      .height(30)
                      .padding({ left: 10, right: 10 })
                      .margin({ right: 6, bottom: 6 })
                      .constraintSize({ maxWidth: '100%' })
                      .clip(true)
                      .backgroundColor(
                        this.labelFilters.includes(cand.name) ? $r('app.color.info_bg') : $r('app.color.control')
                      )
                      .border({
                        width: Sizes.hairline,
                        color: this.labelFilters.includes(cand.name) ? $r('app.color.primary') : $r('app.color.border'),
                        radius: Radius.full
                      })
                      .borderRadius(Radius.full)
                      .onClick(() => this.toggleFilterLabel(cand.name))
                    },
                    (cand: IssueLabelCandidate, index: number) =>
                      safeJsonKey([
                        'f-lbl',
                        cand.name,
                        cand.color ?? '',
                        this.labelFilters.includes(cand.name) ? 1 : 0
                      ], index)
                  )
                }
                .width('100%')
              }

              Text('经办人（单选）')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ top: Space.xxs })

              TextInput({ placeholder: '搜索经办人…', text: this.filterAssigneeSearchQuery })
                .width('100%')
                .height(36)
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor($r('app.color.control'))
                .borderRadius(Radius.tool)
                .padding({ left: 10, right: 10 })
                .onChange((val: string) => this.onFilterAssigneeSearchChange(val))

              Flex({ wrap: FlexWrap.Wrap }) {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Text('不限')
                    .fontSize(FontSize.caption)
                    .fontWeight(this.assigneeFilter === null ? Weight.semibold : Weight.medium)
                    .fontColor(this.assigneeFilter === null ? $r('app.color.primary_text') : $r('app.color.ink'))
                }
                .height(30)
                .padding({ left: 10, right: 10 })
                .margin({ right: 6, bottom: 6 })
                .backgroundColor(this.assigneeFilter === null ? $r('app.color.info_bg') : $r('app.color.control'))
                .border({
                  width: Sizes.hairline,
                  color: this.assigneeFilter === null ? $r('app.color.primary') : $r('app.color.border'),
                  radius: Radius.full
                })
                .borderRadius(Radius.full)
                .onClick(() => this.pickFilterAssignee(null))

                ForEach(
                  this.filteredFilterAssignees,
                  (cand: IssueAssigneeCandidate) => {
                    Button({ type: ButtonType.Normal, stateEffect: true }) {
                      Row({ space: 4 }) {
                        Text(cand.name !== null && cand.name.trim().length > 0 ? cand.name : cand.login)
                          .fontSize(FontSize.caption)
                          .fontWeight(
                            this.assigneeFilter !== null && this.assigneeFilter.login === cand.login
                              ? Weight.semibold
                              : Weight.medium
                          )
                          .fontColor(
                            this.assigneeFilter !== null && this.assigneeFilter.login === cand.login
                              ? $r('app.color.primary_text')
                              : $r('app.color.ink')
                          )
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .flexShrink(1)
                      }
                      .constraintSize({ maxWidth: '100%' })
                      .clip(true)
                      .alignItems(VerticalAlign.Center)
                    }
                    .height(30)
                    .padding({ left: 10, right: 10 })
                    .margin({ right: 6, bottom: 6 })
                    .constraintSize({ maxWidth: '100%' })
                    .clip(true)
                    .backgroundColor(
                      this.assigneeFilter !== null && this.assigneeFilter.login === cand.login
                        ? $r('app.color.info_bg')
                        : $r('app.color.control')
                    )
                    .border({
                      width: Sizes.hairline,
                      color: this.assigneeFilter !== null && this.assigneeFilter.login === cand.login
                        ? $r('app.color.primary')
                        : $r('app.color.border'),
                      radius: Radius.full
                    })
                    .borderRadius(Radius.full)
                    .onClick(() => this.pickFilterAssignee(cand))
                  },
                  (cand: IssueAssigneeCandidate, index: number) =>
                    safeJsonKey([
                      'f-asg',
                      cand.id,
                      cand.login,
                      cand.name ?? '',
                      this.assigneeFilter !== null && this.assigneeFilter.login === cand.login ? 1 : 0
                    ], index)
                )
              }
              .width('100%')
            }
            .width('100%')
            .padding(Space.sm)
            .alignItems(HorizontalAlign.Start)
          }

          GroupCard({ title: '已保存视图' }) {
            Column({ space: Space.xs }) {
              Row({ space: Space.xs }) {
                TextInput({ placeholder: '为当前筛选命名…', text: this.saveViewName })
                  .layoutWeight(1)
                  .height(38)
                  .maxLength(ISSUE_SAVED_VIEW_MAX_NAME)
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .backgroundColor($r('app.color.control'))
                  .borderRadius(Radius.tool)
                  .padding({ left: 10, right: 10 })
                  .onChange((val: string) => this.onSaveViewNameChange(val))
                AppButton({
                  label: '保存视图',
                  kind: 'primary',
                  compact: true,
                  onTap: () => {
                    void this.saveCurrentAsView(undefined);
                  }
                })
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)

              if (this.activeSavedViewModified && this.activeSavedViewId.length > 0) {
                AppButton({
                  label: '更新当前已修改视图',
                  kind: 'secondary',
                  compact: true,
                  fill: true,
                  onTap: () => {
                    void this.saveCurrentAsView(this.activeSavedViewId);
                  }
                })
              }

              if (this.filterNotice.length > 0) {
                Text(this.filterNotice)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.danger'))
                  .width('100%')
                  .padding(Space.xs)
                  .backgroundColor($r('app.color.danger_bg'))
                  .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
                  .borderRadius(Radius.tool)
              }

              if (this.hiddenLegacySavedViewCount > 0) {
                Row({ space: Space.xs }) {
                  Text('有 ' + String(this.hiddenLegacySavedViewCount) + ' 个旧版未绑定账号视图已隐藏')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .layoutWeight(1)
                  AppButton({
                    label: '清理旧版视图',
                    kind: 'text',
                    compact: true,
                    onTap: () => {
                      void this.clearHiddenLegacySavedViews();
                    }
                  })
                }
                .width('100%')
                .alignItems(VerticalAlign.Center)
              }

              if (this.savedViewChips.length > 0) {
                ForEach(
                  this.savedViewChips,
                  (chip: IssueSavedViewChip) => {
                    Row({ space: Space.xs }) {
                      Text(chip.displayLabel)
                        .fontSize(FontSize.body)
                        .fontWeight(chip.active ? Weight.semibold : Weight.regular)
                        .fontColor(chip.active ? $r('app.color.primary_text') : $r('app.color.ink'))
                        .layoutWeight(1)
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .onClick(() => this.applySavedView(chip.view))
                      AppButton({
                        label: '应用',
                        kind: 'text',
                        compact: true,
                        onTap: () => this.applySavedView(chip.view)
                      })
                      AppButton({
                        label: '删除',
                        kind: 'text',
                        compact: true,
                        onTap: () => {
                          void this.removeSavedView(chip.view.id);
                        }
                      })
                    }
                    .width('100%')
                    .constraintSize({ minHeight: 40 })
                    .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                    .alignItems(VerticalAlign.Center)
                  },
                  (chip: IssueSavedViewChip, index: number) =>
                    safeJsonKey([
                      'f-sv',
                      chip.view.id,
                      chip.view.name,
                      chip.active ? 1 : 0,
                      chip.modified ? 1 : 0
                    ], index)
                )
              } else {
                Text('保存常用筛选组合后，会在列表顶部显示以便一键切换。')
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted'))
                  .width('100%')
              }
            }
            .width('100%')
            .padding(Space.sm)
            .alignItems(HorizontalAlign.Start)
          }

          Column({ space: Space.xs }) {
            if (this.hasActiveFilter) {
              AppButton({
                label: '重置筛选',
                kind: 'secondary',
                fill: true,
                onTap: () => {
                  this.resetAllFilters();
                  this.applyFilterSheet();
                }
              })
            }
            AppButton({
              label: '应用并刷新',
              kind: 'primary',
              fill: true,
              onTap: () => this.applyFilterSheet()
            })
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xl })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }

  @Builder
  createIssueView() {
    Column({ space: 0 }) {
      TopBar({
        title: '新建议题',
        showBack: true,
        closeStyle: true,
        backLabel: '取消新建议题',
        onBack: () => this.closeCreateSheet()
      })

      Scroll() {
        Column({ space: Space.sm }) {
          GroupCard({ title: '目标项目与范围' }) {
            Column({ space: Space.xs }) {
              if (this.createTargetInvalid) {
                Text(
                  this.createTargetReadable && this.createPinnedTargetLabel.length > 0
                    ? '目标「' +
                      this.createPinnedTargetLabel +
                      '」已离线或失去写入权限，草稿已保留；可等待恢复或手动切换其他目标'
                    : '原目标已不可用，请重新选择可写入的目标'
                )
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.warning'))
                  .width('100%')
                  .padding(Space.xs)
                  .backgroundColor($r('app.color.warning_bg'))
                  .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
                  .borderRadius(Radius.tool)
              }

              if (this.createScopeOptions.length > 0) {
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(
                    this.createScopeOptions,
                    (opt: IssueCreateScopeOption) => {
                      Button({ type: ButtonType.Normal, stateEffect: true }) {
                        Row({ space: 4 }) {
                          Text(opt.displayLabel)
                            .fontSize(FontSize.caption)
                            .fontWeight(
                              this.createSelectedScopeKey === opt.key && !this.createTargetInvalid
                                ? Weight.semibold
                                : Weight.medium
                            )
                            .fontColor(
                              this.createSelectedScopeKey === opt.key && !this.createTargetInvalid
                                ? $r('app.color.primary_text')
                                : $r('app.color.ink')
                            )
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                            .flexShrink(1)
                        }
                        .constraintSize({ maxWidth: '100%' })
                        .clip(true)
                        .alignItems(VerticalAlign.Center)
                      }
                      .height(32)
                      .padding({ left: 10, right: 10 })
                      .margin({ right: 6, bottom: 6 })
                      .constraintSize({ maxWidth: '100%' })
                      .clip(true)
                      .backgroundColor(
                        this.createSelectedScopeKey === opt.key && !this.createTargetInvalid
                          ? $r('app.color.info_bg')
                          : $r('app.color.control')
                      )
                      .border({
                        width: Sizes.hairline,
                        color: this.createSelectedScopeKey === opt.key && !this.createTargetInvalid
                          ? $r('app.color.primary')
                          : $r('app.color.border'),
                        radius: Radius.full
                      })
                      .borderRadius(Radius.full)
                      .enabled(!this.createSubmitting)
                      .onClick(() => this.selectCreateScope(opt.key))
                    },
                    (opt: IssueCreateScopeOption, index: number) =>
                      safeJsonKey([
                        'c-scope',
                        opt.key,
                        opt.displayLabel,
                        this.createSelectedScopeKey === opt.key && !this.createTargetInvalid ? 1 : 0,
                        this.createSubmitting ? 1 : 0
                      ], index)
                  )
                }
                .width('100%')
              } else {
                Text('当前暂无其他可写入目标，恢复连接后将自动可用。')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.muted'))
                  .width('100%')
              }
            }
            .width('100%')
            .padding(Space.sm)
            .alignItems(HorizontalAlign.Start)
          }

          if (
            this.createTemplatesLoading ||
            this.createTemplatesError.length > 0 ||
            (!this.createTargetInvalid && !this.createTemplatesLoaded) ||
            this.createTemplates.length > 0 ||
            this.createExternalTemplates.length > 0 ||
            (this.createTemplatesLoaded && !this.createBlankIssuesEnabled)
          ) {
            GroupCard({ title: '议题模板' }) {
              Column({ space: Space.xs }) {
                if (this.createTemplatesLoading) {
                  Row({ space: Space.xs }) {
                    LoadingProgress().width(14).height(14).color($r('app.color.muted'))
                    Text('正在读取模板…')
                      .fontSize(FontSize.caption)
                      .fontColor($r('app.color.muted'))
                  }
                  .width('100%')
                }

                if (
                  !this.createTemplatesLoading &&
                  (this.createTemplatesError.length > 0 || (!this.createTargetInvalid && !this.createTemplatesLoaded))
                ) {
                  Column({ space: Space.xs }) {
                    Text(
                      this.createTemplatesError.length > 0
                        ? '加载模板策略失败：' + this.createTemplatesError
                        : '尚未完成议题模板策略加载，请重试后再提交。'
                    )
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor(
                        this.createTemplatesError.length > 0 ? $r('app.color.danger') : $r('app.color.warning')
                      )
                      .width('100%')
                    AppButton({
                      label: '重试加载模板',
                      kind: 'secondary',
                      compact: true,
                      disabled: this.createSubmitting || this.createTargetInvalid,
                      onTap: () => {
                        void this.loadCreateScopeMetadata();
                      }
                    })
                  }
                  .width('100%')
                  .padding(Space.xs)
                  .backgroundColor(
                    this.createTemplatesError.length > 0 ? $r('app.color.danger_bg') : $r('app.color.warning_bg')
                  )
                  .border({
                    width: Sizes.hairline,
                    color: this.createTemplatesError.length > 0
                      ? $r('app.color.danger_border')
                      : $r('app.color.warning_border'),
                    radius: Radius.tool
                  })
                  .borderRadius(Radius.tool)
                  .alignItems(HorizontalAlign.Start)
                }

                if (this.createTemplates.length > 0) {
                  Flex({ wrap: FlexWrap.Wrap }) {
                    ForEach(
                      this.createTemplates,
                      (tpl: IssueTemplate) => {
                        Button({ type: ButtonType.Normal, stateEffect: true }) {
                          Row({ space: 4 }) {
                            Text(tpl.name)
                              .fontSize(FontSize.caption)
                              .fontWeight(this.isCreateTemplateSelected(tpl.key) ? Weight.semibold : Weight.medium)
                              .fontColor(
                                this.isCreateTemplateSelected(tpl.key)
                                  ? $r('app.color.primary_text')
                                  : $r('app.color.ink')
                              )
                              .maxLines(1)
                              .textOverflow({ overflow: TextOverflow.Ellipsis })
                              .flexShrink(1)
                          }
                          .constraintSize({ maxWidth: '100%' })
                          .clip(true)
                          .alignItems(VerticalAlign.Center)
                        }
                        .height(30)
                        .padding({ left: 10, right: 10 })
                        .margin({ right: 6, bottom: 6 })
                        .constraintSize({ maxWidth: '100%' })
                        .clip(true)
                        .backgroundColor(
                          this.isCreateTemplateSelected(tpl.key) ? $r('app.color.info_bg') : $r('app.color.control')
                        )
                        .border({
                          width: Sizes.hairline,
                          color: this.isCreateTemplateSelected(tpl.key)
                            ? $r('app.color.primary')
                            : $r('app.color.border'),
                          radius: Radius.full
                        })
                        .borderRadius(Radius.full)
                        .enabled(!this.createSubmitting)
                        .onClick(() => {
                          const liveTpl =
                            this.createTemplates.find((item: IssueTemplate) => item.key === tpl.key) ?? tpl;
                          this.applyCreateTemplate(liveTpl);
                        })
                      },
                      (tpl: IssueTemplate, index: number) =>
                        safeJsonKey([
                          'c-tpl',
                          this.createSelectedScopeKey,
                          tpl.key,
                          tpl.name,
                          tpl.about,
                          tpl.title,
                          tpl.body,
                          tpl.labels,
                          tpl.assignees,
                          this.isCreateTemplateSelected(tpl.key) ? 1 : 0,
                          this.createSubmitting ? 1 : 0
                        ], index)
                    )
                  }
                  .width('100%')
                }

                if (this.createExternalTemplates.length > 0) {
                  if (this.createTemplates.length === 0 && !this.createBlankIssuesEnabled) {
                    Column({ space: Space.xs }) {
                      ForEach(
                        this.createExternalTemplates,
                        (ext: IssueExternalTemplate) => {
                          if (issueSafeWebUrl(ext.url) !== null) {
                            Row({ space: Space.sm }) {
                              Column({ space: 2 }) {
                                Text(ext.name)
                                  .fontSize(FontSize.callout)
                                  .lineHeight(LineHeight.callout)
                                  .fontWeight(Weight.semibold)
                                  .fontColor($r('app.color.primary_text'))
                                  .maxLines(1)
                                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                                  .width('100%')
                                if (ext.about.trim().length > 0) {
                                  Text(ext.about.trim())
                                    .fontSize(FontSize.caption)
                                    .lineHeight(LineHeight.caption)
                                    .fontColor($r('app.color.muted'))
                                    .maxLines(2)
                                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                                    .width('100%')
                                }
                              }
                              .layoutWeight(1)
                              .alignItems(HorizontalAlign.Start)

                              Image($r('app.media.ui_chevron_right'))
                                .width(14)
                                .height(14)
                                .opacity(0.75)
                                .flexShrink(0)
                                .accessibilityLevel('no')
                            }
                            .width('100%')
                            .padding(Space.sm)
                            .backgroundColor($r('app.color.info_bg'))
                            .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.tool })
                            .borderRadius(Radius.tool)
                            .alignItems(VerticalAlign.Center)
                            .onClick(() => {
                              this.openCreateExternalTemplateLink(ext.url);
                            })
                          }
                        },
                        (ext: IssueExternalTemplate, index: number) =>
                          safeJsonKey(['c-ext-card', this.createSelectedScopeKey, ext.name, ext.about, ext.url], index)
                      )
                    }
                    .width('100%')
                  } else {
                    Flex({ wrap: FlexWrap.Wrap }) {
                      ForEach(
                        this.createExternalTemplates,
                        (ext: IssueExternalTemplate) => {
                          if (issueSafeWebUrl(ext.url) !== null) {
                            Button({ type: ButtonType.Normal, stateEffect: true }) {
                              Row({ space: 4 }) {
                                Text(ext.name)
                                  .fontSize(FontSize.caption)
                                  .fontWeight(Weight.medium)
                                  .fontColor($r('app.color.primary_text'))
                                  .maxLines(1)
                                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                                  .flexShrink(1)
                                Image($r('app.media.ui_chevron_right'))
                                  .width(12)
                                  .height(12)
                                  .opacity(0.7)
                                  .flexShrink(0)
                                  .accessibilityLevel('no')
                              }
                              .constraintSize({ maxWidth: '100%' })
                              .clip(true)
                              .alignItems(VerticalAlign.Center)
                            }
                            .height(30)
                            .padding({ left: 10, right: 8 })
                            .margin({ right: 6, bottom: 6 })
                            .constraintSize({ maxWidth: '100%' })
                            .clip(true)
                            .backgroundColor($r('app.color.info_bg'))
                            .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.full })
                            .borderRadius(Radius.full)
                            .onClick(() => {
                              this.openCreateExternalTemplateLink(ext.url);
                            })
                          }
                        },
                        (ext: IssueExternalTemplate, index: number) =>
                          safeJsonKey(['c-ext-tpl', this.createSelectedScopeKey, ext.name, ext.about, ext.url], index)
                      )
                    }
                    .width('100%')
                  }
                }

                if (this.createTemplatesLoaded && !this.createBlankIssuesEnabled) {
                  if (this.createTemplates.length === 0 && this.createExternalTemplates.length > 0) {
                    Text('此仓库禁止创建空白议题，请通过上方外部模板链接创建')
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.warning'))
                      .width('100%')
                      .padding(Space.xs)
                      .backgroundColor($r('app.color.warning_bg'))
                      .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
                      .borderRadius(Radius.tool)
                  } else if (this.createTemplates.length === 0) {
                    Text('此仓库禁止创建空白议题，且当前暂无可用模板，无法直接提交。')
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.warning'))
                      .width('100%')
                      .padding(Space.xs)
                      .backgroundColor($r('app.color.warning_bg'))
                      .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
                      .borderRadius(Radius.tool)
                  } else if (!this.isCreateTemplateSelected(this.createSelectedTemplateKey)) {
                    Text('此仓库禁止创建空白议题，请先选择上方任一议题模板。')
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.warning'))
                      .width('100%')
                      .padding(Space.xs)
                      .backgroundColor($r('app.color.warning_bg'))
                      .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
                      .borderRadius(Radius.tool)
                  } else {
                    Text('已选择议题模板，可根据需要编辑标题和正文后提交。')
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .width('100%')
                  }
                }
              }
              .width('100%')
              .padding(Space.sm)
              .alignItems(HorizontalAlign.Start)
            }
          }

          GroupCard({ title: '议题内容' }) {
            Column({ space: Space.xs }) {
              Text('标题（必填）')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
              TextInput({ placeholder: '输入简明清晰的议题标题', text: this.createTitle })
                .width('100%')
                .height(42)
                .maxLength(ISSUE_CREATE_MAX_TITLE)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor($r('app.color.input_bg'))
                .border({ width: Sizes.hairline, color: $r('app.color.input_border'), radius: Radius.tool })
                .borderRadius(Radius.tool)
                .padding({ left: Space.sm, right: Space.sm })
                .copyOption(CopyOptions.None)
                .enabled(!this.createSubmitting)
                .onChange((val: string) => {
                  this.createTitle = val;
                })

              Text('正文（支持 Markdown）')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
              TextArea({ placeholder: '补充复现步骤、期望行为或相关上下文…', text: this.createBody })
                .width('100%')
                .constraintSize({ minHeight: 130, maxHeight: 280 })
                .maxLength(ISSUE_CREATE_MAX_BODY)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor($r('app.color.input_bg'))
                .border({ width: Sizes.hairline, color: $r('app.color.input_border'), radius: Radius.tool })
                .borderRadius(Radius.tool)
                .padding(Space.xs)
                .copyOption(CopyOptions.None)
                .enabled(!this.createSubmitting)
                .onChange((val: string) => {
                  this.createBody = val;
                })
            }
            .width('100%')
            .padding(Space.sm)
            .alignItems(HorizontalAlign.Start)
          }

          GroupCard({ title: '标签与经办人（可选）' }) {
            Column({ space: Space.xs }) {
              if (this.createCandidatesLoading) {
                Row({ space: Space.xs }) {
                  LoadingProgress().width(14).height(14).color($r('app.color.muted'))
                  Text('正在加载候选项…')
                    .fontSize(FontSize.caption)
                    .fontColor($r('app.color.muted'))
                }
                .width('100%')
              }

              if (this.createCandidateLabels.length > 0) {
                Text('标签')
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted'))
                  .width('100%')
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(
                    this.createCandidateLabels,
                    (cand: IssueLabelCandidate) => {
                      Button({ type: ButtonType.Normal, stateEffect: true }) {
                        Row({ space: 4 }) {
                          if (safeLabelHexColor(cand.color).length > 0) {
                            Row()
                              .width(7)
                              .height(7)
                              .borderRadius(Radius.full)
                              .backgroundColor(safeLabelHexColor(cand.color))
                              .flexShrink(0)
                          }
                          Text(cand.name)
                            .fontSize(FontSize.caption)
                            .fontWeight(
                              this.createSelectedLabels.includes(cand.name) ? Weight.semibold : Weight.medium
                            )
                            .fontColor(
                              this.createSelectedLabels.includes(cand.name)
                                ? $r('app.color.primary_text')
                                : $r('app.color.ink')
                            )
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                            .flexShrink(1)
                        }
                        .constraintSize({ maxWidth: '100%' })
                        .clip(true)
                        .alignItems(VerticalAlign.Center)
                      }
                      .height(30)
                      .padding({ left: 10, right: 10 })
                      .margin({ right: 6, bottom: 6 })
                      .constraintSize({ maxWidth: '100%' })
                      .clip(true)
                      .backgroundColor(
                        this.createSelectedLabels.includes(cand.name) ? $r('app.color.info_bg') : $r('app.color.control')
                      )
                      .border({
                        width: Sizes.hairline,
                        color: this.createSelectedLabels.includes(cand.name)
                          ? $r('app.color.primary')
                          : $r('app.color.border'),
                        radius: Radius.full
                      })
                      .borderRadius(Radius.full)
                      .enabled(!this.createSubmitting)
                      .onClick(() => this.toggleCreateLabel(cand.name))
                    },
                    (cand: IssueLabelCandidate, index: number) =>
                      safeJsonKey([
                        'c-lbl',
                        cand.name,
                        cand.color ?? '',
                        this.createSelectedLabels.includes(cand.name) ? 1 : 0,
                        this.createSubmitting ? 1 : 0
                      ], index)
                  )
                }
                .width('100%')
              }

              if (this.createCandidateAssignees.length > 0 || this.createAssigneeServerSearch) {
                Text('经办人')
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted'))
                  .width('100%')
                TextInput({ placeholder: '搜索经办人…', text: this.createAssigneeSearchQuery })
                  .width('100%')
                  .height(36)
                  .fontSize(FontSize.callout)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .backgroundColor($r('app.color.control'))
                  .borderRadius(Radius.tool)
                  .padding({ left: 10, right: 10 })
                  .enabled(!this.createSubmitting)
                  .onChange((val: string) => this.onCreateAssigneeSearchChange(val))

                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(
                    this.filteredCreateAssignees,
                    (cand: IssueAssigneeCandidate) => {
                      Button({ type: ButtonType.Normal, stateEffect: true }) {
                        Row({ space: 4 }) {
                          Text(cand.name !== null && cand.name.trim().length > 0 ? cand.name : cand.login)
                            .fontSize(FontSize.caption)
                            .fontWeight(
                              this.isCreateAssigneeSelected(cand.login) ? Weight.semibold : Weight.medium
                            )
                            .fontColor(
                              this.isCreateAssigneeSelected(cand.login)
                                ? $r('app.color.primary_text')
                                : $r('app.color.ink')
                            )
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                            .flexShrink(1)
                        }
                        .constraintSize({ maxWidth: '100%' })
                        .clip(true)
                        .alignItems(VerticalAlign.Center)
                      }
                      .height(30)
                      .padding({ left: 10, right: 10 })
                      .margin({ right: 6, bottom: 6 })
                      .constraintSize({ maxWidth: '100%' })
                      .clip(true)
                      .backgroundColor(
                        this.isCreateAssigneeSelected(cand.login) ? $r('app.color.info_bg') : $r('app.color.control')
                      )
                      .border({
                        width: Sizes.hairline,
                        color: this.isCreateAssigneeSelected(cand.login)
                          ? $r('app.color.primary')
                          : $r('app.color.border'),
                        radius: Radius.full
                      })
                      .borderRadius(Radius.full)
                      .enabled(!this.createSubmitting)
                      .onClick(() => this.toggleCreateAssignee(cand.login))
                    },
                    (cand: IssueAssigneeCandidate, index: number) =>
                      safeJsonKey([
                        'c-asg',
                        cand.id,
                        cand.login,
                        cand.name ?? '',
                        this.isCreateAssigneeSelected(cand.login) ? 1 : 0,
                        this.createSubmitting ? 1 : 0
                      ], index)
                  )
                }
                .width('100%')
              }
            }
            .width('100%')
            .padding(Space.sm)
            .alignItems(HorizontalAlign.Start)
          }

          if (this.createError.length > 0) {
            Text(this.createError)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.danger'))
              .width('100%')
              .padding(Space.sm)
              .backgroundColor($r('app.color.danger_bg'))
              .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
              .borderRadius(Radius.tool)
          }

          AppButton({
            label: this.createSubmitting ? '正在创建…' : '创建议题',
            kind: 'primary',
            fill: true,
            loading: this.createSubmitting,
            disabled: !this.canSubmitCreateIssue(),
            onTap: () => {
              void this.submitCreateIssue();
            }
          })
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xl })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }

  private detailHostKey(): string {
    if (this.selected === undefined) return '';
    return safeJsonKey([
      'detail-env',
      this.selected.localId || this.activeLocalId || '',
      this.detailNavNonce
    ], this.detailNavNonce);
  }

  @Builder
  detailHostView() {
    if (this.selected !== undefined) {
      ForEach(
        [this.detailHostKey()],
        (_hostKey: string) => {
          IssueDetailPanel({
            controller: this.detailController,
            connection: this.selectedClient(),
            localId: this.selected!.localId || this.activeLocalId || '',
            environmentId: this.selected!.environmentId ||
              this.environmentIdFor(this.selected!.localId || this.activeLocalId || '', this.selectedClient()),
            environmentLabel: this.selected!.environmentLabel ||
              this.environmentLabelFor(this.selected!.localId || this.activeLocalId || ''),
            projectId: this.selected!.projectId || this.projectId,
            tracker: this.selected!.tracker,
            host: this.selected!.host,
            scope: this.selected!.scope,
            issueKey: this.selected!.key,
            initialSummary: this.selectedInitialSummary,
            initialSummaryOwner: this.selectedInitialSummaryOwner,
            refreshTick: this.refreshTick,
            onBack: () => this.handleDetailBack(),
            onStatus: (value: string) => this.onStatus(value),
            onCopy: (value: string) => this.onCopy(value),
            onOpenExternalLink: (url: string) => this.onOpenExternalLink(url),
            onStartAgentTask: (localId: string, projectId: string, prompt: string, environmentId?: string) => {
              this.onStartAgentTask(localId, projectId, prompt, environmentId);
            },
            onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => {
              this.onOpenWorkflowRun(localId, environmentId, runId);
            },
            onOpenThread: (localId: string, environmentId: string, threadId: string) => {
              this.onOpenThread(localId, environmentId, threadId);
            },
            onOpenPullRequest: (
              localId: string,
              environmentId: string,
              projectId: string,
              repository: string,
              number: number,
              host: string,
              url: string
            ) => {
              this.onOpenPullRequest(localId, environmentId, projectId, repository, number, host, url);
            },
            onOpenIssueRef: (
              localId: string,
              environmentId: string,
              projectId: string,
              tracker: string,
              scope: string,
              key: string,
              host: string,
              url: string
            ) => {
              this.openReferencedIssue(localId, environmentId, projectId, tracker, scope, key, host, url);
            },
            onRefreshList: (_localId: string) => {
              this.listNeedsRefreshOnDetailClose = true;
              void this.loadList(false);
            },
            onAccessDeniedOrDisabled: (
              targetLocalId: string,
              sourceClient: T3Client,
              clientGen: number,
              error: Object
            ) => {
              this.handleChildAccessOrUnavailable(targetLocalId, sourceClient, clientGen, error);
            }
          })
        },
        (hostKey: string, idx: number) => safeJsonKey(['detail-host', hostKey], idx)
      )
    }
  }

  build() {
    Column({ space: 0 }) {
      if (this.selected !== undefined) {
        this.detailHostView()
      } else if (this.creating) {
        this.createIssueView()
      } else if (this.filterSheetOpen) {
        this.filterSheetView()
      } else {
        if (this.embedded) {
          this.embeddedHeader()
        } else {
          this.standaloneHeader()
        }
        this.listView()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }
}
