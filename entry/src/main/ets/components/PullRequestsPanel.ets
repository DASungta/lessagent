import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { AppButton } from './ui/AppButton';
import { IconButton } from './ui/IconButton';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { EnvironmentEntry } from '../protocol/Environment';
import { ScopedProject } from '../protocol/Projects';
import { T3Client } from '../services/T3Client';
import {
  allWorkflowRunNodes,
  groupWorkflowRuns,
  parseWorkflowRunsAbout,
  readWorkflowQuestion,
  WorkflowRunNode,
  workflowRunsAboutPayload,
  workflowRunState,
  WorkflowRunTone
} from '../protocol/Workflows';
import { WorkflowChip } from './WorkflowsPanel';
import {
  deletePullRequestSavedView,
  localPullRequestSavedViews,
  savePullRequestSavedView,
  setPullRequestHideTestFiles
} from '../services/WorkspacePrefs';
import { CodeLine } from './CodeLine';
import { DiffLineNumber } from './DiffLineNumber';
import { detectCodeLanguage, WordDiffSegment } from '../protocol/FilePreview';
import { buildStackMergeHeads, canEnableStackAutoMerge, collectPullRequestStackNumbers, computeHunkWordDiffs, DiffFile,
  DiffHunk, DiffRow, DisableAutoMergeTargetResolution, evaluatePullRequestStackScope, filterDiffTestFiles,
  firstPullRequestCursor, hasPullRequestCursors, isIncompletePullRequestStack, isPullRequestFileViewed,
  isStalePullRequestHeadError, LabelCandidateView, MAX_CONFIRMED_PULL_REQUEST_STACKS, mergePullRequestRows,
  mergeQueueBadgeLabel, mergeQueueBadgeTone, mergeQueueRemovalMessage, normalizePullRequestCursors,
  orderParsedDiffFilesForReview, parseDiff, parsePullRequestStack, pinPullRequestMutation, prHasAutoMergeOrQueue,
  PullRequestActionExtra, PullRequestAgentTask, PullRequestAgentTaskOption, pullRequestAgentPrompt,
  pullRequestAgentTaskOptions, pullRequestApprovalAdvisoryNotice, PullRequestDetailView, pullRequestErrorDetail,
  PullRequestGuideView, pullRequestHasConflictingStackNumbers, pullRequestKnownInStack, PullRequestListFilterOptions,
  PullRequestMutationPin, PullRequestPage, pullRequestPatch, pullRequestPinMatches, PullRequestProjectChoice,
  pullRequestProjectChoices, PullRequestProjectSource, pullRequestReactionTargetKey, pullRequestRef, PullRequestRow,
  PullRequestSavedView, pullRequestSavedViewSignature, pullRequestStackCacheKey, PullRequestStackHead,
  PullRequestStackInfo, PullRequestStackLayer, PullRequestStackMembershipInput, PullRequestStackScope,
  pullRequestStateLabel, readConfirmedPullRequestStack, resolveDisableAutoMergeTarget, reviewDecisionLabel,
  reviewDecisionTone, ReviewerCandidateView, reviewCommentDraft, ReviewGuideExcerpt, ReviewGuideFile,
  ReviewGuideNote, ReviewGuideStop, PullRequestActivityView, PullRequestCommentView, PullRequestThreadCommentView,
  PullRequestThreadView, PullRequestCheckView, singlePullRequestMergeAllowed, tagPullRequestRows,
  updateConfirmedPullRequestStackCache } from '../protocol/R5';
import { configEnvironmentId, optionalRecord, record, text } from '../protocol/Wire';
import {
  parsePullRequestRefreshEvent,
  pullRequestRefreshAffectsList,
  pullRequestRefreshMatchesTarget,
  PullRequestRefreshTarget,
  PullRequestRefreshTracker
} from '../protocol/PullRequestRefresh';
import { MarkdownView } from './MarkdownView';

interface PullRequestListTarget {
  key: string;
  localId: string;
  label: string;
  client: T3Client;
  generation: number;
  projectId: string;
}

interface PullRequestTargetFetchResult {
  target: PullRequestListTarget;
  page?: PullRequestPage;
  errorMessage: string;
}

export interface PullRequestOpenTarget {
  localId: string;
  environmentId?: string;
  projectId: string;
  repository: string;
  number: number;
  host?: string;
  title?: string;
  url?: string;
  nonce: number;
}

@Component
export struct PullRequestsPanel {
  @StorageProp('t3CodeFontSize') codeFontSize: number = 13;
  @StorageProp('t3HideTestFiles') hideTestFiles: boolean = false;
  @StorageLink('t3Foreground') @Watch('foregroundChanged') foreground: boolean = true;
  @Prop @Watch('visibilityChanged') panelVisible: boolean = true;
  connection: T3Client | undefined = undefined;
  @Prop @Watch('scopeChanged') environments: EnvironmentEntry[] = [];
  @Prop @Watch('scopeChanged') projects: ScopedProject[] = [];
  @Prop activeLocalId: string = '';
  connectionFor: (localId: string) => T3Client | undefined = () => undefined;
  @Prop projectId: string = '';
  @Prop projectLabel: string = '';
  @Prop embedded: boolean = false;
  @Prop bottomInset: number = 0;
  @Prop showIssuesSwitch: boolean = false;
  @Prop @Watch('onRefreshTick') refreshTick: number = 0;
  @Prop @Watch('openTargetChanged') openTarget: PullRequestOpenTarget | undefined = undefined;
  onConsumeOpenTarget: (token: number) => void = () => {};
  onDetailChange: (open: boolean) => void = () => {};
  onSwitchToIssues: () => void = () => {};
  onBack: () => void = () => {};
  onStatus: (value: string) => void = () => {};
  onCopy: (value: string) => void = () => {};
  onStartAgentTask: (localId: string, projectId: string, prompt: string) => void = () => {};
  onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => void = () => {};

  @State rows: PullRequestRow[] = [];
  @State filter: string = 'open';
  @State query: string = '';
  @State requestedQuery: string = '';
  @State involvementFilter: string = 'all';
  @State draftFilter: string = '';
  @State reviewFilter: string = '';
  @State checksFilter: string = '';
  @State authorFilter: string = '';
  @State savedViews: PullRequestSavedView[] = [];
  @State saveViewName: string = '';
  @State nextCursor: string = '';
  @State errors: string[] = [];
  @State loading: boolean = false;
  @State error: string = '';
  @State selectedEnvLocalId: string = '';
  @State selectedProjectKey: string = '';
  @State filterSheetOpen: boolean = false;
  @State @Watch('selectedChanged') selected: PullRequestRow | undefined = undefined;
  @State detail: PullRequestDetailView | undefined = undefined;
  @State activity: PullRequestActivityView | undefined = undefined;
  @State tab: string = 'overview';
  @State busy: boolean = false;
  @State notice: string = '';
  @State patchFiles: DiffFile[] = [];
  @State diffError: string = '';
  @State selectedFile: string = '';
  @State selectedHunk: string = '';
  @State lineStart: number = -1;
  @State lineEnd: number = -1;
  @State lineComment: string = '';
  @State commenting: boolean = false;
  @State drafts: Object[] = [];
  @State reviewBody: string = '';
  @State commentBody: string = '';
  @State replyThread: string = '';
  @State replyBody: string = '';
  @State editing: boolean = false;
  @State editTitle: string = '';
  @State editBody: string = '';
  private editDirty: boolean = false;
  @State candidates: LabelCandidateView[] = [];
  @State reviewerCandidates: ReviewerCandidateView[] = [];
  @State panelMode: string = '';
  @State guide: PullRequestGuideView | undefined = undefined;
  @State guideBusy: boolean = false;
  @State guideError: string = '';
  @State activityError: string = '';
  @State liveChecks: PullRequestCheckView[] = [];
  @State liveChecksState: string = '';
  @State viewedServerStates: Record<string, string> = {};
  @State viewedOptimistic: Record<string, boolean> = {};
  @State viewedError: string = '';
  @State stackLayers: PullRequestStackLayer[] = [];
  @State stackNumber: number | undefined = undefined;
  @State stackBase: string = '';
  @State stackFresh: boolean = false;
  @State stackCheckFailed: boolean = false;
  @State stackError: string = '';
  @State reviewedHeadSha: string = '';
  @State draftsStaleHead: boolean = false;
  @State aboutWorkflowRuns: WorkflowRunNode[] = [];
  @State reactingTargetsTick: number = 0;

  private alive: boolean = false;
  private reactingTargets: Set<string> = new Set<string>();
  private reactionGeneration: number = 0;
  private readRevision: number = 0;
  private aboutWorkflowGen: number = 0;
  private aboutWorkflowLoadedKey: string = '';
  private aboutWorkflowDeniedKey: string = '';
  private detailExpectedEnvId: string = '';
  private lastOpenTargetNonce: number = 0;
  private readingDetail: boolean = false;
  private loadedEnvironmentId: string = '';
  private draftsHeadSha: string = '';
  private nextCursorsByTarget: Map<string, Record<string, string>> = new Map<string, Record<string, string>>();
  private lastTargetsSignature: string = '';
  private detailConnection: T3Client | undefined = undefined;
  private hunkWordDiffCache: Map<string, Map<number, WordDiffSegment[]>> = new Map();
  private confirmedStacks: Map<string, PullRequestStackInfo> = new Map<string, PullRequestStackInfo>();
  private conflictedStacks: Set<string> = new Set<string>();
  private stackIncompleteReply: boolean = false;
  private prRefreshUnsubs: Map<string, () => void> = new Map<string, () => void>();
  private prRefreshClients: Map<string, T3Client> = new Map<string, T3Client>();
  private prRefreshTrackers: Map<string, PullRequestRefreshTracker> = new Map<string, PullRequestRefreshTracker>();
  private prListRefreshTimer: number = 0;
  private prDetailRefreshTimer: number = 0;
  private prDetailRefreshChecksOnly: boolean = false;
  private prRefreshDebounceMs: number = 250;

  aboutToAppear(): void {
    this.alive = true;
    this.savedViews = localPullRequestSavedViews();
    this.syncPullRequestRefreshSubscriptions();
    if (this.consumePendingOpenTarget()) {
      return;
    }
    void this.loadList();
  }
  aboutToDisappear(): void {
    this.alive = false;
    this.stopPullRequestRefreshSubscriptions();
    this.readRevision++;
    this.clearReactingTargets();
    this.invalidateAboutWorkflowRuns();
    this.detailConnection = undefined;
    this.detailExpectedEnvId = '';
    this.finishDetailRead();
  }

  private isRefreshActive(): boolean {
    return this.alive && this.foreground !== false && this.panelVisible !== false;
  }

  private foregroundChanged(): void {
    if (!this.isRefreshActive()) {
      this.stopPullRequestRefreshSubscriptions();
      return;
    }
    this.syncPullRequestRefreshSubscriptions();
  }

  private visibilityChanged(): void {
    if (!this.isRefreshActive()) {
      this.stopPullRequestRefreshSubscriptions();
      return;
    }
    this.syncPullRequestRefreshSubscriptions();
  }

  private clearPullRequestRefreshTimers(): void {
    if (this.prListRefreshTimer) {
      clearTimeout(this.prListRefreshTimer);
      this.prListRefreshTimer = 0;
    }
    if (this.prDetailRefreshTimer) {
      clearTimeout(this.prDetailRefreshTimer);
      this.prDetailRefreshTimer = 0;
    }
    this.prDetailRefreshChecksOnly = false;
  }

  private stopPullRequestRefreshSubscriptions(): void {
    this.clearPullRequestRefreshTimers();
    this.prRefreshUnsubs.forEach((unsub: () => void) => {
      try { unsub(); } catch (_) {}
    });
    this.prRefreshUnsubs.clear();
    this.prRefreshClients.clear();
    this.prRefreshTrackers.clear();
  }

  private desiredRefreshClients(): Map<string, T3Client> {
    const desired: Map<string, T3Client> = new Map<string, T3Client>();
    if (!this.isRefreshActive()) return desired;
    if (this.selected) {
      const detailClient = this.activeDetailClient();
      if (detailClient && detailClient.ready !== false && typeof detailClient.watchPullRequestRefreshes === 'function') {
        const key = this.selected.localId || this.activeLocalId || 'default';
        desired.set(key, detailClient);
      }
      return desired;
    }
    const targets = this.listTargets();
    for (const target of targets) {
      if (target.client && target.client.ready !== false && typeof target.client.watchPullRequestRefreshes === 'function') {
        desired.set(target.key, target.client);
      }
    }
    return desired;
  }

  private syncPullRequestRefreshSubscriptions(): void {
    if (!this.isRefreshActive()) {
      this.stopPullRequestRefreshSubscriptions();
      return;
    }
    const desired = this.desiredRefreshClients();
    const toRemove: string[] = [];
    this.prRefreshUnsubs.forEach((_unsub: () => void, key: string) => {
      const nextClient = desired.get(key);
      if (!nextClient || this.prRefreshClients.get(key) !== nextClient) {
        toRemove.push(key);
      }
    });
    for (const key of toRemove) {
      const unsub = this.prRefreshUnsubs.get(key);
      this.prRefreshUnsubs.delete(key);
      this.prRefreshClients.delete(key);
      this.prRefreshTrackers.delete(key);
      if (unsub) {
        try { unsub(); } catch (_) {}
      }
    }
    desired.forEach((client: T3Client, key: string) => {
      if (this.prRefreshUnsubs.has(key)) return;
      const tracker = new PullRequestRefreshTracker();
      this.prRefreshClients.set(key, client);
      this.prRefreshTrackers.set(key, tracker);
      const unsub = client.watchPullRequestRefreshes((raw: Object): void => {
        this.handlePullRequestRefreshEvent(key, client, raw);
      }, true);
      if (!this.isRefreshActive() || this.prRefreshClients.get(key) !== client) {
        this.prRefreshClients.delete(key);
        this.prRefreshTrackers.delete(key);
        try { unsub(); } catch (_) {}
      } else {
        this.prRefreshUnsubs.set(key, unsub);
      }
    });
  }

  private handlePullRequestRefreshEvent(key: string, sourceClient: T3Client, raw: Object): void {
    if (!this.isRefreshActive() || this.prRefreshClients.get(key) !== sourceClient) return;
    const parsed = parsePullRequestRefreshEvent(raw);
    if (!parsed) return;
    const tracker = this.prRefreshTrackers.get(key);
    const event = tracker ? tracker.accept(parsed) : parsed;
    if (!event) return;
    if (this.selected) {
      if (this.activeDetailClient() !== sourceClient) return;
      const target: PullRequestRefreshTarget = {
        host: this.selected.host || undefined,
        repository: this.selected.repository,
        number: this.selected.number,
        projectId: this.selected.projectId || this.projectId || undefined
      };
      if (pullRequestRefreshMatchesTarget(event, target)) {
        this.scheduleDetailRefresh(event.reason === 'checks-rerun');
      }
      return;
    }
    const filterProjectId = this.projectId || this.selectedProjectChoice()?.projectId || '';
    if (pullRequestRefreshAffectsList(event, filterProjectId || undefined)) {
      this.scheduleListRefresh();
    }
  }

  private scheduleListRefresh(): void {
    if (!this.isRefreshActive() || this.selected) return;
    if (this.prListRefreshTimer) {
      clearTimeout(this.prListRefreshTimer);
      this.prListRefreshTimer = 0;
    }
    this.prListRefreshTimer = setTimeout(() => {
      this.prListRefreshTimer = 0;
      if (!this.isRefreshActive() || this.selected || this.loading) return;
      void this.loadList();
    }, this.prRefreshDebounceMs) as number;
  }

  private scheduleDetailRefresh(checksOnly: boolean): void {
    if (!this.isRefreshActive() || !this.selected) return;
    if (this.prDetailRefreshTimer) {
      this.prDetailRefreshChecksOnly = this.prDetailRefreshChecksOnly && checksOnly;
      clearTimeout(this.prDetailRefreshTimer);
      this.prDetailRefreshTimer = 0;
    } else {
      this.prDetailRefreshChecksOnly = checksOnly;
    }
    this.prDetailRefreshTimer = setTimeout(() => {
      const onlyChecks = this.prDetailRefreshChecksOnly;
      this.prDetailRefreshTimer = 0;
      this.prDetailRefreshChecksOnly = false;
      if (!this.isRefreshActive() || !this.selected) return;
      if (onlyChecks && this.detail && !this.readingDetail) {
        void this.refreshDetailChecks();
        return;
      }
      if (!this.busy && !this.readingDetail) {
        void this.open(this.selected, this.detailConnection, this.detailExpectedEnvId || undefined, true);
      }
    }, this.prRefreshDebounceMs) as number;
  }

  private async refreshDetailChecks(): Promise<void> {
    const connection = this.activeDetailClient();
    const row = this.selected;
    if (!this.isRefreshActive() || !connection || !row || this.readingDetail) return;
    const revision = this.readRevision;
    const generation = connection.generationValue();
    const projectId = this.projectId;
    const rowProjectId = row.projectId || projectId;
    const repository = row.repository;
    const number = row.number;
    const current = (): boolean => this.readCurrent(connection, generation, revision, projectId) &&
      !!this.selected && (this.selected.projectId || this.projectId) === rowProjectId &&
      this.selected.repository === repository && this.selected.number === number;
    try {
      const ref = pullRequestRef(rowProjectId, repository, number, row.host || '');
      const checks = await connection.pullRequestChecks(ref);
      if (!current()) return;
      if (checks) {
        this.liveChecks = checks.checks;
        this.liveChecksState = checks.state;
      }
    } catch (_) {}
  }

  private openTargetChanged(): void {
    this.consumePendingOpenTarget();
  }

  private consumePendingOpenTarget(): boolean {
    const target = this.openTarget;
    if (!this.alive || !target || target.nonce === this.lastOpenTargetNonce) return false;
    this.lastOpenTargetNonce = target.nonce;
    this.onConsumeOpenTarget(target.nonce);
    void this.openFromTarget(target);
    return true;
  }

  private clientEnvironmentId(connection: T3Client | undefined): string {
    if (!connection) return '';
    if (typeof connection.currentEnvironmentId === 'function') {
      const live = connection.currentEnvironmentId();
      if (live) return live.trim();
    }
    return configEnvironmentId(connection.config).trim();
  }

  private resolveStrictTargetClient(target: PullRequestOpenTarget): T3Client | undefined {
    const localId = (target.localId || '').trim();
    const expectedEnvId = (target.environmentId || '').trim();
    if (!localId || !expectedEnvId || !this.connectionFor) return undefined;
    if (this.environments && this.environments.length > 0) {
      const entry = this.enabledEnvironments().find((item: EnvironmentEntry) => item.localId === localId);
      if (!entry) return undefined;
      if (entry.environmentId && entry.environmentId !== expectedEnvId) return undefined;
    }
    const conn = this.connectionFor(localId);
    if (!conn || conn.ready !== true) return undefined;
    const actualEnvId = this.clientEnvironmentId(conn);
    if (!actualEnvId || actualEnvId !== expectedEnvId) return undefined;
    return conn;
  }

  private async openFromTarget(target: PullRequestOpenTarget): Promise<void> {
    if (target.nonce !== undefined && target.nonce !== this.lastOpenTargetNonce) {
      this.lastOpenTargetNonce = target.nonce;
      this.onConsumeOpenTarget(target.nonce);
    }
    const expectedEnvId = (target.environmentId || '').trim();
    if (!expectedEnvId) {
      const message = '目标拉取请求缺少环境标识，已取消打开';
      this.error = message;
      this.onStatus(message);
      return;
    }
    const strictConn = this.resolveStrictTargetClient(target);
    if (!strictConn) {
      const message = '目标拉取请求所属环境不可用或身份不匹配，已取消打开';
      this.error = message;
      this.onStatus(message);
      return;
    }
    const envEntry = target.localId
      ? this.enabledEnvironments().find((item: EnvironmentEntry) => item.localId === target.localId)
      : undefined;
    const synthetic: PullRequestRow = {
      provider: '',
      host: target.host || '',
      projectId: target.projectId,
      projectTitle: '',
      repository: target.repository,
      number: target.number,
      title: target.title || ('#' + String(target.number)),
      url: target.url || '',
      author: '',
      headBranch: '',
      baseBranch: '',
      state: 'open',
      draft: false,
      additions: 0,
      deletions: 0,
      updatedAt: '',
      reviewDecision: '',
      checksState: '',
      labels: [],
      stackPosition: 0,
      stackSize: 0,
      localId: target.localId,
      environmentLabel: envEntry ? (envEntry.label || envEntry.environmentId) : ''
    };
    await this.open(synthetic, strictConn, expectedEnvId);
  }

  private finishDetailRead(): void {
    if (this.readingDetail) this.busy = false;
    this.readingDetail = false;
    this.loading = false;
  }

  private enabledEnvironments(): EnvironmentEntry[] {
    const entries = this.environments || [];
    return entries.filter((entry: EnvironmentEntry) => entry.enabled && !entry.deleting && !entry.pendingBase);
  }

  private canFilterScope(): boolean {
    return !this.projectId && (this.enabledEnvironments().length > 0 || (this.projects || []).length > 0);
  }

  private projectChoices(envLocalId?: string): PullRequestProjectChoice[] {
    const enabled = this.enabledEnvironments();
    const enabledIds = new Set<string>(enabled.map((entry: EnvironmentEntry) => entry.localId));
    const rawProjects = this.projects || [];
    const sources: PullRequestProjectSource[] = [];
    for (const project of rawProjects) {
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
        repository: project.repository ? {
          canonicalKey: project.repository.canonicalKey,
          displayName: project.repository.displayName
        } : undefined
      });
    }
    const targetEnv = envLocalId !== undefined ? envLocalId : (this.selectedEnvLocalId || '');
    return pullRequestProjectChoices(sources, targetEnv, this.selectedProjectKey || '');
  }

  private selectedProjectChoice(): PullRequestProjectChoice | undefined {
    const key = this.selectedProjectKey || '';
    if (!key) return undefined;
    return this.projectChoices('').find((choice: PullRequestProjectChoice) => choice.key === key);
  }

  private selectedEnvironmentEntry(): EnvironmentEntry | undefined {
    const localId = this.selectedEnvLocalId || '';
    if (!localId) return undefined;
    return this.enabledEnvironments().find((entry: EnvironmentEntry) => entry.localId === localId);
  }

  private resolveClient(localId: string): T3Client | undefined {
    if (localId && this.connectionFor) {
      const found = this.connectionFor(localId);
      if (found) return found;
    }
    if (!localId || localId === (this.activeLocalId || '')) return this.connection;
    return undefined;
  }

  private clientForRow(row: PullRequestRow | undefined): T3Client | undefined {
    if (row && row.localId) {
      return this.resolveClient(row.localId);
    }
    return this.connection;
  }

  private activeDetailClient(): T3Client | undefined {
    return this.detailConnection || this.clientForRow(this.selected) || (this.selected?.localId ? undefined : this.connection);
  }

  private listTargets(): PullRequestListTarget[] {
    const enabled = this.enabledEnvironments();
    if (this.projectId || enabled.length === 0) {
      if (!this.connection) return [];
      return [{
        key: 'default',
        localId: '',
        label: '',
        client: this.connection,
        generation: this.connection.generationValue(),
        projectId: this.projectId
      }];
    }
    const choice = this.selectedProjectChoice();
    if (choice) {
      const client = this.resolveClient(choice.localId);
      if (client && client.ready !== false) {
        return [{
          key: choice.localId,
          localId: choice.localId,
          label: choice.environmentLabel,
          client,
          generation: client.generationValue(),
          projectId: choice.projectId
        }];
      }
      return [];
    }
    const envEntry = this.selectedEnvironmentEntry();
    if (envEntry) {
      const client = this.resolveClient(envEntry.localId);
      if (client && client.ready !== false) {
        return [{
          key: envEntry.localId,
          localId: envEntry.localId,
          label: envEntry.label || envEntry.environmentId,
          client,
          generation: client.generationValue(),
          projectId: ''
        }];
      }
      return [];
    }
    const targets: PullRequestListTarget[] = [];
    const seen = new Set<string>();
    for (const entry of enabled) {
      if (seen.has(entry.localId)) continue;
      seen.add(entry.localId);
      const client = this.resolveClient(entry.localId);
      if (client && client.ready !== false) {
        targets.push({
          key: entry.localId,
          localId: entry.localId,
          label: entry.label || entry.environmentId,
          client,
          generation: client.generationValue(),
          projectId: ''
        });
      }
    }
    if (targets.length === 0 && this.connection && this.connection.ready !== false) {
      const fallbackLocal = this.activeLocalId || '';
      targets.push({
        key: fallbackLocal || 'default',
        localId: fallbackLocal,
        label: '',
        client: this.connection,
        generation: this.connection.generationValue(),
        projectId: ''
      });
    }
    return targets;
  }

  private targetsSignature(targets: PullRequestListTarget[]): string {
    return targets.map((target: PullRequestListTarget) =>
      target.key + ':' + target.projectId + ':' + target.generation).join('|');
  }

  private scopeChanged(): void {
    if (!this.alive) return;
    if (this.selected) {
      this.syncAboutWorkflowAccess();
      this.syncPullRequestRefreshSubscriptions();
      return;
    }
    this.invalidateAboutWorkflowRuns();
    if (this.selectedEnvLocalId && !this.selectedEnvironmentEntry()) {
      this.selectedEnvLocalId = '';
    }
    if (this.selectedProjectKey && !this.selectedProjectChoice()) {
      this.selectedProjectKey = '';
    }
    this.syncPullRequestRefreshSubscriptions();
    const sig = this.targetsSignature(this.listTargets());
    if (sig !== this.lastTargetsSignature) {
      void this.loadList();
    }
  }

  private firstPendingCursor(): string {
    let first = '';
    this.nextCursorsByTarget.forEach((cursors: Record<string, string>) => {
      if (!first) first = firstPullRequestCursor(cursors);
    });
    return first;
  }

  private readCurrent(connection: T3Client, generation: number, revision: number, projectId: string): boolean {
    const expected = this.detailConnection || this.connection;
    return this.alive && this.readRevision === revision && expected === connection &&
      connection.generationValue() === generation && this.projectId === projectId;
  }

  private ref(): Object {
    const row = this.selected;
    if (!row) throw new Error('未选择 PR');
    return pullRequestRef(row.projectId || this.projectId, row.repository, row.number, row.host || '');
  }

  private async loadList(): Promise<void> {
    await this.readListPage(false);
  }

  private async loadMore(): Promise<void> {
    if (this.loading || !this.nextCursor || this.query !== this.requestedQuery) return;
    await this.readListPage(true);
  }

  private async readListPage(append: boolean): Promise<void> {
    if (!this.alive || this.selected) return;
    if (!append) this.syncPullRequestRefreshSubscriptions();
    const targets = this.listTargets();
    const signature = this.targetsSignature(targets);
    this.lastTargetsSignature = signature;
    if (targets.length === 0) {
      if (!append) {
        this.readRevision++;
        this.rows = [];
        this.errors = [];
        this.nextCursor = '';
        this.nextCursorsByTarget.clear();
        this.loading = false;
        this.error = (this.selectedProjectKey || this.selectedEnvLocalId) ? '所选环境尚未连接，请连接后重试' : '';
      }
      return;
    }
    const fetchTargets = append ? targets.filter((target: PullRequestListTarget) => {
      const saved = this.nextCursorsByTarget.get(target.key);
      return hasPullRequestCursors(saved) || (targets.length === 1 && !!this.nextCursor);
    }) : targets;
    if (fetchTargets.length === 0) return;

    const revision = ++this.readRevision;
    const projectId = this.projectId;
    const filter = this.filter;
    const query = this.query;
    const involvement = this.involvementFilter;
    const draft = this.draftFilter;
    const review = this.reviewFilter;
    const checks = this.checksFilter;
    const author = this.authorFilter;
    const filterOptions: PullRequestListFilterOptions = { involvement, draft, review, checks, author };
    const selectedEnv = this.selectedEnvLocalId || '';
    const selectedProject = this.selectedProjectKey || '';
    this.requestedQuery = query;
    const legacyCursor = append && targets.length === 1 ? this.nextCursor : '';
    const cursorSnapshot = new Map<string, Record<string, string>>();
    if (append) {
      for (const target of fetchTargets) {
        const saved = this.nextCursorsByTarget.get(target.key);
        if (saved) cursorSnapshot.set(target.key, saved);
      }
    }
    const current = (): boolean => {
      if (!this.alive || this.readRevision !== revision || !!this.selected) return false;
      if (this.projectId !== projectId || this.filter !== filter || this.query !== query) return false;
      if (this.involvementFilter !== involvement || this.draftFilter !== draft ||
        this.reviewFilter !== review || this.checksFilter !== checks || this.authorFilter !== author) return false;
      if ((this.selectedEnvLocalId || '') !== selectedEnv || (this.selectedProjectKey || '') !== selectedProject) return false;
      for (const target of fetchTargets) {
        if (target.client.generationValue() !== target.generation) return false;
      }
      if (this.enabledEnvironments().length === 0 && this.connection !== fetchTargets[0].client) return false;
      return true;
    };

    this.loading = true;
    if (!append) {
      this.error = '';
      this.errors = [];
      this.rows = [];
      this.nextCursor = '';
      this.nextCursorsByTarget.clear();
    }
    try {
      const multiTarget = targets.length > 1;
      const results: PullRequestTargetFetchResult[] = await Promise.all(
        fetchTargets.map(async (target: PullRequestListTarget): Promise<PullRequestTargetFetchResult> => {
          try {
            const savedCursors = append ? cursorSnapshot.get(target.key) : undefined;
            const useMap = hasPullRequestCursors(savedCursors) ? savedCursors : undefined;
            const cursorArg = append ? (firstPullRequestCursor(useMap) || legacyCursor) : '';
            const page = await target.client.listPullRequests(filter, query, cursorArg, target.projectId, useMap, filterOptions);
            return { target, page, errorMessage: '' };
          } catch (reason) {
            const message = (reason as Error).message || '读取失败';
            return { target, errorMessage: multiTarget && target.label ? target.label + '：' + message : message };
          }
        })
      );
      if (!current()) return;

      let incomingRows: PullRequestRow[] = [];
      const pageErrors: string[] = [];
      const failureErrors: string[] = [];
      let succeededCount = 0;

      for (const item of results) {
        if (item.page) {
          succeededCount++;
          const tagged = item.target.localId ?
            tagPullRequestRows(item.page.rows, item.target.localId, item.target.label) : item.page.rows;
          incomingRows = incomingRows.concat(tagged);
          for (const err of item.page.errors) {
            pageErrors.push(multiTarget && item.target.label ? item.target.label + '：' + err : err);
          }
          const parsedNext = normalizePullRequestCursors(item.page.nextCursors);
          if (hasPullRequestCursors(parsedNext)) {
            this.nextCursorsByTarget.set(item.target.key, parsedNext);
          } else if (item.page.nextCursor) {
            const fallback: Record<string, string> = {};
            fallback['default'] = item.page.nextCursor;
            this.nextCursorsByTarget.set(item.target.key, fallback);
          } else {
            this.nextCursorsByTarget.delete(item.target.key);
          }
        } else if (item.errorMessage) {
          failureErrors.push(item.errorMessage);
          if (!append) this.nextCursorsByTarget.delete(item.target.key);
        }
      }

      if (succeededCount === 0 && failureErrors.length > 0) {
        this.error = failureErrors.join('\n');
        this.nextCursor = this.firstPendingCursor();
        return;
      }

      this.rows = mergePullRequestRows(append ? this.rows : [], incomingRows, multiTarget, this.activeLocalId || '');
      const combinedErrors = pageErrors.concat(failureErrors);
      this.errors = append ? this.errors.concat(combinedErrors) : combinedErrors;
      this.nextCursor = this.firstPendingCursor();
    } catch (reason) {
      if (current()) this.error = (reason as Error).message;
    } finally { if (this.readRevision === revision) this.loading = false; }
  }

  private prKeyFor(row: PullRequestRow | undefined): string {
    if (!row) return '';
    return (row.localId || '') + ':' + (row.host || row.provider || '') + ':' +
      (row.projectId || this.projectId || '') + ':' + (row.repository || '') + ':' + String(row.number || 0);
  }

  private currentPrKey(): string {
    return this.prKeyFor(this.selected);
  }

  private envIdFor(connection: T3Client | undefined, row: PullRequestRow | undefined): string {
    const liveEnv = connection ? configEnvironmentId(connection.config) : '';
    if (liveEnv) return liveEnv;
    if (row && row.localId) return row.localId;
    return this.activeLocalId || '';
  }

  private currentEnvId(): string {
    const client = this.activeDetailClient();
    const liveEnv = client ? configEnvironmentId(client.config) : '';
    if (liveEnv) return liveEnv;
    if (this.loadedEnvironmentId) return this.loadedEnvironmentId;
    if (this.selected && this.selected.localId) return this.selected.localId;
    return this.activeLocalId || '';
  }

  private clearReviewDrafts(): void {
    this.drafts = [];
    this.draftsHeadSha = '';
    this.draftsStaleHead = false;
    this.lineComment = '';
    this.commenting = false;
    this.lineStart = -1;
    this.lineEnd = -1;
    this.reviewBody = '';
    this.reviewedHeadSha = '';
    this.commentBody = '';
    this.replyThread = '';
    this.replyBody = '';
    this.editing = false;
    this.editDirty = false;
  }

  private clearReactingTargets(): void {
    this.reactionGeneration += 1;
    this.reactingTargets.clear();
    this.reactingTargetsTick = Number.isFinite(this.reactingTargetsTick) ? this.reactingTargetsTick + 1 : 1;
  }

  private markStackConflict(environmentId: string, prKey: string): void {
    const key = pullRequestStackCacheKey(environmentId, prKey);
    if (!key) return;
    this.confirmedStacks.delete(key);
    if (this.conflictedStacks.has(key)) this.conflictedStacks.delete(key);
    this.conflictedStacks.add(key);
    while (this.conflictedStacks.size > MAX_CONFIRMED_PULL_REQUEST_STACKS) {
      const oldest = this.conflictedStacks.values().next().value as string | undefined;
      if (oldest === undefined) break;
      this.conflictedStacks.delete(oldest);
    }
  }

  private clearStackConflict(environmentId: string, prKey: string): void {
    const key = pullRequestStackCacheKey(environmentId, prKey);
    if (!key) return;
    this.conflictedStacks.delete(key);
  }

  private hasStackConflict(environmentId: string, prKey: string): boolean {
    const key = pullRequestStackCacheKey(environmentId, prKey);
    if (!key) return false;
    return this.conflictedStacks.has(key);
  }

  private applyStackLookupResult(
    stackCacheEnvId: string,
    prKey: string,
    row: PullRequestRow,
    detail: PullRequestDetailView,
    rawStack: Object
  ): void {
    const stackInfo = parsePullRequestStack(rawStack);
    if (isIncompletePullRequestStack(stackInfo)) {
      this.applyStackLookupFailure(
        stackCacheEnvId,
        prKey,
        row,
        detail,
        'Stack 信息缺少编号，请刷新重试',
        true,
        stackInfo.layers
      );
      return;
    }
    this.clearStackConflict(stackCacheEnvId, prKey);
    updateConfirmedPullRequestStackCache(this.confirmedStacks, stackCacheEnvId, prKey, stackInfo);
    this.stackNumber = stackInfo.number;
    this.stackLayers = stackInfo.layers;
    this.stackBase = stackInfo.base || '';
    this.stackFresh = true;
    this.stackCheckFailed = false;
    this.stackIncompleteReply = false;
    this.stackError = '';
  }

  private applyStackLookupFailure(
    stackCacheEnvId: string,
    prKey: string,
    row: PullRequestRow,
    detail: PullRequestDetailView,
    errorMessage: string,
    incompleteReply: boolean,
    incompleteLayers?: PullRequestStackLayer[]
  ): void {
    const retained = readConfirmedPullRequestStack(this.confirmedStacks, stackCacheEnvId, prKey);
    const membership: PullRequestStackMembershipInput = {
      row,
      detail,
      confirmedStack: retained,
      stackLayers: incompleteLayers
    };
    const distinctNumbers = collectPullRequestStackNumbers(membership);
    if (this.hasStackConflict(stackCacheEnvId, prKey) || distinctNumbers.length > 1) {
      this.markStackConflict(stackCacheEnvId, prKey);
      this.stackNumber = undefined;
      this.stackLayers = incompleteLayers && incompleteLayers.length > 0 ? incompleteLayers : [];
      this.stackBase = '';
    } else if (retained) {
      this.stackNumber = retained.number;
      this.stackLayers = incompleteLayers && incompleteLayers.length > 0 ? incompleteLayers : retained.layers;
      this.stackBase = retained.base || '';
    } else {
      this.stackNumber = distinctNumbers.length === 1 ? distinctNumbers[0] : undefined;
      this.stackLayers = incompleteLayers && incompleteLayers.length > 0 ? incompleteLayers : [];
      this.stackBase = detail.stackBase || (detail.stack && detail.stack.base ? detail.stack.base : '') || row.stackBase || '';
    }
    this.stackFresh = false;
    this.stackCheckFailed = true;
    this.stackIncompleteReply = incompleteReply;
    this.stackError = errorMessage;
  }

  private async open(
    row: PullRequestRow,
    strictConnection?: T3Client,
    expectedEnvironmentId?: string,
    autoRefresh: boolean = false
  ): Promise<void> {
    const connection = strictConnection !== undefined ? strictConnection : this.clientForRow(row);
    if (!this.alive || !connection || (this.busy && !this.readingDetail)) return;
    const previousKey = this.currentPrKey();
    const nextKey = this.prKeyFor(row);
    const nextEnvId = this.envIdFor(connection, row);
    const isDifferentPr = !previousKey || previousKey !== nextKey ||
      (!!this.loadedEnvironmentId && this.loadedEnvironmentId !== nextEnvId);
    const preserveEditOnStart = !isDifferentPr && (this.editing || this.editDirty);
    const snapshotEditTitle = this.editTitle;
    const snapshotEditBody = this.editBody;
    const targetEnvId = (expectedEnvironmentId !== undefined
      ? expectedEnvironmentId
      : (!isDifferentPr ? this.detailExpectedEnvId : '')).trim();
    if (targetEnvId) {
      const liveEnvId = this.clientEnvironmentId(connection);
      if (!liveEnvId || liveEnvId !== targetEnvId) {
        const message = '目标环境身份不匹配，已取消打开 PR';
        this.error = message;
        this.onStatus(message);
        return;
      }
    }
    const previousReviewedHead = isDifferentPr ? '' : this.reviewedHeadSha.trim();
    const revision = ++this.readRevision;
    const generation = connection.generationValue();
    const projectId = this.projectId;
    const rowProjectId = row.projectId || projectId;
    const repository = row.repository;
    const number = row.number;
    this.detailConnection = connection;
    this.detailExpectedEnvId = targetEnvId;
    const current = (): boolean => this.readCurrent(connection, generation, revision, projectId) &&
      !!this.selected && (this.selected.projectId || this.projectId) === rowProjectId &&
      this.selected.repository === repository && this.selected.number === number;
    this.selected = row;
    this.syncPullRequestRefreshSubscriptions();
    if (isDifferentPr) {
      this.clearReviewDrafts();
      this.clearReactingTargets();
      this.tab = 'overview';
    } else {
      this.lineStart = -1;
      this.lineEnd = -1;
    }
    this.patchFiles = []; this.diffError = '';
    this.selectedFile = ''; this.selectedHunk = '';
    this.lineStart = -1; this.lineEnd = -1;
    if (!autoRefresh || isDifferentPr) {
      this.detail = undefined; this.activity = undefined;
      this.invalidateAboutWorkflowRuns();
      this.error = ''; this.notice = '';
      this.guide = undefined; this.guideError = ''; this.guideBusy = false; this.activityError = '';
      this.liveChecks = []; this.liveChecksState = '';
      this.viewedServerStates = {}; this.viewedOptimistic = {}; this.viewedError = '';
    } else {
      this.error = '';
    }
    const cachedStack = this.hasStackConflict(nextEnvId, nextKey)
      ? undefined
      : readConfirmedPullRequestStack(this.confirmedStacks, nextEnvId, nextKey);
    if (cachedStack) {
      this.stackNumber = cachedStack.number;
      this.stackLayers = cachedStack.layers;
      this.stackBase = cachedStack.base || '';
    } else {
      this.stackLayers = [];
      this.stackNumber = undefined;
      this.stackBase = '';
    }
    this.stackFresh = false;
    this.stackCheckFailed = false;
    this.stackIncompleteReply = false;
    this.stackError = '';
    this.hunkWordDiffCache.clear();
    this.readingDetail = true; this.busy = true; this.loading = true;
    try {
      const ref = pullRequestRef(rowProjectId, repository, number, row.host || '');
      const detail = await connection.pullRequestDetail(ref);
      if (!current()) return;
      if (targetEnvId) {
        const liveEnvIdAfter = this.clientEnvironmentId(connection);
        if (!liveEnvIdAfter || liveEnvIdAfter !== targetEnvId) {
          throw new Error('PR 详情所属环境与目标环境不匹配');
        }
      }
      if (detail.number !== number || detail.repository !== repository ||
        (rowProjectId && detail.projectId !== rowProjectId)) throw new Error('PR 详情与所选页面不匹配');
      const nextHead = (detail.headSha || '').trim();
      this.detail = detail;
      this.reviewedHeadSha = nextHead;
      if (!isDifferentPr && this.drafts.length > 0) {
        const baseDraftHead = this.draftsHeadSha.trim() || previousReviewedHead;
        if (baseDraftHead && !this.draftsHeadSha) {
          this.draftsHeadSha = baseDraftHead;
        }
        if (this.draftsHeadSha && nextHead && nextHead !== this.draftsHeadSha) {
          this.draftsStaleHead = true;
          this.error = '远端 PR 已推送新提交（' + nextHead.slice(0, 7) + '），原有行内评论基于旧提交 ' +
            this.draftsHeadSha.slice(0, 7) + '，请核对代码行或清空旧草稿后再提交。';
        } else if (this.draftsHeadSha && nextHead && nextHead === this.draftsHeadSha) {
          this.draftsStaleHead = false;
        }
      }
      const stackCacheEnvId = this.envIdFor(connection, row);
      this.loadedEnvironmentId = stackCacheEnvId;
      void this.loadAboutWorkflowRuns(connection, row, detail, rowProjectId, true);
      const cachedAfterDetail = readConfirmedPullRequestStack(this.confirmedStacks, stackCacheEnvId, nextKey);
      if (pullRequestHasConflictingStackNumbers({
        row,
        detail,
        stackNumber: this.stackNumber,
        confirmedStack: cachedAfterDetail
      })) {
        this.markStackConflict(stackCacheEnvId, nextKey);
        this.stackNumber = undefined;
        this.stackLayers = [];
        this.stackBase = '';
        this.stackFresh = false;
      }
      try {
        const activity = await connection.pullRequestActivity(ref);
        if (!current()) return;
        this.activity = activity;
      } catch (reason) {
        if (!current()) return;
        this.activity = detail.activity;
        this.activityError = (reason as Error).message;
      }
      try {
        const response = await connection.pullRequestDiff(ref);
        if (!current()) return;
        this.patchFiles = orderParsedDiffFilesForReview(parseDiff(pullRequestPatch(response).patch));
      } catch (_) {
        if (!current()) return;
        this.patchFiles = [];
        this.diffError = '文件差异读取失败，请刷新后重试。';
      }
      try {
        const checks = await connection.pullRequestChecks(ref);
        if (!current()) return;
        if (checks) { this.liveChecks = checks.checks; this.liveChecksState = checks.state; }
      } catch (_) { if (!current()) return; }
      if (detail.viewedFilesSupported !== false) {
        try {
          const viewed = await connection.pullRequestFilesViewed(ref);
          if (!current()) return;
          const nextMap: Record<string, string> = {};
          for (const entry of viewed.files) nextMap[entry.path] = entry.state;
          this.viewedServerStates = nextMap;
        } catch (_) { if (!current()) return; }
      }
      const rowHasStackNumber = row.stackNumber !== undefined && Number.isSafeInteger(row.stackNumber) && row.stackNumber > 0;
      const detailHasStack = collectPullRequestStackNumbers({ detail }).length > 0 ||
        (detail.stackSize !== undefined && detail.stackSize > 1) ||
        (detail.stackPosition !== undefined && detail.stackPosition > 0) ||
        (detail.stack !== undefined && ((detail.stack.size !== undefined && detail.stack.size > 1) ||
          (detail.stack.position !== undefined && detail.stack.position > 0))) ||
        (detail.autoMergePlan !== undefined && (detail.autoMergePlan.scope === 'stack' ||
          (detail.autoMergePlan.stackNumber !== undefined && detail.autoMergePlan.stackNumber > 0)));
      const shouldQueryStack = row.stackSize > 1 || row.stackPosition > 0 || rowHasStackNumber || detailHasStack ||
        this.stackNumber !== undefined || cachedAfterDetail !== undefined ||
        this.hasStackConflict(stackCacheEnvId, nextKey) ||
        detail.stacks === true || detail.stackActions === true ||
        detail.stackAutoMerge === true || detail.capabilities?.stacks === true ||
        detail.capabilities?.stackActions === true || detail.capabilities?.stackAutoMerge === true;
      if (shouldQueryStack) {
        try {
          const rawStack = await connection.pullRequestStack(ref);
          if (!current()) return;
          this.applyStackLookupResult(stackCacheEnvId, nextKey, row, detail, rawStack);
        } catch (reason) {
          if (!current()) return;
          const errMsg = pullRequestErrorDetail(reason as Object) || (reason as Error).message || 'Stack 状态检查失败';
          this.applyStackLookupFailure(stackCacheEnvId, nextKey, row, detail, errMsg, false);
        }
      } else {
        this.clearStackConflict(stackCacheEnvId, nextKey);
        updateConfirmedPullRequestStackCache(this.confirmedStacks, stackCacheEnvId, nextKey, undefined);
        this.stackNumber = undefined;
        this.stackLayers = [];
        this.stackBase = '';
        this.stackFresh = true;
        this.stackCheckFailed = false;
        this.stackIncompleteReply = false;
        this.stackError = '';
      }
      try {
        const guide = await connection.pullRequestReviewGuide(ref);
        if (!current()) return;
        this.guide = guide;
      } catch (_) {
        if (!current()) return;
        this.guide = undefined;
      }
      const keepLocalEdit = !isDifferentPr && (
        preserveEditOnStart ||
        this.editing ||
        this.editDirty ||
        this.editTitle !== snapshotEditTitle ||
        this.editBody !== snapshotEditBody
      );
      if (!keepLocalEdit) {
        this.editTitle = detail.title;
        this.editBody = detail.body;
        this.editDirty = false;
      }
    } catch (reason) {
      if (current()) {
        this.error = (reason as Error).message;
        if (autoRefresh && !isDifferentPr && this.detail) {
          return;
        }
        this.selected = undefined;
        this.detailConnection = undefined;
        this.detailExpectedEnvId = '';
        this.loadedEnvironmentId = '';
        this.invalidateAboutWorkflowRuns();
        this.stackLayers = [];
        this.stackNumber = undefined;
        this.stackBase = '';
        this.stackFresh = false;
        this.stackCheckFailed = false;
        this.stackIncompleteReply = false;
        this.stackError = '';
        if (isDifferentPr) this.reviewedHeadSha = '';
        this.syncPullRequestRefreshSubscriptions();
      }
    } finally { if (this.readRevision === revision) this.finishDetailRead(); }
  }

  private async retryStackLookup(): Promise<void> {
    const connection = this.activeDetailClient();
    const row = this.selected;
    const detail = this.detail;
    if (!this.alive || !connection || !row || !detail || this.busy || this.readingDetail) return;
    const revision = this.readRevision;
    const generation = connection.generationValue();
    const projectId = this.projectId;
    const rowProjectId = row.projectId || projectId;
    const repository = row.repository;
    const number = row.number;
    const stackCacheEnvId = this.envIdFor(connection, row);
    const prKey = this.prKeyFor(row);
    const current = (): boolean => this.readCurrent(connection, generation, revision, projectId) &&
      !!this.selected && (this.selected.projectId || this.projectId) === rowProjectId &&
      this.selected.repository === repository && this.selected.number === number;
    this.busy = true;
    this.error = '';
    try {
      const ref = pullRequestRef(rowProjectId, repository, number, row.host || '');
      const rawStack = await connection.pullRequestStack(ref);
      if (!current()) return;
      this.applyStackLookupResult(stackCacheEnvId, prKey, row, detail, rawStack);
      this.loadedEnvironmentId = stackCacheEnvId;
    } catch (reason) {
      if (!current()) return;
      const errMsg = pullRequestErrorDetail(reason as Object) || (reason as Error).message || 'Stack 状态检查失败';
      this.applyStackLookupFailure(stackCacheEnvId, prKey, row, detail, errMsg, false);
    } finally {
      if (this.readRevision === revision) this.busy = false;
    }
  }

  private aboutWorkflowEnvironmentId(): string {
    const activeClient = this.activeDetailClient();
    if (activeClient) {
      const liveId = activeClient.currentEnvironmentId();
      if (liveId) return liveId;
      const fromConfig = configEnvironmentId(activeClient.config);
      if (fromConfig) return fromConfig;
    }
    const targetLocal = this.selected?.localId || this.activeLocalId || '';
    if (targetLocal) {
      const entry = (this.environments || []).find((item: EnvironmentEntry) => item.localId === targetLocal);
      if (entry && entry.environmentId) return entry.environmentId;
    }
    return this.loadedEnvironmentId || '';
  }

  private canReadAboutWorkflows(connection: T3Client | undefined): boolean {
    if (!connection || connection.ready !== true || connection.workflowsEnabled !== true) {
      return false;
    }
    return connection.canScope('orchestration:read') === true;
  }

  private aboutWorkflowAccessSignature(connection: T3Client): string {
    const canRead = typeof connection.canScope === 'function' ? connection.canScope('orchestration:read') : undefined;
    return String(connection.generationValue()) + ':' +
      (connection.workflowsEnabled === true ? '1' : '0') + ':' +
      (canRead === true ? '1' : (canRead === false ? '0' : 'u'));
  }

  private aboutWorkflowDeniedKeyFor(connection: T3Client, prKey: string): string {
    const aboutKey = String(connection.generationValue()) + ':' + prKey;
    return aboutKey + '\0' + this.aboutWorkflowAccessSignature(connection);
  }

  private isAboutWorkflowDeniedError(error: Object | undefined): boolean {
    if (error === undefined || error === null) return false;
    const row = optionalRecord(error);
    if (row) {
      const tag = typeof row.errorTag === 'string' ? row.errorTag :
        (typeof row._tag === 'string' ? row._tag : '');
      if (tag === 'EnvironmentAuthorizationError' ||
        tag === 'AuthorizationError' ||
        tag === 'UnauthorizedError' ||
        tag === 'ForbiddenError') {
        return true;
      }
      const reason = typeof row.errorReason === 'string' ? row.errorReason.toLowerCase() : '';
      if (reason === 'unauthorized' ||
        reason === 'forbidden' ||
        reason === 'permission_denied' ||
        reason === 'disabled' ||
        reason === 'workflows_disabled') {
        return true;
      }
    }
    const parts: string[] = [];
    if (row) {
      if (typeof row.errorMessage === 'string' && row.errorMessage) parts.push(row.errorMessage);
      if (typeof row.message === 'string' && row.message) parts.push(row.message);
      if (typeof row.errorFailure === 'string' && row.errorFailure) parts.push(row.errorFailure);
    }
    if (error instanceof Error && typeof error.message === 'string' && error.message) {
      parts.push(error.message);
    }
    const combined = parts.join(' ');
    if (!combined) return false;
    return /workflows\s+are\s+off|workflows?\s+(?:is|are)?\s*disabled|工作流未开启|未开启工作流|工作流已关闭|权限不足|没有查看工作流的权限|没有操作工作流的权限|会话权限尚未确认|无权查看|无权操作|无权限|unauthorized|not\s+authorized|forbidden|permission\s+denied|missing\s+scope|insufficient\s+scope/i.test(combined);
  }

  private invalidateAboutWorkflowRuns(): void {
    this.aboutWorkflowGen++;
    this.aboutWorkflowLoadedKey = '';
    this.aboutWorkflowDeniedKey = '';
    if (this.aboutWorkflowRuns.length > 0) {
      this.aboutWorkflowRuns = [];
    }
  }

  private syncAboutWorkflowAccess(): void {
    const conn = this.detailConnection;
    if (!this.selected || !this.detail || !this.canReadAboutWorkflows(conn)) {
      this.invalidateAboutWorkflowRuns();
      return;
    }
    if (this.selected.localId) {
      if (this.environments && this.environments.length > 0) {
        const envStillEnabled = this.enabledEnvironments().some(
          (entry: EnvironmentEntry) => entry.localId === this.selected!.localId
        );
        if (!envStillEnabled) {
          this.invalidateAboutWorkflowRuns();
          return;
        }
      }
      if (this.connectionFor) {
        const live = this.connectionFor(this.selected.localId);
        if (live !== conn) {
          this.invalidateAboutWorkflowRuns();
          return;
        }
      }
    }
    if (this.detailExpectedEnvId) {
      const liveEnvId = this.clientEnvironmentId(conn);
      if (!liveEnvId || liveEnvId !== this.detailExpectedEnvId) {
        this.invalidateAboutWorkflowRuns();
        return;
      }
    }
    const prKey = this.currentPrKey();
    const currentKey = String(conn!.generationValue()) + ':' + prKey;
    const currentDeniedKey = this.aboutWorkflowDeniedKeyFor(conn!, prKey);
    if (this.aboutWorkflowDeniedKey && this.aboutWorkflowDeniedKey === currentDeniedKey) {
      return;
    }
    if (this.aboutWorkflowLoadedKey !== currentKey) {
      void this.loadAboutWorkflowRuns(conn!, this.selected, this.detail, this.selected.projectId || this.projectId, false);
    }
  }

  private onRefreshTick(): void {
    if (!this.alive) return;
    this.syncAboutWorkflowAccess();
    this.syncPullRequestRefreshSubscriptions();
  }

  private async loadAboutWorkflowRuns(
    connection: T3Client,
    row: PullRequestRow,
    detail: PullRequestDetailView,
    rowProjectId: string,
    force: boolean = false
  ): Promise<void> {
    const expectedKey = this.prKeyFor(row);
    const deniedKey = this.aboutWorkflowDeniedKeyFor(connection, expectedKey);
    if (force) {
      this.aboutWorkflowDeniedKey = '';
    } else if (this.aboutWorkflowDeniedKey && this.aboutWorkflowDeniedKey === deniedKey) {
      return;
    }
    const gen = ++this.aboutWorkflowGen;
    this.aboutWorkflowRuns = [];
    this.aboutWorkflowLoadedKey = '';
    if (!this.alive || !this.canReadAboutWorkflows(connection)) {
      return;
    }
    const generation = connection.generationValue();
    const prProjectId = detail.projectId || rowProjectId;
    const prRepo = detail.repository || row.repository;
    const prNumber = detail.number;
    const subject = (detail.url || row.url || (prRepo + '#' + String(prNumber))).trim();
    if (!subject || !prProjectId || !prRepo || !Number.isSafeInteger(prNumber) || prNumber <= 0) {
      return;
    }
    this.aboutWorkflowLoadedKey = String(generation) + ':' + expectedKey;
    try {
      const prRef = record(pullRequestRef(prProjectId, prRepo, prNumber, row.host || ''));
      const payload = workflowRunsAboutPayload(subject, prRef);
      const raw = await connection.workflowRunsAbout(payload);
      if (!this.alive || this.aboutWorkflowGen !== gen || this.detailConnection !== connection ||
        !this.canReadAboutWorkflows(connection) ||
        connection.generationValue() !== generation || this.currentPrKey() !== expectedKey) {
        if (this.aboutWorkflowGen === gen) {
          this.aboutWorkflowLoadedKey = '';
          this.aboutWorkflowRuns = [];
        }
        return;
      }
      this.aboutWorkflowDeniedKey = '';
      const about = parseWorkflowRunsAbout(raw);
      const groups = groupWorkflowRuns([], about.runs, about.questions);
      this.aboutWorkflowRuns = allWorkflowRunNodes(groups);
    } catch (reason) {
      if (this.alive && this.aboutWorkflowGen === gen) {
        this.aboutWorkflowRuns = [];
        this.aboutWorkflowLoadedKey = '';
        if (this.isAboutWorkflowDeniedError(reason as Object)) {
          this.aboutWorkflowDeniedKey = deniedKey;
          if (typeof connection.refreshSessionAccess === 'function') {
            void connection.refreshSessionAccess().catch(() => {});
          }
        }
      }
    }
  }

  private workflowRunTitle(node: WorkflowRunNode): string {
    const title = node.run.title ? node.run.title.trim() : '';
    return title || node.run.workflow || node.run.runId;
  }

  private workflowQuestionTitle(node: WorkflowRunNode): string {
    if (node.questions.length === 0) return '';
    return readWorkflowQuestion(node.questions[0]).title;
  }

  private workflowRunWord(node: WorkflowRunNode): string {
    return workflowRunState(node).word;
  }

  private workflowRunBadgeTone(node: WorkflowRunNode): BadgeTone {
    const tone: WorkflowRunTone = workflowRunState(node).tone;
    if (tone === 'input') return 'warning';
    if (tone === 'failed') return 'danger';
    if (tone === 'working') return 'info';
    if (tone === 'done') return 'success';
    return 'neutral';
  }

  private closeDetail(): void {
    this.clearPullRequestRefreshTimers();
    this.readRevision++;
    this.invalidateAboutWorkflowRuns();
    this.detailConnection = undefined;
    this.detailExpectedEnvId = '';
    this.loadedEnvironmentId = '';
    this.finishDetailRead();
    this.clearReviewDrafts();
    this.clearReactingTargets();
    this.selected = undefined; this.detail = undefined; this.activity = undefined;
    this.patchFiles = []; this.panelMode = ''; this.notice = ''; this.error = '';
    this.guide = undefined; this.guideError = ''; this.guideBusy = false;
    this.liveChecks = []; this.liveChecksState = '';
    this.viewedServerStates = {}; this.viewedOptimistic = {}; this.viewedError = '';
    this.stackLayers = [];
    this.stackNumber = undefined;
    this.stackBase = '';
    this.stackFresh = false;
    this.stackCheckFailed = false;
    this.stackIncompleteReply = false;
    this.stackError = '';
    this.hunkWordDiffCache.clear();
    this.syncPullRequestRefreshSubscriptions();
    void this.loadList();
  }

  private async loadGuide(): Promise<void> {
    const connection = this.activeDetailClient();
    if (!this.alive || !connection || !this.selected || this.guideBusy || this.readingDetail) return;
    const revision = this.readRevision;
    const generation = connection.generationValue();
    const projectId = this.projectId;
    const current = (): boolean => this.readCurrent(connection, generation, revision, projectId);
    this.guideBusy = true; this.guideError = '';
    try {
      const guide = await connection.pullRequestReviewGuide(this.ref());
      if (current()) this.guide = guide;
    } catch (reason) { if (current()) this.guideError = (reason as Error).message; }
    finally { if (this.readRevision === revision) this.guideBusy = false; }
  }

  private async generateGuide(): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || this.guideBusy) return;
    this.guideBusy = true; this.guideError = ''; this.notice = '正在请求 Agent 生成评审向导…';
    try {
      this.guide = await connection.generatePullRequestReviewGuide(this.ref());
      this.notice = '';
    } catch (reason) { this.guideError = (reason as Error).message; }
    finally { this.guideBusy = false; }
  }

  private selectedChanged(): void {
    this.onDetailChange(!!this.selected);
    this.syncPullRequestRefreshSubscriptions();
  }

  private shortSha(sha: string): string {
    const trimmed = sha.trim();
    return trimmed ? trimmed.slice(0, 7) : '未知提交';
  }

  private supportsStackActions(): boolean {
    if (!this.detail) return false;
    return this.detail.stackActions === true || this.detail.capabilities?.stackActions === true;
  }

  private supportsStackAutoMerge(): boolean {
    if (!this.detail) return false;
    return this.detail.stackAutoMerge === true || this.detail.capabilities?.stackAutoMerge === true;
  }

  private hasStack(): boolean {
    return this.stackNumber !== undefined && Number.isSafeInteger(this.stackNumber) && this.stackNumber > 0;
  }

  private stackAutoMergeScope(): PullRequestStackScope | undefined {
    if (!this.detail || !this.hasStack()) return undefined;
    return evaluatePullRequestStackScope(this.stackLayers, this.detail.number);
  }

  private isStackAutoMergeAction(): boolean {
    return this.hasStack() && this.supportsStackActions() && this.supportsStackAutoMerge();
  }

  private autoMergeStatusBadgeText(): string {
    if (!this.detail || !this.detail.autoMergeEnabled) return '';
    const method = (this.detail.autoMergeMethod || '').trim();
    return method ? ('自动合并已开启 · ' + method) : '自动合并已开启';
  }

  private stackAutoMergeButtonLabel(): string {
    const scope = this.stackAutoMergeScope();
    if (scope && scope.layers.length > 0) {
      return '开启 Stack 自动合并（' + scope.layers.length + ' 个 PR）';
    }
    return '开启 Stack 自动合并';
  }

  private autoMergeBlockedReason(): string {
    if (!this.detail || this.detail.autoMergeEnabled || this.detail.mergeQueue !== undefined ||
      !this.detail.actions.includes('enable-auto-merge')) return '';
    if (this.hasStack()) {
      if (!this.supportsStackActions() || !this.supportsStackAutoMerge()) {
        return '当前服务端或仓库不支持 Stack 自动合并。';
      }
      if (!this.stackFresh) {
        return this.stackCheckFailed
          ? 'Stack 状态检查失败，请刷新后再开启 Stack 自动合并。'
          : 'Stack 状态未刷新，请刷新后再开启 Stack 自动合并。';
      }
      const scope = evaluatePullRequestStackScope(this.stackLayers, this.detail.number);
      if (scope.reason) return scope.reason;
      if (this.detail.mergeMethods.length === 0) return '当前仓库没有可用的合并方式。';
      if (!(this.detail.headSha || '').trim()) return '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return '';
    }
    if (!singlePullRequestMergeAllowed(this.supportsStackActions(), false, this.stackFresh)) {
      return this.stackCheckFailed ? 'Stack 状态检查失败，请刷新后再操作。' : 'Stack 状态尚未就绪，请刷新后再操作。';
    }
    return '';
  }

  private disableAutoMergeTarget(): DisableAutoMergeTargetResolution {
    if (!this.detail) {
      return { allowed: false, stackNumber: undefined, isStackCancel: false, reason: '' };
    }
    const currentEnv = this.currentEnvId();
    if (this.loadedEnvironmentId && currentEnv && this.loadedEnvironmentId !== currentEnv) {
      return {
        allowed: false,
        stackNumber: undefined,
        isStackCancel: false,
        reason: '当前环境已切换，请先刷新 PR 后再操作。'
      };
    }
    const supportsActions = this.supportsStackActions();
    const supportsAuto = this.supportsStackAutoMerge();
    const prKey = this.currentPrKey();
    if (this.stackFresh && !this.stackCheckFailed && !this.stackIncompleteReply) {
      return resolveDisableAutoMergeTarget({
        supportsStackActions: supportsActions,
        supportsStackAutoMerge: supportsAuto,
        freshStackNumber: this.stackNumber,
        stackNumber: this.stackNumber,
        stackLayers: this.stackLayers,
        knownInStack: this.hasStack() || this.stackLayers.length > 0,
        stackFresh: true,
        stackCheckFailed: false,
        incompleteStackReply: false
      });
    }
    const confirmed = readConfirmedPullRequestStack(this.confirmedStacks, currentEnv, prKey);
    const detailStackNumber = this.detail.stackNumber !== undefined
      ? this.detail.stackNumber
      : (this.detail.stack
        ? (this.detail.stack.stackNumber !== undefined ? this.detail.stack.stackNumber : this.detail.stack.number)
        : undefined);
    const membership: PullRequestStackMembershipInput = {
      row: this.selected,
      detail: this.detail,
      stackNumber: this.stackNumber,
      stackLayers: this.stackLayers,
      confirmedStack: confirmed
    };
    return resolveDisableAutoMergeTarget({
      supportsStackActions: supportsActions,
      supportsStackAutoMerge: supportsAuto,
      stackNumber: this.stackNumber,
      cachedStackNumber: confirmed ? confirmed.number : undefined,
      detailStackNumber,
      planStackNumber: this.detail.autoMergePlan ? this.detail.autoMergePlan.stackNumber : undefined,
      rowStackNumber: this.selected ? this.selected.stackNumber : undefined,
      row: this.selected,
      detail: this.detail,
      confirmedStack: confirmed,
      stackLayers: this.stackLayers,
      knownInStack: pullRequestKnownInStack(membership) || this.stackIncompleteReply,
      stackFresh: this.stackFresh,
      stackCheckFailed: this.stackCheckFailed,
      incompleteStackReply: this.stackIncompleteReply,
      hasStackConflict: this.hasStackConflict(currentEnv, prKey)
    });
  }

  private disableAutoMergeBlockedReason(): string {
    if (!this.detail || !this.detail.actions.includes('disable-auto-merge')) return '';
    const target = this.disableAutoMergeTarget();
    return target.allowed ? '' : target.reason;
  }

  private stackLookupNotice(): string {
    const blocked = this.disableAutoMergeBlockedReason();
    if (blocked) {
      return this.stackError ? (blocked + '（' + this.stackError + '）') : blocked;
    }
    if (!this.stackCheckFailed) return '';
    const detailPart = this.stackError ? ('（' + this.stackError + '）') : '';
    if (this.hasStack()) {
      return 'Stack #' + String(this.stackNumber) + ' 状态刷新失败' + detailPart + '，已保留上次确认的 Stack 信息；开启或合并 Stack 需先刷新成功。';
    }
    return 'Stack 状态查询失败' + detailPart + '，请刷新重试。';
  }

  private canTriggerAutoMerge(): boolean {
    if (!this.detail || this.busy || this.detail.autoMergeEnabled || this.detail.mergeQueue !== undefined ||
      !this.detail.actions.includes('enable-auto-merge')) {
      return false;
    }
    if (this.hasStack()) {
      return canEnableStackAutoMerge(this.detail, this.stackNumber, this.stackLayers, this.stackFresh);
    }
    return singlePullRequestMergeAllowed(this.supportsStackActions(), false, this.stackFresh);
  }

  private stackHeadsMatch(expected: PullRequestStackHead[], live: PullRequestStackHead[]): boolean {
    if (expected.length !== live.length) return false;
    for (let i = 0; i < expected.length; i += 1) {
      if (expected[i].number !== live[i].number ||
        expected[i].headSha.trim() !== live[i].headSha.trim()) {
        return false;
      }
    }
    return true;
  }

  private stackHeadsUnchanged(pin: PullRequestMutationPin): boolean {
    if (!this.detail || !this.stackFresh || this.stackCheckFailed) return false;
    const liveHead = (this.detail.headSha || '').trim();
    if (!liveHead || liveHead !== pin.expectedHeadSha) return false;
    if (pin.stackNumber !== undefined && this.stackNumber !== pin.stackNumber) return false;
    if (!pin.expectedStackHeads || pin.expectedStackHeads.length === 0) return false;
    const liveScope = evaluatePullRequestStackScope(this.stackLayers, this.detail.number);
    if (liveScope.reason !== '') return false;
    return this.stackHeadsMatch(pin.expectedStackHeads, liveScope.heads);
  }

  private stackMergeHeads(): PullRequestStackHead[] | undefined {
    if (!this.detail) return undefined;
    if (!this.supportsStackActions()) return undefined;
    if (!this.stackFresh) return undefined;
    if (this.stackNumber === undefined || !Number.isSafeInteger(this.stackNumber) || this.stackNumber <= 0) {
      return undefined;
    }
    const headSha = (this.detail.headSha || '').trim();
    if (!headSha) return undefined;
    return buildStackMergeHeads(this.stackLayers, this.detail.number);
  }

  private stackMergeLayerCount(): number {
    const heads = this.stackMergeHeads();
    return heads ? heads.length : 0;
  }

  private revalidateDraftsForCurrentHead(): void {
    const currentHead = (this.detail?.headSha || this.reviewedHeadSha || '').trim();
    if (!currentHead) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    this.draftsHeadSha = currentHead;
    this.draftsStaleHead = false;
    this.error = '';
  }

  private clearStaleLineDrafts(): void {
    this.drafts = [];
    this.draftsHeadSha = '';
    this.draftsStaleHead = false;
    this.error = '';
  }

  private confirmMerge(method: string): void {
    if (!this.detail || this.busy) return;
    const headSha = (this.detail.headSha || '').trim();
    if (!headSha) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    if ((this.supportsStackActions() || this.supportsStackAutoMerge() || this.hasStack() ||
      this.stackLayers.length > 0 || this.stackIncompleteReply) && (!this.stackFresh || this.stackCheckFailed)) {
      this.error = 'Stack 信息尚未刷新完成或已过期，请刷新后重试。';
      return;
    }
    const pin = pinPullRequestMutation(this.currentEnvId(), this.currentPrKey(), headSha);
    const shaLabel = '，目标提交：' + this.shortSha(pin.expectedHeadSha);
    AlertDialog.show({
      title: '合并 PR？',
      message: '方式：' + method + shaLabel,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '合并',
        action: () => {
          if (!pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
            this.error = '当前 PR 或环境已切换，已取消合并操作。';
            return;
          }
          void this.runAction('merge', method, { expectedHeadSha: pin.expectedHeadSha }, pin);
        }
      }
    });
  }

  private confirmAutoMerge(method?: string): void {
    if (!this.detail || this.busy) return;
    const headSha = (this.detail.headSha || '').trim();
    if (!headSha) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    const requestedMethod = typeof method === 'string' ? method.trim() : '';
    if (this.hasStack()) {
      if (!this.supportsStackActions() || !this.supportsStackAutoMerge()) {
        this.error = '当前服务端或仓库不支持 Stack 自动合并。';
        return;
      }
      if (!this.stackFresh) {
        this.error = this.stackCheckFailed
          ? 'Stack 状态检查失败，请刷新核对后再操作。'
          : 'Stack 状态已过期或检查失败，请刷新核对后再操作。';
        return;
      }
      const scope = evaluatePullRequestStackScope(this.stackLayers, this.detail.number);
      if (scope.reason) {
        this.error = scope.reason;
        return;
      }
      if (scope.heads.length === 0) {
        this.error = '请刷新 Stack 以获取所有层级的最新提交 SHA。';
        return;
      }
      const chosenMethod = requestedMethod
        ? (this.detail.mergeMethods.length === 0 || this.detail.mergeMethods.includes(requestedMethod) ? requestedMethod : '')
        : (this.detail.mergeMethods.length > 0 ? this.detail.mergeMethods[0] : '');
      if (!chosenMethod) {
        this.error = '当前仓库没有可用的合并方式。';
        return;
      }
      const pin = pinPullRequestMutation(
        this.currentEnvId(),
        this.currentPrKey(),
        headSha,
        this.stackNumber,
        scope.heads
      );
      const layerText = scope.layers.map((layer: PullRequestStackLayer) => '#' + layer.number).join(' → ');
      const basePart = this.stackBase ? (' 合入 ' + this.stackBase) : '';
      const shaLabel = '，目标提交：' + this.shortSha(pin.expectedHeadSha);
      AlertDialog.show({
        title: '开启 Stack 自动合并？',
        message: '将在满足条件后按顺序自动合并 ' + layerText + basePart + '（方式：' + chosenMethod + shaLabel + '）。若条件已满足，可能会立即合并。',
        primaryButton: { value: '取消', action: () => {} },
        secondaryButton: {
          value: '确认开启',
          action: () => {
            if (!pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
              this.error = '当前 PR 或环境已切换，已取消 Stack 自动合并操作。';
              return;
            }
            if (!this.stackFresh || this.stackCheckFailed) {
              this.error = 'Stack 信息尚未刷新完成或已过期，请刷新后重试。';
              return;
            }
            if (!this.stackHeadsUnchanged(pin)) {
              this.error = 'PR 或 Stack 提交已更新，请重新核对后再操作。';
              return;
            }
            void this.runAction('enable-auto-merge', chosenMethod, {
              expectedHeadSha: pin.expectedHeadSha,
              stackNumber: pin.stackNumber,
              expectedStackHeads: pin.expectedStackHeads
            }, pin);
          }
        }
      });
      return;
    }
    if (!singlePullRequestMergeAllowed(this.supportsStackActions(), false, this.stackFresh)) {
      this.error = this.stackCheckFailed ? 'Stack 状态检查失败，请刷新核对后再操作。' : 'Stack 状态尚未就绪，请刷新核对后再操作。';
      return;
    }
    const chosenMethod = requestedMethod || (this.detail.mergeMethods.length > 0 ? this.detail.mergeMethods[0] : '');
    const pin = pinPullRequestMutation(this.currentEnvId(), this.currentPrKey(), headSha);
    const methodLabel = chosenMethod ? ('方式：' + chosenMethod) : '使用默认合并方式';
    const shaLabel = '，目标提交：' + this.shortSha(pin.expectedHeadSha);
    AlertDialog.show({
      title: '开启自动合并？',
      message: methodLabel + shaLabel,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '确认开启',
        action: () => {
          if (!pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
            this.error = '当前 PR 或环境已切换，已取消自动合并操作。';
            return;
          }
          void this.runAction('enable-auto-merge', chosenMethod, { expectedHeadSha: pin.expectedHeadSha }, pin);
        }
      }
    });
  }

  private confirmDisableAutoMerge(): void {
    if (!this.detail || this.busy) return;
    const target = this.disableAutoMergeTarget();
    if (!target.allowed) {
      this.error = target.reason || 'Stack 信息查询失败，无法确认所属 Stack 编号。请先刷新重试，避免仅取消当前 PR 而遗留栈内下层自动合并。';
      return;
    }
    const isStackCancel = target.isStackCancel;
    const capturedStackNumber = target.stackNumber;
    const pin = pinPullRequestMutation(this.currentEnvId(), this.currentPrKey(), '', capturedStackNumber);
    AlertDialog.show({
      title: isStackCancel ? '取消 Stack 自动合并？' : '取消自动合并？',
      message: isStackCancel
        ? ('将取消 Stack #' + String(capturedStackNumber) + ' 中此 PR 及其下层排队的自动合并计划。')
        : '将停止在此 PR 满足条件时自动合并。',
      primaryButton: { value: '保留', action: () => {} },
      secondaryButton: {
        value: '确认取消',
        action: () => {
          if (!pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
            this.error = '当前 PR 或环境已切换，已取消操作。';
            return;
          }
          const liveTarget = this.disableAutoMergeTarget();
          if (!liveTarget.allowed) {
            this.error = liveTarget.reason || 'Stack 信息未就绪，已取消操作。';
            return;
          }
          if (capturedStackNumber !== liveTarget.stackNumber || isStackCancel !== liveTarget.isStackCancel) {
            this.error = 'PR 的 Stack 状态已变化，请重新确认后再操作。';
            return;
          }
          const extra: PullRequestActionExtra | undefined = capturedStackNumber !== undefined
            ? { stackNumber: capturedStackNumber }
            : undefined;
          void this.runAction('disable-auto-merge', '', extra, pin);
        }
      }
    });
  }

  private confirmStackMerge(): void {
    if (!this.detail || this.busy) return;
    const headSha = (this.detail.headSha || '').trim();
    if (!headSha) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    if (!this.supportsStackActions()) {
      this.error = '当前服务端或仓库不支持 Stack 合并操作。';
      return;
    }
    if (!this.stackFresh) {
      this.error = this.stackCheckFailed
        ? 'Stack 状态检查失败，请刷新核对后再合并。'
        : 'Stack 状态已过期，请刷新核对后再合并。';
      return;
    }
    if (this.stackNumber === undefined || !Number.isSafeInteger(this.stackNumber) || this.stackNumber <= 0) {
      this.error = '缺少有效的 Stack 编号，请刷新核对后再操作。';
      return;
    }
    const heads = buildStackMergeHeads(this.stackLayers, this.detail.number);
    if (!heads || heads.length < 2) {
      this.error = 'Stack 层级信息不完整或缺少提交 SHA，请刷新核对后再合并。';
      return;
    }
    const method = this.detail.mergeMethods.length > 0 ? this.detail.mergeMethods[0] : 'squash';
    const pin = pinPullRequestMutation(
      this.currentEnvId(),
      this.currentPrKey(),
      headSha,
      this.stackNumber,
      heads
    );
    const shaLabel = '，目标提交：' + this.shortSha(pin.expectedHeadSha);
    AlertDialog.show({
      title: '合并整个 Stack？',
      message: '将按顺序合并 ' + heads.map((h: PullRequestStackHead) => '#' + h.number).join(' → ') +
        '（方式：' + method + shaLabel + '）。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '确认合并',
        action: () => {
          if (!pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
            this.error = '当前 PR 或环境已切换，已取消 Stack 合并操作。';
            return;
          }
          void this.runAction('merge', method, {
            expectedHeadSha: pin.expectedHeadSha,
            stackNumber: pin.stackNumber,
            expectedStackHeads: pin.expectedStackHeads
          }, pin);
        }
      }
    });
  }

  private confirmSubmitReview(verdict: string): void {
    if (!this.detail || this.busy) return;
    if (this.drafts.length > 0 && this.draftsStaleHead) {
      this.error = '原有行内评论基于旧提交，请先核对确认或清空旧草稿后再提交审阅。';
      return;
    }
    const targetSha = (this.reviewedHeadSha || this.detail.headSha || '').trim();
    if (!targetSha) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    const pin = pinPullRequestMutation(this.currentEnvId(), this.currentPrKey(), targetSha);
    const verdictLabel = verdict === 'approve' ? '批准' : verdict === 'request-changes' ? '请求修改' : '评论';
    const shaPart = '，审阅提交：' + this.shortSha(pin.expectedHeadSha);
    const draftPart = '，行内草稿 ' + this.drafts.length + ' 条';
    const isAdvisoryApprove = verdict === 'approve' &&
      (this.detail.approvalAdvisory === true || this.detail.viewerPermissions?.approvalAdvisory === true);
    const advisoryPart = isAdvisoryApprove
      ? ('\n注意：' + (this.detail.approvalAdvisoryNote || '你的批准仅作参考，不会计入仓库要求的必需评审数。'))
      : '';
    AlertDialog.show({
      title: '提交评审？',
      message: '结论：' + verdictLabel + shaPart + draftPart + advisoryPart,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '确认提交',
        action: () => {
          if (!pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
            this.error = '当前 PR 或环境已切换，已取消评审提交。';
            return;
          }
          void this.submitReview(verdict, pin);
        }
      }
    });
  }

  private async runAction(action: string, mergeMethod: string = '', extra?: PullRequestActionExtra,
    pin?: PullRequestMutationPin): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || this.busy) return;
    if (pin && !pullRequestPinMatches(pin, this.currentEnvId(), this.currentPrKey())) {
      this.error = '当前 PR 或环境已切换，已取消操作。';
      return;
    }
    if (pin?.stackNumber !== undefined && extra?.stackNumber !== undefined && pin.stackNumber !== extra.stackNumber) {
      this.error = 'Stack 状态已变化，请重新确认。';
      return;
    }
    const stackNum = pin?.stackNumber !== undefined ? pin.stackNumber : extra?.stackNumber;
    const stackHeads = pin?.expectedStackHeads !== undefined ? pin.expectedStackHeads : extra?.expectedStackHeads;
    const isStackOp = action === 'merge-stack' || stackNum !== undefined || stackHeads !== undefined;
    const guarded = action === 'merge' || action === 'enable-auto-merge' || action === 'merge-stack';
    if (guarded) {
      const expectedSha = ((pin ? pin.expectedHeadSha : '') || (extra && extra.expectedHeadSha ? extra.expectedHeadSha : '')).trim();
      if (!expectedSha) {
        this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
        return;
      }
      if (isStackOp) {
        if (!this.stackFresh || this.stackCheckFailed) {
          this.error = 'Stack 信息尚未刷新完成或已过期，请刷新后重试。';
          return;
        }
        const validStackNum = stackNum !== undefined && Number.isSafeInteger(stackNum) && stackNum > 0;
        const validHeads = !!stackHeads && stackHeads.length > 0 &&
          !stackHeads.some((item: PullRequestStackHead) =>
            !Number.isSafeInteger(item.number) || item.number <= 0 || !item.headSha || !item.headSha.trim());
        if (action === 'enable-auto-merge') {
          if (!this.supportsStackActions() || !this.supportsStackAutoMerge() || !validStackNum || !validHeads) {
            this.error = 'Stack 自动合并参数不完整或服务端不支持 Stack 自动合并，请刷新核对后再操作。';
            return;
          }
        } else {
          if (!this.supportsStackActions() || !validStackNum || !validHeads || !stackHeads || stackHeads.length < 2) {
            this.error = 'Stack 合并参数不完整或服务端不支持 Stack 操作，请刷新核对后再操作。';
            return;
          }
        }
        if (stackNum !== this.stackNumber) {
          this.error = 'Stack 状态已变化，请重新确认。';
          return;
        }
        const liveHead = this.detail ? (this.detail.headSha || '').trim() : '';
        if (!this.detail || !liveHead || liveHead !== expectedSha) {
          this.error = 'PR 或 Stack 提交已更新，请重新核对后再操作。';
          return;
        }
        if (action === 'enable-auto-merge') {
          const liveScope = evaluatePullRequestStackScope(this.stackLayers, this.detail.number);
          if (liveScope.reason !== '' || !stackHeads || !this.stackHeadsMatch(stackHeads, liveScope.heads)) {
            this.error = liveScope.reason || 'PR 或 Stack 提交已更新，请重新核对后再操作。';
            return;
          }
        } else {
          const liveHeads = buildStackMergeHeads(this.stackLayers, this.detail.number);
          if (!liveHeads || !stackHeads || !this.stackHeadsMatch(stackHeads, liveHeads)) {
            this.error = 'PR 或 Stack 提交已更新，请重新核对后再操作。';
            return;
          }
        }
      } else {
        const requiresFreshStack = this.supportsStackActions() || this.supportsStackAutoMerge() ||
          this.hasStack() || this.stackLayers.length > 0 || this.stackIncompleteReply;
        if (requiresFreshStack && (!this.stackFresh || this.stackCheckFailed)) {
          this.error = 'Stack 信息尚未刷新完成或已过期，请刷新后重试。';
          return;
        }
        if (action === 'enable-auto-merge' && (this.hasStack() || this.stackLayers.length > 0 || this.stackIncompleteReply)) {
          this.error = 'PR 的 Stack 状态已变化，请重新确认后再操作。';
          return;
        }
        if (expectedSha) {
          const liveHead = this.detail ? this.detail.headSha : '';
          if (!this.detail || !liveHead || liveHead !== expectedSha) {
            this.error = 'PR 的最新提交已更新，请重新核对后再操作。';
            return;
          }
        }
      }
    } else if (action === 'disable-auto-merge') {
      const liveTarget = this.disableAutoMergeTarget();
      if (!liveTarget.allowed) {
        this.error = liveTarget.reason || 'Stack 信息查询失败，无法确认所属 Stack 编号。请先刷新重试，避免仅取消当前 PR 而遗留栈内下层自动合并。';
        return;
      }
      if (stackNum !== undefined) {
        const validStackNum = Number.isSafeInteger(stackNum) && stackNum > 0;
        if (!this.supportsStackActions() || !this.supportsStackAutoMerge() || !validStackNum) {
          this.error = '当前服务端或仓库不支持取消 Stack 自动合并，请刷新核对后再操作。';
          return;
        }
        if (liveTarget.stackNumber !== stackNum) {
          this.error = 'PR 的 Stack 状态已变化，请重新确认后再操作。';
          return;
        }
      } else if (liveTarget.isStackCancel && liveTarget.stackNumber !== undefined) {
        this.error = '此 PR 属于 Stack #' + String(liveTarget.stackNumber) + '，请通过取消 Stack 自动合并操作执行，避免遗留栈内下层自动合并。';
        return;
      }
    }
    const effectiveExtra: PullRequestActionExtra | undefined = action === 'disable-auto-merge'
      ? (stackNum !== undefined ? { stackNumber: stackNum } : undefined)
      : extra;
    this.busy = true; this.error = ''; this.notice = '正在执行 ' + action + '…';
    try {
      await connection.pullRequestAction(this.ref(), action, mergeMethod, '', effectiveExtra);
      this.notice = '操作已提交；请刷新核对服务端状态';
      const row = this.selected;
      if (row) {
        this.busy = false;
        await this.open(row);
      }
    } catch (reason) {
      if (isStackOp) {
        this.stackFresh = false;
      }
      const detail = pullRequestErrorDetail(reason as Object);
      const msg = detail || (reason as Error).message || '';
      if (isStalePullRequestHeadError(detail) || isStalePullRequestHeadError(msg)) {
        this.error = '远端 PR 已推送新提交（目标提交与当前已变更），已保留您的输入，请刷新核对最新代码后再操作。';
      } else {
        this.error = 'PR 操作失败：' + msg + '。不会自动重试。';
      }
      this.notice = '';
    } finally { this.busy = false; }
  }

  private async toggleFileViewed(path: string): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || !this.selected) return;
    const nextViewed = !isPullRequestFileViewed(path, this.viewedServerStates, this.viewedOptimistic);
    const nextOpt: Record<string, boolean> = {};
    for (const k of Object.keys(this.viewedOptimistic)) nextOpt[k] = this.viewedOptimistic[k];
    nextOpt[path] = nextViewed;
    this.viewedOptimistic = nextOpt;
    this.viewedError = '';
    try {
      await connection.setPullRequestFilesViewed(this.ref(), [{ path, viewed: nextViewed }]);
      const nextSrv: Record<string, string> = {};
      for (const k of Object.keys(this.viewedServerStates)) nextSrv[k] = this.viewedServerStates[k];
      nextSrv[path] = nextViewed ? 'viewed' : 'unviewed';
      this.viewedServerStates = nextSrv;
      const cleanedOpt: Record<string, boolean> = {};
      for (const k of Object.keys(this.viewedOptimistic)) {
        if (k !== path) cleanedOpt[k] = this.viewedOptimistic[k];
      }
      this.viewedOptimistic = cleanedOpt;
    } catch (reason) {
      const revertedOpt: Record<string, boolean> = {};
      for (const k of Object.keys(this.viewedOptimistic)) {
        if (k !== path) revertedOpt[k] = this.viewedOptimistic[k];
      }
      this.viewedOptimistic = revertedOpt;
      this.viewedError = '审阅状态更新失败：' + (reason as Error).message;
    }
  }

  private isFileViewed(path: string): boolean {
    return isPullRequestFileViewed(path, this.viewedServerStates, this.viewedOptimistic);
  }

  private viewedFileCount(): number {
    let count = 0;
    for (const file of this.visiblePatchFiles()) {
      if (this.isFileViewed(file.path)) count += 1;
    }
    return count;
  }

  private rowWordSegments(hunk: DiffHunk, index: number): WordDiffSegment[] {
    const key = this.selectedFile + ':' + hunk.header;
    let map = this.hunkWordDiffCache.get(key);
    if (!map) {
      map = computeHunkWordDiffs(hunk);
      this.hunkWordDiffCache.set(key, map);
    }
    return map.get(index) || [];
  }

  private async submitComment(): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || !this.commentBody.trim() || this.busy) return;
    this.busy = true; this.error = '';
    try {
      await connection.pullRequestComment(this.ref(), this.commentBody);
      this.commentBody = ''; this.notice = '评论已提交';
      const row = this.selected;
      if (row) {
        this.busy = false;
        await this.open(row);
      }
    } catch (reason) { this.error = '评论失败：' + (reason as Error).message; }
    finally { this.busy = false; }
  }

  private async submitReview(verdict: string, pin?: PullRequestMutationPin): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || this.busy) return;
    if (this.drafts.length > 0 && this.draftsStaleHead) {
      this.error = '原有行内评论基于旧提交，请先核对确认或清空旧草稿后再提交审阅。';
      return;
    }
    const targetSha = (pin ? pin.expectedHeadSha : (this.reviewedHeadSha || this.detail?.headSha || '')).trim();
    if (!targetSha) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    const effectivePin = pin || pinPullRequestMutation(
      this.currentEnvId(),
      this.currentPrKey(),
      targetSha
    );
    if (!pullRequestPinMatches(effectivePin, this.currentEnvId(), this.currentPrKey())) {
      this.error = '当前 PR 或环境已切换，已取消评审提交。';
      return;
    }
    this.busy = true; this.error = '';
    try {
      await connection.pullRequestReview(
        this.ref(),
        verdict,
        this.reviewBody,
        this.drafts,
        effectivePin.expectedHeadSha
      );
      this.reviewBody = ''; this.drafts = []; this.draftsHeadSha = ''; this.draftsStaleHead = false;
      this.lineComment = ''; this.commenting = false;
      this.notice = '审阅已提交';
      const row = this.selected;
      if (row) {
        this.busy = false;
        await this.open(row);
      }
    } catch (reason) {
      const detail = pullRequestErrorDetail(reason as Object);
      const msg = detail || (reason as Error).message || '';
      if (isStalePullRequestHeadError(detail) || isStalePullRequestHeadError(msg)) {
        this.error = '远端 PR 已推送新提交（目标提交与当前已变更），已保留您的输入，请刷新核对最新代码后再操作。';
      } else {
        this.error = '审阅提交失败：' + msg + '。草稿仍保留。';
      }
    } finally { this.busy = false; }
  }

  private addLineDraft(hunk: DiffHunk): void {
    if (!this.lineComment.trim() || this.lineStart < 0) return;
    if (this.readingDetail) {
      this.error = 'PR 差异正在刷新，请等待最新提交加载完成后再添加行内评论。';
      return;
    }
    const currentHead = (this.reviewedHeadSha || this.detail?.headSha || '').trim();
    if (!currentHead) {
      this.error = '当前 PR 缺少提交 SHA，请先刷新核对最新提交后再操作。';
      return;
    }
    if (this.drafts.length > 0 && this.draftsStaleHead) {
      this.error = '原有行内评论基于旧提交，请先核对确认或清空旧草稿后再添加新行内评论。';
      return;
    }
    const file = this.patchFiles.find((item: DiffFile) => item.path === this.selectedFile);
    if (!file || hunk.rows.length === 0) return;
    const index = Math.min(this.lineStart, hunk.rows.length - 1);
    try {
      const wasEmpty = this.drafts.length === 0;
      this.drafts = this.drafts.concat([reviewCommentDraft(file.path, hunk.rows[index], this.lineComment.trim())]);
      if (wasEmpty) {
        this.draftsHeadSha = currentHead;
        this.draftsStaleHead = false;
      }
      this.lineComment = ''; this.commenting = false; this.lineStart = -1; this.lineEnd = -1;
      this.notice = '已加入审阅草稿（' + this.drafts.length + '）';
    } catch (reason) { this.error = (reason as Error).message; }
  }

  private async saveEdit(): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || this.busy) return;
    this.busy = true; this.error = '';
    try {
      await connection.pullRequestUpdate(this.ref(), this.editTitle, this.editBody);
      this.editing = false; this.editDirty = false; this.notice = '已保存；请刷新核对';
      const row = this.selected;
      if (row) await this.open(row);
    } catch (reason) { this.error = '保存失败：' + (reason as Error).message; }
    finally { this.busy = false; }
  }

  private async loadLabels(): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection) return;
    this.panelMode = 'labels'; this.busy = true; this.error = '';
    try {
      const value = record(await connection.pullRequestLabelCandidates(this.ref()));
      this.candidates = (value.candidates as Object[]).map((candidate: Object): LabelCandidateView => {
        const row = record(candidate);
        return { name: text(row.name), applied: row.isApplied === true };
      });
    } catch (reason) { this.error = (reason as Error).message; }
    finally { this.busy = false; }
  }

  private async toggleLabel(name: string, applied: boolean): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection) return;
    this.busy = true;
    try {
      await connection.pullRequestSetLabels(this.ref(), [name], !applied);
      this.notice = (!applied ? '已添加标签 ' : '已移除标签 ') + name;
      await this.loadLabels();
    } catch (reason) { this.error = '标签操作失败：' + (reason as Error).message; }
    finally { this.busy = false; }
  }

  private async loadReviewers(): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection) return;
    this.panelMode = 'reviewers'; this.busy = true; this.error = '';
    try {
      const value = record(await connection.pullRequestReviewerCandidates(this.ref()));
      this.reviewerCandidates = (value.candidates as Object[]).map((candidate: Object): ReviewerCandidateView => {
        const row = record(candidate);
        return { id: text(row.id), kind: text(row.kind),
          name: typeof row.login === 'string' ? row.login : (typeof row.name === 'string' ? row.name : text(row.id)),
          requested: row.isRequested === true };
      });
    } catch (reason) { this.error = (reason as Error).message; }
    finally { this.busy = false; }
  }

  private async toggleReviewer(id: string, kind: string, requested: boolean): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection) return;
    this.busy = true;
    try {
      await connection.pullRequestRequestReviewers(this.ref(), [{ id, kind }], !requested);
      this.notice = '评审人请求已更新';
      await this.loadReviewers();
    } catch (reason) { this.error = '评审人操作失败：' + (reason as Error).message; }
    finally { this.busy = false; }
  }

  private async reply(threadId: string): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || !this.replyBody.trim()) return;
    this.busy = true;
    try {
      await connection.pullRequestReply(this.ref(), threadId, this.replyBody);
      this.replyBody = ''; this.replyThread = ''; this.notice = '回复已提交';
      const row = this.selected;
      if (row) await this.open(row);
    } catch (reason) { this.error = '回复失败：' + (reason as Error).message; }
    finally { this.busy = false; }
  }

  private reactionKey(targetKind: string, subjectId: string, content: string): string {
    return pullRequestReactionTargetKey(targetKind, subjectId, content);
  }

  private isReactionInFlight(targetKind: string, subjectId: string, content: string): boolean {
    const _tick = this.reactingTargetsTick;
    return _tick >= 0 && this.reactingTargets.has(this.reactionKey(targetKind, subjectId, content));
  }

  private async react(subjectId: string, content: string, targetKind: string = ''): Promise<void> {
    const connection = this.activeDetailClient();
    const row = this.selected;
    if (!this.alive || !connection || !row) return;
    const effectiveKind = targetKind.trim() || (subjectId.trim() ? 'comment' : 'pr');
    const targetKey = this.reactionKey(effectiveKind, subjectId, content);
    if (this.reactingTargets.has(targetKey)) return;

    const reactionGen = this.reactionGeneration;
    const connGen = connection.generationValue();
    const prKey = this.currentPrKey();
    const envId = this.currentEnvId();
    const ref = this.ref();

    this.reactingTargets.add(targetKey);
    this.reactingTargetsTick = Number.isFinite(this.reactingTargetsTick) ? this.reactingTargetsTick + 1 : 1;

    const isCurrent = (): boolean =>
      this.alive &&
      this.reactionGeneration === reactionGen &&
      this.activeDetailClient() === connection &&
      connection.generationValue() === connGen &&
      this.currentPrKey() === prKey &&
      this.currentEnvId() === envId;

    try {
      await connection.setPullRequestReaction(ref, subjectId, content);
      if (!isCurrent()) return;
      this.notice = 'Reaction 已提交';
      if (this.selected && this.currentPrKey() === prKey && !this.readingDetail && !this.busy) {
        await this.open(row, this.detailConnection, this.detailExpectedEnvId || undefined, true);
      }
    } catch (reason) {
      if (isCurrent()) {
        this.error = 'Reaction 失败：' + (reason as Error).message;
      }
    } finally {
      if (this.reactionGeneration === reactionGen) {
        this.reactingTargets.delete(targetKey);
        this.reactingTargetsTick = Number.isFinite(this.reactingTargetsTick) ? this.reactingTargetsTick + 1 : 1;
      }
    }
  }

  private detailHasAutoMergeOrQueue(): boolean {
    return prHasAutoMergeOrQueue(this.detail);
  }

  private mergeQueueBadgeText(): string {
    return mergeQueueBadgeLabel(this.detail?.mergeQueue);
  }

  private mergeQueueTone(): BadgeTone {
    return mergeQueueBadgeTone(this.detail?.mergeQueue);
  }

  private reviewDecisionBadgeText(): string {
    return reviewDecisionLabel(this.detail?.reviewDecision);
  }

  private reviewDecisionBadgeTone(): BadgeTone {
    return reviewDecisionTone(this.detail?.reviewDecision);
  }

  private approvalAdvisoryText(): string {
    return pullRequestApprovalAdvisoryNotice(this.detail);
  }

  private mergeQueueRemovalText(): string {
    return mergeQueueRemovalMessage(this.detail?.mergeQueueRemoval);
  }

  private detailTimelineMeta(): string {
    const parts: string[] = [];
    const pushedAt = this.detail?.pushedAt || this.activity?.pushedAt || '';
    const stoppedAt = this.detail?.stoppedAt || this.activity?.stoppedAt || '';
    if (pushedAt) parts.push('最近推送：' + pushedAt);
    if (stoppedAt) parts.push('已停止：' + stoppedAt);
    return parts.join(' · ');
  }

  private rowMergeQueueText(row: PullRequestRow): string {
    return mergeQueueBadgeLabel(row.mergeQueue);
  }

  private rowReviewDecisionText(row: PullRequestRow): string {
    return reviewDecisionLabel(row.reviewDecision);
  }

  private async resolveThread(threadId: string, resolved: boolean): Promise<void> {
    const connection = this.activeDetailClient();
    if (!connection || this.busy) return;
    this.busy = true;
    try {
      await connection.pullRequestSetThreadResolution(this.ref(), threadId, resolved);
      this.notice = resolved ? '讨论已标记解决' : '讨论已重新打开';
      const row = this.selected;
      if (row) await this.open(row);
    } catch (reason) { this.error = '讨论状态更新失败：' + (reason as Error).message; }
    finally { this.busy = false; }
  }

  private hasActiveAdvancedFilter(): boolean {
    return (this.involvementFilter !== 'all' && !!this.involvementFilter) ||
      !!this.draftFilter || !!this.reviewFilter || !!this.checksFilter || !!this.authorFilter.trim();
  }

  private hasActiveScopeFilter(): boolean {
    return !!this.selectedProjectKey || !!this.selectedEnvLocalId || this.hasActiveAdvancedFilter();
  }

  private currentSavedViewSnapshot(name: string, id: string): PullRequestSavedView {
    return {
      id,
      name,
      state: this.filter,
      query: this.query,
      involvement: this.involvementFilter || 'all',
      draft: this.draftFilter,
      review: this.reviewFilter,
      checks: this.checksFilter,
      author: this.authorFilter.trim(),
      environmentLocalId: this.projectId ? '' : this.selectedEnvLocalId,
      projectKey: this.projectId ? '' : this.selectedProjectKey
    };
  }

  private isSavedViewActive(view: PullRequestSavedView): boolean {
    return pullRequestSavedViewSignature(view) ===
      pullRequestSavedViewSignature(this.currentSavedViewSnapshot(view.name, view.id));
  }

  private applySavedView(view: PullRequestSavedView): void {
    this.filter = view.state || 'open';
    this.query = view.query || '';
    this.involvementFilter = view.involvement || 'all';
    this.draftFilter = view.draft || '';
    this.reviewFilter = view.review || '';
    this.checksFilter = view.checks || '';
    this.authorFilter = view.author || '';
    if (!this.projectId) {
      this.selectedEnvLocalId = view.environmentLocalId || '';
      this.selectedProjectKey = view.projectKey || '';
    }
    this.filterSheetOpen = false;
    void this.loadList();
  }

  private async saveCurrentView(): Promise<void> {
    const label = this.saveViewName.trim() ||
      (this.involvementFilter === 'authored' ? '我创建的 PR' :
        this.involvementFilter === 'reviewing' ? '待我评审' :
        this.checksFilter === 'failing' ? '检查失败的 PR' :
        '视图 ' + (this.savedViews.length + 1));
    const view = this.currentSavedViewSnapshot(label, 'view_' + Date.now().toString(36));
    try {
      this.savedViews = await savePullRequestSavedView(view);
      this.saveViewName = '';
      this.onStatus('已保存筛选视图：' + label);
    } catch (reason) {
      this.onStatus('保存视图失败：' + (reason as Error).message);
    }
  }

  private async removeSavedView(id: string): Promise<void> {
    try {
      this.savedViews = await deletePullRequestSavedView(id);
      this.onStatus('已删除筛选视图');
    } catch (reason) {
      this.onStatus('删除视图失败：' + (reason as Error).message);
    }
  }

  private advancedFilterSummary(): string {
    const parts: string[] = [];
    if (this.involvementFilter === 'authored') parts.push('我创建');
    else if (this.involvementFilter === 'reviewing') parts.push('待我评审');
    if (this.draftFilter === 'only') parts.push('仅草稿');
    else if (this.draftFilter === 'hide') parts.push('隐藏草稿');
    if (this.reviewFilter === 'approved') parts.push('已批准');
    else if (this.reviewFilter === 'changes-requested') parts.push('需修改');
    else if (this.reviewFilter === 'review-required') parts.push('待评审');
    else if (this.reviewFilter === 'none') parts.push('未评审');
    if (this.checksFilter === 'passing') parts.push('检查通过');
    else if (this.checksFilter === 'failing') parts.push('检查失败');
    if (this.authorFilter.trim()) parts.push('作者:' + this.authorFilter.trim());
    return parts.join(' · ');
  }

  private scopeSummary(): string {
    if (this.projectLabel) return this.projectLabel;
    if (this.projectId) return '当前项目';
    const choice = this.selectedProjectChoice();
    if (choice) return choice.title;
    const env = this.selectedEnvironmentEntry();
    if (env) return (env.label || env.environmentId) + ' · 所有项目';
    return '所有项目';
  }

  private projectFilterChipLabel(): string {
    const choice = this.selectedProjectChoice();
    if (choice) return choice.title;
    return '所有项目';
  }

  private environmentFilterChipLabel(): string {
    const env = this.selectedEnvironmentEntry();
    if (env) return env.label || env.environmentId;
    return '全部环境';
  }

  private projectChoiceSubtitle(choice: PullRequestProjectChoice): string {
    const parts: string[] = [];
    if (choice.repository) parts.push(choice.repository);
    if (this.enabledEnvironments().length > 1 && choice.environmentLabel && !choice.duplicateLabel) {
      parts.push(choice.environmentLabel);
    }
    return parts.join(' · ');
  }

  private rowSubtitle(row: PullRequestRow): string {
    if (row.repository && row.author) return row.repository + ' · ' + row.author;
    return row.repository || row.author;
  }

  private selectEnvironment(localId: string): void {
    this.invalidateAboutWorkflowRuns();
    this.selectedEnvLocalId = localId;
    if (localId && this.selectedProjectKey) {
      const choice = this.selectedProjectChoice();
      if (!choice || choice.localId !== localId) {
        this.selectedProjectKey = '';
      }
    }
    void this.loadList();
  }

  private selectProject(key: string): void {
    this.selectedProjectKey = key;
    if (key) {
      const choice = this.selectedProjectChoice();
      if (choice && this.selectedEnvLocalId && this.selectedEnvLocalId !== choice.localId) {
        this.selectedEnvLocalId = choice.localId;
      }
    }
    this.filterSheetOpen = false;
    void this.loadList();
  }

  private resetScopeFilters(): void {
    this.selectedEnvLocalId = '';
    this.selectedProjectKey = '';
    this.involvementFilter = 'all';
    this.draftFilter = '';
    this.reviewFilter = '';
    this.checksFilter = '';
    this.authorFilter = '';
    this.filterSheetOpen = false;
    void this.loadList();
  }

  private emptyHint(): string {
    if (this.query.trim()) return '';
    const hasScopedProject = !!this.projectId || !!this.selectedProjectKey;
    if (!hasScopedProject) return '';
    if (this.filter !== 'all') {
      return '可切换到“全部”查看已关闭或已合并的 PR，或确认远端仓库已有 Pull Request。';
    }
    return '该项目远端仓库目前没有 Pull Request 记录（仅展示 PR/MR，不含普通 Git 提交）。';
  }

  @Builder
  scopeFilterSheet() {
    Column({ space: 0 }) {
      TopBar({
        title: '筛选拉取请求',
        showBack: true,
        closeStyle: true,
        backLabel: '关闭筛选',
        onBack: () => { this.filterSheetOpen = false; }
      })
      Scroll() {
        Column({ space: Space.md }) {
          if (this.enabledEnvironments().length > 1) {
            GroupCard({ title: '环境' }) {
              Row({ space: Space.sm }) {
                Text('全部环境')
                  .fontSize(FontSize.body).fontColor($r('app.color.ink')).layoutWeight(1)
                if (!this.selectedEnvLocalId) {
                  Text('✓')
                    .fontSize(FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.primary_text'))
                }
              }
              .width('100%').constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .alignItems(VerticalAlign.Center)
              .onClick(() => { this.selectEnvironment(''); })

              ForEach(this.enabledEnvironments(), (env: EnvironmentEntry) => {
                Row({ space: Space.sm }) {
                  Column({ space: 2 }) {
                    Text(env.label || env.environmentId)
                      .fontSize(FontSize.body).fontColor($r('app.color.ink'))
                      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
                    Text(this.resolveClient(env.localId)?.ready ? '已连接' : '未连接')
                      .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                  if (this.selectedEnvLocalId === env.localId) {
                    Text('✓')
                      .fontSize(FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.primary_text'))
                  }
                }
                .width('100%').constraintSize({ minHeight: Sizes.formRowMin })
                .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
                .alignItems(VerticalAlign.Center)
                .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                .onClick(() => { this.selectEnvironment(env.localId); })
              }, (env: EnvironmentEntry) => env.localId + ':' + (this.selectedEnvLocalId === env.localId ? '1' : '0') + ':' +
                (this.resolveClient(env.localId)?.ready ? '1' : '0'))
            }
          }

          GroupCard({ title: '项目' }) {
            Row({ space: Space.sm }) {
              Text('所有项目')
                .fontSize(FontSize.body).fontColor($r('app.color.ink')).layoutWeight(1)
              if (!this.selectedProjectKey) {
                Text('✓')
                  .fontSize(FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.primary_text'))
              }
            }
            .width('100%').constraintSize({ minHeight: Sizes.formRowMin })
            .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
            .alignItems(VerticalAlign.Center)
            .onClick(() => { this.selectProject(''); })

            ForEach(this.projectChoices(), (choice: PullRequestProjectChoice) => {
              Row({ space: Space.sm }) {
                Column({ space: 2 }) {
                  Text(choice.title)
                    .fontSize(FontSize.body).fontColor($r('app.color.ink'))
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
                  if (this.projectChoiceSubtitle(choice)) {
                    Text(this.projectChoiceSubtitle(choice))
                      .fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
                  }
                }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                if (this.selectedProjectKey === choice.key) {
                  Text('✓')
                    .fontSize(FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.primary_text'))
                }
              }
              .width('100%').constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .alignItems(VerticalAlign.Center)
              .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
              .onClick(() => { this.selectProject(choice.key); })
            }, (choice: PullRequestProjectChoice) => choice.key + ':' + choice.title + ':' +
              (this.selectedProjectKey === choice.key ? '1' : '0'))

            if (this.projectChoices().length === 0) {
              Text('当前范围内没有可筛选的项目')
                .fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                .width('100%').padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
                .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
            }
          }

          GroupCard({ title: '参与角色' }) {
            Flex({ wrap: FlexWrap.Wrap }) {
              ForEach([['all', '全部'], ['authored', '我创建'], ['reviewing', '待我评审']], (pair: string[]) => {
                Button(pair[1], { type: ButtonType.Normal })
                  .fontSize(FontSize.caption)
                  .fontWeight(this.involvementFilter === pair[0] ? Weight.semibold : Weight.medium)
                  .constraintSize({ minHeight: 34 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                  .backgroundColor(this.involvementFilter === pair[0] ? $r('app.color.info_bg') : $r('app.color.control'))
                  .fontColor(this.involvementFilter === pair[0] ? $r('app.color.primary_text') : $r('app.color.ink'))
                  .border({ width: Sizes.hairline, color: this.involvementFilter === pair[0] ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.tool })
                  .borderRadius(Radius.tool)
                  .onClick(() => { this.involvementFilter = pair[0]; void this.loadList(); })
              }, (pair: string[]) => pair[0])
            }.width('100%').padding(Space.sm)
          }

          GroupCard({ title: '草稿 / 评审 / CI 检查' }) {
            Column({ space: Space.xs }) {
              Text('草稿状态').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach([['', '不限'], ['hide', '隐藏草稿'], ['only', '仅草稿']], (pair: string[]) => {
                  Button(pair[1], { type: ButtonType.Normal })
                    .fontSize(FontSize.caption)
                    .fontWeight(this.draftFilter === pair[0] ? Weight.semibold : Weight.medium)
                    .constraintSize({ minHeight: 32 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .backgroundColor(this.draftFilter === pair[0] ? $r('app.color.info_bg') : $r('app.color.control'))
                    .fontColor(this.draftFilter === pair[0] ? $r('app.color.primary_text') : $r('app.color.ink'))
                    .border({ width: Sizes.hairline, color: this.draftFilter === pair[0] ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.tool })
                    .borderRadius(Radius.tool)
                    .onClick(() => { this.draftFilter = pair[0]; void this.loadList(); })
                }, (pair: string[]) => 'draft:' + pair[0])
              }.width('100%')

              Text('评审结论').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach([['', '不限'], ['approved', '已批准'], ['changes-requested', '需修改'], ['review-required', '待评审'], ['none', '未评审']], (pair: string[]) => {
                  Button(pair[1], { type: ButtonType.Normal })
                    .fontSize(FontSize.caption)
                    .fontWeight(this.reviewFilter === pair[0] ? Weight.semibold : Weight.medium)
                    .constraintSize({ minHeight: 32 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .backgroundColor(this.reviewFilter === pair[0] ? $r('app.color.info_bg') : $r('app.color.control'))
                    .fontColor(this.reviewFilter === pair[0] ? $r('app.color.primary_text') : $r('app.color.ink'))
                    .border({ width: Sizes.hairline, color: this.reviewFilter === pair[0] ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.tool })
                    .borderRadius(Radius.tool)
                    .onClick(() => { this.reviewFilter = pair[0]; void this.loadList(); })
                }, (pair: string[]) => 'rev:' + pair[0])
              }.width('100%')

              Text('CI 检查').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach([['', '不限'], ['passing', '通过'], ['failing', '失败']], (pair: string[]) => {
                  Button(pair[1], { type: ButtonType.Normal })
                    .fontSize(FontSize.caption)
                    .fontWeight(this.checksFilter === pair[0] ? Weight.semibold : Weight.medium)
                    .constraintSize({ minHeight: 32 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .backgroundColor(this.checksFilter === pair[0] ? $r('app.color.info_bg') : $r('app.color.control'))
                    .fontColor(this.checksFilter === pair[0] ? $r('app.color.primary_text') : $r('app.color.ink'))
                    .border({ width: Sizes.hairline, color: this.checksFilter === pair[0] ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.tool })
                    .borderRadius(Radius.tool)
                    .onClick(() => { this.checksFilter = pair[0]; void this.loadList(); })
                }, (pair: string[]) => 'chk:' + pair[0])
              }.width('100%')

              Text('按作者筛选').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              TextInput({ placeholder: '输入作者账号（留空不限）', text: this.authorFilter })
                .height(38).width('100%').fontSize(FontSize.body).fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder')).backgroundColor($r('app.color.control'))
                .borderRadius(Radius.tool).padding({ left: 10, right: 10 })
                .onChange((value: string) => { this.authorFilter = value; })
                .onSubmit(() => { void this.loadList(); })
            }.width('100%').padding(Space.sm).alignItems(HorizontalAlign.Start)
          }

          GroupCard({ title: '已保存视图' }) {
            Column({ space: Space.xs }) {
              Row({ space: Space.xs }) {
                TextInput({ placeholder: '为当前筛选命名…', text: this.saveViewName })
                  .layoutWeight(1).height(38).fontSize(FontSize.body).fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder')).backgroundColor($r('app.color.control'))
                  .borderRadius(Radius.tool).padding({ left: 10, right: 10 })
                  .onChange((value: string) => { this.saveViewName = value; })
                AppButton({
                  label: '保存视图', kind: 'primary', compact: true,
                  onTap: () => { void this.saveCurrentView(); }
                })
              }.width('100%').alignItems(VerticalAlign.Center)
              if (this.savedViews.length > 0) {
                ForEach(this.savedViews, (view: PullRequestSavedView) => {
                  Row({ space: Space.xs }) {
                    Text(view.name).fontSize(FontSize.body).fontColor($r('app.color.ink')).layoutWeight(1)
                      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                      .onClick(() => { this.applySavedView(view); })
                    AppButton({
                      label: '应用', kind: 'text', compact: true,
                      onTap: () => { this.applySavedView(view); }
                    })
                    AppButton({
                      label: '删除', kind: 'text', compact: true,
                      onTap: () => { void this.removeSavedView(view.id); }
                    })
                  }.width('100%').constraintSize({ minHeight: 40 })
                    .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                    .alignItems(VerticalAlign.Center)
                }, (view: PullRequestSavedView) => view.id)
              } else {
                Text('保存常用筛选组合后，会在列表顶部一键切换。')
                  .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              }
            }.width('100%').padding(Space.sm).alignItems(HorizontalAlign.Start)
          }

          Column({ space: Space.xs }) {
            if (this.hasActiveScopeFilter()) {
              AppButton({
                label: '清除全部筛选',
                kind: 'secondary',
                fill: true,
                onTap: () => { this.resetScopeFilters(); }
              })
            }
            AppButton({
              label: '应用并刷新',
              kind: 'primary',
              fill: true,
              onTap: () => {
                this.filterSheetOpen = false;
                void this.loadList();
              }
            })
          }.width('100%')
        }
        .width('100%').padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.lg })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart)
    }
    .width('100%').height('100%')
    .backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }

  @Builder
  header() {
    if (!this.embedded || !!this.selected) {
      TopBar({
        title: this.detail ? '#' + this.detail.number : this.selected ? '#' + this.selected.number : '拉取请求',
        subtitle: this.detail?.repository || this.selected?.repository || this.scopeSummary(),
        showBack: true,
        closeStyle: !this.selected,
        backLabel: this.selected ? '返回 PR 列表' : '关闭拉取请求',
        onBack: () => {
          if (this.selected) { this.closeDetail(); return; }
          this.onBack();
        }
      }) {
        if (this.selected) {
          AppButton({
            label: '刷新', kind: 'text',
            onTap: () => { if (this.selected) void this.open(this.selected); }
          })
        } else {
          IconButton({
            icon: $r('app.media.ui_filter'),
            label: this.hasActiveScopeFilter() ? '筛选拉取请求（已启用）' : '筛选拉取请求',
            onTap: () => { this.filterSheetOpen = true; }
          })
        }
      }
    } else {
      Row({ space: Space.xs }) {
        Column({ space: 2 }) {
          if (this.showIssuesSwitch) {
            Row({ space: 2 }) {
              Button({ type: ButtonType.Normal }) {
                Text('拉取请求')
                  .fontSize(FontSize.callout)
                  .lineHeight(LineHeight.callout)
                  .fontWeight(Weight.semibold)
                  .fontColor($r('app.color.ink'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.full)
              .constraintSize({ minHeight: 30 })
              .padding({ left: 12, right: 12, top: 4, bottom: 4 })
              .accessibilityText('拉取请求，当前已选中')
              Button({ type: ButtonType.Normal }) {
                Text('议题')
                  .fontSize(FontSize.callout)
                  .lineHeight(LineHeight.callout)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.muted'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .backgroundColor(Color.Transparent)
              .borderRadius(Radius.full)
              .constraintSize({ minHeight: 30 })
              .padding({ left: 12, right: 12, top: 4, bottom: 4 })
              .accessibilityText('切换到议题')
              .onClick(() => this.onSwitchToIssues())
            }
            .padding(2)
            .backgroundColor($r('app.color.group'))
            .borderRadius(Radius.full)
            .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
            .constraintSize({ maxWidth: '100%' })
            .clip(true)
            .alignItems(VerticalAlign.Center)
          } else {
            Text('拉取请求')
              .fontSize(FontSize.title).lineHeight(LineHeight.title).fontWeight(Weight.semibold)
              .fontColor($r('app.color.ink')).width('100%')
              .onClick(() => { if (this.canFilterScope()) this.filterSheetOpen = true; })
          }
          Row({ space: 4 }) {
            Text(this.scopeSummary())
              .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
              .fontColor(this.hasActiveScopeFilter() ? $r('app.color.primary_text') : $r('app.color.muted'))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .constraintSize({ maxWidth: '88%' })
            if (this.canFilterScope()) {
              Image($r('app.media.ui_chevron_down')).width(10).height(10).opacity(0.6).accessibilityLevel('no')
            }
          }.alignItems(VerticalAlign.Center)
            .onClick(() => { if (this.canFilterScope()) this.filterSheetOpen = true; })
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (this.canFilterScope() || true) {
          Stack({ alignContent: Alignment.TopEnd }) {
            IconButton({
              icon: $r('app.media.ui_filter'),
              label: this.hasActiveScopeFilter() ? '筛选拉取请求（已启用）' : '筛选拉取请求',
              onTap: () => { this.filterSheetOpen = true; }
            })
            if (this.hasActiveScopeFilter()) {
              Circle()
                .width(6).height(6).fill($r('app.color.primary'))
                .margin({ top: 7, right: 7 })
                .hitTestBehavior(HitTestMode.None)
            }
          }
        }
      }
      .width('100%')
      .constraintSize({ minHeight: Sizes.topBar })
      .padding({ left: Space.page, right: Space.sm, top: Space.xs, bottom: Space.xs })
      .alignItems(VerticalAlign.Center)
    }
  }

  @Builder
  listView() {
    Column({ space: Space.xs }) {
      Row({ space: 2 }) {
        ForEach(['open', 'closed', 'merged', 'all'], (state: string) => {
          Button(state === 'open' ? '开放' : state === 'closed' ? '关闭' : state === 'merged' ? '合并' : '全部')
            .fontSize(FontSize.callout)
            .fontWeight(this.filter === state ? Weight.medium : Weight.regular)
            .fontColor(this.filter === state ? $r('app.color.ink') : $r('app.color.muted'))
            .backgroundColor(this.filter === state ? $r('app.color.card') : Color.Transparent)
            .borderRadius(7).layoutWeight(1).constraintSize({ minHeight: 34 })
            .onClick(() => { this.filter = state; void this.loadList(); })
        }, (state: string) => state)
      }.width('100%').padding(2).backgroundColor($r('app.color.group'))
        .border({ width: Sizes.hairline, color: $r('app.color.border') }).borderRadius(9)

      if (this.savedViews.length > 0) {
        Scroll() {
          Row({ space: Space.xs }) {
            ForEach(this.savedViews, (view: PullRequestSavedView) => {
              Button(view.name, { type: ButtonType.Normal })
                .fontSize(FontSize.caption)
                .fontWeight(this.isSavedViewActive(view) ? Weight.semibold : Weight.medium)
                .height(30).padding({ left: 10, right: 10 })
                .backgroundColor(this.isSavedViewActive(view) ? $r('app.color.info_bg') : $r('app.color.card'))
                .fontColor(this.isSavedViewActive(view) ? $r('app.color.primary_text') : $r('app.color.ink'))
                .border({ width: Sizes.hairline, color: this.isSavedViewActive(view) ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.full })
                .borderRadius(Radius.full)
                .onClick(() => { this.applySavedView(view); })
            }, (view: PullRequestSavedView) => view.id + ':' + (this.isSavedViewActive(view) ? '1' : '0'))
          }.alignItems(VerticalAlign.Center)
        }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).align(Alignment.Start).width('100%')
      }

      if (this.canFilterScope() || this.hasActiveAdvancedFilter()) {
        Scroll() {
          Row({ space: Space.xs }) {
            if (this.canFilterScope()) {
              Row({ space: 5 }) {
                Image($r('app.media.ui_folder')).width(13).height(13).opacity(0.75).accessibilityLevel('no')
                Text(this.projectFilterChipLabel())
                  .fontSize(FontSize.caption)
                  .fontWeight(this.selectedProjectKey ? Weight.semibold : Weight.medium)
                  .fontColor(this.selectedProjectKey ? $r('app.color.primary_text') : $r('app.color.ink'))
                  .maxLines(1)
                Image($r('app.media.ui_chevron_down')).width(10).height(10).opacity(0.6).accessibilityLevel('no')
              }
              .height(32).padding({ left: 10, right: 10 })
              .backgroundColor(this.selectedProjectKey ? $r('app.color.info_bg') : $r('app.color.card'))
              .border({ width: Sizes.hairline, color: this.selectedProjectKey ? $r('app.color.primary') : $r('app.color.border') })
              .borderRadius(Radius.full).alignItems(VerticalAlign.Center)
              .accessibilityText('按项目筛选：' + this.projectFilterChipLabel())
              .onClick(() => { this.filterSheetOpen = true; })

              if (this.enabledEnvironments().length > 1) {
                Row({ space: 5 }) {
                  Image($r('app.media.ui_env_desktop')).width(13).height(13).opacity(0.75).accessibilityLevel('no')
                  Text(this.environmentFilterChipLabel())
                    .fontSize(FontSize.caption)
                    .fontWeight(this.selectedEnvLocalId ? Weight.semibold : Weight.medium)
                    .fontColor(this.selectedEnvLocalId ? $r('app.color.primary_text') : $r('app.color.ink'))
                    .maxLines(1)
                  Image($r('app.media.ui_chevron_down')).width(10).height(10).opacity(0.6).accessibilityLevel('no')
                }
                .height(32).padding({ left: 10, right: 10 })
                .backgroundColor(this.selectedEnvLocalId ? $r('app.color.info_bg') : $r('app.color.card'))
                .border({ width: Sizes.hairline, color: this.selectedEnvLocalId ? $r('app.color.primary') : $r('app.color.border') })
                .borderRadius(Radius.full).alignItems(VerticalAlign.Center)
                .accessibilityText('按环境筛选：' + this.environmentFilterChipLabel())
                .onClick(() => { this.filterSheetOpen = true; })
              }
            }

            if (this.hasActiveAdvancedFilter()) {
              Row({ space: 4 }) {
                Text(this.advancedFilterSummary())
                  .fontSize(FontSize.caption).fontWeight(Weight.semibold).fontColor($r('app.color.primary_text')).maxLines(1)
              }
              .height(32).padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.info_bg'))
              .border({ width: Sizes.hairline, color: $r('app.color.primary') })
              .borderRadius(Radius.full).alignItems(VerticalAlign.Center)
              .onClick(() => { this.filterSheetOpen = true; })
            }

            if (this.hasActiveScopeFilter()) {
              Row() {
                Text('清除')
                  .fontSize(FontSize.caption).fontWeight(Weight.medium).fontColor($r('app.color.muted'))
              }
              .height(32).padding({ left: 10, right: 10 })
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border') })
              .borderRadius(Radius.full).alignItems(VerticalAlign.Center)
              .accessibilityText('清除全部筛选')
              .onClick(() => { this.resetScopeFilters(); })
            }
          }.alignItems(VerticalAlign.Center)
        }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).align(Alignment.Start).width('100%')
      }

      Row({ space: Space.xs }) {
        Image($r('app.media.ui_search')).width(16).height(16).opacity(0.6).accessibilityLevel('no')
        TextInput({ placeholder: '搜索 PR', text: this.query })
          .layoutWeight(1).height(40).fontSize(FontSize.body).fontColor($r('app.color.ink'))
          .placeholderColor($r('app.color.placeholder')).backgroundColor(Color.Transparent).padding(0)
          .onChange((value: string) => { this.query = value; })
          .onSubmit(() => { void this.loadList(); })
        AppButton({
          label: '搜索', kind: 'text', compact: true,
          disabled: this.loading && this.query === this.requestedQuery,
          onTap: () => { void this.loadList(); }
        })
      }.width('100%').padding({ left: Space.sm, right: 6, top: 4, bottom: 4 })
        .backgroundColor($r('app.color.card')).borderRadius(Radius.card).alignItems(VerticalAlign.Center)

      if (this.loading && this.rows.length > 0) {
        Text('正在读取…').fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%')
      }
      if (this.error) { Text(this.error).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%') }
      ForEach(this.errors, (value: string) => {
        Text(value).fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
      }, (value: string) => value)

      if (this.rows.length > 0 || (this.nextCursor && this.query === this.requestedQuery)) {
        List({ space: 0 }) {
          ForEach(this.rows, (row: PullRequestRow) => {
            ListItem() {
              Column({ space: 4 }) {
                Row({ space: Space.xs }) {
                  Text('#' + row.number).fontSize(FontSize.caption).fontColor($r('app.color.muted')).maxLines(1)
                  Text(row.title).fontSize(FontSize.body).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
                    .layoutWeight(1).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                  if (row.stackSize > 1) {
                    StatusBadge({ text: row.stackPosition + '/' + row.stackSize, tone: 'neutral' })
                  }
                }.width('100%').alignItems(VerticalAlign.Top)
                Row({ space: Space.xs }) {
                  Text(this.rowSubtitle(row))
                    .fontSize(FontSize.caption).fontColor($r('app.color.muted')).layoutWeight(1).maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  StatusBadge({
                    text: pullRequestStateLabel(row.state, row.draft) + (row.checksState ? ' · ' + row.checksState : ''),
                    tone: row.state === 'merged' ? 'info' : row.state === 'open' ? 'success' : 'neutral'
                  })
                }.width('100%').alignItems(VerticalAlign.Center)
                if (this.rowReviewDecisionText(row) || this.rowMergeQueueText(row)) {
                  Flex({ wrap: FlexWrap.Wrap }) {
                    if (this.rowReviewDecisionText(row)) {
                      Column() {
                        StatusBadge({
                          text: this.rowReviewDecisionText(row),
                          tone: reviewDecisionTone(row.reviewDecision)
                        })
                      }.margin({ right: 6, bottom: 2 })
                    }
                    if (this.rowMergeQueueText(row)) {
                      Column() {
                        StatusBadge({
                          text: this.rowMergeQueueText(row),
                          tone: mergeQueueBadgeTone(row.mergeQueue)
                        })
                      }.margin({ right: 6, bottom: 2 })
                    }
                  }.width('100%')
                }
                if (row.labels.length) {
                  Text(row.labels.join(' · ')).fontSize(FontSize.badge).fontColor($r('app.color.primary_text')).width('100%')
                }
              }.padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs }).width('100%')
                .constraintSize({ minHeight: Sizes.formRowMin })
                .onClick(() => { void this.open(row); })
            }
          }, (row: PullRequestRow) => (row.localId || '') + ':' + (row.host || row.provider) + ':' + row.projectId + ':' + row.repository + ':' + row.number)
          if (this.nextCursor && this.query === this.requestedQuery) {
            ListItem() {
              Column() {
                AppButton({ label: '加载更多', kind: 'secondary', compact: true, fill: true, onTap: () => { void this.loadMore(); } })
              }.padding(12).width('100%')
            }
          }
        }.width('100%').layoutWeight(1)
          .backgroundColor($r('app.color.card')).borderRadius({ topLeft: Radius.card, topRight: Radius.card })
          .cachedCount(4, true)
          .clipContent(ContentClipMode.SAFE_AREA)
          .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
          .divider({ strokeWidth: Sizes.hairline, color: $r('app.color.separator') })
          .contentEndOffset(this.embedded && !this.selected ? this.bottomInset : Space.md)
      } else if (this.loading) {
        GroupCard() {
          Row({ space: Space.xs }) {
            LoadingProgress().width(18).height(18).color($r('app.color.muted'))
            Text('正在读取…').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
          }.width('100%').justifyContent(FlexAlign.Center).padding(Space.lg)
        }
      } else if (!this.error && this.errors.length === 0) {
        GroupCard() {
          Column({ space: Space.xs }) {
            Text('没有符合当前筛选条件的拉取请求').fontSize(FontSize.callout).fontColor($r('app.color.muted'))
              .width('100%').textAlign(TextAlign.Center)
            if (this.emptyHint()) {
              Text(this.emptyHint()).fontSize(FontSize.caption).lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted')).width('100%').textAlign(TextAlign.Center)
            }
          }.width('100%').padding(Space.lg)
        }
      }
    }.width('100%').layoutWeight(1).padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: 0 })
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
  }

  private checkList(): PullRequestCheckView[] {
    if (this.liveChecks.length) return this.liveChecks;
    if (!this.detail) return [];
    return this.detail.checks.map((check): PullRequestCheckView => {
      const out: PullRequestCheckView = {
        name: check.name, status: check.state, url: check.url, description: check.description
      };
      if (check.required === true) out.required = true;
      if (check.placeholder === true) out.placeholder = true;
      if (check.pushedAt) out.pushedAt = check.pushedAt;
      if (check.stoppedAt) out.stoppedAt = check.stoppedAt;
      return out;
    });
  }

  private checksState(): string {
    return this.liveChecksState || (this.detail ? this.detail.checksState : '');
  }

  @Builder
  workflowAboutSection() {
    if (this.aboutWorkflowRuns.length > 0 && this.canReadAboutWorkflows(this.detailConnection)) {
      GroupCard({ title: '关联工作流运行' }) {
        ForEach(this.aboutWorkflowRuns, (node: WorkflowRunNode, index: number) => {
          Row({ space: Space.sm }) {
            WorkflowChip({ name: node.run.workflow })
            Column({ space: 2 }) {
              Text(this.workflowRunTitle(node))
                .fontSize(FontSize.body)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.ink'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .width('100%')
              if (this.workflowQuestionTitle(node)) {
                Text('待回答：' + this.workflowQuestionTitle(node))
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.warning'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
              } else if (node.run.workflow && node.run.workflow !== this.workflowRunTitle(node)) {
                Text(node.run.workflow)
                  .fontSize(FontSize.caption)
                  .fontColor($r('app.color.muted'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
              }
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            StatusBadge({
              text: this.workflowRunWord(node),
              tone: this.workflowRunBadgeTone(node)
            })
            Image($r('app.media.ui_chevron_right'))
              .width(Sizes.chevron)
              .height(Sizes.chevron)
              .opacity(0.55)
              .accessibilityLevel('no')
          }
          .width('100%')
          .constraintSize({ minHeight: Sizes.formRowMin })
          .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
          .alignItems(VerticalAlign.Center)
          .border({ width: { top: index === 0 ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
          .onClick(() => {
            const targetLocal = this.selected?.localId || this.activeLocalId || '';
            this.onOpenWorkflowRun(targetLocal, this.aboutWorkflowEnvironmentId(), node.run.runId);
          })
        }, (node: WorkflowRunNode) => node.run.runId + ':' + node.run.updatedAt + ':' + String(node.questions.length))
      }
    }
  }

  @Builder
  overviewTab() {
    if (this.detail) {
      Scroll() {
        Column({ space: Space.sm }) {
          GroupCard() {
            Column({ space: Space.xs }) {
              Text(this.detail.title).fontSize(FontSize.headline).lineHeight(LineHeight.headline)
                .fontWeight(Weight.semibold).fontColor($r('app.color.ink')).width('100%')
              Text(pullRequestStateLabel(this.detail.state, this.detail.draft) + ' · ' +
                this.detail.headBranch + ' → ' + this.detail.baseBranch + ' · +' + this.detail.additions +
                ' -' + this.detail.deletions + ' · ' + this.detail.changedFiles + ' 文件')
                .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
              if (this.reviewDecisionBadgeText() || this.mergeQueueBadgeText() || this.detail.stackDismissed === true) {
                Flex({ wrap: FlexWrap.Wrap }) {
                  if (this.reviewDecisionBadgeText()) {
                    Column() {
                      StatusBadge({ text: this.reviewDecisionBadgeText(), tone: this.reviewDecisionBadgeTone() })
                    }.margin({ right: 6, bottom: 4 })
                  }
                  if (this.mergeQueueBadgeText()) {
                    Column() {
                      StatusBadge({ text: this.mergeQueueBadgeText(), tone: this.mergeQueueTone() })
                    }.margin({ right: 6, bottom: 4 })
                  }
                  if (this.detail.stackDismissed === true) {
                    Column() {
                      StatusBadge({ text: '已忽略 Stack 关联', tone: 'neutral' })
                    }.margin({ right: 6, bottom: 4 })
                  }
                }.width('100%')
              }
              if (this.detailTimelineMeta()) {
                Text(this.detailTimelineMeta())
                  .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
              }
              if (this.detail.labels.length) {
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(this.detail.labels, (label: string) => {
                    Text(label).fontSize(FontSize.badge).fontColor($r('app.color.primary_text'))
                      .padding({ left: 8, right: 8, top: 3, bottom: 3 }).margin({ right: 6, bottom: 4 })
                      .backgroundColor($r('app.color.info_bg')).borderRadius(Radius.badge)
                      .onClick(() => { void this.loadLabels(); })
                  }, (label: string) => label)
                }.width('100%')
              }
              if (this.detail.reviewers.length) {
                Text('评审人：' + this.detail.reviewers.join('、')).fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                  .width('100%').onClick(() => { void this.loadReviewers(); })
              }
            }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
          }

          if (this.detail.body.trim()) {
            GroupCard({ title: '描述' }) {
              Column() {
                MarkdownView({ markdown: this.detail.body, selectable: true, onCopy: this.onCopy,
                  onOpenLink: (url: string) => this.onCopy(url), onOpenImage: (url: string) => this.onCopy(url) })
              }.padding(14).width('100%').alignItems(HorizontalAlign.Start)
            }
          }

          if (this.checkList().length) {
            GroupCard({ title: 'Checks · ' + this.checksState() }) {
              ForEach(this.checkList(), (check: PullRequestCheckView, index: number) => {
                Row({ space: Space.xs }) {
                  StatusBadge({
                    text: check.status,
                    tone: check.status.toLowerCase().includes('pass') || check.status === 'success' ? 'success'
                      : check.status.toLowerCase().includes('fail') || check.status === 'failure' ? 'danger' : 'neutral'
                  })
                  Column({ space: 2 }) {
                    Text(check.name).fontSize(FontSize.callout).fontColor($r('app.color.ink')).width('100%').maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    if (check.pushedAt || check.stoppedAt) {
                      Text((check.pushedAt ? '推送 ' + check.pushedAt : '') +
                        (check.pushedAt && check.stoppedAt ? ' · ' : '') +
                        (check.stoppedAt ? '停止 ' + check.stoppedAt : ''))
                        .fontSize(FontSize.badge).fontColor($r('app.color.muted')).width('100%').maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                    }
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                  if (check.url) {
                    AppButton({ label: '打开', kind: 'text', compact: true, onTap: () => this.onCopy(check.url) })
                  }
                }.width('100%').padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                  .constraintSize({ minHeight: Sizes.formRowMin }).alignItems(VerticalAlign.Center)
                  .border({ width: { top: index === 0 ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
              }, (check: PullRequestCheckView, index: number) => check.name + index)
            }
          }

          this.workflowAboutSection()

          GroupCard({ title: 'PR 操作' }) {
            Column({ space: Space.xs }) {
              if (this.detail.autoMergeEnabled) {
                StatusBadge({ text: this.autoMergeStatusBadgeText(), tone: 'info' })
              }
              if (this.mergeQueueBadgeText()) {
                StatusBadge({ text: this.mergeQueueBadgeText(), tone: this.mergeQueueTone() })
              }
              if (this.mergeQueueRemovalText()) {
                Column({ space: 2 }) {
                  Text(this.mergeQueueRemovalText())
                    .fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
                }.width('100%').padding(Space.xs).backgroundColor($r('app.color.danger_bg')).borderRadius(Radius.tool)
                  .alignItems(HorizontalAlign.Start)
              }
              if (this.stackLookupNotice()) {
                Column({ space: Space.xs }) {
                  Text(this.stackLookupNotice())
                    .fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
                  AppButton({
                    label: '重试 Stack 查询', kind: 'secondary', compact: true, disabled: this.busy,
                    onTap: () => { void this.retryStackLookup(); }
                  })
                }.width('100%').padding(Space.xs).backgroundColor($r('app.color.danger_bg')).borderRadius(Radius.tool)
                  .alignItems(HorizontalAlign.Start)
              }
              Flex({ wrap: FlexWrap.Wrap }) {
                if (this.detail.draft && this.detail.actions.includes('ready')) {
                  Button('标记就绪').fontSize(FontSize.callout).fontWeight(Weight.medium)
                    .backgroundColor($r('app.color.control')).fontColor($r('app.color.ink')).borderRadius(Radius.button)
                    .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .onClick(() => { void this.runAction('ready'); })
                }
                if (!this.detail.draft && this.detail.actions.includes('draft')) {
                  Button('转草稿').fontSize(FontSize.callout).fontWeight(Weight.medium)
                    .backgroundColor($r('app.color.control')).fontColor($r('app.color.ink')).borderRadius(Radius.button)
                    .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .onClick(() => { void this.runAction('draft'); })
                }
                if (this.detail.actions.includes('close')) {
                  Button('关闭').fontSize(FontSize.callout).fontWeight(Weight.medium)
                    .backgroundColor($r('app.color.danger_bg')).fontColor($r('app.color.danger')).borderRadius(Radius.button)
                    .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .onClick(() => { void this.runAction('close'); })
                }
                if (this.detail.actions.includes('reopen')) {
                  Button('重新打开').fontSize(FontSize.callout).fontWeight(Weight.medium)
                    .backgroundColor($r('app.color.control')).fontColor($r('app.color.ink')).borderRadius(Radius.button)
                    .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .onClick(() => { void this.runAction('reopen'); })
                }
                Button('编辑').fontSize(FontSize.callout).fontWeight(Weight.medium)
                  .backgroundColor($r('app.color.control')).fontColor($r('app.color.ink')).borderRadius(Radius.button)
                  .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                  .onClick(() => {
                    if (!this.editDirty && this.detail) {
                      this.editTitle = this.detail.title;
                      this.editBody = this.detail.body;
                    }
                    this.editing = true;
                  })
                if (!this.detailHasAutoMergeOrQueue() && this.detail.actions.includes('enable-auto-merge')) {
                  if (this.hasStack()) {
                    if (this.isStackAutoMergeAction()) {
                      Button(this.stackAutoMergeButtonLabel()).fontSize(FontSize.callout).fontWeight(Weight.medium)
                        .backgroundColor($r('app.color.info_bg')).fontColor($r('app.color.primary_text')).borderRadius(Radius.button)
                        .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                        .opacity(this.canTriggerAutoMerge() ? 1 : 0.55)
                        .enabled(this.canTriggerAutoMerge())
                        .onClick(() => { this.confirmAutoMerge(); })
                    }
                  } else {
                    Button('开启自动合并').fontSize(FontSize.callout).fontWeight(Weight.medium)
                      .backgroundColor($r('app.color.info_bg')).fontColor($r('app.color.primary_text')).borderRadius(Radius.button)
                      .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                      .opacity(this.canTriggerAutoMerge() ? 1 : 0.55)
                      .enabled(this.canTriggerAutoMerge())
                      .onClick(() => { this.confirmAutoMerge(); })
                  }
                }
                if (this.detail.actions.includes('disable-auto-merge') && this.disableAutoMergeTarget().allowed) {
                  Button(this.disableAutoMergeTarget().isStackCancel ? '取消 Stack 自动合并' : '取消自动合并')
                    .fontSize(FontSize.callout).fontWeight(Weight.medium)
                    .backgroundColor($r('app.color.control')).fontColor($r('app.color.ink')).borderRadius(Radius.button)
                    .constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .enabled(!this.busy)
                    .onClick(() => { this.confirmDisableAutoMerge(); })
                }
              }.width('100%')
              if (this.autoMergeBlockedReason()) {
                Text(this.autoMergeBlockedReason())
                  .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              }
              if (this.detail.mergeMethods.length && this.detail.actions.includes('merge')) {
                Text('合并方式').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(this.detail.mergeMethods, (method: string, index: number) => {
                    Button(method)
                      .fontSize(FontSize.callout).fontWeight(index === 0 ? Weight.semibold : Weight.medium)
                      .backgroundColor(index === 0 ? $r('app.color.prominent') : $r('app.color.control'))
                      .fontColor(index === 0 ? $r('app.color.on_prominent') : $r('app.color.ink'))
                      .borderRadius(Radius.button).constraintSize({ minHeight: 38 })
                      .padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                      .enabled(this.detail?.mergeable === 'mergeable' && !this.busy)
                      .onClick(() => { this.confirmMerge(method); })
                  }, (method: string) => method)
                }.width('100%')
                if (this.stackMergeLayerCount() >= 2) {
                  AppButton({
                    label: '合并整个 Stack（' + this.stackMergeLayerCount() + ' 个 PR）',
                    kind: 'secondary', compact: true, fill: true, disabled: this.busy,
                    onTap: () => { this.confirmStackMerge(); }
                  })
                }
              }
            }.padding(14).width('100%').alignItems(HorizontalAlign.Start)
          }

          GroupCard({ title: '让 Agent 协助' }) {
            Column({ space: 0 }) {
              ForEach(pullRequestAgentTaskOptions(this.detail), (opt: PullRequestAgentTaskOption, idx: number) => {
                Row({ space: Space.xs }) {
                  Column({ space: 2 }) {
                    Text(opt.title).fontSize(FontSize.body).fontWeight(Weight.medium)
                      .fontColor(opt.disabled ? $r('app.color.muted') : $r('app.color.ink')).width('100%')
                    Text(opt.subtitle).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                  if (!opt.disabled) {
                    Image($r('app.media.ui_chevron_right')).width(Sizes.chevron).height(Sizes.chevron).opacity(0.55).accessibilityLevel('no')
                  }
                }
                .width('100%').constraintSize({ minHeight: Sizes.formRowMin })
                .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                .alignItems(VerticalAlign.Center)
                .opacity(opt.disabled ? 0.55 : 1)
                .border({ width: { top: idx === 0 ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
                .onClick(() => {
                  if (opt.disabled || !this.detail) return;
                  const targetLocal = this.selected?.localId || this.activeLocalId || '';
                  const targetProject = this.detail.projectId || this.projectId;
                  this.onStartAgentTask(targetLocal, targetProject, pullRequestAgentPrompt(opt.task, this.detail));
                })
              }, (opt: PullRequestAgentTaskOption) => opt.task + ':' + (opt.disabled ? '1' : '0'))
            }.width('100%')
          }

          if (this.editing) {
            GroupCard({ title: '编辑标题与描述' }) {
              Column({ space: Space.xs }) {
                TextInput({ text: this.editTitle }).height(40).width('100%').fontSize(FontSize.body).fontColor($r('app.color.ink'))
                  .backgroundColor($r('app.color.control')).borderRadius(Radius.tool).padding({ left: 10, right: 10 })
                  .onChange((value: string) => {
                    if (value !== this.editTitle) this.editDirty = true;
                    this.editTitle = value;
                  })
                TextArea({ text: this.editBody }).constraintSize({ minHeight: 110 }).width('100%').fontSize(FontSize.body)
                  .fontColor($r('app.color.ink')).backgroundColor($r('app.color.control')).borderRadius(Radius.tool).padding(Space.xs)
                  .onChange((value: string) => {
                    if (value !== this.editBody) this.editDirty = true;
                    this.editBody = value;
                  })
                Row({ space: Space.xs }) {
                  AppButton({
                    label: '取消', kind: 'secondary', compact: true,
                    onTap: () => {
                      this.editing = false;
                      this.editDirty = false;
                      if (this.detail) {
                        this.editTitle = this.detail.title;
                        this.editBody = this.detail.body;
                      }
                    }
                  })
                  AppButton({ label: '保存', kind: 'primary', compact: true, disabled: this.busy, onTap: () => { void this.saveEdit(); } })
                }.width('100%')
              }.width('100%').padding(14)
            }
          }
          if (this.error) { Text(this.error).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%') }
          if (this.notice) { Text(this.notice).fontSize(FontSize.callout).fontColor($r('app.color.primary_text')).width('100%') }
        }.width('100%').padding({ left: Space.sm, right: Space.sm, bottom: Space.lg }).alignItems(HorizontalAlign.Start)
      }.width('100%').layoutWeight(1)
    }
  }

  @Builder
  filesTab() {
    if (this.selectedFile) {
      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          AppButton({
            label: '‹ 文件列表', kind: 'text', compact: true,
            a11yLabel: '返回文件列表',
            onTap: () => { this.selectedFile = ''; this.lineStart = -1; this.lineEnd = -1; }
          })
          Text(this.drafts.length + ' 条审阅草稿').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
            .layoutWeight(1).textAlign(TextAlign.End)
          if (!this.detail || this.detail.viewedFilesSupported !== false) {
            Button(this.isFileViewed(this.selectedFile) ? '✓ 已审阅' : '标记已审阅', { type: ButtonType.Normal })
              .fontSize(FontSize.caption)
              .fontWeight(this.isFileViewed(this.selectedFile) ? Weight.semibold : Weight.medium)
              .constraintSize({ minHeight: 34 }).padding({ left: 10, right: 10 })
              .backgroundColor(this.isFileViewed(this.selectedFile) ? $r('app.color.info_bg') : $r('app.color.card'))
              .fontColor(this.isFileViewed(this.selectedFile) ? $r('app.color.primary_text') : $r('app.color.ink'))
              .border({ width: Sizes.hairline, color: this.isFileViewed(this.selectedFile) ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.tool })
              .borderRadius(Radius.tool)
              .onClick(() => { void this.toggleFileViewed(this.selectedFile); })
          }
        }.width('100%').padding({ left: Space.xs, right: Space.sm }).alignItems(VerticalAlign.Center)
        if (this.viewedError) {
          Text(this.viewedError).fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
        }
        if (this.draftsStaleHead && this.drafts.length > 0) {
          Column({ space: Space.xs }) {
            Text('原有行内评论基于旧提交 ' + this.shortSha(this.draftsHeadSha) + '，当前提交为 ' +
              this.shortSha(this.detail?.headSha || this.reviewedHeadSha) + '，请核对代码行后再提交。')
              .fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
            Flex({ wrap: FlexWrap.Wrap }) {
              Column() {
                AppButton({
                  label: '已核对，应用到当前提交', kind: 'secondary', compact: true,
                  onTap: () => { this.revalidateDraftsForCurrentHead(); }
                })
              }.margin({ right: Space.xs, bottom: Space.xs })
              Column() {
                AppButton({
                  label: '清空旧行内草稿', kind: 'secondary', compact: true,
                  onTap: () => { this.clearStaleLineDrafts(); }
                })
              }.margin({ bottom: Space.xs })
            }.width('100%')
          }.width('100%').padding(Space.xs).backgroundColor($r('app.color.danger_bg')).borderRadius(Radius.tool)
        }
        List({ space: Space.xs }) {
          ListItem() {
            Text(this.selectedFile).fontSize(FontSize.body).fontWeight(Weight.medium).fontColor($r('app.color.ink'))
              .wordBreak(WordBreak.BREAK_ALL).width('100%').padding({ left: 12, right: 12, top: Space.xs, bottom: Space.xs })
              .backgroundColor($r('app.color.card')).borderRadius(Radius.card)
          }
          ForEach(this.currentFileHunks(), (hunk: DiffHunk) => {
            ListItem() {
              Column({ space: 0 }) {
                Text(hunk.header).fontSize(Math.max(8, this.codeFontSize - 2)).fontFamily('monospace').fontColor($r('app.color.muted'))
                  .width('100%').padding({ left: 10, right: 10, top: 6, bottom: 6 }).backgroundColor($r('app.color.control'))
                ForEach(hunk.rows, (row: DiffRow, index: number) => {
                  Row({ space: 0 }) {
                    if (hunk.lastOldLine) {
                      DiffLineNumber({ line: row.oldLine, lastLine: hunk.lastOldLine })
                    }
                    if (hunk.lastNewLine) {
                      DiffLineNumber({ line: row.newLine, lastLine: hunk.lastNewLine })
                    }
                    Text(row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' ')
                      .fontSize(this.codeFontSize).fontFamily('monospace').width((this.codeFontSize + 2) + 'fp')
                      .lineHeight((this.codeFontSize + 9) + 'fp')
                    CodeLine({
                      text: row.text,
                      language: detectCodeLanguage(this.selectedFile),
                      wordSegments: this.rowWordSegments(hunk, index),
                      diffKind: row.kind,
                      color: row.kind === 'add' ? $r('app.color.diff_add_ink') :
                        row.kind === 'del' ? $r('app.color.diff_del_ink') : $r('app.color.ink')
                    }).layoutWeight(1)
                  }.width('100%').constraintSize({ minHeight: (this.codeFontSize + 9) + 'fp' })
                    .alignItems(VerticalAlign.Top)
                    .backgroundColor(this.selectedHunk === hunk.header && this.lineStart >= 0 &&
                      index >= Math.min(this.lineStart, this.lineEnd) && index <= Math.max(this.lineStart, this.lineEnd) ?
                      $r('app.color.info_bg') : row.kind === 'add' ? $r('app.color.diff_add') :
                      row.kind === 'del' ? $r('app.color.diff_del') : Color.Transparent)
                    .onClick(() => {
                      if (this.selectedHunk !== hunk.header) { this.selectedHunk = hunk.header; this.lineStart = index; this.lineEnd = index; }
                      else { this.lineStart = index; this.lineEnd = index; }
                    })
                }, (row: DiffRow, index: number) => hunk.header + ':' + index)
              }.width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            }
          }, (hunk: DiffHunk) => this.selectedFile + ':' + hunk.header)
        }.width('100%').layoutWeight(1)
        if (this.lineStart >= 0) {
          Row({ space: Space.xs }) {
            Text('行 ' + (this.lineStart + 1)).fontSize(FontSize.caption).fontColor($r('app.color.muted')).layoutWeight(1)
            AppButton({ label: '行评论', kind: 'primary', compact: true, onTap: () => { this.commenting = true; } })
          }.width('100%').padding({ left: 12, right: 12, top: Space.xs, bottom: Space.xs })
            .backgroundColor($r('app.color.card')).borderRadius(Radius.card).alignItems(VerticalAlign.Center)
        }
        if (this.commenting) {
          GroupCard({ title: '行内评论' }) {
            Column({ space: Space.xs }) {
              TextArea({ placeholder: '行内评论', text: this.lineComment }).constraintSize({ minHeight: 80 }).width('100%')
                .fontSize(FontSize.body).fontColor($r('app.color.ink')).backgroundColor($r('app.color.control'))
                .borderRadius(Radius.tool).padding(Space.xs).onChange((value: string) => { this.lineComment = value; })
              Row({ space: Space.xs }) {
                AppButton({ label: '取消', kind: 'secondary', compact: true, onTap: () => { this.commenting = false; } })
                AppButton({
                  label: '加入草稿', kind: 'primary', compact: true, disabled: !this.lineComment.trim(),
                  onTap: () => {
                    const hunk = this.currentFileHunks().find((item: DiffHunk) => item.header === this.selectedHunk);
                    if (hunk) this.addLineDraft(hunk);
                  }
                })
              }.width('100%')
            }.width('100%').padding(12)
          }
        }
        if (this.error) { Text(this.error).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%') }
        if (this.notice) { Text(this.notice).fontSize(FontSize.callout).fontColor($r('app.color.primary_text')).width('100%') }
      }.width('100%').layoutWeight(1).padding({ left: Space.sm, right: Space.sm, bottom: Space.sm })
    } else {
      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          Button(this.hideTestFiles ? '✓ 隐藏测试文件' : '隐藏测试文件', { type: ButtonType.Normal })
            .fontSize(FontSize.caption)
            .fontWeight(this.hideTestFiles ? Weight.semibold : Weight.medium)
            .constraintSize({ minHeight: 32 }).padding({ left: Space.sm, right: Space.sm })
            .backgroundColor(this.hideTestFiles ? $r('app.color.info_bg') : $r('app.color.card'))
            .fontColor(this.hideTestFiles ? $r('app.color.primary_text') : $r('app.color.ink'))
            .border({ width: Sizes.hairline, color: this.hideTestFiles ? $r('app.color.primary') : $r('app.color.border'), radius: Radius.tool })
            .borderRadius(Radius.tool)
            .accessibilityText(this.hideTestFiles ? '取消隐藏测试文件' : '隐藏测试文件')
            .onClick(() => { this.updateHideTestFiles(!this.hideTestFiles); })
          if (this.hiddenTestFileCount() > 0) {
            Text('已隐藏 ' + this.hiddenTestFileCount() + ' 个测试文件')
              .fontSize(FontSize.caption).fontColor($r('app.color.muted')).layoutWeight(1)
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          } else {
            Blank().layoutWeight(1)
          }
          if (this.visiblePatchFiles().length > 0 && (!this.detail || this.detail.viewedFilesSupported !== false)) {
            StatusBadge({
              text: '已审阅 ' + this.viewedFileCount() + '/' + this.visiblePatchFiles().length,
              tone: this.viewedFileCount() === this.visiblePatchFiles().length ? 'success' : 'neutral'
            })
          }
        }.width('100%').alignItems(VerticalAlign.Center)
        if (this.viewedError) {
          Text(this.viewedError).fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
        }
        if (this.draftsStaleHead && this.drafts.length > 0) {
          Column({ space: Space.xs }) {
            Text('原有行内评论基于旧提交 ' + this.shortSha(this.draftsHeadSha) + '，当前提交为 ' +
              this.shortSha(this.detail?.headSha || this.reviewedHeadSha) + '，请核对代码行后再提交。')
              .fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
            Flex({ wrap: FlexWrap.Wrap }) {
              Column() {
                AppButton({
                  label: '已核对，应用到当前提交', kind: 'secondary', compact: true,
                  onTap: () => { this.revalidateDraftsForCurrentHead(); }
                })
              }.margin({ right: Space.xs, bottom: Space.xs })
              Column() {
                AppButton({
                  label: '清空旧行内草稿', kind: 'secondary', compact: true,
                  onTap: () => { this.clearStaleLineDrafts(); }
                })
              }.margin({ bottom: Space.xs })
            }.width('100%')
          }.width('100%').padding(Space.xs).backgroundColor($r('app.color.danger_bg')).borderRadius(Radius.tool)
        }
        if (this.patchFiles.length > 0 && this.visiblePatchFiles().length === 0) {
          GroupCard() {
            Column({ space: Space.xs }) {
              Text('仅变更了测试文件')
                .fontSize(FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.ink'))
                .width('100%').textAlign(TextAlign.Center)
              Text('此审阅中已隐藏测试文件。')
                .fontSize(FontSize.callout).fontColor($r('app.color.muted'))
                .width('100%').textAlign(TextAlign.Center)
              AppButton({
                label: '显示测试文件', kind: 'secondary', compact: true,
                onTap: () => { this.updateHideTestFiles(false); }
              })
            }.width('100%').alignItems(HorizontalAlign.Center).padding(Space.lg)
          }
        } else {
          List({ space: 0 }) {
            ForEach(this.visiblePatchFiles(), (file: DiffFile, index: number) => {
              ListItem() {
                Row({ space: Space.xs }) {
                  if (!this.detail || this.detail.viewedFilesSupported !== false) {
                    Button({ type: ButtonType.Normal, stateEffect: true }) {
                      Text(this.isFileViewed(file.path) ? '✓' : '○')
                        .fontSize(FontSize.headline)
                        .fontWeight(Weight.semibold)
                        .fontColor(this.isFileViewed(file.path) ? $r('app.color.primary_text') : $r('app.color.muted'))
                        .textAlign(TextAlign.Center)
                    }
                      .width(44).height(44).padding(0).flexShrink(0)
                      .backgroundColor(Color.Transparent)
                      .borderRadius(Radius.tool)
                      .accessibilityText((this.isFileViewed(file.path) ? '取消已审阅：' : '标记已审阅：') + file.path)
                      .onClick(() => { void this.toggleFileViewed(file.path); })
                  }
                  Column({ space: 3 }) {
                    Text(file.path.slice(file.path.lastIndexOf('/') + 1)).fontSize(FontSize.body).fontWeight(Weight.medium)
                      .fontColor(this.isFileViewed(file.path) ? $r('app.color.muted') : $r('app.color.ink')).width('100%').wordBreak(WordBreak.BREAK_ALL)
                    if (file.path.includes('/')) {
                      Text(file.path.slice(0, file.path.lastIndexOf('/'))).fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                        .width('100%').wordBreak(WordBreak.BREAK_ALL).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                    }
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                  Text('+' + file.additions).fontSize(FontSize.badge).fontColor($r('app.color.diff_add_ink'))
                  Text('-' + file.deletions).fontSize(FontSize.badge).fontColor($r('app.color.diff_del_ink'))
                }.constraintSize({ minHeight: Sizes.formRowMin }).padding({ left: 6, right: 14, top: Space.xs, bottom: Space.xs }).width('100%')
                  .alignItems(VerticalAlign.Center)
                  .accessibilityText(file.path + '，新增 ' + file.additions + ' 行，删除 ' + file.deletions + ' 行')
                  .onClick(() => { this.selectedFile = file.path; this.selectedHunk = ''; })
              }
            }, (file: DiffFile, index: number) => file.path + ':' + file.changeType + ':' + index + ':' + (this.isFileViewed(file.path) ? 'v' : 'u'))
            if (!this.patchFiles.length) {
              ListItem() {
                Text(this.diffError || (this.loading ? '正在读取文件差异…' : '没有可显示的文件差异')).fontSize(FontSize.callout)
                  .fontColor(this.diffError ? $r('app.color.danger') : $r('app.color.muted')).width('100%')
                  .textAlign(TextAlign.Center).padding(Space.lg)
              }
            }
          }.width('100%').layoutWeight(1)
            .backgroundColor($r('app.color.card')).borderRadius(Radius.card).clip(true)
            .divider({ strokeWidth: Sizes.hairline, color: $r('app.color.separator') })
        }
      }.width('100%').layoutWeight(1).padding({ left: Space.sm, right: Space.sm, bottom: Space.sm })
    }
  }

  private visiblePatchFiles(): DiffFile[] {
    return filterDiffTestFiles(this.patchFiles, this.hideTestFiles).files;
  }

  private hiddenTestFileCount(): number {
    return filterDiffTestFiles(this.patchFiles, this.hideTestFiles).hiddenCount;
  }

  private updateHideTestFiles(next: boolean): void {
    void setPullRequestHideTestFiles(next).catch((reason: Error) => {
      this.onStatus(reason.message);
    });
  }

  private currentFileHunks(): DiffHunk[] {
    const file = this.patchFiles.find((item: DiffFile) => item.path === this.selectedFile);
    return file ? file.hunks : [];
  }

  @Builder
  discussionTab() {
    Scroll() {
      Column({ space: Space.sm }) {
        if (this.activityError) {
          Text('讨论读取失败：' + this.activityError).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%')
        }
        if (this.activity) {
          ForEach(this.activity.comments,
            (comment: PullRequestCommentView) => {
              GroupCard() {
                Column({ space: Space.xs }) {
                  Text(comment.author + ' · ' + comment.createdAt)
                    .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
                  MarkdownView({ markdown: comment.body, selectable: true, onCopy: this.onCopy,
                    onOpenLink: (url: string) => this.onCopy(url), onOpenImage: (url: string) => this.onCopy(url) })
                  Row({ space: Space.xs }) {
                    ForEach([['thumbs-up', '👍'], ['heart', '❤️'], ['laugh', '😄']], (entry: string[]) => {
                      Button(entry[1]).fontSize(FontSize.callout).backgroundColor($r('app.color.control'))
                        .borderRadius(Radius.badge).constraintSize({ minHeight: 32 }).padding({ left: 10, right: 10 })
                        .enabled(!this.isReactionInFlight('comment', comment.id, entry[0]))
                        .opacity(this.isReactionInFlight('comment', comment.id, entry[0]) ? 0.5 : 1)
                        .onClick(() => { void this.react(comment.id, entry[0], 'comment'); })
                    }, (entry: string[]) => entry[0] + ':' + (this.isReactionInFlight('comment', comment.id, entry[0]) ? '1' : '0'))
                  }.width('100%')
                }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
              }
            }, (comment: PullRequestCommentView) => comment.id)
          ForEach(this.activity.threads,
            (thread: PullRequestThreadView) => {
              GroupCard() {
                Column({ space: Space.xs }) {
                  Row({ space: Space.xs }) {
                    Text(thread.path).fontSize(FontSize.caption).fontColor($r('app.color.primary_text'))
                      .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                    StatusBadge({ text: thread.resolved ? '已解决' : '待处理', tone: thread.resolved ? 'success' : 'warning' })
                  }.width('100%').alignItems(VerticalAlign.Center)
                  ForEach(thread.comments, (comment: PullRequestThreadCommentView) => {
                    Text(comment.author + ': ' + comment.body).fontSize(FontSize.callout).fontColor($r('app.color.ink')).width('100%')
                  }, (comment: PullRequestThreadCommentView) => comment.id)
                  if (this.replyThread === thread.id) {
                    TextArea({ placeholder: '回复讨论', text: this.replyBody }).constraintSize({ minHeight: 68 }).width('100%')
                      .fontSize(FontSize.body).fontColor($r('app.color.ink')).backgroundColor($r('app.color.control'))
                      .borderRadius(Radius.tool).padding(Space.xs).onChange((value: string) => { this.replyBody = value; })
                    Row({ space: Space.xs }) {
                      AppButton({ label: '取消', kind: 'secondary', compact: true, onTap: () => { this.replyThread = ''; this.replyBody = ''; } })
                      AppButton({ label: '回复', kind: 'primary', compact: true, disabled: !this.replyBody.trim(), onTap: () => { void this.reply(thread.id); } })
                    }.width('100%')
                  } else {
                    Row({ space: Space.xs }) {
                      AppButton({ label: '回复', kind: 'secondary', compact: true, onTap: () => { this.replyThread = thread.id; } })
                      AppButton({
                        label: thread.resolved ? '重新打开讨论' : '标记已解决',
                        kind: 'secondary', compact: true, disabled: this.busy,
                        onTap: () => { void this.resolveThread(thread.id, !thread.resolved); }
                      })
                    }.width('100%')
                  }
                }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
              }
            }, (thread: PullRequestThreadView) => thread.id)
        } else {
          GroupCard() {
            Text(this.activityError ? '讨论读取失败：' + this.activityError : '讨论暂不可读')
              .fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%').padding(14)
          }
        }
        if (this.detail && this.detail.comment) {
          GroupCard({ title: '添加讨论评论' }) {
            Column({ space: Space.xs }) {
              TextArea({ placeholder: '添加讨论评论', text: this.commentBody }).constraintSize({ minHeight: 80 }).width('100%')
                .fontSize(FontSize.body).fontColor($r('app.color.ink')).backgroundColor($r('app.color.control'))
                .borderRadius(Radius.tool).padding(Space.xs).onChange((value: string) => { this.commentBody = value; })
              AppButton({
                label: '提交评论', kind: 'primary', compact: true, fill: true,
                disabled: !this.commentBody.trim() || this.busy,
                onTap: () => { void this.submitComment(); }
              })
            }.width('100%').padding(14)
          }
        }
        if (this.error) { Text(this.error).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%') }
        if (this.notice) { Text(this.notice).fontSize(FontSize.callout).fontColor($r('app.color.primary_text')).width('100%') }
      }.width('100%').padding({ left: Space.sm, right: Space.sm, bottom: Space.lg }).alignItems(HorizontalAlign.Start)
    }.width('100%').layoutWeight(1)
  }

  @Builder
  reviewTab() {
    if (this.detail) {
      Scroll() {
        Column({ space: Space.sm }) {
          GroupCard({ title: '提交评审' }) {
            Column({ space: Space.xs }) {
              Text('行内草稿 ' + this.drafts.length + ' 条').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              if (this.draftsStaleHead && this.drafts.length > 0) {
                Column({ space: Space.xs }) {
                  Text('原有行内评论基于旧提交 ' + this.shortSha(this.draftsHeadSha) + '，当前提交为 ' +
                    this.shortSha(this.detail.headSha || this.reviewedHeadSha) + '，请核对代码行后再决定是否应用。')
                    .fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
                  Flex({ wrap: FlexWrap.Wrap }) {
                    Column() {
                      AppButton({
                        label: '已核对，应用到当前提交', kind: 'secondary', compact: true,
                        onTap: () => { this.revalidateDraftsForCurrentHead(); }
                      })
                    }.margin({ right: Space.xs, bottom: Space.xs })
                    Column() {
                      AppButton({
                        label: '清空旧行内草稿', kind: 'secondary', compact: true,
                        onTap: () => { this.clearStaleLineDrafts(); }
                      })
                    }.margin({ bottom: Space.xs })
                  }.width('100%')
                }.width('100%').padding(Space.xs).backgroundColor($r('app.color.danger_bg')).borderRadius(Radius.tool)
              }
              TextArea({ placeholder: '审阅说明（可留空）', text: this.reviewBody }).constraintSize({ minHeight: 100 }).width('100%')
                .fontSize(FontSize.body).fontColor($r('app.color.ink')).backgroundColor($r('app.color.control'))
                .borderRadius(Radius.tool).padding(Space.xs).onChange((value: string) => { this.reviewBody = value; })
              if (this.approvalAdvisoryText() && this.detail.reviewVerdicts.includes('approve')) {
                Column({ space: 4 }) {
                  StatusBadge({ text: '批准仅作参考', tone: 'warning' })
                  Text(this.approvalAdvisoryText())
                    .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted')).width('100%')
                }.width('100%').padding(Space.xs).backgroundColor($r('app.color.group')).borderRadius(Radius.tool)
                  .alignItems(HorizontalAlign.Start)
              }
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(this.detail.reviewVerdicts, (verdict: string) => {
                  Button(verdict === 'approve'
                    ? (this.approvalAdvisoryText() ? '批准（仅参考）' : '批准')
                    : verdict === 'request-changes' ? '请求修改' : '评论')
                    .fontSize(FontSize.callout).fontWeight(Weight.medium)
                    .backgroundColor(verdict === 'approve' ? $r('app.color.prominent') : $r('app.color.control'))
                    .fontColor(verdict === 'approve' ? $r('app.color.on_prominent') : $r('app.color.ink'))
                    .borderRadius(Radius.button).constraintSize({ minHeight: 38 })
                    .padding({ left: Space.sm, right: Space.sm }).margin({ right: 6, bottom: 6 })
                    .enabled(!this.busy && !(this.draftsStaleHead && this.drafts.length > 0))
                    .onClick(() => { this.confirmSubmitReview(verdict); })
                }, (verdict: string) => verdict + ':' + (this.approvalAdvisoryText() ? 'adv' : 'std'))
              }.width('100%')
            }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
          }

          GroupCard({ title: '标签与评审人', footnote: '行内评论在“文件”页选择行后加入草稿，再在此提交。' }) {
            Row({ space: Space.xs }) {
              Column() {
                AppButton({ label: '打开标签', kind: 'secondary', compact: true, fill: true, onTap: () => { void this.loadLabels(); } })
              }.layoutWeight(1)
              Column() {
                AppButton({ label: '请求评审人', kind: 'secondary', compact: true, fill: true, onTap: () => { void this.loadReviewers(); } })
              }.layoutWeight(1)
            }.width('100%').padding(12)
            if (this.panelMode === 'labels') {
              Column({ space: 0 }) {
                ForEach(this.candidates, (candidate: Object) => {
                  Row({ space: Space.xs }) {
                    Text(String(record(candidate).name)).fontSize(FontSize.body).fontColor($r('app.color.ink')).layoutWeight(1)
                    Text(record(candidate).applied === true ? '✓ 已添加' : '添加').fontSize(FontSize.callout)
                      .fontColor(record(candidate).applied === true ? $r('app.color.primary_text') : $r('app.color.muted'))
                  }.constraintSize({ minHeight: Sizes.formRowMin }).padding({ left: 14, right: 14 }).width('100%')
                    .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                    .onClick(() => {
                      void this.toggleLabel(String(record(candidate).name), record(candidate).applied === true);
                    })
                }, (candidate: Object) => String(record(candidate).name))
              }.width('100%')
            }
            if (this.panelMode === 'reviewers') {
              Column({ space: 0 }) {
                ForEach(this.reviewerCandidates, (candidate: Object) => {
                  Row({ space: Space.xs }) {
                    Text(String(record(candidate).name)).fontSize(FontSize.body).fontColor($r('app.color.ink')).layoutWeight(1)
                    Text(record(candidate).requested === true ? '✓ 已请求' : '请求').fontSize(FontSize.callout)
                      .fontColor(record(candidate).requested === true ? $r('app.color.primary_text') : $r('app.color.muted'))
                  }.constraintSize({ minHeight: Sizes.formRowMin }).padding({ left: 14, right: 14 }).width('100%')
                    .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
                    .onClick(() => {
                      void this.toggleReviewer(String(record(candidate).id), String(record(candidate).kind),
                        record(candidate).requested === true);
                    })
                }, (candidate: Object) => String(record(candidate).id))
              }.width('100%')
            }
          }
          if (this.error) { Text(this.error).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%') }
          if (this.notice) { Text(this.notice).fontSize(FontSize.callout).fontColor($r('app.color.primary_text')).width('100%') }
        }.width('100%').padding({ left: Space.sm, right: Space.sm, bottom: Space.lg }).alignItems(HorizontalAlign.Start)
      }.width('100%').layoutWeight(1)
    }
  }

  @Builder
  guideTab() {
    Column({ space: Space.xs }) {
      GroupCard() {
        Row({ space: Space.xs }) {
          Text(this.guideBusy && !this.guide ? '正在加载评审向导…' :
            this.guide === undefined || (this.guide.headSha === '' && this.guide.stops.length === 0) ?
              '还没有保存的评审向导' :
            this.guide.running ? 'Agent 正在生成评审向导…' :
            this.guide.stale ? '有新提交，向导可能已过期' :
            this.guide.runDetail ? '上次生成失败：' + this.guide.runDetail :
            '向导基于 ' + this.guide.headSha.slice(0, 8))
            .fontSize(FontSize.callout).fontColor($r('app.color.muted')).layoutWeight(1)
          AppButton({ label: '刷新', kind: 'secondary', compact: true, disabled: this.guideBusy, onTap: () => { void this.loadGuide(); } })
          AppButton({ label: this.guide && this.guide.stops.length > 0 ? '重新生成' : '生成', kind: 'primary', compact: true, disabled: this.guideBusy, onTap: () => { void this.generateGuide(); } })
        }.width('100%').padding(12).alignItems(VerticalAlign.Center)
      }
      if (this.guideError) { Text(this.guideError).fontSize(FontSize.callout).fontColor($r('app.color.danger')).width('100%') }
      if (this.guide && this.guide.stops.length > 0) {
        List({ space: Space.xs }) {
          ForEach(this.guide.stops, (stop: ReviewGuideStop, index: number) => {
            ListItem() {
              Column({ space: 4 }) {
                Text((index + 1) + '. ' + stop.title).fontSize(FontSize.body).fontWeight(Weight.semibold).fontColor($r('app.color.ink')).width('100%')
                if (stop.summary) { Text(stop.summary).fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%') }
                if (stop.attentionNote) {
                  Text(stop.attentionKind + '：' + stop.attentionNote).fontSize(FontSize.callout)
                    .fontColor($r('app.color.danger')).width('100%')
                }
                ForEach(stop.files, (file: ReviewGuideFile) => {
                  Text('文件 ' + file.path + (file.note ? ' · ' + file.note : ''))
                    .fontSize(FontSize.caption).fontColor($r('app.color.ink')).width('100%')
                }, (file: ReviewGuideFile) => file.path)
                ForEach(stop.excerpts, (excerpt: ReviewGuideExcerpt) => {
                  Text('摘录 ' + excerpt.path + ':' + excerpt.start + '–' + excerpt.end + ' (' + excerpt.side + ')' +
                    (excerpt.caption ? ' · ' + excerpt.caption : ''))
                    .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
                }, (excerpt: ReviewGuideExcerpt, index: number) =>
                  excerpt.path + ':' + excerpt.start + ':' + index)
                ForEach(stop.notes, (note: ReviewGuideNote) => {
                  Column({ space: 2 }) {
                    Text(note.title + ' · ' + note.path + ':' + note.line).fontSize(FontSize.callout).fontColor($r('app.color.ink')).width('100%')
                    if (note.body) { Text(note.body).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%') }
                  }.width('100%')
                }, (note: ReviewGuideNote, index: number) =>
                  note.path + ':' + note.line + ':' + index)
                ForEach(stop.questions, (question: string, index: number) => {
                  Text('？ ' + question).fontSize(FontSize.caption).fontColor($r('app.color.primary_text')).width('100%')
                }, (question: string, index: number) => index + ':' + question)
              }.width('100%').padding(14).backgroundColor($r('app.color.card')).borderRadius(Radius.card)
            }
          }, (stop: ReviewGuideStop, index: number) => index + ':' + stop.title)
        }.width('100%').layoutWeight(1)
      } else if (!this.guideBusy) {
        GroupCard() {
          Text('评审向导会由 Agent 读取这次改动，给出阅读顺序、代码摘录和需要重点关注的问题。')
            .fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%').padding(14)
        }
      }
    }.width('100%').layoutWeight(1).padding({ left: Space.sm, right: Space.sm, bottom: Space.sm })
  }

  @Builder
  detailView() {
    Column({ space: Space.xs }) {
      Row({ space: Space.xxs }) {
        ForEach([['overview', '概览'], ['files', '文件'], ['discussion', '讨论'], ['review', '评审'], ['guide', '向导']],
          (entry: string[]) => {
            Button(entry[1], { type: ButtonType.Normal })
              .fontSize(FontSize.caption)
              .fontWeight(this.tab === entry[0] ? Weight.semibold : Weight.medium)
              .layoutWeight(1).constraintSize({ minHeight: 34 })
              .backgroundColor(this.tab === entry[0] ? $r('app.color.info_bg') : $r('app.color.card'))
              .fontColor(this.tab === entry[0] ? $r('app.color.primary_text') : $r('app.color.ink'))
              .border({ width: Sizes.hairline, color: this.tab === entry[0] ? $r('app.color.primary') : Color.Transparent, radius: Radius.tool })
              .borderRadius(Radius.tool)
              .onClick(() => { this.tab = entry[0]; })
          }, (entry: string[]) => entry[0])
      }.width('100%').padding({ left: Space.sm, right: Space.sm })
      if (this.loading) { Text('正在读取 PR…').fontSize(FontSize.callout).fontColor($r('app.color.muted')).padding({ left: Space.md, right: Space.md }) }
      if (this.tab === 'overview') { this.overviewTab() }
      else if (this.tab === 'files') { this.filesTab() }
      else if (this.tab === 'discussion') { this.discussionTab() }
      else if (this.tab === 'guide') { this.guideTab() }
      else { this.reviewTab() }
    }.width('100%').layoutWeight(1)
  }

  build() {
    Column({ space: 0 }) {
      this.header()
      if (this.selected) { this.detailView() } else { this.listView() }
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .bindSheet($$this.filterSheetOpen, this.scopeFilterSheet(), {
        height: '66%',
        showClose: false,
        backgroundColor: $r('app.color.group')
      })
  }
}
